import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { QUOTE_CACHE_SECONDS, loadQuotes, statusForFailure } from "@/lib/quotes/server";

/**
 * Current market prices.
 *
 * The desk no longer reads this to mark its own positions — the bot does that
 * for itself inside its Durable Object, with no tab open. What is left here is
 * the chart and anything else in the page that wants a price directly, so the
 * route stays, now as a thin authenticated wrapper around the same loader the
 * bot uses. One implementation, one cache, one set of prices.
 *
 * It takes no parameters. That is deliberate — the previous route learned that
 * a caller-supplied window is a cache key a caller can walk, so this one
 * returns every symbol the account can price and lets the client use what it
 * needs. One cache entry, nothing to vary.
 *
 * It serves prices only. There is no order path here or anywhere downstream.
 */

export const dynamic = "force-dynamic";

function json(body: unknown, status: number, cacheSeconds?: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": cacheSeconds ? `private, max-age=${cacheSeconds}` : "no-store",
    },
  });
}

export async function GET(request: Request) {
  // Access control first, before any work that spends an upstream request.
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) {
    return json({ error: "unauthenticated" }, 401);
  }

  const result = await loadQuotes(request.signal);
  if (!result.ok) {
    // `not-configured` is not an error: a desk with no feed stays on simulated
    // prices and labels every figure derived from them.
    return json({ error: result.kind }, statusForFailure(result.kind));
  }

  return json(result.snapshot, 200, QUOTE_CACHE_SECONDS);
}
