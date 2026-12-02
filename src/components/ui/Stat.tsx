import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Meter } from "./Misc";
import type { Tone } from "./Badge";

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
  emphasis?: "normal" | "strong";
  footnote?: ReactNode;
  className?: string;
}) {
  const valueTone: Record<Tone, string> = {
    neutral: "text-fg",
    accent: "text-accent",
    long: "text-long",
    short: "text-short",
    warn: "text-warn",
    info: "text-info",
    paper: "text-paper",
  };

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-line bg-surface p-3.5 shadow-[var(--shadow-card)]",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-subtle">{label}</p>
        {sub ? <span className="shrink-0 text-[10.5px] text-subtle">{sub}</span> : null}
      </div>
      <p
        className={cn(
          "tabular font-semibold leading-none break-words",
          emphasis === "strong" ? "text-[22px] sm:text-[25px]" : "text-[18px] sm:text-[19px]",
          valueTone[tone],
        )}
      >
        {value}
      </p>
      {meter ? <Meter value={meter.value} max={meter.max} tone={meter.tone ?? tone} /> : null}
      {footnote ? (
        <p className="text-[10.5px] leading-snug text-subtle">{footnote}</p>
      ) : null}
    </div>
  );
}
