/**
 * The proposal ledger: one durable record per decided proposal.
 *
 * Master 03 deduplicated with a 200-entry array inside the desk's state blob.
 * That was honest about being bounded but wrong in three ways that matter:
 *
 *  1. It recorded that an id had been seen, not **what was decided**. A retry
 *     after a lost response got `duplicate` instead of the original answer, so
 *     an agent that never saw the first reply could not learn whether a
 *     position had been opened.
 *  2. It did not record **what was proposed**. The same id carrying a
 *     different trade was swallowed as a duplicate — the one case where
 *     silence is the worst possible answer.
 *  3. The check and the write were separated by a D1 call. Durable Object
 *     input gates close around *storage* operations, not around an outbound
 *     fetch, so two concurrent copies of the same proposal could both pass the
 *     check before either wrote. Two positions, one proposal.
 *
 * This module is the data half of the fix; `bot.ts` holds the atomic half.
 * Everything here is pure and therefore testable without a Durable Object.
 */

import type { Proposal, ProposalRecord } from "../engine/types";

/** One decided proposal, as stored. */
export interface LedgerEntry {
  /** Of the proposal's contents, excluding its id. See `fingerprint`. */
  fingerprint: string;
  /** The decision itself, replayed verbatim to a retry. */
  record: ProposalRecord;
  decidedAt: number;
}

/**
 * How long a decided proposal id is remembered. **This is the guarantee, and
 * it is bounded — it is not "forever".**
 *
 * 24 hours. The number is chosen against the two horizons it has to cover:
 *
 *  - Proposal validity. `expiresAt` is capped at **10 minutes** from
 *    `createdAt` by the edge validator, so a proposal older than that is
 *    refused as expired whether or not the ledger still remembers it. 24 hours
 *    is 144× that cap.
 *  - Retry horizon. The agent does not retry on its own; a retry is an
 *    operator action, measured in minutes.
 *
 * So: a proposal id decided within the last 24 hours cannot be decided twice.
 * Past 24 hours the record may be pruned, and the same id could in principle
 * be accepted again — but only carrying a proposal that is itself fresh, which
 * is a new trade with a recycled name rather than a duplicate of the old one.
 *
 * Stated this plainly because the previous phase's documentation described a
 * bounded mechanism in unbounded language, and that is the kind of claim that
 * gets believed right up until it is tested.
 */
export const LEDGER_RETENTION_MS = 24 * 60 * 60 * 1000;

/** How often expired entries are swept. Lazy: there is no timer for this. */
export const LEDGER_PRUNE_INTERVAL_MS = 60 * 60 * 1000;

/** Storage key prefix. Entries live beside the desk state, not inside it. */
export const LEDGER_PREFIX = "proposal:";

/** When the ledger was last swept. */
export const LEDGER_PRUNED_AT_KEY = "proposalPrunedAt";

export function ledgerKey(proposalId: string): string {
  return LEDGER_PREFIX + proposalId;
}

/**
 * A stable digest of everything a proposal says except its own id.
 *
 * The id is excluded because the id is the key — including it would make every
 * fingerprint trivially unique and the conflict check meaningless.
 *
 * `createdAt` and `expiresAt` **are** included. A proposal with new timestamps
 * is a new proposal: it would be admitted against different freshness, and
 * against prices that have moved. Excluding them would make "same id, same
 * trade, different hour" look like a retry of something already decided, and
 * the whole purpose of the conflict check is to refuse to guess about that.
 *
 * The practical consequence is deliberate and documented in the Python
 * harness: re-running the fixed test fixture, which keeps a constant id and
 * refreshes its timestamps, is answered `idempotency-conflict` rather than
 * `duplicate`. That is the correct answer — it is a different proposal wearing
 * a used name — and it is a useful thing for an operator to be told.
 */
export async function fingerprint(proposal: Proposal): Promise<string> {
  // Field order fixed here rather than taken from the object, because
  // `JSON.stringify` preserves insertion order and two structurally identical
  // proposals built in different orders must not hash differently.
  const canonical = JSON.stringify([
    proposal.deskId,
    proposal.symbol,
    proposal.direction,
    proposal.entryType,
    proposal.entryPrice,
    proposal.stopLoss,
    [...proposal.takeProfits],
    proposal.strategyId,
    proposal.regime,
    proposal.setupScore,
    proposal.createdAt,
    proposal.expiresAt,
  ]);

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type ClaimVerdict =
  /** Never decided. Proceed, then write the entry. */
  | { kind: "fresh" }
  /** Decided before, with the same contents. Replay the original answer. */
  | { kind: "replay"; entry: LedgerEntry }
  /** Decided before, with different contents. Refuse, decide nothing. */
  | { kind: "conflict"; entry: LedgerEntry };

/**
 * What to do about a proposal, given whatever the ledger already holds.
 *
 * Pure, so the three-way decision can be tested exhaustively without a Durable
 * Object, a network, or a clock.
 */
export function classifyClaim(
  prior: LedgerEntry | undefined,
  incoming: string,
): ClaimVerdict {
  if (!prior) return { kind: "fresh" };
  if (prior.fingerprint === incoming) return { kind: "replay", entry: prior };
  return { kind: "conflict", entry: prior };
}

/**
 * Which stored keys are old enough to drop.
 *
 * Takes the entries rather than reaching for storage so the retention rule is
 * testable on its own, and so the caller decides how much to list at once.
 */
export function expiredLedgerKeys(
  entries: Map<string, LedgerEntry>,
  now: number,
  retentionMs: number = LEDGER_RETENTION_MS,
): string[] {
  const stale: string[] = [];
  for (const [key, entry] of entries) {
    // Defensive: an entry with a missing or nonsense timestamp is swept rather
    // than kept forever, because a record nobody can age out is a leak.
    const decidedAt = typeof entry?.decidedAt === "number" ? entry.decidedAt : 0;
    if (now - decidedAt > retentionMs) stale.push(key);
  }
  return stale;
}

/* ------------------------------------------------------------- sweeping */

/**
 * The slice of Durable Object storage a sweep needs.
 *
 * Narrow on purpose. The sweep is the one piece of ledger handling that can
 * destroy a guarantee rather than merely fail to uphold one, so it is written
 * against an interface a test can drive rather than hidden inside a class
 * that only workerd can instantiate.
 */
export interface LedgerStore {
  get<T>(key: string): Promise<T | undefined>;
  list<T>(options: { prefix: string }): Promise<Map<string, T>>;
  delete(keys: string[]): Promise<unknown>;
  put(key: string, value: unknown): Promise<unknown>;
}

/**
 * Runs `fn` with no other event delivered to the object meanwhile.
 *
 * In production this is `ctx.blockConcurrencyWhile`. It is a parameter so the
 * sweep's use of it is part of the function under test, rather than something
 * a caller is trusted to remember.
 */
export type ConcurrencyGate = <T>(fn: () => Promise<T>) => Promise<T>;

/** What a sweep did, for tests and for logging. */
export interface SweepResult {
  /** Keys removed. */
  swept: string[];
  /** True when the rate limit held and nothing was listed. */
  rateLimited: boolean;
}

/**
 * One sweep, assuming the caller has already closed the gate.
 *
 * Separated from `pruneLedger` only so the unsafe ordering can be exercised
 * directly in a test: calling this WITHOUT a gate is the bug, and a test that
 * can reproduce the bug is the only way to know the fix is doing anything.
 */
export async function sweepLedger(store: LedgerStore, now: number): Promise<SweepResult> {
  const last = (await store.get<number>(LEDGER_PRUNED_AT_KEY)) ?? 0;
  if (now - last < LEDGER_PRUNE_INTERVAL_MS) return { swept: [], rateLimited: true };

  const entries = await store.list<LedgerEntry>({ prefix: LEDGER_PREFIX });
  const stale = expiredLedgerKeys(entries, now);
  if (stale.length > 0) await store.delete(stale);
  await store.put(LEDGER_PRUNED_AT_KEY, now);
  return { swept: stale, rateLimited: false };
}

/**
 * Prune the ledger without any chance of deleting a claim that is still live.
 *
 * The whole sweep — the rate-limit read, the listing, the expiry decision and
 * the delete — happens inside one gate. That is the correction, and the
 * reason for it is a race that could silently undo idempotency:
 *
 *   1. the sweep lists the prefix and sees `proposal:X`, expired;
 *   2. the gate is open between storage calls, so other events are delivered;
 *   3. a new proposal reusing id `X` is decided and writes a FRESH entry at
 *      `proposal:X`, opening a position;
 *   4. the sweep deletes `proposal:X` on the strength of its stale listing;
 *   5. a retry of `X` finds no claim, is treated as new, and opens a second
 *      position for one proposal.
 *
 * Inside the gate, step 3 cannot happen between steps 1 and 4. Keeping the
 * rate-limit read inside it is what makes two concurrent sweeps safe: they
 * serialise, and the second sees the timestamp the first wrote.
 *
 * Failures are swallowed by design. A sweep that does not happen costs
 * storage; a sweep that throws would fail a proposal already decided and
 * already persisted. The error is returned rather than only logged so a
 * caller — or a test — can tell the difference between "nothing to do" and
 * "could not look".
 */
export async function pruneLedgerSafely(
  gate: ConcurrencyGate,
  store: LedgerStore,
  now: () => number,
): Promise<SweepResult & { failed?: unknown }> {
  try {
    return await gate(async () => sweepLedger(store, now()));
  } catch (error) {
    return { swept: [], rateLimited: false, failed: error };
  }
}
