import { symbolMeta } from "./mock/symbols";
import type {
  BrokerAccount,
  ClosedTrade,
  DailySummary,
  RiskRuleSet,
  SimulatedPosition,
} from "./types";

/** Unrealized P&L of a simulated position, in account currency. */
export function unrealizedPnl(p: SimulatedPosition): number {
  if (p.status === "Pending") return 0;
  const dir = p.direction === "long" ? 1 : -1;
  const pips = ((p.currentPrice - p.entryPrice) / p.pipSize) * dir;
  return pips * p.pipValue * p.lots;
}

/**
 * Margin committed by a simulated position, in account currency.
 *
 *   margin = lots x contract size x price / leverage
 *
 * This is what the "maximum account exposure" limit caps, expressed as a
 * percentage of equity.
 */
export function positionExposure(p: SimulatedPosition, leverage: number): number {
  if (p.status === "Pending") return 0;
  const notional = p.lots * symbolMeta(p.symbol).contractSize * p.currentPrice;
  return Math.abs(notional) / Math.max(1, leverage);
}

const cents = (v: number) => Number(v.toFixed(2));

type PositionRef = Pick<SimulatedPosition, "accountId" | "symbol" | "ticket" | "openedAt">;

const openingKey = (x: PositionRef) => `${x.accountId}|${x.symbol}|${x.ticket}|${x.openedAt}`;

/**
 * Names the position behind a record, the same for every part it closed in.
 *
 * By id. Parts closed before Master 27 carry none, so they go by what they
 * share with the position: account, symbol, ticket and opening time.
 */
function positionKeys(positions: SimulatedPosition[], closed: ClosedTrade[]) {
  const ids = new Map<string, string>();
  for (const p of positions) ids.set(openingKey(p), p.id);
  for (const t of closed) if (t.positionId) ids.set(openingKey(t), t.positionId);
  const named = (id: string, accountId: string) => `${accountId}#${id}`;
  return {
    position: (p: SimulatedPosition) => named(p.id, p.accountId),
    trade: (t: ClosedTrade) => {
      const id = t.positionId ?? ids.get(openingKey(t));
      return id ? named(id, t.accountId) : openingKey(t);
    },
  };
}

/** When each position opened, once per position however many parts it closed in. */
export function openingTimes(positions: SimulatedPosition[], closed: ClosedTrade[]): number[] {
  const keys = positionKeys(positions, closed);
  const opened = new Map<string, number>();
  for (const t of closed) opened.set(keys.trade(t), Date.parse(t.openedAt));
  for (const p of positions) opened.set(keys.position(p), Date.parse(p.openedAt));
  return [...opened.values()];
}

/** A position that has closed completely, with every part of it added up. */
export interface CompletedTrade {
  accountId: string;
  symbol: string;
  strategyId: string;
  openedAt: string;
  /** When the last part closed. */
  closedAt: string;
  pnl: number;
  /** `pnl` over what the position risked when it opened. Null without a stop. */
  r: number | null;
  /** The executions behind it, in the order given. */
  parts: ClosedTrade[];
}

/**
 * Closed executions put back together as trades.
 *
 * A position with anything still open is not a completed trade and is left out,
 * so `positions` must hold whatever the executions' accounts still have open.
 */
export function completedTrades(closed: ClosedTrade[], positions: SimulatedPosition[]): CompletedTrade[] {
  const keys = positionKeys(positions, closed);
  const open = new Set(positions.map(keys.position));
  const groups = new Map<string, ClosedTrade[]>();
  for (const t of closed) {
    const key = keys.trade(t);
    if (open.has(key)) continue;
    const parts = groups.get(key);
    if (parts) parts.push(t);
    else groups.set(key, [t]);
  }

  return [...groups.values()].map((parts) => {
    const last = parts.reduce((a, b) => (b.closedAt > a.closedAt ? b : a));
    const pnl = cents(parts.reduce((s, t) => s + t.pnl, 0));
    return {
      accountId: last.accountId,
      symbol: last.symbol,
      strategyId: last.strategyId,
      openedAt: last.openedAt,
      closedAt: last.closedAt,
      pnl,
      r: positionR(parts, pnl),
      parts,
    };
  });
}

function positionR(parts: ClosedTrade[], pnl: number): number | null {
  const recorded = parts.find((t) => t.initialRisk !== undefined);
  if (recorded) return recorded.initialRisk ? pnl / recorded.initialRisk : null;
  // Before Master 27 each part kept only its own R. Weighted by size they add up
  // to the same thing.
  const lots = parts.reduce((s, t) => s + t.lots, 0);
  return lots > 0 ? parts.reduce((s, t) => s + t.rMultiple * t.lots, 0) / lots : null;
}

export interface AccountMetrics {
  realizedPnl: number;
  unrealizedPnl: number;
  netPnl: number;
  /** Positions fully closed today, UTC. `realizedPnl` also holds parts of ones still open. */
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  /** Mean result of a completed trade. */
  expectancy: number;
  avgWin: number;
  avgLoss: number;
  profitFactor: number | null;
  /** Largest fall in closed equity from its highest point so far. */
  maxDrawdown: number;
  /** Largest such fall as a percentage of the peak it fell from. */
  maxDrawdownPct: number;
  dailyLossUsed: number;
  dailyLossRemaining: number;
  openExposure: number;
  openExposurePct: number;
  openPositions: number;
  pendingOrders: number;
  consecutiveLosses: number;
  avgSpreadPoints: number;
  maxSlippagePoints: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 00:00 UTC of the day holding `now`, where the daily loss starts again.
 *
 * On epoch milliseconds, whose days are UTC days, so no machine's timezone can
 * move it. Decided in docs/RISK-POLICY-DECISIONS.md, D1.
 */
export const utcDayStart = (now: number): number => Math.floor(now / DAY_MS) * DAY_MS;

export function computeMetrics(
  account: BrokerAccount | undefined,
  positions: SimulatedPosition[],
  closed: ClosedTrade[],
  rules: RiskRuleSet,
  now: number,
): AccountMetrics {
  const open = positions.filter((p) => p.status !== "Pending");
  const pending = positions.filter((p) => p.status === "Pending");
  // Money counts on the day it was realised, part by part.
  const dayStart = utcDayStart(now);
  const today = closed.filter((t) => Date.parse(t.closedAt) >= dayStart);
  // Trades count once, on the day the last part closed.
  const completed = completedTrades(closed, positions);
  const done = completed.filter((t) => Date.parse(t.closedAt) >= dayStart);

  const realizedPnl = today.reduce((s, t) => s + t.pnl, 0);
  const unreal = open.reduce((s, p) => s + unrealizedPnl(p), 0);

  const wins = done.filter((t) => t.pnl > 0);
  const losses = done.filter((t) => t.pnl <= 0);
  const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));

  // Closed equity over the whole history. What the account started with is its
  // balance less everything it has realised since.
  const start = (account?.balance ?? 0) - closed.reduce((s, t) => s + t.pnl, 0);
  const curve = equityCurve(closed, start);

  // Still the last 24 hours, not the UTC day: resetting the streak at midnight
  // is an open question in docs/RISK-POLICY-DECISIONS.md, not decided by D1.
  const recent = completed.filter((t) => now - Date.parse(t.closedAt) <= DAY_MS);
  let consecutive = 0;
  for (const t of recent.sort((a, b) => b.closedAt.localeCompare(a.closedAt))) {
    if (t.pnl <= 0) consecutive++;
    else break;
  }

  const exposure = open.reduce((s, p) => s + positionExposure(p, account?.leverage ?? 100), 0);
  const equityBase = account?.equity ?? 0;
  const dailyLossUsed = Math.max(0, -(realizedPnl + Math.min(0, unreal)));

  return {
    realizedPnl,
    unrealizedPnl: unreal,
    netPnl: realizedPnl + unreal,
    trades: done.length,
    wins: wins.length,
    losses: losses.length,
    winRate: done.length ? (wins.length / done.length) * 100 : 0,
    expectancy: done.length ? (grossWin - grossLoss) / done.length : 0,
    avgWin: wins.length ? grossWin / wins.length : 0,
    avgLoss: losses.length ? -grossLoss / losses.length : 0,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    maxDrawdown: curve.reduce((m, p) => Math.max(m, -p.drawdown), 0),
    maxDrawdownPct: account ? curve.reduce((m, p) => Math.max(m, p.drawdownPct), 0) : 0,
    dailyLossUsed,
    dailyLossRemaining: Math.max(0, rules.dailyLossLimit - dailyLossUsed),
    openExposure: exposure,
    openExposurePct: equityBase > 0 ? (exposure / equityBase) * 100 : 0,
    openPositions: open.length,
    pendingOrders: pending.length,
    consecutiveLosses: consecutive,
    avgSpreadPoints: open.length
      ? Math.round(open.reduce((s, p) => s + p.spreadPoints, 0) / open.length)
      : 0,
    maxSlippagePoints: open.length ? Math.max(...open.map((p) => p.slippagePoints)) : 0,
  };
}

/**
 * Per-day rollup used by the History page. P&L falls on the day each part
 * closed; `completed` trades count on the day their last part did.
 */
export function dailySummaries(
  closed: ClosedTrade[],
  completed: CompletedTrade[],
  accountId: string,
): DailySummary[] {
  const dayOf = (t: { closedAt: string }) => t.closedAt.slice(0, 10);
  const days = [...new Set([...closed, ...completed].map(dayOf))].sort();
  let equity = 0;
  let peak = 0;
  return days.map((date) => {
    const trades = completed.filter((t) => dayOf(t) === date);
    const pnl = closed.filter((t) => dayOf(t) === date).reduce((s, t) => s + t.pnl, 0);
    equity += pnl;
    peak = Math.max(peak, equity);
    return {
      date,
      accountId,
      trades: trades.length,
      wins: trades.filter((t) => t.pnl > 0).length,
      losses: trades.filter((t) => t.pnl <= 0).length,
      pnl,
      drawdown: peak - equity,
    };
  });
}

export interface EquityPoint {
  time: number;
  equity: number;
  /** Highest equity so far, the start included. Moves only on a new high. */
  peak: number;
  /** Equity less the peak: zero or below. */
  drawdown: number;
  /** The same fall as a positive percentage of the peak. */
  drawdownPct: number;
}

/** Equity after each closing, from `start`. From 0 it is cumulative P&L, and has no percentage. */
export function equityCurve(closed: ClosedTrade[], start = 0): EquityPoint[] {
  const ordered = [...closed].sort((a, b) => a.closedAt.localeCompare(b.closedAt));
  let equity = start;
  let peak = start;
  return ordered.map((t) => {
    equity = cents(equity + t.pnl);
    peak = Math.max(peak, equity);
    const drawdown = equity - peak;
    return {
      time: new Date(t.closedAt).getTime(),
      equity,
      peak,
      drawdown,
      // Nothing left to fall from is a total loss, not a missing figure.
      drawdownPct: drawdown === 0 ? 0 : peak > 0 ? (-drawdown / peak) * 100 : 100,
    };
  });
}
