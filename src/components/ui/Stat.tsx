import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Meter } from "./Misc";
import type { Tone } from "./Badge";

/**
 * Groups readouts into one instrument panel.
 *
 * The cells are separated by hairlines rather than each being its own floating
 * card. Ten identical bordered boxes give the eye nowhere to land; one panel
 * with ruled divisions reads as a single instrument, and leaves emphasis free
 * to mean something.
 *
 * The hairlines come from a 1px grid gap over a line-coloured ground, which
 * stays exact at any column count and needs no per-cell border bookkeeping.
 */
export function StatGroup({
  children,
  cols = "grid-cols-2 lg:grid-cols-4",
  className,
  label,
}: {
  children: ReactNode;
  cols?: string;
  className?: string;
  label?: string;
}) {
  return (
    <div
      aria-label={label}
      className={cn("overflow-hidden rounded-lg border border-line", className)}
    >
      <div className={cn("grid gap-px bg-line", cols)}>{children}</div>
    </div>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone = "neutral",
  meter,
  emphasis = "normal",
  footnote,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  tone?: Tone;
  meter?: { value: number; max: number; tone?: Tone };
  /** `hero` is the one number a view is answering. Use it once per screen. */
  emphasis?: "normal" | "strong" | "hero";
  footnote?: ReactNode;
  className?: string;
}) {
  const valueTone: Record<Tone, string> = {
    neutral: "text-fg",
    accent: "text-fg",
    long: "text-long",
    short: "text-short",
    warn: "text-warn",
    info: "text-info",
    paper: "text-paper",
  };

  // A real ramp, not two sizes two pixels apart. If every figure is the same
  // size, the layout is telling the operator that spread matters as much as
  // the daily loss limit, which is false.
  const valueSize = {
    hero: "readout",
    strong: "tabular text-[24px] font-semibold leading-none tracking-tight sm:text-[27px]",
    normal: "tabular text-[16px] font-semibold leading-none sm:text-[17px]",
  }[emphasis];

  return (
    <div className={cn("flex min-w-0 flex-col gap-2 bg-surface p-3.5", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <p className="field-label truncate">{label}</p>
        {sub ? <span className="field-label shrink-0 tabular">{sub}</span> : null}
      </div>

      <p className={cn("break-words", valueSize, valueTone[tone])}>{value}</p>

      {meter ? <Meter value={meter.value} max={meter.max} tone={meter.tone ?? tone} /> : null}

      {footnote ? (
        <p className="text-[11px] leading-snug text-subtle">{footnote}</p>
      ) : null}
    </div>
  );
}
