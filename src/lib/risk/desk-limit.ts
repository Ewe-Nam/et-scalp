import type { SimulatedPosition } from "../types";

/**
 * The most positions the whole desk may hold on a symbol, over every account.
 *
 * Fixed in code, not a setting: account limits can be edited, and each account
 * only counts its own. This applies on top of them and cannot be raised by one.
 */
const DESK_POSITION_LIMIT: Readonly<Record<string, number>> = { XAUUSD: 6 };

/**
 * Would `adding` more positions on this symbol take the desk past its limit?
 *
 * Every position counts, waiting orders included, whatever its account. A
 * partly closed position still counts as one.
 */
export function overDeskLimit(
  positions: readonly Pick<SimulatedPosition, "symbol">[],
  symbol: string,
  adding: number,
): boolean {
  if (!Object.hasOwn(DESK_POSITION_LIMIT, symbol)) return false;
  const held = positions.filter((p) => p.symbol === symbol).length;
  // Written this way round so a count that is not a number is refused.
  return !(held + adding <= DESK_POSITION_LIMIT[symbol]);
}
