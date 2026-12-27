/**
 * The six-position gold limit, on the real Durable Object runtime. (Master 15.)
 *
 * workerd runs the shipped `DeskBot` with SQLite-backed Durable Object storage, its own input gates,
 * `blockConcurrencyWhile` and alarms, and a real local D1 journal. What is not real: the price feed,
 * and the approval list, because no strategy is approved. The last test runs the real list.
 *
 * Final counts are read from storage by a new instance, after the one that decided was thrown away.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import type { ProposalOutcome } from "../../src/lib/engine/types";
import { Runtime } from "./runtime";
import type { DeskView, HeldPosition, Setup } from "./shapes";

type Kind = "DESK" | "WATCHED" | "SLOW" | "SLOW_UNLOCKED" | "UNLOCKED";
let app: Runtime, noLimit: Runtime;
const folder = mkdtempSync(join(tmpdir(), "six-positions-"));
beforeAll(async () => {
  [app, noLimit] = await Promise.all([
    Runtime.start({ testApprovals: true }, join(folder, "app")),
    Runtime.start({ testApprovals: true, noLimit: true }, join(folder, "no-limit")),
  ]);
});
beforeEach(() => { app.gold = 3750; });

const rows: Record<string, string | number>[] = [];
afterAll(async () => {
  await Promise.all([app.stop(), noLimit.stop()]);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync("data/master-15", { recursive: true });
  writeFileSync("data/master-15/results.json", JSON.stringify(rows, null, 1));
  console.table(rows);
});

let desks = 0, ids = 0;
const proposal = (over: object = {}) => ({
  proposalId: `prop-${String((ids += 1)).padStart(6, "0")}`, deskId: "user-test-operator", symbol: "XAUUSD", direction: "long", entryType: "market",
  entryPrice: null, stopLoss: 3700, takeProfits: [3850], strategyId: "engine", regime: "trend", setupScore: 0.8,
  createdAt: Date.now(), expiresAt: Date.now() + 120_000, ...over,
});
type Proposal = ReturnType<typeof proposal>;
const many = (n: number) => Array.from({ length: n }, () => proposal());
const holding = (n: number, accounts: number, more: Partial<HeldPosition> = {}): HeldPosition[] =>
  Array.from({ length: n }, (_, i) => ({ account: `acc-${(i % accounts) + 1}`, ...more }));

async function open(setup: Setup, kind: Kind = "DESK", rt = app) {
  const at = `${kind}/desk-${(desks += 1)}`;
  await rt.call(`${at}/__setup`, setup);
  // The state is read back from disk by an instance that never saw the setup.
  const crash = () => rt.call(`${at}/__crash`);
  await crash();
  const send = async (p: Proposal) => {
    const { status, body } = await rt.call(`${at}/proposal`, { proposal: p, receivedAt: Date.now() });
    return status === 200 ? (body as { record: { outcome: ProposalOutcome } }).record.outcome : null;
  };
  const read = async () => (await rt.call(`${at}/__read`)).body as DeskView;
  return {
    at, crash, send, read,
    race: (ps: Proposal[]) => Promise.all(ps.map(send)),
    /** What a new instance finds on disk. */
    reread: async () => { await crash(); return read(); },
    command: (c: object) => rt.call(`${at}/`, { commands: [c], operatorId: "user-test-operator" }),
    poll: () => rt.call(`${at}/`),
    quiet: () => rt.call(`${at}/__quiet`),
    nextWrite: (what: "fail" | "crash-before" | "crash-after") => rt.call(`${at}/__next-write`, what),
    async until(done: (v: DeskView) => boolean) {
      for (let i = 0; i < 80; i += 1) { const v = await read(); if (done(v)) return v; await new Promise((r) => setTimeout(r, 100)); }
      throw new Error(`never happened: ${JSON.stringify(await read())}`);
    },
  };
}
const count = (answers: (ProposalOutcome | null)[]) => answers.reduce((n, a) => n + (a?.kind === "accepted" ? a.positionIds.length : 0), 0);
const accepted = (answers: (ProposalOutcome | null)[]) => answers.filter((a) => a?.kind === "accepted").length;
const total = (v: DeskView) => v.open + v.pending;
const unique = (v: DeskView) => new Set(v.positions.map((p) => p.id)).size === v.positions.length;
const why = (a: ProposalOutcome | null) => (a?.kind === "rejected" ? (a.control ?? a.reason) : a?.kind);

/** `proposed`, `accepted` and `rejected` count positions, not messages. */
function note(test: string, initial: string | number, proposed: number, took: number, final: string | number, storage: string) {
  rows.push({ test, initial, proposed, accepted: took, rejected: proposed - took, final, storage });
}

/* --- 1. one limit for the whole desk ----------------------------------- */

it("1a. six across three accounts: a seventh is refused on every account", async () => {
  const d = await open({ accounts: 3, positions: holding(6, 3) });
  const a = await d.send(proposal());
  expect(a).toMatchObject({ kind: "rejected", reason: "risk-blocked", control: "desk-position-limit" });
  const v = await d.reread();
  expect(v.open).toBe(6); expect(v.ledger).toBe(1);
  note("1a six held on 3 accounts", 6, 3, count([a]), v.open, "refusal stored in the ledger; new instance reads 6");
});

it("1b. filled by real proposals on four accounts, it stops at six", async () => {
  const d = await open({ accounts: 4 }); const answers = [];
  for (const p of many(4)) answers.push(await d.send(p));
  const v = await d.reread();
  expect(count(answers)).toBe(6); expect(v.open).toBe(6); expect(unique(v)).toBe(true);
  expect(new Set(v.positions.map((p) => p.accountId)).size).toBe(4);
  note("1b filled in turn, 4 accounts", 0, 16, 6, v.open, "one write per proposal; new instance reads 6");
});

it("1c. a desk already over the limit opens nothing until it is back under it", async () => {
  const d = await open({ accounts: 2, positions: holding(8, 2) });
  const first = await d.send(proposal());
  for (const id of ["held-0", "held-1"]) await d.command({ type: "closePosition", id });
  const second = await d.send(proposal());
  await d.command({ type: "closePosition", id: "held-2" });
  const third = await d.send(proposal());
  expect([why(first), why(second), why(third)]).toEqual(["desk-position-limit", "desk-position-limit", "accepted"]);
  const v = await d.reread(); expect(v.open).toBe(6);
  note("1c starts over the limit", 8, 6, count([first, second, third]), v.open, "8 kept, none added; 3 closed, then 1 opened");
});

/* --- 2. races ----------------------------------------------------------- */

it("2a. five held, 40 separate requests at once: exactly one gets in, on 25 desks", async () => {
  let took = 0;
  for (let round = 0; round < 25; round += 1) {
    const d = await open({ accounts: 1, positions: holding(5, 1) }, round < 5 ? "WATCHED" : "DESK");
    const answers = await d.race(many(40));
    expect(answers.every((a) => a !== null)).toBe(true); expect(accepted(answers)).toBe(1); took += count(answers);
    if (round < 5) {
      const { writes } = await d.read();
      expect(writes).toHaveLength(40);
      // Position and claim in one write, inside the lock, never past six.
      expect(writes.every((w) => w.locked && w.keys.join() === "state,ledger" && w.open <= 6)).toBe(true);
    }
    const v = await d.reread(); expect(v.open).toBe(6); expect(v.ledger).toBe(40);
  }
  note("2a 25 desks x 40 requests at once", "5 each", 1000, took, "6 each", "state and claim in one locked write; 40 claims per desk");
});

it("2b. five over three accounts, 200 at once from inside Workers", async () => {
  const d = await open({ accounts: 3, positions: holding(5, 3) }, "WATCHED");
  const [, name] = d.at.split("/");
  const answers = (await Promise.all(Array.from({ length: 4 }, async () =>
    (await app.call(`fan/WATCHED/${name}`, many(50).map((p) => ({ proposal: p, receivedAt: Date.now() })))).body as { record: { outcome: ProposalOutcome } }[],
  ))).flat().map((r) => r.record.outcome);
  expect(answers).toHaveLength(200); expect(count(answers)).toBe(1);
  const { writes } = await d.read(); expect(Math.max(...writes.map((w) => w.open))).toBe(6);
  const v = await d.reread(); expect(v.open).toBe(6); expect(v.ledger).toBe(200);
  note("2b 200 at once, 3 accounts", 5, 600, 1, v.open, "highest count in any write: 6");
});

it("2c. proposals racing real alarms and polls: six, with nothing lost", async () => {
  const d = await open({ accounts: 2, positions: holding(3, 2), alarmInMs: 50 }, "WATCHED");
  const answers: (ProposalOutcome | null)[] = [];
  // Longer than one 2.5-second tick, so alarms land among the proposals.
  for (const end = Date.now() + 6_000; Date.now() < end; ) {
    const [some] = await Promise.all([d.race(many(6)), d.poll()]);
    answers.push(...some); await new Promise((r) => setTimeout(r, 150));
  }
  const { writes } = await d.read();
  const ticks = writes.filter((w) => w.keys.length === 1).length;
  expect(ticks).toBeGreaterThanOrEqual(2); expect(writes.every((w) => w.locked && w.open <= 6)).toBe(true);
  expect(count(answers)).toBe(3);
  const v = await d.reread(); expect(v.open).toBe(6);
  note("2c racing alarms and polls", 3, answers.length * 2, 3, v.open, `${ticks} tick writes among ${answers.length} decisions, all locked`);
});

it("2d. the object is thrown away mid-race, and every proposal is sent again", async () => {
  let lost = 0, took = 0;
  for (let round = 0; round < 10; round += 1) {
    const d = await open({ accounts: 1, positions: holding(3, 1) }, "SLOW");
    const ps = many(20); const racing = d.race(ps);
    await new Promise((r) => setTimeout(r, 30 + round * 20)); await d.crash();
    const first = await racing; lost += first.filter((a) => a === null).length;
    const again = await d.race(ps);
    // An answer once given still holds after the crash.
    first.forEach((a, i) => { if (a) expect(again[i]).toEqual(a); });
    expect(count(again)).toBe(3); took += 3;
    const v = await d.reread(); expect(v.open).toBe(6); expect(unique(v)).toBe(true); expect(v.ledger).toBe(20);
    const kept = new Set(v.positions.map((p) => p.id));
    for (const a of again) if (a?.kind === "accepted") expect(a.positionIds.every((id) => kept.has(id))).toBe(true);
  }
  expect(lost).toBeGreaterThan(0);
  note("2d 10 crashes mid-race, all resent", "3 each", 200, took, "6 each", `${lost} answers lost, none opened twice`);
});

it("2e. a write is refused, or the object dies on it: both halves or neither, and a retry opens one", async () => {
  for (const what of ["fail", "crash-before", "crash-after"] as const) {
    const d = await open({ accounts: 1, positions: holding(5, 1) }, "WATCHED");
    await d.nextWrite(what);
    const p = proposal(); expect(await d.send(p)).toBeNull();
    const after = await d.read(); const wrote = after.ledger === 1;
    expect([after.open, after.ledger]).toEqual(wrote ? [6, 1] : [5, 0]);
    if (what !== "crash-after") expect(wrote).toBe(false);
    expect(count([await d.send(p)])).toBe(1);
    expect(count(await d.race(many(10)))).toBe(0);
    const v = await d.reread(); expect(v.open).toBe(6); expect(v.ledger).toBe(11);
    note(`2e write: ${what}`, 5, 11, 1, v.open, `after it: ${after.open} positions, ${after.ledger} claims`);
  }
});

it("2f. slow storage, so decisions overlap: the lock still lets in exactly one", async () => {
  const all = await Promise.all(Array.from({ length: 5 }, async () => {
    const d = await open({ accounts: 1, positions: holding(5, 1) }, "SLOW");
    const answers = await d.race(many(40)); const v = await d.reread();
    expect(count(answers)).toBe(1); expect(v.open).toBe(6); expect(v.ledger).toBe(40);
    return count(answers);
  }));
  note("2f 5 desks x 40, slow storage", "5 each", 200, all.reduce((a, b) => a + b), "6 each", "5 ms added to every read and write");
});

/* --- 3. two positions a setup -------------------------------------------- */

it("3. pairs: counted as built, and refused whole when one place is left", async () => {
  for (const [size, start, opens] of [[2, 5, 0], [2, 4, 2], [2, 3, 2], [3, 4, 0], [3, 3, 3], [7, 0, 0]] as const) {
    const d = await open({ accounts: 1, positions: holding(start, 1), limits: { positionsPerSetup: size } });
    const answers = await d.race(many(10));
    expect(count(answers)).toBe(opens);
    // The answer, the count and what was built all agree.
    for (const a of answers) if (a?.kind === "accepted") expect(a.positionIds).toHaveLength(size);
    const v = await d.reread(); expect(v.open).toBe(start + opens); expect(unique(v)).toBe(true);
    note(`3 ${size} a setup, 10 at once`, start, 10 * size, opens, v.open, "accepted ids match stored positions");
  }
  const d = await open({ accounts: 2, positions: holding(3, 2), limits: { positionsPerSetup: 2 } });
  const a = await d.send(proposal()); const v = await d.reread();
  expect(count([a])).toBe(2); expect(v.open).toBe(5);
  note("3 pairs on 2 accounts", 3, 4, 2, v.open, "first account's pair opened, second's refused whole");
});

/* --- 4. waiting orders ---------------------------------------------------- */

it("4a. waiting orders hold places: four open and two waiting leave no room", async () => {
  const d = await open({ accounts: 3, positions: [...holding(4, 3), ...holding(2, 3, { pending: true })] });
  const answers = await d.race(many(20));
  const v = await d.reread(); expect(count(answers)).toBe(0); expect([v.open, v.pending]).toEqual([4, 2]);
  note("4a 4 open + 2 waiting", "4+2", 60, 0, "4+2", "waiting orders counted from storage");
});

it("4b. three waiting orders fill on one real alarm while proposals arrive: never seven", async () => {
  const d = await open({ accounts: 3, positions: [...holding(3, 3), ...holding(3, 3, { pending: true })], alarmInMs: 300 }, "WATCHED");
  app.gold = 3756;
  const answers: (ProposalOutcome | null)[] = [];
  let v = await d.read();
  while (v.open < 6) { answers.push(...(await d.race(many(5)))); v = await d.read(); }
  answers.push(...(await d.race(many(5))));
  const { writes } = await d.read();
  expect(count(answers)).toBe(0); expect(writes.every((w) => w.open + w.pending === 6)).toBe(true);
  expect(writes.some((w, i) => i > 0 && writes[i - 1].open === 3 && w.open === 6)).toBe(true);
  v = await d.reread(); expect([v.open, v.pending]).toEqual([6, 0]);
  note("4b 3 waiting fill in one tick", "3+3", answers.length * 3, 0, "6+0", "3 to 6 open in one locked write");
});

it("4c. more waiting orders than places: each fill is counted before the next", async () => {
  app.gold = 3756;
  await Promise.all(([[5, 4, 1], [4, 4, 2], [6, 3, 0]] as const).map(async ([opened, waiting, fills]) => {
    const d = await open({ accounts: 3, positions: [...holding(waiting, 3, { pending: true }), ...holding(opened, 3)], alarmInMs: 50 }, "WATCHED");
    // Two alarms, so a second tick gets its chance to overfill too.
    await d.until((x) => x.writes.filter((w) => w.keys.length === 1).length >= 2);
    const { writes } = await d.read(); expect(Math.max(...writes.map((w) => w.open))).toBe(6);
    const v = await d.reread(); expect([v.open, v.pending]).toEqual([6, waiting - fills]);
    note("4c too many waiting, 2 ticks", `${opened}+${waiting}`, waiting, fills, `6+${v.pending}`, "highest open count in any write: 6");
  }));
});

it("4d. a waiting order does not take a place freed in the same step, only at the next", async () => {
  const d = await open({ accounts: 2, positions: [{ account: "acc-1", pending: true }, ...holding(5, 2), { account: "acc-1", targets: [{ label: "TP1", price: 3752, closePercent: 100, hit: false }] }], alarmInMs: 50 }, "WATCHED");
  app.gold = 3756;
  const v = await d.until((x) => x.pending === 0);
  const ticks = v.writes.filter((w) => w.keys.length === 1).map((w) => `${w.open}+${w.pending}`);
  expect(ticks.slice(0, 2)).toEqual(["5+1", "6+0"]);
  const end = await d.reread(); expect([end.open, end.closed.length]).toEqual([6, 1]);
  note("4d a close and a fill together", "6+1", 1, 1, "6+0", `successive writes: ${ticks.slice(0, 2).join(", ")}`);
});

/* --- 5. lifecycle ---------------------------------------------------------- */

it("5a. each close frees one place, and only one", async () => {
  const d = await open({ accounts: 2, positions: holding(6, 2) });
  let took = 0;
  for (let i = 0; i < 3; i += 1) {
    await d.command({ type: "closePosition", id: `held-${i}` });
    const answers = await d.race(many(10)); expect(count(answers)).toBe(1); took += 1;
    expect((await d.read()).open).toBe(6);
  }
  const v = await d.reread(); expect(v.open).toBe(6); expect(v.closed).toHaveLength(3); expect(unique(v)).toBe(true);
  note("5a close one, 3 times", 6, 60, took, v.open, "3 closes and 3 openings stored");
});

it("5b. reducing a position, by hand or at a target, frees nothing", async () => {
  const half = [{ label: "TP1", price: 3752, closePercent: 50, hit: false }, { label: "TP2", price: 3900, closePercent: 50, hit: false }];
  const d = await open({ accounts: 2, positions: [{ account: "acc-1", lots: 0.1, targets: half }, ...holding(5, 2, { lots: 0.1 })], alarmInMs: 50 });
  await d.command({ type: "modifyPosition", id: "held-1", patch: { lots: 0.04 } });
  const one = await d.race(many(10));
  app.gold = 3753;
  await d.until((x) => x.positions.some((p) => p.id === "held-0" && p.status === "Partially Closed"));
  const two = await d.race(many(10));
  expect(count([...one, ...two])).toBe(0);
  const v = await d.reread(); expect(v.open).toBe(6);
  expect(v.positions.find((p) => p.id === "held-1")!.lots).toBe(0.04); expect(v.positions.find((p) => p.id === "held-0")!.lots).toBe(0.05);
  note("5b two reductions", 6, 40, 0, v.open, "smaller sizes stored, still 6 positions");
});

it("5c. stops hit on a real alarm at the limit free every place", async () => {
  const d = await open({ accounts: 3, positions: holding(6, 3), alarmInMs: 50 });
  app.gold = 3699;
  await d.until((x) => x.open === 0); app.gold = 3750;
  await d.quiet(); await d.poll(); await new Promise((r) => setTimeout(r, 2_600)); await d.poll();
  const answers = await d.race(many(20));
  const v = await d.reread(); expect(count(answers)).toBe(6); expect(v.open).toBe(6);
  expect(v.closed.filter((c) => c.exitReason === "Stop loss")).toHaveLength(6);
  note("5c all stopped out, then 20 at once", 6, 60, 6, v.open, "6 stop-loss results stored, then 6 new positions");
});

it("5d. cancelling a waiting order frees its place", async () => {
  const d = await open({ accounts: 1, positions: [...holding(1, 1, { pending: true }), ...holding(5, 1)] });
  const before = await d.send(proposal()); await d.command({ type: "closePosition", id: "held-0" });
  const after = await d.race(many(10));
  expect([why(before), count(after)]).toEqual(["desk-position-limit", 1]);
  const v = await d.reread(); expect([v.open, v.pending]).toEqual([6, 0]);
  note("5d cancel a waiting order", "5+1", 11, 1, "6+0", "cancelled order gone from storage");
});

/* --- 6. identity -------------------------------------------------------------- */

it("6a. proposals on several accounts at the same instant get different ids", async () => {
  let shared = 0;
  for (let round = 0; round < 10; round += 1) {
    const d = await open({ accounts: 3 });
    const tag = `scalper-${String(round).padStart(3, "0")}`;
    const answers = await d.race(Array.from({ length: 8 }, (_, i) => proposal({ proposalId: `${tag}-${i}` })));
    const v = await d.reread(); expect(count(answers)).toBe(6); expect(v.open).toBe(6); expect(unique(v)).toBe(true);
    const instants = v.positions.map((p) => p.openedAt); shared += instants.length - new Set(instants).size;
  }
  expect(shared).toBeGreaterThan(0);
  note("6a 10 desks x 8 alike, 3 accounts", "0 each", 240, 60, "6 each", `${shared} positions shared a millisecond, no shared ids`);
});

it("6b. one proposal sent 50 times at once, then again after a crash, opens once", async () => {
  const d = await open({ accounts: 2 }); const p = proposal();
  const answers = await d.race(Array.from({ length: 50 }, () => p)); await d.crash();
  answers.push(await d.send(p));
  for (const a of answers) expect(a).toEqual(answers[0]);
  const changed = await d.send({ ...p, stopLoss: 3710 }); expect(changed).toMatchObject({ reason: "idempotency-conflict" });
  const v = await d.reread(); expect(v.open).toBe(2); expect(v.ledger).toBe(1); expect(unique(v)).toBe(true);
  note("6b 52 copies of one proposal, 2 accounts", 0, 104, 2, v.open, "one claim; every copy given the first answer");
});

it("6c. a refused proposal stays refused when it is sent again after a place frees up", async () => {
  const d = await open({ accounts: 1, positions: holding(6, 1) }); const p = proposal();
  const first = await d.send(p); await d.command({ type: "closePosition", id: "held-0" });
  const again = await d.send(p); expect(again).toEqual(first);
  const v = await d.reread(); expect(v.open).toBe(5);
  note("6c refused, one closed, resent", 6, 2, 0, v.open, "stored refusal returned");
});

/* --- the other way in, and a restart -------------------------------------------- */

it("7. the built-in strategies, eight accounts on one real alarm: six, with different ids", async () => {
  const d = await open({ accounts: 8, bound: false, alarmInMs: 50 }, "WATCHED");
  const v0 = await d.until((x) => x.open > 0);
  expect(v0.writes.every((w) => w.locked && w.open <= 6)).toBe(true);
  const v = await d.reread(); expect(v.open).toBe(6); expect(unique(v)).toBe(true); expect(v.decisions).toContain("desk-position-limit");
  note("7 built-in path, 8 accounts, one tick", 0, 8, 6, v.open, "all six in one locked write");
});

it("8. six positions survive a full stop of workerd, and still refuse a seventh", async () => {
  const at = join(folder, "restart"); let rt = await Runtime.start({ testApprovals: true }, at);
  try {
    const d = await open({ accounts: 2, positions: holding(5, 2) }, "DESK", rt);
    const p = proposal(); const first = await d.send(p); expect(count([first])).toBe(1);
    await rt.stop(); rt = await Runtime.start({ testApprovals: true }, at);
    const post = async (x: Proposal) => ((await rt.call(`${d.at}/proposal`, { proposal: x, receivedAt: Date.now() })).body as { record: { outcome: ProposalOutcome } }).record.outcome;
    expect((await rt.call(`${d.at}/__read`)).body).toMatchObject({ open: 6, ledger: 1 });
    expect(await post(p)).toEqual(first); expect(why(await post(proposal()))).toBe("desk-position-limit");
    const v = (await rt.call(`${d.at}/__read`)).body as DeskView; expect(v.open).toBe(6);
    note("8 runtime stopped and restarted", 5, 6, 1, v.open, "read back from the SQLite file by a new process");
    // The journal really was written, to D1.
    expect(await rt.journalled("order.filled")).toBe(1);
  } finally { await rt.stop(); }
});

/* --- Master 28: what equity has done survives a crash ------------------------- */

it("10. the equity peak and a manual partial close are read back from disk", async () => {
  // 0.20 lots from 3750 move $20 for each $1. The bid is $0.10 under the middle.
  const d = await open({ accounts: 1, positions: [{ account: "acc-1", lots: 0.2 }], alarmInMs: 50 });
  const start = (await d.read()).money[0].balance;
  app.gold = 3760.1; // +200
  await d.until((v) => v.money[0].equity === start + 200);
  expect((await d.reread()).money[0]).toEqual({ balance: start, equity: start + 200, peak: start + 200, worst: 0 });
  app.gold = 3740.1; // -200, so 400 below the peak
  await d.until((v) => v.money[0].equity === start - 200);
  expect((await d.reread()).money[0]).toEqual({ balance: start, equity: start - 200, peak: start + 200, worst: 400 });
  // Half closes at 3739.95: -$10.05 x 10. The other half is still down $100.
  await d.command({ type: "modifyPosition", id: "held-0", patch: { lots: 0.1 } });
  const v = await d.reread();
  expect(v.money[0]).toEqual({ balance: start - 100.5, equity: start - 200.5, peak: start + 200, worst: 400.5 });
  expect(v.positions).toMatchObject([{ id: "held-0", lots: 0.1, status: "Partially Closed" }]);
  expect(v.closed).toEqual([{ accountId: "acc-1", exitReason: "Manual close", lots: 0.1 }]);
  note("10 equity peak and partial close", 1, 0, 0, v.open, "peak, worst fall, balance and closing read back after three crashes");
});

/* --- controls: these must fail the limit ------------------------------------------- */

it("control: with the limit taken out, the same race goes past six", async () => {
  const d = await open({ accounts: 1, positions: holding(5, 1) }, "DESK", noLimit);
  const answers = await d.race(many(40)); const v = await d.reread();
  expect(v.open).toBeGreaterThan(6);
  note("CONTROL limit removed", 5, 40, count(answers), v.open, "the test can see a missing limit");
});

it("control: with the lock taken out, the slow-storage race of 2f lets too many in", async () => {
  const d = await open({ accounts: 1, positions: holding(5, 1) }, "SLOW_UNLOCKED");
  const answers = await d.race(many(40)); const v = await d.reread();
  expect(count(answers)).toBeGreaterThan(1);
  note("CONTROL lock removed, slow storage", 5, 40, count(answers), v.open, "one place given out many times over; writes overwrote each other");
});

it("the lock taken out at normal speed (recorded, not a requirement)", async () => {
  let took = 0;
  for (let round = 0; round < 5; round += 1) {
    const d = await open({ accounts: 1, positions: holding(5, 1) }, "UNLOCKED");
    took += count(await d.race(many(40)));
  }
  note("INFO lock removed, normal speed, 5 desks", "5 each", 200, took, "-", took === 5 ? "the runtime's own gates were enough here" : "went wrong");
});

it("9. on the real approval list no proposal opens anything", async () => {
  const real = await Runtime.start({ testApprovals: false }, join(folder, "real"));
  try {
    const d = await open({ accounts: 2 }, "DESK", real); const answers = await d.race(many(10));
    expect(answers.map((a) => a?.kind === "rejected" && a.reason)).toEqual(Array(10).fill("strategy-retired"));
    const v = await d.reread(); expect(total(v)).toBe(0);
    note("9 real approval list", 0, 20, 0, v.open, "10 refusals stored: strategy-retired");
  } finally { await real.stop(); }
});
