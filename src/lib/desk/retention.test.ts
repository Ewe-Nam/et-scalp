/**
 * Master 04F A4.1: backup retention interleaved with rollback and migration.
 *
 * Every test here overlaps two operations on purpose. A store that can be
 * stopped at a chosen storage call holds one operation half-way through its
 * sequence while another is started against it, so the interleaving is
 * constructed rather than hoped for. The first describe block runs the same
 * schedules with no gate and shows the damage; without that, a passing test
 * would not prove the schedule was ever dangerous.
 *
 * These are boundary tests over `serialGate()` and an in-memory store, not
 * Durable Object integration tests: workerd's own gate is not exercised.
 */

import { describe, expect, it } from "vitest";
import { serialGate, type Gate } from "./critical";
import { countTick, ensureSchema, rollbackTo, STATE_KEY } from "./schema";
import { backupKey, FAILURE_KEY, listBackups, RETENTION_TICKS, TICKS_KEY } from "./backup";
import { SCHEMA_VERSION, versionOf } from "./migrate";
import { A4_NOW, fakeStore, v1Populated, type FakeStore } from "./a4-fixtures";
import type { DeskData } from "./types";

const KEY = backupKey(1, A4_NOW);
const now = () => A4_NOW + 60_000;
const always = () => true;
/** What retention had before A4.1: no gate at all. */
const noGate: Gate = (fn) => fn();
/** Let everything that is able to run, run. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** A desk migrated some ticks ago, with its backup still on disk. */
async function migratedDesk(ticks: number): Promise<FakeStore> {
  const store = fakeStore({ [STATE_KEY]: v1Populated() });
  await ensureSchema(serialGate(), store, () => A4_NOW);
  store.seed(TICKS_KEY, ticks);
  return store;
}

/** The same store, whose nth storage call waits until it is released. */
function holdAt(store: FakeStore, n: number) {
  let calls = 0;
  let reach!: () => void;
  let release!: () => void;
  const reached = new Promise<void>((r) => (reach = r));
  const released = new Promise<void>((r) => (release = r));
  const step = async <T>(run: () => Promise<T>): Promise<T> => {
    calls += 1;
    if (calls === n) {
      reach();
      await released;
    }
    return run();
  };
  const held: FakeStore = {
    ...store,
    get: <T>(k: string) => step(() => store.get<T>(k)),
    list: (o) => step(() => store.list(o)),
    put: (e) => step(() => store.put(e)),
    delete: (k) => step(() => store.delete(k)),
  };
  return { store: held, reached, release, calls: () => calls };
}

const version = async (store: FakeStore) => versionOf((await store.get<DeskData>(STATE_KEY))!);

/** Run retention, stopped before its nth call, with a rollback started there. */
async function retentionThenRollback(gate: Gate, ticks: number, n: number) {
  const store = await migratedDesk(ticks);
  const held = holdAt(store, n);
  const counting = countTick(gate, held.store, always);
  await held.reached;
  const rolling = rollbackTo(gate, store, KEY, "user-1", now);
  await settle();
  held.release();
  const [retention, rollback] = await Promise.all([counting, rolling]);
  return { store, retention, rollback };
}

/** Storage calls one retention pass makes from this counter. */
async function callsMade(ticks: number): Promise<number> {
  const held = holdAt(await migratedDesk(ticks), Number.MAX_SAFE_INTEGER);
  await countTick(serialGate(), held.store, always);
  return held.calls();
}

describe("the schedules are dangerous without the gate", () => {
  it("an ungated count overwrites the counter a rollback reset", async () => {
    // Stopped at the counter write: list, get ticks, get failure, put.
    const { store, rollback } = await retentionThenRollback(noGate, 1, 4);
    expect(rollback.ok).toBe(true);
    expect(await store.get(TICKS_KEY)).toBe(2);
  });

  it("an ungated sweep deletes the backup a rollback just restored from", async () => {
    // Stopped at the delete, having already decided to.
    const { store, rollback } = await retentionThenRollback(noGate, 2, 5);
    expect(rollback.ok).toBe(true);
    expect(await listBackups(store)).toEqual([]);
  });

  it("two ungated counts lose one", async () => {
    const store = await migratedDesk(0);
    const held = holdAt(store, 4);
    const first = countTick(noGate, held.store, always);
    await held.reached;
    await countTick(noGate, store, always);
    held.release();
    await first;
    expect(await store.get(TICKS_KEY)).toBe(1);
  });
});

describe("a rollback arriving while retention is running", () => {
  it("is safe at every storage call retention makes, from every count", async () => {
    let schedules = 0;
    for (let ticks = 0; ticks < RETENTION_TICKS; ticks += 1) {
      const calls = await callsMade(ticks);
      for (let n = 1; n <= calls; n += 1) {
        schedules += 1;
        const { store, rollback } = await retentionThenRollback(serialGate(), ticks, n);
        const where = `ticks ${ticks}, held at call ${n}`;
        if (ticks + 1 < RETENTION_TICKS) {
          expect(rollback.ok, where).toBe(true);
          expect(await store.get(TICKS_KEY), where).toBe(0);
          expect(await listBackups(store), where).toEqual([KEY]);
          expect(await version(store), where).toBe(1);
        } else {
          // The third tick legitimately finished retention first. The
          // rollback must then be refused outright, not half-applied.
          expect(rollback.ok, where).toBe(false);
          expect(await version(store), where).toBe(SCHEMA_VERSION);
        }
      }
    }
    expect(schedules).toBe(4 + 4 + 5);
  });
});

describe("retention arriving while a rollback is running", () => {
  it("cannot delete the backup or spend a tick, however far the rollback had got", async () => {
    // The tick ran on the pre-rollback desk with two already counted, so on
    // stale state it is the third and would delete the backup.
    const probe = holdAt(await migratedDesk(2), Number.MAX_SAFE_INTEGER);
    await rollbackTo(serialGate(), probe.store, KEY, "user-1", now);
    expect(probe.calls()).toBe(4);

    for (let n = 1; n <= probe.calls(); n += 1) {
      const store = await migratedDesk(2);
      const gate = serialGate();
      let lineage = 0;
      const seen = lineage;

      const held = holdAt(store, n);
      const rolling = rollbackTo(gate, held.store, KEY, "user-1", now, () => (lineage += 1));
      await held.reached;
      const counting = countTick(gate, store, () => lineage === seen);
      await settle();
      held.release();

      expect((await rolling).ok).toBe(true);
      expect(await counting).toMatchObject({ counted: false, ticks: 0, deleted: [] });
      expect(await store.get(TICKS_KEY)).toBe(0);
      expect(await listBackups(store)).toEqual([KEY]);
    }
  });

  it("the restored desk then gets its own full three ticks", async () => {
    const store = await migratedDesk(2);
    const gate = serialGate();
    await rollbackTo(gate, store, KEY, "user-1", now);
    // A straggler from before the rollback, then three real ones.
    await countTick(gate, store, () => false);
    for (let i = 1; i < RETENTION_TICKS; i += 1) {
      await countTick(gate, store, always);
      expect(await listBackups(store)).toEqual([KEY]);
    }
    await countTick(gate, store, always);
    expect(await listBackups(store)).toEqual([]);
  });
});

describe("retention overlapping a migration", () => {
  /** A crash after the backup write, with a high counter left from before. */
  const interrupted = () =>
    fakeStore({ [STATE_KEY]: v1Populated(), [KEY]: v1Populated(), [TICKS_KEY]: 2 });

  it("never leaves the new schema without a backup, whichever stops where", async () => {
    const probe = holdAt(interrupted(), Number.MAX_SAFE_INTEGER);
    await ensureSchema(serialGate(), probe.store, now);
    // The first two calls are the ungated peek; the gated work follows.
    for (let n = 3; n <= probe.calls(); n += 1) {
      const store = interrupted();
      const gate = serialGate();
      let lineage = 0;
      const held = holdAt(store, n);
      const migrating = ensureSchema(gate, held.store, now, () => (lineage += 1));
      await held.reached;
      const counting = countTick(gate, store, () => lineage === 0);
      await settle();
      held.release();

      expect((await migrating).kind).toBe("migrated");
      expect(await counting).toMatchObject({ counted: false, deleted: [] });
      expect(await store.get(TICKS_KEY)).toBe(0);
      expect(await listBackups(store)).toHaveLength(2);
    }
  });

  it("a sweep already under way cannot take the migration's own backup", async () => {
    for (let n = 1; n <= 5; n += 1) {
      const store = interrupted();
      const gate = serialGate();
      const held = holdAt(store, n);
      const counting = countTick(gate, held.store, always);
      await held.reached;
      const migrating = ensureSchema(gate, store, now);
      await settle();
      held.release();
      await counting;

      const outcome = await migrating;
      if (outcome.kind !== "migrated") throw new Error("expected a migration");
      expect(await listBackups(store)).toEqual([outcome.backup]);
      expect(await store.get(TICKS_KEY)).toBe(0);
    }
  });
});

describe("retention on its own", () => {
  it("overlapping ticks are each counted once", async () => {
    const store = await migratedDesk(0);
    const gate = serialGate();
    await Promise.all([countTick(gate, store, always), countTick(gate, store, always)]);
    expect(await store.get(TICKS_KEY)).toBe(2);
    expect(await listBackups(store)).toEqual([KEY]);
  });

  it("a refused migration's backup is held, however many ticks pass", async () => {
    const store = fakeStore({
      [STATE_KEY]: v1Populated(),
      [KEY]: v1Populated(),
      [FAILURE_KEY]: { from: 1, to: 2, reason: "x", detail: "y", at: A4_NOW },
    });
    for (let i = 0; i < RETENTION_TICKS * 2; i += 1) {
      expect(await countTick(serialGate(), store, always)).toMatchObject({ counted: false });
    }
    expect(await listBackups(store)).toEqual([KEY]);
  });

  it("the two-backup ceiling still applies while a refusal is held", async () => {
    const keys = [0, 1, 2].map((i) => backupKey(1, A4_NOW + i));
    const store = fakeStore({ [FAILURE_KEY]: { from: 1, to: 2, reason: "x", detail: "y", at: 0 } });
    for (const k of keys) store.seed(k, v1Populated());
    await countTick(serialGate(), store, always);
    expect(await listBackups(store)).toEqual(keys.slice(1));
  });
});
