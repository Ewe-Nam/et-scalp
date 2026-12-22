"use client";

import { Badge } from "@/components/ui/Badge";
import { timeAgo } from "@/lib/format";
import { useNow } from "@/lib/store/clock";
import { useDesk } from "@/lib/store/useDesk";
import { frozenValuation } from "@/lib/valuation";

/**
 * Beside a figure that counts a position at its last valid price.
 *
 * Renders nothing while every price behind the figure is current. Without an
 * account it covers the whole desk.
 */
export function FrozenTag({ accountId }: { accountId?: string }) {
  const positions = useDesk((s) => s.positions);
  const now = useNow();
  const frozen = frozenValuation(positions, accountId);
  if (!frozen) return null;
  const age = timeAgo(new Date(frozen.since).toISOString(), now);
  return (
    <Badge
      tone="warn"
      className="ml-1.5 align-middle"
      title={`Includes ${frozen.positions} position(s) in ${frozen.symbols.join(", ")} at the last valid price, from ${age}. Not a current valuation.`}
    >
      Last known
    </Badge>
  );
}
