import type { CalendarEvent, CalendarFailure, CalendarResult, CalendarSnapshot } from "./calendar";

/**
 * Fetching a calendar, whoever publishes it.
 *
 * Called by the Durable Object before its critical section, never inside it.
 */

export class CalendarError extends Error {
  constructor(
    readonly kind: Exclude<CalendarFailure, "not-configured">,
    message: string,
    /** What the provider asked us to wait, if it said. */
    readonly retryAfterMs: number | null = null,
  ) {
    super(message);
    this.name = "CalendarError";
  }
}

export interface CalendarProvider {
  id: string;
  /** Every event in the range, validated, or a `CalendarError`. */
  fetch(range: { from: number; to: number }, signal: AbortSignal): Promise<CalendarEvent[]>;
}

const DAY = 86_400_000;

/**
 * Yesterday to three days ahead, on UTC midnights.
 *
 * Whole days so every request in a day is the same request. Yesterday, because
 * an event with no confirmed time closes its whole day and a little after.
 */
export function rangeFor(now: number): { from: number; to: number } {
  const today = Math.floor(now / DAY) * DAY;
  return { from: today - DAY, to: today + 3 * DAY };
}

/** How long a good calendar is reused before asking again. */
export const REFRESH_MS = 5 * 60_000;
/** How long to leave a failing provider alone. */
export const RETRY_MS = 60_000;
const MAX_RETRY_MS = 15 * 60_000;
/** For everything one load does. A tick waits on this, so it is short. */
export const TIMEOUT_MS = 3_000;

/** A calendar read back from the shared cache, or null if it is not one. */
function readSnapshot(value: unknown, provider: string): CalendarSnapshot | null {
  const s = value as CalendarSnapshot | null;
  return s !== null &&
    typeof s === "object" &&
    s.provider === provider &&
    [s.fetchedAt, s.from, s.to].every(Number.isFinite) &&
    Array.isArray(s.events)
    ? s
    : null;
}

/**
 * One provider, asked at most once per `REFRESH_MS`.
 *
 * A new answer replaces the old one whole, which is what makes a moved or
 * withdrawn event stop applying: there is no merging, so nothing is left over.
 *
 * When the provider cannot be reached the last good calendar is still handed
 * back, with the time it was fetched and what went wrong since, and the entry
 * decision refuses it once it is too old. When the provider answers but refuses
 * us, or answers with something unreadable or with days missing, the old
 * calendar is dropped at once: things may have
 * changed in a way we were just prevented from seeing.
 */
export function calendarLoader(provider: CalendarProvider | null, cache?: () => Cache | undefined) {
  let good: CalendarSnapshot | null = null;
  let last: CalendarResult | null = null;
  let until = 0;

  return async function load(now: number): Promise<CalendarResult> {
    if (!provider) return { ok: false, provider: null, failure: "not-configured" };
    if (last && now < until) return last;

    const range = rangeFor(now);
    const key = new Request(`https://news.internal/v1/${provider.id}/${range.from}`, { method: "GET" });
    const accept = (snapshot: CalendarSnapshot): CalendarResult => {
      good = snapshot;
      until = snapshot.fetchedAt + REFRESH_MS;
      return (last = { ok: true, snapshot });
    };

    try {
      const hit = await cache?.()?.match(key);
      const held = hit ? readSnapshot(await hit.json().catch(() => null), provider.id) : null;
      if (held && held.fetchedAt <= now && now - held.fetchedAt < REFRESH_MS) return accept(held);

      const events = await provider.fetch(range, AbortSignal.timeout(TIMEOUT_MS));
      const snapshot: CalendarSnapshot = { provider: provider.id, fetchedAt: now, ...range, events };
      await cache?.()?.put(
        key,
        new Response(JSON.stringify(snapshot), {
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": `max-age=${REFRESH_MS / 1000}`,
          },
        }),
      );
      return accept(snapshot);
    } catch (error) {
      const known = error instanceof CalendarError ? error : null;
      const kind = known?.kind ?? "unavailable";
      // The kind only. A provider's message can repeat what it was sent.
      console.warn(`[news] ${provider.id}: ${kind}`);
      until = now + Math.min(Math.max(known?.retryAfterMs ?? RETRY_MS, RETRY_MS), MAX_RETRY_MS);
      if (kind === "invalid" || kind === "incomplete" || kind === "unauthorized") good = null;
      last = good
        ? { ok: true, snapshot: good, refreshFailure: kind }
        : { ok: false, provider: provider.id, failure: kind };
      return last;
    }
  };
}
