import type { Candle } from "../types";
import type { Conditions } from "./rules";

export interface EntryRule {
  /** Completed bars it reads. */
  bars: number;
  /** Written for a buy. A sell is the same rule on the mirrored bars. */
  match(bars: readonly Candle[], sensitivity: number): { match: boolean; conditions: Conditions };
}

/**
 * The built-in entry rules, by strategy type. There are none: the first three
 * were retired in Master 05 and their code removed.
 *
 * Being listed here is not permission to trade. `approvals.ts` decides that.
 */
export const ENTRY_RULES: Readonly<Record<string, EntryRule>> = {};
