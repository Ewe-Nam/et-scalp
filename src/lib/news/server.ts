import { env } from "cloudflare:workers";
import { workerCache } from "../quotes/instruments";
import type { CalendarResult } from "./calendar";
import { credentialsFrom, fxstreet } from "./fxstreet";
import { calendarLoader } from "./provider";

/**
 * The desk's calendar. The one place that knows which provider supplies it.
 *
 * There is no route in front of this: a browser gets the desk's own summary,
 * never the provider's data or a way to ask for it.
 */
let load: ReturnType<typeof calendarLoader> | null = null;

export function loadCalendar(now: number): Promise<CalendarResult> {
  if (!load) {
    const credentials = credentialsFrom(env);
    load = calendarLoader(credentials ? fxstreet(credentials) : null, workerCache);
  }
  return load(now);
}
