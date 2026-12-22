/**
 * Which figures rest on a price that is no longer current.
 *
 * A position with no usable quote keeps its last valid mark, so equity, open
 * P&L, exposure and the daily loss still count it at that value. That is the
 * best figure there is, but it is not a current one, and it has to say so.
 */

import type { SimulatedPosition } from "./types";

/** How long a freeze lasts before the journal mentions it. Short gaps are common. */
export const UNMANAGED_NOTICE_MS = 60_000;

export interface FrozenValuation {
  /** Symbols held at their last valid price, sorted. */
  symbols: string[];
  /** Open positions affected. */
  positions: number;
  /** When the oldest of those prices was made, epoch ms. */
  since: number;
}

/** Null when every open position is valued at a current price. */
export function frozenValuation(
  positions: readonly SimulatedPosition[],
  accountId?: string,
): FrozenValuation | null {
  const frozen = positions.filter(
    (p) => p.unmanaged && p.status !== "Pending" && (accountId === undefined || p.accountId === accountId),
  );
  if (frozen.length === 0) return null;
  return {
    symbols: [...new Set(frozen.map((p) => p.symbol))].sort(),
    positions: frozen.length,
    since: Math.min(...frozen.map((p) => p.unmanaged!.since)),
  };
}

/** For a journal line whose numbers used a frozen mark. Nothing when none did. */
export function frozenDetails(
  positions: readonly SimulatedPosition[],
  accountId: string,
): Record<string, string> {
  const f = frozenValuation(positions, accountId);
  return f
    ? {
        "valuation.lastKnown": f.symbols.join(", "),
        "valuation.since": new Date(f.since).toISOString(),
      }
    : {};
}
