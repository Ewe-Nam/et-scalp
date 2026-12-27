/**
 * Master 28: equity drawdown, open risk, the losing streak and manual
 * reductions, against figures worked out by hand.
 *
 * Every expected value is a literal with its working beside it. Gold is 100
 * ounces a lot, so 0.20 lots move $20 for each $1. A long closes at the bid and
 * a short at the ask, each $0.05 worse for slippage. `restart` is a trip through
 * JSON; the same thing on real storage is in integration/six-positions.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../strategy/approvals", () => import("../strategy/approvals-fixture"));
vi.mock("../strategy/entry-rules", () => import("../strategy/entry-rules-fixture"));

import { INITIAL_ENGINE_STATE } from "../engine/types";
import { completedTrades, computeMetrics, deskOpenRisk, openRisk } from "../metrics";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import { OPEN_CONFIG } from "../strategy/candle-fixtures";
import type { ClosedTrade, RiskRuleSet, SimulatedPosition } from "../types";
import { accountFixture, PROVIDER, strategyFixture } from "./a4-fixtures";
import { setAllLoops, syncLoops } from "./loops";
import { advance, applyCommand, applyQuoteSnapshot, seedDeskData } from "./reduce";
import type { DeskCommand, DeskData } from "./types";

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => void vi.useRealTimers());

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
  sizingMode: "fixed-lot", baseLotSize: 0.01, positionsPerSetup: 1, maxOpenSetups: 50, maxOpenPositions: 50,
  partials: [], stopLossPips: 500, takeProfitPips: 9000,
  breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 },
  trailing: { enabled: false, startPips: 0, distancePips: 0 },
  maxAccountExposurePct: 0, maxConcurrentExposurePct: 0, maxHoldingMinutes: 0, dailyLossLimit: 0, maxDrawdownPct: 0,
  maxConsecutiveLosses: 0, maxSpreadPoints: 0, maxSlippagePoints: 0, minHoldingSeconds: 0, maxTradesPerHour: 0,
  maxOrdersPerMinute: 0,
};

const feed = (bid: number, ask = bid + 0.2) => ({
  source: "test", fetchedAt: Date.now(), unsupported: [], problems: {},
  quotes: { XAUUSD: { symbol: "XAUUSD", instrument: "XAU_USD", bid, ask, mid: (bid + ask) / 2, spread: ask - bid, quotedAt: Date.now(), tradeable: true } },
});
const position = (over: Partial<SimulatedPosition> = {}): SimulatedPosition => ({
  id: "p1", ticket: "T1", accountId: "acc-1", strategyId: "str-1", symbol: "XAUUSD", direction: "long",
  lots: 0.2, initialLots: 0.2, entryPrice: 4000, currentPrice: 4000, markedAt: NOW, stopLoss: 3900, initialStop: 3900,
  takeProfits: [], pipSize: 0.1, pipValue: 10, openedAt: new Date(NOW - 60_000).toISOString(), status: "Open",
  orderType: "Market", spreadPoints: 20, slippagePoints: 5, markedToMarket: true, priceBasis: "quote", ...over,
});
function desk(positions: SimulatedPosition[], rules: Partial<RiskRuleSet> = {}, over: Partial<DeskData> = {}): DeskData {
  const accounts = ["acc-1", "acc-2"].map((id) => accountFixture(id, { balance: 10_000, equity: 10_000 }));
  return setAllLoops(syncLoops({
    ...seedDeskData(), providers: [PROVIDER], accounts,
    strategies: [strategyFixture({ ...OPEN_CONFIG, symbols: ["XAUUSD"], spreadLimitPoints: 0, cooldownSeconds: 0, accountIds: ["acc-1"] })],
    accountLoops: {}, defaults: { ...OFF, ...rules }, overrides: {}, positions, closedTrades: [],
    engine: { ...INITIAL_ENGINE_STATE, bound: true, lastSeenAt: NOW }, ...over,
  }, NOW), "Running", NOW);
}
const restart = (d: DeskData) => JSON.parse(JSON.stringify(d)) as DeskData;
const quote = (d: DeskData, bid: number, ask?: number) => applyQuoteSnapshot(d, feed(bid, ask) as never, Date.now());
const run = (d: DeskData, command: object) => applyCommand(d, command as DeskCommand, { operatorId: TEST_OPERATOR, now: Date.now() });
const metrics = (d: DeskData, id = "acc-1") =>
  computeMetrics(d.accounts.find((a) => a.id === id), d.positions.filter((p) => p.accountId === id), d.closedTrades.filter((t) => t.accountId === id), d.defaults, Date.now());
const r3 = (v: number) => Number(v?.toFixed(3));
let sent = 0;
const propose = (d: DeskData) => run(d, {
  type: "ingestProposal", deskId: TEST_OPERATOR, receivedAt: Date.now(),
  proposal: {
    proposalId: `m28-${(sent += 1)}`.padEnd(12, "0"), deskId: TEST_OPERATOR, symbol: "XAUUSD", direction: "long", entryType: "market",
    entryPrice: null, stopLoss: 3800, takeProfits: [4900], strategyId: "engine", regime: "trend", setupScore: 0.8,
    createdAt: Date.now(), expiresAt: Date.now() + 60_000,
  },
}).data;
const answer = (d: DeskData) => {
  const o = d.engine?.last?.outcome;
  return o?.kind === "rejected" ? o.reason : o?.kind;
};

describe("equity drawdown", () => {
  it("through a high, a floating loss, a larger one, a recovery, the close and a new high", () => {
    // [equity, peak, fall now, % now, worst fall, worst %]
    const row = (d: DeskData) => {
      const m = metrics(d);
      return [d.accounts[0].equity, m.equityPeak, m.equityDrawdown, r3(m.equityDrawdownPct), m.maxEquityDrawdown, r3(m.maxEquityDrawdownPct)];
    };
    let d = quote(desk([position()]), 4010); // +$10 x 20
    check("1 New high", "0.20 long at 4000, bid 4010", row(d), [10_200, 10_200, 0, 0, 0, 0]);
    d = quote(restart(d), 3980); // -$20 x 20 = -400. 600 / 10,200
    check("2 Floating loss", "bid 3980", row(d), [9_600, 10_200, 600, 5.882, 600, 5.882]);
    d = quote(restart(d), 3960); // -800. 1,000 / 10,200
    check("3 Larger loss", "bid 3960", row(d), [9_200, 10_200, 1_000, 9.804, 1_000, 9.804]);
    d = quote(restart(d), 3990); // -200. 400 / 10,200
    check("4 Recovery", "bid 3990", row(d), [9_800, 10_200, 400, 3.922, 1_000, 9.804]);
    check("4 Daily loss, open", "bid 3990", metrics(d).dailyLossUsed, 200);
    d = run(restart(d), { type: "closePosition", id: "p1" }).data; // -$10.05 x 20 = -201
    check("5 Closed", "at 3989.95, -$201", row(d), [9_799, 10_200, 401, 3.931, 1_000, 9.804]);
    check("5 Daily loss, closed", "the same loss, once", metrics(d).dailyLossUsed, 201);
    // The closed-trade figure is its own: 201 / 10,000.
    check("5 Closed-trade drawdown", "one closed loss of $201", [metrics(d).maxDrawdown, r3(metrics(d).maxDrawdownPct)], [201, 2.01]);
    d = quote({ ...restart(d), positions: [position({ id: "p2", ticket: "T2", lots: 0.5, initialLots: 0.5 })] }, 4020); // 9,799 + 1,000
    check("6 New high", "0.50 long at 4000, bid 4020", row(d), [10_799, 10_799, 0, 0, 1_000, 9.804]);
  });

  it("stops entries while the loss is open, and not once it has recovered", () => {
    // $1,000 below a peak of $10,200 is 9.8%, past 8%. $400 is 3.9%.
    const deep = quote(quote(desk([position()], { maxDrawdownPct: 8 }), 4010), 3960);
    check("Open loss of 9.8%, limit 8%", "nothing closed yet", [answer(propose(deep)), metrics(deep).maxDrawdownPct], ["limit-halt", 0]);
    check("Recovered to 3.9%", "bid 3990", answer(propose(quote(deep, 3990))), "accepted");
  });

  it("starts from the closed record when nothing was kept before", () => {
    // Started at 10,000, reached 11,000, closed at 10,500. Now -$20 x 20 = -400 open.
    const past = [closed(-500, 60), closed(1_000, 120)];
    const d = desk([position()], {}, { closedTrades: past });
    d.accounts[0] = { ...d.accounts[0], balance: 10_500, equity: 10_500 };
    const m = metrics(quote(d, 3980));
    check("Desk from before Master 28", "+1,000 then -500 closed, -400 open", [m.equityPeak, m.equityDrawdown, m.maxDrawdown], [11_000, 900, 500]);
  });

  it("money the operator adds is not a result, and a client cannot rewrite the peak", () => {
    const d = quote(quote(desk([position()]), 4010), 3980);
    const a = { ...d.accounts[0], balance: 15_000, equity: 15_000, equityHistory: { ...d.accounts[0].equityHistory, peak: 1 } };
    const after = run(d, { type: "upsertAccount", account: a }).data;
    const m = metrics(after);
    check("$5,000 added while $600 down", "balance 10,000 to 15,000", [after.accounts[0].equity, m.equityPeak, m.equityDrawdown], [14_600, 15_200, 600]);
  });

  it("a loss taken this tick is in the balance the limits read", () => {
    // Stop 3985 on 0.60 lots: -$15.05 x 60 = -903, 9.03% of 10,000. On a balance
    // still at 10,000 the start looks like 10,903, and the fall like 8.28%.
    const d = desk([position({ lots: 0.6, initialLots: 0.6, stopLoss: 3985, initialStop: 3985 })], { maxDrawdownPct: 8.5 }, { engine: { ...INITIAL_ENGINE_STATE, bound: false } });
    const { data } = advance(quote(d, 3985), Date.now(), () => 0.5, TEST_OPERATOR);
    check("Stopped for 9.03%, limit 8.5%", "halted on the same tick", [data.closedTrades[0]?.pnl, data.accountLoops?.["acc-1"]?.halt?.reason], [-903, "max-drawdown"]);
  });
});

let made = 0;
const closed = (pnl: number, minsAgo: number, over: Partial<ClosedTrade> = {}): ClosedTrade => {
  const id = `c${(made += 1)}`;
  return {
    id, ticket: id, positionId: id, initialRisk: 100, accountId: "acc-1", strategyId: "str-1", symbol: "XAUUSD", direction: "long", lots: 0.2,
    entryPrice: 4000, exitPrice: 4000, openedAt: new Date(NOW - (minsAgo + 5) * 60_000).toISOString(),
    closedAt: new Date(NOW - minsAgo * 60_000).toISOString(), pnl, rMultiple: 0, exitReason: "Stop loss", ...over,
  };
};

describe("open risk", () => {
  const long = position({ stopLoss: 3995 }); // $5 x 20 = 100
  const short = position({ id: "p2", accountId: "acc-2", direction: "short", lots: 0.1, stopLoss: 4008 }); // $8 x 10 = 80
  const waiting = position({ id: "p3", status: "Pending", orderType: "Buy Limit", lots: 0.1, entryPrice: 3990, stopLoss: 3980 }); // $10 x 10 = 100
  const book = [long, short, waiting];
  const { accounts } = desk([]);

  it("adds every account and what is waiting, each once", () => {
    check("Two accounts and a pending order", "$100, $80 and $100 pending", [openRisk([long, waiting]), openRisk([short]), deskOpenRisk(book, accounts)], [200, 80, 280]);
  });

  it("follows price, stops, size and closing", () => {
    // $2 under water: $40 is already out of equity, and $3 x 20 is still to come.
    check("Under water", "long at 4000, now 3998, stop 3995", openRisk([{ ...long, currentPrice: 3998 }]), 60);
    // A locked-in gain can still be given back: $8 x 20.
    check("Trailed past entry", "now 4010, stop 4002", openRisk([{ ...long, currentPrice: 4010, stopLoss: 4002 }]), 160);
    check("Stop moved closer", "stop 3998", openRisk([{ ...long, stopLoss: 3998 }]), 40);
    const half = run(quote(desk([long]), 4000), { type: "modifyPosition", id: "p1", patch: { lots: 0.1 } }).data;
    check("Half closed", "0.20 to 0.10 lots", metrics(half).openRisk, 50);
    check("Closed", "nothing left", metrics(run(half, { type: "closePosition", id: "p1" }).data).openRisk, 0);
  });

  it("is unknown, not zero, when any part of it is", () => {
    check("No stop", "one of three", deskOpenRisk([{ ...long, stopLoss: null }, short, waiting], accounts), null);
    check("No current price", "one of three", deskOpenRisk([{ ...long, unmanaged: { since: NOW, reason: "x" } as never }, short, waiting], accounts), null);
    check("Two currencies", "USD and EUR", deskOpenRisk(book, accounts.map((a) => (a.id === "acc-2" ? { ...a, currency: "EUR" } : a))), null);
  });

  it("refuses nothing, because no limit is approved", () => {
    const d = propose(quote(desk([position({ lots: 5, initialLots: 5, stopLoss: 3000 })]), 4000)); // $1,000 x 500
    check("$500,000 at risk", "a new proposal", [answer(d), metrics({ ...d, positions: d.positions.filter((p) => p.id === "p1") }).openRisk], ["accepted", 500_000]);
  });
});

describe("the losing streak", () => {
  const streak = (closedTrades: ClosedTrade[], positions: SimulatedPosition[] = []) => metrics(restart(desk(positions, {}, { closedTrades }))).consecutiveLosses;

  it("in order of closing, whatever order they are stored in", () => {
    check("Loss, loss", "", streak([closed(-10, 5), closed(-10, 9)]), 2);
    check("Loss, loss, win, loss", "stored out of order", streak([closed(-10, 20), closed(30, 10), closed(-10, 5), closed(-10, 30)]), 1);
    check("Loss, loss, win", "", streak([closed(30, 5), closed(-10, 9), closed(-10, 12)]), 0);
    check("Result of exactly $0", "after one loss", streak([closed(0, 5), closed(-10, 9)]), 2);
  });

  it("counts whole positions, and not open ones", () => {
    const part = (pnl: number, minsAgo: number) => closed(pnl, minsAgo, { positionId: "p1", ticket: "T1" });
    check("+50 then -80, one position", "after one loss", streak([part(-80, 5), part(50, 7), closed(-10, 9)]), 2);
    check("+80 then -50, one position", "after one loss", streak([part(-50, 5), part(80, 7), closed(-10, 9)]), 0);
    check("-50 taken, rest open", "after one loss", streak([part(-50, 5), closed(-10, 9)], [position()]), 1);
  });

  it("lets a loss go after 24 hours, and not at midnight", () => {
    const day = 24 * 60;
    check("24 h and 1 min old", "with one newer loss", streak([closed(-10, 5), closed(-10, day + 1)]), 1);
    check("Yesterday, 13 h ago", "with one newer loss", streak([closed(-10, 5), closed(-10, 13 * 60)]), 2);
  });
});

describe("a size reduced by hand", () => {
  const long = position({ stopLoss: 3995, initialStop: 3995 }); // $5 x 20 = $100 at risk
  const short = position({ direction: "short", stopLoss: 4005, initialStop: 4005 });
  const half = (p: SimulatedPosition, bid: number, ask?: number) => run(quote(desk([p]), bid, ask), { type: "modifyPosition", id: "p1", patch: { lots: 0.1 } });
  // [realised, balance, equity, lots left, entry, status, executions, completed trades]
  const row = (d: DeskData) => {
    const [p] = d.positions;
    return [metrics(d).realizedPnl, d.accounts[0].balance, d.accounts[0].equity, p.lots, p.entryPrice, p.status, d.closedTrades.length, metrics(d).trades];
  };

  it("at a gain, a loss and nothing, long and short", () => {
    const left = [0.1, 4000, "Partially Closed", 1, 0];
    // Exit 4004.95: $4.95 x 10. The other half is still up $5 x 10.
    check("Long, gain", "0.20 to 0.10, bid 4005", row(half(long, 4005).data), [49.5, 10_049.5, 10_099.5, ...left]);
    // Exit 3997.95: -$2.05 x 10. The other half is down $2 x 10.
    check("Long, loss", "bid 3998", row(half(long, 3998).data), [-20.5, 9_979.5, 9_959.5, ...left]);
    // Exit 4000.00. The other half is up $0.05 x 10.
    check("Long, break-even", "bid 4000.05", row(half(long, 4000.05).data), [0, 10_000, 10_000.5, ...left]);
    // The short buys back at the ask, $0.05 worse: 3995.05.
    check("Short, gain", "0.20 to 0.10, ask 3995", row(half(short, 3994.8, 3995).data), [49.5, 10_049.5, 10_099.5, ...left]);
    check("Short, loss", "ask 4002", row(half(short, 4001.8, 4002).data), [-20.5, 9_979.5, 9_959.5, ...left]);
    check("Short, break-even", "ask 3999.95", row(half(short, 3999.75, 3999.95).data), [0, 10_000, 10_000.5, ...left]);
  });

  it("keeps the first risk, and is one trade when the rest closes", () => {
    const done = run(restart(half(long, 4005).data), { type: "closePosition", id: "p1" }).data;
    const [t] = completedTrades(done.closedTrades, done.positions);
    // $49.50 twice, over the $100 first at risk.
    check("Rest closed", "both halves at bid 4005", [done.closedTrades.map((c) => [c.lots, c.pnl, c.initialRisk]), t?.pnl, t?.r, metrics(done).trades, done.accounts[0].balance],
      [[[0.1, 49.5, 100], [0.1, 49.5, 100]], 99, 0.99, 1, 10_099]);
  });

  it("is in the journal as a fill", () => {
    const [e] = half(long, 4005).events;
    check("Journal", "0.20 to 0.10, bid 4005", [e.type, e.details.exit, e.details.lots, e.details.pnl, e.details.reason, e.details.remainingLots], ["order.closed", 4004.95, 0.1, 49.5, "Manual close", 0.1]);
  });

  it("changes nothing when it cannot be filled", () => {
    const d = quote(desk([long]), 4000);
    const edit = (x: DeskData, patch: object) => {
      const r = run(x, { type: "modifyPosition", id: "p1", patch });
      return [r.data.positions[0].lots, r.data.positions[0].stopLoss, r.data.closedTrades.length, r.events.map((e) => e.type)];
    };
    check("Half a hundredth of a lot", "0.20 to 0.155", edit(d, { lots: 0.155 }), [0.2, 3995, 0, ["position.size-rejected"]]);
    // $10 x 10 would fit in $100, but only if the reduction had happened.
    const risk = { ...d, defaults: { ...d.defaults, sizingMode: "percent-risk" as const, riskPerTrade: 1 } };
    vi.setSystemTime(NOW + 60_000);
    check("No price for a minute, with a wider stop", "0.10 lots, stop 3990", edit(risk, { lots: 0.1, stopLoss: 3990 }), [0.2, 3995, 0, ["position.size-rejected", "position.stop-rejected"]]);
  });

  it("on an order that never filled is not a closing", () => {
    const r = run(desk([position({ status: "Pending", orderType: "Buy Limit" })]), { type: "modifyPosition", id: "p1", patch: { lots: 0.1 } });
    check("Pending order", "0.20 to 0.10", [r.data.positions[0].lots, r.data.positions[0].status, r.data.closedTrades.length], [0.1, "Pending", 0]);
  });
});
