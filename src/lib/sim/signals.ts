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
import { candleKey, checkSeries, type CandleBook } from "../strategy/market-data";
import type { StrategyApprovals } from "../strategy/approvals";
import { strategyRefusal } from "../strategy/entry-policy";
import type { StrategyParameters } from "../strategy/parameters";
import { assess, barsNeeded, rulesConfigured } from "../strategy/rules";
import { newsGuard, type NewsInput } from "../news/calendar";
import { permittedNow } from "../strategy/sessions";
import { decisionDetails, type EntryDecision, type EntryRefusal } from "../strategy/decision";
import type { FeedStatus, Quote, QuoteFailureKind, QuoteProblem } from "../quotes/types";
import type { PriceMap, SimEvent } from "./engine";
import {
  fillDetails,
  fromFeed,
  marketFill,
  modelledQuote,
  PAPER_EXECUTION,
  quoteProblem,
  type ExecutableQuote,
  type ExecutionAssumptions,
} from "./execution";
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
 * The entry decision is a deterministic rule over completed candles, read from
 * the account's own configuration (`src/lib/strategy/rules.ts`). There is no
 * randomness anywhere in this file: the same desk, configuration and market
 * data give the same answer. It carries no claim of profitability.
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
  /** What the desk is pricing from. Candles must come from the same place. */
  feed: FeedStatus;
  /** Why the feed is failing, when it is. For the record only. */
  feedFailure?: QuoteFailureKind | null;
  /** The feed's own quotes: both sides, age and tradeability. Live desks only. */
  quotes?: Readonly<Record<string, Pick<Quote, "bid" | "ask" | "quotedAt" | "tradeable">>>;
  /** Prices the feed sent and the desk refused. */
  quoteProblems?: Readonly<Record<string, QuoteProblem>>;
  /** What a fill is assumed to cost beyond the spread. */
  assume?: ExecutionAssumptions;
  /** Completed-bar history, loaded before the decision began. */
  candles: CandleBook;
  /** The approved thresholds, or null: no approval, no entries. */
  parameters: StrategyParameters | null;
  /** The economic calendar and the desk's policy for it. Absent refuses under blackout. */
  news?: NewsInput;
  /** Which assignment supplied the configuration, for the record only. */
  assignment?: { id: string; configFingerprint: string } | null;
  /** The offline replay only. Absent, the desk's own approvals decide. */
  approvals?: StrategyApprovals;
}

export interface SignalResult {
  /** Positions to add. Empty when no setup was taken. */
  opened: SimulatedPosition[];
  events: SimEvent[];
  /** Set when a limit blocked entries, so the caller can pause and say why. */
  halt: { accountId: string; reason: Exclude<HaltReason, null>; message: string } | null;
  /** Why, for each symbol looked at. One with no symbol if none was. */
  decisions: EntryDecision[];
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
  const refusal = strategyRefusal(strategy.kind);
  if (refusal) {
    return {
      detail:
        refusal === "strategy-retired"
          ? `${strategy.name} uses a retired strategy type, which cannot open new positions.`
          : `${strategy.name} uses a strategy type that is not approved to open positions.`,
      remedy: "Only a strategy type approved in the server's own policy can trade. Open positions are still managed.",
    };
  }
  return null;
}

/**
 * Decides whether to open a setup, for one account, this step.
 *
 * Every refusal below is recorded in `decisions` with its reason. The ones that
 * stop the day rather than this step come back as a `halt`.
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
    feed,
    parameters,
  } = input;

  const none: SignalResult = { opened: [], events: [], halt: null, decisions: [] };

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
    approvals: input.approvals,
  };

  const gate = accountGate(ctx, { allowAnyEligibleAccount: true });
  if (gate.kind === "halt") {
    return { ...none, halt: { accountId: gate.accountId, reason: gate.reason, message: gate.message } };
  }

  const strategy =
    gate.kind === "ok" ? gate.strategy : strategies.find((s) => s.id === activeStrategyId);
  if (!strategy) return none;

  const feedNews = newsGuard(strategy.newsBlackout, input.news, null, now);
  const base: EntryDecision = {
    strategyId: strategy.id,
    kind: strategy.kind,
    timeframe: strategy.timeframe,
    assignmentId: input.assignment?.id ?? null,
    configFingerprint: input.assignment?.configFingerprint ?? null,
    parameters: parameters?.version ?? null,
    newsBlackout: strategy.newsBlackout,
    news: feedNews.details,
    symbol: null,
    side: null,
    reason: null,
    feed,
    candleSource: null,
    candleMode: null,
    barClosedAt: null,
    conditions: {},
  };
  const refuse = (reason: EntryRefusal): SignalResult => ({
    ...none,
    decisions: [{ ...base, reason }],
  });

  if (gate.kind === "blocked") {
    if (!gate.frozen) return refuse(gate.reason);
    const conditions = {
      frozenSymbols: gate.frozen.symbols.join(", "),
      frozenSince: new Date(gate.frozen.since).toISOString(),
    };
    // With the whole feed down, that is the reason worth giving.
    return {
      ...none,
      decisions: [
        feed === "stale"
          ? {
              ...base,
              reason: "market-data-unavailable",
              conditions: { ...conditions, feedFailure: input.feedFailure ?? null },
            }
          : { ...base, reason: gate.reason, conditions },
      ],
    };
  }

  /* --- what needs no market data -------------------------------------- */

  const notPermitted = permittedNow(strategy, now);
  if (notPermitted) return refuse(notPermitted);
  if (feedNews.reason) return refuse(feedNews.reason);
  if (!rulesConfigured(strategy)) return refuse("config-incomplete");
  if (!parameters) return refuse("parameters-not-approved");
  if (feed === "stale") {
    return {
      ...none,
      decisions: [
        { ...base, reason: "market-data-unavailable", conditions: { feedFailure: input.feedFailure ?? null } },
      ],
    };
  }

  /* --- each symbol, until one gives an entry -------------------------- */

  // Sorted, not in stored order: the configuration fingerprint treats symbols
  // as a set, so two configurations it calls identical must decide alike.
  const decisions: EntryDecision[] = [];
  const minBars = barsNeeded(strategy, parameters);

  for (const symbol of [...new Set(strategy.symbols)].sort()) {
    const series = input.candles[candleKey(symbol, strategy.timeframe)];
    const seen: EntryDecision = {
      ...base,
      symbol,
      candleSource: series?.source ?? null,
      candleMode: series?.mode ?? null,
    };
    const skip = (reason: EntryRefusal, more: Partial<EntryDecision> = {}) =>
      decisions.push({ ...seen, ...more, reason });

    // A price that arrived and was refused, before one that never arrived.
    const refused = feed === "live" ? input.quoteProblems?.[symbol] : undefined;
    if (refused) {
      skip(refused);
      continue;
    }
    // Only symbols the desk can actually price, at a price that is current.
    if (!Number.isFinite(prices[symbol])) {
      const sent = feed === "live" ? input.quotes?.[symbol] : undefined;
      skip((sent && quoteProblem(fromFeed(sent), now)) || "symbol-not-priced");
      continue;
    }

    const near = newsGuard(strategy.newsBlackout, input.news, symbol, now);
    if (near.reason) {
      skip(near.reason, { news: near.details });
      continue;
    }
    let quote: ExecutableQuote | undefined;
    if (feed === "live") {
      const sent = input.quotes?.[symbol];
      quote = sent && fromFeed(sent);
    } else {
      quote = modelledQuote(symbol, prices[symbol], spreads[symbol] ?? symbolMeta(symbol).typicalSpreadPoints);
    }
    const problem = quoteProblem(quote, now);
    if (problem || !quote) {
      skip(problem ?? "quote-missing");
      continue;
    }
    // The modelled typical spread is a stand-in for a modelled desk. On a
    // live one it would be an invented number passing a real limit.
    if (feed === "live" && !Number.isFinite(spreads[symbol])) {
      skip("spread-unavailable");
      continue;
    }

    const checked = checkSeries(series, {
      symbol,
      timeframe: strategy.timeframe,
      feed,
      minBars,
      now,
    });
    if (!checked.ok) {
      skip(checked.reason, { barClosedAt: checked.closedAt });
      continue;
    }

    const found = assess(strategy, checked.bars, parameters);
    const facts: Partial<EntryDecision> = {
      side: found.side,
      barClosedAt: checked.closedAt,
      conditions: { ...found.conditions, candleGaps: checked.gaps },
    };
    if (found.side === null) {
      skip(found.reason ?? "no-setup", facts);
      continue;
    }

    // One entry per completed bar. The bar keeps matching until the next one
    // closes, and with no cooldown set that would be an entry every tick.
    // Read from the stored book, so it holds across a restart.
    const used = (t: { accountId: string; symbol: string; strategyId: string; openedAt: string }) =>
      t.accountId === gate.account.id &&
      t.symbol === symbol &&
      t.strategyId === strategy.id &&
      new Date(t.openedAt).getTime() >= checked.closedAt;
    if (positions.some(used) || closedTrades.some(used)) {
      skip("signal-already-used", facts);
      continue;
    }

    const sym = symbolGate(ctx, gate, symbol);
    if (sym.kind === "blocked") {
      skip(sym.reason, facts);
      continue;
    }

    const taken: EntryDecision = { ...seen, ...facts };
    return open(
      gate, sym, symbol, found.side === "long", quote, input.assume ?? PAPER_EXECUTION,
      taken, [...decisions, taken], now,
    );
  }

  return { ...none, decisions };
}

/** Builds the simulated orders for an entry every gate has passed. */
function open(
  gate: Extract<ReturnType<typeof accountGate>, { kind: "ok" }>,
  sym: Extract<ReturnType<typeof symbolGate>, { kind: "ok" }>,
  symbol: string,
  long: boolean,
  quote: ExecutableQuote,
  assume: ExecutionAssumptions,
  decision: EntryDecision,
  decisions: EntryDecision[],
  now: number,
): SignalResult {
  const meta = symbolMeta(symbol);
  const dir = long ? 1 : -1;
  const fill = marketFill(symbol, quote, long, true, assume);
  // The stop and targets are measured from what was paid, not from the mid.
  const entry = fill.price;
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
    fill,
    quote,
    stop,
    takeProfits: targetsFor(sym.symbolRules, entry, meta.pipSize, long),
    lots: sym.lots,
    spread: sym.spread,
    pipSize: meta.pipSize,
    now,
    rulesUsed: {
      kind: decision.kind,
      parameters: decision.parameters,
      configFingerprint: decision.configFingerprint,
    },
  });

  return {
    opened,
    halt: null,
    decisions,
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
          ticket: opened[0].ticket,
          spreadPoints: sym.spread,
          ...fillDetails(fill, now),
          ...decisionDetails(decision),
          simulated: true,
          realExecution: false,
        },
        accountId: gate.account.id,
        symbol,
      },
    ],
  };
}

export { positionExposure };
