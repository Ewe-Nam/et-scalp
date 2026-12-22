import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { credentialsFrom, fxstreet, MAX_BYTES, MAX_EVENTS, normalise, normaliseAll } from "./fxstreet";
import { CalendarError, calendarLoader, rangeFor, REFRESH_MS, RETRY_MS } from "./provider";
import { newsGuard } from "./calendar";

/**
 * Against invented rows in the shape of FXStreet's published `EventDate`, and
 * a stand-in for its server. The real service has not been called.
 */

const NOW = Date.UTC(2026, 0, 6, 1, 0, 0);
const RANGE = rangeFor(NOW);
const row = (over: Record<string, unknown> = {}) => ({
  id: "4fe1bd69-acce-4b24-9d54-f45c81708d29", eventId: "884ba498-c96b-4f3f-8797-0c711fc09248",
  dateUtc: "2026-01-06T13:30:00Z", periodDateUtc: null, periodType: "MONTH", actual: null,
  revised: null, consensus: 0.2, ratioDeviation: null, previous: 0.4, isBetterThanExpected: null,
  name: "Invented Sales (MoM)", countryCode: "US", currencyCode: "USD", unit: "%", potency: "ZERO",
  volatility: "HIGH", isAllDay: false, isTentative: false, isPreliminary: false, isReport: false,
  isSpeech: false, lastUpdated: 1767600000, ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("reading an event", () => {
  it("a full one", () => {
    expect(normalise(row())).toEqual({
      provider: "fxstreet", eventId: "884ba498-c96b-4f3f-8797-0c711fc09248",
      occurrenceId: "4fe1bd69-acce-4b24-9d54-f45c81708d29", title: "Invented Sales (MoM)",
      country: "US", currency: "USD", category: null, scheduledAt: Date.UTC(2026, 0, 6, 13, 30),
      timing: "exact", impact: "high", status: "scheduled", actual: null, forecast: 0.2,
      previous: 0.4, updatedAt: 1767600000000, url: null,
    });
  });

  it("missing optional fields stay missing", () => {
    const { id, eventId, dateUtc, name } = row();
    expect(normalise({ id, eventId, dateUtc, name })).toMatchObject({
      country: null, currency: null, impact: "unrated", actual: null, forecast: null,
      previous: null, updatedAt: null, timing: "exact", status: "scheduled",
    });
  });

  it("the four published ratings, and nothing guessed about any other", () => {
    const of = (volatility: unknown) => normalise(row({ volatility })).impact;
    expect(["NONE", "LOW", "MEDIUM", "HIGH"].map(of)).toEqual(["none", "low", "medium", "high"]);
    for (const v of ["EXTREME", "high", 3, null, undefined, "constructor"]) expect(of(v)).toBe("unrated");
  });

  it("released, tentative and all-day", () => {
    expect(normalise(row({ actual: 0 })).status).toBe("released");
    expect(normalise(row({ isTentative: true })).timing).toBe("tentative");
    expect(normalise(row({ isTentative: true, isAllDay: true })).timing).toBe("all-day");
  });

  it("refuses one with no usable time or identity", () => {
    // Without an offset the runtime would read it as its own local time.
    const times = ["2026-01-06T13:30:00", "2026-01-06", "soon", "2026-13-40T00:00:00Z", 1767706200, null];
    for (const dateUtc of times) expect(() => normalise(row({ dateUtc })), String(dateUtc)).toThrow(CalendarError);
    for (const gone of ["id", "eventId", "name"]) expect(() => normalise(row({ [gone]: "" }))).toThrow(CalendarError);
    expect(normalise(row({ dateUtc: "2026-01-06T22:30:00+09:00" })).scheduledAt).toBe(Date.UTC(2026, 0, 6, 13, 30));
  });
});

describe("reading a response", () => {
  it("keeps one of each occurrence, the most recently updated", () => {
    const moved = row({ dateUtc: "2026-01-06T15:00:00Z", lastUpdated: 1767600500 });
    for (const rows of [[row(), moved], [moved, row()], [row(), row(), moved]]) {
      const events = normaliseAll(rows, RANGE);
      expect(events).toHaveLength(1);
      expect(events[0].scheduledAt).toBe(Date.UTC(2026, 0, 6, 15));
    }
  });

  it("refuses two times for one occurrence with nothing to choose between them", () => {
    expect(() => normaliseAll([row(), row({ dateUtc: "2026-01-06T15:00:00Z" })], RANGE)).toThrow(CalendarError);
  });

  it("includes both ends of the range and nothing outside it", () => {
    const at = (t: number, id: string) => row({ id, dateUtc: new Date(t).toISOString() });
    const rows = [at(RANGE.from - 1, "a"), at(RANGE.from, "b"), at(RANGE.to, "c"), at(RANGE.to + 1, "d")];
    expect(normaliseAll(rows, RANGE).map((e) => e.occurrenceId)).toEqual(["b", "c"]);
  });

  it("one bad event, no events, too many, or no list spoils the whole", () => {
    const many = Array.from({ length: MAX_EVENTS + 1 }, (_, i) => row({ id: `e${i}` }));
    for (const body of [[row(), row({ id: "x", dateUtc: "?" })], [], many, {}, null, "[]"]) {
      expect(() => normaliseAll(body, RANGE)).toThrow(CalendarError);
    }
  });
});

const KEYS = { publicKey: "test-public", privateKey: "test-private" };
const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const TOKEN = () => json({ access_token: "tok", token_type: "Bearer", expires_in: 86399 });

/** A server that grants tokens and answers the calendar with `calendar`. */
function server(calendar: () => Response | Promise<Response>, token: () => Response = TOKEN) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetcher = vi.fn(async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init: init! });
    return String(url).includes("/token") ? token() : calendar();
  });
  return { calls, provider: fxstreet(KEYS, fetcher as unknown as typeof fetch) };
}
const go = (p: ReturnType<typeof fxstreet>) => p.fetch(RANGE, new AbortController().signal);

describe("asking FXStreet", () => {
  it("follows the published contract", async () => {
    const { calls, provider } = server(() => json([row()]));
    expect(await go(provider)).toHaveLength(1);
    await go(provider);
    // One token for both.
    expect(calls.map((c) => c.url)).toEqual([
      "https://authorization.fxstreet.com/v2/token",
      "https://calendar-api.fxstreet.com/en/api/v1/eventDates/2026-01-05T00:00:00.000Z/2026-01-09T00:00:00.000Z",
      "https://calendar-api.fxstreet.com/en/api/v1/eventDates/2026-01-05T00:00:00.000Z/2026-01-09T00:00:00.000Z",
    ]);
    expect(Object.fromEntries(new URLSearchParams(calls[0].init.body as string))).toEqual({
      grant_type: "client_credentials", client_id: "test-public", client_secret: "test-private", scope: "calendar",
    });
    expect(calls[1].init.headers).toMatchObject({ authorization: "Bearer tok" });
    expect(calls.every((c) => c.init.redirect === "manual" && c.init.signal)).toBe(true);
  });

  it("asks for a new token when it expires, or once when refused", async () => {
    let refuse = false;
    const { calls, provider } = server(() => {
      const status = refuse ? 401 : 200;
      refuse = false;
      return json([row()], status);
    });
    const tokens = () => calls.filter((c) => c.url.includes("/token")).length;
    await go(provider);
    vi.setSystemTime(NOW + 86_100_000);
    await go(provider);
    expect(tokens()).toBe(2);
    refuse = true;
    await go(provider);
    expect(tokens()).toBe(3);
  });

  it.each([
    ["bad keys", () => json([]), () => json({ error: "invalid_client" }, 400), "unauthorized"],
    ["a refused token", () => json({}, 401), TOKEN, "unauthorized"],
    ["no entitlement", () => json({}, 403), TOKEN, "unauthorized"],
    ["a rate limit", () => json({}, 429, { "retry-after": "120" }), TOKEN, "rate-limited"],
    ["an outage", () => json({}, 503), TOKEN, "unavailable"],
    ["a redirect", () => new Response(null, { status: 302 }), TOKEN, "unavailable"],
    ["nothing found", () => json({}, 404), TOKEN, "invalid"],
    ["not JSON", () => new Response("<html>"), TOKEN, "invalid"],
    ["an empty list", () => json([]), TOKEN, "invalid"],
    ["a token answer with no token", () => json([row()]), () => json({}), "invalid"],
    ["too large", () => new Response(new Uint8Array(MAX_BYTES + 1)), TOKEN, "invalid"],
    ["a timeout", () => Promise.reject(new DOMException("late", "TimeoutError")), TOKEN, "timeout"],
    ["no connection", () => Promise.reject(new TypeError("failed")), TOKEN, "unavailable"],
  ] as Array<[string, () => Response | Promise<Response>, () => Response, string]>)(
    "%s",
    async (_, calendar, token, kind) => {
      const error = await go(server(calendar, token).provider).catch((e) => e);
      expect(error).toBeInstanceOf(CalendarError);
      expect(error.kind).toBe(kind);
      expect(String(error)).not.toMatch(/test-p|tok\b/);
    },
  );

  it("needs both keys", () => {
    expect(credentialsFrom({ FXSTREET_PUBLIC_KEY: "a", FXSTREET_PRIVATE_KEY: "b" })).toEqual({ publicKey: "a", privateKey: "b" });
    for (const env of [{}, null, { FXSTREET_PUBLIC_KEY: "a" }, { FXSTREET_PUBLIC_KEY: "a", FXSTREET_PRIVATE_KEY: "" }]) {
      expect(credentialsFrom(env)).toBeNull();
    }
  });
});

describe("reusing and replacing a calendar", () => {
  const verdict = (calendar: Awaited<ReturnType<ReturnType<typeof calendarLoader>>>, now: number) =>
    newsGuard(true, { calendar, policy: undefined }, "XAUUSD", now).reason;
  /** Two minutes before the invented release, so its window is open. */
  const NEAR = Date.UTC(2026, 0, 6, 13, 28);

  it("says so when there is no provider", async () => {
    expect(await calendarLoader(null)(NOW)).toEqual({ ok: false, provider: null, failure: "not-configured" });
  });

  it("asks once per refresh interval, and not at all while a failure is recent", async () => {
    let status = 200;
    const { calls, provider } = server(() => json([row()], status));
    const load = calendarLoader(provider);
    const asked = () => calls.filter((c) => c.url.includes("/eventDates/")).length;
    await load(NOW);
    await load(NOW + REFRESH_MS - 1);
    expect(asked()).toBe(1);
    status = 503;
    await load(NOW + REFRESH_MS);
    await load(NOW + REFRESH_MS + RETRY_MS - 1);
    expect(asked()).toBe(2);
    await load(NOW + REFRESH_MS + RETRY_MS);
    expect(asked()).toBe(3);
  });

  it("waits as long as a rate limit asks", async () => {
    const { calls, provider } = server(() => json({}, 429, { "retry-after": "300" }));
    const load = calendarLoader(provider);
    await load(NOW);
    const before = calls.length;
    await load(NOW + 299_000);
    expect(calls.length).toBe(before);
    await load(NOW + 300_000);
    expect(calls.length).toBeGreaterThan(before);
  });

  it("a moved or withdrawn event stops applying at the next answer", async () => {
    const other = row({ id: "other", dateUtc: "2026-01-07T13:30:00Z" });
    const answers = [
      [row(), other],
      [row({ dateUtc: "2026-01-06T16:00:00Z", lastUpdated: 1767700000 }), other],
      [row({ lastUpdated: 1767700500 }), other],
      [other],
    ];
    const { provider } = server(() => json(answers.shift()));
    const load = calendarLoader(provider);
    const seen: Array<string | null> = [];
    for (let i = 0; i < 4; i += 1) {
      const now = NEAR + i * REFRESH_MS;
      seen.push(verdict(await load(now), now));
    }
    expect(seen).toEqual(["news-event-blackout", null, "news-event-blackout", null]);
  });

  it("rides out a short outage on the last good answer, then refuses it as stale", async () => {
    let status = 200;
    const { provider } = server(() => json([row()], status));
    const load = calendarLoader(provider);
    await load(NOW);
    status = 503;
    const at = async (minutes: number) => verdict(await load(NOW + minutes * 60_000), NOW + minutes * 60_000);
    expect(await at(10)).toBeNull();
    expect(await at(20)).toBeNull();
    expect(await at(22)).toBe("news-feed-stale");
    status = 200;
    expect(await at(24)).toBeNull();
  });

  it("drops the last good answer when the provider refuses us or stops making sense", async () => {
    for (const [status, body, reason] of [
      [403, [row()], "news-feed-unavailable"],
      [200, [row({ dateUtc: "?" })], "news-data-invalid"],
    ] as const) {
      let broken = false;
      const { provider } = server(() => (broken ? json(body, status) : json([row()])));
      const load = calendarLoader(provider);
      expect(verdict(await load(NOW), NOW)).toBeNull();
      broken = true;
      expect(verdict(await load(NOW + REFRESH_MS), NOW + REFRESH_MS)).toBe(reason);
    }
  });

  it("shares a fresh answer through the cache and ignores an old or foreign one", async () => {
    const entries = new Map<string, string>();
    const cache = () =>
      ({
        match: async (r: Request) => (entries.has(r.url) ? new Response(entries.get(r.url)) : undefined),
        put: async (r: Request, v: Response) => void entries.set(r.url, await v.text()),
      }) as unknown as Cache;
    const first = server(() => json([row()]));
    await calendarLoader(first.provider, cache)(NOW);
    expect([...entries.keys()][0]).not.toMatch(/test-p|tok/);

    const second = server(() => json([row()]));
    const shared = await calendarLoader(second.provider, cache)(NOW + 1000);
    expect(second.calls).toHaveLength(0);
    // Its age is when it was fetched, not when this reader found it.
    expect(shared.ok && shared.snapshot.fetchedAt).toBe(NOW);

    await calendarLoader(second.provider, cache)(NOW + REFRESH_MS);
    expect(second.calls.length).toBeGreaterThan(0);
    for (const key of entries.keys()) entries.set(key, JSON.stringify({ provider: "other", events: [] }));
    const third = server(() => json([row()]));
    await calendarLoader(third.provider, cache)(NOW + 1000);
    expect(third.calls.length).toBeGreaterThan(0);
  });

  it("logs the kind of failure and nothing the provider said", async () => {
    const { provider } = server(() => json({ error: "key test-private is not entitled" }, 403));
    await calendarLoader(provider)(NOW);
    expect(vi.mocked(console.warn).mock.calls).toEqual([["[news] fxstreet: unauthorized"]]);
  });
});
