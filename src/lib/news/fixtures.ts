import type { CalendarEvent, CalendarResult } from "./calendar";

/** Invented events for tests. None of this came from a provider. */

export const MINUTE = 60_000;

export function eventAt(scheduledAt: number, over: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    provider: "test", eventId: "evt-1", occurrenceId: "occ-1", title: "Invented release",
    country: "US", currency: "USD", category: null, scheduledAt, timing: "exact", impact: "high",
    status: "scheduled", actual: null, forecast: null, previous: null, updatedAt: null, url: null,
    ...over,
  };
}

/** A calendar fetched at `now` that reaches a day either side of it. */
export function calendarAt(now: number, events: CalendarEvent[], over = {}): CalendarResult {
  const day = 86_400_000;
  return {
    ok: true,
    snapshot: { provider: "test", fetchedAt: now, from: now - day, to: now + 3 * day, events, ...over },
  };
}
