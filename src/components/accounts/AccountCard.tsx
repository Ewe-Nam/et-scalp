"use client";

import { type ReactNode, useState } from "react";
import { cn } from "@/lib/cn";
import type { BrokerAccount } from "@/lib/types";
import { maskAccountId, money, pct, timeAgo } from "@/lib/format";
import { ACCOUNT_STATUS_LABEL, notLinkedNote } from "@/lib/accounts/status";
import { Badge } from "@/components/ui/Badge";
import { Button, IconButton } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Toggle } from "@/components/ui/Field";
import { EditIcon, EyeIcon, EyeOffIcon, TrashIcon } from "@/components/shell/Icons";
import { useDesk } from "@/lib/store/useDesk";
import { FrozenTag } from "@/components/ui/FrozenTag";
import { AccountBadges } from "@/components/compliance/AccountBadges";

const STATUS_TONE = {
  Connected: "long",
  Delayed: "warn",
  Disconnected: "short",
} as const;

export function AccountCard({
  account,
  now,
  isSelected,
  onSelect,
  onEdit,
  onRemove,
  onToggle,
  onDetails,
}: {
  account: BrokerAccount;
  now: number;
  isSelected: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onRemove: () => void;
  onToggle: (enabled: boolean) => void;
  onDetails: () => void;
}) {
  const providers = useDesk((s) => s.providers);
  const [revealed, setRevealed] = useState(false);
  const usedMarginPct =
    account.equity > 0 ? ((account.equity - account.freeMargin) / account.equity) * 100 : 0;

  return (
    <Card
      className={cn(
        "flex flex-col transition",
        isSelected ? "border-accent/45 ring-1 ring-accent/25" : "hover:border-line-strong",
        !account.enabled && "opacity-70",
      )}
    >
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-[11px] font-bold text-muted">
            {account.broker.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="truncate text-[13.5px] font-semibold text-fg">{account.label}</h3>
              {isSelected ? <Badge tone="accent">Active</Badge> : null}
            </div>
            <p className="mt-0.5 truncate text-[11.5px] text-muted">
              {account.broker}, {account.platform}, {account.server}
            </p>
            {/*
              Said on the card rather than left to the Paper badge alone. The
              line above names a broker, a platform and a server, which together
              read as a live account; one of them being a real broker's name is
              exactly why someone would go looking for these trades there.
            */}
            <p className="mt-0.5 truncate text-[10.5px] text-subtle">
              {notLinkedNote(account.broker)}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <IconButton label="Edit account" onClick={onEdit}>
            <EditIcon className="h-3.5 w-3.5" />
          </IconButton>
          <IconButton label="Remove account" onClick={onRemove}>
            <TrashIcon className="h-3.5 w-3.5" />
          </IconButton>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5">
        <Badge tone={STATUS_TONE[account.status]} dot>
          {ACCOUNT_STATUS_LABEL[account.status]}
        </Badge>
        <Badge tone="paper">{account.mode} mode</Badge>
        <AccountBadges account={account} providers={providers} compact />
        <span className="text-[10.5px] text-subtle">Updated {timeAgo(account.lastUpdate, now)}</span>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-line px-4 py-3 sm:grid-cols-4">
        <Metric label="Balance" value={money(account.balance, account.currency, 2)} />
        <Metric
          label="Equity"
          value={
            <>
              {money(account.equity, account.currency, 2)}
              <FrozenTag accountId={account.id} />
            </>
          }
          tone={account.equity >= account.balance ? "long" : "short"}
        />
        <Metric label="Free margin" value={money(account.freeMargin, account.currency, 0)} />
        <Metric label="Leverage" value={`1:${account.leverage}`} />
      </div>

      <div className="border-t border-line px-4 py-3">
        <div className="mb-1 flex items-center justify-between text-[10.5px]">
          <span className="text-subtle">Margin in use (simulated)</span>
          <span className="tabular text-muted">{pct(Math.max(0, usedMarginPct))}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-500"
            style={{ width: `${Math.min(100, Math.max(0, usedMarginPct))}%` }}
          />
        </div>
      </div>

      <div className="border-t border-line px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11.5px] font-medium text-subtle">
            Account ID
          </span>
          <span className="flex items-center gap-1.5">
            <span className="tabular text-[12px] text-fg">
              {revealed ? account.accountId : maskAccountId(account.accountId)}
            </span>
            <IconButton
              label={revealed ? "Hide account number" : "Reveal account number"}
              className="h-6 w-6"
              onClick={() => setRevealed((v) => !v)}
            >
              {revealed ? <EyeOffIcon className="h-3 w-3" /> : <EyeIcon className="h-3 w-3" />}
            </IconButton>
          </span>
        </div>
      </div>

      <div className="border-t border-line px-4 py-3">
        <p className="mb-2 text-[11.5px] font-medium text-subtle">
          Symbol mapping
        </p>
        <ul className="flex flex-wrap gap-1.5">
          {account.symbolMap.map((m) => (
            <li
              key={m.id}
              className="tabular rounded-md border border-line bg-surface-2 px-1.5 py-1 text-[10.5px] text-muted"
            >
              <span className="text-fg">{m.canonical}</span>
              <span className="mx-1 text-subtle">→</span>
              {m.brokerSymbol}
            </li>
          ))}
        </ul>
      </div>

      {account.notes ? (
        <p className="border-t border-line px-4 py-3 text-[11.5px] leading-relaxed text-muted">
          {account.notes}
        </p>
      ) : null}

      <div className="mt-auto flex items-center gap-2 border-t border-line px-4 py-3">
        <Toggle
          className="flex-1 border-0 bg-transparent px-0 py-0 hover:border-0"
          checked={account.enabled}
          onCheckedChange={onToggle}
          label="Enabled"
          description={account.enabled ? "Included in simulated activity" : "Excluded from the bot"}
        />
        <Button size="sm" onClick={onDetails}>
          Details
        </Button>
        <Button
          size="sm"
          variant={isSelected ? "secondary" : "primary"}
          disabled={isSelected}
          onClick={onSelect}
        >
          {isSelected ? "Selected" : "Select"}
        </Button>
      </div>
    </Card>
  );
}

function Metric({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: ReactNode;
  tone?: "neutral" | "long" | "short";
}) {
  return (
    <div className="min-w-0">
      <p className="text-[11.5px] font-medium text-subtle">{label}</p>
      <p
        className={cn(
          "tabular mt-0.5 truncate text-[13px] font-semibold",
          tone === "long" ? "text-long" : tone === "short" ? "text-short" : "text-fg",
        )}
      >
        {value}
      </p>
    </div>
  );
}
