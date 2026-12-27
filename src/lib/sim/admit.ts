import { frozenValuation, type FrozenValuation } from "../valuation";
import { computeMetrics, openingTimes } from "../metrics";
import { symbolMeta } from "../mock/symbols";
import { overDeskLimit } from "../risk/desk-limit";
import { isSafe, resolveRules } from "../risk/resolve";
import { automationPermitted, type AutomationRefusal } from "../compliance/eligibility";
import type {
  BrokerAccount,
  ClosedTrade,
  PositionOrigin,
  RulesUsed,
  RiskOverrideMap,
  RiskRuleSet,
  SimulatedPosition,
  ProviderPolicy,
  StrategyProfile,
  TakeProfitTarget,
} from "../types";
import type { PriceMap } from "./engine";
import { strategyRefusal, type StrategyRefusal } from "../strategy/entry-policy";
import { sideOf, type ExecutableQuote, type Fill } from "./execution";

/**
 * The gates every new position passes, whoever proposed it.
 *
 * This file exists because Master 03 gave the desk a second source of entries.
 * The built-in generator had the account resolution, the circuit breakers,
 * the frequency caps, the cooldown, the spread cap and the exposure ceiling
 * written inline, which was fine while it was the only way in. An engine
 * proposal that reached the book by any other route would be an entry that
 * skipped all of them, and "the engine checked first" is not an answer: the
 * engine runs on a laptop, it is the least trustworthy component here, and its
 * checks are advisory by construction.
 *
 * So the gates moved here unchanged and both callers run them. The existing
 * signal tests are the proof that they moved unchanged — they were written
 * against the inline version and still pass against this one.
 *
 * Nothing in this file executes anything. Every position it builds is
 * simulated, and there is no order path to a broker from here.
 */

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

/** How many orders one setup opens. The limits, the sizing and the builder must agree. */
export const ordersPerSetup = (rules: RiskRuleSet): number =>
  Math.max(1, Math.ceil(rules.positionsPerSetup));

/**
 * What one order may risk, in account currency. Null for a fixed lot, which
 * names a size and not an amount.
 *
 * The risk setting covers the whole setup and is shared equally by its orders.
 * Decided by the account owner, 27 December 2026: docs/RISK-POLICY-DECISIONS.md, D2.
 */
export function riskPerOrder(rules: RiskRuleSet, account: BrokerAccount, orders: number): number | null {
  if (rules.sizingMode === "fixed-lot") return null;
  // Percent-risk: size falls as the stop widens, and tracks equity so a losing
  // run shrinks the next position rather than compounding into it.
  const setup =
    rules.sizingMode === "fixed-cash" ? rules.riskPerTrade : account.equity * (rules.riskPerTrade / 100);
  return setup / orders;
}

/**
 * Lot size for one order.
 *
 * `stopPips` is the distance to the stop the position will really carry. A
 * calculated size rounds down, so a setup's orders together cannot exceed its
 * allowance, and is 0 when even the smallest order would.
 */
export function sizeFor(
  rules: RiskRuleSet,
  account: BrokerAccount,
  symbol: string,
  stopPips: number,
  orders: number,
): number {
  const allowed = riskPerOrder(rules, account, orders);
  // Two decimals is the smallest increment any of the modelled brokers accept.
  if (allowed === null) return Math.max(0.01, Number(rules.baseLotSize.toFixed(2)));
  // The nudge keeps an exact 0.29 from being read as 0.28999... and cut.
  const lots = Math.floor((allowed / (stopPips * pipValueFor(symbol))) * 100 + 1e-6) / 100;
  return Number.isFinite(lots) ? Math.max(0, lots) : 0;
}

/**
 * Account-currency value of one pip for one lot.
 *
 * A simulation constant, matching what the seeded positions carry. It is right
 * for USD-quoted symbols and approximate elsewhere; a build that priced
 * cross-currency margin properly would derive it from the quote currency.
 */
export function pipValueFor(symbol: string): number {
  const meta = symbolMeta(symbol);
  return Number((meta.contractSize * meta.pipSize).toFixed(4));
}

export function targetsFor(
  rules: RiskRuleSet,
  entry: number,
  pipSize: number,
  long: boolean,
): TakeProfitTarget[] {
  const dir = long ? 1 : -1;
  if (rules.partials.length > 0) {
    return rules.partials.map((t) => ({
      label: t.label,
      price: Number((entry + dir * t.distancePips * pipSize).toFixed(6)),
      closePercent: t.closePercent,
      hit: false,
    }));
  }
  // No ladder configured: one target at the configured distance, closing all.
  return [
    {
      label: "TP1",
      price: Number((entry + dir * rules.takeProfitPips * pipSize).toFixed(6)),
      closePercent: 100,
      hit: false,
    },
  ];
}

/**
 * A stable sentence naming which scopes were refused, for the operator.
 *
 * Deliberately names the scopes rather than the fields. An operator hunting a
 * refusal needs to know which override to open, and the scope key is the
 * thing they can act on.
 */
function riskRefusal(rejections: ReadonlyArray<{ scope: string }> | undefined): string {
  const scopes = [...new Set((rejections ?? []).map((r) => r.scope))];
  if (scopes.length === 0) return "The effective risk configuration could not be resolved safely.";
  return (
    "The effective risk configuration could not be resolved safely. " +
    `Check the risk overrides on: ${scopes.join(", ")}.`
  );
}

export interface AdmissionContext {
  accounts: BrokerAccount[];
  strategies: StrategyProfile[];
  positions: SimulatedPosition[];
  closedTrades: ClosedTrade[];
  defaults: RiskRuleSet;
  overrides: RiskOverrideMap;
  prices: PriceMap;
  spreads: Readonly<Record<string, number>>;
  activeStrategyId: string;
  selectedAccountId: string;
  now: number;
  /**
   * The provider policy registry this decision is made against.
   *
   * Required, and deliberately not defaulted. An empty registry refuses every
   * account that declares a provider, which is the correct answer when the
   * desk does not know a provider's terms — not a reason to wave it through.
   */
  providers: ProviderPolicy[];
  /**
   * The authenticated operator this desk belongs to, or null.
   *
   * Established server-side from the Durable Object's stored desk id, which
   * is written once from the authenticated session and never from a request
   * body, an engine, or a proposal field. Null refuses every
   * eligibility-dependent entry: evidence that cannot be attributed to the
   * operator reading it is not evidence.
   */
  operatorId: string | null;
}

/** Why the day stopped, rather than this step. */
export type HaltReason = "daily-loss" | "max-drawdown" | "consecutive-losses" | null;

/**
 * Why this step opened nothing.
 *
 * The generator discards these — a quiet step is its normal condition and
 * journalling one every 2.5 seconds would be noise. The proposal path keeps
 * them, because an operator who sent a proposal is owed a reason it was
 * refused.
 */
export type AdmissionBlock =
  /** The strategy type is retired, or was never approved. (Master 05.1.) */
  | StrategyRefusal
  | "no-strategy"
  | "no-eligible-account"
  | "account-not-connected"
  | "max-open-positions"
  | "max-open-setups"
  /** The whole desk is full on this symbol, over every account together. */
  | "desk-position-limit"
  | "max-trades-per-hour"
  | "max-orders-per-minute"
  | "cooldown"
  | "symbol-not-priced"
  | "spread-too-wide"
  | "exposure-cap"
  /** Even the smallest order would risk more than the account's setting. */
  | "size-below-minimum"
  /* ------------------------------------------- added by Master 04D (A2) */
  /**
   * The provider's terms, the account's eligibility record, or its restriction
   * evidence does not permit automation. The specific `AutomationRefusal` is
   * carried alongside rather than collapsed into this one word.
   */
  | "automation-not-permitted"
  /**
   * The effective risk configuration could not be resolved safely.
   *
   * The resolver returns a complete rule set even when it rejects a patch, so
   * the looser number is always available to anyone who does not look at
   * `rejections`. Not looking was the defect.
   */
  | "unsafe-risk-config"
  /**
   * An open position on the account has no usable quote, so its equity,
   * exposure and daily loss are not current. Added by Master 04H.2.
   */
  | "account-valuation-frozen";

export type AccountGate =
  | { kind: "ok"; account: BrokerAccount; strategy: StrategyProfile; rules: RiskRuleSet; metrics: ReturnType<typeof computeMetrics> }
  /**
   * A halt always names which limit stopped the day. `HaltReason` includes
   * `null` for "nothing halted", which this variant can never mean — it only
   * exists because something did. Excluding it here lets callers act on the
   * reason without inventing a default for a case that cannot arise.
   */
  | { kind: "halt"; accountId: string; reason: Exclude<HaltReason, null>; message: string }
  | {
      kind: "blocked";
      reason: AdmissionBlock;
      /** The precise eligibility refusal, when that is what refused it. */
      refusal?: AutomationRefusal;
      /** Operator-facing explanation, for the paths that report one. */
      detail?: string;
      /** Which open positions have no current price, when that refused it. */
      frozen?: FrozenValuation;
    };

/**
 * Everything decided before a symbol is known.
 *
 * `allowAnyEligibleAccount` is the one behavioural difference between the two
 * callers, and it is deliberate. The generator falls back to the first
 * eligible account when the selected one will not do, which is reasonable for
 * a desk amusing itself with modelled setups. The proposal path does not: an
 * engine proposal landing on an account the operator was not looking at, and
 * whose limits are not the ones on screen, is exactly the silent choice that
 * must not happen. A bound desk whose selected account is ineligible refuses
 * the proposal and says so.
 */
export function accountGate(
  ctx: AdmissionContext,
  opts: { allowAnyEligibleAccount: boolean },
): AccountGate {
  const { accounts, strategies, positions, closedTrades, defaults, overrides, now } = ctx;

  const strategy = strategies.find((s) => s.id === ctx.activeStrategyId);
  if (!strategy) return { kind: "blocked", reason: "no-strategy" };

  // One account per step. Trading several at once from a single loop is how a
  // desk ends up with correlated risk it never sized for.
  const eligible = (a: BrokerAccount) =>
    strategy.accountIds.includes(a.id) && a.enabled && a.automationEnabled;

  const selected = accounts.find((a) => a.id === ctx.selectedAccountId && eligible(a));
  const account = selected ?? (opts.allowAnyEligibleAccount ? accounts.find(eligible) : undefined);
  if (!account) return { kind: "blocked", reason: "no-eligible-account" };
  if (account.status !== "Connected") return { kind: "blocked", reason: "account-not-connected" };

  /**
   * May this account be automated at all? (Master 04D, Phase A2.)
   *
   * Everything above this line is about whether the desk *wants* to trade
   * this account. This is about whether it *may*: the provider's terms, the
   * eligibility record, and account-bound evidence for every restriction the
   * provider's policy leaves standing.
   *
   * Placed after selection rather than inside `eligible()` on purpose. Folding
   * it into the predicate would make an ineligible account invisible, and the
   * generator would quietly move on to the next one — which is precisely the
   * cross-account fallback that must not happen. Here, an ineligible account
   * refuses the step and says why, for both callers.
   *
   * Nothing below this line can open a position without passing it, and the
   * refusal is final: there is no account this falls back to.
   */
  /**
   * No operator, no automation — checked here rather than left to the
   * evidence reader.
   *
   * `automationPermitted` needs the operator in order to attribute evidence,
   * so it reports a missing one only while there is evidence to attribute.
   * An account on a provider that happens to state no restrictions has none,
   * and would otherwise be admitted by a desk that cannot say whose it is.
   * Eligibility is a claim about an operator either way, so the claim is
   * refused before the record is read.
   */
  if (ctx.operatorId === null) {
    return {
      kind: "blocked",
      reason: "automation-not-permitted",
      refusal: "account-unidentified",
      detail:
        "The desk could not establish which authenticated operator it belongs to, " +
        "so it will not open an automated entry against this account's eligibility.",
    };
  }

  const permission = automationPermitted(account, ctx.providers, now, {
    operatorId: ctx.operatorId,
  });
  if (!permission.permitted) {
    return {
      kind: "blocked",
      reason: "automation-not-permitted",
      refusal: permission.reason,
      detail: permission.detail,
    };
  }

  const mine = positions.filter((p) => p.accountId === account.id);
  const theirs = closedTrades.filter((t) => t.accountId === account.id);

  // Account-scoped rules: everything decided before a symbol is known.
  const effective = resolveRules(defaults, overrides, {
    accountId: account.id,
    strategyId: strategy.id,
    accounts,
    strategies,
  });
  const { rules } = effective;

  /**
   * A rejected override is not a smaller number. It is an unanswered question.
   *
   * `resolveRules` always returns a complete rule set, because the Effective
   * rules panel has to render something. When it rejects a malformed patch
   * the field falls through to the scope underneath, which is usually looser
   * than what the operator wrote. Reading `rules` and ignoring `rejections`
   * therefore turns a configuration error into a silent authorisation to
   * trade on limits nobody chose.
   */
  if (!isSafe(effective)) {
    return {
      kind: "blocked",
      reason: "unsafe-risk-config",
      detail: riskRefusal(effective.rejections),
    };
  }

  const metrics = computeMetrics(account, mine, theirs, rules, now);

  /* --- limits that stop the day ------------------------------------- */

  if (rules.dailyLossLimit > 0 && metrics.dailyLossRemaining <= 0) {
    return {
      kind: "halt",
      accountId: account.id,
      reason: "daily-loss",
      message: `Simulated losses on ${account.label} reached the ${rules.dailyLossLimit} ${account.currency} daily limit. New entries are halted.`,
    };
  }

  if (rules.maxDrawdownPct > 0 && metrics.maxDrawdownPct >= rules.maxDrawdownPct) {
    return {
      kind: "halt",
      accountId: account.id,
      reason: "max-drawdown",
      message: `Simulated drawdown on ${account.label} reached ${metrics.maxDrawdownPct.toFixed(1)}%, at or beyond the ${rules.maxDrawdownPct}% limit. New entries are halted.`,
    };
  }

  // The same limit on equity, so a loss still open counts too. The fall as it is
  // now: one that recovers does not hold the account afterwards.
  if (rules.maxDrawdownPct > 0 && metrics.equityDrawdownPct >= rules.maxDrawdownPct) {
    return {
      kind: "halt",
      accountId: account.id,
      reason: "max-drawdown",
      message: `Simulated equity on ${account.label}, open positions included, is ${metrics.equityDrawdownPct.toFixed(1)}% below its peak, at or beyond the ${rules.maxDrawdownPct}% limit. New entries are halted.`,
    };
  }

  if (rules.maxConsecutiveLosses > 0 && metrics.consecutiveLosses >= rules.maxConsecutiveLosses) {
    return {
      kind: "halt",
      accountId: account.id,
      reason: "consecutive-losses",
      message: `${metrics.consecutiveLosses} simulated losses in a row on ${account.label}, at the ${rules.maxConsecutiveLosses} limit. New entries are halted.`,
    };
  }

  /**
   * May this strategy type open anything? (Master 05.1.)
   *
   * Every new position passes here, whoever proposed it. After the halts, so
   * retiring a strategy does not stop a loss limit from being noticed.
   */
  const refusal = strategyRefusal(strategy.kind);
  if (refusal) return { kind: "blocked", reason: refusal };

  /**
   * Every limit below, and the sizing after it, would be worked out from a
   * position nobody can price. (Master 04H.2.) After the halts, so a day that
   * has already stopped still says so.
   */
  const frozen = frozenValuation(mine);
  if (frozen) return { kind: "blocked", reason: "account-valuation-frozen", frozen };

  /* --- limits that stop this step ----------------------------------- */

  const openCount = mine.filter((p) => p.status !== "Pending").length;
  if (openCount + rules.positionsPerSetup > rules.maxOpenPositions) {
    return { kind: "blocked", reason: "max-open-positions" };
  }

  // A setup is the orders opened together on one symbol, so count distinct
  // (symbol, opened-at) pairs.
  const setups = new Set(mine.map((p) => `${p.symbol}@${p.openedAt}`)).size;
  if (setups >= rules.maxOpenSetups) return { kind: "blocked", reason: "max-open-setups" };

  // Once per position, however many parts it has closed in.
  const opened = openingTimes(mine, theirs);
  const openedRecently = (sinceMs: number) => opened.filter((t) => now - t <= sinceMs).length;

  if (rules.maxTradesPerHour > 0 && openedRecently(HOUR_MS) >= rules.maxTradesPerHour) {
    return { kind: "blocked", reason: "max-trades-per-hour" };
  }
  if (rules.maxOrdersPerMinute > 0 && openedRecently(MINUTE_MS) >= rules.maxOrdersPerMinute) {
    return { kind: "blocked", reason: "max-orders-per-minute" };
  }

  // Cooldown is measured from the last entry on this account, whether that
  // position is still open or has since closed.
  const lastEntry = Math.max(
    0,
    ...mine.map((p) => new Date(p.openedAt).getTime()),
    ...theirs.map((t) => new Date(t.openedAt).getTime()),
  );
  if (strategy.cooldownSeconds > 0 && now - lastEntry < strategy.cooldownSeconds * 1000) {
    return { kind: "blocked", reason: "cooldown" };
  }

  return { kind: "ok", account, strategy, rules, metrics };
}

export type SymbolGate =
  | {
      kind: "ok";
      symbolRules: RiskRuleSet;
      price: number;
      spread: number;
      lots: number;
    }
  | {
      kind: "blocked";
      reason: AdmissionBlock;
      /** The precise eligibility refusal, when that is what refused it. */
      refusal?: AutomationRefusal;
      /** Operator-facing explanation, for the paths that report one. */
      detail?: string;
    };

/**
 * Everything that needs a symbol: the per-symbol rule tier, the spread cap and
 * the exposure ceiling.
 *
 * Resolving again at full depth matters. Without it the symbol tier of the
 * precedence chain is never read on the entry path, so a per-symbol stop
 * distance, target ladder or spread cap is shown in the Effective rule panel,
 * stored, and then ignored by the only code that opens positions.
 */
export function symbolGate(
  ctx: AdmissionContext,
  gate: Extract<AccountGate, { kind: "ok" }>,
  symbol: string,
  /** Distance to the entry's own stop. Without one, the configured stop is what it gets. */
  stopPips?: number,
): SymbolGate {
  // The one limit that looks past this account. `ctx.positions` is the whole
  // book, with whatever earlier accounts opened in this same step.
  if (overDeskLimit(ctx.positions, symbol, ordersPerSetup(gate.rules))) {
    return { kind: "blocked", reason: "desk-position-limit" };
  }

  const price = ctx.prices[symbol];
  if (price === undefined || !Number.isFinite(price)) {
    return { kind: "blocked", reason: "symbol-not-priced" };
  }

  const meta = symbolMeta(symbol);
  const spread = ctx.spreads[symbol] ?? meta.typicalSpreadPoints;

  const symbolEffective = resolveRules(ctx.defaults, ctx.overrides, {
    accountId: gate.account.id,
    symbol,
    strategyId: gate.strategy.id,
    accounts: ctx.accounts,
    strategies: ctx.strategies,
  });
  const { rules: symbolRules } = symbolEffective;

  // The symbol tier is resolved separately and can carry its own malformed
  // patch, so it needs its own safety check. A per-symbol override that was
  // rejected must not be read as "use the account's looser value instead".
  if (!isSafe(symbolEffective)) {
    return {
      kind: "blocked",
      reason: "unsafe-risk-config",
      detail: riskRefusal(symbolEffective.rejections),
    };
  }

  const spreadCap = Math.min(
    gate.strategy.spreadLimitPoints > 0 ? gate.strategy.spreadLimitPoints : Infinity,
    symbolRules.maxSpreadPoints > 0 ? symbolRules.maxSpreadPoints : Infinity,
  );
  // Written this way round so a spread that is not a number is refused.
  if (!(spread <= spreadCap)) return { kind: "blocked", reason: "spread-too-wide" };

  const lots = sizeFor(
    symbolRules,
    gate.account,
    symbol,
    stopPips ?? symbolRules.stopLossPips,
    // The account's own count, which is what `buildPositions` opens.
    ordersPerSetup(gate.rules),
  );
  // Written this way round so a size that is not a number is refused.
  if (!(lots > 0)) return { kind: "blocked", reason: "size-below-minimum" };
  const projected =
    gate.metrics.openExposure +
    ((lots * meta.contractSize * price) / Math.max(1, gate.account.leverage)) *
      gate.rules.positionsPerSetup;
  if (
    gate.rules.maxAccountExposurePct > 0 &&
    gate.account.equity > 0 &&
    (projected / gate.account.equity) * 100 > gate.rules.maxAccountExposurePct
  ) {
    return { kind: "blocked", reason: "exposure-cap" };
  }

  return { kind: "ok", symbolRules, price, spread, lots };
}

export interface BuildInput {
  account: BrokerAccount;
  strategy: StrategyProfile;
  rules: RiskRuleSet;
  symbol: string;
  long: boolean;
  /** The entry, priced by `execution.ts`. */
  fill: Fill;
  /** The quote it was priced on, for what closing at once would fetch. */
  quote: ExecutableQuote;
  stop: number | null;
  takeProfits: TakeProfitTarget[];
  lots: number;
  spread: number;
  pipSize: number;
  now: number;
  /** Present only when an engine proposed this entry. */
  origin?: PositionOrigin;
  /** Present only when a built-in strategy decided this entry. */
  rulesUsed?: RulesUsed;
  /**
   * What tells this setup from any other on the account in the same
   * millisecond: the whole proposal id, or the symbol. Must not contain ":".
   */
  setupKey: string;
}

/**
 * Builds the simulated orders for one setup.
 *
 * `positionsPerSetup` orders, identical but for their ids, which is what the
 * engine's partial-close arithmetic and the setup counter both expect.
 */
export function buildPositions(input: BuildInput): SimulatedPosition[] {
  const meta = symbolMeta(input.symbol);
  const stamp = input.now.toString(36);
  const opened: SimulatedPosition[] = [];

  for (let i = 0; i < ordersPerSetup(input.rules); i += 1) {
    opened.push({
      // Closing and editing find a position by this alone, so it must be unique
      // over every account.
      id: `pos-${stamp}:${input.account.id}:${input.setupKey}-${i}`,
      ticket: `${48_300_000 + (input.now % 90_000)}${i}`,
      accountId: input.account.id,
      symbol: input.symbol,
      direction: input.long ? "long" : "short",
      lots: input.lots,
      initialLots: input.lots,
      entryPrice: input.fill.price,
      currentPrice: input.quote[sideOf(input.long, false)],
      ...(input.quote.basis === "quote" && input.quote.quotedAt !== null
        ? { markedAt: input.quote.quotedAt }
        : {}),
      stopLoss: input.stop,
      initialStop: input.stop,
      stopSource: "initial",
      takeProfits: input.takeProfits,
      openedAt: new Date(input.now).toISOString(),
      status: "Open",
      orderType: "Market",
      strategyId: input.strategy.id,
      pipValue: pipValueFor(input.symbol),
      pipSize: meta.pipSize,
      spreadPoints: input.spread,
      slippagePoints: input.fill.slippagePoints,
      entryFill: input.fill,
      priceBasis: input.fill.basis === "modelled" ? "modelled" : "quote",
      // Opened at a current price, so there is nothing to re-anchor.
      markedToMarket: true,
      ...(input.origin ? { origin: input.origin } : {}),
      ...(input.rulesUsed ? { rules: input.rulesUsed } : {}),
    });
  }

  return opened;
}
