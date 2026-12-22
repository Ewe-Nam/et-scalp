/**
 * The candles a strategy may look at, and the checks they pass first.
 *
 * Pure: no fetch, no clock of its own, no storage. The Durable Object loads
 * series outside its critical section (`src/lib/quotes/candles.ts`) and hands
 * them in; this file decides whether a series is fit to base an entry on.
 *
 * Every failure is a named refusal. There is deliberately no path that
 * repairs, pads or substitutes a bar: a gap is reported as a gap, and a desk
 * with no candle source takes no entries.
 *
 * Paper-trading-only. Nothing here places an order.
 */

import type { FeedStatus } from "../quotes/types";
import type { Candle, Timeframe } from "../types";

export const TIMEFRAME_MS: Readonly<Record<Timeframe, number>> = {
  "1m": 60_000,
  "5m": 300_000,
  "15m": 900_000,
};

/**
 * How long after a bar should have closed before its absence means stale.
 *
 * A data tolerance, not a trading threshold. It covers the provider
 * publishing the bar and one refresh of the loader's cache.
 */
export const CANDLE_GRACE_MS = 60_000;

export interface CandleSeries {
  symbol: string;
  timeframe: Timeframe;
  /**
   * What these bars are. `live` is a venue's published history; `simulated`
   * is invented. Never inferred from the prices, and compared with the feed's
   * own status so modelled bars cannot stand in for market data.
   */
  mode: "live" | "simulated";
  /** Who published them, for the journal. */
  source: string;
  fetchedAt: number;
  candles: Candle[];
  /** Rows the publisher sent that could not be read, and are not in `candles`. */
  malformed?: number;
}

/** Series by `candleKey`. A missing key means "not available", never "flat". */
export type CandleBook = Readonly<Record<string, CandleSeries>>;

export const candleKey = (symbol: string, timeframe: Timeframe): string =>
  `${symbol}|${timeframe}`;

export type CandleRefusal =
  | "candles-unavailable"
  /** Simulated bars offered to a live desk, or the reverse. */
  | "candle-source-mismatch"
  | "candles-malformed"
  | "candles-insufficient"
  | "candles-stale"
  /** The two newest completed bars are not adjacent. */
  | "candle-gap";

export type CandleCheck =
  | {
      ok: true;
      /** Completed bars only, oldest first. */
      bars: Candle[];
      /** When the newest completed bar closed. */
      closedAt: number;
      /** Missing intervals across the series. Reported, not filled in. */
      gaps: number;
    }
  | { ok: false; reason: CandleRefusal; closedAt: number | null };

function sane(c: Candle, step: number): boolean {
  return (
    [c.time, c.open, c.high, c.low, c.close].every(Number.isFinite) &&
    c.low > 0 &&
    c.high >= Math.max(c.open, c.close) &&
    c.low <= Math.min(c.open, c.close) &&
    c.time % step === 0
  );
}

/**
 * Is this series fit to decide an entry on, right now?
 *
 * The forming bar is dropped rather than read: its high, low and close still
 * move, so a decision on it would differ from one tick to the next on what is
 * nominally the same bar. A bar counts as completed only if the provider said
 * so *and* its interval has elapsed.
 */
export function checkSeries(
  series: CandleSeries | undefined,
  want: { symbol: string; timeframe: Timeframe; feed: FeedStatus; minBars: number; now: number },
): CandleCheck {
  const no = (reason: CandleRefusal, closedAt: number | null = null): CandleCheck => ({
    ok: false,
    reason,
    closedAt,
  });

  if (!series || !Array.isArray(series.candles)) return no("candles-unavailable");
  // Filed under one key and describing another: not evidence about either.
  if (series.symbol !== want.symbol || series.timeframe !== want.timeframe) {
    return no("candles-malformed");
  }
  if (series.mode !== want.feed) return no("candle-source-mismatch");
  if (series.malformed) return no("candles-malformed");

  const step = TIMEFRAME_MS[want.timeframe];
  const bars = series.candles.filter(
    (c) => c.complete === true && c.time + step <= want.now,
  );
  if (bars.length === 0) return no("candles-insufficient");

  let gaps = 0;
  for (let i = 0; i < bars.length; i += 1) {
    if (!sane(bars[i], step)) return no("candles-malformed");
    if (i === 0) continue;
    const delta = bars[i].time - bars[i - 1].time;
    if (delta <= 0) return no("candles-malformed");
    gaps += delta / step - 1;
  }

  const closedAt = bars[bars.length - 1].time + step;
  // One interval after the newest bar closed, the next one should exist.
  if (want.now - closedAt > step + CANDLE_GRACE_MS) return no("candles-stale", closedAt);
  if (bars.length < want.minBars) return no("candles-insufficient", closedAt);
  // Triggers compare the newest bar with the one before it. Older gaps are
  // ordinary — weekends, daily breaks, and OANDA omitting tickless bars.
  if (bars[bars.length - 1].time - bars[bars.length - 2].time !== step) {
    return no("candle-gap", closedAt);
  }

  return { ok: true, bars, closedAt, gaps };
}

/**
 * Group completed bars into a higher timeframe, aligned to the epoch.
 *
 * Built from the bars in hand, so the trend filter needs no second request and
 * cannot disagree with the series it qualifies. The newest group is dropped
 * unless its interval has closed; the oldest is dropped because the series may
 * begin part-way through it.
 */
export function aggregate(bars: readonly Candle[], step: number, factor: number): Candle[] {
  const span = step * factor;
  const out: Candle[] = [];
  for (const b of bars) {
    const time = Math.floor(b.time / span) * span;
    const last = out[out.length - 1];
    if (last && last.time === time) {
      last.high = Math.max(last.high, b.high);
      last.low = Math.min(last.low, b.low);
      last.close = b.close;
      last.volume += b.volume;
    } else {
      out.push({ ...b, time });
    }
  }
  const closedAt = bars.length ? bars[bars.length - 1].time + step : 0;
  const newest = out[out.length - 1];
  if (newest && newest.time + span > closedAt) out.pop();
  if (bars.length && bars[0].time % span !== 0) out.shift();
  return out;
}
