import { describe, expect, it } from "vitest";
import { mutateDesk, serialGate, type DeskStore, type Gate } from "./critical";
import { seedDeskData } from "./reduce";
import type { DeskData } from "./types";
import type { JournalEvent } from "../types";
import { INITIAL_ENGINE_STATE } from "../engine/types";

/**
 * The desk's state transition, under two requests at once.
 *
 * These are not tests of workerd. `blockConcurrencyWhile` does what it says,
 * and proving that again here would prove nothing about this codebase. What
 * is tested is the thing that was actually wrong: whether the desk's own
 * read-decide-write is one step, and whether it stays one step when the work
 * either side of it yields. Every production mutation goes through
 * `mutateDesk`, so a guarantee held here is held by all of them.
 *
 * The overlap is produced the way it happens in production -- by making the
 * store's I/O take time -- rather than by calling a reducer twice with the
 * same input, which cannot interleave and so cannot fail.
 */

/** A store whose reads and writes resolve only when the test lets them. */
function slowStore(initial: DeskData) {
  let current = initial;
  const pending: Array<() => void> = [];
  const hold = () =>
    new Promise<void>((resolve) => {
      pending.push(resolve);
    });

  const store: DeskStore = {
    load: async () => {
      await hold();
      return current;
    },
    save: async (data) => {
      await hold();
      current = data;
    },
  };

  return {
    store,
    /** Let every read and write awaited so far complete. */
    release(): void {
      pending.splice(0).forEach((resolve) => resolve());
    },
    get state(): DeskData {
      return current;
    },
  };
}

type Slow = ReturnType<typeof slowStore>;

/**
 * Run the given work to completion, letting the store's I/O through as it is
 * reached.
 *
 * A pump rather than a fixed number of ticks: under a gate the second
 * request's read does not even exist until the first has written, so how many
 * turns the whole thing takes is exactly what is under test.
 */
async function settle<T>(slow: Slow, work: Array<Promise<T>>): Promise<void> {
  const all = Promise.allSettled(work);
  let done = false;
  void all.then(() => {
    done = true;
  });
  for (let i = 0; i < 200 && !done; i += 1) {
    slow.release();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  await all;
}

/** The gate production uses, modelled: nothing else runs inside it. */
const gate = serialGate();

/** No gate at all -- what the desk had before this correction. */
const ungated: Gate = (fn) => fn();

const seeded = (): DeskData => ({ ...seedDeskData(), lastHeartbeat: 0 });

const checkIn = (at: number) => (data: DeskData) => ({
  data: { ...data, engine: { ...(data.engine ?? INITIAL_ENGINE_STATE), lastSeenAt: at } },
  events: [] as JournalEvent[],
});

const beat = (at: number) => (data: DeskData) => ({
  data: { ...data, lastHeartbeat: at },
  events: [] as JournalEvent[],
});

describe("two requests changing the desk at once", () => {
  it("keeps a check-in that lands while another write is in flight", async () => {
    const slow = slowStore(seeded());
    const g = serialGate();

    const tick = mutateDesk(g, slow.store, beat(111));
    const poll = mutateDesk(g, slow.store, checkIn(222));
    await settle(slow, [tick, poll]);

    // Both landed. Neither read a copy taken before the other wrote.
    expect(slow.state.lastHeartbeat).toBe(111);
    expect(slow.state.engine?.lastSeenAt).toBe(222);
  });

  it("keeps a check-in that lands while a proposal is being decided", async () => {
    const slow = slowStore(seeded());
    const g = serialGate();

    const proposal = mutateDesk(g, slow.store, (data) => ({
      data: { ...data, positions: [{ id: "p-1" } as never, ...data.positions] },
      events: [],
    }));
    const poll = mutateDesk(g, slow.store, checkIn(999));
    await settle(slow, [proposal, poll]);

    expect(slow.state.engine?.lastSeenAt).toBe(999);
    expect(slow.state.positions.some((p) => p.id === "p-1")).toBe(true);
  });

  it("does not let a proposal's write bury a newer check-in", async () => {
    const slow = slowStore(seeded());
    const g = serialGate();

    const poll = mutateDesk(g, slow.store, checkIn(500));
    const proposal = mutateDesk(g, slow.store, (data) => ({
      data: { ...data, botState: "Running" as const },
      events: [],
    }));
    await settle(slow, [poll, proposal]);

    expect(slow.state.engine?.lastSeenAt).toBe(500);
    expect(slow.state.botState).toBe("Running");
  });

  it("reads the state inside the gate, not a copy taken before it", async () => {
    const slow = slowStore(seeded());
    const g = serialGate();
    const seen: Array<number | null | undefined> = [];

    const first = mutateDesk(g, slow.store, checkIn(1));
    const second = mutateDesk(g, slow.store, (data) => {
      seen.push(data.engine?.lastSeenAt);
      return checkIn(2)(data);
    });
    await settle(slow, [first, second]);

    // The second step saw the first one's write, which is only possible if it
    // loaded after the first had finished saving.
    expect(seen).toEqual([1]);
    expect(slow.state.engine?.lastSeenAt).toBe(2);
  });

  it("is the gate that protects it, not the shape of the code", async () => {
    const slow = slowStore(seeded());

    // Same two mutations, with the gate taken out. This is the window the
    // desk had while its journal write sat between the load and the save.
    const tick = mutateDesk(ungated, slow.store, beat(111));
    const poll = mutateDesk(ungated, slow.store, checkIn(222));
    await settle(slow, [tick, poll]);

    // One of them is gone. Which one is a race and not worth asserting; that
    // either can be lost is the whole finding.
    const kept = [slow.state.lastHeartbeat === 111, slow.state.engine?.lastSeenAt === 222];
    expect(kept).not.toEqual([true, true]);
  });

  it("hands back the events rather than writing them inside the gate", async () => {
    const slow = slowStore(seeded());
    const event = { id: "e-1" } as JournalEvent;

    const run = mutateDesk(gate, slow.store, (data) => ({ data, events: [event] }));
    await settle(slow, [run]);

    await expect(run).resolves.toMatchObject({ events: [event] });
  });

  it("does not wedge the gate when a step throws", async () => {
    const slow = slowStore(seeded());
    const g = serialGate();

    const boom = mutateDesk(g, slow.store, () => {
      throw new Error("no");
    });
    const after = mutateDesk(g, slow.store, checkIn(7));
    await settle(slow, [boom, after]);

    await expect(boom).rejects.toThrow("no");
    await after;
    expect(slow.state.engine?.lastSeenAt).toBe(7);
  });

  it("runs the next step only once the previous one has written", async () => {
    const slow = slowStore(seeded());
    const g = serialGate();
    const order: string[] = [];

    const first = mutateDesk(g, { ...slow.store, save: async (d) => { order.push("save-1"); await slow.store.save(d); } }, beat(1));
    const second = mutateDesk(g, { ...slow.store, load: async () => { order.push("load-2"); return slow.store.load(); } }, beat(2));
    await settle(slow, [first, second]);

    expect(order).toEqual(["save-1", "load-2"]);
  });
});
