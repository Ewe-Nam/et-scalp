"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";
import { useDesk } from "@/lib/store/useDesk";
import { useNow } from "@/lib/store/clock";
import {
  useAccountAlerts,
  useAccountMetrics,
  useAccountPositions,
  useEffectiveRules,
  useSelectedAccount,
} from "@/lib/store/selectors";
import { duration, money, pct, signedMoney, timeAgo } from "@/lib/format";
import { deskOpenRisk, unrealizedPnl } from "@/lib/metrics";
import { Badge, SimulatedTag } from "@/components/ui/Badge";
import { Meter } from "@/components/ui/Misc";
import { IconButton } from "@/components/ui/Button";
import { CrossIcon } from "./Icons";
import { SectionLabel } from "@/components/ui/Card";

export function RightPanel({ onClose }: { onClose?: () => void }) {
  const now = useNow();
  const account = useSelectedAccount();
  const metrics = useAccountMetrics(now);
  const { rules } = useEffectiveRules();
  const alerts = useAccountAlerts(now);
  const positions = useAccountPositions();
  const book = useDesk((s) => s.positions);
  const accounts = useDesk((s) => s.accounts);
  const deskRisk = deskOpenRisk(book, accounts);
  const acknowledgeAlert = useDesk((s) => s.acknowledgeAlert);
  const open = positions.filter((p) => p.status !== "Pending");

  return (
    <div className="flex flex-col gap-5 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <SectionLabel>Risk state</SectionLabel>
          <p className="mt-0.5 text-[12px] font-semibold text-fg">{account?.label ?? "No account"}</p>
          <p className="text-[10.5px] text-subtle">
            Account-scoped — limits below apply to this account only.
          </p>
        </div>
        {onClose ? (
          <IconButton label="Close panel" onClick={onClose}>
            <CrossIcon className="h-3.5 w-3.5" />
          </IconButton>
        ) : null}
      </div>

      <div className="space-y-3 rounded-xl border border-line bg-surface p-3">
        <RiskLine
          label="Daily loss remaining"
          value={money(metrics.dailyLossRemaining, account?.currency ?? "USD", 0)}
          sub={`of ${money(rules.dailyLossLimit, account?.currency ?? "USD", 0)} limit, resets 00:00 UTC`}
          meter={{ value: metrics.dailyLossUsed, max: rules.dailyLossLimit }}
          tone={metrics.dailyLossRemaining <= 0 ? "short" : metrics.dailyLossRemaining < rules.dailyLossLimit * 0.3 ? "warn" : "long"}
        />
        <RiskLine
          label="Open exposure"
          value={pct(metrics.openExposurePct)}
          sub={`cap ${pct(rules.maxAccountExposurePct, 0)}`}
          meter={{ value: metrics.openExposurePct, max: rules.maxAccountExposurePct }}
          tone={metrics.openExposurePct > rules.maxAccountExposurePct ? "short" : "accent"}
        />
        <RiskLine
          label="Open positions"
          value={`${metrics.openPositions} / ${rules.maxOpenPositions}`}
          sub={`${metrics.pendingOrders} pending`}
          meter={{ value: metrics.openPositions, max: rules.maxOpenPositions }}
          tone={metrics.openPositions >= rules.maxOpenPositions ? "warn" : "accent"}
        />
        <RiskLine
          label="Consecutive losses"
          value={`${metrics.consecutiveLosses} / ${rules.maxConsecutiveLosses}`}
          sub="last 24 hours, a win clears it"
          meter={{ value: metrics.consecutiveLosses, max: rules.maxConsecutiveLosses }}
          tone={metrics.consecutiveLosses >= rules.maxConsecutiveLosses ? "short" : "neutral"}
        />
        <RiskLine
          label="Drawdown, equity"
          value={pct(metrics.equityDrawdownPct)}
          sub={`limit ${pct(rules.maxDrawdownPct, 0)}, open losses included, worst ${pct(metrics.maxEquityDrawdownPct)}`}
          meter={{ value: metrics.equityDrawdownPct, max: rules.maxDrawdownPct }}
          tone={rules.maxDrawdownPct > 0 && metrics.equityDrawdownPct >= rules.maxDrawdownPct ? "short" : "warn"}
        />
        <RiskLine
          label="Worst drawdown, closed trades"
          value={pct(metrics.maxDrawdownPct)}
          sub={`limit ${pct(rules.maxDrawdownPct, 0)}`}
          meter={{ value: metrics.maxDrawdownPct, max: rules.maxDrawdownPct }}
          tone={metrics.maxDrawdownPct >= rules.maxDrawdownPct ? "short" : "warn"}
        />
        <RiskLine
          label="Open risk to stops"
          value={metrics.openRisk === null ? "Unknown" : money(metrics.openRisk, account?.currency ?? "USD", 0)}
          sub={`whole desk ${deskRisk === null ? "unknown" : money(deskRisk, account?.currency ?? "USD", 0)}, before slippage, no limit set`}
          tone={metrics.openRisk === null ? "warn" : "neutral"}
        />
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <SectionLabel>Alerts</SectionLabel>
          <Badge tone={alerts.some((a) => a.severity === "error") ? "short" : alerts.length ? "warn" : "long"}>
            {alerts.length} active
          </Badge>
        </div>
        {alerts.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line bg-surface-2/60 px-3 py-4 text-center text-[11.5px] text-subtle">
            No alerts for this account.
          </p>
        ) : (
          <ul className="space-y-2">
            {alerts.slice(0, 6).map((a) => (
              <li
                key={a.id}
                className={cn(
                  "rounded-lg border px-2.5 py-2",
                  a.severity === "error"
                    ? "border-short/25 bg-short-soft"
                    : "border-warn/25 bg-warn-soft",
                  a.acknowledged && "opacity-55",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <p
                    className={cn(
                      "text-[11.5px] font-semibold",
                      a.severity === "error" ? "text-short" : "text-warn",
                    )}
                  >
                    {a.title}
                  </p>
                  <span className="shrink-0 text-[10px] text-subtle">{timeAgo(a.timestamp, now)}</span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-muted">{a.message}</p>
                {!a.acknowledged && !a.id.startsWith("derived-") ? (
                  <button
                    type="button"
                    onClick={() => acknowledgeAlert(a.id)}
                    className="mt-1.5 text-[10.5px] font-medium text-muted underline underline-offset-2 hover:text-fg"
                  >
                    Acknowledge
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <SectionLabel>Active positions</SectionLabel>
          <SimulatedTag />
        </div>
        {open.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line bg-surface-2/60 px-3 py-4 text-center text-[11.5px] text-subtle">
            No open simulated positions.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {open.map((p) => {
              const pnl = unrealizedPnl(p);
              return (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 py-2"
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[12px] font-medium text-fg">
                      <span
                        className={cn(
                          "rounded px-1 py-px text-[9.5px] font-bold uppercase",
                          p.direction === "long" ? "bg-long-soft text-long" : "bg-short-soft text-short",
                        )}
                      >
                        {p.direction === "long" ? "Buy" : "Sell"}
                      </span>
                      {p.symbol}
                      {p.unmanaged ? (
                        <span className="text-[10px] font-semibold text-warn" title="At its last valid price">
                          Held
                        </span>
                      ) : null}
                    </p>
                    <p className="tabular text-[10.5px] text-subtle">
                      {p.lots.toFixed(2)} lots, {duration(p.openedAt, now)}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "tabular shrink-0 text-[12px] font-semibold",
                      pnl >= 0 ? "text-long" : "text-short",
                    )}
                  >
                    {signedMoney(pnl)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <Link
          href="/trades"
          className="mt-2 block text-center text-[11px] font-medium text-accent hover:underline"
        >
          Open the trades workspace
        </Link>
      </div>
    </div>
  );
}

function RiskLine({
  label,
  value,
  sub,
  meter,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  meter?: { value: number; max: number };
  tone: "long" | "short" | "warn" | "accent" | "neutral";
}) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-[11px] text-muted">{label}</span>
        <span
          className={cn(
            "tabular text-[12px] font-semibold",
            tone === "short" ? "text-short" : tone === "warn" ? "text-warn" : tone === "long" ? "text-long" : "text-fg",
          )}
        >
          {value}
        </span>
      </div>
      {meter ? <Meter value={meter.value} max={meter.max} tone={tone} /> : null}
      <p className="mt-1 text-[10px] text-subtle">{sub}</p>
    </div>
  );
}
