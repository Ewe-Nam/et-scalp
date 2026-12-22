import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({}) as Record<string, string>);
vi.mock("cloudflare:workers", () => ({ env }));

import { cacheSecondsFor, loadCandleBook, loadCandles, SERIES_PER_TICK } from "./candles";

/** The candle loader against a stubbed OANDA. No request leaves the machine. */

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);
const NAMES = ["XAU_USD", "EUR_USD", "GBP_USD", "USD_JPY"];
let candleCalls: string[];
let failing: boolean;

beforeEach(async () => {
  // Modules are reset so no case sees a series an earlier one loaded.
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.resetModules();
  env.OANDA_API_TOKEN = "fixture";
  env.OANDA_ACCOUNT_ID = "fixture";
  candleCalls = [];
  failing = false;
  vi.spyOn(console, "warn").mockImplementation(() => {});
  // No Worker cache, as on a workers.dev host: only the loader's own memory.
  vi.stubGlobal("caches", {});
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.endsWith("/instruments")) {
      return Response.json({ instruments: NAMES.map((name) => ({ name })) });
    }
    candleCalls.push(url);
    if (failing) return new Response("no", { status: 503 });
    const t = Date.now() / 1000;
    const mid = { o: "1", h: "2", l: "0.5", c: "1.5" };
    return Response.json({
      candles: [
        { time: String(t - 600), complete: true, volume: 3, mid },
        { time: String(t - 300), volume: 3, mid },
        { time: String(t), complete: false, volume: 1, mid },
      ],
    });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("loading candles", () => {
  it("keeps the venue's own word on which bars are finished", async () => {
    const p = await loadCandles("XAUUSD", "5m");
    // Silence is not a yes.
    expect(p.candles.map((c) => c.complete)).toEqual([true, false, false]);
    expect(p.vendorSymbol).toBe("XAU_USD");
  });

  it("names the failure when there are no credentials or no instrument", async () => {
    await expect(loadCandles("BTCUSD", "5m")).rejects.toMatchObject({ kind: "unsupported" });
    delete env.OANDA_API_TOKEN;
    await expect(loadCandles("XAUUSD", "5m")).rejects.toMatchObject({ kind: "not-configured" });
  });

  it("reuses a series for half a bar, or until the next bar closes", () => {
    expect(cacheSecondsFor("15m", NOW)).toBe(240);
    expect(cacheSecondsFor("15m", NOW + 14 * 60_000)).toBe(62);
    expect(cacheSecondsFor("1m", NOW + 50_000)).toBe(12);
  });
});

describe("the book a tick is given", () => {
  const load = async () => (await import("./candles")).loadCandleBook;

  it("labels the series live and names its source", async () => {
    const book = await (await load())([{ symbol: "XAUUSD", timeframe: "5m" }]);
    expect(book["XAUUSD|5m"]).toMatchObject({ mode: "live", source: "OANDA practice XAU_USD" });
  });

  it("does not ask again on the next tick, and does once it has expired", async () => {
    const loadBook = await load();
    const want = [{ symbol: "XAUUSD", timeframe: "5m" as const }];
    await loadBook(want);
    vi.setSystemTime(NOW + 2_500);
    await loadBook(want);
    expect(candleCalls).toHaveLength(1);
    vi.setSystemTime(NOW + 91_000);
    await loadBook(want);
    expect(candleCalls).toHaveLength(2);
  });

  it("leaves a failed series out, and does not retry it every tick", async () => {
    const loadBook = await load();
    failing = true;
    const want = [{ symbol: "XAUUSD", timeframe: "5m" as const }];
    expect(await loadBook(want)).toEqual({});
    vi.setSystemTime(NOW + 2_500);
    expect(await loadBook(want)).toEqual({});
    expect(candleCalls).toHaveLength(1);
    failing = false;
    vi.setSystemTime(NOW + 15_001);
    expect(Object.keys(await loadBook(want))).toEqual(["XAUUSD|5m"]);
  });

  it("bounds the requests one tick makes and catches up on the next", async () => {
    const loadBook = await load();
    const want = ["XAUUSD", "EURUSD", "GBPUSD", "USDJPY"].flatMap((symbol) =>
      (["5m", "15m"] as const).map((timeframe) => ({ symbol, timeframe })),
    );
    expect(Object.keys(await loadBook(want))).toHaveLength(SERIES_PER_TICK);
    expect(candleCalls).toHaveLength(SERIES_PER_TICK);
    expect(Object.keys(await loadBook(want))).toHaveLength(want.length);
    expect(candleCalls).toHaveLength(want.length);
  });

  it("asks for nothing when nothing is wanted", async () => {
    expect(await loadCandleBook([])).toEqual({});
    expect(candleCalls).toHaveLength(0);
  });
});
