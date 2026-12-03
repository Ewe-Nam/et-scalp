"use client";

import { useEffect } from "react";
import { useDesk, FEED_STALE_MS } from "@/lib/store/useDesk";
import type { QuoteFailureKind, QuoteSnapshot } from "./types";

/**
 * Polls the desk's price feed and marks open positions against it.
 *
 * Polled rather than streamed. OANDA does offer a price stream, but a Worker
 * cannot hold one open on the desk's behalf, and a browser holding it directly
 * would need the credentials in the page. A few seconds of latency is an
 * honest trade for keeping the token server-side; the interval is tuned to the
 * route's own cache so a poll returns fresh data rather than the copy it just
 * served.
 */
const POLL_MS = 6000;

/**
 * How often to re-examine freshness between polls.
 *
 * Separate from the poll itself: if a request hangs rather than fails, no
 * response ever arrives to mark the feed stale, so something has to notice the
 * silence. Without this a dropped connection leaves the desk displaying its
 * last prices under a "live" badge indefinitely.
 */
const WATCHDOG_MS = 5000;

const FAILURE_KINDS: readonly QuoteFailureKind[] = [
  "not-configured",
  "misconfigured",
  "unauthorized",
  "rate-limited",
  "unsupported",
  "unavailable",
];

/**
 * The route names the failure in the body. The status code is only a fallback,
 * because several kinds share one code - a rejected token and a wrong account
 * id are both 502, and they need different words on screen.
 */
function failureFrom(body: { error?: string } | null, status: number): QuoteFailureKind {
  const named = FAILURE_KINDS.find((k) => k === body?.error);
  if (named) return named;
  return status === 429 ? "rate-limited" : "unavailable";
}

export function useQuoteFeed(): void {
  const applyQuotes = useDesk((s) => s.applyQuotes);
  const markFeedFailure = useDesk((s) => s.markFeedFailure);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    const load = async () => {
      try {
        const response = await fetch("/api/quotes", {
          signal: controller.signal,
          // The browser must not serve this from its own cache: the desk needs
          // to know whether the feed answered just now, not whether a copy
          // exists. The Worker cache upstream is what actually spares OANDA.
          cache: "no-store",
        });
        if (cancelled) return;

        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { error?: string } | null;
          markFeedFailure(failureFrom(body, response.status), Date.now());
          return;
        }

        const snapshot = (await response.json()) as QuoteSnapshot;
        if (!cancelled) applyQuotes(snapshot, Date.now());
      } catch {
        // An aborted request is an unmount, not an outage.
        if (!cancelled) markFeedFailure("unavailable", Date.now());
      }
    };

    void load();
    const poll = window.setInterval(() => void load(), POLL_MS);

    const watchdog = window.setInterval(() => {
      const { feed } = useDesk.getState();
      if (feed.status !== "live" || feed.fetchedAt === null) return;
      if (Date.now() - feed.fetchedAt > FEED_STALE_MS) {
        markFeedFailure("unavailable", Date.now());
      }
    }, WATCHDOG_MS);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(poll);
      window.clearInterval(watchdog);
    };
  }, [applyQuotes, markFeedFailure]);
}
