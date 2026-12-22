import { resolveInstruments, type Instrument } from "./providers/oanda";

/**
 * The account's tradeable instrument list, cached in the Worker for an hour.
 *
 * Shared by the quote and candle routes rather than written twice. Both need
 * the same answer to the same question - what does OANDA call this symbol, for
 * THIS account - and the hour-long cache is exactly the sort of thing that goes
 * subtly wrong when two copies drift apart.
 *
 * The key carries the account id, which matters more than it looks. OANDA
 * scopes both pricing and the instrument list to an account, so a constant key
 * keeps serving the previous account's answer after the credentials change: a
 * desk pointed at an account that prices gold, still reporting gold
 * unpriceable, with nothing on screen to suggest the list is stale. That was a
 * real bug, not a hypothetical one.
 *
 * The id is hashed rather than used as-is. A cache key is not a secret, but an
 * account number does not need to be sitting in one either.
 */

const CACHE_SECONDS = 3600;

export interface InstrumentCreds {
  token: string;
  accountId: string;
  signal?: AbortSignal;
}

/** A stable, non-identifying cache scope for one account. */
export async function cacheScope(accountId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(accountId));
  return Array.from(new Uint8Array(digest).slice(0, 8))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function instrumentsKey(scope: string): Request {
  return new Request(`https://quotes.internal/v2/oanda/${scope}/instruments`, { method: "GET" });
}

/** Canonical symbol -> OANDA instrument, for the symbols this account has. */
export async function cachedInstruments(
  cache: Cache | undefined,
  key: Request,
  creds: InstrumentCreds,
): Promise<Record<string, Instrument>> {
  const hit = await cache?.match(key);
  if (hit) {
    const parsed = (await hit.json().catch(() => null)) as Record<string, Instrument> | null;
    if (parsed) return parsed;
  }

  const resolved = await resolveInstruments(creds);
  const stored = new Response(JSON.stringify(resolved), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `max-age=${CACHE_SECONDS}`,
    },
  });
  await cache?.put(key, stored);
  return resolved;
}

/** `caches.default`, or undefined where the runtime has no Worker cache. */
export function workerCache(): Cache | undefined {
  // The DOM `CacheStorage` type wins in this project's `lib` and has no
  // `default`, so the cast states what the runtime actually provides.
  const storage = caches as unknown as { default?: Cache } | undefined;
  return typeof caches !== "undefined" ? storage?.default : undefined;
}
