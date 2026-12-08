import { computeMetrics, positionExposure } from "../metrics";
import { symbolMeta } from "../mock/symbols";
import { resolveRules } from "../risk/resolve";
import type {
  BrokerAccount,
  ClosedTrade,
  RiskOverrideMap,
  RiskRuleSet,
  SimulatedPosition,
  StrategyProfile,
  TakeProfitTarget,
} from "../types";
import type { PriceMap, SimEvent } from "./engine";

/**
 * Entries: the half of the bot that was never built.
 *
 * "Running" used to mean a green badge and a journal line. Nothing generated a
 * signal, so no limit could ever bind - a daily loss cap with no entries to
 * stop is a number on a card. This decides whether to open a setup, and every
 * gate below is a rule the operator configured somewhere in the risk editor
 * finally being read at the moment it applies.
 *
 * The entry decision itself is deliberately shallow: a sensitivity-weighted
 * coin flip on a priced symbol. It is NOT a strategy, carries no edge, and
 * must never be described as one. What it produces is a stream of simulated
 * orders realistic enough to exercise stops, targets, exposure caps and halts.
 */

/** Why the desk stopped opening new positions. Null means it did not. */
export type HaltReason =
  | "daily-loss"
  | "max-drawdown"
  | "consecutive-losses"
  | null;

export interface SignalInput {
  accounts: BrokerAccount[];
  strategies: StrategyProfile[];
  positions: SimulatedPosition[];
  closedTrades: ClosedTrade[];
  defaults: RiskRuleSet;
  overrides: RiskOverrideMap;
  /** Symbols the desk can price right now, and at what. */
  prices: PriceMap;
  /** Spread in points per symbol, where the feed publishes one. */
  spreads: Readonly<Record<string, number>>;
  activeStrategyId: string;
  /** The account the operator is looking at, preferred where the strategy allows it. */
  selectedAccountId: string;
  now: number;
  /** Injected so the decision is reproducible under test. */
  random?: () => number;
}

export interface SignalResult {
  /** Positions to add. Empty when no setup was taken. */
  opened: SimulatedPosition[];
  events: SimEvent[];
  /** Set when a limit blocked entries, so the caller can pause and say why. */
  halt: { accountId: string; reason: HaltReason; message: string } | null;
}

/**
 * Why this account cannot be reached by the entry loop at all, if it cannot.
 *
 * The gates further down are limits: a cooldown, a loss cap, a spread too wide
 * — each one is the desk doing its job, each one clears by itself or by the
 * operator changing a number. The two conditions here are different in kind.
 * They are wiring, they never clear on their own, and until one of them is
 * dealt with the loop cannot open a position on this account no matter how
 * long it runs.
 *
 * That distinction is the reason this is a named, exported function rather
 * than two more `return none` lines. A desk with no strategy ran for 27 hours
 * reporting "Running" and generating nothing, because an unconfigured gate and
 * a satisfied one look identical from outside: both are silence. The readiness
 * list and the bot's start event both call this, so what the operator reads on
 * screen is the same test the loop actually applies.
 *
 * Returns null when nothing structural is in the way.
 */
export function describeEntryBlock(
  account: BrokerAccount | undefined,
  strategy: StrategyProfile | undefined,
): { detail: string; remedy: string } | null {
  if (!account) {
    return {
      detail: "No account is selected.",
      remedy: "Add an account, or select one, before starting the bot.",
    };
  }
  if (!strategy) {
    return {
      detail: "No strategy is active, so there is nothing for the bot to trade.",
      remedy: "Create a strategy, assign this account to it, and make it the active one.",
    };
  }
  if (!strategy.accountIds.includes(account.id)) {
    return {
      detail: `${account.label} is not assigned to ${strategy.name}.`,
      remedy: `Open ${strategy.name} and tick ${account.label} under the accounts it trades.`,
    };
  }
  return null;
}

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

/** Lot size for one entry, from whichever sizing mode the account uses. */
function sizeFor(rules: RiskRuleSet, account: BrokerAccount, symbol: string): number {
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
function pipValueFor(symbol: string): number {
  const meta = symbolMeta(symbol);
  return Number((meta.contractSize * meta.pipSize).toFixed(4));
}

function targetsFor(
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
 * Decides whether to open a setup, for one account, this step.
 *
 * Every `return { opened: [], ... }` below is a configured limit doing its job.
 * The ones that stop the day rather than this step come back as a `halt`.
 */
export function generateSignals(input: SignalInput): SignalResult {
  const {
    accounts,
    strategies,
    positions,
    closedTrades,
    defaults,
    overrides,
    prices,
    spreads,
    activeStrategyId,
    selectedAccountId,
    now,
    random = Math.random,
  } = input;

  const none: SignalResult = { opened: [], events: [], halt: null };

  const strategy = strategies.find((s) => s.id === activeStrategyId);
  if (!strategy) return none;

  // One account per step. Trading several at once from a single loop is how a
  // desk ends up with correlated risk it never sized for.
  //
  // The one on screen wins where the strategy allows it: the live panel shows
  // that account's limits, exposure and P&L, so taking entries on a different
  // one would put the operator's numbers and the bot's behaviour out of step
  // with no indication which account the next trade would land in.
  //
  // `automationEnabled` is part of the test because the readiness list shows
  // it as a row that blocks a start. While the engine ignored it, that row was
  // decoration: the operator could leave the opt-in off, read "blocked" on
  // screen, and still have the bot trade the account.
  const eligible = (a: BrokerAccount) =>
    strategy.accountIds.includes(a.id) && a.enabled && a.automationEnabled;
  const account =
    accounts.find((a) => a.id === selectedAccountId && eligible(a)) ?? accounts.find(eligible);
  if (!account || account.status !== "Connected") return none;

  const mine = positions.filter((p) => p.accountId === account.id);
  const theirs = closedTrades.filter((t) => t.accountId === account.id);

  // Account-scoped rules: everything decided before a symbol is known. The
  // circuit breakers, the position counts and the frequency caps all belong to
  // the account, so resolving them without a symbol is the right scope.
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
      ...none,
      halt: {
        accountId: account.id,
        reason: "daily-loss",
        message: `Simulated losses on ${account.label} reached the ${rules.dailyLossLimit} ${account.currency} daily limit. New entries are halted.`,
      },
    };
  }

  if (rules.maxDrawdownPct > 0 && metrics.maxDrawdownPct >= rules.maxDrawdownPct) {
    return {
      ...none,
      halt: {
        accountId: account.id,
        reason: "max-drawdown",
        message: `Simulated drawdown on ${account.label} reached ${metrics.maxDrawdownPct.toFixed(1)}%, at or beyond the ${rules.maxDrawdownPct}% limit. New entries are halted.`,
      },
    };
  }

  if (rules.maxConsecutiveLosses > 0 && metrics.consecutiveLosses >= rules.maxConsecutiveLosses) {
    return {
      ...none,
      halt: {
        accountId: account.id,
        reason: "consecutive-losses",
        message: `${metrics.consecutiveLosses} simulated losses in a row on ${account.label}, at the ${rules.maxConsecutiveLosses} limit. New entries are halted.`,
      },
    };
  }

  /* --- limits that stop this step ----------------------------------- */

  const openCount = mine.filter((p) => p.status !== "Pending").length;
  if (openCount + rules.positionsPerSetup > rules.maxOpenPositions) return none;

  // A setup is the orders opened together on one symbol, so count distinct
  // (symbol, opened-at) pairs. Reading it out of the ticket string, as this
  // once did, only worked for the seeded numbering scheme.
  const setups = new Set(mine.map((p) => `${p.symbol}@${p.openedAt}`)).size;
  if (setups >= rules.maxOpenSetups) return none;

  const openedRecently = (sinceMs: number) =>
    mine.filter((p) => now - new Date(p.openedAt).getTime() <= sinceMs).length +
    theirs.filter((t) => now - new Date(t.openedAt).getTime() <= sinceMs).length;

  if (rules.maxTradesPerHour > 0 && openedRecently(HOUR_MS) >= rules.maxTradesPerHour) return none;
  if (rules.maxOrdersPerMinute > 0 && openedRecently(MINUTE_MS) >= rules.maxOrdersPerMinute) {
    return none;
  }

  // Cooldown is measured from the last entry on this account, whether that
  // position is still open or has since closed.
  const lastEntry = Math.max(
    0,
    ...mine.map((p) => new Date(p.openedAt).getTime()),
    ...theirs.map((t) => new Date(t.openedAt).getTime()),
  );
  if (strategy.cooldownSeconds > 0 && now - lastEntry < strategy.cooldownSeconds * 1000) {
    return none;
  }

  /* --- pick a symbol ------------------------------------------------- */

  // Only symbols the desk can actually price. Opening against a modelled price
  // while a live feed is up would put an invented entry beside real ones with
  // nothing on screen to tell them apart.
  const candidates = strategy.symbols.filter(
    (s) => prices[s] !== undefined && Number.isFinite(prices[s]),
  );
  if (candidates.length === 0) return none;

  const symbol = candidates[Math.floor(random() * candidates.length) % candidates.length];
  const meta = symbolMeta(symbol);
  const spread = spreads[symbol] ?? meta.typicalSpreadPoints;

  // Now that there is a symbol, resolve again at the full scope depth.
  //
  // Without this the symbol tier of the precedence chain was simply never read
  // on the entry path: the rules above were resolved before a symbol existed,
  // so a per-symbol stop distance, target ladder or spread cap was shown in the
  // Effective rule panel, stored, and then ignored by the only code that opens
  // positions. Gold is the case that exposed it - a 55-point symbol cap sat
  // under a 32-point global one, and every gold entry was rejected by a limit
  // the operator had explicitly overridden. The engine already resolves per
  // symbol when it advances a position, so entries were also sized and stopped
  // on one rule set and then managed on another.
  const { rules: symbolRules } = resolveRules(defaults, overrides, {
    accountId: account.id,
    symbol,
    strategyId: strategy.id,
    accounts,
    strategies,
  });

  const spreadCap = Math.min(
    strategy.spreadLimitPoints > 0 ? strategy.spreadLimitPoints : Infinity,
    symbolRules.maxSpreadPoints > 0 ? symbolRules.maxSpreadPoints : Infinity,
  );
  if (spread > spreadCap) return none;

  /* --- exposure ------------------------------------------------------ */

  const price = prices[symbol];
  const lots = sizeFor(symbolRules, account, symbol);
  const projected =
    metrics.openExposure +
    (lots * meta.contractSize * price) / Math.max(1, account.leverage) * rules.positionsPerSetup;
  if (
    rules.maxAccountExposurePct > 0 &&
    account.equity > 0 &&
    (projected / account.equity) * 100 > rules.maxAccountExposurePct
  ) {
    return none;
  }

  /* --- the entry decision -------------------------------------------- */

  // Sensitivity 1..10 scaled to a per-step chance. At the top of the range a
  // setup appears every few steps; at the bottom it is rare. This is a
  // frequency dial, not a signal.
  const chance = (strategy.entrySensitivity / 10) * 0.08;
  if (random() > chance) return none;

  const long =
    strategy.direction === "long"
      ? true
      : strategy.direction === "short"
        ? false
        : random() < 0.5;

  const dir = long ? 1 : -1;
  const entry = Number(price.toFixed(6));
  const stop =
    symbolRules.stopLossPips > 0
      ? Number((entry - dir * symbolRules.stopLossPips * meta.pipSize).toFixed(6))
      : null;

  const stamp = now.toString(36);
  const opened: SimulatedPosition[] = [];
  for (let i = 0; i < Math.max(1, rules.positionsPerSetup); i += 1) {
    opened.push({
      id: `pos-${stamp}-${i}`,
      ticket: `${48_300_000 + (now % 90_000)}${i}`,
      accountId: account.id,
      symbol,
      direction: long ? "long" : "short",
      lots,
      initialLots: lots,
      entryPrice: entry,
      currentPrice: entry,
      stopLoss: stop,
      stopSource: "initial",
      takeProfits: targetsFor(symbolRules, entry, meta.pipSize, long),
      openedAt: new Date(now).toISOString(),
      status: "Open",
      orderType: "Market",
      strategyId: strategy.id,
      pipValue: pipValueFor(symbol),
      pipSize: meta.pipSize,
      spreadPoints: Math.round(spread),
      slippagePoints: 0,
      // Opened at a current price, so there is nothing to re-anchor.
      markedToMarket: true,
    });
  }

  return {
    opened,
    halt: null,
    events: [
      {
        type: "order.filled",
        severity: "info",
        message: `Simulated ${long ? "buy" : "sell"} setup on ${symbol}: ${opened.length} order(s) of ${lots.toFixed(2)} lots at ${entry}.`,
        details: {
          symbol,
          lots,
          entry,
          stopLoss: stop,
          strategy: strategy.name,
          simulated: true,
          realExecution: false,
        },
        accountId: account.id,
        symbol,
      },
    ],
  };
}

export { positionExposure };
