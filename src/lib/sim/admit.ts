import { computeMetrics } from "../metrics";
import { symbolMeta } from "../mock/symbols";
import { resolveRules } from "../risk/resolve";
import type {
  BrokerAccount,
  ClosedTrade,
  PositionOrigin,
  RiskOverrideMap,
  RiskRuleSet,
  SimulatedPosition,
  StrategyProfile,
  TakeProfitTarget,
} from "../types";
import type { PriceMap } from "./engine";

/**
 * The gates every new position passes, whoever proposed it.
 *
 * This file exists because Master 03 gave the desk a second source of entries.
 * The coin-flip generator had the account resolution, the circuit breakers,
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

/** Lot size for one entry, from whichever sizing mode the account uses. */
export function sizeFor(rules: RiskRuleSet, account: BrokerAccount, symbol: string): number {
  const pipValue = pipValueFor(symbol);
  const riskPips = Math.max(1, rules.stopLossPips);

  const raw =
    rules.sizingMode === "fixed-lot"
      ? rules.baseLotSize
      : rules.sizingMode === "fixed-cash"
        ? rules.riskPerTrade / (riskPips * pipValue)
        : // percent-risk: a share of equity, not of balance, so a drawdown
          // shrinks the next position rather than compounding into it.
          (account.equity * (rules.riskPerTrade / 100)) / (riskPips * pipValue);

  // Two decimals is the smallest increment any of the modelled brokers accept.
  return Math.max(0.01, Number(raw.toFixed(2)));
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
  | "no-strategy"
  | "no-eligible-account"
  | "account-not-connected"
  | "max-open-positions"
  | "max-open-setups"
  | "max-trades-per-hour"
  | "max-orders-per-minute"
  | "cooldown"
  | "symbol-not-priced"
  | "spread-too-wide"
  | "exposure-cap";

export type AccountGate =
  | { kind: "ok"; account: BrokerAccount; strategy: StrategyProfile; rules: RiskRuleSet; metrics: ReturnType<typeof computeMetrics> }
  | { kind: "halt"; accountId: string; reason: HaltReason; message: string }
  | { kind: "blocked"; reason: AdmissionBlock };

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

  const mine = positions.filter((p) => p.accountId === account.id);
  const theirs = closedTrades.filter((t) => t.accountId === account.id);

  // Account-scoped rules: everything decided before a symbol is known.
  const { rules } = resolveRules(defaults, overrides, {
    accountId: account.id,
    strategyId: strategy.id,
    accounts,
    strategies,
  });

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

  if (rules.maxConsecutiveLosses > 0 && metrics.consecutiveLosses >= rules.maxConsecutiveLosses) {
    return {
      kind: "halt",
      accountId: account.id,
      reason: "consecutive-losses",
      message: `${metrics.consecutiveLosses} simulated losses in a row on ${account.label}, at the ${rules.maxConsecutiveLosses} limit. New entries are halted.`,
    };
  }

  /* --- limits that stop this step ----------------------------------- */

  const openCount = mine.filter((p) => p.status !== "Pending").length;
  if (openCount + rules.positionsPerSetup > rules.maxOpenPositions) {
    return { kind: "blocked", reason: "max-open-positions" };
  }

  // A setup is the orders opened together on one symbol, so count distinct
  // (symbol, opened-at) pairs.
  const setups = new Set(mine.map((p) => `${p.symbol}@${p.openedAt}`)).size;
  if (setups >= rules.maxOpenSetups) return { kind: "blocked", reason: "max-open-setups" };

  const openedRecently = (sinceMs: number) =>
    mine.filter((p) => now - new Date(p.openedAt).getTime() <= sinceMs).length +
    theirs.filter((t) => now - new Date(t.openedAt).getTime() <= sinceMs).length;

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
  | { kind: "blocked"; reason: AdmissionBlock };

/**
 * Everything that needs a symbol: the per-symbol rule tier, the spread cap and
 * the exposure ceiling.
 *
 * Resolving again at full depth matters. Without it the symbol tier of the
 * precedence chain is never read on the entry path, so a per-symbol stop
 * distance, target ladder or spread cap is shown in the Effective rule panel,
 * stored, and then ignored by the only code that opens positions.
 */
export function symbolGate(ctx: AdmissionContext, gate: Extract<AccountGate, { kind: "ok" }>, symbol: string): SymbolGate {
  const price = ctx.prices[symbol];
  if (price === undefined || !Number.isFinite(price)) {
    return { kind: "blocked", reason: "symbol-not-priced" };
  }

  const meta = symbolMeta(symbol);
  const spread = ctx.spreads[symbol] ?? meta.typicalSpreadPoints;

  const { rules: symbolRules } = resolveRules(ctx.defaults, ctx.overrides, {
    accountId: gate.account.id,
    symbol,
    strategyId: gate.strategy.id,
    accounts: ctx.accounts,
    strategies: ctx.strategies,
  });

  const spreadCap = Math.min(
    gate.strategy.spreadLimitPoints > 0 ? gate.strategy.spreadLimitPoints : Infinity,
    symbolRules.maxSpreadPoints > 0 ? symbolRules.maxSpreadPoints : Infinity,
  );
  if (spread > spreadCap) return { kind: "blocked", reason: "spread-too-wide" };

  const lots = sizeFor(symbolRules, gate.account, symbol);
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
  entry: number;
  stop: number | null;
  takeProfits: TakeProfitTarget[];
  lots: number;
  spread: number;
  pipSize: number;
  now: number;
  /** Present only when an engine proposed this entry. */
  origin?: PositionOrigin;
  /** Distinguishes one setup's orders from another's at the same instant. */
  idSuffix?: string;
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
  const suffix = input.idSuffix ? `-${input.idSuffix}` : "";
  const opened: SimulatedPosition[] = [];

  for (let i = 0; i < Math.max(1, input.rules.positionsPerSetup); i += 1) {
    opened.push({
      id: `pos-${stamp}${suffix}-${i}`,
      ticket: `${48_300_000 + (input.now % 90_000)}${i}`,
      accountId: input.account.id,
      symbol: input.symbol,
      direction: input.long ? "long" : "short",
      lots: input.lots,
      initialLots: input.lots,
      entryPrice: input.entry,
      currentPrice: input.entry,
      stopLoss: input.stop,
      stopSource: "initial",
      takeProfits: input.takeProfits,
      openedAt: new Date(input.now).toISOString(),
      status: "Open",
      orderType: "Market",
      strategyId: input.strategy.id,
      pipValue: pipValueFor(input.symbol),
      pipSize: meta.pipSize,
      spreadPoints: Math.round(input.spread),
      slippagePoints: 0,
      // Opened at a current price, so there is nothing to re-anchor.
      markedToMarket: true,
      ...(input.origin ? { origin: input.origin } : {}),
    });
  }

  return opened;
}
