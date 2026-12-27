import { unrealizedPnl } from "../metrics";
import { overDeskLimit } from "../risk/desk-limit";
import type { QuoteProblem } from "../quotes/types";
import { refusalText } from "../strategy/decision";
import type { StrategyRefusal } from "../strategy/entry-policy";
import type {
  ClosedTrade,
  JournalEventType,
  RiskRuleSet,
  SimulatedPosition,
  TakeProfitTarget,
} from "../types";
import {
  fillCosts,
  fillDetails,
  limitFill,
  marketFill,
  PAPER_EXECUTION,
  quoteProblem,
  sideOf,
  type ExecutableQuote,
  type ExecutionAssumptions,
  type ExecutionBook,
  type Fill,
} from "./execution";

/**
 * The order lifecycle, as a pure function of prices.
 *
 * Until this existed the desk could show a stop loss, a take-profit ladder, a
 * daily loss limit and a maximum holding time, and not one of them did
 * anything: the figures were stored, validated, rendered and edited, and never
 * compared against a price. A position opened at the seed and stayed open
 * forever. That is the gap this closes.
 *
 * It is deliberately pure - prices and positions in, positions and closed
 * trades out - so the rules can be reasoned about and tested without a store,
 * a clock or a feed behind them.
 *
 * How an order is priced is in `execution.ts`, shared with the historical
 * replay. A position is marked, triggered and closed on the side it would
 * really close on, so the spread is paid once and by the prices themselves. A
 * stop found crossed fills where the market is, not at its level.
 *
 * What it does NOT model, stated plainly because the numbers it produces look
 * like trading results:
 *
 *   - The desk sees one quote every few seconds. A level touched and left
 *     between two of them is missed, stop or target alike.
 *   - Slippage is a fixed assumption, not a measurement. There is no partial
 *     fill, no requote and no limit on size.
 *   - There is no commission, swap or financing cost.
 *
 * This is a simulation for exercising an interface, not an estimate of what a
 * strategy would earn.
 */

/** A mid price per canonical symbol, for sizing and exposure. Nothing fills on it. */
export type PriceMap = Readonly<Record<string, number>>;

export interface SimEvent {
  type: JournalEventType;
  severity: "info" | "success" | "warning" | "error";
  message: string;
  /** The shape the journal stores, so these pass straight through. */
  details: Record<string, string | number | boolean | null>;
  accountId: string | null;
  symbol: string | null;
}

export interface SimResult {
  positions: SimulatedPosition[];
  /** Newly closed trades, newest first. */
  closed: ClosedTrade[];
  events: SimEvent[];
  /** Positions no quote could manage this step. Returned untouched above too. */
  held: Array<{ id: string; reason: QuoteProblem }>;
  /** False when nothing at all moved, so the caller can skip the state write. */
  changed: boolean;
}

export interface SimInput {
  positions: SimulatedPosition[];
  /** Both sides of each market. A symbol absent here is not evaluated. */
  book: ExecutionBook;
  assume?: ExecutionAssumptions;
  /** The caller walks prices in between, as inside a bar, so stops trade at their level. */
  walked?: boolean;
  /** Effective rules for one position, already resolved through the scope chain. */
  rulesFor: (p: SimulatedPosition) => RiskRuleSet;
  /** Why a resting order may not fill, or null. Required, so no caller can forget it. */
  mayFill: (p: SimulatedPosition) => StrategyRefusal | null;
  now: number;
}

/**
 * Pips of favourable movement, negative when the position is losing.
 *
 * Rounded, and the rounding is load-bearing. A price subtraction in binary
 * floating point does not land where the decimal arithmetic says it should:
 * (1.1035 - 1.1) / 0.0001 is 34.999999999998366, not 35. Compared raw against
 * a 35-pip trailing trigger that is false, so a trail configured to start at
 * 35 pips did not start at 35 pips - while a break-even at 20 did, because
 * (1.102 - 1.1) / 0.0001 happens to land at 20.000000000000018 instead. Same
 * comparison, opposite luck, and no way for an operator to tell which of their
 * thresholds behaves which way.
 *
 * Six decimal places of a pip is far finer than any venue quotes and well
 * inside the noise, so it changes nothing real and makes a threshold mean the
 * number written on it. Found by the first run of engine.test.ts.
 */
function pipsMoved(p: SimulatedPosition, price: number): number {
  const dir = p.direction === "long" ? 1 : -1;
  return Number(((((price - p.entryPrice) / p.pipSize) * dir)).toFixed(6));
}

/** Account-currency result of closing `lots` of this position at `price`. */
function pnlFor(p: SimulatedPosition, price: number, lots: number): number {
  return Number((pipsMoved(p, price) * p.pipValue * lots).toFixed(2));
}

/**
 * Has `price` reached `level` from the position's point of view?
 *
 * `above` is what a long wants for a target and a short wants for a stop, so
 * the caller states the direction rather than this guessing from context.
 */
function reached(price: number, level: number, above: boolean): boolean {
  return above ? price >= level : price <= level;
}

function closedTrade(
  p: SimulatedPosition,
  fill: Fill,
  lots: number,
  reason: ClosedTrade["exitReason"],
  now: number,
  id: string,
): ClosedTrade {
  // The stop it opened with. Break-even and trailing move `stopLoss`, and a
  // result over the moved stop's distance is not a multiple of what was risked.
  const risked = p.initialStop === undefined ? p.stopLoss : p.initialStop;
  const stopDistance = risked === null ? 0 : Math.abs(p.entryPrice - risked) / p.pipSize;
  const { price } = fill;
  const pips = pipsMoved(p, price);
  return {
    id,
    ticket: p.ticket,
    positionId: p.id,
    initialRisk: stopDistance > 0 ? Number((stopDistance * p.pipValue * openingLots(p)).toFixed(2)) : null,
    accountId: p.accountId,
    symbol: p.symbol,
    direction: p.direction,
    lots: Number(lots.toFixed(2)),
    entryPrice: p.entryPrice,
    exitPrice: price,
    openedAt: p.openedAt,
    closedAt: new Date(now).toISOString(),
    pnl: pnlFor(p, price, lots),
    // With no stop there is no R to speak of, and reporting one would invent
    // a denominator.
    rMultiple: stopDistance > 0 ? Number((pips / stopDistance).toFixed(2)) : 0,
    strategyId: p.strategyId,
    exitReason: reason,
    ...(p.entryFill ? { costs: fillCosts(p, p.entryFill, fill, lots) } : {}),
    ...(p.rules ? { rules: p.rules } : {}),
  };
}

/** What the journal keeps about an exit: the result, the costs, the quote. */
export const exitDetails = (t: ClosedTrade, fill: Fill, now: number): SimEvent["details"] => ({
  ticket: t.ticket,
  entry: t.entryPrice,
  exit: t.exitPrice,
  lots: t.lots,
  pnl: t.pnl,
  reason: t.exitReason,
  // Already inside `pnl`.
  "cost.spread": t.costs?.spread ?? null,
  "cost.slippage": t.costs?.slippage ?? null,
  ...fillDetails(fill, now),
  simulated: true,
});

/**
 * Can this position be traded on this quote?
 *
 * One the market has priced is not filled on a modelled price: a desk that
 * lost its feed's credentials would otherwise close real levels at invented ones.
 */
export function positionProblem(
  p: SimulatedPosition,
  q: ExecutableQuote | undefined,
  now: number,
): QuoteProblem | null {
  if (p.priceBasis === "quote" && q?.basis === "modelled") return "quote-source-mismatch";
  return quoteProblem(q, now);
}

/** Close a position, or `lots` of it, on the quote in hand. The caller has checked it. */
export function closeAtMarket(
  p: SimulatedPosition,
  q: ExecutableQuote,
  reason: ClosedTrade["exitReason"],
  now: number,
  id: string,
  assume: ExecutionAssumptions = PAPER_EXECUTION,
  lots = p.lots,
): { trade: ClosedTrade; fill: Fill } {
  const fill = marketFill(p.symbol, q, p.direction === "long", false, assume);
  return { trade: closedTrade(p, fill, lots, reason, now, id), fill };
}

/** The size this position opened at, which is what partial percentages mean. */
function openingLots(p: SimulatedPosition): number {
  return p.initialLots ?? p.lots;
}

/**
 * Advances every position one step against the prices given.
 *
 * Order within a single step matters and is deliberate:
 *
 *   1. Pending orders fill.
 *   2. The stop is checked BEFORE the targets. For a well-formed position a
 *      single price can only satisfy one of the two, so this usually decides
 *      nothing - but where a stop has been dragged past a target and both are
 *      reachable at once, the loss is taken. A step cannot see within itself,
 *      so it must not assume the kind half of an ambiguity it has no evidence
 *      about.
 *   3. Targets fill, in ladder order, each closing its share.
 *   4. Break-even and trailing move the stop for the next step, never this one
 *      - a stop may not jump to a level the price has already passed.
 *   5. The holding-time cap closes whatever is left.
 */
export function runEngine({
  positions,
  book,
  rulesFor,
  mayFill,
  now,
  assume = PAPER_EXECUTION,
  walked = false,
}: SimInput): SimResult {
  const held: SimResult["held"] = [];
  const next: SimulatedPosition[] = [];
  const closed: ClosedTrade[] = [];
  const events: SimEvent[] = [];
  let changed = false;
  let seq = 0;
  const nextId = () => `ct-${now.toString(36)}-${(seq += 1)}`;
  // Accounts holding an open position nobody can price. (Master 04H.2.)
  const frozen = new Set(
    positions
      .filter((p) => p.status !== "Pending" && positionProblem(p, book[p.symbol], now))
      .map((p) => p.accountId),
  );
  // What counts against the desk-wide limit when a resting order fills. A
  // position closed in this step keeps its place until the next one.
  const filled = positions.filter((p) => p.status !== "Pending");

  for (const stored of positions) {
    // A resting order whose strategy may not enter stays on the book, marked
    // and journalled once, and cannot fill. Open positions are never asked.
    const refusal = stored.status === "Pending" ? mayFill(stored) : null;
    let original = stored;
    if (stored.status === "Pending" && (stored.entryBlocked?.reason ?? null) !== refusal) {
      const { entryBlocked: _cleared, ...rest } = stored;
      original = refusal ? { ...rest, entryBlocked: { reason: refusal, since: now } } : rest;
      changed = true;
      if (refusal) {
        events.push({
          type: "signal.rejected",
          severity: "warning",
          message:
            `Simulated ${stored.orderType} ${stored.ticket} on ${stored.symbol} will not fill: ` +
            `${refusalText(refusal)}. It stays on the book until it is cancelled.`,
          details: {
            ticket: stored.ticket,
            decision: refusal,
            strategyId: stored.strategyId,
            strategyKind: stored.rules?.kind ?? null,
            simulated: true,
            realExecution: false,
          },
          accountId: stored.accountId,
          symbol: stored.symbol,
        });
      }
    }
    const quote = book[original.symbol];

    // No quote it could trade on: left exactly as it is, and named. A stop is
    // not filled at a price nobody is offering.
    const problem = positionProblem(original, quote, now);
    if (problem) {
      held.push({ id: original.id, reason: problem });
      next.push(original);
      continue;
    }
    // Marked at what closing it now would fetch.
    const price = quote[sideOf(original.direction === "long", false)];

    let p: SimulatedPosition = {
      ...original,
      currentPrice: Number(price.toFixed(6)),
      ...(quote.basis === "quote" && quote.quotedAt !== null ? { markedAt: quote.quotedAt } : {}),
    };
    if (p.currentPrice !== original.currentPrice) changed = true;

    const rules = rulesFor(p);
    const long = p.direction === "long";

    /* 1. Pending orders ------------------------------------------------- */
    if (p.status === "Pending") {
      // A limit waits for price to come back to it; a stop waits for price to
      // run through it. Both are "has the market reached my level", differing
      // only in which side it must arrive from. The side that opens it.
      const opens = quote[sideOf(long, true)];
      const level = p.entryPrice;
      const fills =
        p.orderType === "Buy Limit" || p.orderType === "Sell Stop"
          ? reached(opens, level, false)
          : p.orderType === "Sell Limit" || p.orderType === "Buy Stop"
            ? reached(opens, level, true)
            : true;
      // A resting order filling is an entry too. It keeps waiting, uncancelled.
      if (!fills || refusal || frozen.has(p.accountId) || overDeskLimit(filled, p.symbol, 1)) {
        next.push(p);
        continue;
      }
      const isStop = p.orderType === "Buy Stop" || p.orderType === "Sell Stop";
      const fill = isStop
        ? marketFill(p.symbol, quote, long, true, assume, level, walked)
        : limitFill(quote, long, true, assume, level);
      p = {
        ...p,
        status: "Open",
        openedAt: new Date(now).toISOString(),
        entryPrice: fill.price,
        entryFill: fill,
        slippagePoints: fill.slippagePoints,
      };
      filled.push(p);
      changed = true;
      events.push({
        type: "order.filled",
        severity: "info",
        message: `Simulated ${p.orderType} ${p.ticket} on ${p.symbol} filled at ${p.entryPrice}.`,
        details: { ticket: p.ticket, entry: p.entryPrice, ...fillDetails(fill, now), simulated: true },
        accountId: p.accountId,
        symbol: p.symbol,
      });
    }

    /* 2. Stop loss ------------------------------------------------------ */
    if (p.stopLoss !== null && reached(price, p.stopLoss, !long)) {
      const reason: ClosedTrade["exitReason"] =
        p.stopSource === "trailing" ? "Trailing stop" : "Stop loss";
      const fill = marketFill(p.symbol, quote, long, false, assume, p.stopLoss, walked);
      const trade = closedTrade(p, fill, p.lots, reason, now, nextId());
      closed.push(trade);
      events.push({
        type: "stop.loss-hit",
        severity: "warning",
        message: `Simulated position ${p.ticket} on ${p.symbol} closed by ${reason.toLowerCase()} at ${trade.exitPrice}, result ${trade.pnl.toFixed(2)}.`,
        details: exitDetails(trade, fill, now),
        accountId: p.accountId,
        symbol: p.symbol,
      });
      changed = true;
      continue;
    }

    /* 3. Take-profit ladder --------------------------------------------- */
    const base = openingLots(p);
    let lots = p.lots;
    let targets: TakeProfitTarget[] = p.takeProfits;
    let tookPartial = false;

    for (let i = 0; i < targets.length; i += 1) {
      const t = targets[i];
      if (t.hit) continue;
      if (!reached(price, t.price, long)) continue;

      // Percentages are of the size the position opened at, so a 50/30/20
      // ladder closes the position exactly once.
      const share = Number(((base * t.closePercent) / 100).toFixed(2));
      const lotsToClose = Math.min(lots, share);
      if (lotsToClose <= 0) continue;

      const fill = limitFill(quote, long, false, assume, t.price);
      const trade = closedTrade(p, fill, lotsToClose, "Take profit", now, nextId());
      closed.push(trade);
      events.push({
        type: "order.partial-tp",
        severity: "success",
        message: `${t.label} hit on simulated ${p.ticket} (${p.symbol}): ${lotsToClose.toFixed(2)} lots closed for ${trade.pnl.toFixed(2)}.`,
        details: { ...exitDetails(trade, fill, now), target: t.label },
        accountId: p.accountId,
        symbol: p.symbol,
      });

      lots = Number((lots - lotsToClose).toFixed(2));
      targets = targets.map((x, j) => (j === i ? { ...x, hit: true } : x));
      tookPartial = true;
      changed = true;
    }

    if (tookPartial) {
      if (lots <= 0.005) continue; // Ladder closed the position outright.
      p = {
        ...p,
        lots,
        takeProfits: targets,
        status: "Partially Closed",
      };
    }

    /* 4. Break-even and trailing ---------------------------------------- */
    const gain = pipsMoved(p, price);
    let stop = p.stopLoss;
    let stopSource = p.stopSource ?? "initial";

    if (rules.breakEven.enabled && gain >= rules.breakEven.triggerPips && stopSource === "initial") {
      const level = Number(
        (p.entryPrice + (long ? 1 : -1) * rules.breakEven.offsetPips * p.pipSize).toFixed(6),
      );
      // Only ever in the position's favour. A break-even rule must not widen a
      // stop that trailing has already tightened past it.
      if (stop === null || reached(level, stop, long)) {
        stop = level;
        stopSource = "break-even";
        changed = true;
        events.push({
          type: "stop.moved",
          severity: "info",
          message: `Stop on simulated ${p.ticket} (${p.symbol}) moved to break-even at ${level}.`,
          details: { ticket: p.ticket, stopLoss: level, rule: "break-even", simulated: true },
          accountId: p.accountId,
          symbol: p.symbol,
        });
      }
    }

    if (rules.trailing.enabled && gain >= rules.trailing.startPips) {
      const level = Number(
        (price - (long ? 1 : -1) * rules.trailing.distancePips * p.pipSize).toFixed(6),
      );
      if (stop === null || reached(level, stop, long)) {
        stop = level;
        stopSource = "trailing";
        changed = true;
      }
    }

    if (stop !== p.stopLoss || stopSource !== (p.stopSource ?? "initial")) {
      p = { ...p, stopLoss: stop, stopSource };
    }

    /* 5. Maximum holding time ------------------------------------------- */
    if (rules.maxHoldingMinutes > 0 && p.status !== "Pending") {
      const heldMs = now - new Date(p.openedAt).getTime();
      if (heldMs >= rules.maxHoldingMinutes * 60_000) {
        const { trade, fill } = closeAtMarket(p, quote, "Time stop", now, nextId(), assume);
        closed.push(trade);
        events.push({
          type: "order.closed",
          severity: "warning",
          message: `Simulated position ${p.ticket} on ${p.symbol} closed on the ${rules.maxHoldingMinutes}-minute holding limit for ${trade.pnl.toFixed(2)}.`,
          details: exitDetails(trade, fill, now),
          accountId: p.accountId,
          symbol: p.symbol,
        });
        changed = true;
        continue;
      }
    }

    next.push(p);
  }

  return { positions: next, closed, events, held, changed: changed || closed.length > 0 };
}

/** Unrealized total for a set of positions, re-exported so callers need one import. */
export { unrealizedPnl };
