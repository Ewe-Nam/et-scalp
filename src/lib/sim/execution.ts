/**
 * What a simulated order pays, and the record of why.
 *
 * One set of rules for the paper desk and for the historical replay: a long
 * buys at the ask and sells at the bid, a short sells at the bid and buys back
 * at the ask. The spread is therefore paid by the prices themselves, once per
 * round trip, and is never subtracted a second time. Slippage is a separate,
 * stated assumption on top.
 *
 * Without a current, two-sided, tradeable quote there is no fill at all.
 *
 * Paper trading only. Nothing here can reach a broker.
 */

import { symbolMeta } from "../mock/symbols";
import { QUOTE_STALE_MS, type FeedStatus, type Quote, type QuoteProblem } from "../quotes/types";

export interface ExecutionAssumptions {
  /** Named on every fill, so a record says which rules priced it. */
  version: string;
  /**
   * Added against the order on market entries, stops, time stops and manual
   * closes. Targets are resting limits and take none. An assumption: nothing
   * in this project has measured slippage.
   */
  slippagePoints: number;
}

/**
 * What the paper desk assumes.
 *
 * Latency: none is added. An order fills on the quote the desk holds when it
 * decides, which may be up to `QUOTE_STALE_MS` old; each fill records that age.
 */
export const PAPER_EXECUTION: ExecutionAssumptions = {
  version: "paper-exec-1",
  slippagePoints: 5,
};

/** Both sides of the market, and where they came from. */
export interface ExecutableQuote {
  bid: number;
  ask: number;
  /** When the venue made the price. Null only for a modelled one. */
  quotedAt: number | null;
  tradeable: boolean;
  /** `candle` is a bar's bid and ask: the order of prices inside it is unknown. */
  basis: "quote" | "modelled" | "candle";
}

export type ExecutionBook = Readonly<Record<string, ExecutableQuote>>;

/** Everything needed to work a fill out again by hand. */
export interface Fill {
  model: string;
  basis: ExecutableQuote["basis"];
  /** Which side of the quote the order traded on. */
  side: "bid" | "ask";
  bid: number;
  ask: number;
  quotedAt: number | null;
  /** The stop, target or limit that caused it. Null for a market order. */
  level: number | null;
  slippagePoints: number;
  price: number;
}

export const pointSize = (symbol: string): number => symbolMeta(symbol).pipSize / 10;

/**
 * Spread in the desk's points, to a tenth.
 *
 * Not rounded to a whole point: 55.4 is over a limit of 55.
 */
export const spreadPoints = (symbol: string, bid: number, ask: number): number =>
  Number(((ask - bid) / pointSize(symbol)).toFixed(1));

export const mid = (q: Pick<ExecutableQuote, "bid" | "ask">): number =>
  Number(((q.bid + q.ask) / 2).toFixed(6));

/** Why an order cannot fill on this quote, or null when it can. */
export function quoteProblem(q: ExecutableQuote | undefined, now: number): QuoteProblem | null {
  if (!q) return "quote-missing";
  if (!Number.isFinite(q.bid) || !Number.isFinite(q.ask)) return "quote-side-missing";
  if (q.bid <= 0 || q.ask < q.bid) return "quote-invalid";
  if (q.basis === "modelled") return null;
  if (q.quotedAt === null || !(now - q.quotedAt <= QUOTE_STALE_MS)) return "quote-stale";
  // Clocks differ by seconds. More than that is a bad timestamp, and it would
  // otherwise look fresh for as long as it stayed ahead.
  if (q.quotedAt - now > QUOTE_STALE_MS) return "quote-invalid";
  if (!q.tradeable) return "quote-untradeable";
  return null;
}

/** A feed's quote, as the desk may trade on it. */
export const fromFeed = (q: Pick<Quote, "bid" | "ask" | "quotedAt" | "tradeable">): ExecutableQuote => ({
  bid: q.bid,
  ask: q.ask,
  quotedAt: q.quotedAt,
  tradeable: q.tradeable,
  basis: "quote",
});

/** A modelled price given the symbol's typical spread. Invented, and says so. */
export function modelledQuote(symbol: string, price: number, points: number): ExecutableQuote {
  const half = (points * pointSize(symbol)) / 2;
  return {
    bid: Number((price - half).toFixed(6)),
    ask: Number((price + half).toFixed(6)),
    quotedAt: null,
    tradeable: true,
    basis: "modelled",
  };
}

/** The same, read from a desk. */
export const bookFor = (desk: {
  feed: {
    status: FeedStatus;
    quotes: Readonly<Record<string, Quote>>;
    problems?: Readonly<Record<string, QuoteProblem>>;
  };
  simPrices: Readonly<Record<string, number>>;
}): ExecutionBook =>
  executionBook({
    feed: desk.feed.status,
    // A symbol whose price was refused has none, whatever came with it.
    quotes: Object.fromEntries(
      Object.entries(desk.feed.quotes).filter(([s]) => !desk.feed.problems?.[s]),
    ),
    modelled: desk.simPrices,
  });

/**
 * Every symbol the desk could trade on right now.
 *
 * Empty while the feed is failing. The modelled prices are for a desk that has
 * no feed, and must never stand in for one that has lost it.
 */
export function executionBook(input: {
  feed: FeedStatus;
  quotes: Readonly<Record<string, Quote>>;
  modelled: Readonly<Record<string, number>>;
}): ExecutionBook {
  if (input.feed === "stale") return {};
  if (input.feed === "live") {
    return Object.fromEntries(Object.entries(input.quotes).map(([s, q]) => [s, fromFeed(q)]));
  }
  return Object.fromEntries(
    Object.entries(input.modelled).map(([s, p]) => [
      s,
      modelledQuote(s, p, symbolMeta(s).typicalSpreadPoints),
    ]),
  );
}

/** The side a position of this direction opens on, or closes on. */
export const sideOf = (long: boolean, opening: boolean): "bid" | "ask" =>
  long === opening ? "ask" : "bid";

/**
 * Price an order that trades now.
 *
 * `level` is a stop's own price. The fill is then the worse of the level and
 * the quote, because a stop that is found crossed fills where the market is.
 * `walked` says the prices were seen in between, as inside a bar, so the level
 * itself did trade.
 */
export function marketFill(
  symbol: string,
  q: ExecutableQuote,
  long: boolean,
  opening: boolean,
  assume: ExecutionAssumptions,
  level: number | null = null,
  walked = false,
): Fill {
  const side = sideOf(long, opening);
  // Buying is worse when higher, selling when lower.
  const worse = side === "ask" ? 1 : -1;
  let base = q[side];
  if (level !== null && (walked || (base - level) * worse < 0)) base = level;
  return {
    model: assume.version,
    basis: q.basis,
    side,
    bid: q.bid,
    ask: q.ask,
    quotedAt: q.quotedAt,
    level,
    slippagePoints: assume.slippagePoints,
    price: Number((base + worse * assume.slippagePoints * pointSize(symbol)).toFixed(6)),
  };
}

/** Price a resting limit or target: at its own level, never better, no slippage. */
export function limitFill(
  q: ExecutableQuote,
  long: boolean,
  opening: boolean,
  assume: ExecutionAssumptions,
  level: number,
): Fill {
  return {
    model: assume.version,
    basis: q.basis,
    side: sideOf(long, opening),
    bid: q.bid,
    ask: q.ask,
    quotedAt: q.quotedAt,
    level,
    slippagePoints: 0,
    price: Number(level.toFixed(6)),
  };
}

/**
 * What the spread and slippage took from a round trip, in account currency.
 *
 * For reading only. Both are already inside the result, because both prices
 * were on the side the order trades on.
 */
export function fillCosts(
  p: { symbol: string; pipSize: number; pipValue: number },
  entry: Fill,
  exit: Fill,
  lots: number,
): { spread: number; slippage: number } {
  const perPrice = (p.pipValue * lots) / p.pipSize;
  const half = (f: Fill) => (f.ask - f.bid) / 2;
  return {
    spread: Number(((half(entry) + half(exit)) * perPrice).toFixed(2)),
    slippage: Number(
      ((entry.slippagePoints + exit.slippagePoints) * pointSize(p.symbol) * perPrice).toFixed(2),
    ),
  };
}

/** A fill as flat journal fields. The journal is where the full trace is kept. */
export function fillDetails(f: Fill, now: number): Record<string, string | number | null> {
  return {
    "fill.model": f.model,
    "fill.basis": f.basis,
    "fill.side": f.side,
    "fill.bid": f.bid,
    "fill.ask": f.ask,
    "fill.quotedAt": f.quotedAt === null ? null : new Date(f.quotedAt).toISOString(),
    "fill.quoteAgeMs": f.quotedAt === null ? null : now - f.quotedAt,
    "fill.level": f.level,
    "fill.assumedSlippagePoints": f.slippagePoints,
    "fill.price": f.price,
  };
}
