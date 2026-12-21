import { positionExposure } from "../metrics";
import { symbolMeta } from "../mock/symbols";
import type {
  BrokerAccount,
  ClosedTrade,
  RiskOverrideMap,
  RiskRuleSet,
  SimulatedPosition,
  ProviderPolicy,
  StrategyProfile,
} from "../types";
import type { PriceMap, SimEvent } from "./engine";
import { accountGate, buildPositions, symbolGate, targetsFor, type HaltReason } from "./admit";

export type { HaltReason };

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
  /** The provider policy registry this desk enforces. */
  providers: ProviderPolicy[];
  /**
   * The authenticated operator who owns this desk, or null.
   *
   * Null refuses every entry that depends on eligibility evidence. The
   * generator is an autonomous loop with no request behind it, so this comes
   * from the Durable Object's stored desk id rather than from a session on
   * the stack.
   */
  operatorId: string | null;
  /** Injected so the decision is reproducible under test. */
  random?: () => number;
}

export interface SignalResult {
  /** Positions to add. Empty when no setup was taken. */
  opened: SimulatedPosition[];
  events: SimEvent[];
  /** Set when a limit blocked entries, so the caller can pause and say why. */
  halt: { accountId: string; reason: Exclude<HaltReason, null>; message: string } | null;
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
    providers,
    operatorId,
    random = Math.random,
  } = input;

  const none: SignalResult = { opened: [], events: [], halt: null };

  // Every gate below this line is shared with the engine-proposal path, so a
  // limit the operator configured binds whichever source proposed the entry.
  // The generator keeps its fallback to any eligible account; the proposal
  // path deliberately does not. See `accountGate`.
  const ctx = {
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
    providers,
    operatorId,
  };

  const gate = accountGate(ctx, { allowAnyEligibleAccount: true });
  if (gate.kind === "halt") {
    return { ...none, halt: { accountId: gate.accountId, reason: gate.reason, message: gate.message } };
  }
  if (gate.kind === "blocked") return none;

  /* --- pick a symbol ------------------------------------------------- */

  // Only symbols the desk can actually price. Opening against a modelled price
  // while a live feed is up would put an invented entry beside real ones with
  // nothing on screen to tell them apart.
  const candidates = strategy_symbols(gate).filter(
    (s) => prices[s] !== undefined && Number.isFinite(prices[s]),
  );
  if (candidates.length === 0) return none;

  const symbol = candidates[Math.floor(random() * candidates.length) % candidates.length];

  const sym = symbolGate(ctx, gate, symbol);
  if (sym.kind === "blocked") return none;

  /* --- the entry decision -------------------------------------------- */

  // Sensitivity 1..10 scaled to a per-step chance. At the top of the range a
  // setup appears every few steps; at the bottom it is rare. This is a
  // frequency dial, not a signal.
  const chance = (gate.strategy.entrySensitivity / 10) * 0.08;
  if (random() > chance) return none;

  const long =
    gate.strategy.direction === "long"
      ? true
      : gate.strategy.direction === "short"
        ? false
        : random() < 0.5;

  const meta = symbolMeta(symbol);
  const dir = long ? 1 : -1;
  const entry = Number(sym.price.toFixed(6));
  const stop =
    sym.symbolRules.stopLossPips > 0
      ? Number((entry - dir * sym.symbolRules.stopLossPips * meta.pipSize).toFixed(6))
      : null;

  const opened = buildPositions({
    account: gate.account,
    strategy: gate.strategy,
    rules: gate.rules,
    symbol,
    long,
    entry,
    stop,
    takeProfits: targetsFor(sym.symbolRules, entry, meta.pipSize, long),
    lots: sym.lots,
    spread: sym.spread,
    pipSize: meta.pipSize,
    now,
  });

  return {
    opened,
    halt: null,
    events: [
      {
        type: "order.filled",
        severity: "info",
        message: `Simulated ${long ? "buy" : "sell"} setup on ${symbol}: ${opened.length} order(s) of ${sym.lots.toFixed(2)} lots at ${entry}.`,
        details: {
          symbol,
          lots: sym.lots,
          entry,
          stopLoss: stop,
          strategy: gate.strategy.name,
          simulated: true,
          realExecution: false,
        },
        accountId: gate.account.id,
        symbol,
      },
    ],
  };
}

/** The symbols the gated strategy trades. Narrowing helper, nothing more. */
function strategy_symbols(gate: { strategy: StrategyProfile }): string[] {
  return gate.strategy.symbols;
}

export { positionExposure };
