/**
 * Genuine historical candles from a file, validated or refused.
 *
 * Offline only: nothing in the app imports this folder. The file's identity is
 * its SHA-256, recorded with every result, so a result names the exact bytes
 * it came from.
 *
 * Strict on purpose. A malformed row rejects the file with its line number
 * rather than being dropped, because a silently missing bar changes every
 * indicator after it. Bars the publisher marked unfinished are excluded and
 * counted. Gaps are counted and never filled.
 */

import type { Candle, Timeframe } from "../types";
import { TIMEFRAME_MS } from "../strategy/market-data";

const MID = ["time", "volume", "complete", "open", "high", "low", "close"];
const SIDES = [
  "bid_open", "bid_high", "bid_low", "bid_close",
  "ask_open", "ask_high", "ask_low", "ask_close",
];

export interface Dataset {
  symbol: string;
  timeframe: Timeframe;
  /** Who published it. */
  source: string;
  sha256: string;
  length: number;
  time: Float64Array;
  volume: Float64Array;
  /** open, high, low, close. */
  mid: Float64Array[];
  /** Null when the file has no bid and ask: spread was not measured. */
  bid: Float64Array[] | null;
  ask: Float64Array[] | null;
  quality: DatasetQuality;
}

export interface DatasetQuality {
  rows: number;
  /** Rows the publisher marked unfinished. */
  incompleteExcluded: number;
  /** Places where consecutive bars are not adjacent, and the bars between. */
  gaps: number;
  missingBars: number;
  /** Of those, gaps of an hour or more: weekends, holidays, daily breaks. */
  longGaps: number;
}

export class DatasetError extends Error {}

export interface DatasetIdentity {
  symbol: string;
  timeframe: Timeframe;
  source: string;
  sha256: string;
}

export function parseCandleCsv(text: string, id: DatasetIdentity): Dataset {
  const step = TIMEFRAME_MS[id.timeframe];
  if (!step) throw new DatasetError(`Unknown timeframe ${id.timeframe}.`);

  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  const header = (lines[0] ?? "").trim();
  const sided = header === [...MID, ...SIDES].join(",");
  if (!sided && header !== MID.join(",")) {
    throw new DatasetError(`Unexpected header. Expected ${MID.join(",")} and optionally bid and ask.`);
  }
  if (lines.length < 2) throw new DatasetError("The file has no candles.");

  const width = MID.length + (sided ? SIDES.length : 0);
  const capacity = lines.length - 1;
  const column = () => new Float64Array(capacity);
  const time = column();
  const volume = column();
  const prices = Array.from({ length: sided ? 12 : 4 }, column);

  let n = 0;
  let previous = -Infinity;
  let incompleteExcluded = 0;
  let gaps = 0;
  let missingBars = 0;
  let longGaps = 0;

  // Declared once: a file can hold well over a million rows.
  let at = 0;
  let cells: string[] = [];
  const bad = (why: string): never => {
    throw new DatasetError(`Line ${at + 1}: ${why}.`);
  };
  // Number("") is 0, which would pass as a real value.
  const num = (j: number): number => (cells[j].trim() === "" ? NaN : Number(cells[j]));

  for (let i = 1; i < lines.length; i += 1) {
    at = i;
    cells = lines[i].trim().split(",");
    if (cells.length !== width) bad(`${cells.length} columns, expected ${width}`);
    if (cells[2] !== "true" && cells[2] !== "false") bad("complete is not true or false");

    const t = num(0);
    if (!Number.isInteger(t) || t <= 0) bad("time is not epoch milliseconds");
    if (t % step !== 0) bad(`time is not on a ${id.timeframe} boundary`);
    if (t <= previous) bad("time is duplicated or out of order");

    const v = num(1);
    if (!(v >= 0)) bad("volume is not a number of zero or more");

    for (let side = 0; side < prices.length / 4; side += 1) {
      const j = 3 + side * 4;
      const o = num(j);
      const h = num(j + 1);
      const l = num(j + 2);
      const c = num(j + 3);
      if (!(o > 0 && h > 0 && l > 0 && c > 0 && Number.isFinite(o + h + l + c))) {
        bad("a price is not positive");
      }
      if (h < Math.max(o, c) || l > Math.min(o, c)) bad("high or low does not contain open and close");
    }
    if (sided) for (let k = 0; k < 4; k += 1) if (num(11 + k) < num(7 + k)) bad("ask is below bid");

    if (previous > -Infinity && t - previous !== step) {
      gaps += 1;
      missingBars += (t - previous) / step - 1;
      if (t - previous >= 3_600_000) longGaps += 1;
    }
    previous = t;
    if (cells[2] === "false") {
      incompleteExcluded += 1;
      continue;
    }
    time[n] = t;
    volume[n] = v;
    for (let k = 0; k < prices.length; k += 1) prices[k][n] = num(3 + k);
    n += 1;
  }
  if (n === 0) throw new DatasetError("The file has no completed candles.");

  const cut = (a: Float64Array) => a.subarray(0, n);
  const four = (from: number) => prices.slice(from, from + 4).map(cut);
  return {
    ...id,
    length: n,
    time: cut(time),
    volume: cut(volume),
    mid: four(0),
    bid: sided ? four(4) : null,
    ask: sided ? four(8) : null,
    quality: { rows: capacity, incompleteExcluded, gaps, missingBars, longGaps },
  };
}

/** Bars `[from, to)` as the strategies read them: mid prices, completed. */
export function candles(d: Dataset, from: number, to: number): Candle[] {
  const out: Candle[] = [];
  for (let i = Math.max(0, from); i < to; i += 1) {
    out.push({
      time: d.time[i],
      open: d.mid[0][i],
      high: d.mid[1][i],
      low: d.mid[2][i],
      close: d.mid[3][i],
      volume: d.volume[i],
      complete: true,
    });
  }
  return out;
}

/** Index of the first bar at or after `t`. */
export function indexAt(d: Dataset, t: number): number {
  let lo = 0;
  let hi = d.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (d.time[m] < t) lo = m + 1;
    else hi = m;
  }
  return lo;
}

export interface Period {
  name: string;
  /** Inclusive. */
  from: number;
  /** Exclusive. */
  to: number;
}

/** Refuses periods that overlap or run backwards. */
export function chronological(periods: readonly Period[]): readonly Period[] {
  periods.forEach((p, i) => {
    if (!(p.from < p.to)) throw new DatasetError(`${p.name} ends before it starts.`);
    if (i > 0 && p.from < periods[i - 1].to) {
      throw new DatasetError(`${p.name} overlaps ${periods[i - 1].name}.`);
    }
  });
  return periods;
}
