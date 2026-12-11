/**
 * Worker-side verification of an engine request.
 *
 * One exported rule, `verifyEngineRequest`, plus the two pieces it needs that
 * touch the outside world: a comparison that does not leak the token through
 * timing, and a replay store backed by D1.
 *
 * Everything here is injected rather than imported from `cloudflare:workers`.
 * That is not ceremony: `vitest.config.ts` runs tests in plain Node, outside
 * workerd, deliberately — and a verifier that could only be exercised inside a
 * Worker would be a verifier nobody exercises. The route does the binding; this
 * file does the rule.
 *
 * It fails closed everywhere. Every path that cannot reach a confident "yes"
 * returns a refusal, including the paths where the fault is ours — no token
 * configured, replay store unreachable. A verifier that answers "probably
 * fine" under failure is worse than no verifier, because it is trusted.
 */

import { engineIdentityFor } from "./authorization";
import {
  CLOCK_SKEW_MS,
  ENGINE_HEADERS,
  NONCE_PATTERN,
  NONCE_TTL_MS,
  REQUEST_ID_PATTERN,
  type EngineRefused,
  type EngineVerification,
  type NonceStore,
} from "./types";

/* ------------------------------------------------- constant-time compare */

/**
 * The HMAC key the comparison runs under. One per isolate, never persisted.
 *
 * Random and private, which is the point: the attacker cannot predict what
 * either side of the comparison hashes to, so a partial match in the digests
 * tells them nothing about a partial match in the tokens.
 */
let comparisonKey: Promise<CryptoKey> | null = null;

function keyForComparison(): Promise<CryptoKey> {
  if (!comparisonKey) {
    const raw = crypto.getRandomValues(new Uint8Array(32));
    comparisonKey = crypto.subtle.importKey(
      "raw",
      raw,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
  }
  return comparisonKey;
}

/**
 * Compares two secrets without leaking which one it is through timing.
 *
 * The honest description, because the brief for this phase asked for one and
 * because "constant-time" is claimed far more often than it is earned:
 *
 * Both inputs are HMAC-SHA256'd under a random per-isolate key, and the two
 * 32-byte digests are compared with a fixed 32-iteration XOR accumulation. The
 * loop is genuinely independent of the inputs — same number of iterations, same
 * work, whatever the tokens are — and because the digests are fixed-length, the
 * comparison also leaks nothing about the *length* of the token, which a naive
 * `a.length === b.length` guard would hand over immediately.
 *
 * What is NOT claimed: that WebCrypto's own HMAC is formally constant-time.
 * It is not specified to be, in workerd or in Node, and no amount of care in
 * this file changes that. What the construction does guarantee is that any
 * timing variation is over data the attacker does not control and cannot
 * predict, which is what makes the leak unexploitable rather than merely small.
 *
 * `crypto.subtle.timingSafeEqual` exists in workerd and would be the obvious
 * choice, but it does not exist in Node, and a security primitive that is only
 * exercised in production and never in a test is not an improvement.
 */
export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const key = await keyForComparison();
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.sign("HMAC", key, encoder.encode(a)),
    crypto.subtle.sign("HMAC", key, encoder.encode(b)),
  ]);

  const x = new Uint8Array(left);
  const y = new Uint8Array(right);
  let difference = 0;
  for (let i = 0; i < 32; i += 1) difference |= x[i]! ^ y[i]!;
  return difference === 0;
}

/* --------------------------------------------------------- replay store */

/**
 * The shape of D1 this file needs, and no more.
 *
 * Structural rather than `D1Database`, so the store can be handed a fake in a
 * Node test without dragging the Workers type surface into the test run. The
 * real binding satisfies it.
 */
export interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike;
}

export interface D1ResultLike {
  meta?: { changes?: number };
}

export interface D1Like {
  prepare(sql: string): D1StatementLike;
  batch(statements: D1StatementLike[]): Promise<D1ResultLike[]>;
}

/**
 * Replay protection in D1.
 *
 * The claim *is* the insert. `INSERT OR IGNORE` against a primary key is
 * atomic inside SQLite, so two requests carrying the same nonce cannot both
 * succeed no matter how they interleave or which isolates they arrive on —
 * one reports `changes: 1` and the other `changes: 0`. There is no read-then-
 * write window for them to race in, which is the flaw in every "check if it
 * exists, then store it" version of this, and the reason a module-scope `Map`
 * is not merely non-durable but actually wrong: a Worker runs many isolates
 * and each one would have its own.
 *
 * The expiry sweep rides in the same batch. D1 runs a batch as one
 * transaction, in order, so the delete cannot land between the two halves of
 * someone else's claim. It is cheap — the table holds roughly one row per
 * request inside a five-minute window, which at the agent's polling rate is
 * single digits.
 *
 * Any failure throws, and the caller refuses the request. That is deliberate:
 * if we cannot tell whether a nonce is a replay, we do not get to guess.
 */
export function d1NonceStore(db: D1Like): NonceStore {
  return {
    async claim(nonce: string, expiresAt: number): Promise<boolean> {
      // Derived rather than read from a clock, so the sweep is a pure function
      // of the claim it travels with and a test can pin it.
      const cutoff = expiresAt - NONCE_TTL_MS;

      const results = await db.batch([
        db.prepare("DELETE FROM engine_nonce WHERE expires_at < ?").bind(cutoff),
        db
          .prepare("INSERT OR IGNORE INTO engine_nonce (nonce, expires_at) VALUES (?, ?)")
          .bind(nonce, expiresAt),
      ]);

      const changes = results[1]?.meta?.changes;
      if (typeof changes !== "number") {
        // D1 answered in a shape we do not understand. Fail closed rather than
        // assume the insert worked.
        throw new Error("engine nonce store returned no change count");
      }
      return changes === 1;
    },
  };
}

/* ---------------------------------------------------------- the rule */

export interface VerifyDependencies {
  /** The configured `ENGINE_AGENT_TOKEN`, or null/undefined when unset. */
  token: string | null | undefined;
  nonces: NonceStore;
  /** Injected so tests can pin the clock. Defaults to the real one. */
  now?: number;
}

const refuse = (reason: EngineRefused["reason"], status: EngineRefused["status"]): EngineRefused => ({
  ok: false,
  reason,
  status,
});

/**
 * The shortest token that may be configured.
 *
 * A short token is a configuration mistake rather than an attack, and it
 * should fail at the Worker rather than quietly protect nothing. 32 characters
 * is the length of the generator in the protocol document.
 */
export const MIN_TOKEN_LENGTH = 32;

/**
 * Is this request from our engine, and is it fresh and unrepeated?
 *
 * The order of the checks is load-bearing and is not the order the fields
 * appear in the request:
 *
 *   1. Is a token configured at all? If not, the protocol is off and nothing
 *      can authenticate. 503, not 401 — the fault is ours.
 *   2. Authorization header, then its format, then the token itself.
 *   3. Metadata presence and format. Cheap, and writes nothing.
 *   4. The nonce claim, LAST, because it is the only step that writes.
 *
 * Step 4 being last is the point of the ordering. If the nonce were claimed
 * before the token were checked, anyone who could reach the route could fill
 * the replay table with rows — a free write amplifier pointed at our D1,
 * costing the attacker one request each. Authenticate first, then spend.
 */
export async function verifyEngineRequest(
  request: Request,
  deps: VerifyDependencies,
): Promise<EngineVerification> {
  const { token, nonces } = deps;
  const now = deps.now ?? Date.now();

  if (!token || token.length < MIN_TOKEN_LENGTH) {
    return refuse("no-token-configured", 503);
  }

  const authorization = request.headers.get(ENGINE_HEADERS.authorization);
  if (!authorization) return refuse("missing-authorization", 401);

  // Exactly "Bearer " then the token. Not case-insensitive on the scheme by
  // accident: it is matched case-insensitively on purpose, because RFC 7235
  // says the scheme is, and a client that sends "bearer" is not an attacker.
  const match = /^Bearer[ ]+(\S+)$/i.exec(authorization.trim());
  if (!match) return refuse("malformed-authorization", 401);

  // One reason for both "wrong token" and "token of a different length". A
  // distinct code for each would hand back the length for free.
  if (!(await timingSafeEqual(match[1]!, token))) return refuse("invalid-token", 401);

  const rawTimestamp = request.headers.get(ENGINE_HEADERS.timestamp);
  const nonce = request.headers.get(ENGINE_HEADERS.nonce);
  const requestId = request.headers.get(ENGINE_HEADERS.requestId);
  if (!rawTimestamp || !nonce || !requestId) return refuse("missing-metadata", 400);

  // Digits only. `Number()` would accept "1e15", " 12 ", "0x10" and "Infinity",
  // every one of which is a timestamp an attacker chose the parser for.
  if (!/^\d{1,15}$/.test(rawTimestamp)) return refuse("malformed-timestamp", 400);
  const timestamp = Number(rawTimestamp);
  if (!Number.isSafeInteger(timestamp)) return refuse("malformed-timestamp", 400);

  // Both directions. A request from the future is as suspect as a stale one,
  // and allowing it would let an attacker park a captured request.
  if (Math.abs(now - timestamp) > CLOCK_SKEW_MS) return refuse("timestamp-outside-window", 401);

  if (!NONCE_PATTERN.test(nonce)) return refuse("malformed-nonce", 400);
  if (!REQUEST_ID_PATTERN.test(requestId)) return refuse("malformed-request-id", 400);

  let fresh: boolean;
  try {
    // Expiry is measured from the Worker's clock, not the request's. A request
    // stamped in the past must not be able to buy itself a shorter retention
    // and so a second life once that retention lapses.
    fresh = await nonces.claim(nonce, now + NONCE_TTL_MS);
  } catch {
    // The store is unreachable or answered strangely. We cannot tell a replay
    // from a first sighting, so this is a refusal and never an acceptance.
    return refuse("nonce-store-unavailable", 503);
  }
  if (!fresh) return refuse("replayed-nonce", 409);

  // Resolved from the credential that just passed, never from the request
  // body. With one shared token this is a constant; the shape is what lets
  // per-engine tokens arrive later without touching a single route.
  return { ok: true, metadata: { timestamp, nonce, requestId }, engineId: engineIdentityFor(token) };
}

/* ----------------------------------------------------------- the token */

/** The one key this reads. Declared nowhere else, deliberately — see below. */
interface EngineEnv {
  ENGINE_AGENT_TOKEN?: string;
}

/**
 * The configured agent token, or null when there is none.
 *
 * Typed against its own interface rather than `Env`, and read defensively,
 * because `ENGINE_AGENT_TOKEN` is **not** declared in `cloudflare.config.ts`.
 * That is deliberate and it is the same decision the Exness credentials made
 * for the same reason: `bindings.secret()` declares a secret the Worker
 * *requires*, and `cf deploy` refuses to go out while any declared secret is
 * unset — so adding the line before the value exists would block every
 * unrelated deploy until somebody set it.
 *
 * The line goes in at the moment the operator sets the secret, in the same
 * sitting. Until then this returns null, the routes answer 503, and
 * `/api/engine/status` reports `unconfigured`, which is the truth.
 */
export function engineTokenFrom(env: unknown): string | null {
  const { ENGINE_AGENT_TOKEN } = (env ?? {}) as EngineEnv;
  return ENGINE_AGENT_TOKEN && ENGINE_AGENT_TOKEN.length > 0 ? ENGINE_AGENT_TOKEN : null;
}
