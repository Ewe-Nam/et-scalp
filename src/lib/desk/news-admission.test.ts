import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// About other controls, so entries are let through to reach them. The real
// policy is tested in `strategy/retirement.test.ts`.
vi.mock("../strategy/approvals", () => import("../strategy/approvals-fixture"));
vi.mock("../strategy/entry-rules", () => import("../strategy/entry-rules-fixture"));

import { INITIAL_ENGINE_STATE, type Proposal } from "../engine/types";
import { PROPOSED_NEWS_POLICY, type CalendarFailure, type CalendarResult, type NewsPolicy } from "../news/calendar";
import { calendarAt, eventAt, fmpRow, fmpWeek, MINUTE } from "../news/fixtures";
import { fmp } from "../news/fmp";
import { calendarLoader } from "../news/provider";
import { TEST_OPERATOR } from "../sim/admission-fixtures";
import { configFromStrategy } from "../strategy/assignment";
import { book, OPEN_CONFIG, series } from "../strategy/candle-fixtures";
import { ACTIVE_PARAMETERS } from "../strategy/parameters";
import { accountFixture, assignmentFixture, PROVIDER, strategyFixture } from "./a4-fixtures";
import { loopFor, setAllLoops, syncLoops } from "./loops";
import { advance, applyCommand, decideProposal, markNews, newsSymbols, seedDeskData, wantedSeries } from "./reduce";
import type { CommandContext, DeskData } from "./types";

/**
 * Master 04G.2: scheduled news, enforced where the desk decides.
 *
 * The real `advance` and `decideProposal` with a calendar handed in. Reducer
 * tests, not Durable Object integration tests. Master 04G.4 adds calendars read
 * by the FMP adapter, from invented rows and a stand-in for its server.
 */

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);
const TICK = 2_500;
beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: NOW }));
afterEach(() => void vi.useRealTimers());

const feedAt = (now: number, mid = 3750): DeskData["feed"] => ({
  status: "live", source: "test", fetchedAt: now, unsupported: [], failure: null,
  quotes: {
    XAUUSD: {
      symbol: "XAUUSD", instrument: "XAU_USD", bid: mid - 0.1, ask: mid + 0.1, mid,
      spread: 0.2, quotedAt: now, tradeable: true,
    },
  },
});

/** One running account per flag: blackout on, or off. */
function desk(blackout: boolean[], over: Partial<DeskData> = {}): DeskData {
  const strategy = strategyFixture({ ...OPEN_CONFIG, accountIds: blackout.map((_, i) => `acc-${i + 1}`) });
  return setAllLoops(
    syncLoops(
      {
        ...seedDeskData(),
        providers: [PROVIDER],
        accounts: blackout.map((_, i) => accountFixture(`acc-${i + 1}`)),
        strategies: [strategy],
        assignments: blackout.map((newsBlackout, i) =>
          assignmentFixture({
            id: `asg-${i + 1}`, accountId: `acc-${i + 1}`, configFingerprint: `a3.1:test-${i}`,
            config: { ...configFromStrategy(strategy), newsBlackout },
          }),
        ),
        accountLoops: {},
        feed: feedAt(NOW),
        ...over,
      },
      NOW,
    ),
    "Running",
    NOW,
  );
}

const market = (now = NOW) => book(series("pullback", { now, mode: "live" }));
const step = (data: DeskData, calendar: CalendarResult | null | undefined, now = NOW) =>
  advance({ ...data, feed: feedAt(now, data.feed.quotes.XAUUSD.mid) }, now, () => 0.5, TEST_OPERATOR, {
    candles: market(NOW), parameters: ACTIVE_PARAMETERS, calendar,
  });

const PROPOSAL: Proposal = {
  proposalId: "prop-000001", deskId: TEST_OPERATOR, symbol: "XAUUSD", direction: "long",
  entryType: "market", entryPrice: null, stopLoss: 3700, takeProfits: [3800],
  strategyId: "engine-strat", regime: "trend", setupScore: 0.8, createdAt: NOW, expiresAt: NOW + 60_000,
};
const propose = (data: DeskData, calendar: CalendarResult | null | undefined, proposal = PROPOSAL) =>
  decideProposal(
    { ...data, engine: { ...INITIAL_ENGINE_STATE, bound: true, lastSeenAt: NOW } },
    { type: "ingestProposal", proposal, receivedAt: NOW, deskId: TEST_OPERATOR },
    calendar,
  );

/** The same question put to both entry paths: who got in, and why not. */
const PATHS = {
  "built-in strategy": (data: DeskData, calendar: CalendarResult | null | undefined) => {
    const r = step(data, calendar);
    const d = loopFor(r.data, "acc-1")?.decisions ?? {};
    return {
      entered: r.data.positions.map((p) => p.accountId),
      reason: (d["*"] ?? d.XAUUSD)?.reason ?? null,
      events: r.events,
    };
  },
  "engine proposal": (data: DeskData, calendar: CalendarResult | null | undefined) => {
    const r = propose(data, calendar);
    const o = r.record.accounts?.find((a) => a.accountId === "acc-1")?.outcome;
    return {
      entered: r.result.data.positions.map((p) => p.accountId),
      reason: o?.kind === "rejected" ? (o.control ?? o.reason) : null,
      events: r.result.events,
    };
  },
};

const failed = (failure: CalendarFailure): CalendarResult => ({
  ok: false, provider: "test", failure,
});

describe.each(Object.entries(PATHS))("%s", (_, decide) => {
  const CASES: Array<[string, CalendarResult | null | undefined, string | null]> = [
    ["an empty but good calendar", calendarAt(NOW, []), null],
    ["a relevant event in its window", calendarAt(NOW, [eventAt(NOW + 10 * MINUTE)]), "news-event-blackout"],
    ["one just released", calendarAt(NOW, [eventAt(NOW - 10 * MINUTE, { status: "released" })]), "news-event-blackout"],
    ["one outside its window", calendarAt(NOW, [eventAt(NOW + 31 * MINUTE)]), null],
    ["an irrelevant currency", calendarAt(NOW, [eventAt(NOW, { currency: "EUR" })]), null],
    ["too small an impact", calendarAt(NOW, [eventAt(NOW, { impact: "medium" })]), null],
    ["a cancelled event", calendarAt(NOW, [eventAt(NOW, { status: "cancelled" })]), null],
    ["no calendar passed at all", undefined, "news-feed-unavailable"],
    ["none loaded", null, "news-feed-unavailable"],
    ["no provider", failed("not-configured"), "news-feed-unavailable"],
    ["a provider timeout", failed("timeout"), "news-feed-unavailable"],
    ["an invalid answer", failed("invalid"), "news-data-invalid"],
    ["a stale one", calendarAt(NOW - 21 * MINUTE, []), "news-feed-stale"],
    ["one that does not reach", calendarAt(NOW, [], { to: NOW + MINUTE }), "news-coverage-incomplete"],
    ["one with days missing", failed("incomplete"), "news-coverage-incomplete"],
    ["refused credentials", failed("unauthorized"), "news-feed-unavailable"],
    ["a rate limit", failed("rate-limited"), "news-feed-unavailable"],
  ];
  it.each(CASES)("%s", (_name, calendar, reason) => {
    // The second account has blackout off, and is never held up by the first.
    const r = decide(desk([true, false]), calendar);
    expect(r.reason).toBe(reason);
    expect([...new Set(r.entered)].sort()).toEqual(reason === null ? ["acc-1", "acc-2"] : ["acc-2"]);
  });

  /** What the desk would be handed if FMP answered with these rows. */
  const fromFmp = (rows: unknown[], status = 200) =>
    calendarLoader(fmp("test-key", async () => new Response(JSON.stringify(rows), { status })))(NOW);
  const filler = fmpWeek(Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 5));
  const at = (minutes: number) => new Date(NOW + minutes * MINUTE).toISOString().slice(0, 19).replace("T", " ");

  describe.each([["US", "USD"], ["JP", "JPY"], ["CN", "CNY"]])("through FMP, %s %s", (country, currency) => {
    it.each([
      [31, "High", null],
      [30, "High", "news-event-blackout"],
      [0, "High", "news-event-blackout"],
      [-29, "High", "news-event-blackout"],
      [-30, "High", null],
      [0, "Medium", null],
      [0, "Low", null],
      [0, "None", "news-event-blackout"],
      [0, null, "news-event-blackout"],
    ])("%i minutes ahead, rated %s", async (minutes, impact, reason) => {
      const calendar = await fromFmp([...filler, fmpRow({ date: at(minutes), country, currency, impact })]);
      const r = decide(desk([true, false]), calendar);
      expect(r.reason).toBe(reason);
      expect([...new Set(r.entered)].sort()).toEqual(reason === null ? ["acc-1", "acc-2"] : ["acc-2"]);
    });
  });

  it("through FMP, an answer that cannot be relied on refuses", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const [rows, status, reason] of [
      [[], 200, "news-coverage-incomplete"],
      [[...filler, fmpRow({ date: "soon" })], 200, "news-data-invalid"],
      [filler, 401, "news-feed-unavailable"],
      [filler, 429, "news-feed-unavailable"],
    ] as const) {
      expect(decide(desk([true]), await fromFmp([...rows], status)).reason).toBe(reason);
    }
    vi.restoreAllMocks();
  });

  it("names the event in the journal when it has no id, and says when a refresh failed", () => {
    const event = eventAt(NOW + 10 * MINUTE, { eventId: null, occurrenceId: null });
    const calendar = { ...calendarAt(NOW, [event]), refreshFailure: "timeout" } as CalendarResult;
    const row = decide(desk([true]), calendar).events.find((e) => e.type === "signal.rejected")!;
    expect(row.details).toMatchObject({
      newsOccurrenceId: null, newsTitle: "Invented release", newsCurrency: "USD", newsFailure: "timeout",
    });
  });

  it("journals a refusal with the account, the event, its window and the feed", () => {
    const r = decide(desk([true]), calendarAt(NOW, [eventAt(NOW + 10 * MINUTE)]));
    const row = r.events.find((e) => e.type === "signal.rejected")!;
    expect(row.accountId).toBe("acc-1");
    expect(row.details).toMatchObject({
      decision: "news-event-blackout", strategyId: "str-1", assignmentId: "asg-1",
      newsBlackout: true, newsProtection: "calendar", newsProvider: "test",
      newsOccurrenceId: "occ-1", newsTitle: "Invented release", newsCurrency: "USD",
      newsScheduledAt: "2026-01-02T12:10:00.000Z", newsBlackoutFrom: "2026-01-02T11:40:00.000Z",
      newsBlackoutUntil: "2026-01-02T12:40:00.000Z", newsFetchedAt: "2026-01-02T12:00:00.000Z",
      newsAgeSeconds: 0, newsDecidedAt: "2026-01-02T12:00:00.000Z", newsPolicy: "proposed-news-1",
    });
  });

  it("records on each entry whether a calendar stood behind it", () => {
    const filled = decide(desk([true, false]), calendarAt(NOW, [])).events.filter((e) => e.type === "order.filled");
    expect(Object.fromEntries(filled.map((e) => [e.accountId, [e.details.newsBlackout, e.details.newsProtection]]))).toEqual({
      "acc-1": [true, "calendar"],
      "acc-2": [false, "none"],
    });
  });

  it("uses the operator's policy, and refuses on one it cannot read", () => {
    const calendar = calendarAt(NOW, [eventAt(NOW + 100 * MINUTE)]);
    const wide: NewsPolicy = { ...PROPOSED_NEWS_POLICY, version: "operator-1", beforeMinutes: 120 };
    expect(decide(desk([true]), calendar).reason).toBeNull();
    expect(decide(desk([true], { newsPolicy: wide }), calendar).reason).toBe("news-event-blackout");
    const broken = { ...wide, beforeMinutes: "120" } as unknown as NewsPolicy;
    expect(decide(desk([true], { newsPolicy: broken }), calendar).reason).toBe("news-data-invalid");
  });
});

describe("an engine cannot talk its way past", () => {
  it("nothing in a proposal is read as news clearance", () => {
    const forged = {
      ...PROPOSAL, newsBlackout: false, news: calendarAt(NOW, []), calendar: calendarAt(NOW, []), newsProtection: "calendar",
    } as Proposal;
    const r = propose(desk([true]), null, forged);
    expect(r.result.data.positions).toHaveLength(0);
    expect(r.record.outcome).toMatchObject({ kind: "rejected", reason: "strategy-config-blocked", control: "news-feed-unavailable" });
  });
});

describe("open positions", () => {
  it.each([
    ["a blackout", calendarAt(NOW, [eventAt(NOW)])],
    ["an outage", failed("timeout")],
    ["an invalid calendar", failed("invalid")],
  ])("are still stopped out during %s", (_, calendar) => {
    const held = step(desk([true]), calendarAt(NOW, [])).data;
    expect(held.positions.length).toBeGreaterThan(0);
    const fallen = { ...held, feed: feedAt(NOW, 3600) };
    const r = step(fallen, calendar, NOW + TICK);
    expect(r.data.positions).toHaveLength(0);
    expect(r.data.closedTrades.every((t) => t.exitReason === "Stop loss")).toBe(true);
  });

  it("are still closed when the session has ended", () => {
    const held = step(desk([false]), null).data;
    const late = Date.UTC(2026, 0, 2, 23, 0, 0);
    const r = step({ ...held, feed: feedAt(late, 3600) }, null, late);
    expect(held.positions.length).toBeGreaterThan(0);
    expect(r.data.positions).toHaveLength(0);
  });
});

describe("the journal over time", () => {
  /** Run ticks for `minutes`, with whatever calendar `at` returns. */
  function run(minutes: number, at: (now: number) => CalendarResult | null) {
    let data = desk([true]);
    const rows: Array<[number, unknown, unknown]> = [];
    for (let now = NOW; now < NOW + minutes * MINUTE; now += 10_000) {
      const r = step(data, at(now), now);
      for (const e of r.events) {
        if (e.type === "signal.rejected" && String(e.details.decision).startsWith("news-")) {
          rows.push([(now - NOW) / MINUTE, e.details.decision, e.details.newsScheduledAt ?? null]);
        }
      }
      data = r.data;
    }
    return rows;
  }
  const event = eventAt(NOW + 10 * MINUTE);

  it("has one line for one event, however often it is repeated", () => {
    expect(run(20, (now) => calendarAt(now, [event]))).toHaveLength(1);
    expect(run(20, (now) => calendarAt(now, [event, { ...event }]))).toHaveLength(1);
  });

  it("has a second when the event is moved, and the block ends when it is withdrawn", () => {
    const moved = eventAt(NOW + 25 * MINUTE);
    const rows = run(20, (now) => calendarAt(now, now < NOW + 8 * MINUTE ? [event] : now < NOW + 15 * MINUTE ? [moved] : []));
    expect(rows).toEqual([
      [0, "news-event-blackout", "2026-01-02T12:10:00.000Z"],
      [8, "news-event-blackout", "2026-01-02T12:25:00.000Z"],
    ]);
    const cleared = step(desk([true]), calendarAt(NOW, []));
    expect(cleared.data.positions.length).toBeGreaterThan(0);
  });

  it("tells events with no id apart by name, currency and time", () => {
    const bare = (over = {}) => eventAt(NOW + 10 * MINUTE, { eventId: null, occurrenceId: null, ...over });
    expect(run(10, (now) => calendarAt(now, [bare()]))).toHaveLength(1);
    for (const next of [{ title: "Another" }, { currency: "JPY" }, { scheduledAt: NOW + 20 * MINUTE }]) {
      expect(run(10, (now) => calendarAt(now, [bare(now < NOW + 5 * MINUTE ? {} : next)]))).toHaveLength(2);
    }
  });

  it("tells an outage from a blackout", () => {
    const rows = run(12, (now) => (now < NOW + 6 * MINUTE ? failed("timeout") : calendarAt(now, [event])));
    expect(rows.map((r) => r[1])).toEqual(["news-feed-unavailable", "news-event-blackout"]);
  });
});

describe("what the operator controls and sees", () => {
  const ctx: CommandContext = { operatorId: TEST_OPERATOR, now: NOW, assignmentFingerprint: "a3.1:x" };

  it("a policy is checked, versioned by the desk and journalled", () => {
    const policy = { ...PROPOSED_NEWS_POLICY, beforeMinutes: 60, version: "proposed-news-1" };
    const r = applyCommand(desk([true]), { type: "setNewsPolicy", policy }, ctx);
    expect(r.data.newsPolicy).toMatchObject({ beforeMinutes: 60, version: "operator-2026-01-02T120000.000Z" });
    expect(r.events[0]).toMatchObject({ type: "config.changed", details: { previous: "proposed-news-1", byOperator: true } });
    const before = desk([true]);
    const bad = applyCommand(before, { type: "setNewsPolicy", policy: { ...policy, afterMinutes: -1 } }, ctx);
    expect(bad.data).toBe(before);
    expect(bad.events).toHaveLength(0);
  });

  it("switching blackout off is journalled as unprotected, once, and never happens by itself", () => {
    const data = desk([true]);
    const a = data.assignments![0];
    const edit = (d: DeskData, newsBlackout: boolean) =>
      applyCommand(d, { type: "upsertAssignment", assignment: { ...a, config: { ...a.config, newsBlackout } } }, ctx);
    const off = edit(data, false);
    expect(off.events).toHaveLength(1);
    expect(off.events[0]).toMatchObject({
      type: "config.changed", severity: "warning", accountId: "acc-1",
      details: { assignmentId: "asg-1", newsBlackout: false, byOperator: true },
    });
    expect(edit(off.data, false).events).toHaveLength(0);
    expect(edit(off.data, true).events[0].severity).toBe("info");

    const ran = step(data, failed("timeout")).data;
    expect(ran.assignments![0].config.newsBlackout).toBe(true);
  });

  it("the desk shows the calendar only while a running account uses it", () => {
    expect(newsSymbols(desk([true, false]))).toEqual(["XAUUSD"]);
    expect(newsSymbols(desk([false]))).toEqual([]);
    expect(newsSymbols(setAllLoops(desk([true]), "Paused", NOW))).toEqual([]);
    expect(markNews(desk([true]), failed("not-configured"), NOW).news).toMatchObject({
      problem: "news-feed-unavailable", failure: "not-configured", next: null,
    });
    const shown = markNews(desk([true]), calendarAt(NOW, [eventAt(NOW + 60 * MINUTE)]), NOW);
    expect(shown.news).toMatchObject({ problem: null, next: { title: "Invented release" } });
    expect(markNews({ ...shown, ...desk([false]), news: shown.news }, null, NOW).news).toBeNull();
  });

  it("candles are fetched for a blackout account only when its calendar is good", () => {
    const want = (c: CalendarResult | null) => wantedSeries(desk([true]), ACTIVE_PARAMETERS, NOW, c).length;
    expect([want(null), want(failed("timeout")), want(calendarAt(NOW, []))]).toEqual([0, 0, 1]);
  });
});
