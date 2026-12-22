/**
 * What counts as a position size, asked the same way by the desk and by the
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
