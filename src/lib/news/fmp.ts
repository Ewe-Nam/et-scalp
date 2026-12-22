import type { CalendarEvent, NewsImpact } from "./calendar";
import { CalendarError, type CalendarProvider } from "./provider";

/**
 * Financial Modeling Prep's Economic Data Releases Calendar.
 *
 * Written from the published documentation, read on 2026-12-22:
 *
 *  - https://site.financialmodelingprep.com/developer/docs/stable/economics-calendar
 *    `GET /stable/economic-calendar?from&to`, 90 days at most, times in UTC.
 *  - https://site.financialmodelingprep.com/developer/docs
 *    The key goes in an `apikey` header or the query string. The header is
 *    used here, so that the key is never part of a URL.
 *
 * **Never answered with real events**: that needs a key on a plan that
 * includes this calendar, and this build has none. The tests use invented
 * events in the documented shape.
 *
 * What FMP does not give, and so is not made up here: an identifier for an
 * event, a cancelled or tentative status, when a row last changed, a category,
 * or a link. A moved or withdrawn event is only noticed because the next
 * answer replaces this one whole.
 */

export const FMP_ID = "fmp";
const ENDPOINT = "https://financialmodelingprep.com/stable/economic-calendar";
const DAY = 86_400_000;

/** FMP's documented limit on one request. */
export const MAX_RANGE_DAYS = 90;
/** Bounds on an answer, not estimates of one. */
export const MAX_BYTES = 8_000_000;
export const MAX_EVENTS = 20_000;

/**
 * The key, from a Worker secret, or null.
 *
 * Read defensively rather than declared in `cloudflare.config.ts`, where a
 * declared secret nobody holds yet blocks every deploy. Same as Exness.
 */
export function apiKeyFrom(env: unknown): string | null {
  const key = (env as Record<string, unknown> | null)?.FMP_API_KEY;
  return typeof key === "string" && key.trim() ? key.trim() : null;
}

const invalid = (why: string) => new CalendarError("invalid", why);

/**
 * The documentation shows one value, "Medium", and does not list the rest.
 * These three can only mean one thing. Anything else, "None" included, is
 * unrated, which the policy counts as if it could be large.
 */
const IMPACT: Record<string, NewsImpact> = { low: "low", medium: "medium", high: "high" };

/** `2026-12-08 04:30:00`, which FMP documents as UTC and does not mark as such. */
function utc(value: unknown): number {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return NaN;
  const at = Date.parse(`${value.replace(" ", "T")}Z`);
  // Catches a date that does not exist but that a parser would roll forward.
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 19).replace("T", " ") === value ? at : NaN;
}

const text = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, max) : null;
const number = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** One event. Throws when it cannot say what the event is or when. */
export function normalise(row: unknown): CalendarEvent {
  const r = row as Record<string, unknown> | null;
  if (r === null || typeof r !== "object" || Array.isArray(r)) throw invalid("an event is not an object");
  const title = text(r.event, 200);
  if (!title) throw invalid("an event has no name");
  const scheduledAt = utc(r.date);
  if (!Number.isFinite(scheduledAt)) throw invalid("an event has no valid time");
  const impact = typeof r.impact === "string" ? r.impact.trim().toLowerCase() : "";

  return {
    provider: FMP_ID,
    eventId: null,
    occurrenceId: null,
    title,
    country: text(r.country, 10),
    currency: text(r.currency, 10)?.toUpperCase() ?? null,
    category: null,
    scheduledAt,
    timing: "exact",
    impact: Object.hasOwn(IMPACT, impact) ? IMPACT[impact] : "unrated",
    // Worked out from the figure: FMP sends no status.
    status: number(r.actual) === null ? "scheduled" : "released",
    actual: number(r.actual),
    forecast: number(r.estimate),
    previous: number(r.previous),
    updatedAt: null,
    url: null,
  };
}

/**
 * A whole response. One unreadable event spoils it: it could be the one.
 *
 * Every weekday asked about must have something on it. The calendar spans
 * some 150 countries, so a weekday with nothing at all is far more likely to
 * be missing from the answer than to be quiet, and nothing else in the answer
 * would say so.
 */
export function normaliseAll(body: unknown, range: { from: number; to: number }): CalendarEvent[] {
  if (!Array.isArray(body)) throw invalid("the response is not a list");
  if (body.length > MAX_EVENTS) throw invalid("the response is too long");
  const events = body
    .map(normalise)
    .filter((e) => e.scheduledAt >= range.from && e.scheduledAt <= range.to)
    .sort((a, b) => a.scheduledAt - b.scheduledAt);

  const seen = new Set(events.map((e) => Math.floor(e.scheduledAt / DAY)));
  for (let day = Math.floor(range.from / DAY); day * DAY < range.to; day += 1) {
    const weekday = new Date(day * DAY).getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !seen.has(day)) {
      throw new CalendarError("incomplete", "a weekday has no events");
    }
  }
  return events;
}

/** The body as JSON, giving up once it is larger than any real answer. */
async function boundedJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw invalid("the response is empty");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw invalid("the response is too large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw invalid("the response is not JSON");
  }
}

function refuse(status: number, retryAfter: string | null): CalendarError {
  // 401 is what FMP answers without a valid key. 402 and 403 are read the same
  // way: the key does not open this calendar, and asking again will not help.
  if (status === 401 || status === 402 || status === 403) {
    return new CalendarError("unauthorized", `HTTP ${status}`);
  }
  if (status === 429) {
    const seconds = Number(retryAfter);
    return new CalendarError("rate-limited", "HTTP 429", seconds > 0 ? seconds * 1000 : null);
  }
  // Neither a bad request nor nothing found is an empty calendar.
  if (status === 400 || status === 404) return invalid(`HTTP ${status}`);
  return new CalendarError("unavailable", `HTTP ${status}`);
}

const date = (t: number) => new Date(t).toISOString().slice(0, 10);

export function fmp(
  apiKey: string,
  fetcher: typeof fetch = (input, init) => fetch(input, init),
): CalendarProvider {
  return {
    id: FMP_ID,
    async fetch(range, signal) {
      if (!(range.from < range.to) || range.to - range.from > MAX_RANGE_DAYS * DAY) {
        throw invalid(`a request must cover 1 to ${MAX_RANGE_DAYS} days`);
      }
      // Whole days, widened outwards. No country filter: an event that names
      // no country or currency still has to be seen.
      const url = `${ENDPOINT}?from=${date(range.from)}&to=${date(Math.ceil(range.to / DAY) * DAY)}`;
      try {
        const response = await fetcher(url, {
          headers: { accept: "application/json", apikey: apiKey },
          // Never follow a redirect: it would carry the key with it.
          redirect: "manual",
          signal,
        });
        if (response.status !== 200) throw refuse(response.status, response.headers.get("retry-after"));
        return normaliseAll(await boundedJson(response), range);
      } catch (error) {
        if (error instanceof CalendarError) throw error;
        const name = error instanceof Error ? error.name : "";
        const late = signal.aborted || name === "TimeoutError" || name === "AbortError";
        throw new CalendarError(late ? "timeout" : "unavailable", late ? "timed out" : "request failed");
      }
    },
  };
}
