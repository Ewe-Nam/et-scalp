import { QuoteFeedError, type Quote } from "../types";
import { VENDOR_SYMBOLS } from "@/lib/chart/providers/twelvedata";

/**
 * Current prices from Twelve Data, for marking the desk's open positions.
 *
 * Nothing here writes. It reads `/quote` and there is no order endpoint in
 * this module or downstream of it.
 *
 * The symbol map is imported rather than restated. The chart provider resolved
 * each vendor ticker against Twelve Data's own `/symbol_search`, and a second
 * copy here would eventually disagree with it — the desk would then chart one
 * instrument and mark positions against another, with nothing to reveal the
 * mismatch. US30 and NAS100 are absent from that map because no confirmed
 * index mapping exists, so they stay unpriced here too.
 */

const ENDPOINT = "https://api.twelvedata.com/quote";

/** Symbols this provider can price, in the desk's own naming. */
export const PRICEABLE_SYMBOLS = Object.keys(VENDOR_SYMBOLS);

function num(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Epoch seconds -> epoch milliseconds. */
function toEpochMs(value: unknown): number | null {
  const seconds = num(value);
  return seconds === null ? null : Math.round(seconds * 1000);
}

interface VendorQuote {
  symbol?: unknown;
  close?: unknown;
  price?: unknown;
  bid?: unknown;
  ask?: unknown;
  timestamp?: unknown;
  last_quote_at?: unknown;
  is_market_open?: unknown;
  status?: unknown;
  code?: unknown;
  message?: unknown;
}

/**
 * Pulls the per-symbol rows out of a batch response.
 *
 * Twelve Data's published batch documentation does not state the shape of a
 * multi-symbol `/quote` response, so both plausible forms are accepted: a map
 * keyed by vendor symbol, and a bare object for the single-symbol case. The
 * row's own `symbol` field is preferred over the map key where present, so a
 * key that is formatted differently from the request cannot silently attach a
 * price to the wrong instrument.
 */
function rowsFrom(body: unknown): VendorQuote[] {
  if (body === null || typeof body !== "object") return [];
  const record = body as Record<string, unknown>;
  if (typeof record.symbol === "string" || typeof record.close === "string") {
    return [record as VendorQuote];
  }
  const rows: VendorQuote[] = [];
  for (const [key, value] of Object.entries(record)) {
    if (value === null || typeof value !== "object") continue;
    const row = value as VendorQuote;
    rows.push(typeof row.symbol === "string" ? row : { ...row, symbol: key });
  }
  return rows;
}

function failureFor(code: unknown, message: string): QuoteFeedError {
  if (code === 429) return new QuoteFeedError("rate-limited", message);
  if (code === 401 || code === 403) return new QuoteFeedError("unauthorized", message);
  return new QuoteFeedError("unavailable", message);
}

export interface FetchQuotesArgs {
  apiKey: string;
  signal?: AbortSignal;
}

/**
 * Current prices for every symbol the vendor map covers, in one request.
 *
 * One request rather than several because the free tier bills a credit per
 * symbol per call and allows only eight a minute — see the route, which sets
 * the polling budget.
 */
export async function fetchQuotes({ apiKey, signal }: FetchQuotesArgs): Promise<Quote[]> {
  const entries = Object.entries(VENDOR_SYMBOLS);
  if (entries.length === 0) return [];

  const byVendor = new Map(entries.map(([canonical, vendor]) => [vendor, canonical]));

  const url = new URL(ENDPOINT);
  url.searchParams.set("symbol", entries.map(([, vendor]) => vendor).join(","));
  url.searchParams.set("apikey", apiKey);

  let response: Response;
  try {
    response = await fetch(url, { signal, headers: { accept: "application/json" } });
  } catch (cause) {
    throw new QuoteFeedError("unavailable", `Could not reach Twelve Data: ${String(cause)}`);
  }

  if (response.status === 429) {
    throw new QuoteFeedError("rate-limited", "Twelve Data credit limit reached.");
  }
  if (response.status === 401 || response.status === 403) {
    throw new QuoteFeedError("unauthorized", "Twelve Data rejected the API key.");
  }
  if (!response.ok) {
    throw new QuoteFeedError("unavailable", `Twelve Data returned ${response.status}.`);
  }

  const body = (await response.json().catch(() => null)) as VendorQuote | null;

  // A 200 can still carry an error: Twelve Data answers that way for a bad
  // key or an exhausted quota, so the status code alone decides nothing.
  if (body?.status === "error") {
    throw failureFor(
      body.code,
      typeof body.message === "string" ? body.message : "Twelve Data error.",
    );
  }

  const quotes: Quote[] = [];
  for (const row of rowsFrom(body)) {
    // One bad symbol in a batch must not discard the others: the rest are
    // real prices, and dropping them would freeze positions that can be
    // marked perfectly well.
    if (row.status === "error") continue;

    const vendor = typeof row.symbol === "string" ? row.symbol : null;
    const canonical = vendor ? byVendor.get(vendor) : undefined;
    if (!canonical || !vendor) continue;

    const price = num(row.close) ?? num(row.price);
    /*
     * `last_quote_at`, not `timestamp`.
     *
     * Confirmed against a real response: `/quote` defaults to a daily
     * interval, so `timestamp` is the bar's own start - midnight UTC - while
     * `last_quote_at` is when the price was actually quoted. A live EUR/USD
     * response carried 1796241600 and 1796295060 respectively, nearly fifteen
     * hours apart. Reading the first would stamp every current price as most
     * of a day old.
     */
    const quotedAt = toEpochMs(row.last_quote_at) ?? toEpochMs(row.timestamp);
    if (price === null || quotedAt === null) continue;

    // Bid and ask are not part of the documented `/quote` payload and are
    // absent on this plan. They stay null rather than being set to the last
    // price: a spread of zero is a claim about the market, and a false one.
    const bid = num(row.bid);
    const ask = num(row.ask);

    quotes.push({
      symbol: canonical,
      instrument: vendor,
      price,
      bid,
      ask,
      spread: bid !== null && ask !== null ? ask - bid : null,
      quotedAt,
      // Absent means unknown, and unknown is treated as open: a closed market
      // still returns its last price, which is the right thing to mark
      // against over a weekend.
      tradeable: typeof row.is_market_open === "boolean" ? row.is_market_open : true,
    });
  }

  if (quotes.length === 0) {
    throw new QuoteFeedError("unavailable", "Twelve Data returned no usable quotes.");
  }
  return quotes;
}
