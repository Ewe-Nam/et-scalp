"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import type { Tone } from "./Badge";

export function EmptyState({
  title,
  message,
  action,
  icon,
  className,
}: {
  title: string;
  message: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong bg-surface-2/60 px-6 py-12 text-center",
        className,
      )}
    >
      <div className="mb-1 text-subtle">{icon ?? <EmptyIcon />}</div>
      <p className="text-[13px] font-semibold text-fg">{title}</p>
      <p className="max-w-sm text-[12px] leading-relaxed text-muted">{message}</p>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

function EmptyIcon() {
  return (
    <svg viewBox="0 0 32 32" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.3">
      <rect x="4" y="7" width="24" height="18" rx="2.5" />
      <path d="M4 13h24M11 7v18" strokeOpacity="0.5" />
    </svg>
  );
}

export function Meter({
  value,
  max,
  tone = "accent",
  className,
}: {
  value: number;
  max: number;
  tone?: Tone;
  className?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const bar: Record<string, string> = {
    accent: "bg-accent",
    long: "bg-long",
    short: "bg-short",
    warn: "bg-warn",
    info: "bg-info",
    paper: "bg-paper",
    neutral: "bg-line-strong",
  };
  return (
    <div
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-surface-3", className)}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={cn("h-full rounded-full transition-[width] duration-500", bar[tone])} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Disclosure({
  summary,
  children,
  className,
}: {
  summary: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-muted transition hover:text-fg"
      >
        <svg
          viewBox="0 0 12 12"
          className={cn("h-3 w-3 transition-transform", open && "rotate-90")}
          aria-hidden
        >
          <path d="M4.5 3 8 6l-3.5 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {summary}
      </button>
      {open ? <div className="mt-2">{children}</div> : null}
    </div>
  );
}

export function KeyValueGrid({
  rows,
  className,
}: {
  rows: Array<[string, ReactNode]>;
  className?: string;
}) {
  return (
    <dl className={cn("grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[11.5px]", className)}>
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-subtle">{k}</dt>
          <dd className="tabular break-all text-right text-fg">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function InlineNote({
  children,
  tone = "info",
  className,
  icon,
}: {
  children: ReactNode;
  tone?: "info" | "warn" | "short" | "paper";
  className?: string;
  icon?: ReactNode;
}) {
  const tones = {
    info: "border-info/25 bg-info-soft text-info",
    warn: "border-warn/25 bg-warn-soft text-warn",
    short: "border-short/25 bg-short-soft text-short",
    paper: "border-paper/25 bg-paper-soft text-paper",
  } as const;
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2 text-[11.5px] leading-relaxed",
        tones[tone],
        className,
      )}
    >
      {icon ?? (
        <svg viewBox="0 0 16 16" className="mt-px h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
          <circle cx="8" cy="8" r="6.2" />
          <path d="M8 5.2v.2M8 7.4v3.4" strokeLinecap="round" />
        </svg>
      )}
      <span className="min-w-0">{children}</span>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-surface-3", className)} />;
}
