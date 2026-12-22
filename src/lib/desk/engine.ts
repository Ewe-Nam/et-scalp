import { positionProblem } from "../sim/engine";
import {
  ENGINE_STALE_SECONDS,
  INITIAL_ENGINE_STATE,
  type DegradedReason,
  type DeskEngineState,
  type DeskRejection,
  type EngineConnectivity,
  type EntrySource,
  type Proposal,
  type ProposalAccountOutcome,
  type ProposalOutcome,
  type ProposalRecord,
} from "../engine/types";
import { symbolMeta } from "../mock/symbols";
import { QUOTE_STALE_MS, type QuoteProblem } from "../quotes/types";
import { newsGuard, type NewsDetails, type NewsInput } from "../news/calendar";
import { permittedNow, sideAllowed } from "../strategy/sessions";
import {
  accountGate,
  buildPositions,
  symbolGate,
  targetsFor,
  type AdmissionContext,
} from "../sim/admit";
import type { PriceMap } from "../sim/engine";
import {
  bookFor,
  marketFill,
  PAPER_EXECUTION,
  pointSize,
  quoteProblem,
  sideOf,
  type ExecutableQuote,
  type Fill,
} from "../sim/execution";
import type { PositionOrigin, SimulatedPosition, TakeProfitTarget } from "../types";
import { effectiveStrategy, primaryRoute, type AccountRoute } from "./account-routing";
import { accountLoops, loopRunning } from "./loops";
import type { DeskData } from "./types";

/**
 * What the desk does with a proposal.
 *
 * Every decision in this file is the desk's. The agent authenticated, the
 * schema validated and the route routed, and none of that earns a proposal an
 * entry: it is re-checked here against the desk's own binding, its own
 * accounts, its own risk rules and its own prices. An engine that is
 * compromised, buggy or simply wrong must not be able to open a position, and
 * the only way to guarantee that is for the component that owns the book to
 * decide alone.
 *
 * Nothing here executes. Every position it produces is simulated, and there is
 * no broker order path from this file or anything it calls.
 */

/**
 * The desk's engine state, reading a missing one as unbound.
 *
 * Desks stored before Master 03 have no `engine` field at all. Reading that as
 * unbound is the whole migration: an existing desk keeps its paper signal
 * generator and notices nothing, which is the only acceptable outcome for a
 * deploy that lands under a running bot.
 */
export function engineState(data: DeskData): DeskEngineState {
  return data.engine ?? INITIAL_ENGINE_STATE;
}

export function withEngine(data: DeskData, patch: Partial<DeskEngineState>): DeskData {
  return { ...data, engine: { ...engineState(data), ...patch } };
}

/**
 * How the desk sees its agent, from the last contact it recorded.
 *
 * The single classification, used both by the panel an operator reads and by
 * the gate that decides whether a proposal may open a position. They have to
 * agree: a panel saying "connected" beside a desk refusing proposals because
 * it is not would be a worse bug than either behaviour alone.
 *
 * **Unreadable means not connected.** A heartbeat that is absent, `null`,
 * `NaN`, an infinity, or a string left by a bad migration is no record of
 * contact at all, so it reads as `never-seen` rather than being pushed
 * through arithmetic that quietly says otherwise — `(now - Infinity)` is
 * hugely negative, and a bare comparison would have called that connected.
 *
 * A timestamp far in the *future* is refused too. The desk writes it from
 * its own clock, so one ahead of now by more than a whole freshness window
 * means either a clock that jumped or a value that did not come from where
 * it should have. Neither is evidence of contact, and `absent` is the honest
 * reading: something was recorded, and it cannot be trusted as recent.
 */
export function connectivity(state: DeskEngineState, now: number): EngineConnectivity {
  const seen = state.lastSeenAt;
  if (typeof seen !== "number" || !Number.isFinite(seen)) return "never-seen";
  // Nothing can be judged against a clock that is not a number either.
  if (typeof now !== "number" || !Number.isFinite(now)) return "absent";

  const seconds = (now - seen) / 1000;
  if (seconds < -ENGINE_STALE_SECONDS) return "absent";
  if (seconds <= ENGINE_STALE_SECONDS) return "connected";
  if (seconds <= ENGINE_STALE_SECONDS * 2) return "stale";
  return "absent";
}

/**
 * Whether the desk may act on what its engine says, right now.
 *
 * One question, asked of one source: the `lastSeenAt` the desk itself wrote
 * when an authenticated poll arrived. Not a header, not a field in the
 * proposal, not anything the sender controls.
 *
 * **Fails closed.** Anything it cannot read as a number — absent, null,
 * NaN, Infinity, a string left by a bad migration — is "not connected". A
 * desk that cannot tell when it last heard from its engine has not heard
 * from it, and the safe answer to an unanswerable question about whether to
 * open a position is no.
 *
 * A timestamp far in the *future* is also refused. The desk writes it from
 * its own clock, so one ahead of now by more than a whole freshness window
 * means either a clock that jumped or a value that did not come from where
 * it should have, and neither is evidence of contact.
 *
 * Deliberately expressed through `connectivity`, so there is exactly one
 * definition of what "connected" means and this cannot drift from the state
 * the panel shows the operator.
 */
export function engineFresh(state: DeskEngineState, now: number): boolean {
  return connectivity(state, now) === "connected";
}

/** Why a bound desk is not taking entries right now. */
export function degradedReason(state: DeskEngineState, now: number): DegradedReason {
  switch (connectivity(state, now)) {
    case "never-seen":
      return "engine-never-seen";
    case "stale":
      return "engine-stale";
    case "absent":
      return "engine-absent";
    default:
      // Connected, and nothing proposed. The common case, and the quietest.
      return "no-proposal";
  }
}

export const DEGRADED_TEXT: Record<DegradedReason, string> = {
  "engine-never-seen":
    "This desk is bound to an engine that has never checked in. No new simulated entries will be opened until it does.",
  "engine-stale":
    "The engine has not checked in recently. No new simulated entries will be opened while it is out of contact.",
  "engine-absent":
    "The engine is not checking in. No new simulated entries will be opened until it returns.",
  "no-proposal":
    "The engine is connected and has not proposed a setup. No new simulated entries will be opened until it does.",
};

export const REJECTION_TEXT: Record<DeskRejection, string> = {
  "desk-not-bound": "This desk is not bound to an engine, so engine proposals are not accepted.",
  "engine-not-connected":
    "The engine has not checked in recently enough, so the desk will not open an entry on its say-so.",
  "wrong-desk": "The proposal was addressed to a different desk.",
  duplicate: "This proposal id has already been decided.",
  "idempotency-conflict":
    "This proposal id was already used for a different proposal. Nothing was opened.",
  expired: "The proposal had expired before the desk could act on it.",
  "no-strategy": "No strategy is active, so there is nothing to trade the proposal with.",
  "strategy-retired":
    "The account's strategy type is retired, so it may not open new positions, whoever proposes them.",
  "strategy-not-approved":
    "The account's strategy type has not been approved on the server, so it may not open positions.",
  "symbol-not-in-strategy": "The active strategy does not trade that symbol.",
  "no-eligible-account":
    "The desk's selected account is not eligible for automation, so the proposal has nowhere to go.",
  "account-not-connected": "The selected account is not connected.",
  "strategy-config-blocked":
    "The account's strategy configuration does not permit this entry: its direction, trading " +
    "hours or news blackout refused it.",
  "no-quote": "The desk holds no usable price for that symbol.",
  "stale-quote": "The desk's price for that symbol is too old to open against.",
  "price-not-reached":
    "The market is not at the proposal's limit or stop price, and the desk holds no resting orders.",
  "untradeable-quote": "The venue reports that symbol as not tradeable right now.",
  "stop-on-wrong-side": "The stop is on the wrong side of the entry the desk resolved.",
  "invalid-take-profit": "A take-profit is on the wrong side of the entry the desk resolved.",
  "risk-blocked": "An existing risk limit refused the entry.",
  "limit-halt": "A circuit breaker has halted new entries on this account.",
  "automation-not-permitted":
    "This account is not permitted to be automated. The provider's terms, the account's " +
    "eligibility record, or its restriction evidence refused it. This is a permission to " +
    "obtain, not a limit to raise.",
  "unsafe-risk-config":
    "The effective risk configuration could not be resolved safely, so the desk has no " +
    "trustworthy limits to open against.",
  "account-valuation-frozen":
    "Risk admission is unavailable on the account because its valuation is not current.",
  "bot-not-running": "The bot is not running, so the desk is not opening entries.",
};

export { QUOTE_STALE_MS };

export interface EntryPrice {
  fill: Fill;
  quote: ExecutableQuote;
  source: EntrySource;
}

export type PriceResolution = EntryPrice | { rejection: DeskRejection; control?: string };

const QUOTE_REJECTION: Partial<Record<QuoteProblem, DeskRejection>> = {
  "quote-stale": "stale-quote",
  "quote-untradeable": "untradeable-quote",
};

/**
 * The price an entry opens at, and an honest record of where it came from.
 *
 * Every entry is priced off the desk's own quote, whatever the proposal says:
 * the ask for a long and the bid for a short, with the assumed slippage. No
 * current two-sided quote, no entry.
 *
 * A limit or stop proposal's price is a condition on that quote, not a price
 * to be filled at. The desk holds no resting orders for an engine, so one the
 * market has not reached is refused rather than filled where nobody traded.
 *
 * When the desk has no broker feed it models prices rather than reading them.
 * It opens around the modelled mid and records `sim-mid`, so a price the desk
 * invented can never be mistaken for one a venue published. A desk whose feed
 * is *failing* is different: it has no price, and says so.
 */
export function resolveEntryPrice(
  data: DeskData,
  proposal: Proposal,
  now: number,
): PriceResolution {
  if (data.feed.status === "stale") return { rejection: "no-quote", control: "market-data-unavailable" };
  const refused = data.feed.status === "live" ? data.feed.problems?.[proposal.symbol] : undefined;
  if (refused) return { rejection: "no-quote", control: refused };

  const quote = bookFor(data)[proposal.symbol];
  const problem = quoteProblem(quote, now);
  if (problem) return { rejection: QUOTE_REJECTION[problem] ?? "no-quote", control: problem };

  const long = proposal.direction === "long";
  const source: EntrySource =
    quote.basis === "modelled" ? "sim-mid" : long ? "quote-ask" : "quote-bid";
  if (proposal.entryType === "market") {
    return { fill: marketFill(proposal.symbol, quote, long, true, PAPER_EXECUTION), quote, source };
  }

  const named = proposal.entryPrice;
  if (named === null || !Number.isFinite(named) || named <= 0) return { rejection: "no-quote" };
  const offered = quote[sideOf(long, true)];
  // A long limit waits for the ask to fall to it; a long stop for it to rise.
  const wantsBelow = (proposal.entryType === "limit") === long;
  if (wantsBelow ? offered > named : offered < named) return { rejection: "price-not-reached" };

  const fill = marketFill(
    proposal.symbol, quote, long, true, PAPER_EXECUTION,
    proposal.entryType === "stop" ? named : null,
  );
  if (proposal.entryType === "limit") {
    // A limit is never filled worse than its own price, slippage included.
    fill.level = named;
    fill.price = long ? Math.min(fill.price, named) : Math.max(fill.price, named);
    // What was charged, which the cap may have cut.
    fill.slippagePoints = Number((Math.abs(fill.price - offered) / pointSize(proposal.symbol)).toFixed(1));
  }
  return { fill, quote, source };
}

/**
 * The proposal's take-profit ladder, or the desk's own where it named none.
 *
 * Shares are split evenly with the remainder on the last target, so a ladder
 * closes the position exactly once however many rungs it has.
 */
export function targetsFromProposal(
  proposal: Proposal,
  entry: number,
  pipSize: number,
  rules: Parameters<typeof targetsFor>[0],
): TakeProfitTarget[] | { rejection: DeskRejection } {
  const long = proposal.direction === "long";
  if (proposal.takeProfits.length === 0) return targetsFor(rules, entry, pipSize, long);

  for (const tp of proposal.takeProfits) {
    if (!Number.isFinite(tp) || tp <= 0) return { rejection: "invalid-take-profit" };
    if (long && tp <= entry) return { rejection: "invalid-take-profit" };
    if (!long && tp >= entry) return { rejection: "invalid-take-profit" };
  }

  const count = proposal.takeProfits.length;
  const share = Math.floor(100 / count);
  return proposal.takeProfits.map((price, i) => ({
    label: `TP${i + 1}`,
    price: Number(price.toFixed(6)),
    closePercent: i === count - 1 ? 100 - share * (count - 1) : share,
    hit: false,
  }));
}

export interface AdmissionResult {
  positions: SimulatedPosition[];
  record: ProposalRecord;
}

export interface AdmitInput {
  data: DeskData;
  proposal: Proposal;
  /** The desk's own id, from Durable Object storage. Not the proposal's claim. */
  deskId: string | null;
  prices: PriceMap;
  spreads: Readonly<Record<string, number>>;
  receivedAt: number;
  now: number;
  /** The calendar the desk itself loaded. Nothing in the proposal reaches it. */
  news?: NewsInput;
}

const rejected = (
  proposal: Proposal,
  receivedAt: number,
  reason: DeskRejection,
  control?: string,
): AdmissionResult => ({
  positions: [],
  record: {
    proposalId: proposal.proposalId,
    symbol: proposal.symbol,
    direction: proposal.direction,
    entryType: proposal.entryType,
    strategyId: proposal.strategyId,
    regime: proposal.regime,
    setupScore: proposal.setupScore,
    createdAt: proposal.createdAt,
    expiresAt: proposal.expiresAt,
    receivedAt,
    outcome: {
      kind: "rejected",
      reason,
      detail: REJECTION_TEXT[reason],
      // Only where it says something the reason does not. An undefined key
      // would otherwise appear on every rejected record in storage.
      ...(control ? { control } : {}),
    },
  },
});

/**
 * Decides one proposal, in order, refusing at the first thing that is wrong.
 *
 * The order is not arbitrary. The cheap, desk-level facts come first — is this
 * desk even bound, is this proposal ours, have we seen it before, has it
 * expired — so that a flood of stale or duplicated proposals costs a few
 * comparisons rather than a full risk resolution. The expensive checks, which
 * resolve rules and compute metrics, run only for a proposal that has earned
 * them.
 */
export function admitProposal(input: AdmitInput): AdmissionResult {
  const { data, proposal, deskId, prices, spreads, receivedAt, now } = input;
  const state = engineState(data);
  const no = (reason: DeskRejection, control?: string) =>
    rejected(proposal, receivedAt, reason, control);

  if (!state.bound) return no("desk-not-bound");
  if (deskId !== null && proposal.deskId !== deskId) return no("wrong-desk");
  // Deduplication is NOT decided here any more. It is a durable, atomic claim
  // taken in the Durable Object before this function is ever called, because a
  // check made here and a write made later are separated by an await — and
  // that gap is wide enough for a concurrent copy of the same proposal to slip
  // through. See `src/lib/desk/ledger.ts`.
  if (proposal.expiresAt <= now) return no("expired");
  if (data.botState !== "Running") return no("bot-not-running");

  /**
   * The engine has to be *here* for its opinion to count.
   *
   * This is the gate Master 03.3 added, and the position it sits in is the
   * point. Before it: facts about this proposal and this desk. After it:
   * accounts, prices, risk — the expensive work, and the only work that can
   * end in a position. Nothing downstream can open anything without passing
   * through this line.
   *
   * It is checked **here**, inside the Durable Object, rather than in the
   * route that received the request, because the route is one caller and
   * this function is the authority. A check in the route is a check that
   * holds until somebody adds a second caller.
   *
   * Existing positions are untouched by this. The tick that marks, trails
   * and closes them does not come through here, and an engine going quiet
   * must never strand an open book — see the entries branch in `reduce.ts`,
   * which keeps running for a bound desk whatever its engine is doing.
   */
  if (!engineFresh(state, now)) {
    return no("engine-not-connected", connectivity(state, now));
  }

  /**
   * Where this proposal may land. (Master 04F §4, Phase A4.)
   *
   * Resolved entirely from stored desk state: the accounts whose own loop is
   * running, each with a usable route out of the assignment model. The
   * proposal contributes nothing to this. It carries `strategyId`, which is
   * the *engine's* label for its own strategy — `"test-harness"`,
   * `"engine-strat"` — and has never been a desk strategy id, so it could
   * not be a routing key even if the brief permitted one; and it carries no
   * `accountId` at all, which Master 04B §5.5 forbids adding.
   *
   * Before A4 this resolved to `selectedAccountId`, the account the operator
   * happened to have open on screen. The set is now the operator's stored
   * configuration instead, which is both what A4 §3 requires and the
   * stronger property: a desk nobody is looking at routes the same way.
   */
  const targets: AccountRoute[] = [];
  for (const { account, loop } of accountLoops(data)) {
    if (!loopRunning(loop)) continue;
    const route = primaryRoute(data, account.id);
    if (route) targets.push(route);
  }

  if (targets.length === 0) return no("no-eligible-account");

  /**
   * One independent decision per account, each through the whole gate.
   *
   * Not one decision fanned out: Master 04B §3.3 is explicit that resolving
   * to several accounts means *"several independent decisions, each through
   * the full gate with its own limits"*, and the correlated-risk warning
   * `admit.ts` has always carried stands. Each account resolves its own
   * rules, its own metrics, its own cooldowns and its own eligibility.
   *
   * Positions accumulate as the loop runs, so a desk-wide exposure cap sees
   * what the accounts before it in the order just opened. The order is the
   * desk's own stored account order, so this is deterministic.
   */
  const held = withFrozen(data, now);
  const perAccount: ProposalAccountOutcome[] = [];
  const opened: SimulatedPosition[] = [];

  for (const route of targets) {
    const ctx = {
      accounts: data.accounts,
      // This route's own strategy, with this route's own configuration and
      // `accountIds` narrowed to this one account. The gate's eligibility
      // predicate therefore has no other account it could reach.
      strategies: [effectiveStrategy(route)],
      positions: [...opened, ...held],
      closedTrades: data.closedTrades,
      defaults: data.defaults,
      overrides: data.overrides,
      prices,
      spreads,
      activeStrategyId: route.strategy.id,
      selectedAccountId: route.accountId,
      now,
      providers: data.providers,
      /**
       * The desk's own owner, not anything the proposal said.
       *
       * `deskId` arrives from the Durable Object, which read it from its own
       * storage — written once from the authenticated session that created
       * the desk. The proposal's `deskId` field was already checked against
       * this one above and is not used here; an engine that renamed itself
       * the operator would still be refused, because this value never came
       * from the engine at all.
       */
      operatorId: deskId,
    };

    const decided = admitOnRoute(ctx, data, route, proposal, now, input.news);
    perAccount.push({
      accountId: route.accountId,
      outcome: decided.outcome,
      ...(decided.news ? { news: decided.news } : {}),
    });
    if (decided.outcome.kind === "accepted") opened.push(...decided.positions);
  }

  return rollup(proposal, receivedAt, perAccount, opened);
}

/**
 * The book, with every position that cannot be priced *now* flagged.
 *
 * The stored flag is as old as the last tick, and a proposal or an operator's
 * edit can land after a quote has aged out. Judged from the desk's own quotes,
 * for this decision only: nothing here is stored.
 */
export function withFrozen(data: DeskData, now: number): SimulatedPosition[] {
  const book = bookFor(data);
  return data.positions.map((p) => {
    const reason = p.unmanaged ? null : positionProblem(p, book[p.symbol], now);
    return reason ? { ...p, unmanaged: { reason, since: p.markedAt ?? now, told: false } } : p;
  });
}

interface RouteDecision {
  outcome: ProposalOutcome;
  positions: SimulatedPosition[];
  news?: NewsDetails;
}

/** One account's whole decision: the gate, the price, the risk, the sizing. */
function admitOnRoute(
  ctx: AdmissionContext,
  data: DeskData,
  route: AccountRoute,
  proposal: Proposal,
  now: number,
  newsInput: NewsInput | undefined,
): RouteDecision {
  let news: NewsDetails | undefined;
  const refuse = (reason: DeskRejection, control?: string): RouteDecision => ({
    positions: [],
    news,
    outcome: {
      kind: "rejected",
      reason,
      detail: REJECTION_TEXT[reason],
      ...(control ? { control } : {}),
    },
  });

  // No fallback account. `effectiveStrategy` has already narrowed this
  // route's `accountIds` to one entry, so the flag and the data now say the
  // same thing in two independent ways.
  const gate = accountGate(ctx, { allowAnyEligibleAccount: false });
  if (gate.kind === "halt") return refuse("limit-halt");
  if (gate.kind === "blocked") {
    if (gate.reason === "no-strategy") return refuse("no-strategy");
    if (gate.reason === "strategy-retired" || gate.reason === "strategy-not-approved") {
      return refuse(gate.reason);
    }
    if (gate.reason === "no-eligible-account") return refuse("no-eligible-account");
    if (gate.reason === "account-not-connected") return refuse("account-not-connected");
    // Named rather than folded into `risk-blocked`: these are not limits an
    // operator can raise, and saying "risk" would send them to the wrong
    // screen entirely.
    if (gate.reason === "automation-not-permitted") {
      return refuse("automation-not-permitted", gate.refusal ?? gate.reason);
    }
    if (gate.reason === "unsafe-risk-config") return refuse("unsafe-risk-config", gate.reason);
    if (gate.frozen) return refuse("account-valuation-frozen", gate.frozen.symbols.join(", "));
    return refuse("risk-blocked", gate.reason);
  }

  // The symbols of *this assignment's* configuration, not the parent
  // strategy's. Two accounts running the same strategy with different symbol
  // lists each answer for themselves.
  if (!gate.strategy.symbols.includes(proposal.symbol)) return refuse("symbol-not-in-strategy");

  /**
   * The rest of what the operator set for this account that needs no market
   * reading: direction, sessions and custom window.
   * (Master 04G.) They are limits on the account, not opinions about a setup,
   * so an engine's proposal is held to them exactly as the built-in
   * strategies are. The trend and volatility filters are not applied here:
   * they qualify the built-in strategies' own signals.
   */
  const notPermitted =
    permittedNow(gate.strategy, now) ??
    (sideAllowed(gate.strategy.direction, proposal.direction) ? null : "direction-not-allowed");
  if (notPermitted) return refuse("strategy-config-blocked", notPermitted);

  // The same question the built-in strategies are asked, of the same calendar.
  const guard = newsGuard(gate.strategy.newsBlackout, newsInput, proposal.symbol, now);
  news = {
    strategyId: gate.strategy.id,
    assignmentId: route.assignment?.id ?? null,
    configFingerprint: route.assignment?.configFingerprint ?? null,
    newsBlackout: gate.strategy.newsBlackout,
    ...guard.details,
  };
  if (guard.reason) return refuse("strategy-config-blocked", guard.reason);

  const resolved = resolveEntryPrice(data, proposal, now);
  if ("rejection" in resolved) return refuse(resolved.rejection, resolved.control);

  const sym = symbolGate(ctx, gate, proposal.symbol);
  if (sym.kind === "blocked") {
    if (sym.reason === "symbol-not-priced") return refuse("no-quote", sym.reason);
    if (sym.reason === "unsafe-risk-config") return refuse("unsafe-risk-config", sym.reason);
    return refuse("risk-blocked", sym.reason);
  }

  const long = proposal.direction === "long";
  const entry = resolved.fill.price;

  // Re-checked against the price the desk resolved, not the one the proposal
  // carried. For a market order those are different numbers, and the schema
  // check at the edge could only ever test the proposal against itself.
  if (long && proposal.stopLoss >= entry) return refuse("stop-on-wrong-side");
  if (!long && proposal.stopLoss <= entry) return refuse("stop-on-wrong-side");

  const meta = symbolMeta(proposal.symbol);
  const targets = targetsFromProposal(proposal, entry, meta.pipSize, sym.symbolRules);
  if ("rejection" in targets) return refuse(targets.rejection);

  const origin: PositionOrigin = {
    kind: "engine-proposal",
    proposalId: proposal.proposalId,
    engineStrategyId: proposal.strategyId,
    regime: proposal.regime,
    setupScore: proposal.setupScore,
    proposedAt: proposal.createdAt,
    entrySource: resolved.source,
  };

  const positions = buildPositions({
    account: gate.account,
    strategy: gate.strategy,
    rules: gate.rules,
    symbol: proposal.symbol,
    long,
    fill: resolved.fill,
    quote: resolved.quote,
    stop: Number(proposal.stopLoss.toFixed(6)),
    takeProfits: targets,
    lots: sym.lots,
    spread: sym.spread,
    pipSize: meta.pipSize,
    now,
    origin,
    // Two proposals admitted in the same millisecond would otherwise collide
    // on id. The proposal id is unique by contract, so a slice of it is too.
    // The account id joins it because one proposal can now open on several
    // accounts in the same millisecond, which would collide on the slice
    // alone.
    idSuffix: `${proposal.proposalId.slice(0, 8)}-${route.accountId}`,
  });

  return {
    positions,
    news,
    outcome: {
      kind: "accepted",
      positionIds: positions.map((p) => p.id),
      entryPrice: entry,
      entrySource: resolved.source,
    },
  };
}

/**
 * Fold the per-account decisions into the one record the engine receives.
 *
 * Accepted if any account accepted, carrying every position opened and the
 * entry price of the first acceptance. Otherwise the **first** refusal in
 * the desk's own account order — deterministic, and the one an operator
 * reading a single-account desk would expect, because on such a desk it is
 * the only one.
 */
function rollup(
  proposal: Proposal,
  receivedAt: number,
  perAccount: ProposalAccountOutcome[],
  positions: SimulatedPosition[],
): AdmissionResult {
  const accepted = perAccount.filter((a) => a.outcome.kind === "accepted");
  const head = accepted[0]?.outcome ?? perAccount[0].outcome;

  const outcome: ProposalOutcome =
    head.kind === "accepted"
      ? {
          kind: "accepted",
          positionIds: positions.map((p) => p.id),
          entryPrice: head.entryPrice,
          entrySource: head.entrySource,
        }
      : head;

  return {
    positions,
    record: {
      proposalId: proposal.proposalId,
      symbol: proposal.symbol,
      direction: proposal.direction,
      entryType: proposal.entryType,
      strategyId: proposal.strategyId,
      regime: proposal.regime,
      setupScore: proposal.setupScore,
      createdAt: proposal.createdAt,
      expiresAt: proposal.expiresAt,
      receivedAt,
      outcome,
      accounts: perAccount,
    },
  };
}

