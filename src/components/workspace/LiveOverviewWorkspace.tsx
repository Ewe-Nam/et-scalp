"use client";

import { useState } from "react";
import { useDesk } from "@/lib/store/useDesk";
import { useNow } from "@/lib/store/clock";
import {
  useAccountAlerts,
  useAccountMetrics,
  useCompliance,
  useEffectiveRules,
  useReadiness,
  useSelectedAccount,
} from "@/lib/store/selectors";
import { money, num, pct, signedMoney, timeAgo } from "@/lib/format";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { FrozenTag } from "@/components/ui/FrozenTag";
import { Stat, StatGroup } from "@/components/ui/Stat";
import { InlineNote } from "@/components/ui/Misc";
import { BotControls } from "@/components/bot/BotControls";
import { LiveStatusPanel } from "@/components/bot/LiveStatusPanel";
import { EnginePanel } from "@/components/bot/EnginePanel";
import { ChartPanel } from "@/components/chart/ChartPanel";

export function LiveOverviewWorkspace() {
  const now = useNow();
  const account = useSelectedAccount();
  const metrics = useAccountMetrics(now);
  const { rules } = useEffectiveRules();
  const readiness = useReadiness(now);
  const alerts = useAccountAlerts(now);
  const symbol = useDesk((s) => s.selectedSymbol);
  const strategy = useDesk((s) => s.strategies.find((x) => x.id === s.activeStrategyId));
  const compliance = useCompliance(now);

  const [moreMetrics, setMoreMetrics] = useState(false);

  // Readiness scores the operational checks, the outstanding compliance
  // requirements and the per-account opt-in together, so a start is permitted
  // only when the whole list passes.
  const currency = account?.currency ?? "USD";
  /** A label for a figure that counts open positions at their marks. */
  const marked = (label: string) => (
    <>
      {label}
      {account ? <FrozenTag accountId={account.id} /> : null}
    </>
  );
  const spreadOk = metrics.avgSpreadPoints <= rules.maxSpreadPoints;
  const slipOk = metrics.maxSlippagePoints <= rules.maxSlippagePoints;

  return (
    <div className="space-y-4">
      <LiveStatusPanel
        accountLabel={account?.label ?? "No account"}
        accountStatus={account?.status ?? "Disconnected"}
        symbol={symbol}
        strategyName={strategy?.name ?? null}
        now={now}
        readiness={readiness}
        alerts={alerts}
        compliance={compliance}
        openPositions={metrics.openPositions}
        openExposurePct={metrics.openExposurePct}
        exposureCapPct={rules.maxAccountExposurePct}
        dailyLossRemaining={metrics.dailyLossRemaining}
        currency={currency}
      />

      {/*
        The controls sit directly under the status panel, above the numbers.

        They used to be the last thing on the page, below the whole
        performance section and the chart, which meant starting or stopping
        the bot was a scroll — and a stop is the one action on this screen
        that is ever urgent. The reading order now matches what the screen is
        for: what the desk is doing, what you can do about it, then how it
        has gone.

        The readiness checklist no longer sits beside them. It is one click
        away inside the controls instead, because it is a list you read once
        to unblock a start and never again, and on this screen it took as
        much room as the numbers it sat above.
      */}
      <BotControls readiness={readiness} />

      {/* Directly under the run controls, because it answers the question the
          run controls raise: the bot is running — running on what? */}
      <EnginePanel />

      {/* Metrics in three tiers of importance. Risk stays above win rate. */}
      <section aria-label="Simulated performance" className="space-y-3">
        {/* Primary — the three numbers that decide whether to keep trading.
            Net P&L takes the hero size and the widest column; the two limits
            sit beside it so a breach is read in the same glance. */}
        <StatGroup
          cols="grid-cols-1 sm:grid-cols-[1.4fr_1fr_1fr]"
          label="Primary risk and performance"
        >
          <Stat
            label={marked("Net P&L")}
            value={signedMoney(metrics.netPnl, currency)}
            tone={metrics.netPnl >= 0 ? "long" : "short"}
            emphasis="hero"
            sub="today, UTC"
            footnote="Realized plus unrealized, simulated"
          />
          <Stat
            label={marked("Daily loss remaining")}
            value={money(metrics.dailyLossRemaining, currency, 0)}
            tone={
              metrics.dailyLossRemaining <= 0
                ? "short"
                : metrics.dailyLossRemaining < rules.dailyLossLimit * 0.3
                  ? "warn"
                  : "long"
            }
            emphasis="strong"
            meter={{ value: metrics.dailyLossUsed, max: rules.dailyLossLimit }}
            footnote={`Limit ${money(rules.dailyLossLimit, currency, 0)}, resets 00:00 UTC`}
          />
          <Stat
            label={marked("Open exposure")}
            value={pct(metrics.openExposurePct)}
            tone={metrics.openExposurePct > rules.maxAccountExposurePct ? "short" : "accent"}
            emphasis="strong"
            meter={{ value: metrics.openExposurePct, max: rules.maxAccountExposurePct }}
            footnote={`Cap ${pct(rules.maxAccountExposurePct, 0)} of equity`}
          />
        </StatGroup>

        {/* Secondary — position and drawdown context */}
        <StatGroup cols="grid-cols-2 lg:grid-cols-3" label="Position and drawdown">
          <Stat
            label="Realized P&L"
            value={signedMoney(metrics.realizedPnl, currency)}
            tone={metrics.realizedPnl >= 0 ? "long" : "short"}
            sub={`${metrics.trades} trades today, UTC`}
          />
          <Stat
            label={marked("Unrealized P&L")}
            value={signedMoney(metrics.unrealizedPnl, currency)}
            tone={metrics.unrealizedPnl >= 0 ? "long" : "short"}
            sub={`${metrics.openPositions} open`}
          />
          <Stat
            label={marked("Equity drawdown")}
            value={pct(metrics.equityDrawdownPct)}
            tone={rules.maxDrawdownPct > 0 && metrics.equityDrawdownPct >= rules.maxDrawdownPct ? "short" : "warn"}
            meter={{ value: metrics.equityDrawdownPct, max: rules.maxDrawdownPct }}
            footnote={`Now, open losses included. ${money(metrics.equityDrawdown, currency, 0)} below the peak, worst ${pct(metrics.maxEquityDrawdownPct)}`}
          />
          <Stat
            label="Max closed drawdown"
            value={pct(metrics.maxDrawdownPct)}
            tone={metrics.maxDrawdownPct >= rules.maxDrawdownPct ? "short" : "warn"}
            meter={{ value: metrics.maxDrawdownPct, max: rules.maxDrawdownPct }}
            footnote={`Limit ${pct(rules.maxDrawdownPct, 0)}, ${money(metrics.maxDrawdown, currency, 0)} below the peak, closed trades`}
          />
          <Stat
            label={marked("Open risk to stops")}
            value={metrics.openRisk === null ? "Unknown" : money(metrics.openRisk, currency, 0)}
            tone={metrics.openRisk === null ? "warn" : "neutral"}
            footnote="From current prices, pending orders included, before slippage. No limit set"
          />
          <Stat
            label="Open positions"
            value={`${metrics.openPositions} / ${rules.maxOpenPositions}`}
            tone={metrics.openPositions >= rules.maxOpenPositions ? "warn" : "neutral"}
            meter={{ value: metrics.openPositions, max: rules.maxOpenPositions }}
            footnote={`${metrics.pendingOrders} pending, ${rules.maxOpenSetups} setups max`}
          />
        </StatGroup>

        {/* Analytical — always on large screens, behind "More metrics" below it */}
        <div className={moreMetrics ? "block" : "hidden lg:block"}>
          <StatGroup cols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" label="Trade quality">
            <Stat
              label="Win rate"
              value={pct(metrics.winRate, 0)}
              sub={`${metrics.wins}W / ${metrics.losses}L`}
              tone="neutral"
              footnote={`Over ${metrics.trades} simulated trades closed today, UTC — read with drawdown and profit factor`}
            />
            <Stat
              label="Profit factor"
              value={metrics.profitFactor === null ? "—" : num(metrics.profitFactor)}
              tone={metrics.profitFactor !== null && metrics.profitFactor >= 1 ? "long" : "short"}
              footnote="Gross win ÷ gross loss, simulated"
            />
            <Stat
              label="Average win / loss"
              value={`${signedMoney(metrics.avgWin, currency, 0)} / ${signedMoney(metrics.avgLoss, currency, 0)}`}
              tone="neutral"
              footnote={`Expectancy ${signedMoney(metrics.expectancy, currency, 2)} per trade`}
            />
            <Stat
              label="Current spread"
              value={`${metrics.avgSpreadPoints} pts`}
              tone={spreadOk ? "long" : "short"}
              footnote={
                spreadOk
                  ? `Within the ${rules.maxSpreadPoints} pt limit`
                  : `Above the ${rules.maxSpreadPoints} pt limit — entries blocked`
              }
            />
            <Stat
              label="Slippage"
              value={`${metrics.maxSlippagePoints} pts`}
              tone={slipOk ? "long" : "warn"}
              footnote={
                slipOk
                  ? `Within the ${rules.maxSlippagePoints} pt limit`
                  : `Above the ${rules.maxSlippagePoints} pt limit`
              }
            />
          </StatGroup>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="max-w-[62ch] text-[11px] leading-relaxed text-subtle">
            All figures are simulated and scoped to {account?.label ?? "the selected account"}.
            Daily figures start again at 00:00 UTC; drawdown is measured across the full simulated
            history for this account.
          </p>
          <span className="lg:hidden">
            <Button size="sm" onClick={() => setMoreMetrics((v) => !v)}>
              {moreMetrics ? "Fewer metrics" : "More metrics"}
            </Button>
          </span>
        </div>
      </section>

      <ChartPanel />

      {alerts.length ? (
        <Card>
          <CardHeader
            title="Active alerts"
            subtitle={`Scoped to ${account?.label ?? "this account"} — another account's breach never blocks this one.`}
            actions={
              <Badge tone={alerts.some((a) => a.severity === "error") ? "short" : "warn"}>
                {alerts.length}
              </Badge>
            }
          />
          <CardBody className="space-y-2">
            {alerts.map((a) => (
              <InlineNote key={a.id} tone={a.severity === "error" ? "short" : "warn"}>
                <span className="font-semibold">{a.title}</span> — {a.message}
                <span className="ml-1 text-subtle">({timeAgo(a.timestamp, now)})</span>
              </InlineNote>
            ))}
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
