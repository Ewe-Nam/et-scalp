import type { Candle, ChartMarker, Timeframe } from "../types";
import { generateCandles, generateMarkers } from "../mock/candles";

/**
 * Chart integration boundary.
 *
 * The dashboard never talks to a price feed directly — it talks to a
 * `ChartDataAdapter`. Phase 1 ships `simulatedAdapter`. A later phase can drop
 * in a TradingView Advanced Charts adapter (or any broker feed) by implementing
 * this same interface; nothing in the UI needs to change.
 */

export interface ChartQuery {
  symbol: string;
  timeframe: Timeframe;
  limit?: number;
}

export interface ChartSeries {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  markers: ChartMarker[];
  /** Where the bars came from. Drives the on-chart data-mode label. */
  source: "simulated" | "live";
  sourceLabel: string;
  generatedAt: number;
}

export interface ChartDataAdapter {
  id: string;
  label: string;
  isLive: boolean;
  getSeries(query: ChartQuery): ChartSeries;
  /** Optional streaming hook; the simulated adapter nudges the last bar. */
  subscribe?(query: ChartQuery, onBar: (candle: Candle) => void): () => void;
}

export const simulatedAdapter: ChartDataAdapter = {
  id: "simulated",
  label: "Simulated feed",
  isLive: false,
  getSeries({ symbol, timeframe, limit = 140 }) {
    const candles = generateCandles(symbol, timeframe, limit);
    return {
      symbol,
      timeframe,
      candles,
      markers: generateMarkers(symbol, candles),
      source: "simulated",
      sourceLabel: "Simulated price action — not market data",
      generatedAt: Date.now(),
    };
  },
  subscribe({ symbol, timeframe }, onBar) {
    const base = generateCandles(symbol, timeframe, 2);
    let last = base[base.length - 1];
    const id = window.setInterval(() => {
      const drift = (Math.random() - 0.5) * (last.high - last.low || last.close * 0.0004);
      const close = last.close + drift;
      last = {
        ...last,
        close,
        high: Math.max(last.high, close),
        low: Math.min(last.low, close),
      };
      onBar(last);
    }, 2000);
    return () => window.clearInterval(id);
  },
};

/**
 * Placeholder for the real integration.
 *
 * TradingView Advanced Charts is a licensed library that is not bundled here,
 * so this adapter intentionally reports that it is unavailable rather than
 * pretending to serve live data. To wire it up later:
 *
 *   1. Drop the Advanced Charts library into `public/charting_library/`.
 *   2. Implement a UDF or custom datafeed that maps desk symbols to broker
 *      symbols using `BrokerAccount.symbolMap`.
 *   3. Return `{ source: "live" }` here and render the widget in
 *      `TradingViewChart.tsx` instead of `PlaceholderChart`.
 */
export const tradingViewAdapter: ChartDataAdapter = {
  id: "tradingview",
  label: "TradingView Advanced Charts",
  isLive: true,
  getSeries() {
    throw new Error(
      "TradingView Advanced Charts is not bundled in this release. Use the simulated adapter.",
    );
  },
};

export function getChartAdapter(): ChartDataAdapter {
  // A future build can select the live adapter here, e.g. via an env flag.
  return simulatedAdapter;
}
