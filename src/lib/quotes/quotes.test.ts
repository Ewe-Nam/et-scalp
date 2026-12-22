import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({}) as Record<string, string>);
vi.mock("cloudflare:workers", () => ({ env }));

import { precisionProblem } from "./providers/oanda";
import { loadQuotes } from "./server";

/** The quote loader against a stubbed OANDA. No request leaves the machine. */

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);
type Price = Record<string, unknown>;
let prices: Price[];
let answer: () => Response | Promise<Response>;

const price = (over: Price = {}): Price => ({
  instrument: "XAU_USD", time: String(NOW / 1000), tradeable: true,
  bids: [{ price: "4000.140" }, { price: "4000.010" }], asks: [{ price: "4000.550" }, { price: "4000.680" }],
  closeoutBid: "3997.970", closeoutAsk: "4002.720", ...over,
});

beforeEach(() => {
  env.OANDA_API_TOKEN = "fixture";
  env.OANDA_ACCOUNT_ID = "fixture";
  prices = [price()];
  answer = () => Response.json({ prices });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("caches", {});
  vi.stubGlobal("fetch", async (url: string) =>
    url.endsWith("/instruments")
      ? Response.json({ instruments: [{ name: "XAU_USD", displayPrecision: 3 }, { name: "EUR_USD" }] })
      : answer());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const read = async () => {
  const r = await loadQuotes();
  if (!r.ok) throw new Error(r.kind);
  return r.snapshot;
};

describe("reading prices", () => {
  it("takes the top of the book and its own timestamp", async () => {
    const s = await read();
    expect(s.quotes.XAUUSD).toMatchObject({ bid: 4000.14, ask: 4000.55, quotedAt: NOW, tradeable: true });
    expect(s.problems).toEqual({});
  });

  const cases: Array<[string, Price, string]> = [
    // The closeout price is there each time, and is not a substitute.
    ["no ask", { asks: [] }, "quote-side-missing"],
    ["no bid", { bids: undefined }, "quote-side-missing"],
    ["text for a price", { bids: [{ price: "n/a" }] }, "quote-side-missing"],
    ["crossed", { asks: [{ price: "4000.100" }] }, "quote-invalid"],
    ["zero", { bids: [{ price: "0" }] }, "quote-invalid"],
    ["no time", { time: undefined }, "quote-invalid"],
    ["finer than the instrument quotes", { bids: [{ price: "4000.1401" }] }, "quote-precision"],
  ];
  it.each(cases)("%s is refused by name and gives no quote", async (_n, over, problem) => {
    prices = [price(over)];
    const s = await read();
    expect(s.quotes).toEqual({});
    expect(s.problems).toEqual({ XAUUSD: problem });
    expect(s.unsupported).toContain("XAUUSD");
  });

  it("refuses an instrument whose precision was never stated", async () => {
    prices = [price({ instrument: "EUR_USD", bids: [{ price: "1.06862" }], asks: [{ price: "1.06868" }] })];
    expect((await read()).problems).toEqual({ EURUSD: "quote-precision" });
  });

  it("checks that a point can be measured at all", () => {
    expect(precisionProblem("XAUUSD", ["4000.14"], 2)).toBe(false);
    expect(precisionProblem("XAUUSD", ["4000.1"], 1)).toBe(true);
    expect(precisionProblem("EURUSD", ["1.0686"], 4)).toBe(true);
    expect(precisionProblem("US30", ["49949.9"], 1)).toBe(false);
  });

  it.each([[401, "unauthorized"], [404, "misconfigured"], [429, "rate-limited"], [503, "unavailable"]])(
    "HTTP %i is %s", async (status, kind) => {
      answer = () => new Response("no", { status });
      expect(await loadQuotes()).toEqual({ ok: false, kind });
    });

  it("gives up on a feed that accepts the request and never answers", async () => {
    // The timer itself is the platform's; here it has already run out.
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => AbortSignal.abort());
    vi.stubGlobal("fetch", (_u: string, init: RequestInit) =>
      new Promise((_, reject) => {
        if (init.signal?.aborted) reject(new Error("aborted"));
      }));
    expect(await loadQuotes()).toEqual({ ok: false, kind: "unavailable" });
    expect(AbortSignal.timeout).toHaveBeenCalledWith(5_000);
  });
});
