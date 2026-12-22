import type { Candle } from "../../types";
import { QuoteFeedError, type Quote } from "../types";

/**
 * Current prices from OANDA's v20 REST API, against a practice account.
 *
 * A practice account is used deliberately: it serves the same prices as the
 * live environment but cannot place a real order even if this code were asked
 * to, which suits a desk that must never execute. Nothing in this file writes —
 * it reads `/pricing` and `/instruments`, and there is no order endpoint here.
 *
 * Two credentials rather than one: OANDA scopes pricing to an account, so the
 * token alone is not enough. Both are server-side secrets.
 */

const PRACTICE_HOST = "https://api-fxpractice.oanda.com";

/**
 * Candidate OANDA instrument names for each of the desk's symbols.
 *
 * Candidates, not a mapping. OANDA documents the `BASE_QUOTE` convention and
 * its currency pairs, but it does not publish the names of its metal, index or
 * commodity CFDs, and it states that the tradeable list "is dependent on the
 * regulatory division that the Account is located in" — a European account and
 * a US one genuinely do not offer the same instruments. So each canonical
 * symbol lists the names it plausibly goes by, and `resolveInstruments` below
 * keeps only the ones the account in hand actually returns.
 *
 * The consequence is deliberate: a symbol this account cannot price is
 * reported unsupported and shown as simulated, rather than silently marked
 * against a guess.
 */
const CANDIDATES: Readonly<Record<string, readonly string[]>> = {
  XAUUSD: ["XAU_USD"],
  EURUSD: ["EUR_USD"],
  GBPUSD: ["GBP_USD"],
  USDJPY: ["USD_JPY"],
  US30: ["US30_USD"],
  NAS100: ["NAS100_USD"],
  USOIL: ["WTICO_USD", "WTI_USD"],
  BTCUSD: ["BTC_USD"],
};

export const CANONICAL_SYMBOLS = Object.keys(CANDIDATES);

interface Credentials {
  token: string;
  accountId: string;
  signal?: AbortSignal;
}

function authHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    // Epoch seconds with a fractional part, rather than RFC3339. OANDA's
    // RFC3339 timestamps carry nanoseconds ("…:36.201836422Z"), which is more
    // precision than Date.parse is specified to accept; the numeric form has
    // one unambiguous reading.
    "Accept-Datetime-Format": "UNIX",
  };
}

function failureFor(status: number, body: string): QuoteFeedError {
  if (status === 401 || status === 403) {
    return new QuoteFeedError("unauthorized", `OANDA rejected the token (${status}): ${body}`);
  }
  /*
   * 400 and 404 are configuration, not an outage.
   *
   * Found by pointing this at OANDA with a well-formed but non-existent
   * account id: it answers 400 "Invalid value specified for 'accountID'"
   * rather than 401, because it validates the path before the token. Reporting
   * that as "unavailable" sends the operator looking for a service problem
   * when the fix is two lines of configuration.
   */
  if (status === 400 || status === 404) {
    return new QuoteFeedError("misconfigured", `OANDA rejected the request (${status}): ${body}`);
  }
  if (status === 429) {
    return new QuoteFeedError("rate-limited", `OANDA rate limit reached: ${body}`);
  }
  return new QuoteFeedError("unavailable", `OANDA returned ${status}: ${body}`);
}

async function call(path: string, { token, signal }: Omit<Credentials, "accountId">): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${PRACTICE_HOST}${path}`, { headers: authHeaders(token), signal });
  } catch (cause) {
    throw new QuoteFeedError("unavailable", `Could not reach OANDA: ${String(cause)}`);
  }
  if (!response.ok) {
    // Read as text: an error body is not reliably JSON, and this string is only
    // ever logged server-side — it can name the account, so it never travels
    // back to the browser.
    throw failureFor(response.status, (await response.text().catch(() => "")).slice(0, 400));
  }
  return response.json();
}

/**
 * Which of the desk's symbols this account can actually price, and under what
 * name. Asks OANDA for its own instrument list and intersects it with the
 * candidates above, so the answer comes from the account rather than from us.
 */
export async function resolveInstruments(creds: Credentials): Promise<Record<string, string>> {
  const body = (await call(`/v3/accounts/${encodeURIComponent(creds.accountId)}/instruments`, creds)) as {
    instruments?: Array<{ name?: string }>;
  };
  const offered = new Set(
    (body.instruments ?? []).map((i) => i.name).filter((n): n is string => typeof n === "string"),
  );

  const resolved: Record<string, string> = {};
  for (const [canonical, candidates] of Object.entries(CANDIDATES)) {
    const match = candidates.find((name) => offered.has(name));
    if (match) resolved[canonical] = match;
  }
  return resolved;
}

/** OANDA returns prices as strings; anything unparseable is dropped, not guessed. */
function num(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Epoch seconds with a fractional part -> epoch milliseconds. */
function toEpochMs(value: unknown): number | null {
  const seconds = num(value);
  return seconds === null ? null : Math.round(seconds * 1000);
}

interface PriceBucket {
  price?: unknown;
}

interface ClientPrice {
  instrument?: string;
  time?: unknown;
  tradeable?: unknown;
  status?: unknown;
  bids?: PriceBucket[];
  asks?: PriceBucket[];
  closeoutBid?: unknown;
  closeoutAsk?: unknown;
}

/**
 * Current prices for the given canonical symbols.
 *
 * `instruments` comes from `resolveInstruments`, so a caller cannot steer this
 * request at an arbitrary ticker by way of a symbol name.
 */
export async function fetchQuotes({
  instruments,
  ...creds
}: Credentials & { instruments: Record<string, string> }): Promise<Quote[]> {
  const names = Object.values(instruments);
  if (names.length === 0) return [];

  const byInstrument = new Map(Object.entries(instruments).map(([canonical, name]) => [name, canonical]));
  const query = new URLSearchParams({ instruments: names.join(",") });
  const body = (await call(
    `/v3/accounts/${encodeURIComponent(creds.accountId)}/pricing?${query}`,
    creds,
  )) as { prices?: ClientPrice[] };

  const quotes: Quote[] = [];
  for (const price of body.prices ?? []) {
    const canonical = price.instrument ? byInstrument.get(price.instrument) : undefined;
    if (!canonical || !price.instrument) continue;

    // Top of book, falling back to the closeout prices when a ladder is empty.
    // OANDA documents closeout prices as what is used when there is no
    // liquidity on that side, which is exactly the case being covered.
    const bid = num(price.bids?.[0]?.price) ?? num(price.closeoutBid);
    const ask = num(price.asks?.[0]?.price) ?? num(price.closeoutAsk);
    const quotedAt = toEpochMs(price.time);
    if (bid === null || ask === null || quotedAt === null) continue;

    quotes.push({
      symbol: canonical,
      instrument: price.instrument,
      bid,
      ask,
      mid: (bid + ask) / 2,
      spread: ask - bid,
      quotedAt,
      // `tradeable` is the documented field; `status` is its deprecated
      // predecessor and is what the published examples actually return, so
      // both are read before concluding anything.
      tradeable:
        typeof price.tradeable === "boolean" ? price.tradeable : price.status === "tradeable",
    });
  }
  return quotes;
}

/* ------------------------------------------------------------------ candles */

/** The desk's timeframes in OANDA's granularity vocabulary. */
const GRANULARITY: Readonly<Record<string, string>> = {
  "1m": "M1",
  "5m": "M5",
  "15m": "M15",
};

export interface FetchCandlesArgs extends Credentials {
  /** An OANDA instrument name, already resolved against this account. */
  instrument: string;
  /** One of the desk's timeframes. */
  timeframe: string;
  count: number;
}

/**
 * Historical bars for one instrument.
 *
 * Mid prices, not bid or ask: the desk marks positions against the mid, and a
 * chart drawn on a different side of the spread than the P&L beside it is a
 * chart that disagrees with its own numbers.
 *
 * The forming bar is kept. OANDA flags it `complete: false` and it is the only
 * part of the series that moves; dropping it would leave the chart a bar
 * behind the price in the header, which is the sort of small disagreement an
 * operator notices and cannot explain.
 */
export async function fetchCandles({
  instrument,
  timeframe,
  count,
  token,
  accountId,
  signal,
}: FetchCandlesArgs): Promise<Candle[]> {
  const granularity = GRANULARITY[timeframe];
  if (!granularity) {
    throw new QuoteFeedError("unsupported", `No OANDA granularity for timeframe ${timeframe}`);
  }

  const query = new URLSearchParams({
    granularity,
    count: String(count),
    price: "M",
  });
  const body = (await call(
    `/v3/accounts/${encodeURIComponent(accountId)}/instruments/${encodeURIComponent(instrument)}/candles?${query}`,
    { token, signal },
  )) as {
    candles?: Array<{
      time?: string;
      complete?: boolean;
      volume?: number;
      mid?: { o?: string; h?: string; l?: string; c?: string };
    }>;
  };

  const candles: Candle[] = [];
  for (const raw of body.candles ?? []) {
    const mid = raw.mid;
    if (!mid || raw.time === undefined) continue;

    // Prices arrive as strings and the timestamp as fractional epoch seconds,
    // because of the UNIX datetime header this provider sends.
    const open = Number(mid.o);
    const high = Number(mid.h);
    const low = Number(mid.l);
    const close = Number(mid.c);
    const time = Number(raw.time) * 1000;
    if (![open, high, low, close, time].every(Number.isFinite)) continue;

    candles.push({ time, open, high, low, close, volume: raw.volume ?? 0, complete: raw.complete === true });
  }

  if (candles.length === 0) {
    throw new QuoteFeedError("unavailable", `OANDA returned no candles for ${instrument}`);
  }
  return candles;
}
