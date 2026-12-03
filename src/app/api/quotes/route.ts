import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { SYMBOLS } from "@/lib/mock/symbols";
import { QuoteFeedError, type Quote, type QuoteSnapshot } from "@/lib/quotes/types";
import { fetchQuotes } from "@/lib/quotes/providers/twelvedata";

/**
 * Current market prices for the desk to mark its simulated positions against.
 *
 * Server-side for the same three reasons the candle route is: it holds the
 * API key, it requires a session so the feed is not an open proxy, and it
 * caches so that several open tabs are one upstream request rather than many.
 *
 * It takes no parameters. That is deliberate — the candle route learned that a
 * caller-supplied window is a cache key a caller can walk, so this one returns
 * every symbol the vendor can price and lets the client use what it needs. One
 * cache entry, nothing to vary.
 *
 * It serves prices only. There is no order path here or anywhere downstream.
 */

export const dynamic = "force-dynamic";

/**
 * How long a quote is served from cache, and therefore how often the desk
 * spends credits.
 *
 * Set by the vendor's free tier rather than by what a scalper would like.
 * Twelve Data's Basic plan bills one credit per symbol per call and allows
 * eight credits a minute and 800 a day. The six priceable symbols cost six
 * credits a refresh, so a 90-second cycle spends four credits a minute — under
 * the per-minute ceiling with room left for the chart, which draws on the same
 * daily budget. A faster cycle is a paid-plan decision, not a code change: the
 * desk would simply start answering 429 and freeze its prices.
 */
const QUOTE_CACHE_SECONDS = 90;

/** Canonical symbols the desk trades, priceable or not. */
const DESK_SYMBOLS = SYMBOLS.map((s) => s.canonical);

function json(body: unknown, status: number, cacheSeconds?: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": cacheSeconds ? `private, max-age=${cacheSeconds}` : "no-store",
    },
  });
}

/**
 * `caches.default` is the Workers cache. The DOM `CacheStorage` type wins in
 * this project's `lib` and has no `default`, so the cast states what the
 * runtime provides; the guard covers any build where it is absent.
 */
function workerCache(): Cache | undefined {
  if (typeof caches === "undefined") return undefined;
  return (caches as unknown as { default?: Cache }).default;
}

const QUOTES_KEY = new Request("https://quotes.internal/twelvedata/all", { method: "GET" });

export async function GET(request: Request) {
  // Access control first, before any work that spends a credit.
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) {
    return json({ error: "unauthenticated" }, 401);
  }

  const apiKey = env.TWELVEDATA_API_KEY;
  if (!apiKey) {
    // Not an error. No key configured means the desk stays on simulated
    // prices, and every figure derived from them is labelled as such.
    return json({ error: "not-configured" }, 503);
  }

  const cache = workerCache();
  const cached = await cache?.match(QUOTES_KEY);
  if (cached) {
    const payload = (await cached.json().catch(() => null)) as QuoteSnapshot | null;
    if (payload?.quotes) return json(payload, 200, QUOTE_CACHE_SECONDS);
  }

  try {
    const quotes = await fetchQuotes({ apiKey, signal: request.signal });

    const bySymbol: Record<string, Quote> = {};
    for (const quote of quotes) bySymbol[quote.symbol] = quote;

    const payload: QuoteSnapshot = {
      quotes: bySymbol,
      // Measured against everything the desk trades, not against what the
      // vendor happens to cover, so a symbol with no confirmed mapping is
      // reported as unpriced rather than quietly omitted.
      unsupported: DESK_SYMBOLS.filter((s) => !bySymbol[s]),
      fetchedAt: Date.now(),
      source: "Twelve Data",
    };

    const stored = json(payload, 200);
    stored.headers.set("cache-control", `max-age=${QUOTE_CACHE_SECONDS}`);
    await cache?.put(QUOTES_KEY, stored);

    return json(payload, 200, QUOTE_CACHE_SECONDS);
  } catch (error) {
    if (error instanceof QuoteFeedError) {
      const status =
        error.kind === "rate-limited" ? 429 : error.kind === "unauthorized" ? 502 : 503;
      // The upstream message can name the key or the plan, so it goes to the
      // Worker log for the operator and never into the response body.
      console.warn(`[quotes] ${error.kind} — ${error.message}`);
      return json({ error: error.kind }, status);
    }
    console.error("[quotes] unexpected failure", error);
    return json({ error: "unavailable" }, 503);
  }
}
