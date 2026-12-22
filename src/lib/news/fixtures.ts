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

/** One row as FMP's documentation shows them. Its default is a high-impact dollar event. */
export const fmpRow = (over: Record<string, unknown> = {}) => ({
  date: "2026-01-06 13:30:00", country: "US", event: "Invented Sales (MoM)", currency: "USD",
  previous: 0.4, estimate: 0.2, actual: null, change: null, impact: "High",
  changePercentage: 0, unit: "%", ...over,
});

/** A low-impact euro row at noon on every weekday from `from` until `to`. */
export function fmpWeek(from: number, to: number) {
  const rows = [];
  for (let t = from; t < to; t += 86_400_000) {
    const day = new Date(t);
    if (day.getUTCDay() % 6 === 0) continue;
    rows.push(fmpRow({
      date: `${day.toISOString().slice(0, 10)} 12:00:00`, country: "DE", event: "Invented Filler",
      currency: "EUR", impact: "Low",
    }));
  }
  return rows;
}
