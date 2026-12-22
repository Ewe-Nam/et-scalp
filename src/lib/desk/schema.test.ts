/**
 * Master 04F — Phase A4: the Durable Object's schema lifecycle at its
 * storage boundary.
 *
 * **What these tests are.** `schema.ts` holds the exact sequence the Durable
 * Object runs — the same functions, called the same way, with the same gate
 * discipline. Here they are driven against an in-memory store whose
 * semantics follow the documented Durable Object Storage API, and
 * `serialGate()`, which is the project's existing stand-in for
 * `blockConcurrencyWhile` and is what `critical.test.ts` already uses.
 *
 * **What they are not.** They are not Durable Object integration tests, and
 * nothing here may be reported as one. A4 §11 asks for a real Workers test
 * pool "if it can be added without destabilising the project";
 * `@cloudflare/vitest-pool-workers` is not installed, the project has no
 * Wrangler configuration file at all (bindings live in the Vite plugin
 * config), and adding both would mean a second duplicate source of binding
 * truth and a second test topology in the middle of a phased migration. So
 * these are the strongest practical boundary tests, and what they leave
 * unverified is stated in the report: workerd's own `blockConcurrencyWhile`,
 * and the real atomicity of a multi-key `put`.
 */

import { describe, expect, it } from "vitest";
import { serialGate } from "./critical";
import { countTick, ensureSchema, rollbackTo, STATE_KEY } from "./schema";
import {
  backupKey,
  collectDeletable,
  excessBackups,
  expiredBackups,
  listBackups,
  parseBackupKey,
  sortBackupKeys,
  verifyBackup,
  FAILURE_KEY,
  MAX_BACKUPS,
  RETENTION_TICKS,
  TICKS_KEY,
} from "./backup";
import { countsOf, SCHEMA_VERSION, versionOf } from "./migrate";
import { fakeStore, v1Populated, type FakeStore } from "./a4-fixtures";
import type { DeskData } from "./types";

const CLOCK = Date.UTC(2026, 11, 21, 18, 0, 0);
let ticking = CLOCK;
const now = () => (ticking += 1000);

const setup = (data: DeskData = v1Populated()): FakeStore => {
  ticking = CLOCK;
  return fakeStore({ [STATE_KEY]: data });
};

const stateIn = async (store: FakeStore): Promise<DeskData> =>
  (await store.get<DeskData>(STATE_KEY))!;

/* ================================================= the happy path, in order */

describe("migrating at the storage boundary", () => {
  it("writes a verified backup and then the migrated state", async () => {
    const store = setup();
    const outcome = await ensureSchema(serialGate(), store, now);

    expect(outcome.kind).toBe("migrated");
    if (outcome.kind !== "migrated") return;

    expect(versionOf(await stateIn(store))).toBe(SCHEMA_VERSION);
    expect(store.keys()).toContain(outcome.backup);
    expect(parseBackupKey(outcome.backup)?.from).toBe(1);
  });

  it("the backup holds the pre-migration desk verbatim", async () => {
    const before = v1Populated();
    const store = setup(before);
    const outcome = await ensureSchema(serialGate(), store, now);
    if (outcome.kind !== "migrated") throw new Error("expected a migration");

    const stored = await store.get<DeskData>(outcome.backup);
    expect(stored).toEqual(before);
    // Still v1, which is what makes it a rollback target rather than a copy.
    expect(versionOf(stored!)).toBe(1);
  });

  it("starts the retention counter at zero", async () => {
    const store = setup();
    await ensureSchema(serialGate(), store, now);
    expect(await store.get<number>(TICKS_KEY)).toBe(0);
  });

  it("does nothing at all to a desk already at the current version", async () => {
    const store = setup();
    await ensureSchema(serialGate(), store, now);
    const after = store.keys();

    const second = await ensureSchema(serialGate(), store, now);
    expect(second.kind).toBe("current");
    expect(store.keys()).toEqual(after);
    // Exactly one backup, not one per call.
    expect((await listBackups(store)).length).toBe(1);
  });

  it("does nothing when there is no stored state yet", async () => {
    const store = fakeStore();
    expect((await ensureSchema(serialGate(), store, now)).kind).toBe("current");
    expect(store.keys()).toEqual([]);
  });

  it("is safe to re-enter after a crash between the two writes", async () => {
    /**
     * The recoverable intermediate. A backup is on disk and the state is
     * still v1 — exactly what a process dying mid-sequence leaves behind.
     * Re-entering must migrate properly, not mistake the orphan backup for
     * a finished migration, and not pile up a second redundant one beyond
     * what retention allows.
     */
    const store = setup();
    store.seed(backupKey(1, CLOCK), v1Populated());

    const outcome = await ensureSchema(serialGate(), store, now);
    expect(outcome.kind).toBe("migrated");
    expect(versionOf(await stateIn(store))).toBe(SCHEMA_VERSION);
    expect((await listBackups(store)).length).toBeLessThanOrEqual(MAX_BACKUPS);
  });

  it("two concurrent entries migrate once, not twice", async () => {
    const store = setup();
    const gate = serialGate();
    const [a, b] = await Promise.all([
      ensureSchema(gate, store, now),
      ensureSchema(gate, store, now),
    ]);
    const kinds = [a.kind, b.kind].sort();
    // One migrates; the other re-reads inside the gate, sees version 2 and
    // stands down. Never two migrations, and never two backups.
    expect(kinds).toEqual(["current", "migrated"]);
    expect((await listBackups(store)).length).toBe(1);
  });
});

/* ================================================== refusing, and staying put */

describe("when a migration cannot be trusted", () => {
  const corrupt = async (store: FakeStore): Promise<void> => {
    // The backup read-back returns something that is not the desk that was
    // written, which is what a half-written or truncated blob looks like.
    const real = store.get.bind(store);
    (store as { get: unknown }).get = async (key: string) =>
      key.startsWith("backup:v") ? { accounts: [], strategies: [] } : real(key);
  };

  it("refuses rather than migrating when the backup will not verify", async () => {
    const store = setup();
    await corrupt(store);

    const outcome = await ensureSchema(serialGate(), store, now);
    expect(outcome.kind).toBe("refused");
    if (outcome.kind === "refused") expect(outcome.failure.reason).toBe("backup-unverified");
  });

  it("leaves the old schema active and untouched after a refusal", async () => {
    const before = v1Populated();
    const store = setup(before);
    await corrupt(store);
    await ensureSchema(serialGate(), store, now);

    const stored = await store.get<DeskData>(STATE_KEY);
    expect(versionOf(stored!)).toBe(1);
    expect(stored!.accountLoops).toBeUndefined();
  });

  it("refuses a state that is not shaped like a desk", async () => {
    const store = fakeStore({ [STATE_KEY]: { accounts: "not an array" } });
    const outcome = await ensureSchema(serialGate(), store, now);
    expect(outcome.kind).toBe("refused");
    if (outcome.kind === "refused") expect(outcome.failure.reason).toBe("malformed-state");
  });

  it("records the refusal and does not retry it on the next entry", async () => {
    const store = setup();
    await corrupt(store);
    await ensureSchema(serialGate(), store, now);

    const puts = store.ops.put;
    const again = await ensureSchema(serialGate(), store, now);
    expect(again.kind).toBe("already-refused");
    // Not one storage write. A deterministic failure retried every alarm is
    // a backup write and a hash per tick, forever, for the same answer.
    expect(store.ops.put).toBe(puts);
  });

  it("keeps the backup after a refusal, so an operator can still roll back", async () => {
    const store = setup();
    await corrupt(store);
    await ensureSchema(serialGate(), store, now);
    expect((await listBackups(store)).length).toBe(1);
  });

  it("never creates a new schema without a recoverable backup", async () => {
    /**
     * The invariant §8 is built around, asserted directly: across every
     * failure mode, a v2 state on disk implies a backup on disk.
     */
    for (const sabotage of [corrupt, async () => {}]) {
      const store = setup();
      await sabotage(store);
      await ensureSchema(serialGate(), store, now);

      const stored = await store.get<DeskData>(STATE_KEY);
      if (versionOf(stored!) >= SCHEMA_VERSION) {
        expect((await listBackups(store)).length).toBeGreaterThan(0);
      }
    }
  });
});

/* ================================================================= retention */

describe("backup retention", () => {
  const withBackups = (n: number, ticks = 0): FakeStore => {
    const store = fakeStore({ [TICKS_KEY]: ticks });
    for (let i = 0; i < n; i += 1) store.seed(backupKey(1, CLOCK + i * 1000), v1Populated());
    return store;
  };

  it("counts only the ticks it is given, and nothing else", async () => {
    const store = withBackups(1);
    for (let i = 1; i <= 2; i += 1) {
      const r = await countTick(serialGate(), store, () => true);
      expect(r?.ticks).toBe(i);
      expect(r?.deleted).toEqual([]);
    }
  });

  it("keeps the backup until three successful ticks have completed", async () => {
    const store = withBackups(1);
    for (let i = 1; i < RETENTION_TICKS; i += 1) {
      await countTick(serialGate(), store, () => true);
      expect((await listBackups(store)).length).toBe(1);
    }
    const final = await countTick(serialGate(), store, () => true);
    expect(final?.ticks).toBe(RETENTION_TICKS);
    expect(final?.deleted.length).toBe(1);
    expect(await listBackups(store)).toEqual([]);
  });

  it("does nothing on a desk with no backups, at no storage cost", async () => {
    const store = fakeStore();
    expect(await countTick(serialGate(), store, () => true)).toBeNull();
    expect(store.ops.put).toBe(0);
    expect(store.ops.delete).toBe(0);
  });

  it("never retains more than two backups", async () => {
    const store = withBackups(5);
    await countTick(serialGate(), store, () => true);
    expect((await listBackups(store)).length).toBeLessThanOrEqual(MAX_BACKUPS);
  });

  it("trims the oldest first", () => {
    const keys = [3, 1, 2].map((i) => backupKey(1, CLOCK + i * 1000));
    expect(sortBackupKeys(keys)).toEqual([
      backupKey(1, CLOCK + 1000),
      backupKey(1, CLOCK + 2000),
      backupKey(1, CLOCK + 3000),
    ]);
    expect(excessBackups(keys)).toEqual([backupKey(1, CLOCK + 1000)]);
  });

  it("cleanup cannot delete the only recoverable backup", async () => {
    /**
     * A4 §11 names this outright. It is made structural rather than
     * conditional: with fewer than three ticks counted nothing expires, and
     * the excess trim is defined as everything *beyond* the newest
     * `MAX_BACKUPS`, so with one key it has nothing to return. Asserted
     * here at every tick count below the retention threshold and at every
     * backup count that leaves one standing.
     */
    for (let ticks = 0; ticks < RETENTION_TICKS; ticks += 1) {
      const one = [backupKey(1, CLOCK)];
      expect(expiredBackups(one, ticks)).toEqual([]);
      expect(excessBackups(one)).toEqual([]);
      expect(collectDeletable(one, ticks)).toEqual([]);

      const store = withBackups(1, ticks);
      await countTick(serialGate(), store, () => true);
      if (ticks + 1 < RETENTION_TICKS) expect((await listBackups(store)).length).toBe(1);
    }
  });

  it("the excess trim never returns every key it is given", () => {
    for (let n = 1; n <= 6; n += 1) {
      const keys = Array.from({ length: n }, (_, i) => backupKey(1, CLOCK + i * 1000));
      expect(excessBackups(keys).length).toBeLessThan(n);
    }
  });

  it("ignores keys that are not backups", async () => {
    const store = withBackups(1);
    store.seed("backup:vX:nonsense", {});
    store.seed("state", v1Populated());
    const keys = await listBackups(store);
    expect(keys.every((k) => parseBackupKey(k) !== null)).toBe(true);
  });
});

/* ================================================================== rollback */

describe("rollback", () => {
  const migratedStore = async (): Promise<{ store: FakeStore; key: string }> => {
    const store = setup();
    const outcome = await ensureSchema(serialGate(), store, now);
    if (outcome.kind !== "migrated") throw new Error("expected a migration");
    return { store, key: outcome.backup };
  };

  it("refuses without an authenticated operator", async () => {
    const { store, key } = await migratedStore();
    const r = await rollbackTo(serialGate(), store, key, null, now);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.detail).toMatch(/authenticated operator/);
    // And it changed nothing.
    expect(versionOf(await stateIn(store))).toBe(SCHEMA_VERSION);
  });

  it("refuses a key that is not a backup key", async () => {
    const { store } = await migratedStore();
    for (const bad of ["state", "backup:", "backup:vone:123", "../../state", ""]) {
      const r = await rollbackTo(serialGate(), store, bad, "user-1", now);
      expect(r.ok).toBe(false);
    }
    expect(versionOf(await stateIn(store))).toBe(SCHEMA_VERSION);
  });

  it("refuses a backup that is not stored", async () => {
    const { store } = await migratedStore();
    const r = await rollbackTo(serialGate(), store, backupKey(1, 123), "user-1", now);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.detail).toMatch(/not stored/);
  });

  it("restores the pre-migration desk at the version the key records", async () => {
    const before = v1Populated();
    const store = setup(before);
    const outcome = await ensureSchema(serialGate(), store, now);
    if (outcome.kind !== "migrated") throw new Error("expected a migration");

    const r = await rollbackTo(serialGate(), store, outcome.backup, "user-1", now);
    expect(r.ok).toBe(true);
    if (!r.ok) return;

    expect(r.version).toBe(1);
    const restored = await stateIn(store);
    expect(versionOf(restored)).toBe(1);
    expect(restored.schemaVersion).toBeUndefined();
    expect(restored.accountLoops).toBeUndefined();
    expect(countsOf(restored)).toEqual(countsOf(before));
  });

  it("keeps the backup, because the rollback is not verified yet", async () => {
    const { store, key } = await migratedStore();
    await rollbackTo(serialGate(), store, key, "user-1", now);
    expect(store.keys()).toContain(key);
    expect(await store.get<number>(TICKS_KEY)).toBe(0);
  });

  it("clears a recorded migration refusal, which was about the schema just left", async () => {
    const store = setup();
    const outcome = await ensureSchema(serialGate(), store, now);
    if (outcome.kind !== "migrated") throw new Error("expected a migration");
    store.seed(FAILURE_KEY, { from: 1, to: 2, reason: "x", detail: "y", at: CLOCK });

    await rollbackTo(serialGate(), store, outcome.backup, "user-1", now);
    expect(await store.get(FAILURE_KEY)).toBeUndefined();
  });

  it("is not a general storage write: only a key the desk itself wrote", async () => {
    /**
     * A4 §8: *"do not expose a generic arbitrary-storage-write command."*
     * The caller supplies a key, never a state, and a key that names
     * anything but a stored backup is refused — including the live state
     * key itself, which is the obvious way an arbitrary write would be
     * smuggled in.
     */
    const { store } = await migratedStore();
    store.seed("backup:v1:9999", { not: "a desk" });

    for (const key of [STATE_KEY, "migration:ticks", "deskId", "backup:v1:9999"]) {
      const r = await rollbackTo(serialGate(), store, key, "user-1", now);
      expect(r.ok).toBe(false);
    }
    expect(versionOf(await stateIn(store))).toBe(SCHEMA_VERSION);
  });
});

/* ============================================================ verifyBackup */

describe("backup verification", () => {
  it("passes when the stored blob matches the counts it was taken from", async () => {
    const data = v1Populated();
    const store = fakeStore({ [backupKey(1, CLOCK)]: data });
    const r = await verifyBackup(store, backupKey(1, CLOCK), countsOf(data));
    expect(r.ok).toBe(true);
  });

  it("fails when a count differs", async () => {
    const data = v1Populated();
    const store = fakeStore({ [backupKey(1, CLOCK)]: data });
    const inflated = { ...countsOf(data), accounts: 99 };
    const r = await verifyBackup(store, backupKey(1, CLOCK), inflated);
    expect(r.ok).toBe(false);
  });

  it("fails when nothing is there", async () => {
    const r = await verifyBackup(fakeStore(), backupKey(1, CLOCK), countsOf(v1Populated()));
    expect(r.ok).toBe(false);
  });
});
