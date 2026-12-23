import type { BotState } from "@/lib/types";

/** How each bot state looks on the live status panel. The colour is one edge and a dot, never a fill. */
export const STATE_STYLE: Record<
  BotState,
  { dot: string; text: string; edge: string; label: string }
> = {
  Running: {
    dot: "bg-long heartbeat",
    text: "text-long",
    edge: "border-l-[3px] border-l-long",
    label: "Running",
  },
  Paused: {
    dot: "bg-warn",
    text: "text-warn",
    edge: "border-l-[3px] border-l-warn",
    label: "Paused — no new entries",
  },
  Stopped: {
    dot: "bg-subtle",
    text: "text-muted",
    edge: "border-l-[3px] border-l-line-strong",
    label: "Stopped",
  },
  Error: {
    dot: "bg-short heartbeat",
    text: "text-short",
    edge: "border-l-[3px] border-l-short",
    label: "Error",
  },
};
