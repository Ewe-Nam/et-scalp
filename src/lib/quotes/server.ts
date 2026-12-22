import { env } from "cloudflare:workers";
import { QuoteFeedError, type Quote, type QuoteFailureKind, type QuoteSnapshot } from "./types";
import { cacheScope, cachedInstruments, instrumentsKey, workerCache } from "./instruments";
import { CANONICAL_SYMBOLS, fetchQuotes } from "./providers/oanda";

/**
 * Reading the price feed, once, for anything on the server that needs it.
 *
 * This used to live inside the `/api/quotes` route handler, which was fine
 * while a browser tab was the only thing that ever asked. The bot runs in a
 * Durable Object now and has to price its own positions with no tab open, so
 * the work had to come out of the route. Two copies would have been the worse
 * outcome by far: the cache key, the instrument resolution and the failure
 * taxonomy all have to agree, or the desk and the bot end up marking the same
 * position against different numbers.
 *
 * The route is now a thin wrapper around this. The Durable Object calls it
 * directly.
 */

/** Quotes are cached briefly so several readers make one upstream call. */
export const QUOTE_CACHE_SECONDS = 5;

/**
 * Longest a quote read may take. The desk waits for it before managing open
 * positions, so a feed that accepts the request and never answers must become
 * a named failure rather than a stopped loop.
 */
const TIMEOUT_MS = 5_000;

export type QuoteResult =
  | { ok: true; snapshot: QuoteSnapshot }
  | { ok: false; kind: QuoteFailureKind };

/**
 * Current prices, or a named reason there are none.
 *
 * `not-configured` is deliberately not an error: a desk with no OANDA
 * credentials is a working desk on simulated prices, and the caller is
 * expected to say so on screen rather than show an outage.
 */
export async function loadQuotes(signal?: AbortSignal): Promise<QuoteResult> {
  const token = env.OANDA_API_TOKEN;
  const accountId = env.OANDA_ACCOUNT_ID;
  if (!token || !accountId) return { ok: false, kind: "not-configured" };

  const cache = workerCache();
  const scope = await cacheScope(accountId);
  const quotesKey = new Request(`https://quotes.internal/v2/oanda/${scope}/all`, { method: "GET" });

  const cached = await cache?.match(quotesKey);
  if (cached) {
    const payload = (await cached.json().catch(() => null)) as QuoteSnapshot | null;
    if (payload?.quotes) return { ok: true, snapshot: payload };
  }

  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const creds = { token, accountId, signal: signal ? AbortSignal.any([signal, timeout]) : timeout };

  try {
    const instruments = await cachedInstruments(cache, instrumentsKey(scope), creds);
    const { quotes, problems } = await fetchQuotes({ ...creds, instruments });

    const bySymbol: Record<string, Quote> = {};
    for (const quote of quotes) bySymbol[quote.symbol] = quote;

    const snapshot: QuoteSnapshot = {
      quotes: bySymbol,
      unsupported: CANONICAL_SYMBOLS.filter((s) => !bySymbol[s]),
      problems,
      fetchedAt: Date.now(),
      source: "OANDA practice",
    };

    const stored = new Response(JSON.stringify(snapshot), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": `max-age=${QUOTE_CACHE_SECONDS}`,
      },
    });
    await cache?.put(quotesKey, stored);

    return { ok: true, snapshot };
  } catch (error) {
    if (error instanceof QuoteFeedError) {
      // The upstream message can name the account or the token, so it goes to
      // the Worker log for the operator and never to a caller.
      console.warn(`[quotes] ${error.kind} - ${error.message}`);
      return { ok: false, kind: error.kind };
    }
    console.error("[quotes] unexpected failure", error);
    return { ok: false, kind: "unavailable" };
  }
}

/** HTTP status for a failure kind, for the route that still serves quotes. */
export function statusForFailure(kind: QuoteFailureKind): number {
  if (kind === "not-configured") return 503;
  if (kind === "rate-limited") return 429;
  if (kind === "unauthorized" || kind === "misconfigured") return 502;
  return 503;
}
