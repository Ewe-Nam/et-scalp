/**
 * The Durable Object class handing candles, and since 04G.2 the economic
 * calendar, to its own decisions. (Master 04G.)
 *
 * Runs the real `DeskBot` under vitest against in-memory storage, with the
 * feed and the candle loader mocked, on the build's own active parameters. It shows the wiring and
 * where the I/O sits. It is not a workerd integration test.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// About other controls, so entries are let through to reach them. The real
// policy is tested in `strategy/retirement.test.ts`.
const policy = vi.hoisted(() => ({ real: false }));
vi.mock("../strategy/entry-rules", () => import("../strategy/entry-rules-fixture"));
vi.mock("../strategy/approvals", async (original) => {
  const real = await original<typeof import("../strategy/approvals")>();
  const open = await import("../strategy/approvals-fixture");
  return { get STRATEGY_APPROVALS() { return (policy.real ? real : open).STRATEGY_APPROVALS; } };
});

vi.mock("cloudflare:workers", () => ({
  env: {},
  DurableObject: class {
    constructor(
      protected ctx: unknown,
      protected env: unknown,
    ) {}
  },
}));
const io = vi.hoisted(() => ({ quotes: vi.fn(), candles: vi.fn(), calendar: vi.fn() }));
vi.mock("../quotes/server", () => ({ loadQuotes: io.quotes }));
vi.mock("../quotes/candles", () => ({ loadCandleBook: io.candles }));
vi.mock("../news/server", () => ({ loadCalendar: io.calendar }));

import { INITIAL_ENGINE_STATE } from "../engine/types";
import { calendarAt, eventAt } from "../news/fixtures";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import { book, OPEN_CONFIG, series } from "../strategy/candle-fixtures";
import { accountFixture, fakeStore, PROVIDER, strategyFixture } from "./a4-fixtures";
import { DeskBot } from "./bot";
import { setAllLoops, syncLoops } from "./loops";
import { seedDeskData } from "./reduce";
import { STATE_KEY } from "./schema";
import type { StrategyProfile } from "../types";
import type { DeskData } from "./types";

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => void vi.useRealTimers());

function boot(config: Partial<StrategyProfile> = {}, over: Partial<DeskData> = {}) {
  const data = setAllLoops(
    syncLoops(
      {
        ...seedDeskData(),
        providers: [PROVIDER],
        accounts: [accountFixture("acc-1")],
        strategies: [strategyFixture({ ...OPEN_CONFIG, ...config, accountIds: ["acc-1"] })],
        accountLoops: {},
        ...over,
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

it("opens nothing on the real policy, and stores why", async () => {
  policy.real = true;
  try {
    const { bot, store } = boot();
    io.quotes.mockResolvedValue(quotes);
    io.candles.mockResolvedValue(book(series("pullback", { now: NOW, mode: "live" })));
    await bot.alarm();
    const after = (await store.get<DeskData>(STATE_KEY))!;
    expect(after.positions).toHaveLength(0);
    expect(after.accountLoops?.["acc-1"]?.decisions?.["*"]?.reason).toBe("strategy-retired");
  } finally {
    policy.real = false;
  }
});

it("asks for no candles when the feed is not live", async () => {
  const { bot, store } = boot();
  io.candles.mockClear();
  io.quotes.mockResolvedValue({ ok: false, kind: "unavailable" });
  await bot.alarm();
  expect(io.candles).not.toHaveBeenCalled();
  expect((await store.get<DeskData>(STATE_KEY))!.positions).toHaveLength(0);
});

describe("the economic calendar", () => {
  const proposal = {
    proposalId: "prop-000001", deskId: TEST_OPERATOR, symbol: "XAUUSD", direction: "long",
    entryType: "market", entryPrice: null, stopLoss: 3700, takeProfits: [3800],
    strategyId: "engine-strat", regime: "trend", setupScore: 0.8, createdAt: NOW, expiresAt: NOW + 60_000,
  };
  const live: DeskData["feed"] = { ...quotes.snapshot, status: "live", failure: null };
  const bound = { feed: live, engine: { ...INITIAL_ENGINE_STATE, bound: true, lastSeenAt: NOW } };
  const paths = {
    tick: async (config: Partial<StrategyProfile>) => {
      const b = boot(config);
      await b.bot.alarm();
      return b;
    },
    proposal: async (config: Partial<StrategyProfile>) => {
      const b = boot(config, bound);
      await b.bot.fetch(
        new Request(`https://desk.internal/proposal?desk=${TEST_OPERATOR}`, {
          method: "POST",
          body: JSON.stringify({ proposal, receivedAt: NOW, calendar: calendarAt(NOW, []) }),
        }),
      );
      return b;
    },
  };
  beforeEach(() => {
    io.calendar.mockReset();
    io.quotes.mockResolvedValue(quotes);
    io.candles.mockResolvedValue(book(series("pullback", { now: NOW, mode: "live" })));
  });
  const opened = async (b: ReturnType<typeof boot>) =>
    (await b.store.get<DeskData>(STATE_KEY))!.positions.length > 0;

  it.each(Object.entries(paths))("%s: loaded outside the gate, and obeyed", async (_, act) => {
    let held = -1;
    let gate: { held: number } | null = null;
    io.calendar.mockImplementation(async () => {
      held = gate?.held ?? 0;
      return calendarAt(NOW, []);
    });
    const clear = await act({ newsBlackout: true });
    gate = clear.gate;
    expect(io.calendar).toHaveBeenCalledTimes(1);
    expect(held).toBe(0);
    expect(await opened(clear)).toBe(true);

    io.calendar.mockResolvedValue(calendarAt(NOW, [eventAt(NOW)]));
    expect(await opened(await act({ newsBlackout: true }))).toBe(false);
    // A provider that is down is a value, not an exception, and not clearance.
    io.calendar.mockResolvedValue({ ok: false, provider: "test", failure: "timeout" });
    expect(await opened(await act({ newsBlackout: true }))).toBe(false);
  });

  it.each(Object.entries(paths))("%s: not asked for when blackout is off", async (_, act) => {
    expect(await opened(await act({ newsBlackout: false }))).toBe(true);
    expect(io.calendar).not.toHaveBeenCalled();
  });
});
