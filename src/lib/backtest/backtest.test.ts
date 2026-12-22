import { describe, expect, it, vi } from "vitest";

// About other controls, so entries are let through to reach them. The real
// policy is tested in `strategy/retirement.test.ts`.
vi.mock("../strategy/approvals", () => import("../strategy/approvals-fixture"));

vi.mock("cloudflare:workers", () => ({ env: {} }));

import { accountFixture, PROVIDER, strategyFixture } from "../desk/a4-fixtures";
import { setAllLoops, syncLoops } from "../desk/loops";
import { advance, seedDeskData } from "../desk/reduce";
import { FETCH_BARS } from "../quotes/candles";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import { book, OPEN_CONFIG, series, type Shape } from "../strategy/candle-fixtures";
import { APPROVED_PAPER_PARAMETERS } from "../strategy/parameters";
import type { Candle, RiskRuleSet, StrategyProfile, Timeframe } from "../types";
import { chronological, parseCandleCsv, type Dataset } from "./dataset";
import { BASE_MODEL, DESK_MODEL, HISTORY_BARS, replay, type ExecutionModel, type ReplayInput, type Trade } from "./replay";
import { quantile, regimeOf, sessionBucket, stats } from "./stats";

/**
 * The backtest harness against cases worked out by hand. Every candle here is
 * invented to have a known answer; none of it is evidence about a strategy.
 */

/** Friday noon in London, on a bar boundary for every timeframe. */
const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);
const MIN = 60_000;

type Bar = [open: number, high: number, low: number, close: number];

const HEADER = "time,volume,complete,open,high,low,close";
const SIDED = `${HEADER},bid_open,bid_high,bid_low,bid_close,ask_open,ask_high,ask_low,ask_close`;

function csv(rows: Array<Pick<Candle, "time" | "open" | "high" | "low" | "close">>, spread: number | null) {
  const line = (r: (typeof rows)[number]) => {
    const mid = [r.open, r.high, r.low, r.close];
    const side = (by: number) => mid.map((x) => (x + by).toFixed(6));
    return [r.time, 1, true, ...mid.map((x) => x.toFixed(6)),
      ...(spread === null ? [] : [...side(-spread / 2), ...side(spread / 2)])].join(",");
  };
  return `${spread === null ? HEADER : SIDED}\n${rows.map(line).join("\n")}\n`;
}

const load = (text: string, timeframe: Timeframe = "5m"): Dataset =>
  parseCandleCsv(text, { symbol: "XAUUSD", timeframe, source: "fixture", sha256: "x" });

/** Signal bars up to NOW holding a known setup that closes at 3750. */
const signalBars = (shape: Shape, side: "long" | "short" = "long") =>
  series(shape, { now: NOW, side, timeframe: "5m" }).candles;

/** One-minute bars from NOW on. */
const minutes = (bars: Bar[], spread: number | null = 0.4, from = NOW) =>
  load(csv(bars.map(([open, high, low, close], i) => ({ time: from + i * MIN, open, high, low, close })), spread), "1m");

const RULES: RiskRuleSet = {
  ...seedDeskData().defaults,
  sizingMode: "fixed-lot",
  baseLotSize: 0.1,
  positionsPerSetup: 1,
  partials: [],
  stopLossPips: 50, // 5.00 in price, 50.00 USD at 0.1 lots
  takeProfitPips: 100,
  breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 },
  trailing: { enabled: false, startPips: 0, distancePips: 0 },
  maxHoldingMinutes: 0,
  maxSpreadPoints: 55,
};

function run(
  execution: Dataset,
  o: {
    signal?: Dataset;
    strategy?: Partial<StrategyProfile>;
    model?: Partial<ExecutionModel>;
    rules?: Partial<RiskRuleSet>;
    from?: number;
    to?: number;
    equity?: ReplayInput["equity"];
  } = {},
) {
  return replay({
    signal: o.signal ?? load(csv(signalBars("pullback"), 0.4)),
    execution,
    period: { name: "test", from: o.from ?? NOW, to: o.to ?? NOW + 86_400_000 },
    strategy: strategyFixture({ ...OPEN_CONFIG, ...o.strategy }),
    account: accountFixture("acc-1"),
    providers: [PROVIDER],
    operatorId: TEST_OPERATOR,
    defaults: { ...RULES, ...o.rules },
    overrides: {},
    parameters: APPROVED_PAPER_PARAMETERS,
    model: { ...BASE_MODEL, ...o.model },
    equity: o.equity ?? "fixed",
  });
}

const FLAT: Bar = [3751, 3751.5, 3750.5, 3751];
const LOSER: Bar[] = [FLAT, [3751, 3751, 3745, 3745.5]];

describe("fills", () => {
  it("buys at the ask of the first open after the signal bar, not at its close", () => {
    const { trades } = run(minutes(LOSER));
    // Signal bar closed at 3750. Next open is 3751 mid, 3751.20 ask.
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({ direction: "long", openedAt: NOW, entry: 3751.2, lots: 0.1 });
    // Stop 50 pips under the fill, crossed inside the bar: exactly -1R.
    expect(trades[0].pnl).toBe(-50);
    expect(trades[0].r).toBe(-1);
    expect(trades[0].exits).toEqual(["Stop loss"]);
    expect(trades[0].spreadPips).toBe(4);
  });

  it("sells at the bid, and is stopped by the ask", () => {
    const signal = load(csv(signalBars("pullback", "short"), 0.4));
    // Entry 3750.80; stop 3755.80. The mid peaks at 3755.70, the ask at 3755.90.
    const { trades } = run(minutes([FLAT, [3751, 3755.7, 3751, 3752]]), { signal });
    expect(trades[0]).toMatchObject({ direction: "short", entry: 3750.8, pnl: -50 });
  });

  it("does not credit a target the bid never reached", () => {
    // Target 3761.20. The mid gets to 3761.30, the bid only to 3761.10.
    const short = run(minutes([FLAT, [3751, 3761.3, 3751, 3760]]));
    expect(short.trades).toHaveLength(0);
    expect(short.openAtEnd).toBe(1);
    const reached = run(minutes([FLAT, [3751, 3761.4, 3751, 3760]]));
    expect(reached.trades[0]).toMatchObject({ pnl: 100, r: 2, exits: ["Take profit"] });
  });

  it("takes the loss when one bar touched both, unless told otherwise", () => {
    const both = minutes([FLAT, [3751, 3762, 3745, 3751]]);
    expect(run(both).trades[0].exits).toEqual(["Stop loss"]);
    expect(run(both, { model: { path: "favourable-first" } }).trades[0].exits).toEqual(["Take profit"]);
  });

  it("fills a stop at the open when price gapped through it", () => {
    // Bid opens at 3739.80: 114 pips under the entry, not 50.
    const gapped = minutes([FLAT, [3740, 3741, 3739, 3740]]);
    expect(run(gapped).trades[0].pnl).toBe(-114);
    // Before Master 04H the desk filled it at its level, which flattered.
    expect(run(gapped, { model: { prices: "mid" } }).trades[0].pnl).toBe(-50);
  });

  it("charges the spread, and slippage where stated", () => {
    // Held to a 2-minute limit and closed at an unchanged market.
    const still = minutes([FLAT, FLAT, FLAT, FLAT]);
    const rules = { maxHoldingMinutes: 2 };
    expect(run(still, { rules, model: { prices: "mid" } }).trades[0].pnl).toBe(0);
    expect(run(still, { rules }).trades[0].pnl).toBe(-4);
    // One pip in and one pip out on top.
    expect(run(still, { rules, model: { slippagePoints: 10 } }).trades[0].pnl).toBe(-6);
  });

  it("a delayed order takes the later price", () => {
    const later = minutes([FLAT, [3753, 3753, 3753, 3753], [3753, 3753, 3740, 3740]]);
    const { trades } = run(later, { model: { delayBars: 1 } });
    expect(trades[0]).toMatchObject({ entry: 3753.2, openedAt: NOW + MIN, pnl: -50 });
  });

  it("counts a setup once however many orders and partials it has", () => {
    const rules = {
      positionsPerSetup: 2,
      partials: [
        { id: "a", label: "TP1", distancePips: 20, closePercent: 50 },
        { id: "b", label: "TP2", distancePips: 40, closePercent: 50 },
      ],
    };
    const { trades } = run(minutes([FLAT, [3751, 3756, 3751, 3755]]), { rules });
    expect(trades).toHaveLength(1);
    // Two orders of 0.1: 0.05 at 20 pips and 0.05 at 40, each = 10 + 20.
    expect(trades[0].pnl).toBe(60);
    expect(trades[0].exits).toHaveLength(4);
  });
});

describe("what the replay may see", () => {
  it("ignores signal bars that had not closed, whatever they hold", () => {
    const past = signalBars("pullback");
    const future = Array.from({ length: 5 }, (_, i) => ({
      time: NOW + i * 5 * MIN, open: 9000, high: 9999, low: 1, close: 9000,
    }));
    const oneMinute = minutes([FLAT, ...LOSER.slice(1)]);
    const clean = run(oneMinute);
    const spoiled = run(oneMinute, { signal: load(csv([...past, ...future], 0.4)) });
    expect(spoiled.trades).toEqual(clean.trades);
  });

  it("gives the same early trades when later data is cut off", () => {
    const long = minutes([...LOSER, ...Array<Bar>(30).fill([3745, 3746, 3744, 3745])]);
    const cut = minutes(LOSER);
    expect(run(long).trades[0]).toEqual(run(cut).trades[0]);
  });

  it("does not enter before the setup's bar has closed", () => {
    const early = minutes(Array<Bar>(4).fill(FLAT), 0.4, NOW - 4 * MIN);
    const r = run(early, { from: NOW - 4 * MIN });
    expect(r.trades).toHaveLength(0);
    expect(r.openAtEnd).toBe(0);
  });

  it("hands the strategy as many bars as the live loader does", () => {
    expect(HISTORY_BARS).toBe(FETCH_BARS - 1);
  });

  it("is repeatable", () => {
    expect(run(minutes(LOSER))).toEqual(run(minutes(LOSER)));
  });

  it("decides and fills as the desk's own tick does", () => {
    const strategy = strategyFixture({ ...OPEN_CONFIG, accountIds: ["acc-1"] });
    const desk = setAllLoops(
      syncLoops(
        {
          ...seedDeskData(),
          providers: [PROVIDER],
          accounts: [accountFixture("acc-1")],
          strategies: [strategy],
          defaults: RULES,
          overrides: {},
          accountLoops: {},
          feed: {
            status: "live", source: "test", fetchedAt: NOW, unsupported: [], failure: null,
            quotes: {
              XAUUSD: {
                symbol: "XAUUSD", instrument: "XAU_USD", bid: 3750.8, ask: 3751.2, mid: 3751,
                spread: 0.4, quotedAt: NOW, tradeable: true,
              },
            },
          },
        },
        NOW,
      ),
      "Running",
      NOW,
    );
    const ticked = advance(desk, NOW, () => 0.5, TEST_OPERATOR, {
      candles: book(series("pullback", { now: NOW, mode: "live" })),
      parameters: APPROVED_PAPER_PARAMETERS,
    }).data.positions;
    const [trade] = run(minutes(LOSER), { model: DESK_MODEL }).trades;

    expect(ticked).toHaveLength(1);
    expect(trade).toMatchObject({
      direction: ticked[0].direction, entry: ticked[0].entryPrice, lots: ticked[0].lots,
      openedAt: Date.parse(ticked[0].openedAt),
    });
  });
});

describe("the account's configuration and limits still decide", () => {
  const bars = minutes([...LOSER, FLAT, FLAT]);

  it("enters once per signal bar", () => {
    // The first trade is stopped out in minute two; the setup still matches.
    expect(run(bars).trades).toHaveLength(1);
  });

  const cases: Array<[string, Partial<StrategyProfile>, string]> = [
    ["direction", { direction: "short" }, "direction-not-allowed"],
    ["session", { sessions: ["Tokyo"] }, "outside-session"],
    ["custom window", { customWindow: { enabled: true, start: "13:00", end: "14:00" } }, "outside-custom-window"],
    ["news blackout", { newsBlackout: true }, "news-feed-unavailable"],
    ["spread limit", { spreadLimitPoints: 39 }, "spread-too-wide"],
  ];
  it.each(cases)("%s", (_name, strategy, reason) => {
    const r = run(bars, { strategy });
    expect(r.trades).toHaveLength(0);
    expect(r.refused).toEqual({ [reason]: 1 });
  });

  it("trend and volatility filters", () => {
    const signal = load(csv(signalBars("spike"), 0.4));
    const fade: Partial<StrategyProfile> = { kind: "mean-reversion" };
    expect(run(bars, { signal, strategy: fade }).trades.length + run(bars, { signal, strategy: fade }).openAtEnd).toBe(1);
    expect(run(bars, { signal, strategy: { ...fade, trendFilter: true } }).refused).toEqual({ "trend-filter": 1 });
    // A flat market that jumps: 14-bar range over 50-bar range, still normal.
    const lively = run(bars, { signal, strategy: { ...fade, volatilityFilter: true } });
    expect(lively.refused["volatility-filter"]).toBeUndefined();
  });

  it("a window that opens mid-bar lets the setup through then", () => {
    const window = { customWindow: { enabled: true, start: "12:02", end: "13:00" } };
    const r = run(minutes([FLAT, FLAT, FLAT, [3751, 3751, 3740, 3740]]), { strategy: window });
    expect(r.trades[0].openedAt).toBe(NOW + 2 * MIN);
  });

  it("stops at the first halt when equity runs, as only an operator can lift it", () => {
    const r = run(bars, { equity: "running", rules: { maxConsecutiveLosses: 1 } });
    expect(r.halt).toMatchObject({ reason: "consecutive-losses" });
    expect(run(bars, { rules: { maxConsecutiveLosses: 1 } }).halt).toBeNull();
  });

  it("records the parameter version and the missing news protection", () => {
    expect(run(bars).trades[0].decision).toMatchObject({
      parameters: "approved-paper-1", newsBlackout: false,
    });
  });
});

describe("data the replay refuses", () => {
  it("a file without bid and ask, unless a spread is stated", () => {
    const bare = minutes(LOSER, null);
    expect(() => run(bare)).toThrow(/no bid and ask/);
    expect(run(bare, { model: { assumedSpreadPoints: 40 } }).trades).toEqual(run(minutes(LOSER)).trades);
  });

  it("signal bars on another timeframe", () => {
    expect(() => run(minutes(LOSER), { strategy: { timeframe: "15m" } })).toThrow(/timeframe/);
  });

  const row = (t: number, ...p: number[]) => [t, 1, true, ...p].join(",");
  const good = row(NOW, 10, 12, 9, 11);
  const bad: Array<[string, string]> = [
    ["wrong header", `t,o,h,l,c\n${good}`],
    ["empty file", ""],
    ["no rows", `${HEADER}\n`],
    ["missing column", `${HEADER}\n${NOW},1,true,10,12,9`],
    ["blank price", `${HEADER}\n${NOW},1,true,10,12,,11`],
    ["text price", `${HEADER}\n${NOW},1,true,10,x,9,11`],
    ["zero price", `${HEADER}\n${row(NOW, 10, 12, 0, 11)}`],
    ["high below close", `${HEADER}\n${row(NOW, 10, 10.5, 9, 11)}`],
    ["off the grid", `${HEADER}\n${row(NOW + 1000, 10, 12, 9, 11)}`],
    ["date string", `${HEADER}\n2026-01-02,1,true,10,12,9,11`],
    ["duplicate", `${HEADER}\n${good}\n${good}`],
    ["backwards", `${HEADER}\n${good}\n${row(NOW - 300_000, 10, 12, 9, 11)}`],
    ["bad flag", `${HEADER}\n${NOW},1,yes,10,12,9,11`],
    ["negative volume", `${HEADER}\n${NOW},-1,true,10,12,9,11`],
    ["ask below bid", `${SIDED}\n${row(NOW, 10, 12, 9, 11, 10, 12, 9, 11, 9.9, 12, 9, 11)}`],
    ["only unfinished bars", `${HEADER}\n${NOW},1,false,10,12,9,11`],
  ];
  it.each(bad)("%s", (_name, text) => {
    expect(() => load(text)).toThrow();
  });

  it("names the line", () => {
    expect(() => load(`${HEADER}\n${good}\n${good}`)).toThrow("Line 3: time is duplicated or out of order.");
  });

  it("excludes unfinished bars and counts gaps without filling them", () => {
    const d = load(
      `${HEADER}\n${good}\n${row(NOW + 900_000, 10, 12, 9, 11)}\n` +
        `${row(NOW + 900_000 + 7_200_000, 10, 12, 9, 11)}\n${NOW + 8_400_000},1,false,10,12,9,11\n`,
    );
    expect(d.length).toBe(3);
    expect(d.quality).toEqual({ rows: 4, incompleteExcluded: 1, gaps: 2, missingBars: 2 + 23, longGaps: 1 });
  });
});

describe("periods", () => {
  it("must follow one another", () => {
    const p = (name: string, from: number, to: number) => ({ name, from, to });
    expect(chronological([p("a", 0, 5), p("b", 5, 9)])).toHaveLength(2);
    expect(() => chronological([p("a", 0, 5), p("b", 4, 9)])).toThrow(/overlaps/);
    expect(() => chronological([p("a", 5, 5)])).toThrow(/ends before/);
  });

  it("an entry belongs to the period it was made in, and only that one", () => {
    const bars = minutes(LOSER);
    expect(run(bars, { from: NOW - 86_400_000, to: NOW }).trades).toHaveLength(0);
    expect(run(bars, { from: NOW, to: NOW + 86_400_000 }).trades).toHaveLength(1);
  });
});

describe("statistics, against figures worked by hand", () => {
  let clock = NOW;
  const trade = (pnl: number, r = pnl / 50): Trade =>
    ({ pnl, r, openedAt: clock, closedAt: (clock += 10 * MIN), spreadPips: 4 }) as Trade;

  it("adds up", () => {
    // +100 -50 -50 +30 0 -60. Running: 100 50 0 30 30 -30. Peak 100, low -30.
    const s = stats([100, -50, -50, 30, 0, -60].map((p) => trade(p)), 2);
    expect(s).toMatchObject({
      trades: 6, sufficient: false, wins: 2, losses: 3, flat: 1,
      grossProfit: 130, grossLoss: 160, net: -30, profitFactor: 0.8125,
      expectancy: -5, averageWin: 65, maxDrawdown: 130, maxConsecutiveLosses: 2,
      averageHoldMinutes: 10, tradesPerDay: 3, averageSpreadPips: 4,
    });
    expect(s.winRate).toBeCloseTo(1 / 3);
    expect(s.averageLoss).toBeCloseTo(-160 / 3);
    expect(s.expectancyR).toBeCloseTo(-0.1);
  });

  it("orders by closing time, not by the order given", () => {
    const [a, b, c] = [100, -80, -40].map((p) => trade(p));
    expect(stats([c, a, b], 1).maxDrawdown).toBe(120);
  });

  it("gives an interval from the sample's own spread", () => {
    // R of 1 and -1: mean 0, sample sd sqrt(2), standard error 1.
    const s = stats([trade(50), trade(-50)], 1);
    expect(s.rInterval![0]).toBeCloseTo(-1.96);
    expect(s.rInterval![1]).toBeCloseTo(1.96);
  });

  it("says nothing about no trades, and does not divide by no losses", () => {
    expect(stats([], 5)).toMatchObject({
      trades: 0, sufficient: false, winRate: null, profitFactor: null, expectancy: null,
      rInterval: null, maxDrawdown: 0, tradesPerDay: 0,
    });
    expect(stats([trade(10)], 1).profitFactor).toBeNull();
  });

  it("calls a sample sufficient at one hundred", () => {
    const many = (n: number) => stats(Array.from({ length: n }, () => trade(1)), 1).sufficient;
    expect([many(99), many(100)]).toEqual([false, true]);
  });

  it("reads regimes from the bars before an entry", () => {
    const bar = (close: number): Candle => ({ time: 0, open: close, high: close + 1, low: close - 1, close, volume: 1 });
    const oneWay = Array.from({ length: 60 }, (_, i) => bar(100 + i));
    const back = Array.from({ length: 60 }, (_, i) => bar(100 + (i % 2)));
    expect(regimeOf(oneWay)!.efficiency).toBe(1);
    expect(regimeOf(back)!.efficiency).toBeCloseTo(1 / 59);
    expect(regimeOf(oneWay.slice(1))).toBeNull();
    expect(quantile([3, 1, 2, 4], 0.5)).toBe(3);
  });

  it("buckets sessions", () => {
    const at = (h: number) => sessionBucket(Date.UTC(2026, 0, 6, h));
    expect([at(9), at(14), at(18), at(2)]).toEqual([
      "London only", "London/New York overlap", "New York only", "Neither",
    ]);
  });
});
