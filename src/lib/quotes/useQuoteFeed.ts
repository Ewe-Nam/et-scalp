"use client";

import { useEffect } from "react";
import { useDesk, FEED_STALE_MS } from "@/lib/store/useDesk";
import type { QuoteFailureKind, QuoteSnapshot } from "./types";

/**
 * Polls the desk's price feed and marks open positions against it.
 *
 * The interval is set by the vendor's credit budget, not by preference. The
 * free tier bills a credit per symbol per call and allows eight a minute, so
 * the six priceable symbols can be refreshed about every ninety seconds while
 * leaving room for the chart, which spends from the same daily allowance. It
 * matches the route's cache exactly, so a poll either returns a fresh price or
 * costs nothing.
 *
 * Ninety seconds is slow for a scalping desk, and the desk says how old its
 * prices are rather than implying they are current. The remedy is a paid plan,
 * not a smaller number here: shortening this only makes the vendor answer 429,
 * which freezes the prices outright.
 */
const POLL_MS = 90_000;

/**
 * How often to re-examine freshness between polls.
 *
 * Separate from the poll itself: if a request hangs rather than fails, no
 * response ever arrives to mark the feed stale, so something has to notice the
 * silence. Without this a dropped connection leaves the desk displaying its
 * last prices under a "live" badge indefinitely.
 */
const WATCHDOG_MS = 20_000;

const FAILURE_KINDS: readonly QuoteFailureKind[] = [
  "not-configured",
  "unauthorized",
  "rate-limited",
  "unsupported",
  "unavailable",
];

/**
 * The route names the failure in the body. The status code is only a fallback,
 * because it cannot tell a vendor outage apart from a key that was never
 * configured - both are 503, and they need different words on screen.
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
          // exists. The Worker cache upstream is what actually spares the credit.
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
