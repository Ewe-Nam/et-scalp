/**
 * Observed simulated activity for one account.
 *
 * The frequency and holding-time rules in ./engine.ts used to check only what
 * the operator had *configured*. A configured cap says nothing about what the
 * desk actually did, so this module summarises the account's real simulated
 * behaviour and the engine compares the rules against that as well.
 *
 * Everything measured here is simulated paper activity. No order in this build
 * reaches a broker, so these counts describe the simulation only.
 */

import { positionExposure } from "../metrics";
import type { BrokerAccount, ClosedTrade, SimulatedPosition } from "../types";

export interface ActivityStats {
  /** Window used to sample holding times, in hours. */
  lookbackHours: number;
  /** Simulated entries opened in the rolling hour. */
  tradesLastHour: number;
  /** Simulated entries opened in the rolling minute. */
  ordersLastMinute: number;
  /** Holding durations (seconds) of closed trades in the lookback window, ascending. */
  holdSeconds: number[];
  /** Shortest observed holding time, or null when nothing closed in the window. */
  shortestHoldSeconds: number | null;
  /** Open simulated positions, excluding pending orders. */
  openPositions: number;
  /** Committed margin across open positions, as a percentage of equity. */
  exposurePct: number;
  /** True when the window holds no closed trade and no open position. */
  idle: boolean;
}

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const ms = (iso: string) => new Date(iso).getTime();

/** How many sampled holding times fall below `seconds`. */
export function holdsBelow(stats: ActivityStats, seconds: number): number {
  return stats.holdSeconds.filter((s) => s < seconds).length;
}

export function computeActivity(
  account: BrokerAccount | undefined,
  positions: SimulatedPosition[],
  closed: ClosedTrade[],
  now: number,
  lookbackHours = 24,
): ActivityStats {
  const windowStart = now - lookbackHours * HOUR_MS;

  const mine = positions.filter((p) => !account || p.accountId === account.id);
  const open = mine.filter((p) => p.status !== "Pending");
  const myClosed = closed.filter((t) => !account || t.accountId === account.id);

  const sampled = myClosed.filter((t) => ms(t.closedAt) >= windowStart);
  const holdSeconds = sampled
    .map((t) => Math.max(0, (ms(t.closedAt) - ms(t.openedAt)) / 1000))
    .sort((a, b) => a - b);

  // An "entry" is one simulated order that opened a position, whether it is
  // still open or has since closed.
  const entryTimes = [
    ...myClosed.map((t) => ms(t.openedAt)),
    ...mine.map((p) => ms(p.openedAt)),
  ];

  const tradesLastHour = entryTimes.filter((t) => t > now - HOUR_MS && t <= now).length;
  const ordersLastMinute = entryTimes.filter((t) => t > now - MINUTE_MS && t <= now).length;

  const equity = account?.equity ?? 0;
  const leverage = account?.leverage ?? 1;
  const committed = open.reduce((s, p) => s + positionExposure(p, leverage), 0);

  return {
    lookbackHours,
    tradesLastHour,
    ordersLastMinute,
    holdSeconds,
    shortestHoldSeconds: holdSeconds.length ? holdSeconds[0] : null,
    openPositions: open.length,
    exposurePct: equity > 0 ? (committed / equity) * 100 : 0,
    idle: holdSeconds.length === 0 && open.length === 0,
  };
}

/** Compact "14 in the last hour" style phrase used in rule evidence lines. */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
