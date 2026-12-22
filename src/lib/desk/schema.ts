/**
 * The Durable Object's schema lifecycle: migrate, verify, retain, roll back.
 * (Master 04F §§6–8, Phase A4.)
 *
 * Extracted from `DeskBot` for the reason `critical.ts` gives for extracting
 * the gate: a sequence that only exists as private methods on a class that
 * needs workerd to instantiate is a sequence that cannot be tested. A4 §12
 * asks for migration logic kept separate from Durable Object I/O, and A4 §11
 * asks for the strongest practical boundary tests where a real Workers test
 * pool is not available — this is what makes both possible.
 *
 * Everything here takes its storage and its gate as arguments. In production
 * those are `ctx.storage` and `ctx.blockConcurrencyWhile`; under test they
 * are an in-memory map and `serialGate()`. The code that runs is the same
 * code either way, which is the only property that makes the tests worth
 * anything.
 */

import type { Gate } from "./critical";
import type { DeskData } from "./types";
import { countsOf, looksLikeDesk, migrate, SCHEMA_VERSION, validateV2, versionOf } from "./migrate";
import {
  backupKey,
  collectDeletable,
  excessBackups,
  listBackups,
  parseBackupKey,
  verifyBackup,
  FAILURE_KEY,
  TICKS_KEY,
  type BackupStore,
  type MigrationFailure,
} from "./backup";

/** The state key. One blob, as it has always been. */
export const STATE_KEY = "state";

/**
 * Told, **inside the gate**, that a different blob has just become the desk.
 *
 * Whoever holds a copy of the state, or is part-way through work that began
 * on the old one, has to find out before any other event can run. Learning
 * it from the returned promise is too late: the gate has been released by
 * then, and a queued tick can load the stale copy and save it over the state
 * that was just committed. Must be synchronous.
 */
export type OnReplaced = (data: DeskData) => void;

export type SchemaOutcome =
  /** Already at the current version, or nothing stored yet. */
  | { kind: "current" }
  /** Migrated during this call. */
  | { kind: "migrated"; from: number; to: number; backup: string; data: DeskData }
  /** Refused. The old schema is still the active state. */
  | { kind: "refused"; failure: MigrationFailure }
  /** A refusal recorded earlier, not retried. */
  | { kind: "already-refused"; failure: MigrationFailure };

/**
 * Bring stored state up to the current schema, or refuse and change nothing.
 *
 * **Ordering, and the conflict it resolves.** A4 §8 asks for *"a single
 * atomic storage write for the backup and migrated state"* and, separately,
 * for the backup to be *"read back and verified"* **before** the migrated
 * state is committed. Those cannot both be done literally: a value cannot be
 * read back before it is written, and it cannot be written by the same
 * operation that is gated on reading it.
 *
 * This resolves in favour of verification, which is the stronger guarantee
 * and is itself a numbered requirement. The sequence, all inside one gate:
 *
 *   1. write the backup;
 *   2. read it back and compare preservation counts;
 *   3. migrate — pure, no I/O;
 *   4. validate the result structurally;
 *   5. commit the new state and reset the retention counter in one `put`.
 *
 * The property §6.3.5 actually wants is preserved exactly: **the new state
 * is never committed without a verified backup already durable.** A crash
 * between steps 1 and 5 leaves a backup beside a still-v1 state — the
 * recoverable intermediate, from which the next call simply migrates again,
 * because the version is still 1. The opposite order could leave a migrated
 * desk with nothing to go back to, and that is the failure worth designing
 * against.
 */
export async function ensureSchema(
  gate: Gate,
  store: BackupStore,
  now: () => number,
  onReplaced: OnReplaced = () => {},
): Promise<SchemaOutcome> {
  // A refusal already on disk is not retried. A4 §8: "do not retry a
  // deterministic failure on every alarm" — and every refusal this function
  // produces is deterministic in the stored blob, so retrying would burn a
  // backup write and a hash on every tick to reach the same answer.
  const recorded = await store.get<MigrationFailure>(FAILURE_KEY);
  if (recorded) return { kind: "already-refused", failure: recorded };

  const peek = await store.get<DeskData>(STATE_KEY);
  if (peek === undefined || peek === null) return { kind: "current" };
  if (versionOf(peek) >= SCHEMA_VERSION) return { kind: "current" };

  return gate(async (): Promise<SchemaOutcome> => {
    // Re-read inside the gate. Between the peek above and here another event
    // may have migrated already, and the stored version — never the presence
    // of some field A4 happens to add — is the authority on whether there is
    // anything left to do. §6.3.4.
    const data = await store.get<DeskData>(STATE_KEY);
    if (data === undefined || data === null) return { kind: "current" };

    const from = versionOf(data);
    if (from >= SCHEMA_VERSION) return { kind: "current" };

    const refuse = async (reason: string, detail: string): Promise<SchemaOutcome> => {
      const failure: MigrationFailure = { from, to: SCHEMA_VERSION, reason, detail, at: now() };
      // Its own key. The one thing a refused migration must not touch is
      // `state` — the operation that has just proved untrustworthy. The
      // backup is deliberately left in place for an operator to roll back to.
      await store.put({ [FAILURE_KEY]: failure });
      return { kind: "refused", failure };
    };

    // Shape first, before a backup is written. `migrate` checks this too,
    // but it runs later, and a blob that is not a desk should be named for
    // what it is rather than reported as a backup that would not verify —
    // and should not have a copy of itself taken either.
    if (!looksLikeDesk(data)) {
      return refuse("malformed-state", "stored state is not shaped like a desk");
    }

    const before = countsOf(data);
    const key = backupKey(from, now());

    await store.put({ [key]: data });

    const verified = await verifyBackup(store, key, before);
    if (!verified.ok) return refuse("backup-unverified", verified.detail);

    const result = migrate(data, from, SCHEMA_VERSION);
    if (!result.ok) return refuse(result.reason, result.detail);

    const problem = validateV2(result.data);
    if (problem !== null) return refuse("validation-failed", problem);

    // One atomic commit. The documented Storage API wraps a multi-key `put`
    // in a single transaction, which is the same guarantee the proposal
    // ledger already relies on. The counter starts at zero here so retention
    // measures ticks after *this* migration.
    await store.put({ [STATE_KEY]: result.data, [TICKS_KEY]: 0 });
    onReplaced(result.data);

    return { kind: "migrated", from, to: SCHEMA_VERSION, backup: key, data: result.data };
  });
}

export interface RetentionOutcome {
  /** The stored counter after this call. */
  ticks: number;
  /** False when this tick was not entitled to count. See `countTick`. */
  counted: boolean;
  deleted: string[];
  /** Backups still on disk afterwards. */
  remaining: string[];
}

/**
 * Count one successful completed tick, and sweep what has outlived its stay.
 *
 * A4 §8: *"do not delete a backup merely because a migration was attempted
 * or because the new schema was written. Count only successful completed
 * ticks after the migration."* So the caller is responsible for calling this
 * only after a tick has actually finished, and the arithmetic here counts
 * nothing else.
 *
 * **The whole sequence runs inside the gate** (A4.1) — the same one
 * migration and rollback take. List, read, increment, decide and delete are
 * separate storage operations, and a rollback landing between any two of
 * them would have its reset counter overwritten, or the backup it had just
 * restored from deleted on the strength of a count taken before it. The
 * caller must not already hold the gate; nothing here nests one.
 *
 * **The gate is necessary and not sufficient.** It orders retention against
 * a rollback; it does not make a tick that ran *before* the rollback into
 * evidence about the desk that exists after it. Such a tick can arrive here
 * second, find a counter freshly reset to zero, and spend one of the
 * restored desk's three ticks. `isCurrent` answers, inside the gate, whether
 * the state that tick ran on is still the state the desk is running; if not,
 * nothing is counted and nothing is deleted.
 *
 * **A refused migration holds its backups.** Retention counts ticks *after
 * the migration*, and while a refusal is on record there has not been one.
 * Only the two-backup ceiling still applies, and that can never return the
 * last backup.
 *
 * A desk with no backups does nothing and reports nothing.
 */
export async function countTick(
  gate: Gate,
  store: BackupStore,
  isCurrent: () => boolean,
): Promise<RetentionOutcome | null> {
  return gate(async (): Promise<RetentionOutcome | null> => {
    const keys = await listBackups(store);
    if (keys.length === 0) return null;

    const before = (await store.get<number>(TICKS_KEY)) ?? 0;
    if (!isCurrent()) return { ticks: before, counted: false, deleted: [], remaining: keys };

    const held = (await store.get<MigrationFailure>(FAILURE_KEY)) !== undefined;
    const ticks = held ? before : before + 1;
    if (!held) await store.put({ [TICKS_KEY]: ticks });

    const deleted = held ? excessBackups(keys) : collectDeletable(keys, ticks);
    if (deleted.length > 0) await store.delete(deleted);

    return {
      ticks,
      counted: !held,
      deleted,
      remaining: keys.filter((k) => !deleted.includes(k)),
    };
  });
}

export type RollbackOutcome =
  | { ok: true; detail: string; version: number; data: DeskData }
  | { ok: false; detail: string };

/**
 * Restore a verified backup, on an authenticated operator's say-so.
 *
 * Never automatic — A4 §8 and Master 04B §6.3.6. An automatic rollback on a
 * failed tick would thrash against a migration that fails deterministically,
 * and would throw away whatever the desk had done since.
 *
 * `operatorId` is the authorisation and it is checked first. Only
 * `/api/desk` can produce a non-null one: that route reads it from
 * `session.user.id` and never from a request body, and the engine's
 * authenticated poll reaches the same Durable Object while setting nothing.
 * So an engine token cannot reach a successful outcome here, and neither can
 * a browser claiming an identity.
 *
 * The caller names a **backup key**, not a state. There is deliberately no
 * command anywhere that writes an arbitrary blob to storage; the only blobs
 * that can become the desk are ones the desk itself wrote and can verify.
 */
export async function rollbackTo(
  gate: Gate,
  store: BackupStore,
  key: string,
  operatorId: string | null,
  now: () => number,
  onReplaced: OnReplaced = () => {},
): Promise<RollbackOutcome> {
  if (operatorId === null) {
    return { ok: false, detail: "rollback requires an authenticated operator session" };
  }
  const parsed = parseBackupKey(key);
  if (parsed === null) return { ok: false, detail: "not a backup key" };

  return gate(async (): Promise<RollbackOutcome> => {
    const backup = await store.get<DeskData>(key);
    if (backup === undefined || backup === null) {
      return { ok: false, detail: `backup ${key} is not stored` };
    }

    // Verified before it is restored: a truncated or half-written backup
    // must not become the live desk. Compared against its own counts, which
    // is what there is to compare against — the blob it was taken from is
    // long gone.
    const check = await verifyBackup(store, key, countsOf(backup));
    if (!check.ok) return { ok: false, detail: check.detail };

    /**
     * Restore at the version the key records, not the one the blob carries.
     *
     * A v1 backup has no `schemaVersion` field at all, so reading the
     * version out of the blob would give the right answer by accident and
     * the wrong one as soon as there is a v2-to-v3 backup. The key is the
     * record of which version the backup was taken *from*, and that is the
     * version the desk is returning to.
     */
    const restored: DeskData = { ...backup };
    if (parsed.from <= 1) delete restored.schemaVersion;
    else restored.schemaVersion = parsed.from;

    // The backup is kept. A4 §8: "preserve the backup until rollback has
    // been verified" — and a rollback is verified by the desk running on it,
    // which has not happened yet. The retention counter restarts, so the
    // three successful ticks are counted from here.
    await store.put({ [STATE_KEY]: restored, [TICKS_KEY]: 0 });
    // A refusal recorded against the schema this desk has just left is no
    // longer about the state it is now in.
    await store.delete([FAILURE_KEY]);
    onReplaced(restored);

    return {
      ok: true,
      detail: `restored ${key} at schema version ${parsed.from}`,
      version: parsed.from,
      data: restored,
    };
  });
}

/** The current time, as the one place production reads a clock for this. */
export const systemNow = (): number => Date.now();
