import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { SYMBOL_BY_NAME } from "@/lib/mock/symbols";
import { cacheSecondsFor, FETCH_BARS, loadCandles } from "@/lib/quotes/candles";
import { QuoteFeedError } from "@/lib/quotes/types";
import type { Timeframe } from "@/lib/types";

/**
 * Real OHLC bars for the chart, from the same feed the desk marks against.
 *
 * It used to read Twelve Data, which was a second vendor for the same job and
 * drifted from the first the moment OANDA went live: the chart drew gold from
 * a modelled base of 2418 while every position, P&L and equity figure beside
 * it was marked at the real 3750. A chart that disagrees with the numbers
 * printed next to it is worse than no chart, because it looks like evidence.
 *
 * Three things this route exists to do, none of which a browser-side fetch
 * could:
 *
 *   1. Hold the credentials. A token shipped to the client is a published one.
 *   2. Require a session, so the feed is not an open proxy on someone's quota.
 *   3. Cache, so several tabs on one symbol are one upstream request.
 *
 * It serves price data only. Nothing here places, or can place, an order.
 */

export const dynamic = "force-dynamic";

const TIMEFRAMES: readonly Timeframe[] = ["1m", "5m", "15m"];
const DEFAULT_LIMIT = 140;
const MAX_LIMIT = FETCH_BARS;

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

/** QuoteFeedError kinds in the vocabulary the chart's fallback understands. */
function fallbackFor(kind: QuoteFeedError["kind"]): { reason: string; status: number } {
  switch (kind) {
    case "unauthorized":
      return { reason: "unauthorized", status: 502 };
    case "rate-limited":
      return { reason: "rate-limited", status: 429 };
    case "unsupported":
      return { reason: "symbol-unsupported", status: 501 };
    case "not-configured":
      return { reason: "not-configured", status: 503 };
    // "misconfigured" has no distinct chart state. It is logged in full below;
    // the operator sees the chart fall back rather than a wrong price.
    default:
      return { reason: "unavailable", status: 503 };
  }
}

export async function GET(request: Request) {
  // Access control first, before any work that costs an upstream request.
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) {
    return json({ error: "unauthenticated" }, 401);
  }

  const url = new URL(request.url);
  const symbol = url.searchParams.get("symbol") ?? "";
  const timeframe = url.searchParams.get("timeframe");
  const limitParam = Number(url.searchParams.get("limit") ?? DEFAULT_LIMIT);

  // Allowlisted against the desk's own symbol table, so the query string
  // cannot steer an outbound request at an arbitrary instrument name.
  if (!Object.hasOwn(SYMBOL_BY_NAME, symbol)) {
    return json({ error: "unknown-symbol", symbol }, 400);
  }
  if (!isTimeframe(timeframe)) {
    return json({ error: "unknown-timeframe", timeframe }, 400);
  }

  const limit = Number.isFinite(limitParam)
    ? Math.min(MAX_LIMIT, Math.max(10, Math.trunc(limitParam)))
    : DEFAULT_LIMIT;

  try {
    const payload = await loadCandles(symbol, timeframe, request.signal);
    return json(
      { ...payload, candles: payload.candles.slice(-limit) },
      200,
      cacheSecondsFor(timeframe, Date.now()),
    );
  } catch (error) {
    if (error instanceof QuoteFeedError) {
      const { reason, status } = fallbackFor(error.kind);
      // No credentials is a desk on simulated prices, not a fault to log.
      if (error.kind === "not-configured") return json({ error: reason }, status);
      // The upstream message can name the account, so it is logged for the
      // operator's own Worker tail but never returned in the body.
      console.warn(`[candles] ${symbol} ${timeframe}: ${error.kind} - ${error.message}`);
      return json({ error: reason }, status);
    }
    console.error("[candles] unexpected failure", error);
    return json({ error: "unavailable" }, 503);
  }
}
