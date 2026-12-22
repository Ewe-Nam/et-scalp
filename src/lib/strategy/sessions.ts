/**
 * When a configuration may look for an entry.
 *
 * Everything here is a permission the operator set, needs no market data, and
 * therefore applies to both sources of entries: the built-in strategies and
 * engine proposals.
 *
 * Two definitions are missing from the configuration model and are stated
 * here so they can be reviewed rather than discovered:
 *
 *  - **Session hours.** The desk names four sessions and never says when they
 *    are. `SESSION_HOURS` uses the common FX-desk convention, in each
 *    centre's own time zone so daylight saving is the zone database's problem.
 *  - **The custom window's time zone.** The type calls it "desk-local display
 *    time", which is whatever browser is open. The server has no browser and
 *    the configuration carries no zone, so the window is read as **UTC**.
 */

import type { Direction, SessionName, StrategyProfile, TimeWindow } from "../types";

export const SESSION_HOURS: Readonly<
  Record<SessionName, { zone: string; open: string; close: string }>
> = {
  Sydney: { zone: "Australia/Sydney", open: "08:00", close: "17:00" },
  Tokyo: { zone: "Asia/Tokyo", open: "09:00", close: "18:00" },
  London: { zone: "Europe/London", open: "08:00", close: "17:00" },
  "New York": { zone: "America/New_York", open: "08:00", close: "17:00" },
};

export const CUSTOM_WINDOW_ZONE = "UTC";

export type PermissionRefusal =
  | "config-incomplete"
  | "no-trading-hours"
  | "outside-session"
  | "outside-custom-window"
  | "direction-not-allowed"
  /** Blackout is on and nothing can say whether an event is near. */
  | "news-data-unavailable";

/** "HH:mm" to minutes past midnight, or null. */
function minutes(hhmm: unknown): number | null {
  const m = typeof hhmm === "string" ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

const clocks = new Map<string, Intl.DateTimeFormat>();

/** Weekday and minute of the day on the wall clock in `zone`. */
export function wallClock(now: number, zone: string): { weekend: boolean; minute: number } {
  let format = clocks.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    clocks.set(zone, format);
  }
  const part = Object.fromEntries(format.formatToParts(now).map((p) => [p.type, p.value]));
  return {
    weekend: part.weekday === "Sat" || part.weekday === "Sun",
    minute: Number(part.hour) * 60 + Number(part.minute),
  };
}

/** Open Monday to Friday, local time. Start inclusive, end exclusive. */
export function sessionOpen(session: SessionName, now: number): boolean {
  const hours = Object.hasOwn(SESSION_HOURS, session) ? SESSION_HOURS[session] : undefined;
  if (!hours) return false;
  const { weekend, minute } = wallClock(now, hours.zone);
  return !weekend && minute >= minutes(hours.open)! && minute < minutes(hours.close)!;
}

/**
 * Inside the window? Start inclusive, end exclusive; an end before the start
 * runs over midnight. A window that starts when it ends contains nothing.
 */
export function windowOpen(window: TimeWindow, now: number): boolean {
  const start = minutes(window.start);
  const end = minutes(window.end);
  if (start === null || end === null) return false;
  const { minute } = wallClock(now, CUSTOM_WINDOW_ZONE);
  return start <= end ? minute >= start && minute < end : minute >= start || minute < end;
}

/**
 * Where scheduled news events would come from.
 *
 * There is no such source in this build, and `null` says so. A real one must
 * supply, per event: a scheduled time in UTC, the currencies affected, an
 * impact rating, and when the calendar was fetched, plus an operator decision
 * on how long to stay out either side. Until then blackout refuses, because
 * "no event known" and "no way to know" are different answers.
 */
export const NEWS_SOURCE: null = null;

/**
 * What guards an entry against scheduled news: nothing. Written on every
 * entry, so one taken with blackout switched off cannot be read as protected.
 */
export const NEWS_PROTECTION = "none";

export type PermissionConfig = Pick<
  StrategyProfile,
  "direction" | "sessions" | "customWindow" | "newsBlackout"
>;

const DIRECTIONS: readonly Direction[] = ["long", "short", "both"];

/** Does this configuration permit looking for any entry at this moment? */
export function permittedNow(c: PermissionConfig, now: number): PermissionRefusal | null {
  if (
    !DIRECTIONS.includes(c.direction) ||
    !Array.isArray(c.sessions) ||
    typeof c.customWindow?.enabled !== "boolean" ||
    typeof c.newsBlackout !== "boolean"
  ) {
    return "config-incomplete";
  }
  // The editor's own words: with neither, "this profile would never look for
  // an entry". With both, the window applies "in addition to the sessions".
  if (c.sessions.length === 0 && !c.customWindow.enabled) return "no-trading-hours";
  if (c.sessions.length > 0 && !c.sessions.some((s) => sessionOpen(s, now))) {
    return "outside-session";
  }
  if (c.customWindow.enabled && !windowOpen(c.customWindow, now)) return "outside-custom-window";
  if (c.newsBlackout && NEWS_SOURCE === null) return "news-data-unavailable";
  return null;
}

export function sideAllowed(direction: Direction, side: "long" | "short"): boolean {
  return direction === "both" || direction === side;
}
