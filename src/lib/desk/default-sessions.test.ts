import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// About other controls, so entries are let through to reach them. The real
// policy is tested in `strategy/retirement.test.ts`.
vi.mock("../strategy/approvals", () => import("../strategy/approvals-fixture"));
vi.mock("../strategy/entry-rules", () => import("../strategy/entry-rules-fixture"));

import { INITIAL_ENGINE_STATE, type Proposal } from "../engine/types";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import { configFromStrategy } from "../strategy/assignment";
import { book, OPEN_CONFIG, series } from "../strategy/candle-fixtures";
import { blankProfile } from "../strategy/defaults";
import { ACTIVE_PARAMETERS } from "../strategy/parameters";
import type { BrokerAccount, ClosedTrade, StrategyProfile } from "../types";
import { accountFixture, assignmentFixture, PROVIDER, strategyFixture } from "./a4-fixtures";
import { loopFor, setAllLoops, syncLoops } from "./loops";
import { advance, decideProposal, seedDeskData } from "./reduce";
import type { DeskData } from "./types";

/**
 * Master 04G.3: the default sessions, at the desk's own admission.
 *
 * A session being open is one condition among several. Reducer tests, not
 * Durable Object integration tests.
 */

const SESSIONS = blankProfile("new").sessions;
const TOKYO = Date.UTC(2026, 0, 6, 3);
const LONDON = Date.UTC(2026, 0, 6, 10);
const NEW_YORK = Date.UTC(2026, 0, 6, 19);
const CLOSED = Date.UTC(2026, 0, 6, 23);

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: LONDON }));
afterEach(() => void vi.useRealTimers());

interface Setup {
  config?: Partial<StrategyProfile>;
  account?: Partial<BrokerAccount>;
  spread?: number;
  closedTrades?: ClosedTrade[];
}

function desk(now: number, { config, account, spread = 0.2, closedTrades = [] }: Setup = {}): DeskData {
  vi.setSystemTime(now);
  const strategy = strategyFixture({ ...OPEN_CONFIG, sessions: [...SESSIONS], ...config, accountIds: ["acc-1"] });
  return setAllLoops(
    syncLoops(
      {
        ...seedDeskData(),
        providers: [PROVIDER],
        accounts: [accountFixture("acc-1", account)],
        strategies: [strategy],
        assignments: [assignmentFixture({ config: configFromStrategy(strategy) })],
        accountLoops: {},
        closedTrades,
        feed: {
          status: "live", source: "test", fetchedAt: now, unsupported: [], failure: null,
          quotes: {
            XAUUSD: {
              symbol: "XAUUSD", instrument: "XAU_USD", mid: 3750, bid: 3750 - spread / 2,
              ask: 3750 + spread / 2, spread, quotedAt: now, tradeable: true,
            },
          },
        },
      },
      now,
    ),
    "Running",
    now,
  );
}

const tick = (data: DeskData, now: number, candlesAt = now) =>
  advance(data, now, () => 0.5, TEST_OPERATOR, {
    candles: book(series("pullback", { now: candlesAt, mode: "live" })), parameters: ACTIVE_PARAMETERS, calendar: null,
  });

const PATHS = {
  "built-in strategy": (now: number, setup?: Setup) => {
    const { data } = tick(desk(now, setup), now);
    const loop = loopFor(data, "acc-1")!;
    const d = loop.decisions ?? {};
    // A breached limit halts the loop before a strategy is asked anything.
    const halted = loop.halt?.reason ?? null;
    return { entered: data.positions.length > 0, reason: halted ?? (d["*"] ?? d.XAUUSD)?.reason ?? null };
  },
  "engine proposal": (now: number, setup?: Setup) => {
    const proposal: Proposal = {
      proposalId: "prop-000001", deskId: TEST_OPERATOR, symbol: "XAUUSD", direction: "long",
      entryType: "market", entryPrice: null, stopLoss: 3700, takeProfits: [3800],
      strategyId: "engine-strat", regime: "trend", setupScore: 0.8, createdAt: now, expiresAt: now + 60_000,
    };
    const bound = { ...desk(now, setup), engine: { ...INITIAL_ENGINE_STATE, bound: true, lastSeenAt: now } };
    const r = decideProposal(bound, { type: "ingestProposal", proposal, receivedAt: now, deskId: TEST_OPERATOR }, null);
    const o = r.record.accounts?.[0]?.outcome ?? r.record.outcome;
    return {
      entered: r.result.data.positions.length > 0,
      reason: o.kind === "rejected" ? (o.control ?? o.reason) : null,
    };
  },
};

const loss: ClosedTrade = {
  id: "ct-1", ticket: 1, accountId: "acc-1", symbol: "XAUUSD", direction: "long", lots: 0.1,
  entryPrice: 3750, exitPrice: 3700, openedAt: new Date(LONDON - 7_200_000).toISOString(),
  closedAt: new Date(LONDON - 3_600_000).toISOString(), pnl: -5_000, rMultiple: -1, strategyId: "str-1",
  exitReason: "Stop loss",
} as unknown as ClosedTrade;

describe.each(Object.entries(PATHS))("%s", (_, decide) => {
  it("may enter in each default session, and not outside them all", () => {
    for (const now of [TOKYO, LONDON, NEW_YORK]) expect(decide(now)).toEqual({ entered: true, reason: null });
    expect(decide(CLOSED)).toEqual({ entered: false, reason: "outside-session" });
  });

  it("an explicit London and New York choice still excludes Tokyo", () => {
    const config = { sessions: ["London", "New York"] } as Setup["config"];
    expect(decide(TOKYO, { config })).toEqual({ entered: false, reason: "outside-session" });
    expect(decide(LONDON, { config }).entered).toBe(true);
    expect(decide(NEW_YORK, { config }).entered).toBe(true);
  });

  it.each([
    ["news", { config: { newsBlackout: true } }, /^news-feed-unavailable$/],
    ["spread", { spread: 5 }, /^spread-too-wide$/],
    ["account eligibility", { account: { automationEligibility: undefined } }, /^(automation-not-permitted|eligibility-missing)$/],
    ["risk", { closedTrades: [loss] }, /^(daily-loss|limit-halt)$/],
  ] as Array<[string, Setup, RegExp]>)("%s still refuses while a session is open", (_name, setup, reason) => {
    const r = decide(LONDON, setup);
    expect(r.entered).toBe(false);
    expect(String(r.reason)).toMatch(reason);
  });
});

describe("an open position", () => {
  it("is still stopped out after every default session has closed", () => {
    const held = tick(desk(NEW_YORK), NEW_YORK).data;
    expect(held.positions.length).toBeGreaterThan(0);
    const xau = held.feed.quotes.XAUUSD;
    const fallen = { ...held, feed: { ...held.feed, fetchedAt: CLOSED, quotes: { XAUUSD: { ...xau, mid: 3600, bid: 3599.9, ask: 3600.1, quotedAt: CLOSED } } } };
    const { data } = tick(fallen, CLOSED);
    expect(data.positions).toHaveLength(0);
    expect(data.closedTrades.length).toBeGreaterThan(0);
  });
});
