"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { useDesk } from "@/lib/store/useDesk";
import { completedTrades, dailySummaries, equityCurve } from "@/lib/metrics";
import { toCsv, downloadCsv } from "@/lib/csv";
import { dateOnly, dateTime, money, num, pct, price, signedMoney } from "@/lib/format";
import { symbolMeta } from "@/lib/mock/symbols";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/Card";
import { Badge, SimulatedTag } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/Misc";
import { SelectField } from "@/components/ui/Field";
import { Stat, StatGroup } from "@/components/ui/Stat";
import { DownloadIcon } from "@/components/shell/Icons";
import { DailyPnlChart, DrawdownChart, EquityCurveChart } from "@/components/history/PerformanceCharts";

const PAGE_SIZE = 25;

export default function HistoryPage() {
  const accounts = useDesk((s) => s.accounts);
  const closedTrades = useDesk((s) => s.closedTrades);
  const positions = useDesk((s) => s.positions);
  const strategies = useDesk((s) => s.strategies);
  const selectedAccountId = useDesk((s) => s.selectedAccountId);

  const [accountFilter, setAccountFilter] = useState(selectedAccountId);
  const [symbolFilter, setSymbolFilter] = useState("all");
  const [resultFilter, setResultFilter] = useState("all");
  const [strategyFilter, setStrategyFilter] = useState("all");
  const [providerFilter, setProviderFilter] = useState("all");
  const [phaseFilter, setPhaseFilter] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);

  const symbols = useMemo(() => [...new Set(closedTrades.map((t) => t.symbol))].sort(), [closedTrades]);
  const providers = useDesk((s) => s.providers);
  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const phases = useMemo(() => {
    const set = new Set<string>();
    accounts.forEach((a) => {
      if (a.compliance?.phase) set.add(a.compliance.phase);
    });
    return [...set];
  }, [accounts]);

  // `rows` are executions, one for each time a position closed or partly closed.
  // `trades` are whole positions, which is what every count and rate is of.
  const { rows, trades } = useMemo(() => {
    const all = completedTrades(closedTrades, positions);
    const matches = (t: { accountId: string; symbol: string; strategyId: string; closedAt: string }) => {
      const day = t.closedAt.slice(0, 10);
      const account = accountById.get(t.accountId);
      return (
        (accountFilter === "all" || t.accountId === accountFilter) &&
        (providerFilter === "all" || account?.providerId === providerFilter) &&
        (phaseFilter === "all" || account?.compliance?.phase === phaseFilter) &&
        (symbolFilter === "all" || t.symbol === symbolFilter) &&
        (strategyFilter === "all" || t.strategyId === strategyFilter) &&
        (!from || day >= from) &&
        (!to || day <= to)
      );
    };
    if (resultFilter === "all") {
      return { rows: closedTrades.filter(matches), trades: all.filter(matches) };
    }
    // A win or a loss is the whole position's, so all of its parts go with it.
    const chosen = all.filter((t) => (resultFilter === "win" ? t.pnl > 0 : t.pnl <= 0));
    const parts = new Set(chosen.flatMap((t) => t.parts));
    return {
      rows: closedTrades.filter((t) => parts.has(t) && matches(t)),
      trades: chosen.filter(matches),
    };
  }, [
    closedTrades,
    positions,
    accountFilter,
    symbolFilter,
    strategyFilter,
    resultFilter,
    providerFilter,
    phaseFilter,
    from,
    to,
    accountById,
  ]);

  const summary = useMemo(() => {
    const wins = trades.filter((t) => t.pnl > 0);
    const losses = trades.filter((t) => t.pnl <= 0);
    const measured = trades.flatMap((t) => (t.r === null ? [] : [t.r]));
    const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
    const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
    return {
      net: rows.reduce((s, t) => s + t.pnl, 0),
      trades: trades.length,
      wins: wins.length,
      losses: losses.length,
      winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
      profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,
      avgR: measured.length ? measured.reduce((s, r) => s + r, 0) / measured.length : 0,
    };
  }, [rows, trades]);

  const curve = useMemo(() => equityCurve(rows), [rows]);
  const days = useMemo(() => dailySummaries(rows, trades, accountFilter), [rows, trades, accountFilter]);
  const maxDd = curve.length ? Math.min(...curve.map((p) => p.drawdown)) : 0;

  const pageRows = rows.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const accountLabel = (id: string) => accounts.find((a) => a.id === id)?.label ?? id;

  const exportCsv = () => {
    const out = rows.map((t) => {
      const account = accountById.get(t.accountId);
      const profile = account?.compliance;
      return {
        ticket: t.ticket,
        // The same on every row that closed part of one position.
        position: t.positionId ?? "",
        account: accountLabel(t.accountId),
        account_kind: account?.kind ?? "",
        symbol: t.symbol,
        direction: t.direction,
        lots: t.lots,
        entry: t.entryPrice,
        exit: t.exitPrice,
        opened_at: t.openedAt,
        closed_at: t.closedAt,
        pnl: t.pnl,
        spread_cost_in_pnl: t.costs?.spread ?? "",
        assumed_slippage_in_pnl: t.costs?.slippage ?? "",
        r_multiple: t.rMultiple,
        exit_reason: t.exitReason,
        strategy_rules: t.rules?.kind ?? "",
        parameter_version: t.rules?.parameters ?? "",
        config_fingerprint: t.rules?.configFingerprint ?? "",
        compliance_provider: account?.providerId ?? "",
        compliance_phase: profile?.phase ?? "",
        compliance_review_state: profile?.reviewState ?? "",
        compliance_last_verified: profile?.lastVerified ?? "",
        data_mode: "SIMULATED",
      };
    });
    downloadCsv(
      toCsv(out),
      `et-scalp-simulated-trades-${new Date().toISOString().slice(0, 10)}.csv`,
    );
  };

  const clearFilters = () => {
    setAccountFilter("all");
    setSymbolFilter("all");
    setResultFilter("all");
    setStrategyFilter("all");
    setProviderFilter("all");
    setPhaseFilter("all");
    setFrom("");
    setTo("");
    setPage(0);
  };

  return (
    <div className="pb-4">
      <PageHeader
        title="History"
        description="Closed trades, daily results and the equity picture behind them. The table exports as CSV."
        meta={
          <>
            <Badge tone="paper">Simulated results</Badge>
            <Badge tone="neutral">{trades.length} closed trades</Badge>
          </>
        }
        actions={
          <Button
            icon={<DownloadIcon className="h-4 w-4" />}
            disabled={rows.length === 0}
            onClick={exportCsv}
          >
            Export CSV
          </Button>
        }
      />

      <Card className="mb-4">
        <CardBody className="grid gap-3 py-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <SelectField
            label="Account"
            value={accountFilter}
            onValueChange={(v) => {
              setAccountFilter(v);
              setPage(0);
            }}
            options={[{ value: "all", label: "All accounts" }, ...accounts.map((a) => ({ value: a.id, label: a.label }))]}
          />
          <SelectField
            label="Symbol"
            value={symbolFilter}
            onValueChange={(v) => {
              setSymbolFilter(v);
              setPage(0);
            }}
            options={[{ value: "all", label: "All symbols" }, ...symbols.map((s) => ({ value: s, label: s }))]}
          />
          <SelectField
            label="Strategy"
            value={strategyFilter}
            onValueChange={(v) => {
              setStrategyFilter(v);
              setPage(0);
            }}
            options={[
              { value: "all", label: "All strategies" },
              ...strategies.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
          <SelectField
            label="Provider"
            value={providerFilter}
            onValueChange={(v) => {
              setProviderFilter(v);
              setPage(0);
            }}
            options={[
              { value: "all", label: "All providers" },
              ...providers.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
          <SelectField
            label="Account phase"
            value={phaseFilter}
            onValueChange={(v) => {
              setPhaseFilter(v);
              setPage(0);
            }}
            options={[
              { value: "all", label: "All phases" },
              ...phases.map((p) => ({ value: p, label: p })),
            ]}
          />
          <SelectField
            label="Result"
            value={resultFilter}
            onValueChange={(v) => {
              setResultFilter(v);
              setPage(0);
            }}
            options={[
              { value: "all", label: "Wins and losses" },
              { value: "win", label: "Wins only" },
              { value: "loss", label: "Losses only" },
            ]}
          />
          <DateInput label="From" value={from} onChange={(v) => { setFrom(v); setPage(0); }} />
          <DateInput label="To" value={to} onChange={(v) => { setTo(v); setPage(0); }} />
        </CardBody>
      </Card>

      {rows.length === 0 ? (
        <EmptyState
          title="No closed trades in this range"
          message="No simulated trade matches the current filters. Widen the date range or clear the filters to see the full mock history."
          action={<Button onClick={clearFilters}>Clear filters</Button>}
        />
      ) : (
        <>
          <StatGroup
            className="mb-4"
            cols="grid-cols-2 sm:grid-cols-3 2xl:grid-cols-6"
            label="Range summary"
          >
            <Stat
              label="Net P&L"
              value={signedMoney(summary.net)}
              tone={summary.net >= 0 ? "long" : "short"}
              emphasis="strong"
            />
            <Stat label="Trades" value={`${summary.trades}`} sub={`${summary.wins}W / ${summary.losses}L`} />
            <Stat
              label="Win rate"
              value={pct(summary.winRate, 0)}
              footnote="Read with drawdown and profit factor"
            />
            <Stat
              label="Profit factor"
              value={summary.profitFactor === null ? "—" : num(summary.profitFactor)}
              tone={summary.profitFactor !== null && summary.profitFactor >= 1 ? "long" : "short"}
            />
            <Stat label="Average R" value={num(summary.avgR)} tone={summary.avgR >= 0 ? "long" : "short"} />
            <Stat label="Max drawdown" value={money(Math.abs(maxDd), "USD", 0)} tone="warn" />
          </StatGroup>

          <div className="mb-4 grid gap-4 xl:grid-cols-2">
            <EquityCurveChart points={curve} />
            <div className="grid gap-4">
              <DrawdownChart points={curve} />
              <DailyPnlChart days={days} />
            </div>
          </div>

          <Card className="mb-4">
            <CardHeader
              title="Daily performance summary"
              subtitle="Simulated results grouped by close date."
              actions={<SimulatedTag />}
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] text-left">
                <thead>
                  <tr className="border-b border-line bg-surface-2 text-[11.5px] font-medium text-subtle">
                    <th className="px-4 py-2.5 font-semibold">Date</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Trades</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Wins</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Losses</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Win rate</th>
                    <th className="px-3 py-2.5 text-right font-semibold">P&L</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Drawdown</th>
                  </tr>
                </thead>
                <tbody>
                  {[...days].reverse().slice(0, 14).map((d) => (
                    <tr key={d.date} className="border-b border-line/70 text-[12px] last:border-0">
                      <td className="tabular px-4 py-2 text-fg">{d.date}</td>
                      <td className="tabular px-3 py-2 text-right text-muted">{d.trades}</td>
                      <td className="tabular px-3 py-2 text-right text-long">{d.wins}</td>
                      <td className="tabular px-3 py-2 text-right text-short">{d.losses}</td>
                      <td className="tabular px-3 py-2 text-right text-muted">
                        {pct(d.trades ? (d.wins / d.trades) * 100 : 0, 0)}
                      </td>
                      <td className={cn("tabular px-3 py-2 text-right font-semibold", d.pnl >= 0 ? "text-long" : "text-short")}>
                        {signedMoney(d.pnl)}
                      </td>
                      <td className="tabular px-4 py-2 text-right text-warn">{money(d.drawdown, "USD", 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Executions"
              subtitle={`One row each time a position closed, in whole or in part. Showing ${page * PAGE_SIZE + 1}–${Math.min(rows.length, (page + 1) * PAGE_SIZE)} of ${rows.length}.`}
              actions={
                <div className="flex items-center gap-1.5">
                  <Button size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                    Previous
                  </Button>
                  <span className="tabular text-[11px] text-subtle">
                    {page + 1} / {pageCount}
                  </span>
                  <Button size="sm" disabled={page >= pageCount - 1} onClick={() => setPage((p) => p + 1)}>
                    Next
                  </Button>
                </div>
              }
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[64rem] text-left">
                <thead>
                  <tr className="border-b border-line bg-surface-2 text-[11.5px] font-medium text-subtle">
                    <th className="px-4 py-2.5 font-semibold">Closed</th>
                    <th className="px-3 py-2.5 font-semibold">Account</th>
                    <th className="px-3 py-2.5 font-semibold">Symbol</th>
                    <th className="px-3 py-2.5 font-semibold">Direction</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Size</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Entry</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Exit</th>
                    <th className="px-3 py-2.5 text-right font-semibold">R</th>
                    <th className="px-3 py-2.5 text-right font-semibold">P&L</th>
                    <th className="px-4 py-2.5 font-semibold">Exit reason</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((t) => {
                    const digits = symbolMeta(t.symbol).digits > 3 ? 4 : 2;
                    return (
                      <tr key={t.id} className="border-b border-line/70 text-[12px] last:border-0 hover:bg-surface-2/60">
                        <td className="tabular px-4 py-2 text-muted" title={dateTime(t.closedAt)}>
                          {dateOnly(t.closedAt)}
                        </td>
                        <td className="px-3 py-2 text-muted">{accountLabel(t.accountId)}</td>
                        <td className="px-3 py-2 font-medium text-fg">{t.symbol}</td>
                        <td className="px-3 py-2">
                          <span
                            className={cn(
                              "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase",
                              t.direction === "long" ? "bg-long-soft text-long" : "bg-short-soft text-short",
                            )}
                          >
                            {t.direction === "long" ? "Buy" : "Sell"}
                          </span>
                        </td>
                        <td className="tabular px-3 py-2 text-right text-muted">{t.lots.toFixed(2)}</td>
                        <td className="tabular px-3 py-2 text-right text-muted">{price(t.entryPrice, digits)}</td>
                        <td className="tabular px-3 py-2 text-right text-muted">{price(t.exitPrice, digits)}</td>
                        <td className={cn("tabular px-3 py-2 text-right", t.rMultiple >= 0 ? "text-long" : "text-short")}>
                          {t.rMultiple.toFixed(2)}R
                        </td>
                        <td className={cn("tabular px-3 py-2 text-right font-semibold", t.pnl >= 0 ? "text-long" : "text-short")}>
                          {signedMoney(t.pnl)}
                        </td>
                        <td className="px-4 py-2 text-muted">{t.exitReason}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="flex items-center gap-2 border-t border-line bg-surface-2 px-4 py-2 text-[10.5px] text-subtle">
              <SimulatedTag /> Exported rows carry a <span className="tabular">data_mode=SIMULATED</span>{" "}
              column so mock data is never mistaken for a broker statement.
            </p>
          </Card>
        </>
      )}
    </div>
  );
}

function DateInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11.5px] font-medium text-muted">{label}</span>
      <input
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="tabular w-full rounded-lg border border-line bg-surface-2 px-2.5 py-1.5 text-[12.5px] text-fg focus:border-accent focus:outline-2 focus:outline-accent/30"
      />
    </label>
  );
}
