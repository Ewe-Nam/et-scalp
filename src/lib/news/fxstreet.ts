import type { CalendarEvent, NewsImpact } from "./calendar";
import { CalendarError, type CalendarProvider } from "./provider";

/**
 * FXStreet's Economic Calendar API.
 *
 * Written from the published contract, read on 2026-12-22:
 *
 *  - https://calendar-api.fxstreet.com/swagger/v1/openapi.json
 *    `GET /{culture}/api/v1/eventDates/{dateFromUtc}/{dateToUtc}`, bearer token.
 *  - https://docs.fxstreet.com/api/authentication/oauth2/v2
 *    OAuth 2.0 client credentials, scope `calendar`, tokens good for 24 hours.
 *
 * **Never run against the real service**: that needs keys from FXStreet's
 * sales team, and this build has none. The tests use invented events in the
 * documented shape.
 *
 * What the contract does not have, and so is not here: a cancelled status (an
 * event is deleted, and is then absent from the next answer), an event's
 * category or link in this listing, and any way to authenticate a webhook,
 * which is why changes are found by asking again rather than by being told.
 */

export const FXSTREET_ID = "fxstreet";
const TOKEN_URL = "https://authorization.fxstreet.com/v2/token";
const API = "https://calendar-api.fxstreet.com/en/api/v1";

/** Far above a real four-day calendar; a bound, not an estimate. */
export const MAX_BYTES = 4_000_000;
export const MAX_EVENTS = 5_000;

export interface FxStreetCredentials {
  publicKey: string;
  privateKey: string;
}

/**
 * The two keys FXStreet issues, from Worker secrets, or null.
 *
 * Read defensively rather than declared in `cloudflare.config.ts`, where a
 * declared secret nobody holds yet blocks every deploy. Same as Exness.
 */
export function credentialsFrom(env: unknown): FxStreetCredentials | null {
  const e = env as Record<string, unknown> | null;
  const publicKey = e?.FXSTREET_PUBLIC_KEY;
  const privateKey = e?.FXSTREET_PRIVATE_KEY;
  return typeof publicKey === "string" && publicKey && typeof privateKey === "string" && privateKey
    ? { publicKey, privateKey }
    : null;
}

const invalid = (why: string) => new CalendarError("invalid", why);

/** FXStreet's four ratings carry over by name. Anything else is unrated. */
const IMPACT: Record<string, NewsImpact> = { NONE: "none", LOW: "low", MEDIUM: "medium", HIGH: "high" };

/** RFC 3339 with an offset. Without one, a runtime reads it as local time. */
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const text = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim().slice(0, max) : null;
const number = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** One occurrence. Throws when it cannot say what the event is or when. */
export function normalise(row: unknown): CalendarEvent {
  const r = row as Record<string, unknown> | null;
  if (r === null || typeof r !== "object" || Array.isArray(r)) throw invalid("an event is not an object");
  const occurrenceId = text(r.id, 100);
  const eventId = text(r.eventId, 100);
  const title = text(r.name, 200);
  if (!occurrenceId || !eventId || !title) throw invalid("an event has no identity");
  const scheduledAt =
    typeof r.dateUtc === "string" && TIMESTAMP.test(r.dateUtc) ? Date.parse(r.dateUtc) : NaN;
  if (!Number.isFinite(scheduledAt)) throw invalid("an event has no valid time");
  const updated = number(r.lastUpdated);

  return {
    provider: FXSTREET_ID,
    eventId,
    occurrenceId,
    title,
    country: text(r.countryCode, 10),
    currency: text(r.currencyCode, 10)?.toUpperCase() ?? null,
    category: null,
    scheduledAt,
    timing: r.isAllDay === true ? "all-day" : r.isTentative === true ? "tentative" : "exact",
    impact: (typeof r.volatility === "string" && Object.hasOwn(IMPACT, r.volatility)
      ? IMPACT[r.volatility]
      : "unrated"),
    status: number(r.actual) === null ? "scheduled" : "released",
    actual: number(r.actual),
    forecast: number(r.consensus),
    previous: number(r.previous),
    // Seconds since the epoch, going by the contract's example.
    updatedAt: updated === null ? null : updated * 1000,
    url: null,
  };
}

/** A whole response. One unreadable event spoils it: it could be the one. */
export function normaliseAll(body: unknown, range: { from: number; to: number }): CalendarEvent[] {
  if (!Array.isArray(body)) throw invalid("the response is not a list");
  if (body.length > MAX_EVENTS) throw invalid("the response is too long");
  const events = new Map<string, CalendarEvent>();
  for (const row of body) {
    const event = normalise(row);
    if (event.scheduledAt < range.from || event.scheduledAt > range.to) continue;
    const held = events.get(event.occurrenceId);
    if (held && held.scheduledAt !== event.scheduledAt && held.updatedAt === event.updatedAt) {
      throw invalid("one occurrence is given two times");
    }
    if (!held || (event.updatedAt ?? 0) >= (held.updatedAt ?? 0)) events.set(event.occurrenceId, event);
  }
  // Four days always include a weekday, and a weekday always has something on
  // it somewhere. None at all is a fault, not a quiet week.
  if (events.size === 0) throw invalid("the response has no events");
  return [...events.values()].sort((a, b) => a.scheduledAt - b.scheduledAt);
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
  if (status === 401 || status === 403) return new CalendarError("unauthorized", `HTTP ${status}`);
  if (status === 429) {
    const seconds = Number(retryAfter);
    return new CalendarError("rate-limited", "HTTP 429", seconds > 0 ? seconds * 1000 : null);
  }
  // The contract's "bad range" and "nothing found". Neither is an empty day.
  if (status === 400 || status === 404) return invalid(`HTTP ${status}`);
  return new CalendarError("unavailable", `HTTP ${status}`);
}

export function fxstreet(
  credentials: FxStreetCredentials,
  fetcher: typeof fetch = (input, init) => fetch(input, init),
): CalendarProvider {
  // In memory only: a bearer token does not belong in a shared cache.
  let token: { value: string; until: number } | null = null;

  const send = async (url: string, init: RequestInit): Promise<Response> => {
    try {
      // Never follow a redirect: it would carry the credentials with it.
      return await fetcher(url, { ...init, redirect: "manual" });
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      const late = name === "TimeoutError" || name === "AbortError";
      throw new CalendarError(late ? "timeout" : "unavailable", late ? "timed out" : "request failed");
    }
  };

  const bearer = async (signal: AbortSignal): Promise<string> => {
    if (token && Date.now() < token.until) return token.value;
    const response = await send(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: credentials.publicKey,
        client_secret: credentials.privateKey,
        scope: "calendar",
      }).toString(),
      signal,
    });
    // An OAuth server answers bad credentials with 400 as well as 401.
    if (response.status === 400) throw new CalendarError("unauthorized", "HTTP 400");
    if (response.status !== 200) throw refuse(response.status, response.headers.get("retry-after"));
    const body = (await boundedJson(response)) as Record<string, unknown> | null;
    const value = body?.access_token;
    const seconds = number(body?.expires_in);
    if (typeof value !== "string" || !value || seconds === null) throw invalid("no token in the response");
    token = { value, until: Date.now() + Math.max(0, seconds - 300) * 1000 };
    return value;
  };

  return {
    id: FXSTREET_ID,
    async fetch(range, signal) {
      const url = `${API}/eventDates/${new Date(range.from).toISOString()}/${new Date(range.to).toISOString()}`;
      const ask = async () =>
        send(url, {
          headers: { accept: "application/json", authorization: `Bearer ${await bearer(signal)}` },
          signal,
        });
      try {
        let response = await ask();
        if (response.status === 401) {
          // Once, with a new token: this one may have been withdrawn early.
          token = null;
          response = await ask();
        }
        if (response.status !== 200) throw refuse(response.status, response.headers.get("retry-after"));
        return normaliseAll(await boundedJson(response), range);
      } catch (error) {
        if (error instanceof CalendarError) throw error;
        // The body can be cut off by the deadline too.
        throw new CalendarError(signal.aborted ? "timeout" : "unavailable", "the response was cut short");
      }
    },
  };
}
