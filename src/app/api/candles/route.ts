import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { SYMBOL_BY_NAME } from "@/lib/mock/symbols";
import type { Candle, Timeframe } from "@/lib/types";
import { fetchCandles, PriceFeedError, vendorSymbolFor } from "@/lib/chart/providers/twelvedata";

/**
 * Real OHLC bars for the chart.
 *
 * Three things this route exists to do, none of which a browser-side fetch
 * could:
 *
 *   1. Hold the vendor API key. A key shipped to the client is a published key.
 *   2. Require a session. The free vendor tier allows a few requests a minute,
 *      so an open proxy is a quota someone else can drain.
 *   3. Cache. Without it one operator switching symbols exhausts the day.
 *
 * It serves price data only. Nothing here places, or can place, an order.
 */

export const dynamic = "force-dynamic";

const TIMEFRAMES: readonly Timeframe[] = ["1m", "5m", "15m"];
const DEFAULT_LIMIT = 140;
const MAX_LIMIT = 400;

/**
 * Every vendor request asks for this many bars, whatever the caller wanted.
 *
 * Twelve Data charges one credit per symbol regardless of `outputsize`, so a
 * bigger window is free, and it keeps `limit` out of the cache key: one cached
 * entry per symbol and timeframe now serves every window, instead of each
 * distinct `limit` forcing its own vendor call.
 */
const FETCH_BARS = MAX_LIMIT;

/**
 * Cache lifetime per timeframe — roughly half a bar, so the forming bar stays
 * reasonably fresh without re-requesting on every render.
 */
const CACHE_SECONDS: Record<Timeframe, number> = { "1m": 30, "5m": 90, "15m": 240 };

interface CandlePayload {
  symbol: string;
  vendorSymbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  fetchedAt: number;
}

function json(body: unknown, status: number, cacheSeconds?: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      // Private: this response is per-operator and must not be held by a
      // shared proxy. The Worker's own cache is populated explicitly below.
      "cache-control": cacheSeconds ? `private, max-age=${cacheSeconds}` : "no-store",
    },
  });
}

function isTimeframe(value: string | null): value is Timeframe {
  return value !== null && (TIMEFRAMES as readonly string[]).includes(value);
}

export async function GET(request: Request) {
  // Access control first, before any work that costs quota.
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) {
    return json({ error: "unauthenticated" }, 401);
  }

  const url = new URL(request.url);
  const symbol = url.searchParams.get("symbol") ?? "";
  const timeframe = url.searchParams.get("timeframe");
  const limitParam = Number(url.searchParams.get("limit") ?? DEFAULT_LIMIT);

  // Allowlisted against the desk's own symbol table, so the query string
  // cannot steer an outbound request at an arbitrary vendor ticker.
  if (!Object.hasOwn(SYMBOL_BY_NAME, symbol)) {
    return json({ error: "unknown-symbol", symbol }, 400);
  }
  if (!isTimeframe(timeframe)) {
    return json({ error: "unknown-timeframe", timeframe }, 400);
  }

  const limit = Number.isFinite(limitParam)
    ? Math.min(MAX_LIMIT, Math.max(10, Math.trunc(limitParam)))
    : DEFAULT_LIMIT;

  const apiKey = env.TWELVEDATA_API_KEY;
  if (!apiKey) {
    // Not an error state. No key configured simply means the desk stays on the
    // simulated series, and the chart says so.
    return json({ error: "not-configured" }, 503);
  }

  if (!vendorSymbolFor(symbol)) {
    return json({ error: "symbol-unsupported", symbol }, 501);
  }

  const cacheSeconds = CACHE_SECONDS[timeframe];
  /**
   * Keyed on symbol and timeframe only.
   *
   * `limit` is deliberately NOT part of the key. It is caller-supplied, so
   * including it would let a caller walk the range and miss the cache on every
   * request, turning each one into a vendor call and draining the day's quota.
   * The full window is cached once and sliced per request instead.
   *
   * The key omits the API key and the operator too: the payload is public
   * market data, identical for every operator, so a shared copy leaks nothing.
   */
  const cacheKey = new Request(
    `https://candles.internal/${encodeURIComponent(symbol)}/${timeframe}`,
    { method: "GET" },
  );
  // `caches.default` is the Workers cache. The DOM `CacheStorage` type wins in
  // this project's `lib`, and it has no `default`, so the cast states what the
  // runtime actually provides; the guard covers any build where it is absent.
  const cacheStorage = caches as unknown as { default?: Cache } | undefined;
  const cache = typeof caches !== "undefined" ? cacheStorage?.default : undefined;

  /** The most recent `limit` bars of a full window. */
  const windowed = (payload: CandlePayload) => ({
    ...payload,
    candles: payload.candles.slice(-limit),
  });

  const cached = await cache?.match(cacheKey);
  if (cached) {
    const payload = (await cached.json().catch(() => null)) as CandlePayload | null;
    if (payload?.candles) {
      return json(windowed(payload), 200, cacheSeconds);
    }
  }

  try {
    const { candles, vendorSymbol } = await fetchCandles({
      canonicalSymbol: symbol,
      timeframe,
      limit: FETCH_BARS,
      apiKey,
      signal: request.signal,
    });

    const payload: CandlePayload = {
      symbol,
      vendorSymbol,
      timeframe,
      candles,
      fetchedAt: Date.now(),
    };

    // The cache holds the full window; the operator gets the slice they asked
    // for. Stored with a shared max-age so the Worker cache honours the TTL,
    // while the returned copy keeps the `private` header from `json`.
    const stored = json(payload, 200);
    stored.headers.set("cache-control", `max-age=${cacheSeconds}`);
    await cache?.put(cacheKey, stored);

    return json(windowed(payload), 200, cacheSeconds);
  } catch (error) {
    if (error instanceof PriceFeedError) {
      const status =
        error.kind === "rate-limited" ? 429 : error.kind === "unauthorized" ? 502 : 503;
      // The vendor's message can name the key or the plan, so it is logged for
      // the operator's own Worker tail but not returned in the body.
      console.warn(`[candles] ${symbol} ${timeframe}: ${error.kind} — ${error.message}`);
      return json({ error: error.kind }, status);
    }
    console.error("[candles] unexpected failure", error);
    return json({ error: "unavailable" }, 503);
  }
}
