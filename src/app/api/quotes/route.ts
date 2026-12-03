import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { QuoteFeedError, type Quote, type QuoteSnapshot } from "@/lib/quotes/types";
import { CANONICAL_SYMBOLS, fetchQuotes, resolveInstruments } from "@/lib/quotes/providers/oanda";

/**
 * Current market prices for the desk to mark its simulated positions against.
 *
 * Server-side for the same three reasons the candle route is: it holds the
 * credentials, it requires a session so the feed is not an open proxy, and it
 * caches so that several open tabs are one upstream request rather than many.
 *
 * It takes no parameters. That is deliberate — the previous route learned that
 * a caller-supplied window is a cache key a caller can walk, so this one
 * returns every symbol the account can price and lets the client use what it
 * needs. One cache entry, nothing to vary.
 *
 * It serves prices only. There is no order path here or anywhere downstream.
 */

export const dynamic = "force-dynamic";

/**
 * Quotes are cached for a few seconds. Long enough that a desk with several
 * tabs open makes one upstream call, short enough that a scalping desk is not
 * marking risk against a price from a different minute.
 */
const QUOTE_CACHE_SECONDS = 5;

/**
 * The instrument list changes when OANDA changes its product range, which is
 * not something that happens within a session.
 */
const INSTRUMENT_CACHE_SECONDS = 3600;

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

const QUOTES_KEY = new Request("https://quotes.internal/oanda/all", { method: "GET" });
const INSTRUMENTS_KEY = new Request("https://quotes.internal/oanda/instruments", { method: "GET" });

async function cachedInstruments(
  cache: Cache | undefined,
  creds: { token: string; accountId: string; signal?: AbortSignal },
): Promise<Record<string, string>> {
  const hit = await cache?.match(INSTRUMENTS_KEY);
  if (hit) {
    const parsed = (await hit.json().catch(() => null)) as Record<string, string> | null;
    if (parsed) return parsed;
  }
  const resolved = await resolveInstruments(creds);
  const stored = json(resolved, 200);
  stored.headers.set("cache-control", `max-age=${INSTRUMENT_CACHE_SECONDS}`);
  await cache?.put(INSTRUMENTS_KEY, stored);
  return resolved;
}

export async function GET(request: Request) {
  // Access control first, before any work that spends an upstream request.
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) {
    return json({ error: "unauthenticated" }, 401);
  }

  const token = env.OANDA_API_TOKEN;
  const accountId = env.OANDA_ACCOUNT_ID;
  if (!token || !accountId) {
    // Not an error. No feed configured means the desk stays on simulated
    // prices, and every figure derived from them is labelled as such.
    return json({ error: "not-configured" }, 503);
  }

  const cache = workerCache();
  const cached = await cache?.match(QUOTES_KEY);
  if (cached) {
    const payload = (await cached.json().catch(() => null)) as QuoteSnapshot | null;
    if (payload?.quotes) return json(payload, 200, QUOTE_CACHE_SECONDS);
  }

  const creds = { token, accountId, signal: request.signal };

  try {
    const instruments = await cachedInstruments(cache, creds);
    const quotes = await fetchQuotes({ ...creds, instruments });

    const bySymbol: Record<string, Quote> = {};
    for (const quote of quotes) bySymbol[quote.symbol] = quote;

    const payload: QuoteSnapshot = {
      quotes: bySymbol,
      unsupported: CANONICAL_SYMBOLS.filter((s) => !bySymbol[s]),
      fetchedAt: Date.now(),
      source: "OANDA practice",
    };

    const stored = json(payload, 200);
    stored.headers.set("cache-control", `max-age=${QUOTE_CACHE_SECONDS}`);
    await cache?.put(QUOTES_KEY, stored);

    return json(payload, 200, QUOTE_CACHE_SECONDS);
  } catch (error) {
    if (error instanceof QuoteFeedError) {
      const status =
        error.kind === "rate-limited"
          ? 429
          : error.kind === "unauthorized" || error.kind === "misconfigured"
            ? 502
            : 503;
      // The upstream message can name the account or the token, so it goes to
      // the Worker log for the operator and never into the response body.
      console.warn(`[quotes] ${error.kind} — ${error.message}`);
      return json({ error: error.kind }, status);
    }
    console.error("[quotes] unexpected failure", error);
    return json({ error: "unavailable" }, 503);
  }
}
