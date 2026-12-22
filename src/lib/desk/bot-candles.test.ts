/**
 * The Durable Object class handing candles to its own tick. (Master 04G.)
 *
 * Runs the real `DeskBot` under vitest against in-memory storage, with the
 * feed, the candle loader and the approval mocked. It shows the wiring and
 * where the I/O sits. It is not a workerd integration test.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  env: {},
  DurableObject: class {
    constructor(
      protected ctx: unknown,
      protected env: unknown,
    ) {}
  },
}));
const io = vi.hoisted(() => ({ quotes: vi.fn(), candles: vi.fn() }));
vi.mock("../quotes/server", () => ({ loadQuotes: io.quotes }));
vi.mock("../quotes/candles", () => ({ loadCandleBook: io.candles }));
// Stands in for the operator's approval, which the build does not have.
vi.mock("../strategy/parameters", async (original) => {
  const real = await original<typeof import("../strategy/parameters")>();
  return { ...real, ACTIVE_PARAMETERS: real.PROPOSED_PARAMETERS };
});

import { TEST_OPERATOR } from "../sim/admission-fixtures";
import { book, OPEN_CONFIG, series } from "../strategy/candle-fixtures";
import { accountFixture, fakeStore, PROVIDER, strategyFixture } from "./a4-fixtures";
import { DeskBot } from "./bot";
import { setAllLoops, syncLoops } from "./loops";
import { seedDeskData } from "./reduce";
import { STATE_KEY } from "./schema";
import type { DeskData } from "./types";

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => void vi.useRealTimers());

function boot() {
  const data = setAllLoops(
    syncLoops(
      {
        ...seedDeskData(),
        providers: [PROVIDER],
        accounts: [accountFixture("acc-1")],
        strategies: [strategyFixture({ ...OPEN_CONFIG, accountIds: ["acc-1"] })],
        accountLoops: {},
      },
      NOW,
    ),
    "Running",
    NOW,
  );
  const store = fakeStore({ [STATE_KEY]: data, deskId: TEST_OPERATOR });
  const gate = { held: 0 };
  const statement = { bind: () => statement, all: async () => ({ results: [] }) };
  const storage = {
    ...store,
    put: (key: string | Record<string, unknown>, value?: unknown) =>
      store.put(typeof key === "string" ? { [key]: value } : key),
    getAlarm: async () => null,
    setAlarm: async () => {},
    deleteAlarm: async () => {},
  };
  const ctx = {
    storage,
    blockConcurrencyWhile: async <T>(fn: () => Promise<T>): Promise<T> => {
      gate.held += 1;
      try {
        return await fn();
      } finally {
        gate.held -= 1;
      }
    },
  };
  const env = { DB: { prepare: () => statement, batch: async () => [] } };
  return { bot: new DeskBot(ctx as never, env as never), store, gate };
}

const quotes = {
  ok: true,
  snapshot: {
    source: "test", fetchedAt: NOW, unsupported: [],
    quotes: {
      XAUUSD: {
        symbol: "XAUUSD", instrument: "XAU_USD", bid: 3749.9, ask: 3750.1, mid: 3750,
        spread: 0.2, quotedAt: NOW, tradeable: true,
      },
    },
  },
};

it("loads the candles its accounts need outside the gate, and trades on them", async () => {
  const { bot, store, gate } = boot();
  io.quotes.mockResolvedValue(quotes);
  let heldDuringLoad = -1;
  io.candles.mockImplementation(async () => {
    heldDuringLoad = gate.held;
    return book(series("pullback", { now: NOW, mode: "live" }));
  });
  await bot.alarm();

  expect(io.candles).toHaveBeenCalledWith([{ symbol: "XAUUSD", timeframe: "5m" }]);
  expect(heldDuringLoad).toBe(0);
  const after = (await store.get<DeskData>(STATE_KEY))!;
  expect(after.positions.length).toBeGreaterThan(0);
  expect(after.positions.every((p) => p.accountId === "acc-1" && p.direction === "long")).toBe(true);
});

it("asks for no candles when the feed is not live", async () => {
  const { bot, store } = boot();
  io.candles.mockClear();
  io.quotes.mockResolvedValue({ ok: false, kind: "unavailable" });
  await bot.alarm();
  expect(io.candles).not.toHaveBeenCalled();
  expect((await store.get<DeskData>(STATE_KEY))!.positions).toHaveLength(0);
});
