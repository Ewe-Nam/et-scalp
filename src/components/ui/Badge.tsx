import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type Tone = "neutral" | "accent" | "long" | "short" | "warn" | "info" | "paper";

const TONES: Record<Tone, string> = {
  neutral: "bg-surface-3 text-muted border-line",
  accent: "bg-accent-soft text-accent border-accent/25",
  long: "bg-long-soft text-long border-long/25",
  short: "bg-short-soft text-short border-short/25",
  warn: "bg-warn-soft text-warn border-warn/25",
  info: "bg-info-soft text-info border-info/25",
  paper: "bg-paper-soft text-paper border-paper/30",
};

export function Badge({
  children,
  tone = "neutral",
  className,
  dot,
  uppercase,
  title,
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
  dot?: boolean;
  uppercase?: boolean;
  /** Hover text. Used where the badge is a summary of something longer. */
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold leading-4",
        uppercase && "tracking-[0.08em] uppercase",
        TONES[tone],
        className,
      )}
    >
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

/** The paper-trading marker used across the product. Always visible, never muted. */
export function PaperBadge({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border border-paper/35 bg-paper-soft px-2 py-1 text-[10.5px] font-bold uppercase tracking-[0.1em] text-paper",
        className,
      )}
      title="Simulated activity only. Real order execution is disabled in this release."
    >
      <span className="h-1.5 w-1.5 rounded-full bg-paper" />
      {compact ? "Paper" : "Paper Trading"}
    </span>
  );
}

export function SimulatedTag({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "rounded border border-paper/25 bg-paper-soft px-1 py-px text-[9.5px] font-semibold uppercase tracking-[0.08em] text-paper",
        className,
      )}
    >
      Simulated
    </span>
  );
}
