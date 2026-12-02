import type { Candle, ChartMarker, Timeframe } from "../types";
import { mulberry32, SEED_NOW_MS } from "./seed";
import { symbolMeta } from "./symbols";

const TF_MINUTES: Record<Timeframe, number> = { "1m": 1, "5m": 5, "15m": 15 };

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic OHLC series for the placeholder chart. This is simulated price
 * action, not market data — see `ChartDataAdapter` for the real-feed boundary.
 */
export function generateCandles(symbol: string, timeframe: Timeframe, count = 140): Candle[] {
  const meta = symbolMeta(symbol);
  const rand = mulberry32(hash(`${symbol}:${timeframe}`));
  const stepMs = TF_MINUTES[timeframe] * 60_000;
  const vol = meta.pipSize * (timeframe === "1m" ? 9 : timeframe === "5m" ? 20 : 38);
  const candles: Candle[] = [];
  let price = meta.basePrice * (1 - 0.004);
  let drift = 0;
  for (let i = count - 1; i >= 0; i--) {
    drift = drift * 0.86 + (rand() - 0.5) * vol * 0.9;
    const open = price;
    const close = open + drift + (rand() - 0.5) * vol * 0.6;
    const high = Math.max(open, close) + rand() * vol * 0.7;
    const low = Math.min(open, close) - rand() * vol * 0.7;
    candles.push({
      time: SEED_NOW_MS - i * stepMs,
      open: Number(open.toFixed(meta.digits)),
      high: Number(high.toFixed(meta.digits)),
      low: Number(low.toFixed(meta.digits)),
      close: Number(close.toFixed(meta.digits)),
      volume: Math.round(300 + rand() * 1200),
    });
    price = close;
  }
  return candles;
}

/** Simulated trade markers placed on top of the generated series. */
export function generateMarkers(symbol: string, candles: Candle[]): ChartMarker[] {
  if (candles.length < 40) return [];
  const meta = symbolMeta(symbol);
  const rand = mulberry32(hash(`markers:${symbol}`));
  const markers: ChartMarker[] = [];
  const anchors = [
    Math.floor(candles.length * 0.22),
    Math.floor(candles.length * 0.55),
    Math.floor(candles.length * 0.78),
  ];
  anchors.forEach((idx, n) => {
    const entryCandle = candles[idx];
    const exitIdx = Math.min(candles.length - 2, idx + 8 + Math.floor(rand() * 9));
    const exitCandle = candles[exitIdx];
    const direction: "long" | "short" = rand() > 0.4 ? "long" : "short";
    const dir = direction === "long" ? 1 : -1;
    markers.push({
      time: entryCandle.time,
      price: entryCandle.close,
      kind: "entry",
      direction,
      label: `${direction === "long" ? "Buy" : "Sell"} ${(0.04 + n * 0.02).toFixed(2)} lots (simulated)`,
    });
    markers.push({
      time: entryCandle.time,
      price: Number((entryCandle.close - dir * meta.pipSize * 40).toFixed(meta.digits)),
      kind: "stop",
      label: "Simulated stop loss",
    });
    markers.push({
      time: entryCandle.time,
      price: Number((entryCandle.close + dir * meta.pipSize * 60).toFixed(meta.digits)),
      kind: "take-profit",
      label: "Simulated take profit",
    });
    markers.push({
      time: exitCandle.time,
      price: exitCandle.close,
      kind: "exit",
      direction,
      label: "Simulated exit",
    });
  });
  return markers;
}
