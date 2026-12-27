"use client";

import { useMemo } from "react";
import { cn } from "@/lib/cn";
import type {
  PartialTakeProfit,
  RiskField,
  RiskRuleSet,
  RiskScopeKind,
  SizingMode,
  ValidationIssue,
} from "@/lib/types";
import { newId, useDesk } from "@/lib/store/useDesk";
import { resolveRules, scopeKey } from "@/lib/risk/resolve";
import { validateRules } from "@/lib/risk/validate";
import { SIZING_LABEL } from "@/lib/format";
import { SYMBOLS } from "@/lib/mock/symbols";
import { Card, CardBody, CardHeader, SectionLabel } from "@/components/ui/Card";
import { Button, IconButton } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { NumberField, SegmentedControl, SelectField, Toggle } from "@/components/ui/Field";
import { InlineNote } from "@/components/ui/Misc";
import { PlusIcon, TrashIcon } from "@/components/shell/Icons";
import { AccountComplianceSummary } from "@/components/compliance/AccountComplianceSummary";

const SCOPE_OPTIONS: Array<{ value: RiskScopeKind; label: string }> = [
  { value: "global", label: "Global default" },
  { value: "account", label: "Per account" },
  { value: "symbol", label: "Per symbol" },
  { value: "strategy", label: "Per strategy" },
];

const SOURCE_TONE = {
  global: "neutral",
  // Provider sits between global and account, and reads as a shared default
  // rather than a decision about this account — so it stays visually quiet.
  provider: "neutral",
  account: "info",
  symbol: "accent",
  strategy: "warn",
} as const;

/** Fields shown in the effective-rule summary, in reading order. */
const SUMMARY_FIELDS: Array<{ field: RiskField; label: string; render: (r: RiskRuleSet) => string }> = [
  { field: "sizingMode", label: "Sizing mode", render: (r) => SIZING_LABEL[r.sizingMode] },
  {
    field: "riskPerTrade",
    label: "Risk per trade",
    render: (r) => (r.sizingMode === "percent-risk" ? `${r.riskPerTrade}% of equity a setup` : `${r.riskPerTrade} a setup`),
  },
  { field: "baseLotSize", label: "Base lot size", render: (r) => `${r.baseLotSize} lots` },
  { field: "positionsPerSetup", label: "Positions per setup", render: (r) => `${r.positionsPerSetup}` },
  { field: "maxOpenSetups", label: "Max open setups", render: (r) => `${r.maxOpenSetups}` },
  { field: "maxOpenPositions", label: "Max open tickets", render: (r) => `${r.maxOpenPositions}` },
  { field: "maxAccountExposurePct", label: "Max exposure", render: (r) => `${r.maxAccountExposurePct}% of equity` },
  { field: "stopLossPips", label: "Stop loss", render: (r) => `${r.stopLossPips} pips` },
  { field: "takeProfitPips", label: "Final take profit", render: (r) => `${r.takeProfitPips} pips` },
  {
    field: "partials",
    label: "Partial take profits",
    render: (r) => (r.partials.length ? r.partials.map((p) => `${p.label} @ ${p.distancePips}p / ${p.closePercent}%`).join(", ") : "None"),
  },
  {
    field: "breakEven",
    label: "Break-even",
    render: (r) => (r.breakEven.enabled ? `at +${r.breakEven.triggerPips}p, offset ${r.breakEven.offsetPips}p` : "Off"),
  },
  {
    field: "trailing",
    label: "Trailing stop",
    render: (r) => (r.trailing.enabled ? `starts +${r.trailing.startPips}p, trails ${r.trailing.distancePips}p` : "Off"),
  },
  { field: "lockInProfit", label: "Lock in profit", render: (r) => (r.lockInProfit ? "On" : "Off") },
  { field: "maxHoldingMinutes", label: "Max holding time", render: (r) => `${r.maxHoldingMinutes} min` },
  { field: "dailyLossLimit", label: "Daily loss limit", render: (r) => `${r.dailyLossLimit}` },
  { field: "maxDrawdownPct", label: "Max drawdown", render: (r) => `${r.maxDrawdownPct}%` },
  { field: "maxConsecutiveLosses", label: "Max consecutive losses", render: (r) => `${r.maxConsecutiveLosses}` },
  { field: "maxSpreadPoints", label: "Max spread", render: (r) => `${r.maxSpreadPoints} pts` },
  { field: "maxSlippagePoints", label: "Max slippage", render: (r) => `${r.maxSlippagePoints} pts` },
  { field: "minHoldingSeconds", label: "Minimum holding time", render: (r) => `${r.minHoldingSeconds}s` },
  { field: "maxTradesPerHour", label: "Trade frequency cap", render: (r) => `${r.maxTradesPerHour}/hour` },
  { field: "maxOrdersPerMinute", label: "Order frequency cap", render: (r) => `${r.maxOrdersPerMinute}/min` },
  {
    field: "maxConcurrentExposurePct",
    label: "Concurrent exposure cap",
    render: (r) => `${r.maxConcurrentExposurePct}% of equity`,
  },
];

export function PositionControlWorkspace() {
  const defaults = useDesk((s) => s.defaults);
  const overrides = useDesk((s) => s.overrides);
  const accounts = useDesk((s) => s.accounts);
  const strategies = useDesk((s) => s.strategies);
  const scopeKind = useDesk((s) => s.scopeKind);
  const scopeTargetAccount = useDesk((s) => s.scopeTargetAccount);
  const scopeTargetSymbol = useDesk((s) => s.scopeTargetSymbol);
  const scopeTargetStrategy = useDesk((s) => s.scopeTargetStrategy);
  const setScope = useDesk((s) => s.setScope);
  const setOverride = useDesk((s) => s.setOverride);
  const clearOverrideField = useDesk((s) => s.clearOverrideField);
  const clearScope = useDesk((s) => s.clearScope);
  const selectedAccountId = useDesk((s) => s.selectedAccountId);
  const selectedSymbol = useDesk((s) => s.selectedSymbol);
  const activeStrategyId = useDesk((s) => s.activeStrategyId);

  const targetKey =
    scopeKind === "account"
      ? scopeTargetAccount
      : scopeKind === "symbol"
        ? scopeTargetSymbol
        : scopeKind === "strategy"
          ? scopeTargetStrategy
          : undefined;

  /** Rules as they resolve for the scope currently being edited. */
  const scopeResolved = useMemo(
    () =>
      resolveRules(defaults, overrides, {
        accountId: scopeKind === "account" ? targetKey : null,
        symbol: scopeKind === "symbol" ? targetKey : null,
        strategyId: scopeKind === "strategy" ? targetKey : null,
        accounts,
        strategies,
      }),
    [defaults, overrides, scopeKind, targetKey, accounts, strategies],
  );

  /** Rules as they resolve for the live desk selection (what the bot would use). */
  const liveResolved = useMemo(
    () =>
      resolveRules(defaults, overrides, {
        accountId: selectedAccountId,
        symbol: selectedSymbol,
        strategyId: activeStrategyId,
        accounts,
        strategies,
      }),
    [defaults, overrides, selectedAccountId, selectedSymbol, activeStrategyId, accounts, strategies],
  );

  const patchMap = scopeKind === "global" ? defaults : (overrides[scopeKey(scopeKind, targetKey)] ?? {});
  const rules = scopeResolved.rules;
  const issues = useMemo(() => validateRules(rules), [rules]);
  const liveIssues = useMemo(() => validateRules(liveResolved.rules), [liveResolved]);

  const isOverridden = (field: RiskField) =>
    scopeKind === "global" ? true : (patchMap as Partial<RiskRuleSet>)[field] !== undefined;

  const set = (field: RiskField, value: RiskRuleSet[RiskField]) =>
    setOverride(scopeKind, targetKey, { [field]: value } as Partial<RiskRuleSet>);

  const issueFor = (field: ValidationIssue["field"]) =>
    issues.find((i) => i.field === field && i.severity === "error")?.message;
  const warningFor = (field: ValidationIssue["field"]) =>
    issues.find((i) => i.field === field && i.severity === "warning")?.message;

  const overrideCount = scopeKind === "global" ? 0 : Object.keys(patchMap).length;

  const fieldBadge = (field: RiskField) => {
    if (scopeKind === "global") return undefined;
    const prov = scopeResolved.provenance[field];
    return isOverridden(field) ? (
      <button
        type="button"
        onClick={() => clearOverrideField(scopeKind, targetKey, field)}
        className="rounded border border-accent/30 bg-accent-soft px-1 py-px text-[9.5px] font-semibold uppercase tracking-[0.06em] text-accent transition hover:brightness-110"
        title="Reset to the inherited value"
      >
        Override, reset
      </button>
    ) : (
      <span
        className="rounded border border-line bg-surface-3 px-1 py-px text-[9.5px] font-medium text-subtle"
        title={`Inherited from ${prov.sourceLabel}`}
      >
        Inherited
      </span>
    );
  };

  const addPartial = () => {
    if (rules.partials.length >= 5) return;
    const last = rules.partials[rules.partials.length - 1];
    const next: PartialTakeProfit = {
      id: newId("tp"),
      label: `TP${rules.partials.length + 1}`,
      distancePips: last ? last.distancePips + 20 : 25,
      closePercent: 10,
    };
    set("partials", [...rules.partials, next]);
  };

  const updatePartial = (id: string, p: Partial<PartialTakeProfit>) =>
    set(
      "partials",
      rules.partials.map((row) => (row.id === id ? { ...row, ...p } : row)),
    );

  const removePartial = (id: string) =>
    set(
      "partials",
      rules.partials
        .filter((row) => row.id !== id)
        .map((row, i) => ({ ...row, label: `TP${i + 1}` })),
    );

  const errorCount = issues.filter((i) => i.severity === "error").length;

  return (
    <div className="space-y-4">
      {/* Scope picker */}
      <Card>
        <div className="flex flex-wrap items-end gap-3 px-4 py-3.5 sm:px-5">
          <div className="flex flex-col gap-1">
            <span className="text-[11.5px] font-medium text-muted">Editing scope</span>
            <SegmentedControl<RiskScopeKind>
              value={scopeKind}
              onChange={(kind) => setScope({ scopeKind: kind })}
              options={SCOPE_OPTIONS}
            />
          </div>

          {scopeKind === "account" ? (
            <SelectField
              className="min-w-[13rem]"
              label="Account"
              value={scopeTargetAccount}
              onValueChange={(scopeTargetAccount) => setScope({ scopeTargetAccount })}
              options={accounts.map((a) => ({ value: a.id, label: a.label }))}
            />
          ) : null}
          {scopeKind === "symbol" ? (
            <SelectField
              className="min-w-[13rem]"
              label="Symbol"
              value={scopeTargetSymbol}
              onValueChange={(scopeTargetSymbol) => setScope({ scopeTargetSymbol })}
              options={SYMBOLS.map((s) => ({ value: s.canonical, label: `${s.canonical} — ${s.display}` }))}
            />
          ) : null}
          {scopeKind === "strategy" ? (
            <SelectField
              className="min-w-[13rem]"
              label="Strategy profile"
              value={scopeTargetStrategy}
              onValueChange={(scopeTargetStrategy) => setScope({ scopeTargetStrategy })}
              options={strategies.map((s) => ({ value: s.id, label: s.name }))}
            />
          ) : null}

          <div className="ml-auto flex items-center gap-2">
            {scopeKind !== "global" ? (
              <>
                <Badge tone={overrideCount ? "accent" : "neutral"}>
                  {overrideCount} field{overrideCount === 1 ? "" : "s"} overridden
                </Badge>
                <Button size="sm" disabled={!overrideCount} onClick={() => clearScope(scopeKind, targetKey)}>
                  Clear overrides
                </Button>
              </>
            ) : (
              <Badge tone="neutral">Applies everywhere unless overridden</Badge>
            )}
          </div>
        </div>
        <p className="border-t border-line px-4 py-2 text-[11px] leading-relaxed text-subtle sm:px-5">
          Precedence, most specific first:{" "}
          <span className="font-medium text-fg">symbol → strategy → account → global default</span>.
          Fields you do not override here keep inheriting from the next scope down.
        </p>
      </Card>

      {errorCount > 0 ? (
        <InlineNote tone="short">
          <strong className="font-semibold">
            {errorCount} setting{errorCount === 1 ? "" : "s"} cannot be applied.
          </strong>{" "}
          The bot cannot start until these are resolved.
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {issues
              .filter((i) => i.severity === "error")
              .map((i, n) => (
                <li key={`${i.field}-${n}`}>{i.message}</li>
              ))}
          </ul>
        </InlineNote>
      ) : null}

      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-4">
          {/* Sizing */}
          <Card>
            <CardHeader title="Position sizing" subtitle="How the size of each simulated entry is calculated." />
            <CardBody className="space-y-3">
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-medium text-muted">Sizing mode</span>
                  {fieldBadge("sizingMode")}
                </div>
                <SegmentedControl<SizingMode>
                  value={rules.sizingMode}
                  onChange={(v) => set("sizingMode", v)}
                  options={[
                    { value: "fixed-lot", label: "Fixed lot" },
                    { value: "fixed-cash", label: "Fixed cash risk" },
                    { value: "percent-risk", label: "Percentage risk" },
                  ]}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <NumberField
                  label="Risk per trade"
                  value={rules.riskPerTrade}
                  onValueChange={(v) => set("riskPerTrade", v)}
                  min={0}
                  step={rules.sizingMode === "percent-risk" ? 0.05 : 5}
                  suffix={rules.sizingMode === "percent-risk" ? "%" : "cash"}
                  badge={fieldBadge("riskPerTrade")}
                  error={issueFor("riskPerTrade")}
                  hint={warningFor("riskPerTrade") ?? "For the whole setup, shared by its positions."}
                />
                <NumberField
                  label="Base lot size"
                  value={rules.baseLotSize}
                  onValueChange={(v) => set("baseLotSize", v)}
                  min={0}
                  step={0.01}
                  suffix="lots"
                  badge={fieldBadge("baseLotSize")}
                  error={issueFor("baseLotSize")}
                  hint={rules.sizingMode === "fixed-lot" ? "Used directly for every entry." : "Fallback when a calculated size is unavailable."}
                />
                <NumberField
                  label="Positions per setup"
                  value={rules.positionsPerSetup}
                  onValueChange={(v) => set("positionsPerSetup", v)}
                  min={1}
                  max={20}
                  badge={fieldBadge("positionsPerSetup")}
                  error={issueFor("positionsPerSetup")}
                  hint="Tickets opened when one signal fires."
                />
              </div>
            </CardBody>
          </Card>

          {/* Counts and caps */}
          <Card>
            <CardHeader title="Counts and caps" subtitle="Hard ceilings on how much the bot may have working at once." />
            <CardBody>
              <div className="grid gap-3 sm:grid-cols-3">
                <NumberField
                  label="Maximum open setups"
                  value={rules.maxOpenSetups}
                  onValueChange={(v) => set("maxOpenSetups", v)}
                  min={1}
                  max={50}
                  badge={fieldBadge("maxOpenSetups")}
                  error={issueFor("maxOpenSetups")}
                />
                <NumberField
                  label="Maximum open tickets"
                  value={rules.maxOpenPositions}
                  onValueChange={(v) => set("maxOpenPositions", v)}
                  min={1}
                  max={100}
                  badge={fieldBadge("maxOpenPositions")}
                  error={issueFor("maxOpenPositions")}
                  hint={warningFor("maxOpenPositions")}
                />
                <NumberField
                  label="Maximum account exposure"
                  value={rules.maxAccountExposurePct}
                  onValueChange={(v) => set("maxAccountExposurePct", v)}
                  min={0}
                  max={100}
                  step={1}
                  suffix="%"
                  badge={fieldBadge("maxAccountExposurePct")}
                  error={issueFor("maxAccountExposurePct")}
                />
              </div>
            </CardBody>
          </Card>

          {/* Exits */}
          <Card>
            <CardHeader
              title="Stops and targets"
              subtitle="A stop loss is mandatory. Partial take profits close a share of the position at each level."
            />
            <CardBody className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <NumberField
                  label="Stop loss"
                  value={rules.stopLossPips}
                  onValueChange={(v) => set("stopLossPips", v)}
                  min={0}
                  suffix="pips"
                  badge={fieldBadge("stopLossPips")}
                  error={issueFor("stopLossPips")}
                />
                <NumberField
                  label="Final take profit"
                  value={rules.takeProfitPips}
                  onValueChange={(v) => set("takeProfitPips", v)}
                  min={0}
                  suffix="pips"
                  badge={fieldBadge("takeProfitPips")}
                  error={issueFor("takeProfitPips")}
                  hint={warningFor("takeProfitPips")}
                />
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <SectionLabel>Partial take profits</SectionLabel>
                    {fieldBadge("partials")}
                  </div>
                  <Button
                    size="sm"
                    icon={<PlusIcon className="h-3.5 w-3.5" />}
                    disabled={rules.partials.length >= 5}
                    onClick={addPartial}
                  >
                    Add level
                  </Button>
                </div>
                <div className="overflow-hidden rounded-lg border border-line">
                  <div className="grid grid-cols-[3rem_1fr_1fr_2.25rem] gap-2 border-b border-line bg-surface-2 px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-subtle">
                    <span>Level</span>
                    <span>Distance</span>
                    <span>Close</span>
                    <span />
                  </div>
                  {rules.partials.length === 0 ? (
                    <p className="px-3 py-4 text-center text-[11.5px] text-subtle">
                      No partial levels — the whole position runs to the final target.
                    </p>
                  ) : (
                    rules.partials.map((p) => (
                      <div
                        key={p.id}
                        className="grid grid-cols-[3rem_1fr_1fr_2.25rem] items-center gap-2 border-b border-line/70 px-3 py-2 last:border-0"
                      >
                        <span className="tabular text-[11.5px] font-semibold text-fg">{p.label}</span>
                        <div className="relative">
                          <input
                            type="number"
                            min={0}
                            aria-label={`${p.label} distance in pips`}
                            value={p.distancePips}
                            onChange={(e) => updatePartial(p.id, { distancePips: Number(e.target.value) })}
                            className="tabular w-full rounded-md border border-line bg-surface-2 px-2 py-1 pr-10 text-[12px] text-fg focus:border-accent focus:outline-2 focus:outline-accent/30"
                          />
                          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-subtle">
                            pips
                          </span>
                        </div>
                        <div className="relative">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            aria-label={`${p.label} percentage closed`}
                            value={p.closePercent}
                            onChange={(e) => updatePartial(p.id, { closePercent: Number(e.target.value) })}
                            className="tabular w-full rounded-md border border-line bg-surface-2 px-2 py-1 pr-7 text-[12px] text-fg focus:border-accent focus:outline-2 focus:outline-accent/30"
                          />
                          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-subtle">
                            %
                          </span>
                        </div>
                        <IconButton label={`Remove ${p.label}`} onClick={() => removePartial(p.id)}>
                          <TrashIcon className="h-3.5 w-3.5" />
                        </IconButton>
                      </div>
                    ))
                  )}
                  <div className="flex items-center justify-between border-t border-line bg-surface-2 px-3 py-2 text-[11px]">
                    <span className="text-subtle">Total closed by partials</span>
                    <span
                      className={cn(
                        "tabular font-semibold",
                        rules.partials.reduce((s, p) => s + p.closePercent, 0) > 100
                          ? "text-short"
                          : "text-fg",
                      )}
                    >
                      {rules.partials.reduce((s, p) => s + p.closePercent, 0)}%
                    </span>
                  </div>
                </div>
                {issueFor("partials") ? (
                  <p className="mt-1.5 text-[11px] text-short">{issueFor("partials")}</p>
                ) : warningFor("partials") ? (
                  <p className="mt-1.5 text-[11px] text-subtle">{warningFor("partials")}</p>
                ) : null}
              </div>
            </CardBody>
          </Card>

          {/* Stop management */}
          <Card>
            <CardHeader title="Stop management" subtitle="How the stop moves once a position is in profit." />
            <CardBody className="space-y-3">
              <div className="flex items-center justify-end gap-2">{fieldBadge("breakEven")}</div>
              <Toggle
                checked={rules.breakEven.enabled}
                onCheckedChange={(enabled) => set("breakEven", { ...rules.breakEven, enabled })}
                label="Break-even stop"
                description="Move the stop to entry once the trigger distance is reached."
              />
              {rules.breakEven.enabled ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <NumberField
                    label="Trigger distance"
                    value={rules.breakEven.triggerPips}
                    onValueChange={(v) => set("breakEven", { ...rules.breakEven, triggerPips: v })}
                    min={0}
                    suffix="pips"
                    error={issueFor("breakEven")}
                  />
                  <NumberField
                    label="Offset beyond entry"
                    value={rules.breakEven.offsetPips}
                    onValueChange={(v) => set("breakEven", { ...rules.breakEven, offsetPips: v })}
                    min={0}
                    suffix="pips"
                  />
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2 pt-1">{fieldBadge("trailing")}</div>
              <Toggle
                checked={rules.trailing.enabled}
                onCheckedChange={(enabled) => set("trailing", { ...rules.trailing, enabled })}
                label="Trailing stop"
                description="Follow price once the start distance is cleared."
              />
              {rules.trailing.enabled ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <NumberField
                    label="Start distance"
                    value={rules.trailing.startPips}
                    onValueChange={(v) => set("trailing", { ...rules.trailing, startPips: v })}
                    min={0}
                    suffix="pips"
                    error={issueFor("trailing")}
                  />
                  <NumberField
                    label="Trail distance"
                    value={rules.trailing.distancePips}
                    onValueChange={(v) => set("trailing", { ...rules.trailing, distancePips: v })}
                    min={0}
                    suffix="pips"
                    hint={warningFor("trailing")}
                  />
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2 pt-1">{fieldBadge("lockInProfit")}</div>
              <Toggle
                checked={rules.lockInProfit}
                onCheckedChange={(v) => set("lockInProfit", v)}
                label="Lock in profit"
                description="Never let a position that reached TP1 close below break-even."
              />
            </CardBody>
          </Card>

          {/* Circuit breakers */}
          <Card>
            <CardHeader
              title="Circuit breakers and execution limits"
              subtitle="Account-scoped guards that halt new entries. These apply to the account being edited, never globally by accident."
            />
            <CardBody>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <NumberField
                  label="Maximum holding time"
                  value={rules.maxHoldingMinutes}
                  onValueChange={(v) => set("maxHoldingMinutes", v)}
                  min={0}
                  suffix="min"
                  badge={fieldBadge("maxHoldingMinutes")}
                  hint={warningFor("maxHoldingMinutes")}
                />
                <NumberField
                  label="Daily loss limit"
                  value={rules.dailyLossLimit}
                  onValueChange={(v) => set("dailyLossLimit", v)}
                  min={0}
                  step={25}
                  suffix="cash"
                  badge={fieldBadge("dailyLossLimit")}
                  error={issueFor("dailyLossLimit")}
                />
                <NumberField
                  label="Maximum drawdown"
                  value={rules.maxDrawdownPct}
                  onValueChange={(v) => set("maxDrawdownPct", v)}
                  min={0}
                  max={100}
                  suffix="%"
                  badge={fieldBadge("maxDrawdownPct")}
                  error={issueFor("maxDrawdownPct")}
                />
                <NumberField
                  label="Max consecutive losses"
                  value={rules.maxConsecutiveLosses}
                  onValueChange={(v) => set("maxConsecutiveLosses", v)}
                  min={1}
                  badge={fieldBadge("maxConsecutiveLosses")}
                  error={issueFor("maxConsecutiveLosses")}
                />
                <NumberField
                  label="Maximum allowed spread"
                  value={rules.maxSpreadPoints}
                  onValueChange={(v) => set("maxSpreadPoints", v)}
                  min={0}
                  suffix="pts"
                  badge={fieldBadge("maxSpreadPoints")}
                  error={issueFor("maxSpreadPoints")}
                />
                <NumberField
                  label="Maximum allowed slippage"
                  value={rules.maxSlippagePoints}
                  onValueChange={(v) => set("maxSlippagePoints", v)}
                  min={0}
                  suffix="pts"
                  badge={fieldBadge("maxSlippagePoints")}
                  error={issueFor("maxSlippagePoints")}
                />
              </div>
            </CardBody>
          </Card>

          {/* Compliance limits */}
          <Card>
            <CardHeader
              title="Compliance limits"
              subtitle="Behaviour limits the compliance rules are evaluated against. They inherit the same scope precedence as every other rule."
            />
            <CardBody className="space-y-3">
              <InlineNote tone="warn">
                These are your own settings, not advice. The compliance rules compare them against
                thresholds you maintain yourself — confirm the real limits with your provider.
              </InlineNote>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <NumberField
                  label="Minimum holding time"
                  value={rules.minHoldingSeconds}
                  onValueChange={(v) => set("minHoldingSeconds", v)}
                  min={0}
                  suffix="s"
                  badge={fieldBadge("minHoldingSeconds")}
                  error={issueFor("minHoldingSeconds")}
                  hint={warningFor("minHoldingSeconds")}
                />
                <NumberField
                  label="Trade frequency cap"
                  value={rules.maxTradesPerHour}
                  onValueChange={(v) => set("maxTradesPerHour", v)}
                  min={1}
                  suffix="/hr"
                  badge={fieldBadge("maxTradesPerHour")}
                  error={issueFor("maxTradesPerHour")}
                />
                <NumberField
                  label="Order frequency cap"
                  value={rules.maxOrdersPerMinute}
                  onValueChange={(v) => set("maxOrdersPerMinute", v)}
                  min={1}
                  suffix="/min"
                  badge={fieldBadge("maxOrdersPerMinute")}
                  error={issueFor("maxOrdersPerMinute")}
                  hint={warningFor("maxOrdersPerMinute")}
                />
                <NumberField
                  label="Maximum concurrent exposure"
                  value={rules.maxConcurrentExposurePct}
                  onValueChange={(v) => set("maxConcurrentExposurePct", v)}
                  min={0}
                  max={100}
                  suffix="%"
                  badge={fieldBadge("maxConcurrentExposurePct")}
                  error={issueFor("maxConcurrentExposurePct")}
                  hint={warningFor("maxConcurrentExposurePct")}
                />
              </div>
            </CardBody>
          </Card>

          <AccountComplianceSummary />
        </div>

        {/* Effective rule summary */}
        <div className="space-y-4">
          <Card className="2xl:sticky 2xl:top-[calc(var(--chrome-h)+1rem)]">
            <CardHeader
              title="Effective rule"
              subtitle="What the bot would use right now for the selected account, symbol and strategy."
            />
            <CardBody className="space-y-3">
              <div className="rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-[11.5px] leading-relaxed text-muted">
                <p>
                  <span className="text-subtle">Account</span>{" "}
                  <span className="font-medium text-fg">
                    {accounts.find((a) => a.id === selectedAccountId)?.label ?? "—"}
                  </span>
                  <span className="mx-1.5 text-subtle">,</span>
                  <span className="text-subtle">Symbol</span>{" "}
                  <span className="font-medium text-fg">{selectedSymbol}</span>
                  <span className="mx-1.5 text-subtle">,</span>
                  <span className="text-subtle">Strategy</span>{" "}
                  <span className="font-medium text-fg">
                    {strategies.find((s) => s.id === activeStrategyId)?.name ?? "—"}
                  </span>
                </p>
              </div>

              <ul className="space-y-1.5">
                {SUMMARY_FIELDS.map(({ field, label, render }) => {
                  const prov = liveResolved.provenance[field];
                  return (
                    <li
                      key={field}
                      className="flex items-start justify-between gap-2 border-b border-line/60 pb-1.5 last:border-0"
                    >
                      <div className="min-w-0">
                        <p className="text-[11.5px] text-muted">{label}</p>
                        <p className="tabular text-[12px] font-medium text-fg">
                          {render(liveResolved.rules)}
                        </p>
                      </div>
                      <Badge tone={SOURCE_TONE[prov.source]} className="mt-0.5 shrink-0">
                        {prov.source === "global" ? "Global" : prov.sourceLabel.split(" — ")[0]}
                      </Badge>
                    </li>
                  );
                })}
              </ul>

              <p className="text-[11px] leading-relaxed text-subtle">
                Each badge shows the most specific scope that defined that value. Anything marked
                Global is inherited from the default rule set.
              </p>

              {liveIssues.filter((i) => i.severity === "error").length > 0 ? (
                <InlineNote tone="short">
                  The live selection has{" "}
                  {liveIssues.filter((i) => i.severity === "error").length} blocking issue(s). The
                  pre-flight checklist will fail until they are fixed.
                </InlineNote>
              ) : null}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
