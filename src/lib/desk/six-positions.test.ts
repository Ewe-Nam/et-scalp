/**
 * The desk never holds more than six gold positions, over all its accounts,
 * and no two positions share an id.
 *
 * Runs the real `DeskBot`, admission and engine code against in-memory storage. The gate is a
 * stand-in that serialises, as `blockConcurrencyWhile` is documented to. This is not a workerd test.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../strategy/approvals", () => import("../strategy/approvals-fixture"));
vi.mock("../strategy/entry-rules", () => import("../strategy/entry-rules-fixture"));
vi.mock("cloudflare:workers", () => ({
  env: {},
  DurableObject: class { constructor(protected ctx: unknown, protected env: unknown) {} },
}));
const io = vi.hoisted(() => ({ quotes: vi.fn(), candles: vi.fn() }));
vi.mock("../quotes/server", () => ({ loadQuotes: io.quotes }));
vi.mock("../quotes/candles", () => ({ loadCandleBook: io.candles }));

import { accountFixture, fakeStore, PROVIDER, strategyFixture } from "./a4-fixtures";
import { DeskBot } from "./bot";
import { serialGate, type Gate } from "./critical";
import { setAllLoops, syncLoops } from "./loops";
import { seedDeskData } from "./reduce";
import { STATE_KEY } from "./schema";
import type { DeskData } from "./types";
import { INITIAL_ENGINE_STATE } from "../engine/types";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import { book, OPEN_CONFIG, series } from "../strategy/candle-fixtures";

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  io.quotes.mockResolvedValue(feed(3750));
  io.candles.mockResolvedValue({});
});
afterEach(() => void vi.useRealTimers());

const quote = (symbol: string, mid: number, half: number) => ({ symbol, instrument: symbol, bid: mid - half, ask: mid + half, mid, spread: half * 2, quotedAt: Date.now(), tradeable: true });
const feed = (gold: number) => ({ ok: true, snapshot: { source: "test", fetchedAt: Date.now(), unsupported: [], quotes: { XAUUSD: quote("XAUUSD", gold, 0.1), EURUSD: quote("EURUSD", 1.1, 0.00005) } } });

/** Six positions, one per signal, with the other limits that could stop an entry switched off. */
const SIX = { positionsPerSetup: 1, maxOpenSetups: 6, maxOpenPositions: 6 };
const OFF = {
  sizingMode: "fixed-lot" as const, baseLotSize: 0.01, partials: [], stopLossPips: 500,
  breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 }, trailing: { enabled: false, startPips: 0, distancePips: 0 },
  maxAccountExposurePct: 0, maxConcurrentExposurePct: 0, maxHoldingMinutes: 0, dailyLossLimit: 0, maxDrawdownPct: 0,
  maxConsecutiveLosses: 0, maxSpreadPoints: 0, maxSlippagePoints: 0, minHoldingSeconds: 0, maxTradesPerHour: 0, maxOrdersPerMinute: 0,
};

function boot(accounts: number, limits: object = SIX, over: Partial<DeskData> = {}, gate: Gate = serialGate(), bound = true) {
  const ids = Array.from({ length: accounts }, (_, i) => `acc-${i + 1}`);
  const seed = seedDeskData();
  const data = setAllLoops(syncLoops({
    ...seed, providers: [PROVIDER], accounts: ids.map((id) => accountFixture(id)),
    strategies: [strategyFixture({ ...OPEN_CONFIG, symbols: ["XAUUSD", "EURUSD"], spreadLimitPoints: 0, cooldownSeconds: 0, accountIds: ids })],
    accountLoops: {}, defaults: { ...seed.defaults, ...OFF, ...limits }, overrides: {},
    engine: { ...INITIAL_ENGINE_STATE, bound, lastSeenAt: NOW },
    feed: { status: "live", failure: null, problems: {}, ...feed(3750).snapshot } as DeskData["feed"], ...over,
  }, NOW), "Running", NOW);
  const store = fakeStore({ [STATE_KEY]: data, deskId: TEST_OPERATOR });
  const statement = { bind: () => statement, all: async () => ({ results: [] }) };
  const storage = {
    ...store, getAlarm: async () => null, setAlarm: async () => {}, deleteAlarm: async () => {},
    get: async (k: string) => { await pause(); return store.get(k); },
    put: async (k: string | Record<string, unknown>, v?: unknown) => { await pause(); await store.put(typeof k === "string" ? { [k]: v } : k); },
  };
  const bot = new DeskBot({ storage, blockConcurrencyWhile: gate } as never, { DB: { prepare: () => statement, batch: async () => [] } } as never);
  let n = 0;
  const body = (o: object = {}) => ({
    proposalId: `${String((n += 1)).padStart(8, "0")}-prop`, deskId: TEST_OPERATOR, symbol: "XAUUSD", direction: "long", entryType: "market",
    entryPrice: null, stopLoss: 3700, takeProfits: [3850], strategyId: "engine", regime: "trend", setupScore: 0.8, createdAt: Date.now(), expiresAt: Date.now() + 60_000, ...o,
  });
  const send = async (p: object = body()) => {
    const r = await bot.fetch(new Request(`https://desk/proposal?desk=${TEST_OPERATOR}`, { method: "POST", body: JSON.stringify({ proposal: p, receivedAt: Date.now() }) }));
    return ((await r.json()) as { record: { outcome: { kind: string; reason?: string; control?: string } } }).record.outcome;
  };
  const state = async () => (await store.get<DeskData>(STATE_KEY))!;
  const gold = async () => (await state()).positions.filter((p) => p.symbol === "XAUUSD" && p.status !== "Pending").length;
  const ids_ = async () => (await state()).positions.map((p) => p.id);
  const command = async (c: object) => bot.fetch(new Request(`https://desk/?desk=${TEST_OPERATOR}`, { method: "POST", body: JSON.stringify({ commands: [c], operatorId: TEST_OPERATOR }) }));
  return { bot, send, body, state, gold, ids: ids_, command };
}
const kinds = (r: { kind: string }[]) => r.filter((x) => x.kind === "accepted").length;
/** Give every other request a chance to run, as real storage would. */
const pause = () => new Promise<void>((r) => setImmediate(r));
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

it("one account, one after another: six open, the seventh and eighth are refused", async () => {
  const d = boot(1); const r = [];
  for (let i = 0; i < 8; i += 1) { later(10); r.push(await d.send()); }
  expect(kinds(r)).toBe(6); expect(await d.gold()).toBe(6);
  expect(r[6]).toMatchObject({ kind: "rejected", reason: "risk-blocked", control: "max-open-positions" });
});

it("one account, 40 different proposals at once: still six", async () => {
  const d = boot(1);
  const r = await Promise.all(Array.from({ length: 40 }, () => d.send()));
  expect(kinds(r)).toBe(6); expect(await d.gold()).toBe(6);
});

it("the same test does catch a race when the gate is removed", async () => {
  const d = boot(1, SIX, {}, (fn) => fn());
  const r = await Promise.all(Array.from({ length: 40 }, () => d.send()));
  expect(kinds(r)).toBeGreaterThan(6);
});

it("proposals racing the desk's own ticks: still six, none lost", async () => {
  const d = boot(1);
  const all = Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? d.bot.alarm().then(() => null) : d.send()));
  const r = (await Promise.all(all)).filter((x) => x !== null);
  expect(kinds(r)).toBe(6); expect(await d.gold()).toBe(6);
});

it("two accounts, or three, share the same six, however many proposals arrive at once", async () => {
  for (const n of [2, 3]) {
    const d = boot(n);
    await Promise.all(Array.from({ length: 40 }, () => d.send()));
    expect(await d.gold()).toBe(6);
    expect(new Set(await d.ids()).size).toBe(6);
    later(10); expect(await d.send()).toMatchObject({ kind: "rejected", reason: "risk-blocked", control: "desk-position-limit" });
  }
});

it("a desk already holding six opens nothing more, though each account has room", async () => {
  const d = boot(2, { ...SIX, maxOpenPositions: 4 });
  for (let i = 0; i < 3; i += 1) { later(10); await d.send(); }
  expect(await d.gold()).toBe(6);
  later(10); expect(await d.send()).toMatchObject({ control: "desk-position-limit" }); expect(await d.gold()).toBe(6);
});

it("with one place left, a proposal for two accounts fills the first and refuses the second", async () => {
  const one = boot(1); await Promise.all(Array.from({ length: 5 }, () => one.send()));
  const d = boot(2, SIX, { positions: (await one.state()).positions });
  later(10); expect((await d.send()).kind).toBe("accepted");
  const s = await d.state();
  expect(s.positions).toHaveLength(6); expect(s.positions[0]!.accountId).toBe("acc-1");
  expect(s.positions.filter((p) => p.accountId === "acc-2")).toHaveLength(0);
});

it("a setup of two is refused whole when one place is left", async () => {
  const one = boot(1); await Promise.all(Array.from({ length: 5 }, () => one.send()));
  const d = boot(1, { positionsPerSetup: 2, maxOpenSetups: 9, maxOpenPositions: 9 }, { positions: (await one.state()).positions });
  later(10); expect(await d.send()).toMatchObject({ control: "desk-position-limit" }); expect(await d.gold()).toBe(5);
});

it("the shipped defaults: two positions a signal, six on one account and on two", async () => {
  const { positionsPerSetup, maxOpenSetups, maxOpenPositions } = seedDeskData().defaults;
  expect([positionsPerSetup, maxOpenSetups, maxOpenPositions]).toEqual([2, 3, 6]);
  for (const [n, want] of [[1, 6], [2, 6]] as const) {
    const d = boot(n, { positionsPerSetup, maxOpenSetups, maxOpenPositions });
    for (let i = 0; i < 6; i += 1) { later(10); await d.send(); }
    expect(await d.gold()).toBe(want);
  }
});

it("the built-in strategies share the same six, and accounts entering on one tick get different ids", async () => {
  const d = boot(8, { ...SIX, maxOpenPositions: 1 }, {}, serialGate(), false);
  io.candles.mockImplementation(async () => book(series("pullback", { now: NOW, mode: "live" })));
  await d.bot.alarm();
  expect(await d.gold()).toBe(6);
  expect(new Set(await d.ids()).size).toBe(6);
  const seventh = Object.values((await d.state()).accountLoops!["acc-7"]!.decisions ?? {});
  expect(seventh.map((x) => x.reason)).toContain("desk-position-limit");
});

it("no setting raises it: not the defaults, and not one for the symbol", async () => {
  const TEN = { ...SIX, maxOpenSetups: 10, maxOpenPositions: 10 };
  for (const overrides of [{}, { "symbol:XAUUSD": TEN }]) {
    const d = boot(1, TEN, { overrides: overrides as never });
    await Promise.all(Array.from({ length: 20 }, () => d.send()));
    expect(await d.gold()).toBe(6);
  }
});

it("other symbols are left to the account limits", async () => {
  const d = boot(1, { ...SIX, maxOpenSetups: 9, maxOpenPositions: 9 });
  const euro = () => d.body({ symbol: "EURUSD", stopLoss: 1.05, takeProfits: [1.2] });
  for (let i = 0; i < 8; i += 1) { later(10); await d.send(euro()); }
  expect((await d.state()).positions).toHaveLength(8);
});

it("an account's own limit still counts every symbol", async () => {
  const d = boot(1);
  for (let i = 0; i < 3; i += 1) { later(10); expect((await d.send(d.body({ symbol: "EURUSD", stopLoss: 1.05, takeProfits: [1.2] }))).kind).toBe("accepted"); }
  for (let i = 0; i < 5; i += 1) { later(10); await d.send(); }
  expect(await d.gold()).toBe(3);
});

it("the same proposal sent 20 times at once opens one position, and a reused id with new contents opens none", async () => {
  const d = boot(1); const p = d.body();
  const r = await Promise.all(Array.from({ length: 20 }, () => d.send(p)));
  expect(kinds(r)).toBe(20); expect(await d.gold()).toBe(1);      // every retry is told about the same position
  expect(await d.send({ ...p, stopLoss: 3710 })).toMatchObject({ reason: "idempotency-conflict" });
  expect(await d.gold()).toBe(1);
});

it("the same trade under new ids is not a duplicate: each opens, up to the limit", async () => {
  const d = boot(1);
  await Promise.all(Array.from({ length: 10 }, () => d.send(d.body({ stopLoss: 3701 }))));
  expect(await d.gold()).toBe(6);
});

const resting = async (d: ReturnType<typeof boot>, n: number) => {
  later(10); await d.send(); const [p] = (await d.state()).positions;
  return Array.from({ length: n }, (_, i) => ({ ...p, id: `r${i}`, ticket: `r${i}`, status: "Pending" as const, rules: { kind: "momentum-pullback" } as never, orderType: "Buy Stop" as const, entryPrice: 3755, stopLoss: 3700, openedAt: new Date(NOW - 1000 * (i + 1)).toISOString() }));
};

it("a waiting order holds a place, so filling it cannot make seven", async () => {
  const d = boot(1, { ...SIX, maxOpenSetups: 20 }, { positions: await resting(boot(1), 2) });
  for (let i = 0; i < 9; i += 1) { later(10); await d.send(); }
  expect(await d.gold()).toBe(4);
  later(3000); io.quotes.mockResolvedValue(feed(3756)); await d.bot.alarm();
  expect(await d.gold()).toBe(6);
});

it("a desk stored with too many waiting orders fills them only as places free up", async () => {
  const orders = await resting(boot(1), 2);
  const full = boot(1); await Promise.all(Array.from({ length: 5 }, () => full.send()));
  const d = boot(1, SIX, { positions: [...orders, ...(await full.state()).positions] });
  later(3000); io.quotes.mockResolvedValue(feed(3756)); await d.bot.alarm();
  expect(await d.gold()).toBe(6);
  await d.command({ type: "closePosition", id: (await d.state()).positions.find((p) => p.status === "Open")!.id });
  later(3000); io.quotes.mockResolvedValue(feed(3756)); await d.bot.alarm();
  expect(await d.gold()).toBe(6); expect((await d.state()).positions.some((p) => p.status === "Pending")).toBe(false);
});

it("signals in the same millisecond count as one setup, but never pass six positions", async () => {
  const d = boot(1, { ...SIX, maxOpenSetups: 2 });
  await Promise.all(Array.from({ length: 10 }, () => d.send()));
  expect(await d.gold()).toBe(6);
  const e = boot(1, { ...SIX, maxOpenSetups: 2 });
  for (let i = 0; i < 10; i += 1) { later(10); await e.send(); }
  expect(await e.gold()).toBe(2);
});

it("closing one frees one slot, and only one", async () => {
  const d = boot(1);
  await Promise.all(Array.from({ length: 6 }, () => d.send()));
  await d.command({ type: "closePosition", id: (await d.state()).positions[0]!.id });
  expect(await d.gold()).toBe(5);
  later(10); const r = await Promise.all(Array.from({ length: 5 }, () => d.send()));
  expect(kinds(r)).toBe(1); expect(await d.gold()).toBe(6);
});

it("a partly closed position still uses its slot", async () => {
  const first = boot(1); await Promise.all(Array.from({ length: 6 }, () => first.send()));
  const held = (await first.state()).positions.map((p, i) => ({
    ...p, lots: 0.1, initialLots: 0.1,
    takeProfits: i ? [] : [{ label: "TP1", price: 3752, closePercent: 50, hit: false }, { label: "TP2", price: 3900, closePercent: 50, hit: false }],
  }));
  const d = boot(1, SIX, { positions: held });
  later(3000); io.quotes.mockResolvedValue(feed(3753)); await d.bot.alarm();
  const s = await d.state();
  expect(s.positions.filter((p) => p.status === "Partially Closed")).toHaveLength(1); expect(s.closedTrades.length).toBe(1);
  expect((await d.send()).control).toBe("max-open-positions"); expect(await d.gold()).toBe(6);
});

it("at the limit, stops still work and free their slots", async () => {
  const d = boot(1);
  await Promise.all(Array.from({ length: 8 }, () => d.send()));
  later(3000); io.quotes.mockResolvedValue(feed(3699)); await d.bot.alarm();
  const s = await d.state();
  expect(s.positions).toHaveLength(0); expect(s.closedTrades.filter((t) => t.exitReason === "Stop loss")).toHaveLength(6);
});

it("proposals alike in their first eight characters, at the same instant, get their own ids", async () => {
  const d = boot(1);
  await Promise.all(Array.from({ length: 6 }, (_, i) => d.send(d.body({ proposalId: `scalper-${i}` }))));
  const all = await d.ids();
  expect(new Set(all).size).toBe(6);
  await d.command({ type: "closePosition", id: all[0] });
  const after = await d.state();
  expect(after.positions).toHaveLength(5); expect(after.closedTrades).toHaveLength(1);
});

it("one proposal on two accounts, two orders each: four different ids", async () => {
  const d = boot(2, { ...SIX, positionsPerSetup: 2 }); await d.send();
  expect(new Set(await d.ids()).size).toBe(4);
});

it("positions already stored under one id are closed one at a time, on the right account", async () => {
  const d0 = boot(2); await d0.send();
  const same = (await d0.state()).positions.map((p) => ({ ...p, id: "pos-same" }));
  const one = boot(2, SIX, { positions: same });
  await one.command({ type: "closePosition", id: "pos-same" });
  expect((await one.state()).positions).toHaveLength(1); expect((await one.state()).closedTrades).toHaveLength(1);
  const all = boot(2, SIX, { positions: same });
  await all.command({ type: "closeAllPositions", accountId: "acc-1" });
  const s = await all.state();
  expect(s.positions.map((p) => p.accountId)).toEqual(["acc-2"]); expect(s.closedTrades.map((t) => t.accountId)).toEqual(["acc-1"]);
});
