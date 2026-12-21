/**
 * Master 04F — Phase A4: per-account loop state and isolation.
 *
 * The question every test here asks is the same one: can what happens to
 * one account reach another? A4 §5 answers no, and the point of a desk that
 * runs several funded accounts at once is that the answer stays no when
 * something goes wrong on one of them.
 */

import { describe, expect, it } from "vitest";
import {
  accountLoops,
  clearHalt,
  freshLoop,
  haltLoop,
  loopFor,
  loopRunning,
  orphanLoopKeys,
  rollupBotState,
  setAllLoops,
  syncAssignmentIds,
  syncLoops,
  withLoop,
} from "./loops";
import { applyCommand, seedDeskData } from "./reduce";
import { migrate, SCHEMA_VERSION } from "./migrate";
import {
  A4_NOW,
  accountFixture,
  assignmentFixture,
  strategyFixture,
  v1Populated,
} from "./a4-fixtures";
import type { CommandContext, DeskData } from "./types";

const NOW = A4_NOW;

const desk = (over: Partial<DeskData> = {}): DeskData => {
  const r = migrate(v1Populated(over), 1, SCHEMA_VERSION);
  if (!r.ok) throw new Error(`fixture would not migrate: ${r.detail}`);
  return r.data;
};

const ctx = (over: Partial<CommandContext> = {}): CommandContext => ({
  now: NOW,
  operatorId: "user-1",
  ...over,
});

/* ========================================================== the accessors */

describe("account-scoped access to loop state", () => {
  it("finds a loop by the account's own id", () => {
    expect(loopFor(desk(), "acc-1")?.accountId).toBe("acc-1");
  });

  it("returns nothing for an account that has no loop", () => {
    const d = desk();
    const loops = { ...d.accountLoops };
    delete loops["acc-2"];
    expect(loopFor({ ...d, accountLoops: loops }, "acc-2")).toBeNull();
  });

  it("returns nothing on a desk that has no loop map at all", () => {
    expect(loopFor(v1Populated(), "acc-1")).toBeNull();
  });

  it("refuses a loop filed under a key it disagrees with", () => {
    /**
     * A4 §3: *"a loop cannot manage another account's state."* A record
     * whose own `accountId` is not the key it sits under is exactly the
     * corruption that would let one happen, so it is read as absent rather
     * than as whichever account it claims.
     */
    const d = desk();
    const loops = { ...d.accountLoops, "acc-1": { ...d.accountLoops!["acc-1"], accountId: "acc-2" } };
    expect(loopFor({ ...d, accountLoops: loops }, "acc-1")).toBeNull();
  });

  it("never treats an unknown loop key as an account", () => {
    /**
     * A4 §3: *"unknown account IDs in the loop map must not be treated as
     * valid accounts."* Iteration is driven by `data.accounts`, so a ghost
     * key is not merely filtered out — it is unreachable.
     */
    const d = desk();
    const loops = { ...d.accountLoops, ghost: freshLoop(accountFixture("ghost"), NOW) };
    const withGhost = { ...d, accountLoops: loops };

    expect(accountLoops(withGhost).map((x) => x.account.id)).toEqual(["acc-1", "acc-2"]);
    expect(orphanLoopKeys(withGhost)).toEqual(["ghost"]);
    expect(loopFor(withGhost, "ghost")).toBeNull();
  });

  it("iterates deterministically, in the desk's own account order", () => {
    const d = desk();
    for (let i = 0; i < 5; i += 1) {
      expect(accountLoops(d).map((x) => x.account.id)).toEqual(["acc-1", "acc-2"]);
    }
  });

  it("a fresh loop is never born running", () => {
    const loop = freshLoop(accountFixture("acc-9"), NOW);
    expect(loop.botState).toBe("Paused");
    expect(loop.halt).toBeNull();
    expect(loop.assignmentIds).toEqual([]);
    expect(loopRunning(loop)).toBe(false);
  });
});

/* ============================================================== isolation */

describe("one account's trouble stays with it", () => {
  it("halting one account leaves the other running", () => {
    const started = setAllLoops(desk(), "Running", NOW);
    const halted = haltLoop(started, "acc-1", "daily-loss", "Daily loss limit reached.", NOW);

    expect(loopFor(halted, "acc-1")?.halt?.reason).toBe("daily-loss");
    expect(loopRunning(loopFor(halted, "acc-1")!)).toBe(false);

    expect(loopFor(halted, "acc-2")?.halt).toBeNull();
    expect(loopRunning(loopFor(halted, "acc-2")!)).toBe(true);
  });

  it("an error on one account leaves the other running", () => {
    const started = setAllLoops(desk(), "Running", NOW);
    const broken = withLoop(started, "acc-1", { botState: "Error" });

    expect(loopFor(broken, "acc-1")?.botState).toBe("Error");
    expect(loopRunning(loopFor(broken, "acc-2")!)).toBe(true);
  });

  it("a halt keeps the moment it started, so a re-halt does not reset it", () => {
    const started = setAllLoops(desk(), "Running", NOW);
    const once = haltLoop(started, "acc-1", "daily-loss", "first", NOW);
    const twice = haltLoop(once, "acc-1", "daily-loss", "second", NOW + 60_000);
    expect(loopFor(twice, "acc-1")?.halt?.since).toBe(NOW);
  });

  it("clearing one account's halt does not touch another's", () => {
    let d = setAllLoops(desk(), "Running", NOW);
    d = haltLoop(d, "acc-1", "daily-loss", "a", NOW);
    d = haltLoop(d, "acc-2", "max-drawdown", "b", NOW);
    d = clearHalt(d, "acc-1");

    expect(loopFor(d, "acc-1")?.halt).toBeNull();
    expect(loopFor(d, "acc-2")?.halt?.reason).toBe("max-drawdown");
  });

  it("patching one loop leaves every other loop object identical", () => {
    const d = setAllLoops(desk(), "Running", NOW);
    const patched = withLoop(d, "acc-1", { connection: "Delayed" });
    expect(patched.accountLoops!["acc-2"]).toBe(d.accountLoops!["acc-2"]);
  });

  it("patching an account that has no loop changes nothing", () => {
    const d = desk();
    expect(withLoop(d, "nobody", { botState: "Running" })).toBe(d);
  });
});

/* ================================================================= rollup */

describe("the desk-wide state is a truthful rollup", () => {
  const loops = (...states: ("Running" | "Paused" | "Stopped" | "Error")[]): DeskData => {
    let d = desk();
    const ids = ["acc-1", "acc-2"];
    states.forEach((s, i) => (d = withLoop(d, ids[i], { botState: s })));
    return d;
  };

  it("is Error when any account is in error, whatever the others are doing", () => {
    expect(rollupBotState(loops("Running", "Error"))).toBe("Error");
    expect(rollupBotState(loops("Error", "Running"))).toBe("Error");
  });

  it("is Running when at least one account is genuinely running", () => {
    expect(rollupBotState(loops("Running", "Paused"))).toBe("Running");
    expect(rollupBotState(loops("Stopped", "Running"))).toBe("Running");
  });

  it("is not Running when the only running account is halted", () => {
    const halted = haltLoop(loops("Running", "Stopped"), "acc-1", "daily-loss", "x", NOW);
    expect(rollupBotState(halted)).toBe("Paused");
  });

  it("is Paused when accounts are paused and none is running", () => {
    expect(rollupBotState(loops("Paused", "Stopped"))).toBe("Paused");
  });

  it("is Stopped when every account is stopped", () => {
    expect(rollupBotState(loops("Stopped", "Stopped"))).toBe("Stopped");
  });

  it("is Stopped on a desk with no accounts", () => {
    expect(rollupBotState(desk({ accounts: [], strategies: [], assignments: [] }))).toBe("Stopped");
  });
});

/* ======================================================= lifecycle upkeep */

describe("loops follow the accounts they belong to", () => {
  it("a new account gets a fresh paused loop", () => {
    const d = setAllLoops(desk(), "Running", NOW);
    const grown = syncLoops({ ...d, accounts: [...d.accounts, accountFixture("acc-3")] }, NOW);

    expect(loopFor(grown, "acc-3")?.botState).toBe("Paused");
    // And it did not inherit the running state of the desk it joined.
    expect(loopRunning(loopFor(grown, "acc-3")!)).toBe(false);
    expect(loopRunning(loopFor(grown, "acc-1")!)).toBe(true);
  });

  it("a removed account's loop is retired with it", () => {
    const d = desk();
    const shrunk = syncLoops({ ...d, accounts: d.accounts.filter((a) => a.id !== "acc-2") }, NOW);
    expect(Object.keys(shrunk.accountLoops ?? {})).toEqual(["acc-1"]);
    expect(orphanLoopKeys(shrunk)).toEqual([]);
  });

  it("re-adding an account does not inherit the state it had before", () => {
    /**
     * A4 §3: *"re-adding an account must not inherit another account's
     * state."* The same holds for its own: a removed account's halt,
     * running flag and assignment list go with it, and the account that
     * comes back is a new one as far as the loop is concerned.
     */
    let d = setAllLoops(desk(), "Running", NOW);
    d = haltLoop(d, "acc-2", "max-drawdown", "blown", NOW);

    const removed = syncLoops({ ...d, accounts: d.accounts.filter((a) => a.id !== "acc-2") }, NOW);
    const readded = syncLoops(
      { ...removed, accounts: [...removed.accounts, accountFixture("acc-2")] },
      NOW + 1000,
    );

    const loop = loopFor(readded, "acc-2")!;
    expect(loop.halt).toBeNull();
    expect(loop.botState).toBe("Paused");
    expect(loop.assignmentIds).toEqual([]);
  });

  it("never keys loop state by provider", () => {
    // Two accounts at the same provider, one halted. If state were keyed by
    // provider the sibling would be halted too.
    const d = setAllLoops(desk(), "Running", NOW);
    expect(d.accounts[0].providerId).toBe(d.accounts[1].providerId);
    const halted = haltLoop(d, "acc-1", "provider-unavailable", "outage", NOW);
    expect(loopRunning(loopFor(halted, "acc-2")!)).toBe(true);
  });

  it("assignment ids come only from real assignment records on that account", () => {
    const d = desk();
    const assignments = [
      assignmentFixture({ id: "asg-1", accountId: "acc-1" }),
      assignmentFixture({ id: "asg-2", accountId: "acc-2" }),
    ];
    const synced = syncAssignmentIds({ ...d, assignments }, assignments);
    expect(loopFor(synced, "acc-1")?.assignmentIds).toEqual(["asg-1"]);
    expect(loopFor(synced, "acc-2")?.assignmentIds).toEqual(["asg-2"]);
  });

  it("an account with no assignments carries an empty list, never an invented id", () => {
    const d = desk();
    expect(syncAssignmentIds(d, []).accountLoops!["acc-1"].assignmentIds).toEqual([]);
  });
});

/* ============================================ the desk-wide bot commands */

describe("the desk-wide run, pause and stop controls", () => {
  const run = (data: DeskData, state: "Running" | "Paused" | "Stopped") =>
    applyCommand(data, { type: "setBotState", state }, ctx()).data;

  it("starting the desk starts every account's loop", () => {
    const started = run(desk(), "Running");
    expect(accountLoops(started).every(({ loop }) => loop.botState === "Running")).toBe(true);
    expect(started.botState).toBe("Running");
  });

  it("starting the desk lifts halts, because the operator has just said go", () => {
    const halted = haltLoop(setAllLoops(desk(), "Running", NOW), "acc-1", "daily-loss", "x", NOW);
    const restarted = setAllLoops(halted, "Running", NOW);
    expect(loopFor(restarted, "acc-1")?.halt).toBeNull();
  });

  it("pausing the desk pauses every loop without clearing halts", () => {
    const halted = haltLoop(setAllLoops(desk(), "Running", NOW), "acc-1", "daily-loss", "x", NOW);
    const paused = setAllLoops(halted, "Paused", NOW);
    expect(accountLoops(paused).every(({ loop }) => loop.botState === "Paused")).toBe(true);
    expect(loopFor(paused, "acc-1")?.halt?.reason).toBe("daily-loss");
  });

  it("the rollup is written back onto the desk", () => {
    const stopped = setAllLoops(desk(), "Stopped", NOW);
    expect(stopped.botState).toBe("Stopped");
    expect(stopped.botState).toBe(rollupBotState(stopped));
  });

  it("a seeded desk is already at the current schema with a loop map", () => {
    const seeded = seedDeskData();
    expect(seeded.schemaVersion).toBe(SCHEMA_VERSION);
    expect(orphanLoopKeys(seeded)).toEqual([]);
    expect(accountLoops(seeded).length).toBe(seeded.accounts.length);
  });
});

void strategyFixture;
