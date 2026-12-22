"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";
import { NAV_ITEMS } from "./nav";
import { NAV_ICONS, CrossIcon } from "./Icons";
import { AccountSelector } from "./AccountSelector";
import { useDesk } from "@/lib/store/useDesk";
import { useNow } from "@/lib/store/clock";
import { useAccountAlerts } from "@/lib/store/selectors";
import { money, pct } from "@/lib/format";
import { positionExposure } from "@/lib/metrics";
import { Button, IconButton } from "@/components/ui/Button";
import { FrozenTag } from "@/components/ui/FrozenTag";
import { ConfirmDialog } from "@/components/ui/Modal";

export function SideNav({
  onNavigate,
  showClose,
  onClose,
}: {
  onNavigate?: () => void;
  showClose?: boolean;
  onClose?: () => void;
}) {
  const pathname = usePathname();
  const [resetOpen, setResetOpen] = useState(false);
  const resetDesk = useDesk((s) => s.resetDesk);
  const account = useDesk((s) => s.accounts.find((a) => a.id === s.selectedAccountId));
  const positions = useDesk((s) => s.positions);
  const now = useNow(5000);
  const alerts = useAccountAlerts(now);
  const openCount = positions.filter((p) => p.accountId === account?.id && p.status !== "Pending").length;

  return (
    <nav className="flex h-full flex-col gap-4 overflow-y-auto p-3">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <p className="text-[11.5px] font-medium text-subtle">
            Active account
          </p>
          {showClose ? (
            <IconButton label="Close navigation" onClick={onClose} className="h-6 w-6">
              <CrossIcon className="h-3 w-3" />
            </IconButton>
          ) : null}
        </div>
        <AccountSelector />
        {account ? (
          /*
            Was 10.5px for the whole block. These four are the figures an
            operator glances at on every screen without leaving the page they
            are on, and at that size the equity reads as a caption rather than
            a number. Equity is the one that matters, so it carries weight;
            the other three stay quiet behind it.
          */
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-lg border border-line bg-surface-2 px-2.5 py-2.5 text-[11px]">
            <dt className="text-subtle">Equity</dt>
            <dd className="tabular text-right text-[12.5px] font-semibold leading-none text-fg">
              {money(account.equity, account.currency)}
              <FrozenTag accountId={account.id} />
            </dd>
            <dt className="text-subtle">Free margin</dt>
            <dd className="tabular text-right text-muted">{money(account.freeMargin, account.currency, 0)}</dd>
            <dt className="text-subtle">Leverage</dt>
            <dd className="tabular text-right text-muted">1:{account.leverage}</dd>
            <dt className="text-subtle">Open</dt>
            <dd className="tabular text-right text-muted">{openCount} ticket(s)</dd>
          </dl>
        ) : null}
      </div>

      <div className="space-y-0.5">
        <p className="px-0.5 pb-1 text-[11.5px] font-medium text-subtle">
          Workspace
        </p>
        {NAV_ITEMS.map((item) => {
          const Icon = NAV_ICONS[item.icon];
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const badge =
            item.icon === "trades"
              ? positions.length
              : item.icon === "journal"
                ? alerts.filter((a) => !a.acknowledged).length
                : 0;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                // min-h keeps a comfortable touch target in the mobile drawer
                "group relative flex min-h-[2.75rem] items-center gap-2.5 rounded-lg py-2 pl-3.5 pr-2.5 transition",
                active
                  ? "bg-accent-soft font-semibold text-accent"
                  : "text-muted hover:bg-surface-2 hover:text-fg",
              )}
            >
              {/* Unambiguous active marker, not colour alone */}
              {active ? (
                <span
                  aria-hidden
                  className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-accent"
                />
              ) : null}
              <Icon className={cn("h-4 w-4 shrink-0", active ? "text-accent" : "text-subtle group-hover:text-fg")} />
              <span className="min-w-0 flex-1">
                <span className="block text-[12.5px] font-medium leading-tight">{item.label}</span>
                <span className="block truncate text-[10px] leading-tight text-subtle">
                  {item.description}
                </span>
              </span>
              {badge > 0 ? (
                <span className="tabular rounded-md bg-surface-3 px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                  {badge}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>

      {/* Sits directly under the navigation in the drawer; anchors to the
          bottom only on the tall desktop rail. */}
      <div className="mt-2 space-y-2 border-t border-line pt-3 lg:mt-auto lg:border-t-0 lg:pt-0">
        {account ? (
          <div className="rounded-lg border border-line bg-surface-2 px-2.5 py-2">
            <p className="text-[11.5px] font-medium text-subtle">
              Account risk scope
            </p>
            <p className="mt-1 text-[11px] leading-snug text-muted">
              Limits and alerts shown across the desk apply to{" "}
              <span className="font-medium text-fg">{account.label}</span> only.
            </p>
            <p className="mt-1.5 text-[10.5px] text-subtle">
              Equity used by open simulated positions:{" "}
              <span className="tabular text-fg">
                {pct(
                  account.equity > 0
                    ? (positions
                        .filter((p) => p.accountId === account.id)
                        .reduce((s, p) => s + positionExposure(p, account.leverage), 0) /
                        account.equity) *
                        100
                    : 0,
                )}
              </span>
            </p>
          </div>
        ) : null}
        <p className="px-1 text-[10px] leading-relaxed text-subtle">
          Paper-trading build. No broker credentials are collected and no live orders can be placed.
        </p>
        <Button size="sm" block onClick={() => setResetOpen(true)}>
          Clear the desk
        </Button>
        <ConfirmDialog
          open={resetOpen}
          onClose={() => setResetOpen(false)}
          onConfirm={resetDesk}
          title="Clear the desk?"
          description="Every simulated position, closed trade, journal entry and alert is discarded. Accounts, strategies, risk rules and compliance settings return to their shipped values."
          confirmLabel="Clear everything"
          tone="warn"
          details="Only local prototype data stored in this browser is affected."
        />
      </div>
    </nav>
  );
}
