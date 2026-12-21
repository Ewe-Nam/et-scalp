/**
 * Pre-migration backups: keys, verification, retention and rollback.
 * (Master 04B §6.3, Phase A4.)
 *
 * The migration itself is pure and lives in `migrate.ts`. This file is the
 * half that touches storage, and it is written against a narrow interface
 * rather than `DurableObjectStorage` so the retention arithmetic and the
 * verification logic can be tested without workerd — the same reason
 * `critical.ts` takes a `Gate` rather than reaching for
 * `blockConcurrencyWhile`.
 *
 * **On atomicity.** A4 §8 says to verify the exact API contract rather than
 * assume a generic transaction, so: the Durable Object Storage API documents
 * that *"each method is implicitly wrapped inside a transaction, such that
 * its results are atomic and isolated from all other storage operations,
 * even when accessing multiple key-value pairs"*, and the object form of
 * `put()` accepts up to 128 pairs. One `put({ state, backupKey, counter })`
 * is therefore a single atomic commit of three keys — which is exactly the
 * guarantee Master 04B §6.3.5 asks for, and the same one the proposal ledger
 * already relies on at `bot.ts` where it writes `{ state, [key]: entry }`
 * together.
 */

import type { DeskData } from "./types";
import { countsMatch, countsOf, type PreservationCounts } from "./migrate";

/** How many successful completed ticks a backup survives after migration. */
export const RETENTION_TICKS = 3;

/** The hard ceiling, whatever the tick count says. §6.3.2. */
export const MAX_BACKUPS = 2;

export const BACKUP_PREFIX = "backup:v";

/** The durable count of successful ticks since the last migration. */
export const TICKS_KEY = "migration:ticks";

/** Where a refused migration records itself, outside the state blob. */
export const FAILURE_KEY = "migration:failure";

/* ------------------------------------------------------------------ keys */

/** `backup:v<from>:<timestamp>` — §6.3.2, verbatim. */
export function backupKey(from: number, timestamp: number): string {
  return `${BACKUP_PREFIX}${from}:${timestamp}`;
}

export interface ParsedBackupKey {
  from: number;
  timestamp: number;
}

/** The inverse, refusing anything that is not one of our own keys. */
export function parseBackupKey(key: string): ParsedBackupKey | null {
  if (!key.startsWith(BACKUP_PREFIX)) return null;
  const rest = key.slice(BACKUP_PREFIX.length);
  const colon = rest.indexOf(":");
  if (colon <= 0) return null;
  const from = Number(rest.slice(0, colon));
  const timestamp = Number(rest.slice(colon + 1));
  if (!Number.isInteger(from) || from < 1) return null;
  if (!Number.isInteger(timestamp) || timestamp < 0) return null;
  return { from, timestamp };
}

/** Backup keys oldest first. Deterministic for equal timestamps. */
export function sortBackupKeys(keys: readonly string[]): string[] {
  return keys
    .map((key) => ({ key, parsed: parseBackupKey(key) }))
    .filter((e): e is { key: string; parsed: ParsedBackupKey } => e.parsed !== null)
    .sort((a, b) => a.parsed.timestamp - b.parsed.timestamp || a.key.localeCompare(b.key))
    .map((e) => e.key);
}

/**
 * Which backups to delete so that at most `MAX_BACKUPS` remain.
 *
 * Oldest first, and it will never return every key it was given: §11 of the
 * A4 brief requires that *"cleanup cannot delete the only recoverable
 * backup"*, and the way to guarantee that is for the excess trim to be
 * unable to express it. With two or fewer backups this returns nothing.
 *
 * This is the ceiling rule only. Expiry — dropping a backup once its
 * retention period has elapsed — is `expiredBackups` below, and the two are
 * kept apart deliberately so that neither can be mistaken for the other.
 */
export function excessBackups(keys: readonly string[]): string[] {
  const sorted = sortBackupKeys(keys);
  if (sorted.length <= MAX_BACKUPS) return [];
  return sorted.slice(0, sorted.length - MAX_BACKUPS);
}

/**
 * Which backups have outlived their retention, given the tick count.
 *
 * Nothing expires until `RETENTION_TICKS` successful completed ticks have
 * been counted since the migration. A4 §8: *"Do not delete a backup merely
 * because a migration was attempted or because the new schema was written.
 * Count only successful completed ticks after the migration."* So the
 * argument here is a tick count and not a timestamp, and a desk that
 * migrated and then never ticked again keeps its backup indefinitely —
 * which is the correct behaviour, because a desk that has not run has not
 * demonstrated anything about the migration.
 */
export function expiredBackups(keys: readonly string[], ticks: number): string[] {
  if (ticks < RETENTION_TICKS) return [];
  return sortBackupKeys(keys);
}

/* --------------------------------------------------------------- storage */

/**
 * The slice of `DurableObjectStorage` this file needs.
 *
 * Declared structurally so a test can pass a plain in-memory object. The
 * signatures match the documented API: `list` resolves to a `Map`, the object
 * form of `put` commits every pair in one transaction, and `delete` takes an
 * array.
 */
export interface BackupStore {
  list(options: { prefix: string }): Promise<Map<string, unknown>>;
  get<T>(key: string): Promise<T | undefined>;
  put(entries: Record<string, unknown>): Promise<void>;
  delete(keys: string[]): Promise<number>;
}

/** Every backup key currently stored, oldest first. */
export async function listBackups(store: BackupStore): Promise<string[]> {
  const found = await store.list({ prefix: BACKUP_PREFIX });
  return sortBackupKeys([...found.keys()]);
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; detail: string };

/**
 * Read a backup back out of storage and prove it is the blob we meant.
 *
 * §6.3.7 and A4 §8 item 1: the backup is read back, not merely written, and
 * the preservation counts are compared before anything else happens. A write
 * that silently truncated, or a key that was never committed, is caught here
 * — which is the whole point of doing it before the migrated state is
 * considered committed rather than after.
 */
export async function verifyBackup(
  store: BackupStore,
  key: string,
  expected: PreservationCounts,
): Promise<VerifyResult> {
  const stored = await store.get<DeskData>(key);
  if (stored === undefined || stored === null) {
    return { ok: false, detail: `backup ${key} could not be read back` };
  }
  if (typeof stored !== "object" || !Array.isArray(stored.accounts)) {
    return { ok: false, detail: `backup ${key} is not shaped like a desk` };
  }
  const differs = countsMatch(expected, countsOf(stored));
  if (differs !== null) {
    return { ok: false, detail: `backup ${key} does not match the desk — ${differs}` };
  }
  return { ok: true };
}

/**
 * What a refused migration leaves behind, under `migration:failure`.
 *
 * Written to its own key rather than into the desk blob. A4 §8 requires the
 * failure to be recorded *"where this can be done safely without corrupting
 * the old state"*, and the one thing a failed migration must not do is
 * write to `state` — the very operation that just proved untrustworthy.
 */
export interface MigrationFailure {
  from: number;
  to: number;
  reason: string;
  detail: string;
  at: number;
}

/**
 * Backups that may safely be deleted right now.
 *
 * The union of the two rules, with the floor applied last: whatever the two
 * rules between them propose, at least one backup survives for as long as
 * any backup is still within its retention period. Once retention has
 * elapsed, everything goes — at that point the migration has been proven by
 * three successful ticks and there is nothing left to recover to.
 */
export function collectDeletable(keys: readonly string[], ticks: number): string[] {
  const expired = expiredBackups(keys, ticks);
  if (expired.length > 0) return expired;
  return excessBackups(keys);
}
