import { describe, expect, it } from "vitest";
import {
  blackoutWindow,
  CALENDAR_MAX_AGE_MS,
  newsGuard,
  newsStatus,
  PROPOSED_NEWS_POLICY as POLICY,
  readPolicy,
  type CalendarEvent,
  type CalendarResult,
} from "./calendar";
import { calendarAt, eventAt, MINUTE } from "./fixtures";

const NOW = Date.UTC(2026, 0, 6, 1, 0, 0);
const HOUR = 60 * MINUTE;
const ask = (events: CalendarEvent[], now = NOW, policy: unknown = POLICY, symbol = "XAUUSD") =>
  newsGuard(true, { calendar: calendarAt(NOW, events), policy }, symbol, now);
const blocked = (over: Partial<CalendarEvent>, policy: unknown = POLICY, symbol = "XAUUSD") =>
  ask([eventAt(NOW, over)], NOW, policy, symbol).reason === "news-event-blackout";

describe("the blackout window", () => {
  it("opens 30 minutes before and closes 30 minutes after, to the millisecond", () => {
    const release = NOW + 5 * MINUTE;
    const at = (t: number) =>
      newsGuard(true, { calendar: calendarAt(t, [eventAt(release)]), policy: POLICY }, "XAUUSD", t).reason;
    expect(at(release - 30 * MINUTE - 1)).toBeNull();
    expect(at(release - 30 * MINUTE)).toBe("news-event-blackout");
    expect(at(release)).toBe("news-event-blackout");
    expect(at(release + 30 * MINUTE - 1)).toBe("news-event-blackout");
    // Past, and no longer in force: an old event does not linger.
    expect(at(release + 30 * MINUTE)).toBeNull();
  });

  it("is the operator's to set", () => {
    const wide = { ...POLICY, version: "operator-1", beforeMinutes: 120, afterMinutes: 0 };
    expect(ask([eventAt(NOW + 2 * HOUR)], NOW, wide).reason).toBe("news-event-blackout");
    expect(ask([eventAt(NOW)], NOW, wide).reason).toBeNull();
  });

  it("covers the whole UTC day when the time is not confirmed", () => {
    const day = Date.UTC(2026, 0, 6);
    for (const timing of ["tentative", "all-day"] as const) {
      expect(blackoutWindow(eventAt(day + 9 * HOUR, { timing }), POLICY)).toEqual({
        from: day - 30 * MINUTE,
        until: day + 24 * HOUR + 30 * MINUTE,
      });
    }
  });

  it("names the event, its window and the feed", () => {
    const v = ask([eventAt(NOW + 10 * MINUTE)]);
    expect(v.protection).toBe("calendar");
    expect(v.details).toEqual({
      newsProtection: "calendar", newsProvider: "test", newsFetchedAt: "2026-01-06T01:00:00.000Z",
      newsAgeSeconds: 0, newsFailure: null, newsPolicy: "proposed-news-1",
      newsDecidedAt: "2026-01-06T01:00:00.000Z", newsEventId: "evt-1", newsOccurrenceId: "occ-1",
      newsTitle: "Invented release", newsCurrency: "USD", newsImpact: "high", newsTiming: "exact",
      newsScheduledAt: "2026-01-06T01:10:00.000Z", newsBlackoutFrom: "2026-01-06T00:40:00.000Z",
      newsBlackoutUntil: "2026-01-06T01:40:00.000Z",
    });
  });

  it("of two events, reports the one that ends last", () => {
    const v = ask([
      eventAt(NOW + 20 * MINUTE, { occurrenceId: "late" }),
      eventAt(NOW - 20 * MINUTE, { occurrenceId: "early" }),
    ]);
    expect(v.details.newsOccurrenceId).toBe("late");
  });
});

describe("which events matter", () => {
  it("for gold: dollar, yen and yuan, high impact", () => {
    for (const currency of ["USD", "JPY", "CNY"]) expect(blocked({ currency })).toBe(true);
    expect(blocked({ currency: "EUR" })).toBe(false);
    for (const impact of ["none", "low", "medium"] as const) expect(blocked({ impact })).toBe(false);
  });

  it("doubt counts against entering", () => {
    expect(blocked({ impact: "unrated" })).toBe(true);
    expect(blocked({ currency: null })).toBe(true);
    // A symbol the policy does not mention heeds every currency.
    expect(blocked({ currency: "SEK" }, POLICY, "EURUSD")).toBe(true);
  });

  it("follows the operator's impact, currency and category choices", () => {
    expect(blocked({ impact: "medium" }, { ...POLICY, minImpact: "medium" })).toBe(true);
    expect(blocked({ impact: "unrated" }, { ...POLICY, includeUnrated: false })).toBe(false);
    expect(blocked({ currency: "EUR" }, { ...POLICY, currencies: { XAUUSD: ["EUR"] } })).toBe(true);
    const quiet = { ...POLICY, ignoredCategories: ["Housing"] };
    expect(blocked({ category: "Housing" }, quiet)).toBe(false);
    expect(blocked({ category: null }, quiet)).toBe(true);
  });

  it("follows the event's status", () => {
    expect(blocked({ status: "cancelled" })).toBe(false);
    expect(blocked({ status: "released" })).toBe(true);
  });
});

describe("a calendar that cannot be vouched for refuses", () => {
  const reason = (calendar: CalendarResult | null, now = NOW, policy: unknown = POLICY) =>
    newsGuard(true, { calendar, policy }, "XAUUSD", now);

  it("missing, for whatever cause", () => {
    expect(newsGuard(true, undefined, "XAUUSD", NOW).reason).toBe("news-feed-unavailable");
    expect(reason(null).details.newsFailure).toBe("not-loaded");
    for (const failure of ["not-configured", "unauthorized", "rate-limited", "timeout", "unavailable"] as const) {
      const v = reason({ ok: false, provider: "test", failure });
      expect(v).toMatchObject({ reason: "news-feed-unavailable", protection: "unavailable" });
      expect(v.details.newsFailure).toBe(failure);
    }
  });

  it("invalid", () => {
    expect(reason({ ok: false, provider: "test", failure: "invalid" }).reason).toBe("news-data-invalid");
    expect(reason(calendarAt(NOW, [], { fetchedAt: NaN })).reason).toBe("news-data-invalid");
    expect(reason(calendarAt(NOW, [], { fetchedAt: NOW + 2 * MINUTE })).reason).toBe("news-data-invalid");
    expect(reason(calendarAt(NOW, [], { events: null })).reason).toBe("news-data-invalid");
    expect(reason(calendarAt(NOW, []), NOW, { ...POLICY, beforeMinutes: -1 }).reason).toBe("news-data-invalid");
  });

  it("stale", () => {
    expect(reason(calendarAt(NOW, []), NOW + CALENDAR_MAX_AGE_MS).reason).toBeNull();
    expect(reason(calendarAt(NOW, []), NOW + CALENDAR_MAX_AGE_MS + 1).reason).toBe("news-feed-stale");
  });

  it("not covering the window on either side", () => {
    expect(reason(calendarAt(NOW, [], { to: NOW + 30 * MINUTE - 1 })).reason).toBe("news-coverage-incomplete");
    expect(reason(calendarAt(NOW, [], { to: NOW + 30 * MINUTE })).reason).toBeNull();
    expect(reason(calendarAt(NOW, [], { from: NOW - 30 * MINUTE + 1 })).reason).toBe("news-coverage-incomplete");
  });

  it("switched off is recorded as no protection, whatever the calendar says", () => {
    const v = newsGuard(false, { calendar: calendarAt(NOW, [eventAt(NOW)]), policy: POLICY }, "XAUUSD", NOW);
    expect(v).toEqual({ protection: "none", reason: null, details: { newsProtection: "none" } });
  });
});

describe("an operator's policy", () => {
  it("is read strictly", () => {
    expect(readPolicy(POLICY)).toEqual(POLICY);
    const bad: unknown[] = [
      null, "x", {}, { ...POLICY, minImpact: "none" }, { ...POLICY, beforeMinutes: 241 },
      { ...POLICY, afterMinutes: 1.5 }, { ...POLICY, beforeMinutes: 0, afterMinutes: 0 },
      { ...POLICY, currencies: { XAUUSD: [] } }, { ...POLICY, currencies: { XAUUSD: ["usd"] } },
      { ...POLICY, currencies: [] }, { ...POLICY, includeUnrated: "yes" }, { ...POLICY, version: "a b" },
      { ...POLICY, ignoredCategories: [1] },
    ];
    for (const p of bad) expect(readPolicy(p), JSON.stringify(p)).toBeNull();
  });
});

describe("what the operator sees", () => {
  it("the next relevant event, or the problem", () => {
    const events = [
      eventAt(NOW + 3 * HOUR, { title: "Third" }),
      eventAt(NOW + HOUR, { title: "Euro only", currency: "EUR" }),
      eventAt(NOW + 2 * HOUR, { title: "Second" }),
    ];
    const input = { calendar: calendarAt(NOW, events), policy: undefined };
    expect(newsStatus(input, ["XAUUSD"], NOW)).toEqual({
      provider: "test", problem: null, failure: null, fetchedAt: NOW,
      next: { title: "Second", currency: "USD", scheduledAt: NOW + 2 * HOUR },
    });
    expect(newsStatus(input, ["XAUUSD"], NOW + HOUR)).toMatchObject({ problem: "news-feed-stale", next: null });
  });
});
