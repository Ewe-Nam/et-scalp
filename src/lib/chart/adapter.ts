import type { Candle, ChartMarker, Timeframe } from "../types";
import { generateCandles, generateMarkers } from "../mock/candles";

/**
 * Chart integration boundary.
 *
 * The dashboard never talks to a price feed directly — it talks to a
 * `ChartDataAdapter`. `deskAdapter` below asks the server route for real bars
 * and falls back to the simulated series when it cannot get them, so the chart
 * always renders and always states which of the two it is showing.
 */

export interface ChartQuery {
  symbol: string;
  timeframe: Timeframe;
  limit?: number;
}

/** Why a series is simulated. Drives the wording on the chart. */
export type FallbackReason =
  | "not-configured"
  | "symbol-unsupported"
  | "rate-limited"
  | "unauthorized"
  | "unavailable";

export interface ChartSeries {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  markers: ChartMarker[];
  /** Where the bars came from. Drives the on-chart data-mode label. */
  source: "simulated" | "live";
  sourceLabel: string;
  /** Set only when `source` is "simulated" after a live attempt. */
  fallbackReason?: FallbackReason;
  generatedAt: number;
}

export interface ChartDataAdapter {
  id: string;
  label: string;
  getSeries(query: ChartQuery): Promise<ChartSeries>;
}

const SIMULATED_LABEL = "Simulated price action — not market data";

const FALLBACK_LABEL: Record<FallbackReason, string> = {
  "not-configured": "Simulated price action — no price feed configured",
  "symbol-unsupported": "Simulated price action — no confirmed feed symbol for this instrument",
  "rate-limited": "Simulated price action — price feed rate limit reached",
  unauthorized: "Simulated price action — price feed rejected the API key",
  unavailable: "Simulated price action — price feed unavailable",
};

/** The seeded series. Synchronous, so it can render immediately and on the server. */
export function simulatedSeries({
  symbol,
  timeframe,
  limit = 140,
}: ChartQuery): ChartSeries {
  const candles = generateCandles(symbol, timeframe, limit);
  return {
    symbol,
    timeframe,
    candles,
    markers: generateMarkers(symbol, candles),
    source: "simulated",
    sourceLabel: SIMULATED_LABEL,
    generatedAt: Date.now(),
  };
}

function simulatedFallback(query: ChartQuery, reason: FallbackReason): ChartSeries {
  return { ...simulatedSeries(query), sourceLabel: FALLBACK_LABEL[reason], fallbackReason: reason };
}

function isFallbackReason(value: unknown): value is FallbackReason {
  return (
    value === "not-configured" ||
    value === "symbol-unsupported" ||
    value === "rate-limited" ||
    value === "unauthorized" ||
    value === "unavailable"
  );
}

export const simulatedAdapter: ChartDataAdapter = {
  id: "simulated",
  label: "Simulated feed",
  async getSeries(query) {
    return simulatedSeries(query);
  },
};

/**
 * Real bars from `/api/candles`, with the simulated series as the fallback.
 *
 * Same feed as the prices the desk marks against, which is the point: when the
 * chart and the P&L beside it come from two vendors they disagree, and the one
 * that looks authoritative is the one drawn as a price history.
 *
 * The invented entry and exit markers are NOT carried over onto a live series.
 * They are decoration — random anchors that make the placeholder look busy —
 * and drawing them over real prices would put fabricated trades on a chart a
 * reader has every reason to treat as a record. The operator's own paper
 * positions still render, through the overlay the panel passes separately.
 */
export const liveAdapter: ChartDataAdapter = {
  id: "oanda",
  label: "OANDA practice",
  async getSeries(query) {
    const { symbol, timeframe, limit = 140 } = query;
    const url = `/api/candles?symbol=${encodeURIComponent(symbol)}&timeframe=${timeframe}&limit=${limit}`;

    let response: Response;
    try {
      response = await fetch(url, { headers: { accept: "application/json" } });
    } catch {
      return simulatedFallback(query, "unavailable");
    }

    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
      return simulatedFallback(
        query,
        isFallbackReason(body?.error) ? body.error : "unavailable",
      );
    }

    const body = (await response.json().catch(() => null)) as {
      candles?: Candle[];
      vendorSymbol?: string;
      fetchedAt?: number;
    } | null;

    if (!body || !Array.isArray(body.candles) || body.candles.length === 0) {
      return simulatedFallback(query, "unavailable");
    }

    return {
      symbol,
      timeframe,
      candles: body.candles,
      markers: [],
      source: "live",
      sourceLabel: `Live ${body.vendorSymbol ?? symbol} bars from OANDA practice`,
      generatedAt: body.fetchedAt ?? Date.now(),
    };
  },
};

export function getChartAdapter(): ChartDataAdapter {
  return liveAdapter;
}
