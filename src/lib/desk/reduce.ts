import type {
  AutomationEligibility,
  BrokerAccount,
  ClosedTrade,
  JournalEvent,
  JournalEventType,
  RestrictionEvidence,
  Severity,
  SimulatedPosition,
  Timeframe,
} from "../types";
import type { FeedStatus, QuoteFailureKind, QuoteProblem, QuoteSnapshot } from "../quotes/types";
import {
  DEFAULT_RULES,
  SEED_ACCOUNTS,
  SEED_NOW_MS,
  SEED_OVERRIDES,
  SEED_STRATEGIES,
} from "../mock/seed";
import { SYMBOLS, symbolMeta } from "../mock/symbols";
import { SEED_PROVIDERS } from "../compliance/providers";
import {
  canonicalizeConfig,
  cloneConfig,
  type AssignmentBlock,
  type StrategyAssignment,
} from "../strategy/assignment";
import { applyDuplicateBlocks, withDerivedAccountIds } from "../strategy/assignments-view";
import { effectiveStrategy, primaryRoute } from "./account-routing";
import {
  accountLoops,
  freshLoop,
  haltLoop,
  loopFor,
  loopRunning,
  rollupBotState,
  setAllLoops,
  syncAssignmentIds,
  syncLoops,
  withLoop,
} from "./loops";
import { MIN_POSITION_LOTS, positionSizeProblem, stopLossProblem } from "./position-size";
import { SCHEMA_VERSION } from "./migrate";
import { SEED_RULES } from "../compliance/rules";
import { resolveRules, scopeKey } from "../risk/resolve";
import {
  closeAtMarket,
  exitDetails,
  positionProblem,
  runEngine,
  type PriceMap,
  type SimEvent,
} from "../sim/engine";
import { bookFor, fillDetails, fromFeed, mid, quoteProblem, sideOf, spreadPoints } from "../sim/execution";
import { frozenDetails, frozenValuation, UNMANAGED_NOTICE_MS } from "../valuation";
import { closedPeak, trackEquity, unrealizedPnl } from "../metrics";
import { ordersPerSetup, riskPerOrder } from "../sim/admit";
import { describeEntryBlock, generateSignals } from "../sim/signals";
import {
  decisionDetails,
  journalKey,
  refusalText,
  type EntryDecision,
  type RecordedDecision,
} from "../strategy/decision";
import { candleKey, type CandleBook } from "../strategy/market-data";
import { pendingRefusal } from "../strategy/entry-policy";
import { ACTIVE_PARAMETERS, type StrategyParameters } from "../strategy/parameters";
import { permittedNow } from "../strategy/sessions";
import {
  INITIAL_ENGINE_STATE,
  type ProposalAccountOutcome,
  type ProposalOutcome,
  type ProposalRecord,
} from "../engine/types";
import {
  DEGRADED_TEXT,
  admitProposal,
  degradedReason,
  engineState,
  withEngine,
  withFrozen,
} from "./engine";
import type {
  CommandContext,
  CommandResult,
  DeskCommand,
  DeskData,
  FeedState,
} from "./types";

/**
 * The desk's rules, written once and run in two places.
 *
 * Every function here is pure: state in, state out, no clock of its own and no
 * storage. The Durable Object calls them to move the real desk forward; the
 * browser calls the same ones to show the result of a click before the round
 * trip lands. That symmetry is the point — the previous design had the logic
 * inside a zustand store, which meant the only way to run it on a server was
 * to write it a second time.
 *
 * `now` is always passed in rather than read, which is also what makes the
 * whole thing testable without faking a clock.
 */

export const INITIAL_FEED: FeedState = {
  status: "simulated",
  source: null,
  fetchedAt: null,
  unsupported: [],
  quotes: {},
  failure: null,
};

/** How old a quote may be before the desk stops calling the feed live. */
export const FEED_STALE_MS = 20_000;

/** The journal keeps this many events. Older ones fall off the end. */
export const JOURNAL_LIMIT = 400;

/**
 * How many accounts may generate entries in one tick. (Master 04F §4.)
 *
 * A4 forbids unbounded work per alarm, and nothing caps how many accounts an
 * operator adds. Accounts beyond this many are taken on the next tick, in
 * round-robin, so every account gets its own processing opportunity and a
 * large desk costs the same per tick as a small one.
 *
 * Eight at 2.5 seconds gives a forty-account desk a turn every 12.5 seconds,
 * which is well inside the cooldowns and frequency limits entries are gated
 * by anyway. Position management is not windowed — see the entries branch in
 * `advance`, which explains why a delayed stop would not be acceptable while
 * a delayed entry is.
 */
export const ENTRY_ACCOUNTS_PER_TICK = 8;

let idCounter = 0;

export function newId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

export function makeEvent(
  type: JournalEventType,
  severity: Severity,
  message: string,
  details: JournalEvent["details"],
  accountId: string | null,
  symbol: string | null,
  compliance?: JournalEvent["compliance"],
): JournalEvent {
  return {
    id: newId("jr"),
    timestamp: new Date().toISOString(),
    accountId,
    symbol,
    type,
    severity,
    message,
    details,
    compliance,
  };
}

/**
 * The desk a new operator gets: the default risk rule set, the compliance
 * rules, and nothing invented. No accounts, no strategies, no trades.
 */
export function seedDeskData(): DeskData {
  return {
    accounts: [...SEED_ACCOUNTS],
    strategies: [...SEED_STRATEGIES],
    defaults: DEFAULT_RULES,
    overrides: SEED_OVERRIDES,
    positions: [],
    closedTrades: [],
    alerts: [],
    rules: SEED_RULES,
    providers: SEED_PROVIDERS,
    botState: "Paused",
    // Empty string is this state's "nothing selected", the same value
    // removeAccount falls back to when the last account goes. The desk ships
    // with no accounts and no strategies, so that is where it starts.
    activeStrategyId: SEED_STRATEGIES[0]?.id ?? "",
    selectedAccountId: SEED_ACCOUNTS[0]?.id ?? "",
    simPrices: Object.fromEntries(SYMBOLS.map((s) => [s.canonical, s.basePrice])),
    lastHeartbeat: SEED_NOW_MS,
    feed: INITIAL_FEED,
    dataEpoch: SEED_NOW_MS,
    loggedBreaches: [],
    engine: INITIAL_ENGINE_STATE,
    /**
     * A fresh desk is born at the current schema. (Phase A4.)
     *
     * Stamped rather than left absent so a new desk is never mistaken for a
     * v1 blob and run through a migration it does not need. `migrate` is a
     * no-op when `from === to`, so nothing would break — but a desk that
     * says what shape it is in is the point of the field.
     */
    schemaVersion: SCHEMA_VERSION,
    accountLoops: Object.fromEntries(
      SEED_ACCOUNTS.map((a) => [a.id, freshLoop(a, SEED_NOW_MS)]),
    ),
  };
}

/**
 * What the desk can price right now, without moving anything.
 *
 * `advance` walks the modelled prices forward as part of a tick; this reads
 * the current ones. A proposal arriving between ticks must be admitted against
 * the prices the desk already holds, not against a fresh random walk that only
 * happened because a proposal arrived.
 */
export function pricesFor(data: DeskData): {
  prices: PriceMap;
  spreads: Record<string, number>;
} {
  const spreads: Record<string, number> = {};
  const prices: Record<string, number> = {};
  for (const [symbol, q] of Object.entries(bookFor(data))) {
    if (q.basis === "modelled") {
      prices[symbol] = data.simPrices[symbol];
      spreads[symbol] = symbolMeta(symbol).typicalSpreadPoints;
      continue;
    }
    prices[symbol] = mid(q);
    // The feed's own figure and the two sides should agree. If not, the wider;
    // with no figure, none.
    const sent = data.feed.quotes[symbol].spread;
    if (Number.isFinite(sent)) spreads[symbol] = spreadPoints(symbol, 0, Math.max(sent, q.ask - q.bid));
  }
  return { prices, spreads };
}

const none = (data: DeskData): CommandResult => ({ data, events: [] });

/** The most specific account of why a symbol has no usable price. */
function unpricedReason(
  feed: DeskData["feed"],
  symbol: string,
  problem: QuoteProblem,
): QuoteProblem | "market-data-unavailable" {
  if (feed.status === "stale") return "market-data-unavailable";
  return (feed.status === "live" ? feed.problems?.[symbol] : undefined) ?? problem;
}

/**
 * Closes one position, or `lots` of it, on the desk's current quote, or says why it cannot be.
 *
 * With no price anyone is offering there is nothing to close at, so the
 * position stays open rather than closing at the last number on screen.
 */
function closeOut(data: DeskData, p: SimulatedPosition, now: number, lots = p.lots) {
  const quote = bookFor(data)[p.symbol];
  const problem = positionProblem(p, quote, now);
  if (problem) {
    return { reason: unpricedReason(data.feed, p.symbol, problem) };
  }
  return closeAtMarket(p, quote, "Manual close", now, newId("ct"), undefined, lots);
}

/**
 * Closes the part of an open position a smaller size gives up, or says why not.
 *
 * The part closes like any other: at the bid or the ask, with slippage, or not
 * at all when there is no price. Lots go in hundredths, so a part that is not a
 * whole number of them could not be recorded as what it was.
 */
function reduceTo(data: DeskData, p: SimulatedPosition, lots: number, now: number) {
  const part = Number((p.lots - lots).toFixed(8));
  const refuse = (reason: string, why: string) => ({
    refused: makeEvent(
      "position.size-rejected",
      "warning",
      `The size of simulated ticket ${p.ticket} on ${p.symbol} was not reduced: ${why}.`,
      { ticket: p.ticket, reason, simulated: true },
      p.accountId,
      p.symbol,
    ),
  });
  if (Math.abs(part * 100 - Math.round(part * 100)) > 1e-6) {
    return refuse("position-size-step", "the part to close must be a whole number of 0.01 lots");
  }
  const out = closeOut(data, p, now, part);
  return "reason" in out ? refuse(out.reason, refusalText(out.reason)) : out;
}

/** Refuses anything that is not a position size, frozen or not, or null. */
function refuseInvalidSize(
  data: DeskData,
  p: SimulatedPosition,
  lots: unknown,
): CommandResult | null {
  const problem = positionSizeProblem(lots);
  if (!problem) return null;
  return {
    data,
    events: [
      makeEvent(
        "position.size-rejected",
        "warning",
        `The size of simulated ticket ${p.ticket} on ${p.symbol} was not changed. A size must be a number of at least ${MIN_POSITION_LOTS} lots.`,
        // The problem and not the value: what was sent can be anything at all.
        {
          ticket: p.ticket,
          reason: "position-size-invalid",
          "condition.problem": problem,
          "condition.minimumLots": MIN_POSITION_LOTS,
          simulated: true,
        },
        p.accountId,
        p.symbol,
      ),
    ],
  };
}

/** What a position loses at its stop, before slippage. Zero once the stop is past its entry. */
function moneyAtRisk(p: SimulatedPosition, stopLoss: number | null, lots: number): number {
  if (stopLoss === null) return Infinity;
  const pips = ((p.entryPrice - stopLoss) / p.pipSize) * (p.direction === "long" ? 1 : -1);
  return Math.max(0, pips) * p.pipValue * lots;
}

/**
 * Drops from an edit whatever would raise the position's risk past what one
 * order may risk now, and says so. A smaller size or a tighter stop always
 * stands. A fixed lot has no risk setting to hold it to.
 */
function withinRisk(
  data: DeskData,
  p: SimulatedPosition,
  patch: { stopLoss?: number | null; lots?: number },
): { patch: typeof patch; events: JournalEvent[] } {
  const account = data.accounts.find((a) => a.id === p.accountId);
  if (!account) return { patch, events: [] };
  const scope = {
    accountId: p.accountId,
    strategyId: p.strategyId,
    accounts: data.accounts,
    strategies: data.strategies,
  };
  const { rules } = resolveRules(data.defaults, data.overrides, { ...scope, symbol: p.symbol });
  const orders = ordersPerSetup(resolveRules(data.defaults, data.overrides, scope).rules);
  const allowed = riskPerOrder(rules, account, orders);
  const { stopLoss = p.stopLoss, lots = p.lots } = patch;
  const now = moneyAtRisk(p, p.stopLoss, p.lots);
  const after = moneyAtRisk(p, stopLoss, lots);
  // Written this way round so an amount that is not a number is refused.
  if (allowed === null || after <= now || after <= allowed + 0.005) return { patch, events: [] };

  const kept = { ...patch };
  const events: JournalEvent[] = [];
  const drop = (field: "lots" | "stopLoss", type: JournalEventType, what: string) => {
    delete kept[field];
    events.push(
      makeEvent(
        type,
        "warning",
        `The ${what} of simulated ticket ${p.ticket} on ${p.symbol} was not changed. It would risk ${after.toFixed(2)} ${account.currency}, and this account allows ${allowed.toFixed(2)} an order.`,
        {
          ticket: p.ticket,
          reason: "risk-above-setting",
          "condition.risk": Number(after.toFixed(2)),
          "condition.allowed": Number(allowed.toFixed(2)),
          simulated: true,
        },
        p.accountId,
        p.symbol,
      ),
    );
  };
  if (lots > p.lots) drop("lots", "position.size-rejected", "size");
  if (moneyAtRisk(p, stopLoss, p.lots) > now) drop("stopLoss", "position.stop-rejected", "stop");
  return { patch: kept, events };
}

/** Refuses a stop that would leave the position unprotected, or null. */
function refuseInvalidStop(p: SimulatedPosition, stop: unknown): JournalEvent | null {
  const problem = stopLossProblem(stop, p);
  if (!problem) return null;
  return makeEvent(
    "position.stop-rejected",
    "warning",
    `The stop of simulated ticket ${p.ticket} on ${p.symbol} was not changed. A stop cannot be removed, and must be a price on the losing side of the market.`,
    { ticket: p.ticket, reason: "stop-loss-invalid", "condition.problem": problem, simulated: true },
    p.accountId,
    p.symbol,
  );
}

/**
 * Refuses more size on an account whose valuation is not current, or null.
 *
 * Any position the account holds counts, not only the one being edited, and
 * each is judged on the desk's own quotes now. `lots` is whatever the client
 * sent, so anything that is not plainly the same size or smaller is refused: a
 * negative size, or text a later edit would compare against, is not a reduction.
 */
function refuseIncrease(
  data: DeskData,
  p: SimulatedPosition,
  lots: unknown,
  now: number,
): CommandResult | null {
  if (typeof lots === "number" && lots >= 0 && lots <= p.lots) return null;
  const frozen = frozenValuation(withFrozen(data, now), p.accountId);
  if (!frozen) return null;

  const symbols = frozen.symbols.join(", ");
  const freeze = `${symbols}@${frozen.since}`;
  if (loopFor(data, p.accountId)?.sizeRefusalTold === freeze) return none(data);
  const label = data.accounts.find((a) => a.id === p.accountId)?.label ?? p.accountId;
  return {
    data: withLoop(data, p.accountId, { sizeRefusalTold: freeze }),
    events: [
      makeEvent(
        "connection.error",
        "warning",
        `The size of simulated ticket ${p.ticket} on ${p.symbol} was not changed. Size increases on ${label} are blocked because the account's valuation is not current: no usable price for ${symbols}. A position that has a price can still be reduced.`,
        {
          ticket: p.ticket,
          reason: "account-valuation-frozen",
          "condition.frozenSymbols": symbols,
          "condition.frozenSince": new Date(frozen.since).toISOString(),
          simulated: true,
        },
        p.accountId,
        p.symbol,
      ),
    ],
  };
}

/* ------------------------------------------------ restriction evidence */

/**
 * Server-side attribution for restriction evidence.
 *
 * Master 04C.2 validated a client-supplied `verifiedBy` against the desk
 * owner, which was sound as far as it went: only the owner can command their
 * own desk, so a matching value was accurate. It still recorded what the
 * client *said* rather than what the server *saw*, and those are different
 * claims to make in a compliance record.
 *
 * Here the server does the saying. `verifiedBy` is overwritten with the
 * authenticated operator, `recordedAt` and any invalidation are stamped from
 * the server clock, and a record the server cannot attribute is refused
 * outright rather than stored unattributed.
 *
 * What is NOT touched is `verifiedAt`. That is the operator's claim about
 * when they checked with the provider — a real-world act the server did not
 * witness and must not invent. Overwriting it with the current time would
 * manufacture evidence of a check that may never have happened.
 */

type EvidenceOutcome =
  | { ok: true; eligibility: AutomationEligibility | undefined; events: JournalEvent[] }
  | { ok: false; events: JournalEvent[] };

/** Same restriction, same provider, same account, same broker account. */
const sameSubject = (a: RestrictionEvidence, b: RestrictionEvidence): boolean =>
  a.key === b.key &&
  a.providerId === b.providerId &&
  a.accountId === b.accountId &&
  a.brokerAccountId === b.brokerAccountId;

/** Unchanged in every way the operator controls. */
const sameClaim = (a: RestrictionEvidence, b: RestrictionEvidence): boolean =>
  sameSubject(a, b) &&
  a.evidenceRef === b.evidenceRef &&
  a.verifiedAt === b.verifiedAt &&
  (a.expiresAt ?? null) === (b.expiresAt ?? null);

const evidenceEvent = (
  type: JournalEventType,
  severity: Severity,
  message: string,
  record: RestrictionEvidence,
  accountId: string,
  extra: JournalEvent["details"] = {},
): JournalEvent =>
  makeEvent(
    type,
    severity,
    message,
    {
      restriction: record.key,
      providerId: record.providerId,
      brokerAccountId: record.brokerAccountId,
      evidenceRef: record.evidenceRef,
      verifiedAt: record.verifiedAt,
      ...extra,
    },
    accountId,
    null,
    { providerId: record.providerId, phase: null, status: null, ruleKey: record.key },
  );

function attributeEvidence(
  incoming: BrokerAccount,
  prior: BrokerAccount | undefined,
  ctx: CommandContext,
): EvidenceOutcome {
  const submitted = incoming.automationEligibility?.verifiedRestrictions;
  const existing = prior?.automationEligibility?.verifiedRestrictions ?? [];
  const stampedAt = new Date(ctx.now).toISOString();
  const events: JournalEvent[] = [];

  const touchesEvidence =
    (Array.isArray(submitted) && submitted.length > 0) || existing.length > 0;

  // Fail closed. An evidence write the server cannot attribute is refused,
  // not stored anonymously.
  if (touchesEvidence && ctx.operatorId === null) {
    events.push(
      makeEvent(
        "compliance.evidence-rejected",
        "error",
        "Evidence was submitted without an authenticated operator, and was refused.",
        { accountId: incoming.id, submitted: Array.isArray(submitted) ? submitted.length : 0 },
        incoming.id,
        null,
      ),
    );
    return { ok: false, events };
  }

  if (!Array.isArray(submitted)) {
    // No evidence list on the incoming account. If the stored account had
    // one, this removes it — permitted, but never silent.
    existing.forEach((record) =>
      events.push(
        evidenceEvent(
          "compliance.evidence-invalidated",
          "warning",
          `Evidence for "${record.key}" was removed from the account record.`,
          record,
          incoming.id,
          { removedBy: ctx.operatorId, removedAt: stampedAt },
        ),
      ),
    );
    return { ok: true, eligibility: incoming.automationEligibility, events };
  }

  const operatorId = ctx.operatorId as string;

  // Contradictory input is rejected rather than quietly overwritten, so an
  // operator who believes they are recording someone else's verification is
  // told no instead of having their meaning changed.
  const impostor = submitted.find(
    (r) =>
      r !== null &&
      typeof r === "object" &&
      typeof r.verifiedBy === "string" &&
      r.verifiedBy.trim() !== "" &&
      r.verifiedBy !== operatorId,
  );
  if (impostor) {
    events.push(
      evidenceEvent(
        "compliance.evidence-rejected",
        "error",
        `Evidence for "${impostor.key}" named a different verifier than the operator ` +
          "submitting it, and was refused.",
        impostor,
        incoming.id,
        { claimedVerifier: impostor.verifiedBy, authenticatedOperator: operatorId },
      ),
    );
    return { ok: false, events };
  }

  const stamped = submitted.map((record) => {
    const previous = existing.find((e) => sameSubject(e, record));
    const unchanged = previous ? sameClaim(previous, record) : false;

    const next: RestrictionEvidence = {
      ...record,
      // Always the authenticated operator, whatever arrived.
      verifiedBy: operatorId,
      recordedAt: unchanged ? (previous?.recordedAt ?? stampedAt) : stampedAt,
    };

    if (!unchanged && previous && previous.evidenceRef !== record.evidenceRef) {
      next.supersedes = record.supersedes ?? previous.evidenceRef;
    }

    const newlyInvalidated =
      next.invalidatedAt !== undefined &&
      next.invalidatedAt !== null &&
      (previous?.invalidatedAt ?? null) === null;
    if (newlyInvalidated) {
      next.invalidatedAt = stampedAt;
      next.invalidatedBy = operatorId;
      events.push(
        evidenceEvent(
          "compliance.evidence-invalidated",
          "warning",
          `Evidence for "${next.key}" was withdrawn.`,
          next,
          incoming.id,
          { invalidatedBy: operatorId, invalidatedAt: stampedAt },
        ),
      );
    } else if (!previous) {
      events.push(
        evidenceEvent(
          "compliance.evidence-recorded",
          "info",
          `Evidence for "${next.key}" was recorded.`,
          next,
          incoming.id,
          { verifiedBy: operatorId, recordedAt: next.recordedAt ?? stampedAt },
        ),
      );
    } else if (!unchanged) {
      events.push(
        evidenceEvent(
          "compliance.evidence-replaced",
          "info",
          `Evidence for "${next.key}" was replaced.`,
          next,
          incoming.id,
          {
            verifiedBy: operatorId,
            recordedAt: next.recordedAt ?? stampedAt,
            supersedes: next.supersedes ?? null,
          },
        ),
      );
    }

    return next;
  });

  // Anything the stored account held that is simply gone from the submission.
  existing.forEach((record) => {
    if (!stamped.some((r) => sameSubject(r, record))) {
      events.push(
        evidenceEvent(
          "compliance.evidence-invalidated",
          "warning",
          `Evidence for "${record.key}" was removed from the account record.`,
          record,
          incoming.id,
          { removedBy: operatorId, removedAt: stampedAt },
        ),
      );
    }
  });

  const eligibility = incoming.automationEligibility
    ? { ...incoming.automationEligibility, verifiedRestrictions: stamped }
    : undefined;

  return { ok: true, eligibility, events };
}

/**
 * Applies one operator command.
 *
 * Commands that only move a selection or a preference are not here — those
 * never left the browser. What is here is everything that changes what the bot
 * would do if nobody were watching.
 */
/**
 * Store a new assignment list, then bring everything derived from it up to
 * date in the same step.
 *
 * Two derived things, and both have to move together or the desk is briefly
 * inconsistent: the same-provider duplicate blocks, and the compatibility
 * `accountIds` on every strategy. Duplicates are recomputed first, because a
 * newly-blocked assignment must drop out of the derived view immediately
 * rather than one command later.
 */
function withAssignments(
  data: DeskData,
  assignments: StrategyAssignment[],
  now: number,
): DeskData {
  const flagged = applyDuplicateBlocks(assignments, data.accounts, data.providers, now);
  const viewed: DeskData = {
    ...data,
    assignments: flagged,
    strategies: withDerivedAccountIds(data.strategies, flagged),
  };
  /**
   * The loop map follows the accounts and the assignments. (Phase A4.)
   *
   * Funnelled through here rather than repeated per command because every
   * path that can change either of those already comes through this
   * function: the two account commands, because duplicate blocks depend on
   * which provider an account belongs to, and the three assignment commands
   * for the obvious reason. A new account gains a paused loop, a removed one
   * loses its loop entirely — which is what stops a re-added account from
   * inheriting the state of the account that used to hold its id.
   */
  return syncAssignmentIds(syncLoops(viewed, now), flagged);
}

export function applyCommand(
  data: DeskData,
  command: DeskCommand,
  ctx: CommandContext,
): CommandResult {
  switch (command.type) {
    case "upsertAccount": {
      const { account } = command;
      const prior = data.accounts.find((a) => a.id === account.id);

      // Evidence is attributed by the server or not stored at all.
      const attributed = attributeEvidence(account, prior, ctx);
      if (!attributed.ok) {
        // The whole command is refused. Applying the rest of it would store an
        // account whose evidence the operator believes they just changed.
        return { data, events: attributed.events };
      }

      const stored: BrokerAccount = { ...account };
      if (attributed.eligibility === undefined) {
        delete stored.automationEligibility;
      } else {
        stored.automationEligibility = attributed.eligibility;
      }

      // The peak is the desk's own record, and so is equity while anything is
      // open. Money the operator adds or takes out is not a result, so the peak
      // moves with the balance and the fall below it stays what it was.
      delete stored.equityHistory;
      if (prior) {
        stored.equity = equityOf(stored.id, stored.balance, data.positions);
        if (prior.equityHistory) {
          const { peak } = prior.equityHistory;
          stored.equityHistory = {
            ...prior.equityHistory,
            peak: Number((peak + stored.balance - prior.balance).toFixed(2)),
          };
        }
      }

      const accounts = prior
        ? data.accounts.map((a) => (a.id === stored.id ? stored : a))
        : [...data.accounts, stored];

      /**
       * Re-evaluate the assignments against the account as it now stands.
       *
       * Duplicate-configuration blocks depend on which provider an account
       * belongs to, and this command can change that. Without this, two
       * identical assignments on accounts at *different* providers — correctly
       * unflagged — would stay unflagged after one account moved to the other
       * provider, and both would remain in the derived view. The block would
       * not appear until the next assignment write, which may never come.
       * That is the fail-open direction, so it is recomputed here.
       */
      return {
        data: withAssignments({ ...data, accounts }, data.assignments ?? [], ctx.now),
        events: attributed.events,
      };
    }

    case "removeAccount": {
      const overrides = { ...data.overrides };
      delete overrides[scopeKey("account", command.id)];
      const accounts = data.accounts.filter((a) => a.id !== command.id);
      // An assignment to an account that no longer exists is not a
      // configuration, it is a stale pointer. Dropped with the account, the
      // same way its overrides, positions and alerts are.
      const kept = (data.assignments ?? []).filter((a) => a.accountId !== command.id);
      return none(
        withAssignments(
          {
            ...data,
            accounts,
            overrides,
            positions: data.positions.filter((p) => p.accountId !== command.id),
            alerts: data.alerts.filter((a) => a.accountId !== command.id),
            // The account is gone, so it is gone from the compatibility list
            // too. Left there, `derivedAccountIds` would read it back as a
            // legacy assignment and the strategy would still name it.
            strategies: data.strategies.map((x) =>
              x.accountIds.includes(command.id)
                ? { ...x, accountIds: x.accountIds.filter((id) => id !== command.id) }
                : x,
            ),
            // The bot cannot be left pointing at an account that no longer exists.
            selectedAccountId:
              data.selectedAccountId === command.id
                ? (accounts[0]?.id ?? "")
                : data.selectedAccountId,
          },
          kept,
          ctx.now,
        ),
      );
    }

    case "toggleAccount":
      return none({
        ...data,
        accounts: data.accounts.map((a) =>
          a.id === command.id ? { ...a, enabled: command.enabled } : a,
        ),
      });

    case "setAutomationEnabled":
      return none({
        ...data,
        accounts: data.accounts.map((a) =>
          a.id === command.id ? { ...a, automationEnabled: command.enabled } : a,
        ),
      });

    // Locked rules are safety properties of this build and are never toggled or
    // edited, and no command removes a rule. The check lives here rather than
    // in the UI, so a command sent by hand cannot do what a button refuses to.
    case "toggleRule":
      return none({
        ...data,
        rules: data.rules.map((r) =>
          r.id === command.id && !r.locked ? { ...r, enabled: command.enabled } : r,
        ),
      });

    case "setRuleValue":
      return none({
        ...data,
        rules: data.rules.map((r) =>
          r.id === command.id && !r.locked ? { ...r, ...command.patch } : r,
        ),
      });

    case "resetRules":
      return none({ ...data, rules: SEED_RULES });

    case "setPlatformPolicy":
      return none({
        ...data,
        providers: data.providers.map((p) =>
          p.id === command.providerId
            ? {
                ...p,
                platforms: {
                  ...p.platforms,
                  [command.platform]: {
                    ...p.platforms[command.platform],
                    automation: command.automation,
                    userOverridden: true,
                    updatedAt: new Date().toISOString(),
                  },
                },
              }
            : p,
        ),
      });

    case "upsertStrategy": {
      const { strategy } = command;
      const prior = data.strategies.find((x) => x.id === strategy.id);
      return {
        data: {
          ...data,
          strategies: prior
            ? data.strategies.map((x) => (x.id === strategy.id ? strategy : x))
            : [...data.strategies, strategy],
        },
        events: [],
      };
    }

    case "renameStrategy":
      return none({
        ...data,
        strategies: data.strategies.map((x) =>
          x.id === command.id
            ? { ...x, name: command.name, updatedAt: new Date().toISOString() }
            : x,
        ),
      });

    /* -------------------------------------- strategy assignments (A3) */

    /**
     * Create or edit one assignment.
     *
     * Three things are the server's, not the caller's: the fingerprint, the
     * compliance blocks, and the derived `accountIds`. Everything a caller
     * sends about those is dropped. The config itself is deep-copied on the
     * way in, so no two assignments — and no assignment and its parent
     * strategy — can ever share a mutable array or object.
     */
    case "upsertAssignment": {
      const incoming = command.assignment;
      const assignments = data.assignments ?? [];
      const prior = assignments.find((a) => a.id === incoming.id);

      // Fail closed. A fingerprint the server did not compute is not a
      // fingerprint, and storing the config without one would leave an
      // assignment nothing can later verify.
      const fingerprint = ctx.assignmentFingerprint;
      if (typeof fingerprint !== "string" || fingerprint === "") {
        return none(data);
      }

      // The references must exist. An assignment to a strategy or account
      // that is not there is not a configuration, it is a dangling pointer.
      const strategy = data.strategies.find((x) => x.id === incoming.strategyId);
      const account = data.accounts.find((a) => a.id === incoming.accountId);
      if (!strategy || !account) return none(data);

      const check = canonicalizeConfig(incoming.config);
      const blocks: AssignmentBlock[] = check.ok ? [] : ["config-malformed"];

      const stored: StrategyAssignment = {
        id: incoming.id,
        strategyId: incoming.strategyId,
        accountId: incoming.accountId,
        config: cloneConfig(incoming.config),
        configFingerprint: fingerprint,
        enabled: incoming.enabled,
        compliance: { blocks, evaluatedAt: new Date(ctx.now).toISOString() },
        createdAt: prior?.createdAt ?? new Date(ctx.now).toISOString(),
        updatedAt: new Date(ctx.now).toISOString(),
      };

      const next = prior
        ? assignments.map((a) => (a.id === stored.id ? stored : a))
        : [...assignments, stored];

      return none(withAssignments(data, next, ctx.now));
    }

    case "removeAssignment": {
      const all = data.assignments ?? [];
      const gone = all.find((a) => a.id === command.id);
      const next = all.filter((a) => a.id !== command.id);
      if (!gone) return none(data);

      /**
       * Strip the account from the strategy's compatibility list too.
       *
       * Without this, removing the last assignment of a strategy drops it
       * back into the legacy branch of `derivedAccountIds` — which reads the
       * stored `accountIds` verbatim — and the account the operator just
       * unassigned would reappear. The stored list is a derived cache once
       * assignments exist, so the removal has to be written through it.
       */
      const strategies = data.strategies.map((x) =>
        x.id === gone.strategyId
          ? { ...x, accountIds: x.accountIds.filter((id) => id !== gone.accountId) }
          : x,
      );
      return none(withAssignments({ ...data, strategies }, next, ctx.now));
    }

    case "setAssignmentEnabled": {
      const next = (data.assignments ?? []).map((a) =>
        a.id === command.id
          ? { ...a, enabled: command.enabled, updatedAt: new Date(ctx.now).toISOString() }
          : a,
      );
      return none(withAssignments(data, next, ctx.now));
    }

    case "removeStrategy": {
      const overrides = { ...data.overrides };
      delete overrides[scopeKey("strategy", command.id)];
      const strategies = data.strategies.filter((x) => x.id !== command.id);
      return none({
        ...data,
        strategies,
        overrides,
        activeStrategyId:
          data.activeStrategyId === command.id
            ? (strategies[0]?.id ?? "")
            : data.activeStrategyId,
      });
    }

    case "setActiveStrategy":
      return none({ ...data, activeStrategyId: command.id });

    case "selectAccount":
      return none({ ...data, selectedAccountId: command.id });

    case "setOverride": {
      if (command.kind === "global") {
        return none({ ...data, defaults: { ...data.defaults, ...command.patch } });
      }
      const k = scopeKey(command.kind, command.key);
      return none({
        ...data,
        overrides: { ...data.overrides, [k]: { ...(data.overrides[k] ?? {}), ...command.patch } },
      });
    }

    case "clearOverrideField": {
      if (command.kind === "global") return none(data);
      const k = scopeKey(command.kind, command.key);
      const current = { ...(data.overrides[k] ?? {}) };
      delete current[command.field];
      const overrides = { ...data.overrides };
      if (Object.keys(current).length === 0) delete overrides[k];
      else overrides[k] = current;
      return none({ ...data, overrides });
    }

    case "clearScope": {
      if (command.kind === "global") return none(data);
      const overrides = { ...data.overrides };
      delete overrides[scopeKey(command.kind, command.key)];
      return none({ ...data, overrides });
    }

    case "closePosition": {
      const p = data.positions.find((x) => x.id === command.id);
      if (!p) return none(data);
      const now = Date.now();
      // This one position, not every one sharing its id.
      const positions = data.positions.filter((x) => x !== p);
      // Never filled, so there is nothing to price: it is withdrawn.
      if (p.status === "Pending") {
        return {
          data: { ...data, positions },
          events: [
            makeEvent(
              "order.closed", "info",
              `Simulated pending order ${p.ticket} on ${p.symbol} was cancelled.`,
              { ticket: p.ticket, simulated: true }, p.accountId, p.symbol,
            ),
          ],
        };
      }
      const out = closeOut(data, p, now);
      if ("reason" in out) {
        return {
          data,
          events: [
            makeEvent(
              "connection.error",
              "warning",
              `Simulated position ${p.ticket} on ${p.symbol} was not closed and is still open: ${refusalText(out.reason)}.`,
              { ticket: p.ticket, reason: out.reason, simulated: true },
              p.accountId,
              p.symbol,
            ),
          ],
        };
      }
      const { trade: closed, fill } = out;
      return {
        data: {
          ...data,
          positions,
          closedTrades: [closed, ...data.closedTrades],
          accounts: markAccounts(data, positions, now, [closed]),
        },
        events: [
          makeEvent(
            "order.filled",
            closed.pnl >= 0 ? "success" : "warning",
            `Simulated position ${p.ticket} on ${p.symbol} closed manually for ${
              closed.pnl >= 0 ? "a gain" : "a loss"
            }.`,
            exitDetails(closed, fill, now),
            p.accountId,
            p.symbol,
          ),
        ],
      };
    }

    case "closeAllPositions": {
      const { accountId } = command;
      const target = data.positions.filter((p) => !accountId || p.accountId === accountId);
      if (target.length === 0) return none(data);
      const now = Date.now();
      const gone = new Set<SimulatedPosition>();
      const closed: ClosedTrade[] = [];
      const fills: JournalEvent[] = [];
      const stuck = new Set<string>();
      for (const p of target) {
        if (p.status !== "Pending") {
          const out = closeOut(data, p, now);
          if ("reason" in out) {
            stuck.add(`${p.symbol}: ${refusalText(out.reason)}`);
            continue;
          }
          closed.push(out.trade);
          fills.push(
            makeEvent(
              "order.closed", "info",
              `Simulated position ${p.ticket} on ${p.symbol} closed by close-all.`,
              exitDetails(out.trade, out.fill, now), p.accountId, p.symbol,
            ),
          );
        }
        gone.add(p);
      }
      const left = target.length - gone.size;
      const positions = data.positions.filter((p) => !gone.has(p));
      return {
        data: {
          ...data,
          positions,
          closedTrades: [...closed, ...data.closedTrades],
          accounts: markAccounts(data, positions, now, closed),
        },
        events: [
          makeEvent(
            "bot.emergency-stop",
            "warning",
            left === 0
              ? `All simulated positions closed${
                  accountId ? " for the selected account" : ""
                } (${target.length} ticket(s)).`
              : `${gone.size} of ${target.length} simulated ticket(s) closed. ${left} still open, with no price to close at (${[...stuck].join("; ")}).`,
            { tickets: gone.size, stillOpen: left, simulated: true },
            accountId ?? null,
            null,
          ),
          ...fills,
        ],
      };
    }

    case "modifyPosition": {
      const p = data.positions.find((x) => x.id === command.id);
      if (!p) return none(data);
      // The patch is whatever the client sent. Only these two are the
      // operator's to change; the rest, `unmanaged` included, is the desk's.
      const { stopLoss, lots } = command.patch;
      // Naming the size is asking for one, whatever it was named as.
      const resize = Object.hasOwn(command.patch, "lots");
      const refused = resize
        ? (refuseInvalidSize(data, p, lots) ?? refuseIncrease(data, p, lots, Date.now()))
        : null;
      // Each is judged on its own: a refused size does not lose the operator's
      // stop, and a refused stop does not hold up a reduction.
      const restop = stopLoss !== undefined && !Object.is(stopLoss, p.stopLoss);
      const badStop = restop ? refuseInvalidStop(p, stopLoss) : null;
      // Less of a filled position is a partial close. Before the risk check, so a
      // wider stop cannot lean on a reduction that did not happen.
      const now = Date.now();
      const cut =
        resize && !refused && p.status !== "Pending" && (lots as number) < p.lots
          ? reduceTo(data, p, lots as number, now)
          : null;
      const uncut = cut && "refused" in cut ? cut.refused : null;
      const { patch, events: overRisk } = withinRisk(data, p, {
        ...(restop && !badStop ? { stopLoss } : {}),
        ...(resize && !refused && !uncut ? { lots } : {}),
      });
      const refusals = [
        ...(refused?.events ?? []), ...(uncut ? [uncut] : []), ...(badStop ? [badStop] : []), ...overRisk,
      ];
      if (cut && "trade" in cut) {
        const { trade, fill } = cut;
        const rest: SimulatedPosition = {
          ...p,
          ...patch,
          // What percentages and R are measured against, kept from before the cut.
          initialLots: p.initialLots ?? p.lots,
          status: "Partially Closed",
        };
        const positions = data.positions.map((x) => (x === p ? rest : x));
        return {
          data: {
            ...data,
            positions,
            closedTrades: [trade, ...data.closedTrades],
            accounts: markAccounts(data, positions, now, [trade]),
          },
          events: [
            ...refusals,
            makeEvent(
              "order.closed",
              trade.pnl >= 0 ? "success" : "warning",
              `Operator closed ${trade.lots.toFixed(2)} lots of simulated position ${p.ticket} on ${p.symbol} for ${trade.pnl.toFixed(2)}. ${rest.lots} lots still open.`,
              { ...exitDetails(trade, fill, now), partial: true, remainingLots: rest.lots },
              p.accountId,
              p.symbol,
            ),
            ...(patch.stopLoss === undefined
              ? []
              : [
                  makeEvent(
                    "stop.moved",
                    "info",
                    `Simulated ticket ${p.ticket} was modified by the operator.`,
                    { stopLoss: patch.stopLoss, simulated: true },
                    p.accountId,
                    p.symbol,
                  ),
                ]),
          ],
        };
      }
      // The existing stop stays exactly as it is unless a valid one replaces it.
      if (Object.keys(patch).length === 0) return { data: refused?.data ?? data, events: refusals };
      return {
        data: {
          ...(refused?.data ?? data),
          positions: data.positions.map((x) => (x === p ? { ...x, ...patch } : x)),
        },
        events: [
          ...refusals,
          makeEvent(
            "stop.moved",
            "info",
            `Simulated ticket ${p.ticket} was modified by the operator.`,
            { ...patch, simulated: true },
            p.accountId,
            p.symbol,
          ),
        ],
      };
    }

    case "setBotState": {
      const typeMap: Record<string, JournalEventType> = {
        Running: "bot.start",
        Paused: "bot.pause",
        Stopped: "bot.stop",
        Error: "connection.error",
      };
      const { state } = command;

      // Starting a desk that is not wired up is the one case where "Running"
      // means nothing will happen. The loop has no way to say so - it simply
      // declines to open anything, every tick, in silence - so the warning
      // goes in here, at the moment the operator is looking at the screen
      // having just pressed start.
      const blocked =
        state === "Running"
          ? describeEntryBlock(
              data.accounts.find((a) => a.id === data.selectedAccountId),
              data.strategies.find((x) => x.id === data.activeStrategyId),
            )
          : null;

      /**
       * Start or stop the accounts, not just the header. (Phase A4.)
       *
       * `botState` is a rollup now, so writing it directly would be writing
       * a derived value — it would read back as whatever the accounts say on
       * the next tick, and the button would appear not to work. The command
       * therefore moves the accounts, and the rollup follows.
       *
       * Scope: every account, which is what this control has always meant —
       * it is the desk's Run/Pause, not an account's. Starting also lifts
       * halts, because an operator pressing Run after dealing with a loss
       * limit means to resume, and leaving the halt in place would make the
       * button silently do nothing. An account-scoped control belongs with
       * the per-account UI, which is Phase A7.
       */
      const moved = setAllLoops(data, state, ctx.now);

      return {
        data: moved,
        events: [
          makeEvent(
            typeMap[state] ?? "bot.pause",
            state === "Running" ? "success" : state === "Error" ? "error" : "warning",
            command.note ?? `Bot state changed to ${state} (paper trading).`,
            { state, realExecution: false },
            command.accountId ?? null,
            null,
          ),
          ...(blocked
            ? [
                makeEvent(
                  "bot.blocked",
                  "warning",
                  `${blocked.detail} No simulated entries will be taken until this is resolved. ${blocked.remedy}`,
                  { state, realExecution: false },
                  command.accountId ?? data.selectedAccountId ?? null,
                  null,
                ),
              ]
            : []),
        ],
      };
    }

    case "logEvent":
      return {
        data,
        events: [
          makeEvent(
            command.eventType,
            command.severity,
            command.message,
            command.details ?? {},
            command.accountId ?? null,
            command.symbol ?? null,
            command.compliance,
          ),
        ],
      };

    case "acknowledgeAlert":
      return none({
        ...data,
        alerts: data.alerts.map((a) => (a.id === command.id ? { ...a, acknowledged: true } : a)),
      });

    case "syncComplianceBreaches": {
      const { accountId, active, context } = command;
      const prefix = `${accountId}:`;
      const activeKeys = active.map((b) => `${prefix}${b.ruleKey}`);
      const previous = data.loggedBreaches.filter((k) => k.startsWith(prefix));

      // Nothing appeared and nothing cleared — leave the state untouched so
      // this never causes a write or a render.
      const unchanged =
        previous.length === activeKeys.length &&
        [...previous].sort().join("|") === [...activeKeys].sort().join("|");
      if (unchanged) return none(data);

      const fresh = active.filter((b) => !data.loggedBreaches.includes(`${prefix}${b.ruleKey}`));
      const events = fresh.map((b) =>
        makeEvent(
          "compliance.rule-breach",
          b.blocking ? "error" : "warning",
          `Simulated activity on ${context.accountLabel} breached "${b.name}" — ${b.detail}`,
          {
            rule: b.name,
            ruleKey: b.ruleKey,
            observed: b.evidence ?? "",
            blocking: b.blocking,
            simulated: true,
          },
          accountId,
          null,
          {
            providerId: context.providerId,
            phase: context.phase,
            status: context.status,
            ruleKey: b.ruleKey,
          },
        ),
      );

      return {
        data: {
          ...data,
          loggedBreaches: [
            ...data.loggedBreaches.filter((k) => !k.startsWith(prefix)),
            ...activeKeys,
          ],
        },
        events,
      };
    }

    /**
     * Bind or release the desk.
     *
     * Journalled as a configuration change rather than silently flipped,
     * because it changes where every future entry comes from. An operator
     * reading the timeline a week later needs to see the moment the desk
     * stopped generating its own setups.
     */
    case "setEngineBinding": {
      const state = engineState(data);
      if (state.bound === command.bound) return none(data);

      const now = Date.now();
      const next = withEngine(data, {
        bound: command.bound,
        boundAt: command.bound ? now : null,
        // A released desk keeps its history but starts its degraded tracking
        // afresh, so re-binding later journals the first outage again.
        degraded: null,
      });

      return {
        data: next,
        events: [
          makeEvent(
            "engine.binding-changed",
            "info",
            command.bound
              ? "Desk bound to the engine. New simulated entries now require an engine proposal; the built-in signal generator is no longer used."
              : "Desk released from the engine. The built-in simulated signal generator supplies new paper entries again.",
            { bound: command.bound, simulated: true, realExecution: false },
            null,
            null,
          ),
        ],
      };
    }

    /** An authenticated agent reached the Worker for this desk. */
    case "recordEngineSeen": {
      return none(withEngine(data, { lastSeenAt: command.at }));
    }

    /**
     * Decide one proposal.
     *
     * The route authenticated the agent and checked the payload's shape. This
     * is where the desk decides, and it is allowed to say no to a proposal
     * that passed every earlier check.
     */
    case "ingestProposal":
      return decideProposal(data, command).result;

    case "resetDesk": {
      const now = Date.now();
      return none({ ...seedDeskData(), dataEpoch: now, lastHeartbeat: now });
    }

    /**
     * Not a state transition, and deliberately inert here.
     *
     * Restoring a backup replaces the whole stored blob, which is a storage
     * operation rather than something a reducer can express: the reducer is
     * handed the current state and returns the next one, and the next one in
     * a rollback is a *different* blob that this function has never seen.
     * The Durable Object handles it, after checking the operator and
     * verifying the backup. Reaching here means a caller sent it down the
     * ordinary command path, where it does nothing rather than something
     * surprising.
     */
    case "rollbackSchema":
      return none(data);
  }
}

/**
 * Re-marks balances and equity from the open book, adding what `closed` just
 * realised, and records each equity against the account's peak.
 */
function markAccounts(
  data: Pick<DeskData, "accounts" | "closedTrades">,
  positions: SimulatedPosition[],
  now: number,
  closed: readonly ClosedTrade[] = [],
): BrokerAccount[] {
  return data.accounts.map((a) => {
    const realized = closed.filter((t) => t.accountId === a.id).reduce((sum, t) => sum + t.pnl, 0);
    // An account that is off is not re-marked, but what it realised is still its own.
    if ((a.status === "Disconnected" || !a.enabled) && realized === 0) return a;
    const balance = Number((a.balance + realized).toFixed(2));
    const equity = equityOf(a.id, balance, positions);
    // Only the first reading needs the history behind it.
    const before = a.equityHistory
      ? 0
      : closedPeak(a.balance, data.closedTrades.filter((t) => t.accountId === a.id));
    return {
      ...a,
      balance,
      equity,
      equityHistory: trackEquity(a.equityHistory, equity, before, now),
      lastUpdate: a.status === "Connected" ? new Date(now).toISOString() : a.lastUpdate,
    };
  });
}

/** Balance plus everything open on the account. */
const equityOf = (accountId: string, balance: number, positions: SimulatedPosition[]): number =>
  Number(
    positions
      .filter((p) => p.accountId === accountId)
      .reduce((sum, p) => sum + unrealizedPnl(p), balance)
      .toFixed(2),
  );

/**
 * Marks every open position against a fresh quote snapshot.
 *
 * Each is marked at the side it would close on, so a new position shows the
 * cost of the spread at once and closing it then costs nothing further.
 *
 * A quote moves a mark only if an order could trade on it, by the same
 * `quoteProblem` that guards fills. Otherwise the position keeps its last valid
 * mark and `markedAt`, and so does everything computed from them. Each symbol is
 * judged on its own.
 */
export function applyQuoteSnapshot(data: DeskData, snapshot: QuoteSnapshot, now: number): DeskData {
  const positions = data.positions.map((p) => {
    const quote = snapshot.quotes[p.symbol];
    if (!quote || snapshot.problems?.[p.symbol] || quoteProblem(fromFeed(quote), now)) return p;
    const mark = Number(quote[sideOf(p.direction === "long", false)].toFixed(6));

    // Already on market prices: just move the current price.
    if (p.markedToMarket && p.priceBasis !== "modelled") {
      return { ...p, currentPrice: mark, markedAt: quote.quotedAt, priceBasis: "quote" as const };
    }

    // First real price for this symbol. Slide the whole position onto current
    // levels by one offset, so entry, stop and targets keep the exact
    // distances the simulation gave them.
    const shift = mark - p.currentPrice;
    const move = (v: number) => Number((v + shift).toFixed(6));
    return {
      ...p,
      entryPrice: move(p.entryPrice),
      stopLoss: p.stopLoss === null ? null : move(p.stopLoss),
      // What the result is measured against moves too, or R is measured from a
      // stop left behind at the old price level.
      ...(p.initialStop == null ? {} : { initialStop: move(p.initialStop) }),
      ...(p.entryFill
        ? {
            entryFill: {
              ...p.entryFill,
              bid: move(p.entryFill.bid),
              ask: move(p.entryFill.ask),
              level: p.entryFill.level === null ? null : move(p.entryFill.level),
              price: move(p.entryFill.price),
            },
          }
        : {}),
      takeProfits: p.takeProfits.map((t) => ({ ...t, price: move(t.price) })),
      currentPrice: mark,
      markedAt: quote.quotedAt,
      markedToMarket: true,
      priceBasis: "quote" as const,
    };
  });

  return {
    ...data,
    positions,
    accounts: markAccounts(data, positions, now),
    lastHeartbeat: now,
    feed: {
      status: "live",
      source: snapshot.source,
      fetchedAt: snapshot.fetchedAt,
      unsupported: snapshot.unsupported,
      problems: snapshot.problems,
      quotes: snapshot.quotes,
      failure: null,
    },
  };
}

/**
 * Records that the feed could not be read.
 *
 * A feed that was never configured is a different thing from one that broke:
 * the first is simulated and may drift, the second is stale and must freeze.
 * Collapsing them would let a desk with expired credentials carry on showing
 * lively, meaningless numbers.
 */
export function markFeedFailure(data: DeskData, kind: QuoteFailureKind, now: number): DeskData {
  return {
    ...data,
    lastHeartbeat: now,
    feed: {
      ...data.feed,
      status: kind === "not-configured" ? ("simulated" as FeedStatus) : ("stale" as FeedStatus),
      source: kind === "not-configured" ? null : data.feed.source,
      failure: kind,
    },
  };
}

/** What the entry rules need that the desk does not store. */
export interface EntryInputs {
  /** Candle history, loaded before the critical section. */
  candles: CandleBook;
  /** The approved thresholds, or null, which refuses every built-in entry. */
  parameters: StrategyParameters | null;
}

/**
 * The candle series this desk's next step could use.
 *
 * Read before the critical section to decide what to fetch, so it is a hint:
 * the step resolves every route again from the state it holds, and a series
 * that turns out to be missing refuses that entry.
 */
export function wantedSeries(
  data: DeskData,
  parameters: StrategyParameters | null,
  now: number,
): Array<{ symbol: string; timeframe: Timeframe }> {
  if (!parameters || engineState(data).bound) return [];
  const wanted = new Map<string, { symbol: string; timeframe: Timeframe }>();
  for (const { account, loop } of accountLoops(data)) {
    const route = loopRunning(loop) ? primaryRoute(data, account.id) : null;
    if (!route) continue;
    const strategy = effectiveStrategy(route);
    if (permittedNow(strategy, now)) continue;
    for (const symbol of strategy.symbols) {
      wanted.set(candleKey(symbol, strategy.timeframe), { symbol, timeframe: strategy.timeframe });
    }
  }
  return [...wanted.values()];
}

/**
 * Keep an account's latest decisions, and journal the ones worth a line.
 *
 * Written only when something changed, so a quiet desk is not rewriting the
 * same answer every tick.
 */
function recordDecisions(
  data: DeskData,
  account: BrokerAccount,
  symbols: readonly string[],
  decisions: readonly EntryDecision[],
  now: number,
): { data: DeskData; events: SimEvent[] } {
  const before = loopFor(data, account.id)?.decisions ?? {};
  const events: SimEvent[] = [];
  const after: Record<string, RecordedDecision> = {};
  for (const symbol of symbols) if (before[symbol]) after[symbol] = before[symbol];
  let changed = false;

  for (const d of decisions) {
    const slot = d.symbol ?? "*";
    const last = before[slot];
    const key = journalKey(d, last?.journalled ?? null, now);
    if (key !== null && d.reason !== null) {
      events.push({
        type: "signal.rejected",
        severity: "info",
        message:
          `No simulated entry on ${account.label}${d.symbol ? ` for ${d.symbol}` : ""}: ` +
          `${refusalText(d.reason)}${d.reason === "account-valuation-frozen" ? ` (${d.conditions.frozenSymbols})` : ""}.`,
        details: { ...decisionDetails(d), simulated: true, realExecution: false },
        accountId: account.id,
        symbol: d.symbol,
      });
    }
    const same =
      last !== undefined &&
      key === null &&
      last.reason === d.reason &&
      last.barClosedAt === d.barClosedAt &&
      last.conditions.frozenSymbols === d.conditions.frozenSymbols &&
      last.strategyId === d.strategyId &&
      last.configFingerprint === d.configFingerprint &&
      last.parameters === d.parameters;
    after[slot] = same
      ? last
      : { ...d, at: now, journalled: key ? { key, at: now } : (last?.journalled ?? null) };
    if (!same) changed = true;
  }
  // A symbol dropped from the configuration, or an account-level refusal
  // that has cleared.
  if (Object.keys(after).length !== Object.keys(before).length) changed = true;

  return changed
    ? { data: withLoop(data, account.id, { decisions: after }), events }
    : { data, events };
}

/**
 * Keep track of positions the desk cannot price, and say so once.
 *
 * The position is flagged on the first step without a usable price, so the
 * screen never shows a frozen mark as a current one. The journal waits, because
 * a quiet market can leave a quote stale for a few seconds: one line per
 * episode, against the account that holds the position, and a second when its
 * stop and targets are being checked again.
 */
function watchUnmanaged(
  positions: SimulatedPosition[],
  held: ReadonlyArray<{ id: string; reason: QuoteProblem }>,
  feed: DeskData["feed"],
  now: number,
): { positions: SimulatedPosition[]; events: SimEvent[]; changed: boolean } {
  const reasons = new Map(held.map((h) => [h.id, h.reason]));
  const events: SimEvent[] = [];
  let changed = false;
  const next = positions.map((p) => {
    const reason = reasons.get(p.id);
    const was = p.unmanaged;
    if (!reason && !was) return p;
    const note = (message: string, severity: SimEvent["severity"], details: SimEvent["details"]) =>
      events.push({
        type: "connection.error",
        severity,
        message,
        details: { ticket: p.ticket, ...details, simulated: true },
        accountId: p.accountId,
        symbol: p.symbol,
      });
    if (!reason) {
      changed = true;
      if (was!.told !== false) {
        note(
          `Simulated position ${p.ticket} on ${p.symbol} has a price again. Its stop and targets are being checked.`,
          "info",
          { unmanagedMs: now - was!.since },
        );
      }
      const { unmanaged: _, ...rest } = p;
      return rest;
    }
    // Timed from the last valid mark. The feed's own clock keeps moving while
    // one symbol is missing or closed, so it would never come due.
    const since = was?.since ?? p.markedAt ?? now;
    const why = unpricedReason(feed, p.symbol, reason);
    const told = was !== undefined && was.told !== false;
    const due = !told && now - since > UNMANAGED_NOTICE_MS;
    if (was && was.reason === why && !due) return p;
    changed = true;
    const flagged = { ...p, unmanaged: { reason: why, since, told: told || due } };
    if (!due) return flagged;
    note(
      `Simulated position ${p.ticket} on ${p.symbol} is open and its stop and targets are not being checked: ${refusalText(why)}.`,
      "warning",
      {
        reason: why,
        feedFailure: feed.failure,
        lastValidMark: p.currentPrice,
        since: new Date(since).toISOString(),
      },
    );
    return flagged;
  });
  return { positions: next, events, changed };
}

/**
 * One step of the desk: prices, then the order lifecycle, then entries.
 *
 * Where the prices come from decides what may happen:
 *
 *   live      — the feed's own quotes, for the symbols it prices. A symbol it
 *               cannot price is not advanced at all.
 *   simulated — a modelled walk, one price per symbol.
 *   stale     — nothing. No prices means no fills, no stops and no entries,
 *               which is the only honest answer when the desk cannot see the
 *               market.
 *
 * `random` drives the simulated price walk and nothing else. No entry decision
 * reads it.
 */
export function advance(
  data: DeskData,
  now: number,
  random: () => number = Math.random,
  /**
   * The operator this desk belongs to, or null. (Master 04D, Phase A2.)
   *
   * A tick has no request behind it — it is an alarm — so there is no session
   * to read. The Durable Object passes its own stored desk id, which was
   * written once from the authenticated session that created the desk and is
   * never taken from a request body, an engine or a proposal.
   *
   * Defaulted to null, and that default is a refusal rather than a
   * convenience: a caller that does not know who owns the desk cannot open
   * positions against evidence it cannot attribute. The one production caller
   * supplies it.
   */
  operatorId: string | null = null,
  entry: EntryInputs = { candles: {}, parameters: ACTIVE_PARAMETERS },
): CommandResult {
  /* --- 1. prices ------------------------------------------------- */
  let simPrices = data.simPrices;
  if (data.feed.status === "simulated") {
    const walked: Record<string, number> = {};
    for (const meta of SYMBOLS) {
      const base = simPrices[meta.canonical] ?? meta.basePrice;
      const drift = (random() - 0.5) * meta.pipSize * 2.4;
      walked[meta.canonical] = Number((base + drift).toFixed(6));
    }
    simPrices = walked;
  }
  const priced = { ...data, simPrices };
  const book = bookFor(priced);
  const { prices, spreads } = pricesFor(priced);

  /* --- 2. the order lifecycle ------------------------------------ */
  const rulesFor = (p: SimulatedPosition) =>
    resolveRules(data.defaults, data.overrides, {
      accountId: p.accountId,
      symbol: p.symbol,
      strategyId: p.strategyId,
      accounts: data.accounts,
      strategies: data.strategies,
    }).rules;

  const mayFill = (p: SimulatedPosition) => pendingRefusal(p, data.strategies);
  const result = runEngine({ positions: data.positions, book, rulesFor, mayFill, now });
  const watched = watchUnmanaged(result.positions, result.held, data.feed, now);
  let positions = watched.positions;
  const closed = result.closed;
  const simEvents: SimEvent[] = [...result.events, ...watched.events];

  /* --- 3. entries ------------------------------------------------ */
  //
  // The branch that decides where this desk's entries come from, now run
  // once per account rather than once per desk. (Master 04F §4, Phase A4.)
  //
  // A bound desk does not reach the generator at all. That is the point of
  // binding, and it has to be a branch rather than a filter: a bound desk that
  // called `generateSignals` and discarded the result would still consume its
  // cooldowns and frequency counters, so an engine proposal arriving a moment
  // later would be refused by limits an unused signal had just spent.
  //
  // An unbound desk runs each *running* account's own loop, against that
  // account's own route and that route's own configuration. Three things
  // changed from the single-account version, and each is a requirement:
  //
  //   - the account comes from the loop map, never from `selectedAccountId`;
  //   - a day-stopping limit halts **that account's loop**, not the desk;
  //   - an account whose step throws is put into `Error` and the remaining
  //     accounts are still processed.
  let engine = engineState(data);
  let next = data;
  // What closed this tick is already in `closed`, so the limits below must see
  // the balance with it in, or they measure from a balance that never existed.
  const marked = closed.length ? markAccounts(data, positions, now, closed) : data.accounts;
  const anyRunning = accountLoops(data).some(({ loop }) => loopRunning(loop));

  if (anyRunning && engine.bound) {
    // Proposals are decided when they arrive, not on a tick. All a tick can
    // do here is say why nothing is opening — and say it once.
    const reason = degradedReason(engine, now);
    if (engine.degraded?.reason !== reason) {
      engine = { ...engine, degraded: { reason, since: now } };
      simEvents.push({
        type: "engine.degraded",
        severity: "info",
        message: DEGRADED_TEXT[reason],
        details: {
          reason,
          bound: true,
          simulated: true,
          realExecution: false,
        },
        accountId: null,
        symbol: null,
      });
    }
  } else if (!engine.bound) {
    /**
     * Which accounts get a turn this tick.
     *
     * A4 §4 forbids unbounded work per alarm, and a desk is not limited in
     * how many accounts an operator may add. So entries are generated for at
     * most `ENTRY_ACCOUNTS_PER_TICK` accounts per tick, taken in round-robin
     * from a cursor that advances every tick. Every account therefore gets
     * its own processing opportunity on a bounded schedule, and a desk with
     * forty accounts costs the same per tick as a desk with eight.
     *
     * Position management is deliberately **not** windowed — `runEngine`
     * above ran over the whole book. Delaying an entry by a tick or two is
     * harmless; delaying a stop is not, and an account whose turn had not
     * come round would be holding an unmanaged position.
     */
    const runnable = accountLoops(next).filter(({ loop }) => loopRunning(loop));
    const cursor = Number.isInteger(next.loopCursor) ? (next.loopCursor as number) : 0;
    const window =
      runnable.length <= ENTRY_ACCOUNTS_PER_TICK
        ? runnable
        : Array.from({ length: ENTRY_ACCOUNTS_PER_TICK }, (_, i) =>
            runnable[(cursor + i) % runnable.length],
          );

    if (runnable.length > ENTRY_ACCOUNTS_PER_TICK) {
      next = { ...next, loopCursor: (cursor + ENTRY_ACCOUNTS_PER_TICK) % runnable.length };
    }

    for (const { account } of window) {
      /**
       * One account's whole step, isolated.
       *
       * The `try` is the isolation requirement of A4 §11 made real: *"one
       * account's failure does not prevent another account from being
       * processed."* Without it a single malformed route would throw out of
       * the loop and every account after it in the window would silently
       * lose its turn — and, because the throw would escape `advance`, the
       * whole tick's position management with it.
       */
      try {
        const route = primaryRoute(next, account.id);
        if (!route) continue;
        const strategy = effectiveStrategy(route);

        const signal = generateSignals({
          accounts: marked,
          // This account's route only. `effectiveStrategy` narrows
          // `accountIds` to one entry, so the admission gate has no other
          // account it could possibly fall back to.
          strategies: [strategy],
          positions,
          closedTrades: [...closed, ...next.closedTrades],
          defaults: next.defaults,
          overrides: next.overrides,
          prices,
          spreads,
          activeStrategyId: route.strategy.id,
          selectedAccountId: account.id,
          now,
          providers: next.providers,
          operatorId,
          feed: next.feed.status,
          feedFailure: next.feed.failure,
          quotes: next.feed.quotes,
          quoteProblems: next.feed.problems,
          candles: entry.candles,
          parameters: entry.parameters,
          assignment: route.assignment,
        });

        const recorded = recordDecisions(next, account, strategy.symbols, signal.decisions, now);
        next = recorded.data;
        simEvents.push(...recorded.events);

        if (signal.halt) {
          /**
           * A day-stopping limit halts **this account** and nothing else.
           *
           * Before A4 this line read `botState = "Paused"`, which stopped
           * every account on the desk because one of them hit its daily loss
           * cap. The halt has always carried its own `accountId`; it was
           * simply applied desk-wide. A4 §5 requires the opposite, and
           * `haltLoop` writes into exactly one key of the loop map.
           *
           * The account keeps its open positions and keeps managing them —
           * a halt blocks new entries, it does not abandon a book.
           */
          const before = next;
          next = haltLoop(
            next,
            account.id,
            signal.halt.reason,
            signal.halt.message,
            now,
          );
          if (next !== before) {
            simEvents.push({
              type: "risk.circuit-breaker",
              severity: "warning",
              message: signal.halt.message,
              details: {
                reason: signal.halt.reason,
                accountId: signal.halt.accountId,
                scope: "account",
                ...frozenDetails(positions, account.id),
                simulated: true,
                realExecution: false,
              },
              accountId: signal.halt.accountId,
              symbol: null,
            });
          }
        } else if (signal.opened.length > 0) {
          positions = [...signal.opened, ...positions];
          simEvents.push(...signal.events);
        }
      } catch (error) {
        next = withLoop(next, account.id, { botState: "Error" });
        simEvents.push({
          type: "connection.error",
          severity: "error",
          message:
            `${account.label} could not be stepped this tick and has been put into error. ` +
            "Other accounts are unaffected and its existing positions are still managed.",
          details: {
            accountId: account.id,
            detail: error instanceof Error ? error.message : String(error),
            simulated: true,
            realExecution: false,
          },
          accountId: account.id,
          symbol: null,
        });
      }
    }
  }

  const engineChanged = engine !== engineState(data);
  const loopsChanged = next !== data;

  /**
   * The desk-wide state, recomputed from the accounts rather than carried.
   *
   * `botState` is a rollup now (Master 04B §5.4), so it is derived here from
   * whatever the account loops ended the tick saying, with the aggregation
   * rules stated in `loops.ts`. Nothing in this function assigns it directly
   * any more — the line that used to, `botState = "Paused"` on a halt, was
   * the desk-wide pause that A4 §5 exists to remove.
   */
  const botState = rollupBotState(next);

  if (
    !result.changed &&
    !watched.changed &&
    simEvents.length === 0 &&
    botState === data.botState &&
    !engineChanged &&
    !loopsChanged
  ) {
    return none({ ...data, lastHeartbeat: now, simPrices });
  }

  /* --- 4. balances and equity ------------------------------------ */
  /**
   * Each running account's own heartbeat, stamped with the tick it got.
   *
   * Per-account rather than desk-wide because A4 §5 lists heartbeat among
   * the state that must be isolated: an operator looking at an account that
   * has not been stepped for a minute needs to see that, not the desk's
   * aggregate liveness standing in for it.
   */
  let stamped = next;
  for (const { account, loop } of accountLoops(next)) {
    if (loop.botState === "Running") stamped = withLoop(stamped, account.id, { lastHeartbeat: now });
  }

  return {
    data: {
      ...stamped,
      positions,
      closedTrades: closed.length ? [...closed, ...data.closedTrades] : data.closedTrades,
      accounts: markAccounts(data, positions, now, closed),
      botState,
      simPrices,
      lastHeartbeat: now,
      engine,
    },
    events: simEvents.map((e) =>
      makeEvent(e.type, e.severity, e.message, e.details, e.accountId, e.symbol),
    ),
  };
}

export interface ProposalDecision {
  result: CommandResult;
  /** What the desk decided, so a caller can report it without guessing. */
  record: ProposalRecord;
}

/**
 * Decide one proposal and say so out loud.
 *
 * Split out of the command switch because the Durable Object has to tell the
 * agent what happened, and reading the answer back out of a snapshot is
 * guesswork: a duplicate deliberately leaves no trace, so "did my proposal
 * open anything?" would be unanswerable from state alone.
 */
export function decideProposal(
  data: DeskData,
  command: Extract<DeskCommand, { type: "ingestProposal" }>,
): ProposalDecision {
  const now = Date.now();
    const { prices, spreads } = pricesFor(data);
    const state = engineState(data);

    const result = admitProposal({
      data,
      proposal: command.proposal,
      deskId: command.deskId,
      prices,
      spreads,
      receivedAt: command.receivedAt,
      now,
    });

    const { record } = result;

    /**
     * One line per account kept out by a frozen valuation, naming the account
     * and the symbols, and not again while the same answer keeps coming back.
     * It replaces the proposal's own line, which could name neither.
     */
    const frozenKey = (a: ProposalAccountOutcome) =>
      a.outcome.kind === "rejected" && a.outcome.reason === "account-valuation-frozen"
        ? `${a.accountId}:${a.outcome.control}`
        : null;
    const told = new Set((state.last?.accounts ?? []).map(frozenKey));
    const frozenRefusals = (record.accounts ?? [])
      .filter((a) => frozenKey(a) !== null && !told.has(frozenKey(a)))
      .map((a) => {
        const symbols = (a.outcome as { control?: string }).control ?? "";
        const label = data.accounts.find((x) => x.id === a.accountId)?.label ?? a.accountId;
        return makeEvent(
          "signal.rejected",
          "warning",
          `Engine proposal not taken on ${label} for ${record.symbol}: ${refusalText("account-valuation-frozen")} (${symbols}).`,
          {
            proposalId: record.proposalId,
            decision: "account-valuation-frozen",
            "condition.frozenSymbols": symbols,
            simulated: true,
            realExecution: false,
          },
          a.accountId,
          record.symbol,
        );
      });

    // Duplicates no longer reach this function at all. The Durable Object
    // takes a durable, atomic claim on the proposal id first and replays the
    // original decision without calling in here, so there is no "already
    // decided" branch left to get wrong.
    const engine = {
      ...state,
      last: record,
      // An accepted proposal ends whatever degraded episode was running, so
      // the next outage is journalled as a new one.
      degraded: record.outcome.kind === "accepted" ? null : state.degraded,
    };

    if (record.outcome.kind === "rejected") {
      const { reason, detail } = record.outcome;
      // Which limit fired, when `risk-blocked` alone cannot say. The journal
      // is the operator's own record, read back through their authenticated
      // session; it is not the wire answer the engine receives.
      const control = record.outcome.control;

      /**
       * One journal entry per outage, not one per proposal.
       *
       * Every other rejection is worth writing down each time: they are
       * facts about the proposal, and two of them are two different
       * stories. A connectivity refusal is a fact about the *desk*, and
       * while the engine is away every proposal gets the same answer for
       * the same reason. An agent retrying through an outage would write
       * the identical line until it pushed everything else off the page.
       *
       * The decision is still recorded in full — the ledger entry, and
       * `engine.last` below — so nothing is lost. Only the duplicate
       * journal line is withheld, and only while the refusal before it was
       * the same refusal. The first one through always speaks, and so does
       * the first one after anything else happens.
       */
      const previous = state.last?.outcome;
      const repeatOutage =
        reason === "engine-not-connected" &&
        previous?.kind === "rejected" &&
        previous.reason === "engine-not-connected";

      return {
        record,
        result: {
          data: { ...data, engine },
          events: repeatOutage ? [] : reason === "account-valuation-frozen" ? frozenRefusals : [
            makeEvent(
              "engine.proposal-rejected",
              "warning",
              `Engine proposal refused: ${detail}`,
              {
                proposalId: record.proposalId,
                reason,
                ...(control === undefined ? {} : { control }),
                symbol: record.symbol,
                direction: record.direction,
                simulated: true,
                realExecution: false,
              },
              null,
              record.symbol,
            ),
            ...frozenRefusals,
          ],
        },
      };
    }

    const { entrySource } = record.outcome;

    /**
     * One journal line per account that accepted. (Phase A4.)
     *
     * A single proposal can now open on several accounts, and a journal
     * event carries exactly one `accountId`. Collapsing them into one line
     * would attribute every position to whichever account happened to be
     * first, which A4 §9 forbids — *"journal events retain the correct
     * accountId"* — and would make the history of the other accounts
     * silently incomplete.
     *
     * A single-account desk produces exactly one line, as before.
     */
    const events = (record.accounts ?? [])
      .filter((a) => a.outcome.kind === "accepted")
      .map((a) => {
        const outcome = a.outcome as Extract<ProposalOutcome, { kind: "accepted" }>;
        const mine = result.positions.filter((p) => p.accountId === a.accountId);
        return makeEvent(
          "order.filled",
          "info",
          `Simulated ${record.direction === "long" ? "buy" : "sell"} setup on ${record.symbol} from an engine proposal: ${mine.length} order(s) at ${outcome.entryPrice}.`,
          {
            proposalId: record.proposalId,
            symbol: record.symbol,
            entry: outcome.entryPrice,
            entrySource,
            ticket: mine[0]?.ticket ?? null,
            spreadPoints: mine[0]?.spreadPoints ?? null,
            ...(mine[0]?.entryFill ? fillDetails(mine[0].entryFill, now) : {}),
            stopLoss: mine[0]?.stopLoss ?? null,
            engineStrategy: record.strategyId,
            regime: record.regime,
            setupScore: record.setupScore,
            ...a.config,
            positions: outcome.positionIds.length,
            simulated: true,
            realExecution: false,
          },
          a.accountId,
          record.symbol,
        );
      });

    return {
      record,
      result: {
        data: {
          ...data,
          engine,
          positions: [...result.positions, ...data.positions],
        },
        events: [...events, ...frozenRefusals],
      },
    };
}
