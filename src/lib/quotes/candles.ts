import { env } from "cloudflare:workers";
import type { Candle, Timeframe } from "../types";
import { candleKey, TIMEFRAME_MS, type CandleBook, type CandleSeries } from "../strategy/market-data";
import { cacheScope, cachedInstruments, instrumentsKey, workerCache } from "./instruments";
import { fetchCandles } from "./providers/oanda";
import { QuoteFeedError } from "./types";

/**
 * Candle history, once, for anything on the server that needs it.
 *
 * Lifted out of `/api/candles` for the same reason `loadQuotes` left
 * `/api/quotes`: the Durable Object needs the same bars with no tab open, and
 * two copies of the cache key and the instrument lookup would drift until the
 * chart and the bot were looking at different histories.
 *
 * It returns what the venue published or a named failure. There is no
 * simulated fallback here — the chart has its own, and says so on screen.
 */

/**
 * Every upstream request asks for this many bars, whatever the caller wanted.
 *
 * Keeping the count out of the cache key stops a caller walking `limit` to
 * miss the cache on every request.
 */
export const FETCH_BARS = 400;

/** Longest a series is reused, in seconds: roughly half a bar. */
const CACHE_SECONDS: Record<Timeframe, number> = { "1m": 30, "5m": 90, "15m": 240 };

/** Time for the venue to publish a bar after it closes. */
const PUBLISH_MS = 2_000;

export interface CandlePayload {
  symbol: string;
  vendorSymbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  /** Rows that arrived unreadable. Any at all refuses entries on the series. */
  malformed: number;
  fetchedAt: number;
}

/**
 * Seconds this series may be reused: half a bar, or until the next bar closes
 * if that is sooner. Without the second bound a bar could sit unseen for four
 * minutes after it completed.
 */
export function cacheSecondsFor(timeframe: Timeframe, now: number): number {
  const step = TIMEFRAME_MS[timeframe];
  const untilNext = Math.ceil((step - (now % step) + PUBLISH_MS) / 1000);
  return Math.min(CACHE_SECONDS[timeframe], untilNext);
}

/** One series from the feed. Throws `QuoteFeedError` when there is none. */
export async function loadCandles(
  symbol: string,
  timeframe: Timeframe,
  signal?: AbortSignal,
): Promise<CandlePayload> {
  const token = env.OANDA_API_TOKEN;
  const accountId = env.OANDA_ACCOUNT_ID;
  if (!token || !accountId) throw new QuoteFeedError("not-configured", "No OANDA credentials.");

  const creds = { token, accountId, signal };
  const cache = workerCache();
  const scope = await cacheScope(accountId);
  const instrument = (await cachedInstruments(cache, instrumentsKey(scope), creds))[symbol]?.name;
  // A symbol this account cannot trade is not an outage.
  if (!instrument) throw new QuoteFeedError("unsupported", `No instrument for ${symbol}.`);

  // Versioned: v1 entries predate the `complete` flag, and a bar without it
  // reads as unfinished.
  const key = new Request(
    `https://candles.internal/v3/oanda/${scope}/${encodeURIComponent(symbol)}/${timeframe}`,
    { method: "GET" },
  );
  const hit = await cache?.match(key);
  if (hit) {
    const payload = (await hit.json().catch(() => null)) as CandlePayload | null;
    if (payload?.candles) return payload;
  }

  const { candles, malformed } = await fetchCandles({ ...creds, instrument, timeframe, count: FETCH_BARS });
  const payload: CandlePayload = {
    symbol,
    vendorSymbol: instrument,
    timeframe,
    candles,
    malformed,
    fetchedAt: Date.now(),
  };
  await cache?.put(
    key,
    new Response(JSON.stringify(payload), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": `max-age=${cacheSecondsFor(timeframe, payload.fetchedAt)}`,
      },
    }),
  );
  return payload;
}

/* ------------------------------------------------------------ for the desk */

/**
 * Most series one tick may request upstream.
 *
 * A desk's configurations can name every symbol on every timeframe. What does
 * not fit is simply absent this tick, which refuses entries on it, and is
 * picked up by the next one because everything already held is remembered.
 */
export const SERIES_PER_TICK = 6;

const TIMEOUT_MS = 5_000;
const RETRY_MS = 15_000;

/**
 * What this isolate already knows, so a tick every 2.5 seconds is not a
 * request every 2.5 seconds where the Worker cache is unavailable. A cache
 * only: losing it costs a request. Failures are remembered briefly too.
 */
const held = new Map<string, { series: CandleSeries | null; until: number }>();

export async function loadCandleBook(
  wanted: ReadonlyArray<{ symbol: string; timeframe: Timeframe }>,
): Promise<CandleBook> {
  const now = Date.now();
  for (const [key, entry] of held) if (entry.until <= now) held.delete(key);

  const missing = wanted.filter((w) => !held.has(candleKey(w.symbol, w.timeframe)));
  await Promise.all(
    missing.slice(0, SERIES_PER_TICK).map(async ({ symbol, timeframe }) => {
      const key = candleKey(symbol, timeframe);
      try {
        const p = await loadCandles(symbol, timeframe, AbortSignal.timeout(TIMEOUT_MS));
        held.set(key, {
          series: {
            symbol,
            timeframe,
            mode: "live",
            source: `OANDA practice ${p.vendorSymbol}`,
            fetchedAt: p.fetchedAt,
            candles: p.candles,
            malformed: p.malformed,
          },
          until: p.fetchedAt + cacheSecondsFor(timeframe, p.fetchedAt) * 1000,
        });
      } catch (error) {
        // Logged, never returned: an upstream message can name the account.
        console.warn(`[candles] ${key}: ${error instanceof Error ? error.message : "failed"}`);
        held.set(key, { series: null, until: Date.now() + RETRY_MS });
      }
    }),
  );

  const book: Record<string, CandleSeries> = {};
  for (const w of wanted) {
    const key = candleKey(w.symbol, w.timeframe);
    const series = held.get(key)?.series;
    if (series) book[key] = series;
  }
  return book;
}
