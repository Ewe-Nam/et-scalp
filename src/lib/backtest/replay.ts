/**
 * Historical replay of the desk's own entry and position code.
 *
 * There is no second copy of a strategy here. Entries come from
 * `generateSignals` — the rules, filters, sessions, admission gates, sizing
 * and once-per-bar guard the desk runs — and positions are managed by
 * `runEngine`, both priced by `src/lib/sim/execution.ts` exactly as on the
 * desk. This file supplies the clock, the bars that had closed by that clock,
 * and the bid and ask an order would have met.
 *
 * Time moves one execution bar at a time. At each bar's **open** the strategy
 * sees only signal bars that had already closed, and an entry fills at that
 * open: the first price after the decision, never the signal bar's close. The
 * rest of the bar is then used for exits alone.
 *
 * An execution bar gives four prices and not their order. By default the
 * adverse extreme is walked before the favourable one, so a bar that touched
 * both the stop and a target is a loss.
 *
 * Research only. Nothing here is imported by the app, stored on a desk, or
 * able to place an order, and a result is not a forecast.
 */

import { unrealizedPnl } from "../metrics";
import { symbolMeta } from "../mock/symbols";
import { runEngine } from "../sim/engine";
import {
  marketFill,
  mid as midOf,
  PAPER_EXECUTION,
  pointSize,
  spreadPoints,
  type ExecutableQuote,
  type ExecutionAssumptions,
} from "../sim/execution";
import { generateSignals } from "../sim/signals";
import type { EntryDecision, EntryRefusal } from "../strategy/decision";
import { candleKey, TIMEFRAME_MS } from "../strategy/market-data";
import type { StrategyApprovals } from "../strategy/approvals";
import type { StrategyParameters } from "../strategy/parameters";
import { resolveRules } from "../risk/resolve";
import type {
  BrokerAccount,
  Candle,
  ClosedTrade,
  ProviderPolicy,
  RiskOverrideMap,
  RiskRuleSet,
  SimulatedPosition,
  StrategyProfile,
} from "../types";
import { candles, DatasetError, indexAt, type Dataset, type Period } from "./dataset";

/** Lets the replay run the retired rules, so past results stay reproducible. It opens nothing on a desk. */
const RESEARCH: StrategyApprovals = {
  approved: ["momentum-pullback", "mean-reversion", "breakout"],
  retired: [],
};

/** Completed bars the live loader hands a tick: 400 fetched, one forming. */
export const HISTORY_BARS = 399;

export interface ExecutionModel {
  /**
   * `bid-ask`: as the desk trades. Buy at the ask, sell at the bid, and a price
   * that gaps through a stop fills at the gap. `mid`: no spread is paid and
   * every stop fills at its level. That was the desk's convention before Master
   * 04H; it is kept only to show results before costs.
   */
  prices: "bid-ask" | "mid";
  /** Which extreme of a bar is assumed to come first. */
  path: "adverse-first" | "favourable-first";
  /** Execution bars between the decision and the fill. */
  delayBars: number;
  /** Worsens entries, stops and time exits. An assumption, never measured. */
  slippagePoints: number;
  /** Stands in for a file without bid and ask. An assumption. */
  assumedSpreadPoints: number | null;
}

export const BASE_MODEL: ExecutionModel = {
  prices: "bid-ask",
  path: "adverse-first",
  delayBars: 0,
  slippagePoints: 0,
  assumedSpreadPoints: null,
};

/** What the running desk assumes, applied to history. */
export const DESK_MODEL: ExecutionModel = {
  ...BASE_MODEL,
  slippagePoints: PAPER_EXECUTION.slippagePoints,
};

export interface ReplayInput {
  /** The strategy's own timeframe. */
  signal: Dataset;
  /** Finer bars, or the same ones, to fill and exit on. */
  execution: Dataset;
  period: Period;
  strategy: StrategyProfile;
  account: BrokerAccount;
  providers: ProviderPolicy[];
  operatorId: string;
  defaults: RiskRuleSet;
  overrides: RiskOverrideMap;
  parameters: StrategyParameters;
  model: ExecutionModel;
  /**
   * `running`: equity follows results and the day-stopping limits apply, as on
   * a desk, and the run ends at the first halt because only an operator can
   * lift one. `fixed`: equity is held constant and those three limits are off,
   * so every signal is measured alike.
   */
  equity: "running" | "fixed";
}

/** One setup: every order opened together, through every partial close. */
export interface Trade {
  strategyId: string;
  direction: "long" | "short";
  openedAt: number;
  closedAt: number;
  entry: number;
  lots: number;
  /** Account currency. */
  pnl: number;
  /** `pnl` over what the initial stop put at risk. */
  r: number;
  /** Spread at the decision, in pips. */
  spreadPips: number;
  /** What the spread and slippage took. Already inside `pnl`. */
  spreadCost: number;
  slippageCost: number;
  exits: ClosedTrade["exitReason"][];
  decision: EntryDecision;
}

export interface ReplayResult {
  trades: Trade[];
  /** Setups still open when the data ended. Not counted as results. */
  openAtEnd: number;
  halt: { at: number; reason: string } | null;
  /** Signal bars whose setup was refused, by the last reason given. */
  refused: Partial<Record<EntryRefusal, number>>;
}

/** Refusals that cannot change until another signal bar closes. */
const SETTLED: ReadonlySet<EntryRefusal> = new Set<EntryRefusal>([
  "no-setup", "ambiguous-setup", "direction-not-allowed", "trend-filter", "volatility-filter",
  "signal-already-used", "config-incomplete", "no-trading-hours", "news-feed-unavailable",
  "candles-unavailable", "candles-malformed", "candles-insufficient", "candles-stale", "candle-gap",
]);

const RECENT_MS = 2 * 3_600_000;

export function replay(input: ReplayInput): ReplayResult {
  const { signal, execution, period, account, model } = input;
  const symbol = signal.symbol;
  const step = TIMEFRAME_MS[signal.timeframe];
  const barMs = TIMEFRAME_MS[execution.timeframe];
  if (execution.symbol !== symbol) throw new DatasetError("The datasets are for different symbols.");
  if (signal.timeframe !== input.strategy.timeframe) {
    throw new DatasetError("The signal data is not on the strategy's timeframe.");
  }
  if (barMs > step) throw new DatasetError("Execution bars are coarser than signal bars.");
  if (!execution.bid && model.assumedSpreadPoints === null) {
    throw new DatasetError("The data has no bid and ask, and no assumed spread was stated.");
  }

  const { pipSize } = symbolMeta(symbol);
  const point = pointSize(symbol);
  const assume: ExecutionAssumptions = {
    version: `replay/${PAPER_EXECUTION.version}`,
    slippagePoints: model.slippagePoints,
  };
  const fixed = input.equity === "fixed";
  const defaults: RiskRuleSet = fixed
    ? { ...input.defaults, dailyLossLimit: 0, maxDrawdownPct: 0, maxConsecutiveLosses: 0 }
    : input.defaults;

  const spreadAt = (j: number): number =>
    execution.bid && execution.ask
      ? execution.ask[0][j] - execution.bid[0][j]
      : model.assumedSpreadPoints! * point;

  /** Both sides at price `k` (o, h, l, c) of bar `j`. */
  const quoteAt = (j: number, k: number, now: number): ExecutableQuote => {
    const m = execution.mid[k][j];
    const half = model.prices === "mid" ? 0 : spreadAt(j) / 2;
    const measured = model.prices === "bid-ask" && execution.bid && execution.ask;
    return {
      bid: measured ? execution.bid![k][j] : m - half,
      ask: measured ? execution.ask![k][j] : m + half,
      quotedAt: now,
      tradeable: true,
      basis: "candle",
    };
  };

  const strategies = [{ ...input.strategy, accountIds: [account.id] }];
  // One account, symbol and strategy, so one answer for the whole run.
  const { rules } = resolveRules(defaults, input.overrides, {
    accountId: account.id,
    symbol,
    strategyId: input.strategy.id,
    accounts: [account],
    strategies,
  });
  const rulesFor = () => rules;

  let positions: SimulatedPosition[] = [];
  let waiting: { at: number; positions: SimulatedPosition[] } | null = null;
  let closed: ClosedTrade[] = [];
  let realized = 0;
  const setups = new Map<string, Trade & { risk: number }>();
  const trades: Trade[] = [];
  const refused: ReplayResult["refused"] = {};
  let halt: ReplayResult["halt"] = null;

  /**
   * Advance the open book to price `k` of bar `j`. `k` is given for a long;
   * `mirrored` swaps high and low for a short.
   */
  const manage = (j: number, k: number, now: number, mirrored = false) => {
    for (const long of [true, false]) {
      const mine = positions.filter((p) => (p.direction === "long") === long);
      if (mine.length === 0) continue;
      const result = runEngine({
        positions: mine,
        book: { [symbol]: quoteAt(j, mirrored && !long ? 3 - k : k, now) },
        rulesFor,
        // The replay holds no resting orders.
        mayFill: () => null,
        now,
        assume,
        // Between bars the price can jump past a stop. Within one it is walked,
        // so the stop's own level is where it was crossed.
        walked: k !== 0 || model.prices === "mid",
      });
      if (result.closed.length === 0) {
        positions = positions.map((p) => result.positions.find((q) => q.id === p.id) ?? p);
        continue;
      }
      positions = [...positions.filter((p) => !mine.includes(p)), ...result.positions];
      for (const t of result.closed) settle(t);
    }
  };

  const settle = (t: ClosedTrade) => {
    closed.push(t);
    realized += t.pnl;

    const setup = setups.get(t.openedAt)!;
    setup.pnl = Number((setup.pnl + t.pnl).toFixed(2));
    setup.spreadCost = Number((setup.spreadCost + (t.costs?.spread ?? 0)).toFixed(2));
    setup.slippageCost = Number((setup.slippageCost + (t.costs?.slippage ?? 0)).toFixed(2));
    setup.closedAt = Date.parse(t.closedAt);
    setup.exits.push(t.exitReason);
    ending.add(t.openedAt);
  };

  /** Report each touched setup whose every order has now closed. */
  const ending = new Set<string>();
  const flush = () => {
    for (const key of ending) {
      if (positions.some((q) => q.openedAt === key)) continue;
      const { risk, ...trade } = setups.get(key)!;
      trades.push({ ...trade, r: risk > 0 ? trade.pnl / risk : 0 });
      setups.delete(key);
    }
    ending.clear();
  };

  /** Fill a delayed setup at a later bar's open, keeping its distances. */
  const fillLate = (orders: SimulatedPosition[], j: number): SimulatedPosition[] => {
    const now = execution.time[j];
    const quote = quoteAt(j, 0, now);
    return orders.map((p) => {
      const got = marketFill(symbol, quote, p.direction === "long", true, assume);
      const move = (x: number) => Number((x + got.price - p.entryPrice).toFixed(6));
      return {
        ...p,
        entryPrice: got.price,
        entryFill: got,
        currentPrice: midOf(quote),
        stopLoss: p.stopLoss === null ? null : move(p.stopLoss),
        takeProfits: p.takeProfits.map((t) => ({ ...t, price: move(t.price) })),
        openedAt: new Date(now).toISOString(),
      };
    });
  };

  let seenBars = -1;
  let history: Candle[] = [];
  let ready = false;
  let lastRefusal: EntryRefusal | null = null;
  const end = indexAt(execution, period.to);

  for (let j = indexAt(execution, period.from); j < end; j += 1) {
    const t = execution.time[j];

    /* 1. The open, on whatever was already held. */
    if (positions.length > 0) {
      manage(j, 0, t);
      flush();
    }

    /* 2. A delayed fill due at this open. */
    if (waiting && j >= waiting.at) {
      positions = [...fillLate(waiting.positions, j), ...positions];
      rekey(setups, waiting.positions[0].openedAt, positions[0]);
      waiting = null;
    }

    /* 3. An entry decided at this open, on bars that have closed by now. */
    let bars = seenBars < 0 ? indexAt(signal, t - step + 1) : seenBars;
    while (bars < signal.length && signal.time[bars] + step <= t) bars += 1;
    if (bars !== seenBars) {
      if (lastRefusal) refused[lastRefusal] = (refused[lastRefusal] ?? 0) + 1;
      lastRefusal = null;
      seenBars = bars;
      history = candles(signal, bars - HISTORY_BARS, bars);
      ready = true;
    }
    // With equity running, the day-stopping limits are read every bar, as the
    // desk's tick reads them, and not only when there is a setup to judge.
    if ((ready || !fixed) && !waiting) {
      const quote = quoteAt(j, 0, t);
      // The real spread, even where it is not paid: the limit still reads it.
      const spread = spreadPoints(symbol, 0, spreadAt(j));
      const marked = fixed
        ? account
        : {
            ...account,
            balance: account.balance + realized,
            equity: account.equity + realized + positions.reduce((s, p) => s + unrealizedPnl(p), 0),
          };
      const decided = generateSignals({
        accounts: [marked],
        strategies,
        positions,
        // The day-stopping limits read the whole history. With them off, the
        // furthest any gate looks back is an hour.
        closedTrades: fixed ? (closed = closed.filter((c) => t - Date.parse(c.openedAt) < RECENT_MS)) : closed,
        defaults,
        overrides: input.overrides,
        prices: { [symbol]: execution.mid[0][j] },
        spreads: { [symbol]: spread },
        activeStrategyId: input.strategy.id,
        selectedAccountId: account.id,
        now: t,
        providers: input.providers,
        operatorId: input.operatorId,
        approvals: RESEARCH,
        feed: "live",
        quotes: { [symbol]: { bid: quote.bid, ask: quote.ask, quotedAt: t, tradeable: true } },
        assume,
        candles: {
          [candleKey(symbol, signal.timeframe)]: {
            symbol,
            timeframe: signal.timeframe,
            mode: "live",
            source: `${signal.source} (historical)`,
            fetchedAt: t,
            candles: history,
          },
        },
        parameters: input.parameters,
      });

      if (decided.halt) {
        halt = { at: t, reason: decided.halt.reason };
      } else if (decided.opened.length > 0) {
        ready = false;
        lastRefusal = null;
        const orders = decided.opened;
        const [p] = orders;
        const lots = orders.reduce((s, q) => s + q.lots, 0);
        setups.set(p.openedAt, {
          strategyId: input.strategy.id,
          direction: p.direction,
          openedAt: t,
          closedAt: t,
          entry: p.entryPrice,
          lots,
          pnl: 0,
          r: 0,
          spreadPips: spread / 10,
          spreadCost: 0,
          slippageCost: 0,
          exits: [],
          decision: decided.decisions[decided.decisions.length - 1],
          risk:
            p.stopLoss === null ? 0 : (Math.abs(p.entryPrice - p.stopLoss) / pipSize) * p.pipValue * lots,
        });
        if (model.delayBars > 0) waiting = { at: j + model.delayBars, positions: orders };
        else positions = [...orders, ...positions];
      } else {
        const reason = decided.decisions[decided.decisions.length - 1]?.reason ?? null;
        lastRefusal = reason;
        // Sessions open on the hour, which is also a signal-bar boundary, so only
        // a custom window can open part-way through a bar.
        const settled =
          reason === "outside-session"
            ? !input.strategy.customWindow.enabled
            : reason !== null && SETTLED.has(reason);
        if (settled) ready = false;
      }
    }

    /* 4. The rest of the bar, for exits only. */
    if (positions.length > 0) {
      // Adverse is a long's low and a short's high.
      const first = model.path === "adverse-first" ? 2 : 1;
      manage(j, first, t + barMs / 4, true);
      manage(j, 3 - first, t + barMs / 2, true);
      manage(j, 3, t + barMs - 1);
      flush();
    }
    if (halt) break;
  }
  if (lastRefusal) refused[lastRefusal] = (refused[lastRefusal] ?? 0) + 1;

  return { trades, openAtEnd: setups.size, halt, refused };
}

/** A delayed setup is filed under the moment it filled. */
function rekey<T extends Trade>(setups: Map<string, T>, from: string, filled: SimulatedPosition) {
  const s = setups.get(from);
  if (!s) return;
  setups.delete(from);
  setups.set(filled.openedAt, { ...s, openedAt: Date.parse(filled.openedAt), entry: filled.entryPrice });
}
