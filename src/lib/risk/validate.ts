import type { RiskField, RiskRuleSet, SizingMode, ValidationIssue } from "../types";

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

/* ------------------------------------------------- override validation (A1) */

/**
 * Intrinsic bounds for the numeric fields of a rule set.
 *
 * Deliberately *intrinsic*: each bound is true of the field on its own, with
 * no reference to any other field. `validateRules` above checks relationships
 * as well — that the take profit sits beyond the stop, that setups times
 * positions fits the ticket cap — but it can only do that because it holds a
 * complete rule set. An override is a fragment, and judging a fragment
 * against the defaults underneath it would invent relationships the operator
 * never wrote.
 */
const BOUNDS: Partial<Record<RiskField, { min?: number; above?: number; max?: number }>> = {
  riskPerTrade: { above: 0 },
  baseLotSize: { min: 0 },
  positionsPerSetup: { min: 1 },
  maxOpenSetups: { min: 1 },
  maxOpenPositions: { min: 1 },
  maxAccountExposurePct: { above: 0, max: 100 },
  stopLossPips: { above: 0 },
  takeProfitPips: { min: 0 },
  maxHoldingMinutes: { min: 0 },
  dailyLossLimit: { above: 0 },
  maxDrawdownPct: { above: 0, max: 100 },
  maxConsecutiveLosses: { min: 1 },
  maxSpreadPoints: { above: 0 },
  maxSlippagePoints: { min: 0 },
  minHoldingSeconds: { min: 0 },
  maxTradesPerHour: { min: 1 },
  maxOrdersPerMinute: { min: 1 },
  maxConcurrentExposurePct: { above: 0, max: 100 },
};

const SIZING_MODES: readonly SizingMode[] = ["fixed-lot", "fixed-cash", "percent-risk"];

type Err = (field: ValidationIssue["field"], message: string) => void;

/** Every field a partial take-profit level may carry, and no others. */
const PARTIAL_FIELDS: readonly string[] = ["id", "label", "distancePips", "closePercent"];

const isFiniteNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

/**
 * `breakEven` and `trailing`: the whole object, not just its lid.
 *
 * Phase A1 checked that these were objects carrying a boolean `enabled`, and
 * stopped. That let `{ enabled: true, triggerPips: NaN }` through — a rule the
 * desk would act on and no arithmetic could satisfy. Every field is required
 * and every distance must be a finite, non-negative number.
 *
 * Non-negative rather than strictly positive: a zero trigger or offset is a
 * coherent instruction ("move the stop the moment it is free to move"), while
 * a negative one asks for a stop placed on the wrong side of its own
 * reference. The first is the operator's business; the second is malformed.
 *
 * `enabled: false` is validated just as strictly as `enabled: true`. A
 * disabled rule carrying damaged numbers is still a damaged record, and it
 * becomes live the moment somebody toggles it in the editor.
 */
function validateNested(
  value: unknown,
  field: "breakEven" | "trailing",
  distances: string[],
  err: Err,
): void {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    err(field, `${field} must be an object.`);
    return;
  }
  const o = value as Record<string, unknown>;

  if (typeof o.enabled !== "boolean") {
    err(field, `${field}.enabled must be a boolean.`);
  }
  distances.forEach((name) => {
    if (!(name in o)) {
      err(field, `${field}.${name} is missing.`);
      return;
    }
    if (!isFiniteNumber(o[name])) {
      err(field, `${field}.${name} must be a finite number.`);
      return;
    }
    if ((o[name] as number) < 0) {
      err(field, `${field}.${name} cannot be negative.`);
    }
  });

  const extra = Object.keys(o).filter((k) => k !== "enabled" && !distances.includes(k));
  if (extra.length > 0) {
    err(field, `${field} carries unrecognised fields: ${extra.join(", ")}.`);
  }
}

/**
 * Partial take profits: every level, individually.
 *
 * The A1 validator summed `closePercent` and checked the total, which meant a
 * level with no id, no label and a negative distance passed as long as the
 * arithmetic came out under 100. The aggregate is the last check here, not
 * the only one.
 */
function validatePartials(value: unknown, err: Err): void {
  if (!Array.isArray(value)) {
    err("partials", "Partial take profits must be a list.");
    return;
  }
  if (value.length > 5) {
    err("partials", "A maximum of five partial take-profit levels is supported.");
  }

  const ids = new Set<string>();
  let total = 0;
  let totalUsable = true;

  value.forEach((row, i) => {
    const at = `Partial level ${i + 1}`;
    if (row === null || typeof row !== "object" || Array.isArray(row)) {
      err("partials", `${at} is not an object.`);
      totalUsable = false;
      return;
    }
    const p = row as Record<string, unknown>;

    // Unrecognised fields are rejected here exactly as they are on breakEven
    // and trailing. A level carrying `closePct` alongside a correct
    // `closePercent` is a typo that would otherwise apply silently at the
    // wrong size; one carrying a field this build does not know is a record
    // written by something whose assumptions are not this validator's.
    const extra = Object.keys(p).filter((k) => !PARTIAL_FIELDS.includes(k));
    if (extra.length > 0) {
      err("partials", `${at} carries unrecognised fields: ${extra.join(", ")}.`);
    }

    if (typeof p.id !== "string" || p.id.trim() === "") {
      err("partials", `${at} has no usable id.`);
    } else if (ids.has(p.id)) {
      err("partials", `${at} repeats the id ${JSON.stringify(p.id)}.`);
    } else {
      ids.add(p.id);
    }

    if (typeof p.label !== "string" || p.label.trim() === "") {
      err("partials", `${at} has no usable label.`);
    }

    if (!isFiniteNumber(p.distancePips)) {
      err("partials", `${at} distance must be a finite number.`);
    } else if (p.distancePips <= 0) {
      err("partials", `${at} distance must be greater than zero.`);
    }

    if (!isFiniteNumber(p.closePercent)) {
      err("partials", `${at} close percentage must be a finite number.`);
      totalUsable = false;
    } else if (p.closePercent <= 0) {
      err("partials", `${at} must close more than 0% of the position.`);
    } else if (p.closePercent > 100) {
      err("partials", `${at} cannot close more than 100% of the position.`);
    } else {
      total += p.closePercent;
    }
  });

  if (totalUsable && total > 100) {
    err("partials", `Partial take profits close ${total}% — more than 100%.`);
  }
}

/**
 * Check a partial override before it is allowed to replace anything.
 *
 * Returns errors only. A warning on a fragment would be noise — the operator
 * cannot act on "this is aggressive" about a single field divorced from the
 * set it lands in — and the caller needs a yes or no.
 *
 * The point of this function is the one in the Phase A1 brief: a malformed
 * override must produce a safe rejection, not a silent fall-through to the
 * looser value underneath it. So it is strict about the things that make a
 * value untrustworthy rather than merely unusual: wrong type, not finite,
 * outside the bounds the field can hold at all.
 */
export function validateOverride(patch: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const err = (field: ValidationIssue["field"], message: string) =>
    issues.push({ field, severity: "error", message });

  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) {
    err("scope", "The override is not an object.");
    return issues;
  }
  const p = patch as Partial<RiskRuleSet>;

  (Object.keys(p) as RiskField[]).forEach((field) => {
    const value = (p as Record<string, unknown>)[field];
    if (value === undefined) return;

    const bound = BOUNDS[field];
    if (bound) {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        err(field, `${field} must be a finite number.`);
        return;
      }
      if (bound.above !== undefined && value <= bound.above)
        err(field, `${field} must be greater than ${bound.above}.`);
      if (bound.min !== undefined && value < bound.min)
        err(field, `${field} cannot be below ${bound.min}.`);
      if (bound.max !== undefined && value > bound.max)
        err(field, `${field} cannot exceed ${bound.max}.`);
      return;
    }

    switch (field) {
      case "sizingMode":
        if (!SIZING_MODES.includes(value as SizingMode))
          err(field, `Unrecognised sizing mode ${JSON.stringify(value)}.`);
        break;
      case "lockInProfit":
        if (typeof value !== "boolean") err(field, "lockInProfit must be a boolean.");
        break;
      case "partials":
        validatePartials(value, err);
        break;
      case "breakEven":
        validateNested(value, "breakEven", ["triggerPips", "offsetPips"], err);
        break;
      case "trailing":
        validateNested(value, "trailing", ["startPips", "distancePips"], err);
        break;
      default:
        err("scope", `Unrecognised rule field ${JSON.stringify(field)}.`);
    }
  });

  return issues;
}
