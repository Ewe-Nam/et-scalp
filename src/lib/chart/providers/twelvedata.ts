import type { Candle, Timeframe } from "@/lib/types";

/**
 * Twelve Data price provider.
 *
 * This module runs on the server only. The API key never reaches the browser —
 * see `src/app/api/candles/route.ts`, which is the one caller.
 */

const ENDPOINT = "https://api.twelvedata.com/time_series";

const INTERVAL: Record<Timeframe, string> = {
  "1m": "1min",
  "5m": "5min",
  "15m": "15min",
};

/**
 * Desk symbol to Twelve Data symbol.
 *
 * Every entry here was resolved against Twelve Data's own `/symbol_search`
 * rather than guessed, because a near-miss is worse than no data: a wrong
 * ticker returns real bars for the wrong instrument, and the chart has no way
 * to know it is lying.
 *
 * US30 and NAS100 are deliberately absent. Twelve Data returns no index
 * matching either — searching `NDX` yields a depositary receipt on Frankfurt
 * and `DJI` an ETF, neither of which is the index the desk means. Those two
 * symbols therefore keep the simulated series and say so on the chart. Add
 * them here only once a mapping has been confirmed against a real response.
 */
export const VENDOR_SYMBOLS: Readonly<Record<string, string>> = {
  XAUUSD: "XAU/USD",
  EURUSD: "EUR/USD",
  GBPUSD: "GBP/USD",
  USDJPY: "USD/JPY",
  USOIL: "WTI/USD",
  BTCUSD: "BTC/USD",
};

export function vendorSymbolFor(canonical: string): string | null {
  return VENDOR_SYMBOLS[canonical] ?? null;
}

/** Thrown for a vendor-side failure, so the route can answer differently. */
export class PriceFeedError extends Error {
  readonly kind: "rate-limited" | "unauthorized" | "unavailable";

  constructor(kind: PriceFeedError["kind"], message: string) {
    super(message);
    this.name = "PriceFeedError";
    this.kind = kind;
  }
}

interface VendorRow {
  datetime?: unknown;
  open?: unknown;
  high?: unknown;
  low?: unknown;
  close?: unknown;
  volume?: unknown;
}

/** Vendor fields arrive as strings. Anything unparseable fails the bar. */
function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * `datetime` comes back as "2026-12-03 14:31:00" with no zone marker. The
 * request pins `timezone=UTC`, so it is UTC — but `Date.parse` on that shape
 * is implementation-defined and some engines read it as local time, which
 * would shift every bar by the host's offset. The `T` and `Z` are appended so
 * it parses as UTC everywhere.
 */
function toEpochMs(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(trimmed)
    ? `${trimmed.replace(" ", "T")}${trimmed.length === 16 ? ":00" : ""}Z`
    : trimmed;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function normalize(rows: VendorRow[]): Candle[] {
  const candles: Candle[] = [];
  for (const row of rows) {
    const time = toEpochMs(row.datetime);
    const open = toNumber(row.open);
    const high = toNumber(row.high);
    const low = toNumber(row.low);
    const close = toNumber(row.close);
    // A partial bar is dropped rather than patched. Inventing a value here
    // would put a fabricated price on a chart labelled as live.
    if (time === null || open === null || high === null || low === null || close === null) {
      continue;
    }
    candles.push({
      time,
      open,
      high,
      low,
      close,
      // Spot FX and metals carry no exchange volume. The chart does not render
      // it; 0 records "not reported" rather than a real zero-volume bar.
      volume: toNumber(row.volume) ?? 0,
    });
  }
  // Oldest first, matching the simulated series the renderer already expects.
  return candles.sort((a, b) => a.time - b.time);
}

export interface FetchCandlesArgs {
  canonicalSymbol: string;
  timeframe: Timeframe;
  limit: number;
  apiKey: string;
  signal?: AbortSignal;
}

export interface FetchCandlesResult {
  candles: Candle[];
  vendorSymbol: string;
}

export async function fetchCandles({
  canonicalSymbol,
  timeframe,
  limit,
  apiKey,
  signal,
}: FetchCandlesArgs): Promise<FetchCandlesResult> {
  const vendorSymbol = vendorSymbolFor(canonicalSymbol);
  if (!vendorSymbol) {
    throw new PriceFeedError(
      "unavailable",
      `No confirmed vendor symbol for ${canonicalSymbol}.`,
    );
  }

  const url = new URL(ENDPOINT);
  url.searchParams.set("symbol", vendorSymbol);
  url.searchParams.set("interval", INTERVAL[timeframe]);
  url.searchParams.set("outputsize", String(limit));
  url.searchParams.set("order", "asc");
  url.searchParams.set("timezone", "UTC");
  url.searchParams.set("apikey", apiKey);

  let response: Response;
  try {
    response = await fetch(url, { signal, headers: { accept: "application/json" } });
  } catch (cause) {
    throw new PriceFeedError("unavailable", `Price feed unreachable: ${String(cause)}`);
  }

  if (response.status === 429) {
    throw new PriceFeedError("rate-limited", "Price feed rate limit reached.");
  }
  if (response.status === 401 || response.status === 403) {
    throw new PriceFeedError("unauthorized", "Price feed rejected the API key.");
  }
  if (!response.ok) {
    throw new PriceFeedError("unavailable", `Price feed returned ${response.status}.`);
  }

  const body = (await response.json()) as {
    status?: string;
    code?: number;
    message?: string;
    values?: VendorRow[];
  };

  // Twelve Data answers 200 with `status: "error"` for a bad key, an exhausted
  // quota or an unknown symbol, so the status code alone is not enough.
  if (body.status === "error") {
    const message = typeof body.message === "string" ? body.message : "Price feed error.";
    if (body.code === 429) throw new PriceFeedError("rate-limited", message);
    if (body.code === 401 || body.code === 403) throw new PriceFeedError("unauthorized", message);
    throw new PriceFeedError("unavailable", message);
  }

  const candles = normalize(Array.isArray(body.values) ? body.values : []);
  if (!candles.length) {
    throw new PriceFeedError("unavailable", `Price feed returned no bars for ${vendorSymbol}.`);
  }

  return { candles, vendorSymbol };
}
