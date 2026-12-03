import { unrealizedPnl } from "../metrics";
import type {
  ClosedTrade,
  JournalEventType,
  RiskRuleSet,
  SimulatedPosition,
  TakeProfitTarget,
} from "../types";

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
 * What it does NOT model, stated plainly because the numbers it produces look
 * like trading results:
 *
 *   - Fills happen exactly at the trigger level. No slippage, no gap through a
 *     stop, no partial fill, no requote. A real venue is worse than this.
 *   - Exits trigger on the same mark the position is valued at, not on the bid
 *     or ask it would really close against, so the spread is not charged twice.
 *   - There is no commission, swap or financing cost.
 *
 * Every one of those omissions flatters the result. This is a simulation for
 * exercising an interface, not an estimate of what a strategy would earn.
 */

/** A price per canonical symbol. A symbol absent here is simply not evaluated. */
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
  /** False when nothing at all moved, so the caller can skip the state write. */
  changed: boolean;
}

export interface SimInput {
  positions: SimulatedPosition[];
  prices: PriceMap;
  /** Effective rules for one position, already resolved through the scope chain. */
  rulesFor: (p: SimulatedPosition) => RiskRuleSet;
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
  price: number,
  lots: number,
  reason: ClosedTrade["exitReason"],
  now: number,
  id: string,
): ClosedTrade {
  const stopDistance =
    p.stopLoss === null ? 0 : Math.abs(p.entryPrice - p.stopLoss) / p.pipSize;
  const pips = pipsMoved(p, price);
  return {
    id,
    ticket: p.ticket,
    accountId: p.accountId,
    symbol: p.symbol,
    direction: p.direction,
    lots: Number(lots.toFixed(2)),
    entryPrice: p.entryPrice,
    exitPrice: Number(price.toFixed(6)),
    openedAt: p.openedAt,
    closedAt: new Date(now).toISOString(),
    pnl: pnlFor(p, price, lots),
    // R is measured against the stop the position actually carried. With no
    // stop there is no R to speak of, and reporting one would invent a
    // denominator.
    rMultiple: stopDistance > 0 ? Number((pips / stopDistance).toFixed(2)) : 0,
    strategyId: p.strategyId,
    exitReason: reason,
  };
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
export function runEngine({ positions, prices, rulesFor, now }: SimInput): SimResult {
  const next: SimulatedPosition[] = [];
  const closed: ClosedTrade[] = [];
  const events: SimEvent[] = [];
  let changed = false;
  let seq = 0;
  const nextId = () => `ct-${now.toString(36)}-${(seq += 1)}`;

  for (const original of positions) {
    const price = prices[original.symbol];

    // Not priced by the feed: left exactly as it is. The desk tags these
    // "Held" rather than advancing them against a price it does not have.
    if (price === undefined || !Number.isFinite(price)) {
      next.push(original);
      continue;
    }

    let p: SimulatedPosition = { ...original, currentPrice: Number(price.toFixed(6)) };
    if (p.currentPrice !== original.currentPrice) changed = true;

    const rules = rulesFor(p);
    const long = p.direction === "long";

    /* 1. Pending orders ------------------------------------------------- */
    if (p.status === "Pending") {
      // A limit waits for price to come back to it; a stop waits for price to
      // run through it. Both are "has the market reached my level", differing
      // only in which side it must arrive from.
      const fills =
        p.orderType === "Buy Limit" || p.orderType === "Sell Stop"
          ? reached(price, p.entryPrice, false)
          : p.orderType === "Sell Limit" || p.orderType === "Buy Stop"
            ? reached(price, p.entryPrice, true)
            : true;
      if (!fills) {
        next.push(p);
        continue;
      }
      p = { ...p, status: "Open", openedAt: new Date(now).toISOString() };
      changed = true;
      events.push({
        type: "order.filled",
        severity: "info",
        message: `Simulated ${p.orderType} ${p.ticket} on ${p.symbol} filled at ${p.entryPrice}.`,
        details: { ticket: p.ticket, entry: p.entryPrice, simulated: true },
        accountId: p.accountId,
        symbol: p.symbol,
      });
    }

    /* 2. Stop loss ------------------------------------------------------ */
    if (p.stopLoss !== null && reached(price, p.stopLoss, !long)) {
      const reason: ClosedTrade["exitReason"] =
        p.stopSource === "trailing" ? "Trailing stop" : "Stop loss";
      // Filled at the stop, not at the price that triggered it. The gap
      // between the two is the slippage this build does not model.
      const trade = closedTrade(p, p.stopLoss, p.lots, reason, now, nextId());
      closed.push(trade);
      events.push({
        type: "stop.loss-hit",
        severity: "warning",
        message: `Simulated position ${p.ticket} on ${p.symbol} closed by ${reason.toLowerCase()} at ${trade.exitPrice}, result ${trade.pnl.toFixed(2)}.`,
        details: { ticket: p.ticket, exit: trade.exitPrice, pnl: trade.pnl, reason, simulated: true },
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

      const trade = closedTrade(p, t.price, lotsToClose, "Take profit", now, nextId());
      closed.push(trade);
      events.push({
        type: "order.partial-tp",
        severity: "success",
        message: `${t.label} hit on simulated ${p.ticket} (${p.symbol}): ${lotsToClose.toFixed(2)} lots closed for ${trade.pnl.toFixed(2)}.`,
        details: { ticket: p.ticket, target: t.label, exit: t.price, pnl: trade.pnl, simulated: true },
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
        const trade = closedTrade(p, price, p.lots, "Time stop", now, nextId());
        closed.push(trade);
        events.push({
          type: "order.closed",
          severity: "warning",
          message: `Simulated position ${p.ticket} on ${p.symbol} closed on the ${rules.maxHoldingMinutes}-minute holding limit for ${trade.pnl.toFixed(2)}.`,
          details: { ticket: p.ticket, exit: trade.exitPrice, pnl: trade.pnl, reason: "Time stop", simulated: true },
          accountId: p.accountId,
          symbol: p.symbol,
        });
        changed = true;
        continue;
      }
    }

    next.push(p);
  }

  return { positions: next, closed, events, changed: changed || closed.length > 0 };
}

/** Unrealized total for a set of positions, re-exported so callers need one import. */
export { unrealizedPnl };
