"use client";

import { cn } from "@/lib/cn";
import { useDesk } from "@/lib/store/useDesk";
import { useNow } from "@/lib/store/clock";
import { frozenValuation, type FrozenValuation } from "@/lib/valuation";

/**
 * The desk's one price indicator: what the prices are, and how old they are.
 *
 * It lives in the top bar, so it is on screen wherever the operator is
 * standing. That matters because a feed going quiet is not a bot-page problem -
 * the trades table and the history figures are marked against the same prices,
 * and they look exactly the same whether the feed is answering or not.
 *
 * It replaced a heartbeat chip that showed the simulation tick. That number was
 * honest and useless: the loop runs every 2.5 seconds, so it read "2s ago"
 * forever and could not tell the operator anything, while the number that CAN
 * go wrong was two clicks away on one tab. An indicator that never varies is a
 * decoration.
 *
 * The three states are not interchangeable. "Market" means open P&L and equity
 * are marked against real prices; "Simulated" means they are a model; "Stale"
 * means they are a real price that has stopped moving, which is the one an
 * operator is most likely to misread as a quiet market.
 */
export function FeedBadge() {
  const feed = useDesk((s) => s.feed);
  const positions = useDesk((s) => s.positions);
  const now = useNow();

  const age =
    feed.fetchedAt === null ? null : Math.max(0, Math.round((now - feed.fetchedAt) / 1000));

  const { label, dot, title } = describe(feed, age, frozenValuation(positions));

  return (
    <span
      className="hidden items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2 py-1 text-[10.5px] text-muted lg:flex"
      title={title}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dot)} />
      <span className="font-medium text-fg">{label}</span>
      {age !== null ? <span className="tabular text-subtle">{age}s</span> : null}
    </span>
  );
}

type Feed = ReturnType<typeof useDesk.getState>["feed"];

function describe(
  feed: Feed,
  age: number | null,
  frozen: FrozenValuation | null,
): { label: string; dot: string; title: string } {
  if (feed.status === "live" && frozen) {
    return {
      label: "Partly held",
      dot: "bg-warn",
      title: `Prices from ${feed.source}, but ${frozen.symbols.join(", ")} has no usable one. ${frozen.positions} open position(s) are held at the last valid price.`,
    };
  }
  if (feed.status === "live") {
    const unpriced = feed.unsupported.length;
    return {
      label: "Market",
      // The pulse is the one place the desk says "this is moving" without words.
      dot: age !== null && age < 30 ? "bg-long heartbeat" : "bg-long",
      title: unpriced
        ? `Prices from ${feed.source}. ${unpriced} symbol(s) it cannot price stay simulated: ${feed.unsupported.join(", ")}.`
        : `Prices from ${feed.source}.`,
    };
  }

  if (feed.status === "stale") {
    return {
      label: "Stale",
      dot: "bg-warn",
      title:
        "The price feed stopped answering. Positions are held at their last known price and are not being marked.",
    };
  }

  return {
    label: "Simulated",
    dot: "bg-paper",
    title:
      "No market feed configured. Prices are modelled, and every figure derived from them is a simulation.",
  };
}
