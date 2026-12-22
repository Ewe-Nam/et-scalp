import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiKeyFrom, fmp, MAX_BYTES, MAX_EVENTS, normalise, normaliseAll } from "./fmp";
import { fmpRow as row, fmpWeek as week } from "./fixtures";
import { CalendarError, calendarLoader, rangeFor, REFRESH_MS, RETRY_MS } from "./provider";
import { newsGuard } from "./calendar";

/**
 * Against invented rows in the shape FMP's documentation shows, and a stand-in
 * for its server. Mocked throughout: no real calendar has been received.
 */

const NOW = Date.UTC(2026, 0, 6, 1, 0, 0);
const RANGE = rangeFor(NOW);
const DAY = 86_400_000;
/** The rows given, and something harmless on every weekday asked about. */
const full = (...rows: unknown[]) => [...week(RANGE.from, RANGE.to), ...rows];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("reading an event", () => {
  it("a full one, with nothing made up for what FMP does not send", () => {
    expect(normalise(row())).toEqual({
      provider: "fmp", eventId: null, occurrenceId: null, title: "Invented Sales (MoM)",
      country: "US", currency: "USD", category: null, scheduledAt: Date.UTC(2026, 0, 6, 13, 30),
      timing: "exact", impact: "high", status: "scheduled", actual: null, forecast: 0.2,
      previous: 0.4, updatedAt: null, url: null,
    });
  });

  it.each([["US", "USD"], ["JP", "JPY"], ["CN", "CNY"]])("%s events in %s", (country, currency) => {
    expect(normalise(row({ country, currency }))).toMatchObject({ country, currency, impact: "high" });
    expect(normalise(row({ country, currency: currency.toLowerCase() })).currency).toBe(currency);
  });

  it("missing optional fields stay missing", () => {
    const { date, event } = row();
    expect(normalise({ date, event })).toMatchObject({
      country: null, currency: null, impact: "unrated", actual: null, forecast: null,
      previous: null, updatedAt: null, status: "scheduled",
    });
  });

  it("three ratings, and nothing guessed about any other", () => {
    const of = (impact: unknown) => normalise(row({ impact })).impact;
    expect(["Low", "Medium", "High", "HIGH"].map(of)).toEqual(["low", "medium", "high", "high"]);
    for (const v of ["None", "Holiday", "", 3, null, undefined, "constructor"]) expect(of(v)).toBe("unrated");
  });

  it("is released once it has a figure, zero included", () => {
    expect(normalise(row({ actual: 0 })).status).toBe("released");
  });

  it("reads the time as UTC and refuses one it cannot be sure of", () => {
    const times = [
      "2026-01-06T13:30:00", "2026-01-06 13:30", "2026-01-06", "soon", "", "2026-02-30 13:30:00",
      "2026-13-01 13:30:00", "2026-01-06 24:00:00", 1767706200, null, undefined,
    ];
    for (const date of times) expect(() => normalise(row({ date })), String(date)).toThrow(CalendarError);
    for (const bad of [row({ event: " " }), null, [], "x"]) expect(() => normalise(bad)).toThrow(CalendarError);
  });
});

describe("reading a response", () => {
  it("keeps every row, because nothing says two are the same event", () => {
    const events = normaliseAll(full(row(), row(), row({ date: "2026-01-06 15:00:00" })), RANGE);
    expect(events.filter((e) => e.title === "Invented Sales (MoM)")).toHaveLength(3);
  });

  it("includes both ends of the range and nothing outside it", () => {
    const at = (t: number, event: string) =>
      row({ event, date: new Date(t).toISOString().slice(0, 19).replace("T", " ") });
    const rows = full(at(RANGE.from - 1000, "a"), at(RANGE.from, "b"), at(RANGE.to, "c"), at(RANGE.to + 1000, "d"));
    expect(normaliseAll(rows, RANGE).map((e) => e.title).filter((t) => t.length === 1)).toEqual(["b", "c"]);
  });

  it("one bad event, too many, or no list spoils the whole", () => {
    const many = Array.from({ length: MAX_EVENTS + 1 }, () => row());
    for (const body of [full(row({ date: "?" })), many, { "Error Message": "x" }, null, "[]"]) {
      expect(() => normaliseAll(body, RANGE)).toThrow(expect.objectContaining({ kind: "invalid" }));
    }
  });

  it("an empty answer, or one with a weekday missing, is incomplete and not quiet", () => {
    const cut = week(RANGE.from, RANGE.to - DAY);
    for (const body of [[], cut, week(RANGE.from + DAY, RANGE.to), [row()]]) {
      expect(() => normaliseAll(body, RANGE)).toThrow(expect.objectContaining({ kind: "incomplete" }));
    }
    expect(normaliseAll(full(), RANGE)).toHaveLength(4);
  });

  it("a weekend may be empty", () => {
    const friday = Date.UTC(2026, 0, 9);
    const range = { from: friday, to: friday + 4 * DAY };
    expect(week(range.from, range.to)).toHaveLength(2);
    expect(normaliseAll(week(range.from, range.to), range)).toHaveLength(2);
  });
});

const KEY = "test-secret-key";
const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });

/** A server that answers every request with `calendar`. */
function server(calendar: () => Response | Promise<Response>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetcher = vi.fn(async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init: init! });
    return calendar();
  });
  return { calls, provider: fmp(KEY, fetcher as unknown as typeof fetch) };
}
const go = (p: ReturnType<typeof fmp>, range = RANGE) => p.fetch(range, new AbortController().signal);

describe("asking FMP", () => {
  it("follows the documentation, with the key in a header and not the URL", async () => {
    const { calls, provider } = server(() => json(full(row())));
    expect(await go(provider)).toHaveLength(5);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(
      "https://financialmodelingprep.com/stable/economic-calendar?from=2026-01-05&to=2026-01-09",
    );
    expect(calls[0].init.headers).toMatchObject({ apikey: KEY });
    expect(calls[0].init.redirect).toBe("manual");
    expect(calls[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  it("asks for a past range the same way, up to 90 days and no more", async () => {
    const from = Date.UTC(2023, 0, 2);
    const range = { from, to: from + 90 * DAY };
    const { calls, provider } = server(() => json([...week(from, range.to), row({ date: "2023-01-06 13:30:00", actual: 1 })]));
    const events = await go(provider, range);
    expect(calls[0].url).toMatch(/from=2023-01-02&to=2023-04-02$/);
    expect(events.find((e) => e.actual === 1)?.status).toBe("released");
    for (const bad of [{ from, to: from + 90 * DAY + 1 }, { from, to: from }, { from, to: NaN }]) {
      await expect(go(provider, bad)).rejects.toMatchObject({ kind: "invalid" });
    }
    expect(calls).toHaveLength(1);
  });

  it.each([
    ["a bad key", () => json({ "Error Message": "Invalid API KEY." }, 401), "unauthorized"],
    ["a plan without the calendar", () => json({}, 402), "unauthorized"],
    ["no entitlement", () => json({}, 403), "unauthorized"],
    ["a rate limit", () => json({}, 429, { "retry-after": "120" }), "rate-limited"],
    ["an outage", () => json({}, 503), "unavailable"],
    ["a redirect", () => new Response(null, { status: 302 }), "unavailable"],
    ["a bad request", () => json({}, 400), "invalid"],
    ["nothing found", () => json({}, 404), "invalid"],
    ["an error sent as a success", () => json({ "Error Message": `bad ${KEY}` }), "invalid"],
    ["not JSON", () => new Response("<html>"), "invalid"],
    ["an empty list", () => json([]), "incomplete"],
    ["too large", () => new Response(new Uint8Array(MAX_BYTES + 1)), "invalid"],
    ["a timeout", () => Promise.reject(new DOMException("late", "TimeoutError")), "timeout"],
    ["no connection", () => Promise.reject(new TypeError(`failed ${KEY}`)), "unavailable"],
  ] as Array<[string, () => Response | Promise<Response>, string]>)("%s", async (_, calendar, kind) => {
    const error = await go(server(calendar).provider).catch((e) => e);
    expect(error).toBeInstanceOf(CalendarError);
    expect(error.kind).toBe(kind);
    expect(String(error)).not.toContain(KEY);
  });

  it("needs a key", () => {
    expect(apiKeyFrom({ FMP_API_KEY: " a " })).toBe("a");
    for (const env of [{}, null, { FMP_API_KEY: "" }, { FMP_API_KEY: "  " }, { FMP_API_KEY: 1 }]) {
      expect(apiKeyFrom(env)).toBeNull();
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
    const { calls, provider } = server(() => json(full(row()), status));
    const load = calendarLoader(provider);
    const asked = () => calls.length;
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
    const other = row({ event: "Other", date: "2026-01-07 13:30:00" });
    const answers = [
      full(row(), other),
      full(row({ date: "2026-01-06 16:00:00" }), other),
      full(row(), other),
      full(other),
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
    const { provider } = server(() => json(full(row()), status));
    const load = calendarLoader(provider);
    await load(NOW);
    status = 503;
    const at = async (minutes: number) => verdict(await load(NOW + minutes * 60_000), NOW + minutes * 60_000);
    expect(await at(10)).toBeNull();
    expect(await at(20)).toBeNull();
    // Still in use, but not passed off as the latest answer.
    expect(await load(NOW + 20 * 60_000)).toMatchObject({ ok: true, snapshot: { fetchedAt: NOW }, refreshFailure: "unavailable" });
    expect(await at(22)).toBe("news-feed-stale");
    status = 200;
    expect(await at(24)).toBeNull();
    expect(await load(NOW + 24 * 60_000)).not.toHaveProperty("refreshFailure");
  });

  it("drops the last good answer when the provider refuses us or stops making sense", async () => {
    for (const [status, body, reason] of [
      [403, full(row()), "news-feed-unavailable"],
      [200, full(row({ date: "?" })), "news-data-invalid"],
      [200, [], "news-coverage-incomplete"],
    ] as const) {
      let broken = false;
      const { provider } = server(() => (broken ? json(body, status) : json(full(row()))));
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
    const first = server(() => json(full(row())));
    await calendarLoader(first.provider, cache)(NOW);
    expect([...entries.keys()][0]).not.toMatch(/test-secret|apikey/);

    const second = server(() => json(full(row())));
    const shared = await calendarLoader(second.provider, cache)(NOW + 1000);
    expect(second.calls).toHaveLength(0);
    // Its age is when it was fetched, not when this reader found it.
    expect(shared.ok && shared.snapshot.fetchedAt).toBe(NOW);

    await calendarLoader(second.provider, cache)(NOW + REFRESH_MS);
    expect(second.calls.length).toBeGreaterThan(0);
    for (const key of entries.keys()) entries.set(key, JSON.stringify({ provider: "other", events: [] }));
    const third = server(() => json(full(row())));
    await calendarLoader(third.provider, cache)(NOW + 1000);
    expect(third.calls.length).toBeGreaterThan(0);
  });

  it("logs the kind of failure and nothing the provider said", async () => {
    const { provider } = server(() => json({ error: "key test-secret-key is not entitled" }, 403));
    await calendarLoader(provider)(NOW);
    expect(vi.mocked(console.warn).mock.calls).toEqual([["[news] fmp: unauthorized"]]);
  });
});
