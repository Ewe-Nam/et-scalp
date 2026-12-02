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

export interface AccountMetrics {
  realizedPnl: number;
  unrealizedPnl: number;
  netPnl: number;
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  avgWin: number;
  avgLoss: number;
  profitFactor: number | null;
  maxDrawdown: number;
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

export function computeMetrics(
  account: BrokerAccount | undefined,
  positions: SimulatedPosition[],
  closed: ClosedTrade[],
  rules: RiskRuleSet,
  now: number,
): AccountMetrics {
  const open = positions.filter((p) => p.status !== "Pending");
  const pending = positions.filter((p) => p.status === "Pending");
  const today = closed.filter((t) => now - new Date(t.closedAt).getTime() <= DAY_MS);

  const realizedPnl = today.reduce((s, t) => s + t.pnl, 0);
  const unreal = open.reduce((s, p) => s + unrealizedPnl(p), 0);

  const wins = today.filter((t) => t.pnl > 0);
  const losses = today.filter((t) => t.pnl <= 0);
  const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));

  // Equity curve drawdown across the full closed-trade history for this account.
  const ordered = [...closed].sort((a, b) => a.closedAt.localeCompare(b.closedAt));
  let equity = 0;
  let peak = 0;
  let maxDd = 0;
  ordered.forEach((t) => {
    equity += t.pnl;
    peak = Math.max(peak, equity);
    maxDd = Math.max(maxDd, peak - equity);
  });

  let consecutive = 0;
  for (const t of [...today].sort((a, b) => b.closedAt.localeCompare(a.closedAt))) {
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
    trades: today.length,
    wins: wins.length,
    losses: losses.length,
    winRate: today.length ? (wins.length / today.length) * 100 : 0,
    avgWin: wins.length ? grossWin / wins.length : 0,
    avgLoss: losses.length ? -grossLoss / losses.length : 0,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
    maxDrawdown: maxDd,
    maxDrawdownPct: equityBase > 0 ? (maxDd / equityBase) * 100 : 0,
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

/** Per-day rollup used by the History page. */
export function dailySummaries(closed: ClosedTrade[], accountId: string): DailySummary[] {
  const byDay = new Map<string, ClosedTrade[]>();
  closed.forEach((t) => {
    const day = t.closedAt.slice(0, 10);
    const list = byDay.get(day);
    if (list) list.push(t);
    else byDay.set(day, [t]);
  });

  const days = [...byDay.keys()].sort();
  let equity = 0;
  let peak = 0;
  return days.map((date) => {
    const trades = byDay.get(date) ?? [];
    const pnl = trades.reduce((s, t) => s + t.pnl, 0);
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
  drawdown: number;
}

export function equityCurve(closed: ClosedTrade[]): EquityPoint[] {
  const ordered = [...closed].sort((a, b) => a.closedAt.localeCompare(b.closedAt));
  let equity = 0;
  let peak = 0;
  return ordered.map((t) => {
    equity += t.pnl;
    peak = Math.max(peak, equity);
    return { time: new Date(t.closedAt).getTime(), equity, drawdown: equity - peak };
  });
}

export function toCsv(rows: ClosedTrade[], accountLabel: (id: string) => string): string {
  const header = [
    "ticket",
    "account",
    "symbol",
    "direction",
    "lots",
    "entry",
    "exit",
    "opened_at",
    "closed_at",
    "pnl",
    "r_multiple",
    "exit_reason",
    "data_mode",
  ];
  const lines = rows.map((t) =>
    [
      t.ticket,
      accountLabel(t.accountId),
      t.symbol,
      t.direction,
      t.lots,
      t.entryPrice,
      t.exitPrice,
      t.openedAt,
      t.closedAt,
      t.pnl.toFixed(2),
      t.rMultiple.toFixed(2),
      t.exitReason,
      "SIMULATED",
    ]
      .map((v) => {
        const s = String(v);
        return s.includes(",") || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
      })
      .join(","),
  );
  return [header.join(","), ...lines].join("\n");
}
