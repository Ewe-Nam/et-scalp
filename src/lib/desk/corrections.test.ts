/**
 * Master 27: the paper desk's arithmetic against figures worked out by hand.
 *
 * Every expected value is a literal, with its working beside it. None is taken
 * from the code under test. Gold is 100 ounces a lot, so a lot moves $100 for
 * each $1. Slippage is 5 points, $0.05, on everything but a target.
 */
import { afterAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../strategy/approvals", () => import("../strategy/approvals-fixture"));
vi.mock("../strategy/entry-rules", () => import("../strategy/entry-rules-fixture"));
vi.mock("cloudflare:workers", () => ({
  env: {},
  DurableObject: class { constructor(protected ctx: unknown, protected env: unknown) {} },
}));
const io = vi.hoisted(() => ({ quotes: vi.fn(), candles: vi.fn() }));
vi.mock("../quotes/server", () => ({ loadQuotes: io.quotes }));
vi.mock("../quotes/candles", () => ({ loadCandleBook: io.candles }));

import { computeActivity } from "../compliance/activity";
import { INITIAL_ENGINE_STATE } from "../engine/types";
import { completedTrades, computeMetrics, dailySummaries, equityCurve } from "../metrics";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import { runEngine } from "../sim/engine";
import type { ExecutableQuote } from "../sim/execution";
import { OPEN_CONFIG } from "../strategy/candle-fixtures";
import type { BrokerAccount, ClosedTrade, RiskRuleSet, SimulatedPosition } from "../types";
import { accountFixture, fakeStore, PROVIDER, strategyFixture } from "./a4-fixtures";
import { DeskBot } from "./bot";
import { serialGate } from "./critical";
import { setAllLoops, syncLoops } from "./loops";
import { applyCommand, applyQuoteSnapshot, seedDeskData } from "./reduce";
import { STATE_KEY } from "./schema";
import type { DeskCommand, DeskData } from "./types";

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => void vi.useRealTimers());

/** Name, input, expected, actual: printed for the report when asked for. */
const log: string[][] = [];
function check(name: string, input: string, actual: unknown, expected: unknown) {
  log.push([name, input, JSON.stringify(expected), JSON.stringify(actual)]);
  expect.soft(actual, name).toEqual(expected);
}
afterAll(() => {
  if (process.env.SHOW_WORKING) console.log(log.map((r) => `| ${r.join(" | ")} |`).join("\n"));
});

const OFF: RiskRuleSet = {
  ...seedDeskData().defaults,
  sizingMode: "percent-risk", riskPerTrade: 1, positionsPerSetup: 1, maxOpenSetups: 50, maxOpenPositions: 50,
  partials: [], stopLossPips: 35, takeProfitPips: 900,
  breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 },
  trailing: { enabled: false, startPips: 0, distancePips: 0 },
  maxAccountExposurePct: 0, maxConcurrentExposurePct: 0, maxHoldingMinutes: 0, dailyLossLimit: 0, maxDrawdownPct: 0,
  maxConsecutiveLosses: 0, maxSpreadPoints: 0, maxSlippagePoints: 0, minHoldingSeconds: 0, maxTradesPerHour: 0,
  maxOrdersPerMinute: 0,
};

/** Bid 3999.90, ask 4000.10. A long pays 4000.15 and a short gets 3999.85. */
const goldFeed = (bid = 3999.9, ask = 4000.1) => ({
  source: "test", fetchedAt: Date.now(), unsupported: [], problems: {},
  quotes: {
    XAUUSD: { symbol: "XAUUSD", instrument: "XAU_USD", bid, ask, mid: (bid + ask) / 2, spread: ask - bid, quotedAt: Date.now(), tradeable: true },
  },
});

function deskData(rules: Partial<RiskRuleSet> = {}, equities = [10_000], over: Partial<DeskData> = {}): DeskData {
  const accounts = equities.map((e, i) => accountFixture(`acc-${i + 1}`, { balance: e, equity: e }));
  return setAllLoops(syncLoops({
    ...seedDeskData(), providers: [PROVIDER], accounts,
    strategies: [strategyFixture({ ...OPEN_CONFIG, symbols: ["XAUUSD"], spreadLimitPoints: 0, cooldownSeconds: 0, accountIds: accounts.map((a) => a.id) })],
    accountLoops: {}, defaults: { ...OFF, ...rules }, overrides: {}, positions: [], closedTrades: [],
    engine: { ...INITIAL_ENGINE_STATE, bound: true, lastSeenAt: NOW },
    feed: { status: "live", failure: null, ...goldFeed() } as DeskData["feed"], ...over,
  }, NOW), "Running", NOW);
}

/** The real Durable Object class over in-memory storage that yields on every call. */
function boot(data: DeskData) {
  io.quotes.mockResolvedValue({ ok: true, snapshot: goldFeed() });
  io.candles.mockResolvedValue({});
  const store = fakeStore({ [STATE_KEY]: data, deskId: TEST_OPERATOR });
  const pause = () => new Promise<void>((r) => setTimeout(r, 0));
  const statement = { bind: () => statement, all: async () => ({ results: [] }) };
  const storage = {
    ...store, getAlarm: async () => null, setAlarm: async () => {}, deleteAlarm: async () => {},
    get: async (k: string) => { await pause(); return store.get(k); },
    put: async (k: string | Record<string, unknown>, v?: unknown) => { await pause(); await store.put(typeof k === "string" ? { [k]: v } : k); },
  };
  const bot = new DeskBot({ storage, blockConcurrencyWhile: serialGate() } as never, { DB: { prepare: () => statement, batch: async () => [] } } as never);
  let n = 0;
  const send = async (stopLoss: number, direction = "long") => {
    const proposal = {
      proposalId: `${String((n += 1)).padStart(8, "0")}-m27`, deskId: TEST_OPERATOR, symbol: "XAUUSD", direction, entryType: "market",
      entryPrice: null, stopLoss, takeProfits: [direction === "long" ? 4900 : 3100], strategyId: "engine", regime: "trend", setupScore: 0.8,
      createdAt: Date.now(), expiresAt: Date.now() + 60_000,
    };
    await bot.fetch(new Request(`https://desk/proposal?desk=${TEST_OPERATOR}`, { method: "POST", body: JSON.stringify({ proposal, receivedAt: Date.now() }) }));
  };
  const read = async () => (await store.get(STATE_KEY)) as DeskData;
  return { send, read };
}

const riskOf = (p: SimulatedPosition) => Math.abs(p.entryPrice - p.stopLoss!) * 100 * p.lots;
const total = (ps: SimulatedPosition[]) => Number(ps.reduce((s, p) => s + riskOf(p), 0).toFixed(2));
const lots = (ps: SimulatedPosition[]) => ps.map((p) => p.lots);
const control = (d: DeskData) => {
  const o = d.engine?.last?.outcome;
  return o?.kind === "rejected" ? o.control : o?.kind;
};

describe("a setup's orders share its risk", () => {
  const open = async (rules: Partial<RiskRuleSet>, stop: number, direction = "long", equities = [10_000]) => {
    const bot = boot(deskData(rules, equities));
    await bot.send(stop, direction);
    return bot.read();
  };

  it("one order, whatever the configured stop says", async () => {
    // $100 / ($5 x 100) = 0.20. The configured 35 pips would have given 0.28.
    let p = (await open({}, 3995.15)).positions;
    check("One order, long", "1% of $10,000, stop $5 away, 35 pips configured", [lots(p), total(p)], [[0.2], 100]);
    // $100 / ($8 x 100) = 0.125, down to 0.12. 0.12 x $800 = $96.
    p = (await open({}, 4007.85, "short")).positions;
    check("One order, short", "1% of $10,000, stop $8 away", [lots(p), total(p)], [[0.12], 96]);
  });

  it("two and three orders", async () => {
    // $50 each / $500 = 0.10.
    let p = (await open({ positionsPerSetup: 2 }, 3995.15)).positions;
    check("Two orders, long", "1% of $10,000 a setup, stop $5 away", [lots(p), total(p)], [[0.1, 0.1], 100]);
    // $50 each / $700 = 0.0714, down to 0.07. 2 x 0.07 x $700 = $98.
    p = (await open({ positionsPerSetup: 2 }, 4006.85, "short")).positions;
    check("Two orders, short", "1% of $10,000 a setup, stop $7 away", [lots(p), total(p)], [[0.07, 0.07], 98]);
    // $100 / 3 = $33.33 each / $500 = 0.0667, down to 0.06. 3 x 0.06 x $500 = $90.
    p = (await open({ sizingMode: "fixed-cash", riskPerTrade: 100, positionsPerSetup: 3 }, 3995.15)).positions;
    check("Three orders, fixed cash", "$100 a setup, stop $5 away", [lots(p), total(p)], [[0.06, 0.06, 0.06], 90]);
  });

  it("refuses a setup whose share cannot buy the smallest order", async () => {
    // 0.5% is $50, $25 an order. 0.01 lots to a $30 stop risks $30.
    const d = await open({ riskPerTrade: 0.5, positionsPerSetup: 2 }, 3970.15);
    check("Share too small", "0.5% of $10,000 over two orders, stop $30 away", [d.positions.length, control(d)], [0, "size-below-minimum"]);
    // One order has the whole $50: 0.0166, down to 0.01.
    const one = await open({ riskPerTrade: 0.5 }, 3970.15);
    check("Same setup as one order", "0.5% of $10,000, stop $30 away", lots(one.positions), [0.01]);
  });

  it("several setups each get their own allowance", async () => {
    const bot = boot(deskData({ positionsPerSetup: 2 }));
    await bot.send(3995.15);
    vi.setSystemTime(NOW + 1_000);
    await bot.send(3990.15);
    const p = (await bot.read()).positions;
    const by = (stop: number) => p.filter((x) => x.stopLoss === stop);
    check("Two setups", "1% a setup, stops $5 and $10 away", [lots(by(3995.15)), total(by(3995.15)), lots(by(3990.15)), total(by(3990.15))], [[0.1, 0.1], 100, [0.05, 0.05], 100]);
  });

  it("each account is sized from its own equity", async () => {
    // $10,000: $50 an order, 0.10. $5,000: $25 an order, 0.05.
    const p = (await open({ positionsPerSetup: 2 }, 3995.15, "long", [10_000, 5_000])).positions;
    const of = (id: string) => p.filter((x) => x.accountId === id);
    check("Two accounts", "1% a setup on $10,000 and $5,000, stop $5 away", [lots(of("acc-1")), total(of("acc-1")), lots(of("acc-2")), total(of("acc-2"))], [[0.1, 0.1], 100, [0.05, 0.05], 50]);
  });

  it("ten proposals at once, with one position open and one order resting", async () => {
    const held = (over: Partial<SimulatedPosition>) => position({ id: "old", ticket: "OLD", lots: 0.01, initialLots: 0.01, stopLoss: 3900, ...over });
    const bot = boot(deskData({}, [10_000], {
      positions: [held({}), held({ id: "rest", ticket: "REST", status: "Pending", orderType: "Buy Limit", entryPrice: 3950 })],
    }));
    await Promise.all(Array.from({ length: 10 }, () => bot.send(3995.15)));
    const p = (await bot.read()).positions;
    const fresh = p.filter((x) => x.stopLoss === 3995.15);
    check("Ten proposals at once", "1 open, 1 pending, limit 6, 1% each", [p.length, fresh.length, fresh.every((x) => Number(riskOf(x).toFixed(2)) <= 100)], [6, 4, true]);
  });

  it("refuses a stop finer than the symbol's price, and does not round it", async () => {
    const d = await open({}, 3995.155);
    check("Stop at 3995.155", "gold trades in cents", [d.positions.length, control(d)], [0, "stop-precision"]);
  });
});

/** Long 0.20 at 4000 with its stop at 3995: $100 at risk. */
function position(over: Partial<SimulatedPosition> = {}): SimulatedPosition {
  return {
    id: "p1", ticket: "T1", accountId: "acc-1", strategyId: "str-1", symbol: "XAUUSD", direction: "long",
    lots: 0.2, initialLots: 0.2, entryPrice: 4000, currentPrice: 4000, stopLoss: 3995, initialStop: 3995, stopSource: "initial",
    takeProfits: [], pipSize: 0.1, pipValue: 10, openedAt: new Date(NOW - 60_000).toISOString(), status: "Open",
    orderType: "Market", spreadPoints: 20, slippagePoints: 0, markedToMarket: true, priceBasis: "quote", ...over,
  };
}

const quote = (price: number): ExecutableQuote => ({ bid: price, ask: price, quotedAt: Date.now(), tradeable: true, basis: "quote" });

/** Walk a position through prices, one step each, collecting what closed. */
function walk(start: SimulatedPosition, prices: number[], rules: Partial<RiskRuleSet> = {}) {
  let positions = [start];
  const closed: ClosedTrade[] = [];
  prices.forEach((price, i) => {
    vi.setSystemTime(NOW + i * 1_000);
    const r = runEngine({
      positions, book: { XAUUSD: quote(price) }, rulesFor: () => ({ ...OFF, ...rules }), mayFill: () => null, now: Date.now(),
    });
    positions = r.positions;
    closed.push(...r.closed);
  });
  return { positions, closed };
}
const account = (balance = 10_000): BrokerAccount => accountFixture("acc-1", { balance, equity: balance });
const figures = (closed: ClosedTrade[], positions: SimulatedPosition[] = [], now = Date.now(), balance = 10_000) =>
  computeMetrics(account(balance), positions, closed, { ...OFF, dailyLossLimit: 250 }, now);
const ladder = (...steps: Array<[number, number]>) =>
  steps.map(([price, closePercent], i) => ({ id: `t${i}`, label: `TP${i + 1}`, price, closePercent, hit: false }));

describe("a result is measured against what was first risked", () => {
  const result = (w: ReturnType<typeof walk>) => {
    const [t] = completedTrades(w.closed, w.positions);
    return [t.pnl, Number(t.r!.toFixed(4))];
  };

  it("a full stop, long and short", () => {
    // Filled at 3994.95: -$5.05 x 20 oz = -$101 on $100.
    check("Full stop, long", "0.20 lots at 4000, stop 3995", result(walk(position(), [3995])), [-101, -1.01]);
    check("Full stop, short", "0.20 lots at 4000, stop 4005", result(walk(position({ direction: "short", stopLoss: 4005, initialStop: 4005 }), [4005])), [-101, -1.01]);
    // A gap: the bid is already 3990, so 3989.95.
    check("Gap through the stop", "same, next quote 3990", result(walk(position(), [3990])), [-201, -2.01]);
  });

  it("a break-even stop and a trailed stop keep the first denominator", () => {
    // Stop to 4000 at +$3. Then filled at 3999.95: -$0.05 x 20 = -$1.
    const even = walk(position(), [4003, 4000], { breakEven: { enabled: true, triggerPips: 30, offsetPips: 0 } });
    check("Break-even stop", "stop 3995, moved to 4000, then hit", result(even), [-1, -0.01]);
    // $2 behind 4010 is 4008. Then filled at 4007.95: $7.95 x 20 = $159.
    const trail = walk(position(), [4010, 4008], { trailing: { enabled: true, startPips: 40, distancePips: 20 } });
    check("Trailed stop", "stop 3995, trailed to 4008, then hit", [...result(trail), trail.closed[0].exitReason, trail.closed[0].initialRisk], [159, 1.59, "Trailing stop", 100]);
  });

  it("survives the first real price", () => {
    // Opened on a modelled 3750 with a $5 stop. Gold is really at 4000.
    const modelled = position({
      entryPrice: 3750, currentPrice: 3750, stopLoss: 3745, initialStop: 3745, priceBasis: "modelled", markedToMarket: false,
      entryFill: { model: "t", basis: "modelled", side: "ask", bid: 3749.8, ask: 3750, quotedAt: null, level: null, slippagePoints: 0, price: 3750 },
    });
    const [moved] = applyQuoteSnapshot(deskData({}, [10_000], { positions: [modelled] }), goldFeed(4000, 4000), Date.now()).positions;
    check("Re-anchored position", "3750 with stop 3745, first real price 4000", [moved.entryPrice, moved.stopLoss, moved.initialStop, moved.entryFill!.price], [4000, 3995, 3995, 4000]);
    check("Re-anchored, then stopped", "stop 3995 hit", result(walk(moved, [3995])), [-101, -1.01]);
  });
});

describe("parts of one position are one trade", () => {
  const count = (w: ReturnType<typeof walk>) => {
    const m = figures(w.closed, w.positions);
    return { parts: w.closed.length, trades: m.trades, wins: m.wins, losses: m.losses, realized: Number(m.realizedPnl.toFixed(2)) };
  };

  it("three winning and losing parts", () => {
    // 0.10 x $5 = $50, 0.06 x $10 = $60, 0.04 x -$5.05 = -$20.20. Together $89.80.
    const w = walk(position({ takeProfits: ladder([4005, 50], [4010, 30]) }), [4005, 4010, 3995]);
    check("Three parts", "50% at 4005, 30% at 4010, rest stopped", count(w), { parts: 3, trades: 1, wins: 1, losses: 0, realized: 89.8 });
    const [t] = completedTrades(w.closed, w.positions);
    check("Three parts, R", "$89.80 on $100", [t.pnl, t.r], [89.8, 0.898]);
  });

  it("a small win and a larger loss is one loss", () => {
    // 0.10 x $5 = $50, 0.10 x -$5.05 = -$50.50.
    const w = walk(position({ takeProfits: ladder([4005, 50]) }), [4005, 3995]);
    check("Win then stop", "50% at 4005, rest stopped", count(w), { parts: 2, trades: 1, wins: 0, losses: 1, realized: -0.5 });
    const m = figures(w.closed);
    check("Win then stop, streak and expectancy", "same", [m.consecutiveLosses, m.winRate, m.expectancy], [1, 0, -0.5]);
  });

  it("a position still open is not a trade, though its money is counted", () => {
    const w = walk(position({ takeProfits: ladder([4005, 50]) }), [4005]);
    check("Half closed", "50% at 4005, rest open", [count(w), w.positions[0].lots], [{ parts: 1, trades: 0, wins: 0, losses: 0, realized: 50 }, 0.1]);
    vi.setSystemTime(NOW);
    check("Half closed, entries this hour", "one position opened", computeActivity(account(), w.positions, w.closed, NOW).tradesLastHour, 1);
  });

  it("counts records from before positions were named", () => {
    const w = walk(position({ takeProfits: ladder([4005, 50], [4010, 30]) }), [4005, 4010, 3995]);
    const old = w.closed.map(({ positionId: _p, initialRisk: _r, ...t }) => t);
    const [t] = completedTrades(old, []);
    check("Old records", "same three parts, no position id", [completedTrades(old, []).length, t.pnl, Number(t.r!.toFixed(3))], [1, 89.8, 0.898]);
    // Part closed before the change, the rest after it.
    expect(completedTrades([old[0], w.closed[1], w.closed[2]], [])).toHaveLength(1);
    expect(completedTrades([old[0]], walk(position({ takeProfits: ladder([4005, 50]) }), [4005]).positions)).toHaveLength(0);
  });

  it("two orders of one setup are two trades", () => {
    const a = walk(position(), [3995]).closed;
    const b = walk(position({ id: "p2", ticket: "T2" }), [3995]).closed;
    expect(figures([...a, ...b]).trades).toBe(2);
  });

  it("puts each part's money on its own day and the trade on the last", () => {
    const day = (iso: string, pnl: number): ClosedTrade => ({ ...walk(position(), [3995]).closed[0], closedAt: iso, pnl });
    const parts = [day("2026-01-01T23:00:00.000Z", 50), day("2026-01-02T01:00:00.000Z", -20)];
    const rows = dailySummaries(parts, completedTrades(parts, []), "acc-1").map((d) => [d.date, d.pnl, d.trades, d.wins]);
    check("Closed over two days", "+$50 on 1 January, -$20 on 2 January", rows, [["2026-01-01", 50, 0, 0], ["2026-01-02", -20, 1, 1]]);
  });
});

const trade = (closedAt: number, pnl: number, over: Partial<ClosedTrade> = {}): ClosedTrade => ({
  id: `c${closedAt}`, ticket: `K${closedAt}`, positionId: `k${closedAt}`, initialRisk: 100, accountId: "acc-1", symbol: "XAUUSD",
  direction: "long", lots: 0.2, entryPrice: 4000, exitPrice: 4000, openedAt: new Date(closedAt - 60_000).toISOString(),
  closedAt: new Date(closedAt).toISOString(), pnl, rMultiple: 0, strategyId: "str-1", exitReason: "Stop loss", ...over,
});

describe("drawdown is measured from the peak", () => {
  it("through a rise, two falls, a recovery and a new high", () => {
    const steps = [1_000, -550, -550, 600, 1_500, -600];
    const closed = steps.map((pnl, i) => trade(NOW + i * 1_000, pnl));
    const got = equityCurve(closed, 10_000).map((p) => [p.equity, p.peak, Math.abs(p.drawdown), Number(p.drawdownPct.toFixed(4))]);
    check("Equity, peak, fall, %", "$10,000 then +1000, -550, -550, +600, +1500, -600", got, [
      [11_000, 11_000, 0, 0],
      [10_450, 11_000, 550, 5],
      [9_900, 11_000, 1_100, 10],
      [10_500, 11_000, 500, 4.5455], // 500 / 11,000
      [12_000, 12_000, 0, 0],
      [11_400, 12_000, 600, 5],
    ]);
    const m = figures(closed, [], NOW + 10_000, 11_400);
    check("Largest fall", "same, balance now $11,400", [m.maxDrawdown, Number(m.maxDrawdownPct.toFixed(4))], [1_100, 10]);
  });

  it("the largest fall in money need not be the largest in percent", () => {
    // $1,000 to $800 is 20%. $10,000 to $9,500 is more money and 5%.
    const closed = [-200, 9_200, -500].map((pnl, i) => trade(NOW + i * 1_000, pnl));
    const m = figures(closed, [], NOW + 10_000, 9_500);
    check("Two different falls", "$1,000 then -200, +9200, -500", [m.maxDrawdown, m.maxDrawdownPct], [500, 20]);
  });
});

describe("the daily loss starts again at 00:00 UTC", () => {
  const MIDNIGHT = Date.UTC(2026, 0, 3);
  const used = (closed: ClosedTrade[], now: number, positions: SimulatedPosition[] = []) => figures(closed, positions, now).dailyLossUsed;

  it("on the millisecond", () => {
    const loss = [trade(MIDNIGHT - 1, -200)];
    check("Loss at 23:59:59.999", "-$200, read then, at 00:00 and at 00:01", [MIDNIGHT - 1, MIDNIGHT, MIDNIGHT + 60_000].map((n) => used(loss, n)), [200, 0, 0]);
    check("Loss at 00:00:00.000", "-$200, read then and at 23:59:59.999", [MIDNIGHT, MIDNIGHT + 86_399_999].map((n) => used([trade(MIDNIGHT, -200)], n)), [200, 200]);
  });

  it("a trade opened yesterday and closed today is today's", () => {
    const t = trade(MIDNIGHT + 600_000, -80, { openedAt: new Date(MIDNIGHT - 7_200_000).toISOString() });
    check("Held over midnight", "opened 22:00, closed 00:10, -$80", used([t], MIDNIGHT + 700_000), 80);
  });

  it("an open loss counts while open, then once when it closes", () => {
    // 0.20 lots, $1.50 down: -$30. Yesterday it also banked +$50.
    const p = position({ currentPrice: 3998.5 });
    const part = trade(MIDNIGHT - 1_000, 50, { positionId: "p1", ticket: "T1" });
    check("Carried position", "+$50 banked before midnight, -$30 open", [used([part], MIDNIGHT - 1, [p]), used([part], MIDNIGHT, [p])], [0, 30]);
    const end = trade(MIDNIGHT + 1_000, -30, { positionId: "p1", ticket: "T1" });
    check("Then closed", "-$30 realised after midnight", used([end, part], MIDNIGHT + 2_000), 30);
  });

  it("leaves the losing streak on its 24 hours", () => {
    const closed = [1, 2, 3].map((n) => trade(MIDNIGHT - n * 1_000, -10));
    check("Streak at 00:10", "three losses just before midnight", figures(closed, [], MIDNIGHT + 600_000).consecutiveLosses, 3);
  });
});

describe("what the operator does by hand", () => {
  const run = (d: DeskData, command: DeskCommand) => applyCommand(d, command, { operatorId: TEST_OPERATOR, now: Date.now() });

  it("a manual close reaches the balance", () => {
    // Bid 4005 less $0.05: $4.95 x 20 oz = $99.
    const d = deskData({}, [10_000], { positions: [position()], feed: { status: "live", failure: null, ...goldFeed(4005, 4005.2) } as DeskData["feed"] });
    const one = run(d, { type: "closePosition", id: "p1" }).data;
    const all = run(d, { type: "closeAllPositions" } as DeskCommand).data;
    check("Manual close", "0.20 lots at 4000, bid 4005", [one, all].map((x) => [x.closedTrades[0].pnl, x.accounts[0].balance, x.accounts[0].equity]), [[99, 10_099, 10_099], [99, 10_099, 10_099]]);
  });

  it("an edit cannot take one order past what it may risk", () => {
    // 1% of $10,000 is $100, which this position already uses.
    const d = deskData({}, [10_000], { positions: [position()] });
    const edit = (patch: object) => {
      const r = run(d, { type: "modifyPosition", id: "p1", patch } as DeskCommand);
      const [p] = r.data.positions;
      return [p.lots, p.stopLoss, r.events.map((e) => e.type)];
    };
    check("Double the size", "0.20 to 0.40, stop 3995", edit({ lots: 0.4 }), [0.2, 3995, ["position.size-rejected"]]);
    check("Widen the stop", "3995 to 3990", edit({ stopLoss: 3990 }), [0.2, 3995, ["position.stop-rejected"]]);
    check("Half the size, twice the stop", "0.10 lots, stop 3990: still $100", edit({ lots: 0.1, stopLoss: 3990 }), [0.1, 3990, ["order.closed", "stop.moved"]]);
    check("Tighter stop with a larger size", "0.40 lots, stop 3996 would be $160", edit({ lots: 0.4, stopLoss: 3996 }), [0.2, 3996, ["position.size-rejected", "stop.moved"]]);
  });
});
