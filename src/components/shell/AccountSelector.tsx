"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { useDesk } from "@/lib/store/useDesk";
import { money, STATUS_TONE } from "@/lib/format";
import { Badge } from "@/components/ui/Badge";
import { FrozenTag } from "@/components/ui/FrozenTag";

const DOT: Record<string, string> = {
  Connected: "bg-long",
  Delayed: "bg-warn",
  Disconnected: "bg-short",
};

export function AccountSelector({ compact = false }: { compact?: boolean }) {
  const accounts = useDesk((s) => s.accounts);
  const selectedId = useDesk((s) => s.selectedAccountId);
  const selectAccount = useDesk((s) => s.selectAccount);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const selected = accounts.find((a) => a.id === selectedId);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Active account: ${selected?.label ?? "none selected"}. Change account.`}
        title="Change the active simulated account"
        className={cn(
          "flex w-full items-center gap-2.5 rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-left transition hover:border-line-strong",
          compact ? "max-w-[15rem]" : "",
        )}
      >
        <span
          className={cn(
            "h-2 w-2 shrink-0 rounded-full",
            DOT[selected?.status ?? "Disconnected"],
            selected?.status === "Connected" && "heartbeat",
          )}
          aria-hidden
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-semibold leading-tight text-fg">
            {selected?.label ?? "No account"}
          </span>
          <span className="block truncate text-[10.5px] leading-tight text-subtle">
            {selected ? `${selected.broker}, ${selected.platform}, ${selected.mode}` : "Add an account to begin"}
          </span>
        </span>
        <svg viewBox="0 0 12 12" className="h-3 w-3 shrink-0 text-subtle" aria-hidden>
          <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </button>

      {open ? (
        <div
          role="listbox"
          className="rise absolute left-0 right-0 z-40 mt-1.5 min-w-[17rem] overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--shadow-pop)]"
        >
          <p className="border-b border-line px-3 py-2 text-[11.5px] font-medium text-subtle">
            Simulated accounts
          </p>
          <ul className="max-h-72 overflow-y-auto py-1">
            {accounts.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={a.id === selectedId}
                  onClick={() => {
                    selectAccount(a.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center gap-2.5 px-3 py-2 text-left transition hover:bg-surface-2",
                    a.id === selectedId && "bg-accent-soft/60",
                  )}
                >
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", DOT[a.status])} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[12.5px] font-medium text-fg">{a.label}</span>
                      {!a.enabled ? <Badge tone="neutral">Disabled</Badge> : null}
                    </span>
                    <span className="block truncate text-[10.5px] text-subtle">
                      {a.broker}, {a.platform}, {a.server}
                    </span>
                  </span>
                  <span className="tabular shrink-0 text-[11px] text-muted">
                    {money(a.equity, a.currency, 0)}
                    <FrozenTag accountId={a.id} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Link
            href="/accounts"
            onClick={() => setOpen(false)}
            className="block border-t border-line px-3 py-2 text-[11.5px] font-medium text-accent transition hover:bg-surface-2"
          >
            Manage accounts
          </Link>
        </div>
      ) : null}
    </div>
  );
}

export function StatusDot({ status }: { status: string }) {
  return <span className={cn("h-2 w-2 rounded-full", DOT[status])} aria-hidden />;
}

export { STATUS_TONE };
