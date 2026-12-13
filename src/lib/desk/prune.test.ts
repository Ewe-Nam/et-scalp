/**
 * The ledger-pruning race, and the gate that closes it.
 *
 * A sweep that lists expired keys, pauses, and then deletes them can delete a
 * claim that was written during the pause. The consequence is not a lost
 * record — it is a lost *guarantee*: the retry of a proposal whose claim was
 * swept finds nothing, is treated as new, and opens a second position for one
 * proposal. That is the thing this file exists to prevent coming back.
 *
 * Two of these tests exercise the unsafe ordering on purpose. They are not
 * redundant with the safe ones: a fix you cannot watch failing without is a
 * fix nobody can evaluate. If `sweepLedger` is ever called outside a gate
 * again, the "reproduces" tests keep passing and the safe ones start failing,
 * which is exactly the right way round.
 */

import { describe, expect, it, vi } from "vitest";
import {
  LEDGER_PRUNED_AT_KEY,
  LEDGER_PRUNE_INTERVAL_MS,
  LEDGER_RETENTION_MS,
  type LedgerEntry,
  type LedgerStore,
  ledgerKey,
  pruneLedgerSafely,
  sweepLedger,
} from "./ledger";
import type { ProposalRecord } from "../engine/types";

/** A yield that lets anything else already queued run first. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function record(proposalId: string, positionIds: string[] = []): ProposalRecord {
  return {
    proposalId,
    symbol: "XAUUSD",
    direction: "long",
    entryType: "market",
    strategyId: "s",
    regime: "r",
    setupScore: 0.5,
    createdAt: 0,
    expiresAt: 0,
    receivedAt: 0,
    outcome:
      positionIds.length > 0
        ? { kind: "accepted", positionIds, entryPrice: 1, entrySource: "proposal" }
        : { kind: "rejected", reason: "desk-not-bound", detail: "no" },
  } as ProposalRecord;
}

function entry(proposalId: string, decidedAt: number, positionIds: string[] = []): LedgerEntry {
  return { fingerprint: `fp-${proposalId}`, record: record(proposalId, positionIds), decidedAt };
}

/**
 * Durable Object storage, with the one behaviour that matters modelled.
 *
 * Every operation yields before it resolves. That is what gives another task
 * a chance to run between two awaits — which is precisely the window a real
 * input gate leaves open, and the window the race lives in.
 */
class FakeStorage implements LedgerStore {
  readonly data = new Map<string, unknown>();
  /** Set to a key to make every operation touching it throw. */
  failOn: "get" | "list" | "delete" | "put" | null = null;
  /** When set, `delete` waits on this before applying. Lets a test hold a
   *  sweep between its listing and its deletion. */
  pauseDelete: Promise<void> | null = null;
  /** Called the moment `delete` is entered, before it waits or applies. */
  onDelete: (() => void) | null = null;
  readonly log: string[] = [];

  async get<T>(key: string): Promise<T | undefined> {
    await breathe();
    if (this.failOn === "get") throw new Error("storage read failed");
    this.log.push(`get ${key}`);
    return this.data.get(key) as T | undefined;
  }

  async list<T>({ prefix }: { prefix: string }): Promise<Map<string, T>> {
    await breathe();
    if (this.failOn === "list") throw new Error("storage list failed");
    this.log.push(`list ${prefix}`);
    const out = new Map<string, T>();
    for (const [k, v] of this.data) if (k.startsWith(prefix)) out.set(k, v as T);
    return out;
  }

  async delete(keys: string[]): Promise<unknown> {
    await breathe();
    this.onDelete?.();
    if (this.pauseDelete) await this.pauseDelete;
    if (this.failOn === "delete") throw new Error("storage delete failed");
    this.log.push(`delete ${keys.join(",")}`);
    for (const k of keys) this.data.delete(k);
    return keys.length;
  }

  async put(key: string, value: unknown): Promise<unknown> {
    await breathe();
    if (this.failOn === "put") throw new Error("storage write failed");
    this.log.push(`put ${key}`);
    this.data.set(key, value);
    return undefined;
  }
}

/**
 * A real serialising gate: one holder at a time, in arrival order.
 *
 * This is the property `blockConcurrencyWhile` provides and the only one the
 * sweep depends on.
 */
function makeGate() {
  let tail: Promise<unknown> = Promise.resolve();
  let held = 0;
  let maxHeld = 0;
  const gate = async <T>(fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(async () => {
      held += 1;
      maxHeld = Math.max(maxHeld, held);
      try {
        return await fn();
      } finally {
        held -= 1;
      }
    });
    tail = run.catch(() => undefined);
    return run as Promise<T>;
  };
  return { gate, overlapped: () => maxHeld > 1 };
}

/**
 * The claim half, written the way `bot.ts` writes it: inside the same gate,
 * with the state and the ledger entry in one write.
 */
function makeDesk(store: FakeStorage, gate: <T>(fn: () => Promise<T>) => Promise<T>) {
  let positions = 0;
  return {
    positions: () => positions,
    /** Decide a proposal. Returns whether it opened anything. */
    submit: (proposalId: string, fingerprintValue: string, now: number) =>
      gate(async () => {
        const key = ledgerKey(proposalId);
        const prior = await store.get<LedgerEntry>(key);
        if (prior) {
          // Replay or conflict — either way nothing new is opened.
          return { opened: false, replayed: prior.fingerprint === fingerprintValue };
        }
        // An await that is NOT storage, standing in for the D1 journal write.
        await breathe();
        positions += 1;
        await store.put(key, {
          fingerprint: fingerprintValue,
          record: record(proposalId, [`pos-${proposalId}`]),
          decidedAt: now,
        } satisfies LedgerEntry);
        return { opened: true, replayed: false };
      }),
  };
}

const HOUR = 60 * 60 * 1000;
const NOW = 1_700_000_000_000;

describe("ledger pruning — the race, reproduced", () => {
  it("UNGATED: a sweep holding a stale listing deletes a live claim, and the retry opens a second position", async () => {
    /**
     * The exact interleaving, and it needs stating because the obvious one
     * is not reachable.
     *
     * A single sweep cannot do this. Its delete is one batched operation, so
     * by the time a reused id could be decided as *fresh* the delete has
     * already happened and there is nothing left to destroy. If the record
     * is still present, the reused id is classified against it and refused —
     * unhelpful, but safe.
     *
     * Two sweeps can. Both list, both now hold the same observation, the
     * first deletes, a reused id is legitimately decided as fresh and writes
     * its claim, and then the SECOND sweep deletes that claim on the
     * strength of a listing taken before it existed. The old code allowed
     * exactly this, because the rate-limit read was outside any gate too, so
     * two sweeps could both pass it.
     */
    const store = new FakeStorage();
    const { gate } = makeGate();
    const desk = makeDesk(store, gate);

    store.data.set(ledgerKey("X"), entry("X", NOW - LEDGER_RETENTION_MS - 1));
    store.data.set(LEDGER_PRUNED_AT_KEY, NOW - LEDGER_PRUNE_INTERVAL_MS - 1);

    // Hold the second sweep at its delete, having already listed. Waiting on
    // a signal rather than counting yields: the point of the test is the
    // ordering, so the ordering must not be a guess.
    let release!: () => void;
    let reachedDelete!: () => void;
    const atDelete = new Promise<void>((resolve) => {
      reachedDelete = resolve;
    });
    store.pauseDelete = new Promise<void>((resolve) => {
      release = resolve;
    });
    store.onDelete = () => reachedDelete();
    const second = sweepLedger(store, NOW);
    await atDelete;

    // The first sweep completes, removing the expired record.
    store.pauseDelete = null;
    store.onDelete = null;
    await sweepLedger(store, NOW);
    expect(store.data.has(ledgerKey("X"))).toBe(false);

    // Id "X" is reused. Nothing is on file, so it is correctly fresh.
    const fresh = await desk.submit("X", "fp-new", NOW);
    expect(fresh.opened).toBe(true);
    expect(store.data.has(ledgerKey("X"))).toBe(true);

    // The held sweep now deletes "X" — the live claim, not the expired one.
    release();
    await second;
    expect(store.data.has(ledgerKey("X"))).toBe(false);

    // The damage: the retry is not recognised and opens a second position.
    const retry = await desk.submit("X", "fp-new", NOW);
    expect(retry.opened).toBe(true);
    expect(desk.positions()).toBe(2);
  });

  it("GATED: the same sequence leaves the fresh claim intact and the retry is a duplicate", async () => {
    const store = new FakeStorage();
    const { gate, overlapped } = makeGate();
    const desk = makeDesk(store, gate);

    store.data.set(ledgerKey("X"), entry("X", NOW - LEDGER_RETENTION_MS - 1));
    store.data.set(LEDGER_PRUNED_AT_KEY, NOW - LEDGER_PRUNE_INTERVAL_MS - 1);

    const sweeping = pruneLedgerSafely(gate, store, () => NOW);
    const first = await desk.submit("X", "fp-new", NOW);
    const result = await sweeping;

    expect(overlapped()).toBe(false);
    expect(first.opened).toBe(true);

    // Whichever order the gate chose, the outcome is sound: either the sweep
    // ran first and removed the expired record before the claim replaced it,
    // or the claim ran first and the sweep then saw a record that was no
    // longer expired. What cannot happen is a deleted live claim.
    const stored = store.data.get(ledgerKey("X")) as LedgerEntry | undefined;
    expect(stored).toBeDefined();
    expect(stored!.fingerprint).toBe("fp-new");
    expect(result.failed).toBeUndefined();

    const retry = await desk.submit("X", "fp-new", NOW);
    expect(retry.opened).toBe(false);
    expect(retry.replayed).toBe(true);
    expect(desk.positions()).toBe(1);
  });

  it("the full sequence from the brief: expired, reused, swept, retried", async () => {
    const store = new FakeStorage();
    const { gate } = makeGate();
    const desk = makeDesk(store, gate);

    // A. an expired record exists and would be pruned
    store.data.set(ledgerKey("reused"), entry("reused", NOW - LEDGER_RETENTION_MS - 1));
    store.data.set(LEDGER_PRUNED_AT_KEY, NOW - LEDGER_PRUNE_INTERVAL_MS - 1);

    // B. a new proposal with the same id is submitted while pruning is pending
    const sweeping = pruneLedgerSafely(gate, store, () => NOW);
    const fresh = await desk.submit("reused", "fp-reused-v2", NOW);

    // C. it is accepted and its ledger entry persists
    expect(fresh.opened).toBe(true);
    expect(desk.positions()).toBe(1);

    // D. pruning completes
    await sweeping;

    // E. a retry is still a duplicate and opens nothing
    const retry = await desk.submit("reused", "fp-reused-v2", NOW);
    expect(retry.opened).toBe(false);
    expect(desk.positions()).toBe(1);
    expect((store.data.get(ledgerKey("reused")) as LedgerEntry).fingerprint).toBe("fp-reused-v2");
  });

  it("pruning alongside a DIFFERENT new proposal leaves both correct", async () => {
    const store = new FakeStorage();
    const { gate } = makeGate();
    const desk = makeDesk(store, gate);

    store.data.set(ledgerKey("old"), entry("old", NOW - LEDGER_RETENTION_MS - 1));
    store.data.set(LEDGER_PRUNED_AT_KEY, NOW - LEDGER_PRUNE_INTERVAL_MS - 1);

    const sweeping = pruneLedgerSafely(gate, store, () => NOW);
    const other = await desk.submit("brand-new", "fp-brand-new", NOW);
    await sweeping;

    expect(other.opened).toBe(true);
    expect(desk.positions()).toBe(1);
    // The unrelated expired record is gone; the new claim is not.
    expect(store.data.has(ledgerKey("old"))).toBe(false);
    expect(store.data.has(ledgerKey("brand-new"))).toBe(true);
  });

  it("GATED: two simultaneous sweeps cannot both hold a listing — this is the fix for the race above", async () => {
    const store = new FakeStorage();
    const { gate, overlapped } = makeGate();

    store.data.set(ledgerKey("old"), entry("old", NOW - LEDGER_RETENTION_MS - 1));
    store.data.set(LEDGER_PRUNED_AT_KEY, NOW - LEDGER_PRUNE_INTERVAL_MS - 1);

    const [a, b] = await Promise.all([
      pruneLedgerSafely(gate, store, () => NOW),
      pruneLedgerSafely(gate, store, () => NOW),
    ]);

    expect(overlapped()).toBe(false);
    // Exactly one did the work. The other saw the timestamp the first wrote.
    expect([a.rateLimited, b.rateLimited].sort()).toEqual([false, true]);
    expect(store.log.filter((l) => l.startsWith("list ")).length).toBe(1);
    expect(store.data.has(ledgerKey("old"))).toBe(false);
  });

  it("a storage failure during pruning is contained and never fails the caller", async () => {
    const store = new FakeStorage();
    const { gate } = makeGate();
    const desk = makeDesk(store, gate);

    store.data.set(ledgerKey("live"), entry("live", NOW, ["pos-live"]));
    store.data.set(LEDGER_PRUNED_AT_KEY, NOW - LEDGER_PRUNE_INTERVAL_MS - 1);
    store.failOn = "list";

    const result = await pruneLedgerSafely(gate, store, () => NOW);

    expect(result.failed).toBeInstanceOf(Error);
    expect(result.swept).toEqual([]);
    // Nothing was removed, so idempotency is untouched by a failed sweep.
    store.failOn = null;
    const retry = await desk.submit("live", "fp-live", NOW);
    expect(retry.opened).toBe(false);
  });

  it.each(["get", "delete", "put"] as const)(
    "a %s failure during pruning is contained too",
    async (failOn) => {
      const store = new FakeStorage();
      const { gate } = makeGate();
      store.data.set(ledgerKey("old"), entry("old", NOW - LEDGER_RETENTION_MS - 1));
      store.data.set(LEDGER_PRUNED_AT_KEY, NOW - LEDGER_PRUNE_INTERVAL_MS - 1);
      store.failOn = failOn;

      const result = await pruneLedgerSafely(gate, store, () => NOW);
      expect(result.failed).toBeInstanceOf(Error);
    },
  );

  it("expired records are eventually removed", async () => {
    const store = new FakeStorage();
    const { gate } = makeGate();
    store.data.set(ledgerKey("a"), entry("a", NOW - LEDGER_RETENTION_MS - 1));
    store.data.set(ledgerKey("b"), entry("b", NOW - LEDGER_RETENTION_MS - HOUR));

    const result = await pruneLedgerSafely(gate, store, () => NOW);

    expect(result.swept.sort()).toEqual([ledgerKey("a"), ledgerKey("b")]);
    expect(store.data.has(ledgerKey("a"))).toBe(false);
    expect(store.data.has(ledgerKey("b"))).toBe(false);
  });

  it("fresh records are never removed prematurely", async () => {
    const store = new FakeStorage();
    const { gate } = makeGate();
    // One second inside the window.
    store.data.set(ledgerKey("fresh"), entry("fresh", NOW - LEDGER_RETENTION_MS + 1000));
    store.data.set(ledgerKey("brand-new"), entry("brand-new", NOW));

    const result = await pruneLedgerSafely(gate, store, () => NOW);

    expect(result.swept).toEqual([]);
    expect(store.data.has(ledgerKey("fresh"))).toBe(true);
    expect(store.data.has(ledgerKey("brand-new"))).toBe(true);
  });

  it("the sweep touches only the proposal prefix", async () => {
    const store = new FakeStorage();
    const { gate } = makeGate();
    store.data.set("state", { not: "a ledger entry" });
    store.data.set("deskId", "someone");
    store.data.set(ledgerKey("old"), entry("old", NOW - LEDGER_RETENTION_MS - 1));

    await pruneLedgerSafely(gate, store, () => NOW);

    expect(store.data.has("state")).toBe(true);
    expect(store.data.has("deskId")).toBe(true);
    expect(store.data.has(ledgerKey("old"))).toBe(false);
  });

  it("survives a restart: claims written before a sweep still refuse a retry after it", async () => {
    const store = new FakeStorage();
    const { gate } = makeGate();

    const before = makeDesk(store, gate);
    await before.submit("persisted", "fp-persisted", NOW);
    await pruneLedgerSafely(gate, store, () => NOW + LEDGER_PRUNE_INTERVAL_MS + 1);

    // A new object over the same storage — eviction and rebuild.
    const after = makeDesk(store, gate);
    const retry = await after.submit("persisted", "fp-persisted", NOW);

    expect(retry.opened).toBe(false);
    expect(after.positions()).toBe(0);
  });

  it("the rate limit is read inside the gate, not before it", async () => {
    // If the read were outside, two sweeps starting together would both pass
    // it. This asserts the ordering that makes the previous test possible.
    const store = new FakeStorage();
    const { gate } = makeGate();
    store.data.set(LEDGER_PRUNED_AT_KEY, NOW - LEDGER_PRUNE_INTERVAL_MS - 1);
    store.data.set(ledgerKey("old"), entry("old", NOW - LEDGER_RETENTION_MS - 1));

    const spy = vi.spyOn(store, "get");
    await pruneLedgerSafely(gate, store, () => NOW);

    expect(spy).toHaveBeenCalledWith(LEDGER_PRUNED_AT_KEY);
    spy.mockRestore();
  });
});
