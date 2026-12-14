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
 * The limit that actually fires: ten attempts a quarter of an hour from one
 * network against one account.
 *
 * Keyed on the account *and* the attacker's subnet, for a reason worth
 * stating. A limit on the account alone is a lockout anyone can trigger: a
 * stranger who knows the operator's address spends ten attempts, and the
 * operator cannot sign in to their own desk until the window ends — then the
 * stranger does it again, for ever. Scoping the bucket to the source network
 * means an attacker's attempts lock the attacker's network. The operator,
 * signing in from somewhere else, has their own untouched bucket.
 *
 * A subnet rather than a single address because a single address is free to
 * change. /24 and /48 are the smallest blocks an attacker cannot trivially
 * move within.
 */
export const SIGN_IN_SUBNET_RULE: LimitRule = {
  windowMs: 15 * 60 * 1000,
  max: 10,
};

/**
 * The backstop, for an attack spread across so many networks that no single
 * subnet bucket ever fills.
 *
 * Deliberately far above anything a person or a small attacker reaches, so
 * that in ordinary life it never fires at all. It exists to put a ceiling on
 * the genuinely distributed case — a botnet with a thousand addresses gets
 * roughly ten thousand tries a day against a twelve-character minimum rather
 * than as many as it cares to make.
 *
 * The residual risk is stated rather than designed away: an attacker who can
 * sustain more than a hundred attempts a quarter-hour from many networks can
 * hold the operator out in fifteen-minute stretches. That is a real attack in
 * progress, the lockout is bounded and self-clearing, and the alternative —
 * no ceiling at all — is unbounded guessing. A second factor is the answer to
 * that trade, and it is not in this build.
 */
export const SIGN_IN_ACCOUNT_RULE: LimitRule = {
  windowMs: 15 * 60 * 1000,
  max: 100,
};

/** The prefix that keeps these rows apart from Better Auth's own. */
export const ACCOUNT_KEY_PREFIX = "signin-account|";

/** The prefix for the per-account, per-subnet rows. */
export const SUBNET_KEY_PREFIX = "signin-subnet|";

/**
 * The network block an address belongs to: /24 for IPv4, /48 for IPv6.
 *
 * An unreadable or absent address collapses to one shared bucket rather than
 * to none. Cloudflare always sets `cf-connecting-ip` and overwrites whatever
 * the client sent, so this should not arise — but if it ever did, the safe
 * failure is for those attempts to share a limit, not to escape one.
 */
export function subnetOf(ip: string | null | undefined): string {
  const value = (ip ?? "").trim().toLowerCase();
  if (!value) return "unknown";

  if (value.includes(":")) {
    const hextets = expandIPv6(value);
    if (!hextets) return "unknown";
    // An IPv4-mapped address is an IPv4 address wearing a hat; group it with
    // the IPv4 block it really is, or ::ffff:a.b.c.d would get its own bucket.
    if (hextets.mappedIPv4) return subnetOf(hextets.mappedIPv4);
    return `${hextets.groups.slice(0, 3).join(":")}::/48`;
  }

  const octets = value.split(".");
  if (octets.length !== 4) return "unknown";
  if (!octets.every((o) => /^\d{1,3}$/.test(o) && Number(o) <= 255)) return "unknown";
  return `${octets.slice(0, 3).join(".")}.0/24`;
}

/**
 * Expand an IPv6 address to its eight groups, each without leading zeros.
 *
 * Written out rather than done with `split(":")` because `::` stands for a
 * run of zero groups whose length depends on the rest of the address. Slicing
 * the raw split would make `2001::1` and `2001:0:0:1::5` — the same /48 —
 * produce different keys, and two keys where there should be one is a bucket
 * an attacker can step between.
 */
function expandIPv6(value: string): { groups: string[]; mappedIPv4?: string } | null {
  const halves = value.split("::");
  if (halves.length > 2) return null;

  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 ? (halves[1] ? halves[1].split(":") : []) : [];
  const all = [...head, ...tail];

  // A trailing dotted quad is an embedded IPv4 address and occupies two groups.
  let mappedIPv4: string | undefined;
  let embedded = 0;
  const last = all.at(-1);
  if (last?.includes(".")) {
    mappedIPv4 = last;
    embedded = 1;
  }

  const literal = all.length - (mappedIPv4 ? 1 : 0);
  const occupied = literal + embedded * 2;

  if (halves.length === 1) {
    if (occupied !== 8) return null;
  } else if (occupied > 7) {
    // `::` must stand for at least one group.
    return null;
  }

  const groups = [...head];
  if (halves.length === 2) {
    groups.push(...Array(8 - occupied).fill("0"));
  }
  groups.push(...tail);

  const normalized: string[] = [];
  for (const group of groups) {
    if (group.includes(".")) {
      if (group !== mappedIPv4) return null;
      continue;
    }
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    normalized.push(group.replace(/^0+(?=.)/, ""));
  }

  return mappedIPv4 ? { groups: normalized, mappedIPv4 } : { groups: normalized };
}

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
  return `${ACCOUNT_KEY_PREFIX}${await digest(salt, normalizeEmail(email))}`;
}

/**
 * The storage key for one account as attempted from one network.
 *
 * The subnet is inside the hash along with the address, so the table shows
 * neither who was tried nor from where.
 */
export async function subnetKey(
  email: string,
  ip: string | null | undefined,
  salt: string,
): Promise<string> {
  const scope = `${normalizeEmail(email)}\n${subnetOf(ip)}`;
  return `${SUBNET_KEY_PREFIX}${await digest(salt, scope)}`;
}

async function digest(salt: string, scope: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}\n${scope}`);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
