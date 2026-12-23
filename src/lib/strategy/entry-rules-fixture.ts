import type { Candle } from "../types";
import type { EntryRule } from "./entry-rules";

/**
 * Test only: one-line stand-ins under the old type names, for suites about the
 * controls around an entry, which need something to ask for one. They are not
 * the retired strategies.
 */
const range = (b: Candle) => b.high - b.low;
const up = (b: Candle) => b.close > b.open;

const rule = (test: (last: Candle, before: Candle, big: boolean) => boolean): EntryRule => ({
  bars: 21,
  match(bars, sensitivity) {
    const [before, last] = bars.slice(-2);
    const usual = bars.slice(-15, -1).reduce((sum, b) => sum + range(b), 0) / 14;
    const expansion = range(last) / usual;
    const match = test(last, before, expansion >= 5.5 - 0.35 * sensitivity);
    return { match, conditions: { expansion, match } };
  },
});

export const ENTRY_RULES: Readonly<Record<string, EntryRule>> = {
  /** An ordinary bar up through the bar before it. */
  "momentum-pullback": rule((last, before, big) => !big && up(last) && last.close > before.high),
  /** Buys an outsized bar down, sells an outsized bar up. */
  "mean-reversion": rule((last, _before, big) => big && !up(last)),
  /** Buys an outsized bar up, sells an outsized bar down. */
  breakout: rule((last, _before, big) => big && up(last)),
};
