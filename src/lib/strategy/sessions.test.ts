import { describe, expect, it } from "vitest";
import type { SessionName } from "../types";
import { accountFixture, assignmentFixture, strategyFixture } from "../desk/a4-fixtures";
import { advance, seedDeskData } from "../desk/reduce";
import type { DeskData } from "../desk/types";
import { configFromStrategy } from "./assignment";
import { OPEN_CONFIG } from "./candle-fixtures";
import { newsGuard } from "../news/calendar";
import { blankProfile, DEFAULT_SESSIONS } from "./defaults";
import { permittedNow, SESSION_HOURS, sessionOpen, toggleSession, windowOpen, type PermissionConfig } from "./sessions";

const at = (iso: string) => new Date(iso).getTime();
const cfg = (over: Partial<PermissionConfig> = {}): PermissionConfig => ({ ...OPEN_CONFIG, ...over });

describe("session hours follow each centre's own clock", () => {
  // Same city, same local hours, different UTC hours in winter and summer.
  const cases: Array<[SessionName, string, boolean]> = [
    ["London", "2026-01-06T07:59:59Z", false],
    ["London", "2026-01-06T08:00:00Z", true],
    ["London", "2026-01-06T16:59:59Z", true],
    ["London", "2026-01-06T17:00:00Z", false],
    ["London", "2026-07-07T07:00:00Z", true],
    ["London", "2026-07-07T16:00:00Z", false],
    ["New York", "2026-01-06T12:59:00Z", false],
    ["New York", "2026-01-06T13:00:00Z", true],
    ["New York", "2026-07-07T12:00:00Z", true],
    ["Tokyo", "2026-01-06T00:00:00Z", true],
    ["Tokyo", "2026-01-06T09:00:00Z", false],
    ["Sydney", "2026-01-05T21:00:00Z", true],
    ["Sydney", "2026-07-07T21:00:00Z", false],
    ["Sydney", "2026-07-07T22:00:00Z", true],
  ];
  it.each(cases)("%s at %s: %s", (session, iso, open) => {
    expect(sessionOpen(session, at(iso))).toBe(open);
  });

  it("closes at the weekend by local date", () => {
    expect(sessionOpen("London", at("2026-01-10T12:00:00Z"))).toBe(false);
    // Sunday evening in UTC is already Monday morning in Sydney.
    expect(sessionOpen("Sydney", at("2026-01-11T21:30:00Z"))).toBe(true);
    // Friday evening in UTC is Saturday there.
    expect(sessionOpen("Sydney", at("2026-01-09T21:30:00Z"))).toBe(false);
  });

  it("an unknown session is never open", () => {
    expect(sessionOpen("constructor" as SessionName, at("2026-01-06T12:00:00Z"))).toBe(false);
  });
});

describe("the default sessions: Tokyo, London and New York", () => {
  it.each([
    ["2026-01-06T08:59:59+09:00", false],
    ["2026-01-06T09:00:00+09:00", true],
    ["2026-01-06T17:59:59+09:00", true],
    ["2026-01-06T18:00:00+09:00", false],
    // The same instants, named in UTC, in winter and in summer.
    ["2026-01-05T23:59:59Z", false],
    ["2026-01-06T00:00:00Z", true],
    ["2026-01-06T08:59:59Z", true],
    ["2026-07-07T00:00:00Z", true],
    ["2026-07-07T08:59:59Z", true],
    ["2026-07-07T09:00:00Z", false],
    // Monday there while it is still Sunday in New York.
    ["2026-01-04T19:00:00-05:00", true],
  ])("%s: %s", (iso, open) => {
    expect(sessionOpen("Tokyo", at(iso))).toBe(open);
  });

  it("are what a new profile starts with, by their zone names", () => {
    expect(DEFAULT_SESSIONS).toEqual(["Tokyo", "London", "New York"]);
    expect(SESSION_HOURS.Tokyo).toEqual({ zone: "Asia/Tokyo", open: "09:00", close: "18:00" });
    expect(SESSION_HOURS.London).toEqual({ zone: "Europe/London", open: "08:00", close: "17:00" });
    expect(SESSION_HOURS["New York"]).toEqual({ zone: "America/New_York", open: "08:00", close: "17:00" });
    const made = blankProfile("s1");
    expect(made.sessions).toEqual(["Tokyo", "London", "New York"]);
    expect(made.customWindow.enabled).toBe(false);
    // Its own list: editing one new profile must not move the default.
    made.sessions.pop();
    expect(blankProfile("s2").sessions).toEqual(["Tokyo", "London", "New York"]);
  });

  it("become the assignment's own when an account is assigned", () => {
    expect(configFromStrategy(blankProfile("s1")).sessions).toEqual(["Tokyo", "London", "New York"]);
  });

  it("leave a stored choice alone, including the choice of none", async () => {
    for (const sessions of [["London", "New York"], ["Tokyo"], ["Sydney", "London"], ["Sydney"], []] as SessionName[][]) {
      const before: DeskData = {
        ...seedDeskData(),
        accounts: [accountFixture("acc-1")],
        strategies: [strategyFixture({ sessions, accountIds: ["acc-1"] })],
        assignments: [assignmentFixture({ config: { ...configFromStrategy(strategyFixture()), sessions } })],
      };
      const { data } = advance(before, at("2026-01-06T01:00:00Z"), () => 0.5);
      expect(data.strategies[0].sessions).toEqual(sessions);
      expect(data.assignments![0].config.sessions).toEqual(sessions);
    }
    expect(permittedNow(cfg({ sessions: [] }), at("2026-01-06T01:00:00Z"))).toBe("no-trading-hours");
  });
});

describe("the default sessions together", () => {
  const open = (iso: string) => permittedNow(cfg({ sessions: [...DEFAULT_SESSIONS] }), at(iso)) === null;

  it.each([
    // Winter: Tokyo 00-09, London 08-17, New York 13-22 UTC.
    ["2026-01-05T23:59:59Z", false],
    ["2026-01-06T00:00:00Z", true],
    ["2026-01-06T10:00:00Z", true],
    ["2026-01-06T17:00:00Z", true],
    ["2026-01-06T21:59:59Z", true],
    ["2026-01-06T22:00:00Z", false],
    // Summer: Tokyo 00-09, London 07-16, New York 12-21 UTC.
    ["2026-07-07T00:00:00Z", true],
    ["2026-07-07T20:59:59Z", true],
    ["2026-07-07T21:00:00Z", false],
    // Saturday everywhere.
    ["2026-01-10T12:00:00Z", false],
  ])("%s: %s", (iso, expected) => {
    expect(open(iso)).toBe(expected);
  });

  it("are open exactly when any one of them is, at every quarter hour of a year", () => {
    const wrong: string[] = [];
    for (let t = at("2026-01-01T00:00:00Z"); t < at("2027-01-01T00:00:00Z"); t += 900_000) {
      const any = sessionOpen("Tokyo", t) || sessionOpen("London", t) || sessionOpen("New York", t);
      if (any !== (permittedNow(cfg({ sessions: [...DEFAULT_SESSIONS] }), t) === null)) wrong.push(new Date(t).toISOString());
    }
    expect(wrong).toEqual([]);
  });

  it("lose only the one that is cleared, and get it back", () => {
    for (const s of DEFAULT_SESSIONS) {
      const left = toggleSession(DEFAULT_SESSIONS, s, false);
      expect(left).toEqual(DEFAULT_SESSIONS.filter((x) => x !== s));
      expect([...toggleSession(left, s, true)].sort()).toEqual([...DEFAULT_SESSIONS].sort());
    }
    expect(toggleSession(DEFAULT_SESSIONS, "Tokyo", true)).toEqual(DEFAULT_SESSIONS);
    expect(DEFAULT_SESSIONS).toHaveLength(3);
  });
});

describe("the weekdays either side of each 2026 clock change", () => {
  // [session, date, opens, closes], in UTC.
  it.each([
    ["New York", "2026-03-06", "13:00", "22:00"],
    ["New York", "2026-03-09", "12:00", "21:00"],
    ["London", "2026-03-09", "08:00", "17:00"],
    ["London", "2026-03-27", "08:00", "17:00"],
    ["London", "2026-03-30", "07:00", "16:00"],
    ["London", "2026-10-23", "07:00", "16:00"],
    ["London", "2026-10-26", "08:00", "17:00"],
    ["New York", "2026-10-26", "12:00", "21:00"],
    ["New York", "2026-10-30", "12:00", "21:00"],
    ["New York", "2026-11-02", "13:00", "22:00"],
    ["Tokyo", "2026-03-09", "00:00", "09:00"],
    ["Tokyo", "2026-03-30", "00:00", "09:00"],
    ["Tokyo", "2026-10-26", "00:00", "09:00"],
    ["Tokyo", "2026-11-02", "00:00", "09:00"],
  ] as Array<[SessionName, string, string, string]>)("%s on %s: %s to %s", (session, date, from, until) => {
    const start = at(`${date}T${from}:00Z`);
    const end = at(`${date}T${until}:00Z`);
    expect([start - 1, start, end - 1, end].map((t) => sessionOpen(session, t))).toEqual([false, true, true, false]);
  });
});

describe("the custom window", () => {
  const w = (start: string, end: string) => ({ enabled: true, start, end });

  it("includes its start and excludes its end", () => {
    expect(windowOpen(w("09:30", "10:00"), at("2026-01-06T09:29:59Z"))).toBe(false);
    expect(windowOpen(w("09:30", "10:00"), at("2026-01-06T09:30:00Z"))).toBe(true);
    expect(windowOpen(w("09:30", "10:00"), at("2026-01-06T10:00:00Z"))).toBe(false);
  });

  it("runs over midnight", () => {
    expect(windowOpen(w("22:00", "02:00"), at("2026-01-06T23:00:00Z"))).toBe(true);
    expect(windowOpen(w("22:00", "02:00"), at("2026-01-06T01:59:00Z"))).toBe(true);
    expect(windowOpen(w("22:00", "02:00"), at("2026-01-06T12:00:00Z"))).toBe(false);
  });

  it("is never open when empty or malformed", () => {
    for (const bad of [w("09:00", "09:00"), w("9:00", "17:00"), w("08:00", "24:00")]) {
      expect(windowOpen(bad, at("2026-01-06T09:00:00Z"))).toBe(false);
    }
  });
});

describe("permission to look for an entry", () => {
  const noon = at("2026-01-06T12:00:00Z");
  const window = (start: string, end: string) => ({ enabled: true, start, end });

  it("needs an open session", () => {
    expect(permittedNow(cfg({ sessions: ["London"] }), noon)).toBeNull();
    expect(permittedNow(cfg({ sessions: ["Tokyo"] }), noon)).toBe("outside-session");
    expect(permittedNow(cfg({ sessions: ["Tokyo", "London"] }), noon)).toBeNull();
  });

  it("applies the window in addition to the sessions", () => {
    const c = cfg({ sessions: ["London"], customWindow: window("13:00", "14:00") });
    expect(permittedNow(c, noon)).toBe("outside-custom-window");
    expect(permittedNow(c, noon + 3_600_000)).toBeNull();
    // Inside the window but outside the session is still outside.
    const night = cfg({ sessions: ["London"], customWindow: window("20:00", "21:00") });
    expect(permittedNow(night, at("2026-01-06T20:30:00Z"))).toBe("outside-session");
  });

  it("uses the window alone when no session is chosen, and nothing when neither is", () => {
    expect(permittedNow(cfg({ sessions: [], customWindow: window("11:00", "13:00") }), noon)).toBeNull();
    expect(permittedNow(cfg({ sessions: [] }), noon)).toBe("no-trading-hours");
  });

  it("refuses under news blackout, because nothing can say no event is near", () => {
    // The calendar's question since 04G.2, and still a refusal without one.
    expect(newsGuard(true, undefined, null, noon).reason).toBe("news-feed-unavailable");
  });

  it("refuses an incomplete configuration", () => {
    for (const key of ["direction", "sessions", "customWindow", "newsBlackout"] as const) {
      expect(permittedNow({ ...cfg(), [key]: undefined } as unknown as PermissionConfig, noon)).toBe(
        "config-incomplete",
      );
    }
  });
});
