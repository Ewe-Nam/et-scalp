import type { SimulatedPosition } from "../types";

/**
 * What counts as a position size, and as a protective stop, asked the same way by the desk and by the
 * edit dialog. The desk's answer is the one that decides.
 *
 * Only the smallest size and "is it a number" are checked. Maximums and lot
 * steps are each broker's own, and nothing here knows them yet.
 */
export const MIN_POSITION_LOTS = 0.01;

export type PositionSizeProblem = "missing" | "not-a-number" | "not-finite" | "below-minimum";

/** Why `size` cannot be a position size, or null when it can. Converts nothing. */
export function positionSizeProblem(size: unknown): PositionSizeProblem | null {
  if (size === undefined || size === null || size === "") return "missing";
  if (typeof size !== "number") return "not-a-number";
  if (!Number.isFinite(size)) return "not-finite";
  return size < MIN_POSITION_LOTS ? "below-minimum" : null;
}

export type StopLossProblem = "missing" | "not-a-number" | "not-finite" | "not-positive" | "wrong-side";

/**
 * Why `stop` cannot protect this position, or null when it can. Converts nothing.
 *
 * There is no way to ask for "no stop": a position that has one keeps it until
 * a valid one replaces it or the position is closed. An order that has not
 * filled is measured from the price it waits for.
 */
export function stopLossProblem(
  stop: unknown,
  position: Pick<SimulatedPosition, "direction" | "status" | "entryPrice" | "currentPrice">,
): StopLossProblem | null {
  if (stop === undefined || stop === null || stop === "") return "missing";
  if (typeof stop !== "number") return "not-a-number";
  if (!Number.isFinite(stop)) return "not-finite";
  if (stop <= 0) return "not-positive";
  const from = position.status === "Pending" ? position.entryPrice : position.currentPrice;
  // Asked as "is it on the losing side", so an unreadable price refuses.
  return (position.direction === "long" ? stop < from : stop > from) ? null : "wrong-side";
}
