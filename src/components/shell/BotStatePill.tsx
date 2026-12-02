"use client";

import { cn } from "@/lib/cn";
import { useDesk } from "@/lib/store/useDesk";
import type { BotState } from "@/lib/types";

const STATE_STYLE: Record<BotState, { dot: string; text: string; ring: string; label: string }> = {
  Running: {
    dot: "bg-long heartbeat",
    text: "text-long",
    ring: "border-long/30 bg-long-soft",
    label: "Running",
  },
  Paused: {
    dot: "bg-warn",
    text: "text-warn",
    ring: "border-warn/30 bg-warn-soft",
    label: "Paused — no new entries",
  },
  Stopped: {
    dot: "bg-subtle",
    text: "text-muted",
    ring: "border-line bg-surface-2",
    label: "Stopped",
  },
  Error: {
    dot: "bg-short heartbeat",
    text: "text-short",
    ring: "border-short/30 bg-short-soft",
    label: "Error",
  },
};

export function BotStatePill({ className, full }: { className?: string; full?: boolean }) {
  const botState = useDesk((s) => s.botState);
  const style = STATE_STYLE[botState];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 py-1 text-[11px] font-semibold",
        style.ring,
        style.text,
        className,
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", style.dot)} aria-hidden />
      {full ? style.label : botState}
    </span>
  );
}

export { STATE_STYLE };
