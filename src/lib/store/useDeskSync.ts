"use client";

import { useEffect } from "react";
import { syncDesk } from "./useDesk";

/**
 * Keeps this browser's view of the desk current.
 *
 * It replaced two separate loops: a `setInterval` that ran the trading
 * simulation inside the page, and a poller that fetched quotes for it. Both
 * were in the tab, which meant closing the tab stopped the bot. Neither
 * exists now — the Durable Object steps the desk and reads the feed — so all
 * that is left here is reading the result.
 *
 * A poll also steps a desk that the alarm has let go idle, so a paused desk
 * being watched still shows live prices without a Durable Object waking every
 * few seconds for one that nobody has opened.
 */
const POLL_MS = 2500;

export function useDeskSync(): void {
  useEffect(() => {
    let cancelled = false;

    const read = () => {
      // A hidden tab is not being read by anybody. The bot carries on without
      // it; this just stops a backgrounded window spending a request every
      // couple of seconds to update pixels nobody is looking at.
      if (document.hidden) return;
      if (!cancelled) void syncDesk();
    };

    const poll = window.setInterval(read, POLL_MS);
    // Coming back to the tab should not wait out the interval — that is the
    // moment the numbers on screen are most obviously out of date.
    document.addEventListener("visibilitychange", read);

    return () => {
      cancelled = true;
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", read);
    };
  }, []);
}
