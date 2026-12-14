/**
 * Per-account sign-in throttling.
 *
 * Better Auth already rate-limits `/sign-in/email`, but its key is
 * `${ip}|${path}` (`@better-auth/core/utils/ip`), so the budget is spent per
 * source address. An attacker with a pool of addresses — a botnet, a cloud
 * range, anything cheap — gets five fresh attempts per address against the
 * same account, and the per-IP limit never notices. This module adds the
 * missing half: a budget that belongs to the *account being attempted*, so
 * guessing one password is bounded no matter how many addresses it comes from.
 *
 * Four things shape the design.
 *
 * **It must not become a denial of service.** A permanent lockout would mean
 * anyone who knows the operator's address can keep them out of their own desk
 * for ever. So the window is fixed rather than sliding: `lastRequest` is the
 * first attempt in the window and is never pushed forward by later ones. A
 * locked account is locked for at most `windowMs` from that first attempt,
 * whatever the attacker does in between.
 *
 * **It must not reveal who has an account.** The counter is consumed before
 * the credential is checked and for every address alike, registered or not, so
 * a 429 says the same thing in both cases. The caller must answer with one
 * message for both.
 *
 * **It must survive isolates.** Cloudflare runs many, and an in-memory
 * counter in any one of them would be a counter the next request never sees.
 * The row lives in D1 and the increment is a single atomic statement.
 *
 * **It must not store what it is counting.** The key is a salted hash, so a
 * read of the table shows how often some address was tried and never which.
 * The salt is the Worker's own signing secret, which makes the hash useless to
 * anyone who has the table but not the secret.
 *
 * The decision itself is pure and lives here; the SQL that applies it mirrors
 * `stepAttempt` exactly, and `account-limit.test.ts` holds them to that.
 */

/** One stored bucket: how many attempts, and when the window opened. */
export type AttemptRow = {
  count: number;
  lastRequest: number;
};

export type LimitRule = {
  /** Length of the fixed window, in milliseconds. */
  windowMs: number;
  /** Attempts allowed within it. The (max + 1)th is refused. */
  max: number;
};

/**
 * Ten attempts a quarter of an hour, per account.
 *
 * Generous for a person — the operator who mistypes twice and then fetches the
 * right password from a manager never comes near it — and ruinous for a guess
 * loop, which gets 960 tries a day against a 12-character minimum instead of
 * as many as it has addresses.
 *
 * A successful sign-in clears the bucket, so only failures accumulate.
 */
export const SIGN_IN_ACCOUNT_RULE: LimitRule = {
  windowMs: 15 * 60 * 1000,
  max: 10,
};

/** The prefix that keeps these rows apart from Better Auth's own. */
export const ACCOUNT_KEY_PREFIX = "signin-account|";

/**
 * What the stored row becomes when one attempt is counted against it.
 *
 * The window is fixed, not sliding: once a window is open, `lastRequest`
 * stays where it is until the window ends. That is the whole reason a locked
 * account always recovers.
 */
export function stepAttempt(row: AttemptRow | null, now: number, rule: LimitRule): AttemptRow {
  if (!row) return { count: 1, lastRequest: now };
  if (now - row.lastRequest >= rule.windowMs) return { count: 1, lastRequest: now };
  return { count: row.count + 1, lastRequest: row.lastRequest };
}

export type Judgement = {
  allowed: boolean;
  /** Whole seconds until the window ends. Zero when allowed. */
  retryAfterSeconds: number;
};

/** Whether the row that `stepAttempt` just produced may proceed. */
export function judgeAttempt(row: AttemptRow, now: number, rule: LimitRule): Judgement {
  if (row.count <= rule.max) return { allowed: true, retryAfterSeconds: 0 };
  const endsAt = row.lastRequest + rule.windowMs;
  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil((endsAt - now) / 1000)),
  };
}

/** Lower-case and trim, exactly as Better Auth does before its own lookup. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * The storage key for an address: a salted SHA-256, hex, behind the prefix.
 *
 * Note what is *not* here — no IP, no path, nothing about where the attempt
 * came from. That is the point: every attempt on one account shares a bucket
 * however it arrives.
 */
export async function accountKey(email: string, salt: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}\n${normalizeEmail(email)}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${ACCOUNT_KEY_PREFIX}${hex}`;
}
