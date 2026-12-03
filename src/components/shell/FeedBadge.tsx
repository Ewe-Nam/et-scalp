"use client";

import { useDesk } from "@/lib/store/useDesk";
import { Badge } from "@/components/ui/Badge";

/**
 * What the desk's prices are, in two words and a tooltip.
 *
 * Earns its place because the three states are not interchangeable and the
 * numbers beside it look identical in all of them. "Market" means open P&L and
 * equity are marked against real prices; "Simulated" means they are a model;
 * "Stale" means they are a real price that has stopped moving, which is the
 * one an operator is most likely to misread as calm.
 */
export function FeedBadge({ compact = false }: { compact?: boolean }) {
  const feed = useDesk((s) => s.feed);

  if (feed.status === "live") {
    const unpriced = feed.unsupported.length;
    return (
      <Badge
        tone="info"
        dot
        uppercase
        title={
          unpriced
            ? `Prices from ${feed.source}. ${unpriced} symbol(s) it cannot price stay simulated: ${feed.unsupported.join(", ")}.`
            : `Prices from ${feed.source}.`
        }
      >
        Market prices
      </Badge>
    );
  }

  if (feed.status === "stale") {
    return (
      <Badge
        tone="warn"
        dot
        uppercase
        title="The price feed stopped answering. Positions are held at their last known price and are not being marked."
      >
        {compact ? "Stale" : "Prices stale"}
      </Badge>
    );
  }

  return (
    <Badge
      tone="paper"
      uppercase
      title="No market feed configured. Prices are modelled, and every figure derived from them is a simulation."
    >
      Simulated prices
    </Badge>
  );
}
