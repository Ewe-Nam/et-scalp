/**
 * Candle series with a known answer. **Not production code.**
 *
 * Imported only by `*.test.ts`. Every bar is written out by a fixed recipe,
 * with no randomness, so a test that expects an entry is asserting the rule
 * against bars anyone can work through by hand.
 */

import type { Candle, StrategyProfile, Timeframe } from "../types";
import { candleKey, TIMEFRAME_MS, type CandleBook, type CandleSeries } from "./market-data";

/**
 * - `pullback`: a rising market, a clear leg up, a shallow retracement, and a
 *   bar that closes back above the one before it. Momentum-pullback buys.
 * - `spike`: a flat market, then one bar far above it. Breakout buys the
 *   range break; mean-reversion *sells* the same bar.
 * - `retest`: the same break, a return to the level, and a bar up from it.
 *   Breakout buys.
 * - `flat`: nothing happens. No rule trades it.
 */
export type Shape = "pullback" | "spike" | "retest" | "flat";

/** Close-to-close moves, in units, after 160 bars of background. */
const ENDING: Record<Shape, { rising: boolean; moves: number[] }> = {
  pullback: { rising: true, moves: [1, 1, 1, 1, 1, 1, 1, 1, -0.9, -0.9, -0.9, 1.3] },
  spike: { rising: false, moves: [3] },
  retest: { rising: false, moves: [3, -1.1, -1, 0.5] },
  flat: { rising: false, moves: [] },
};

const BACKGROUND = 160;

export interface SeriesOptions {
  symbol?: string;
  timeframe?: Timeframe;
  /** The newest bar is the last one to have closed by this moment. */
  now: number;
  /** Where the newest bar closes. */
  price?: number;
  /** Turn the series upside down, so a buy becomes a sell. */
  side?: "long" | "short";
  mode?: CandleSeries["mode"];
}

export function series(shape: Shape, o: SeriesOptions): CandleSeries {
  const { symbol = "XAUUSD", timeframe = "5m", price = 3750, side = "long" } = o;
  const step = TIMEFRAME_MS[timeframe];
  const unit = price * 0.0004;
  const { rising, moves } = ENDING[shape];

  const background = Array.from({ length: BACKGROUND }, (_, i) =>
    i % 2 === 0 ? 0.5 : rising ? -0.3 : -0.5,
  );
  const deltas: number[] = [...background, ...moves];

  const closes: number[] = [0];
  for (const d of deltas) closes.push(closes[closes.length - 1] + d);
  const end = closes[closes.length - 1];
  const flip = side === "long" ? 1 : -1;
  const at = (v: number) => price + flip * (v - end) * unit;

  const lastOpen = Math.floor(o.now / step) * step - step;
  const candles: Candle[] = deltas.map((_, i) => {
    const open = at(closes[i]);
    const close = at(closes[i + 1]);
    return {
      time: lastOpen - (deltas.length - 1 - i) * step,
      open,
      close,
      high: Math.max(open, close) + 0.2 * unit,
      low: Math.min(open, close) - 0.2 * unit,
      volume: 100,
      complete: true,
    };
  });

  return {
    symbol,
    timeframe,
    mode: o.mode ?? "simulated",
    source: "fixture",
    fetchedAt: o.now,
    candles,
  };
}

export function book(...all: CandleSeries[]): CandleBook {
  return Object.fromEntries(all.map((s) => [candleKey(s.symbol, s.timeframe), s]));
}

/** A complete configuration with every optional restriction off. */
export const OPEN_CONFIG: Omit<StrategyProfile, "id" | "name" | "accountIds" | "updatedAt"> = {
  preset: "Custom",
  kind: "momentum-pullback",
  symbols: ["XAUUSD"],
  direction: "both",
  timeframe: "5m",
  // Both, so suites on a morning or an evening clock are inside hours.
  sessions: ["London", "New York"],
  customWindow: { enabled: false, start: "08:00", end: "17:00" },
  trendFilter: false,
  volatilityFilter: false,
  spreadLimitPoints: 0,
  cooldownSeconds: 0,
  newsBlackout: false,
  entrySensitivity: 10,
};
