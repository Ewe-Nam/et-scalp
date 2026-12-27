"use client";

import { useMemo } from "react";
import { useDesk } from "./useDesk";
import { resolveRules } from "../risk/resolve";
import { validateRules } from "../risk/validate";
import { runPreflight, type PreflightCheck } from "../risk/preflight";
import { buildReadiness, type Readiness } from "../risk/readiness";
import { computeMetrics, type AccountMetrics } from "../metrics";
import { frozenValuation } from "../valuation";
import { evaluateCompliance } from "../compliance/engine";
import { computeActivity, type ActivityStats } from "../compliance/activity";
import type {
  BrokerAccount,
  ClosedTrade,
  ComplianceEvaluation,
  DeskAlert,
  EffectiveRules,
  SimulatedPosition,
  StrategyProfile,
  ValidationIssue,
} from "../types";
import { STALE_DATA_SECONDS } from "../risk/preflight";

export function useSelectedAccount(): BrokerAccount | undefined {
  const accounts = useDesk((s) => s.accounts);
  const id = useDesk((s) => s.selectedAccountId);
  return useMemo(() => accounts.find((a) => a.id === id), [accounts, id]);
}

/**
 * Effective rules for the current selection (account + symbol + strategy).
 * Precedence: symbol > strategy > account > global.
 */
export function useEffectiveRules(ctxOverride?: {
  accountId?: string | null;
  symbol?: string | null;
  strategyId?: string | null;
}): EffectiveRules {
  const defaults = useDesk((s) => s.defaults);
  const overrides = useDesk((s) => s.overrides);
  const accounts = useDesk((s) => s.accounts);
  const strategies = useDesk((s) => s.strategies);
  const selectedAccountId = useDesk((s) => s.selectedAccountId);
  const selectedSymbol = useDesk((s) => s.selectedSymbol);
  const activeStrategyId = useDesk((s) => s.activeStrategyId);

  const accountId = ctxOverride?.accountId !== undefined ? ctxOverride.accountId : selectedAccountId;
  const symbol = ctxOverride?.symbol !== undefined ? ctxOverride.symbol : selectedSymbol;
  const strategyId =
    ctxOverride?.strategyId !== undefined ? ctxOverride.strategyId : activeStrategyId;

  return useMemo(
    () => resolveRules(defaults, overrides, { accountId, symbol, strategyId, accounts, strategies }),
    [defaults, overrides, accountId, symbol, strategyId, accounts, strategies],
  );
}

export function useValidation(rulesOverride?: EffectiveRules): ValidationIssue[] {
  const effective = useEffectiveRules();
  const target = rulesOverride ?? effective;
  return useMemo(() => validateRules(target.rules), [target]);
}

export function useAccountPositions(accountId?: string): SimulatedPosition[] {
  const positions = useDesk((s) => s.positions);
  const selected = useDesk((s) => s.selectedAccountId);
  const id = accountId ?? selected;
  return useMemo(() => positions.filter((p) => p.accountId === id), [positions, id]);
}

export function useAccountClosedTrades(accountId?: string): ClosedTrade[] {
  const trades = useDesk((s) => s.closedTrades);
  const selected = useDesk((s) => s.selectedAccountId);
  const id = accountId ?? selected;
  return useMemo(() => trades.filter((t) => t.accountId === id), [trades, id]);
}

export function useAccountMetrics(now: number, accountId?: string): AccountMetrics {
  const account = useDesk((s) => s.accounts.find((a) => a.id === (accountId ?? s.selectedAccountId)));
  const positions = useAccountPositions(accountId);
  const closed = useAccountClosedTrades(accountId);
  const { rules } = useEffectiveRules(accountId ? { accountId } : undefined);
  return useMemo(
    () => computeMetrics(account, positions, closed, rules, now),
    [account, positions, closed, rules, now],
  );
}

/**
 * Observed simulated activity for one account — entry frequency, holding times
 * and committed exposure. The behaviour rules are measured against this, so a
 * configured cap alone no longer counts as a passing rule.
 */
export function useActivity(now: number, accountId?: string): ActivityStats {
  const account = useDesk((s) => s.accounts.find((a) => a.id === (accountId ?? s.selectedAccountId)));
  const positions = useAccountPositions(accountId);
  const closed = useAccountClosedTrades(accountId);
  return useMemo(
    () => computeActivity(account, positions, closed, now),
    [account, positions, closed, now],
  );
}

/**
 * Compliance evaluation for one account. Entirely driven by the operator's own
 * rule rows and profile — it never asserts that an account IS compliant.
 */
export function useCompliance(now: number, accountId?: string): ComplianceEvaluation {
  const accounts = useDesk((s) => s.accounts);
  const selected = useDesk((s) => s.selectedAccountId);
  const id = accountId ?? selected;
  const rules = useDesk((s) => s.rules);
  const providers = useDesk((s) => s.providers);
  const activeStrategyId = useDesk((s) => s.activeStrategyId);
  const selectedSymbol = useDesk((s) => s.selectedSymbol);
  const { rules: risk } = useEffectiveRules(accountId ? { accountId } : undefined);
  const activity = useActivity(now, accountId);

  return useMemo(() => {
    const account = accounts.find((a) => a.id === id);
    if (!account) {
      return {
        status: "Review Required" as const,
        statusDetail: "No account is selected.",
        results: [],
        passed: [],
        warnings: [],
        blocks: [],
        unknowns: [],
        startPermitted: false,
        blockedReasons: ["No account is selected."],
        lastVerified: null,
      };
    }
    const dataAgeSeconds = (now - new Date(account.lastUpdate).getTime()) / 1000;
    return evaluateCompliance({
      account,
      providers,
      rules,
      risk,
      strategyId: activeStrategyId || null,
      symbol: selectedSymbol || null,
      dataAgeSeconds,
      activity,
    });
  }, [accounts, id, providers, rules, risk, activeStrategyId, selectedSymbol, now, activity]);
}

/** The strategy the bot trades, which is desk state rather than a page's. */
export function useActiveStrategy(): StrategyProfile | undefined {
  const strategies = useDesk((s) => s.strategies);
  const id = useDesk((s) => s.activeStrategyId);
  return useMemo(() => strategies.find((x) => x.id === id), [strategies, id]);
}

export function usePreflight(now: number): PreflightCheck[] {
  const account = useSelectedAccount();
  const { rules } = useEffectiveRules();
  const issues = useValidation();
  const feed = useDesk((s) => s.feed);
  return useMemo(
    () => runPreflight({ account, rules, issues, feed, now }),
    [account, rules, issues, feed, now],
  );
}

/**
 * Operational checks, compliance requirements and the per-account opt-in as one
 * scored list. This is the only readiness number the UI should show — the
 * pre-flight score on its own was able to read "7 / 7 passed" while a start was
 * blocked.
 */
export function useReadiness(now: number): Readiness {
  const account = useSelectedAccount();
  const checks = usePreflight(now);
  const compliance = useCompliance(now);
  const strategy = useActiveStrategy();
  return useMemo(
    () => buildReadiness(checks, compliance, account, strategy),
    [checks, compliance, account, strategy],
  );
}

/**
 * Alerts for one account. Risk state is always account-scoped so a breach on
 * one account never silently blocks or clears another.
 */
export function useAccountAlerts(now: number, accountId?: string): DeskAlert[] {
  const stored = useDesk((s) => s.alerts);
  const accounts = useDesk((s) => s.accounts);
  const selected = useDesk((s) => s.selectedAccountId);
  const id = accountId ?? selected;
  const metrics = useAccountMetrics(now, id);
  const positions = useDesk((s) => s.positions);
  const { rules } = useEffectiveRules(accountId ? { accountId } : undefined);
  const issues = useValidation();

  return useMemo(() => {
    const account = accounts.find((a) => a.id === id);
    const derived: DeskAlert[] = [];
    if (!account) return stored.filter((a) => a.accountId === id);

    if (metrics.dailyLossRemaining <= 0 && rules.dailyLossLimit > 0) {
      derived.push({
        id: `derived-daily-${id}`,
        kind: "daily-loss-limit",
        severity: "error",
        accountId: id,
        title: "Daily loss limit reached",
        message: `Simulated losses on ${account.label} reached the ${rules.dailyLossLimit} ${account.currency} daily limit. New entries are blocked for this account.`,
        timestamp: new Date(now).toISOString(),
        acknowledged: false,
      });
    }
    if (metrics.maxDrawdownPct >= rules.maxDrawdownPct && rules.maxDrawdownPct > 0) {
      derived.push({
        id: `derived-dd-${id}`,
        kind: "drawdown-limit",
        severity: "warning",
        accountId: id,
        title: "Drawdown limit reached",
        message: `Simulated drawdown of ${metrics.maxDrawdownPct.toFixed(1)}% is at or past the ${rules.maxDrawdownPct}% limit for ${account.label}.`,
        timestamp: new Date(now).toISOString(),
        acknowledged: false,
      });
    }
    if (metrics.equityDrawdownPct >= rules.maxDrawdownPct && rules.maxDrawdownPct > 0) {
      derived.push({
        id: `derived-equity-dd-${id}`,
        kind: "drawdown-limit",
        severity: "warning",
        accountId: id,
        title: "Equity drawdown limit reached",
        message: `Simulated equity on ${account.label}, open positions included, is ${metrics.equityDrawdownPct.toFixed(1)}% below its peak, at or past the ${rules.maxDrawdownPct}% limit.`,
        timestamp: new Date(now).toISOString(),
        acknowledged: false,
      });
    }
    const frozen = frozenValuation(positions, id);
    if (frozen) {
      derived.push({
        id: `derived-frozen-${id}`,
        kind: "stale-data",
        severity: "warning",
        accountId: id,
        title: "Valuation is not current",
        message: `${frozen.positions} open position(s) in ${frozen.symbols.join(", ")} on ${account.label} have no usable price. Equity, open P&L, exposure and daily loss count them at the last valid price, from ${Math.max(0, Math.round((now - frozen.since) / 1000))}s ago. Their stops and targets are not being checked, and this account opens nothing new until they have a price.`,
        timestamp: new Date(now).toISOString(),
        acknowledged: false,
      });
    }
    const ageSeconds = (now - new Date(account.lastUpdate).getTime()) / 1000;
    if (ageSeconds > STALE_DATA_SECONDS && account.status !== "Disconnected") {
      derived.push({
        id: `derived-stale-${id}`,
        kind: "stale-data",
        severity: "warning",
        accountId: id,
        title: "Price data is stale",
        message: `${account.label} last updated ${Math.round(ageSeconds)}s ago (limit ${STALE_DATA_SECONDS}s).`,
        timestamp: new Date(now).toISOString(),
        acknowledged: false,
      });
    }
    if (account.status === "Disconnected") {
      derived.push({
        id: `derived-disc-${id}`,
        kind: "account-disconnected",
        severity: "error",
        accountId: id,
        title: "Account disconnected",
        message: `${account.label} is not connected and is excluded from simulated activity.`,
        timestamp: new Date(now).toISOString(),
        acknowledged: false,
      });
    }
    if (account.kind === "prop-firm" && account.compliance) {
      const profile = account.compliance;
      if (profile.reviewState === "review-required" || !profile.rulesConfirmed) {
        derived.push({
          id: `derived-comp-${id}`,
          kind: "compliance-review",
          severity: "warning",
          accountId: id,
          title: "Compliance review required",
          message: `${account.label} has not been reviewed and confirmed. Simulated bot controls stay disabled for this account.`,
          timestamp: new Date(now).toISOString(),
          acknowledged: false,
        });
      } else if (profile.reviewState === "restricted") {
        derived.push({
          id: `derived-comp-${id}`,
          kind: "compliance-breach",
          severity: "error",
          accountId: id,
          title: "Account marked Restricted",
          message: `You have marked ${account.label} Restricted. Simulated bot controls are disabled for this account.`,
          timestamp: new Date(now).toISOString(),
          acknowledged: false,
        });
      }
    }

    const errors = issues.filter((i) => i.severity === "error");
    if (errors.length > 0) {
      derived.push({
        id: `derived-risk-${id}`,
        kind: "risk-validation",
        severity: "error",
        accountId: id,
        title: "Risk settings need attention",
        message: `${errors.length} rule(s) cannot be applied: ${errors[0].message}`,
        timestamp: new Date(now).toISOString(),
        acknowledged: false,
      });
    }

    const seeded = stored.filter(
      (a) => a.accountId === id && !derived.some((d) => d.kind === a.kind),
    );
    return [...derived, ...seeded].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [stored, accounts, id, metrics, positions, rules, issues, now]);
}
