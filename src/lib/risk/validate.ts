import type { RiskRuleSet, ValidationIssue } from "../types";

/**
 * Guards against configurations that could not be executed safely, even in
 * simulation. Errors block the bot from starting; warnings are advisory.
 */
export function validateRules(r: RiskRuleSet): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const err = (field: ValidationIssue["field"], message: string) =>
    issues.push({ field, severity: "error", message });
  const warn = (field: ValidationIssue["field"], message: string) =>
    issues.push({ field, severity: "warning", message });

  if (r.riskPerTrade <= 0) {
    err("riskPerTrade", "Risk per trade must be greater than zero.");
  } else if (r.sizingMode === "percent-risk") {
    if (r.riskPerTrade > 100) err("riskPerTrade", "Percentage risk cannot exceed 100% of equity.");
    else if (r.riskPerTrade > 2)
      warn("riskPerTrade", "Risking more than 2% of equity per trade is unusually aggressive.");
  }

  if (r.sizingMode === "fixed-lot" && r.baseLotSize <= 0)
    err("baseLotSize", "Fixed-lot sizing needs a base lot size greater than zero.");
  if (r.baseLotSize < 0) err("baseLotSize", "Base lot size cannot be negative.");

  if (r.stopLossPips <= 0)
    err("stopLossPips", "A stop loss is required. Running without one is not permitted, including in paper mode.");

  if (r.takeProfitPips <= 0) warn("takeProfitPips", "No final take profit set — exits rely on partials, trailing or the time stop.");
  else if (r.takeProfitPips <= r.stopLossPips)
    warn("takeProfitPips", "Take profit is at or inside the stop distance, giving a reward below 1R.");

  if (r.positionsPerSetup < 1) err("positionsPerSetup", "At least one position per setup is required.");
  if (r.maxOpenSetups < 1) err("maxOpenSetups", "Maximum open setups must be at least 1.");
  if (r.maxOpenPositions < 1) err("maxOpenPositions", "Maximum open positions must be at least 1.");
  if (r.maxOpenPositions < r.positionsPerSetup)
    err("maxOpenPositions", "Maximum open positions is lower than the positions opened per setup.");
  else if (r.maxOpenSetups * r.positionsPerSetup > r.maxOpenPositions)
    warn(
      "maxOpenPositions",
      `Setups x positions (${r.maxOpenSetups * r.positionsPerSetup}) exceeds the ticket cap, so later setups will be skipped.`,
    );

  if (r.maxAccountExposurePct <= 0) err("maxAccountExposurePct", "Maximum account exposure must be greater than zero.");
  else if (r.maxAccountExposurePct > 100) err("maxAccountExposurePct", "Maximum account exposure cannot exceed 100% of equity.");

  const total = r.partials.reduce((sum, p) => sum + p.closePercent, 0);
  if (r.partials.length > 5) err("partials", "A maximum of five partial take-profit levels is supported.");
  if (total > 100) err("partials", `Partial take profits close ${total}% of the position — more than 100%.`);
  else if (r.partials.length > 0 && total < 100)
    warn("partials", `Partials close ${total}%; the remaining ${100 - total}% runs to the final target or trailing stop.`);
  r.partials.forEach((p, i) => {
    if (p.distancePips <= 0) err("partials", `${p.label} distance must be greater than zero.`);
    if (p.closePercent <= 0) err("partials", `${p.label} must close more than 0% of the position.`);
    if (i > 0 && p.distancePips <= r.partials[i - 1].distancePips)
      err("partials", `${p.label} must sit further from entry than ${r.partials[i - 1].label}.`);
  });

  if (r.breakEven.enabled && r.breakEven.triggerPips <= 0)
    err("breakEven", "Break-even is enabled but the trigger distance is not set.");
  if (r.trailing.enabled) {
    if (r.trailing.startPips <= 0) err("trailing", "Trailing stop is enabled but the start distance is not set.");
    if (r.trailing.distancePips <= 0) err("trailing", "Trailing stop is enabled but the trail distance is not set.");
    if (r.trailing.distancePips > r.stopLossPips)
      warn("trailing", "The trail distance is wider than the initial stop, so the stop can only move further away.");
  }

  if (r.maxHoldingMinutes <= 0) warn("maxHoldingMinutes", "No maximum holding time — simulated positions can stay open indefinitely.");
  if (r.dailyLossLimit <= 0) err("dailyLossLimit", "A daily loss limit is required before the bot can start.");
  if (r.maxDrawdownPct <= 0) err("maxDrawdownPct", "Maximum drawdown must be greater than zero.");
  else if (r.maxDrawdownPct > 100) err("maxDrawdownPct", "Maximum drawdown cannot exceed 100%.");
  if (r.maxConsecutiveLosses < 1) err("maxConsecutiveLosses", "Maximum consecutive losses must be at least 1.");
  if (r.maxSpreadPoints <= 0) err("maxSpreadPoints", "Maximum allowed spread must be greater than zero.");
  if (r.maxSlippagePoints < 0) err("maxSlippagePoints", "Maximum allowed slippage cannot be negative.");

  /* ------------------------------------------------------ compliance limits */

  if (r.minHoldingSeconds < 0)
    err("minHoldingSeconds", "Minimum holding time cannot be negative.");
  else if (r.minHoldingSeconds === 0)
    warn(
      "minHoldingSeconds",
      "No minimum holding time. Prop-firm compliance rules that guard holding time will not pass.",
    );
  if (r.maxHoldingMinutes > 0 && r.minHoldingSeconds > r.maxHoldingMinutes * 60)
    err(
      "minHoldingSeconds",
      "Minimum holding time is longer than the maximum holding time, so no position could ever close within its own limits.",
    );

  if (r.maxTradesPerHour < 1) err("maxTradesPerHour", "Trade-frequency cap must be at least 1 per hour.");
  if (r.maxOrdersPerMinute < 1)
    err("maxOrdersPerMinute", "Order-frequency cap must be at least 1 per minute.");
  if (r.maxTradesPerHour > 0 && r.maxOrdersPerMinute * 60 < r.maxTradesPerHour)
    warn(
      "maxOrdersPerMinute",
      "The order-frequency cap is tighter than the hourly trade cap, so the hourly cap can never be reached.",
    );

  if (r.maxConcurrentExposurePct <= 0)
    err("maxConcurrentExposurePct", "Concurrent exposure cap must be greater than zero.");
  else if (r.maxConcurrentExposurePct > 100)
    err("maxConcurrentExposurePct", "Concurrent exposure cap cannot exceed 100% of equity.");
  else if (r.maxConcurrentExposurePct < r.maxAccountExposurePct)
    warn(
      "maxConcurrentExposurePct",
      "The compliance exposure cap is tighter than the general account exposure limit, so it is the one that will bind.",
    );

  return issues;
}

export const errorsOf = (issues: ValidationIssue[]) => issues.filter((i) => i.severity === "error");
export const warningsOf = (issues: ValidationIssue[]) => issues.filter((i) => i.severity === "warning");
