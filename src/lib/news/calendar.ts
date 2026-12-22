/**
 * Scheduled economic events, and whether one forbids an entry right now.
 *
 * Provider-neutral and pure. A provider adapter turns its own response into
 * `CalendarEvent`s; the Durable Object passes the result in here for both
 * sources of entries. Nothing in this file fetches, and nothing in it touches
 * an open position.
 *
 * The rule throughout: a calendar that cannot be vouched for is not an empty
 * one. Missing, late, malformed or out of range all refuse.
 */

export type NewsImpact =
  | "none"
  | "low"
  | "medium"
  | "high"
  /** The provider gave no rating, or one this build does not know. */
  | "unrated";

export interface CalendarEvent {
  provider: string;
  /** The recurring event, e.g. "US CPI". Null when the provider gives no id. */
  eventId: string | null;
  /** This one occurrence of it, unique within a provider, or null as above. */
  occurrenceId: string | null;
  title: string;
  country: string | null;
  currency: string | null;
  category: string | null;
  /** Epoch milliseconds, UTC. */
  scheduledAt: number;
  /** Whether `scheduledAt` names a minute, or only a day. */
  timing: "exact" | "tentative" | "all-day";
  impact: NewsImpact;
  status: "scheduled" | "released" | "cancelled";
  actual: number | null;
  forecast: number | null;
  previous: number | null;
  /** When the provider last changed it, epoch milliseconds. */
  updatedAt: number | null;
  url: string | null;
}

/** One complete answer for one range. A newer one replaces it whole. */
export interface CalendarSnapshot {
  provider: string;
  /** When it was retrieved, epoch milliseconds. */
  fetchedAt: number;
  /** The range that was asked for: what this snapshot can speak about. */
  from: number;
  to: number;
  events: CalendarEvent[];
}

export type CalendarFailure =
  | "not-configured"
  | "unauthorized"
  | "rate-limited"
  | "timeout"
  | "unavailable"
  | "invalid"
  /** A readable answer with part of the requested range missing. */
  | "incomplete";

export type CalendarResult =
  | {
      ok: true;
      snapshot: CalendarSnapshot;
      /** Why the latest refresh failed, when this is the answer before it. */
      refreshFailure?: CalendarFailure;
    }
  | { ok: false; provider: string | null; failure: CalendarFailure };

/* ----------------------------------------------------------------- policy */

/** Which events matter, and for how long. The operator's, desk-wide. */
export interface NewsPolicy {
  /** `proposed-news-1` until an operator saves their own. */
  version: string;
  minImpact: "low" | "medium" | "high";
  /** Treat an event with no usable rating as if it met `minImpact`. */
  includeUnrated: boolean;
  beforeMinutes: number;
  afterMinutes: number;
  /** Currencies that matter per symbol. A symbol not listed heeds them all. */
  currencies: Record<string, string[]>;
  /** Categories to ignore. An event with no category is never ignored. */
  ignoredCategories: string[];
}

/**
 * The starting policy. High-impact USD, JPY and CNY events, half an hour each
 * side, for gold: approved by the operator **for paper evaluation only** in
 * Master 04G.4. Still unvalidated: no historical calendar was available to
 * test it against. The version keeps the name it was first journalled under.
 *
 *  - High impact only, because a wider net would close most of the day.
 *  - Half an hour before: the shipped rules hold a trade for up to 45 minutes,
 *    so a later entry is likely to still be open at the release.
 *  - Half an hour after, for spreads and the first reaction to settle.
 *  - Gold heeds the dollar it is priced in, and the yen and yuan, whose
 *    releases fall in the Tokyo session.
 */
export const PROPOSED_NEWS_POLICY: NewsPolicy = {
  version: "proposed-news-1",
  minImpact: "high",
  includeUnrated: true,
  beforeMinutes: 30,
  afterMinutes: 30,
  currencies: { XAUUSD: ["USD", "JPY", "CNY"] },
  ignoredCategories: [],
};

/** Longest window either side. Also what a fetched range must leave room for. */
export const MAX_WINDOW_MINUTES = 240;

const isStrings = (v: unknown, each: RegExp): v is string[] =>
  Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === "string" && each.test(x));

/** An operator's policy, checked field by field, or null. */
export function readPolicy(value: unknown): NewsPolicy | null {
  if (value === null || typeof value !== "object") return null;
  const p = value as Record<string, unknown>;
  const minutes = (v: unknown): v is number =>
    Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_WINDOW_MINUTES;
  if (
    typeof p.version !== "string" ||
    !/^[\w.-]{1,40}$/.test(p.version) ||
    !["low", "medium", "high"].includes(p.minImpact as string) ||
    typeof p.includeUnrated !== "boolean" ||
    !minutes(p.beforeMinutes) ||
    !minutes(p.afterMinutes) ||
    p.beforeMinutes + p.afterMinutes === 0 ||
    p.currencies === null ||
    typeof p.currencies !== "object" ||
    Array.isArray(p.currencies) ||
    !isStrings(p.ignoredCategories, /^.{1,80}$/)
  ) {
    return null;
  }
  const currencies = Object.entries(p.currencies as Record<string, unknown>);
  if (
    currencies.length > 50 ||
    currencies.some(([s, c]) => !/^[A-Z0-9]{2,12}$/.test(s) || !isStrings(c, /^[A-Z]{3}$/) || !c.length)
  ) {
    return null;
  }
  return {
    version: p.version,
    minImpact: p.minImpact as NewsPolicy["minImpact"],
    includeUnrated: p.includeUnrated,
    beforeMinutes: p.beforeMinutes,
    afterMinutes: p.afterMinutes,
    currencies: Object.fromEntries(currencies.map(([s, c]) => [s, [...(c as string[])]])),
    ignoredCategories: [...p.ignoredCategories],
  };
}

const RANK: Record<Exclude<NewsImpact, "unrated">, number> = { none: 0, low: 1, medium: 2, high: 3 };

/** Does this policy care about this event, for this symbol? */
export function relevant(event: CalendarEvent, policy: NewsPolicy, symbol: string): boolean {
  if (event.status === "cancelled") return false;
  if (event.impact === "unrated" ? !policy.includeUnrated : RANK[event.impact] < RANK[policy.minImpact]) {
    return false;
  }
  if (event.category !== null && policy.ignoredCategories.includes(event.category)) return false;
  const heeded = Object.hasOwn(policy.currencies, symbol) ? policy.currencies[symbol] : null;
  // An event that does not say which currency it moves could be any of them.
  return heeded === null || event.currency === null || heeded.includes(event.currency);
}

const MINUTE = 60_000;
const DAY = 86_400_000;

/**
 * The time an event closes entries for. Start inclusive, end exclusive.
 *
 * One with no confirmed minute closes its whole UTC day: the calendar has said
 * it will happen and that it cannot say when.
 */
export function blackoutWindow(event: CalendarEvent, policy: NewsPolicy): { from: number; until: number } {
  const start = event.timing === "exact" ? event.scheduledAt : Math.floor(event.scheduledAt / DAY) * DAY;
  const end = event.timing === "exact" ? start : start + DAY;
  return { from: start - policy.beforeMinutes * MINUTE, until: end + policy.afterMinutes * MINUTE };
}

/* ------------------------------------------------------------------ guard */

export type NewsRefusal =
  /** No calendar: not configured, refused by the provider, or unreachable. */
  | "news-feed-unavailable"
  /** The last good calendar is too old to rely on. */
  | "news-feed-stale"
  /** The provider answered with something that is not a usable calendar. */
  | "news-data-invalid"
  /** The calendar does not reach across this time, or has days missing. */
  | "news-coverage-incomplete"
  /** A relevant event is inside its window. */
  | "news-event-blackout";

/** Older than this and a calendar no longer vouches for anything. */
export const CALENDAR_MAX_AGE_MS = 20 * MINUTE;

/** Clock difference tolerated between fetching and judging. */
const FUTURE_MS = MINUTE;

export interface NewsInput {
  calendar: CalendarResult | null;
  /** The desk's stored policy, unchecked, or undefined for the proposal. */
  policy: unknown;
}

export type NewsDetails = Record<string, string | number | boolean | null>;

export interface NewsVerdict {
  /** What stood between this decision and scheduled news. */
  protection: "calendar" | "unavailable" | "none";
  reason: NewsRefusal | null;
  /** Flat, for the journal. */
  details: NewsDetails;
}

const iso = (t: number | null) => (t === null || !Number.isFinite(t) ? null : new Date(t).toISOString());

/** What went wrong last, whether or not an earlier answer is still in use. */
const failureOf = (calendar: CalendarResult): CalendarFailure | null =>
  calendar.ok ? (calendar.refreshFailure ?? null) : calendar.failure;

/** Can this calendar be relied on at `now`, for windows this wide? */
function feedProblem(
  calendar: CalendarResult | null,
  policy: NewsPolicy,
  now: number,
): NewsRefusal | null {
  if (!calendar) return "news-feed-unavailable";
  if (!calendar.ok) {
    if (calendar.failure === "invalid") return "news-data-invalid";
    return calendar.failure === "incomplete" ? "news-coverage-incomplete" : "news-feed-unavailable";
  }
  const { fetchedAt, from, to, events } = calendar.snapshot;
  if (![fetchedAt, from, to].every(Number.isFinite) || !Array.isArray(events)) return "news-data-invalid";
  if (fetchedAt > now + FUTURE_MS) return "news-data-invalid";
  if (now - fetchedAt > CALENDAR_MAX_AGE_MS) return "news-feed-stale";
  if (now - policy.afterMinutes * MINUTE < from || now + policy.beforeMinutes * MINUTE > to) {
    return "news-coverage-incomplete";
  }
  return null;
}

/**
 * May an entry be taken on `symbol` at `now`?
 *
 * Both entry paths call this with the calendar the Durable Object loaded and
 * the account's own blackout switch. With `symbol` null it answers only for
 * the feed, which is the same for every symbol.
 */
export function newsGuard(
  blackout: boolean,
  input: NewsInput | undefined,
  symbol: string | null,
  now: number,
): NewsVerdict {
  if (!blackout) return { protection: "none", reason: null, details: { newsProtection: "none" } };

  const calendar = input?.calendar ?? null;
  const policy = input?.policy === undefined ? PROPOSED_NEWS_POLICY : readPolicy(input.policy);
  const fetchedAt = calendar?.ok ? calendar.snapshot.fetchedAt : null;
  const feed: NewsDetails = {
    newsProvider: calendar?.ok ? calendar.snapshot.provider : (calendar?.provider ?? null),
    newsFetchedAt: iso(fetchedAt),
    newsAgeSeconds: fetchedAt === null ? null : Math.round((now - fetchedAt) / 1000),
    newsFailure: calendar === null ? "not-loaded" : failureOf(calendar),
    newsPolicy: policy?.version ?? null,
    newsDecidedAt: iso(now),
  };

  const problem = policy ? feedProblem(calendar, policy, now) : "news-data-invalid";
  if (problem || !policy || !calendar?.ok) {
    return {
      protection: "unavailable",
      reason: problem ?? "news-feed-unavailable",
      details: { newsProtection: "unavailable", ...feed },
    };
  }

  const details: NewsDetails = { newsProtection: "calendar", ...feed };
  if (symbol === null) return { protection: "calendar", reason: null, details };

  // Of several, the one that keeps entries closed longest.
  let blocking: { event: CalendarEvent; from: number; until: number } | null = null;
  for (const event of calendar.snapshot.events) {
    if (!relevant(event, policy, symbol)) continue;
    const w = blackoutWindow(event, policy);
    if (now < w.from || now >= w.until) continue;
    if (!blocking || w.until > blocking.until) blocking = { event, ...w };
  }
  if (!blocking) return { protection: "calendar", reason: null, details };

  const { event } = blocking;
  return {
    protection: "calendar",
    reason: "news-event-blackout",
    details: {
      ...details,
      newsEventId: event.eventId,
      newsOccurrenceId: event.occurrenceId,
      newsTitle: event.title,
      newsCurrency: event.currency,
      newsImpact: event.impact,
      newsTiming: event.timing,
      newsScheduledAt: iso(event.scheduledAt),
      newsBlackoutFrom: iso(blocking.from),
      newsBlackoutUntil: iso(blocking.until),
    },
  };
}

/* ----------------------------------------------------------------- status */

/** What the operator is shown about the calendar. No credentials, one event. */
export interface NewsStatus {
  provider: string | null;
  /** Null when the calendar is usable. */
  problem: Exclude<NewsRefusal, "news-event-blackout"> | null;
  failure: CalendarFailure | null;
  fetchedAt: number | null;
  /** The next relevant event ahead for the symbols asked about. */
  next: { title: string; currency: string | null; scheduledAt: number } | null;
}

export function newsStatus(input: NewsInput, symbols: readonly string[], now: number): NewsStatus {
  const { calendar } = input;
  const policy = input.policy === undefined ? PROPOSED_NEWS_POLICY : readPolicy(input.policy);
  const { reason } = newsGuard(true, input, null, now);
  const next =
    reason === null && policy && calendar?.ok
      ? calendar.snapshot.events
          .filter((e) => e.scheduledAt >= now && symbols.some((s) => relevant(e, policy, s)))
          .sort((a, b) => a.scheduledAt - b.scheduledAt)[0]
      : undefined;
  return {
    provider: calendar?.ok ? calendar.snapshot.provider : (calendar?.provider ?? null),
    problem: reason as NewsStatus["problem"],
    failure: calendar && failureOf(calendar),
    fetchedAt: calendar?.ok ? calendar.snapshot.fetchedAt : null,
    next: next ? { title: next.title, currency: next.currency, scheduledAt: next.scheduledAt } : null,
  };
}
