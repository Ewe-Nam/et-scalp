"use client";

import { cn } from "@/lib/cn";
import { useDesk } from "@/lib/store/useDesk";
import type { BotState } from "@/lib/types";

/**
 * `ring` tints a pill. `edge` marks a whole panel.
 *
 * They are separate because the live status panel used `ring`, and a tinted
 * fill that reads as "caution" on a 20px pill reads as an alarm when it is
 * washed across a full-width panel — one that was, at the time, framing a
 * green "Ready" badge in amber. A panel states the bot state; it is not
 * itself a warning. The colour moves to one edge and the dot.
 */
const STATE_STYLE: Record<
  BotState,
  { dot: string; text: string; ring: string; edge: string; label: string }
> = {
  Running: {
    dot: "bg-long heartbeat",
    text: "text-long",
    ring: "border-long/30 bg-long-soft",
    edge: "border-l-[3px] border-l-long",
    label: "Running",
  },
  Paused: {
    dot: "bg-warn",
    text: "text-warn",
    ring: "border-warn/30 bg-warn-soft",
    edge: "border-l-[3px] border-l-warn",
    label: "Paused — no new entries",
  },
  Stopped: {
    dot: "bg-subtle",
    text: "text-muted",
    ring: "border-line bg-surface-2",
    edge: "border-l-[3px] border-l-line-strong",
    label: "Stopped",
  },
  Error: {
    dot: "bg-short heartbeat",
    text: "text-short",
    ring: "border-short/30 bg-short-soft",
    edge: "border-l-[3px] border-l-short",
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
