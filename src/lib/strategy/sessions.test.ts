import { describe, expect, it } from "vitest";
import type { SessionName } from "../types";
import { accountFixture, assignmentFixture, strategyFixture } from "../desk/a4-fixtures";
import { advance, seedDeskData } from "../desk/reduce";
import type { DeskData } from "../desk/types";
import { configFromStrategy } from "./assignment";
import { OPEN_CONFIG } from "./candle-fixtures";
import { newsGuard } from "../news/calendar";
import { blankProfile, DEFAULT_SESSIONS } from "./defaults";
import { permittedNow, SESSION_HOURS, sessionOpen, windowOpen, type PermissionConfig } from "./sessions";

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

describe("the Tokyo session is the default, whole", () => {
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

  it("is what a new profile starts with, by its zone name", () => {
    expect(DEFAULT_SESSIONS).toEqual(["Tokyo"]);
    expect(SESSION_HOURS.Tokyo).toEqual({ zone: "Asia/Tokyo", open: "09:00", close: "18:00" });
    const made = blankProfile("s1");
    expect(made.sessions).toEqual(["Tokyo"]);
    expect(made.customWindow.enabled).toBe(false);
    // Its own list: editing one new profile must not move the default.
    made.sessions.push("London");
    expect(blankProfile("s2").sessions).toEqual(["Tokyo"]);
  });

  it("becomes the assignment's own when an account is assigned", () => {
    expect(configFromStrategy(blankProfile("s1")).sessions).toEqual(["Tokyo"]);
  });

  it("leaves a stored choice alone, including the choice of none", async () => {
    for (const sessions of [["London", "New York"], ["Sydney"], []] as SessionName[][]) {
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
