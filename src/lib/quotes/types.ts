/**
 * Current market prices for the desk.
 *
 * Separate from the chart's candle types on purpose. A candle is a finished
 * history of a period; a quote is what the market is doing now, and it is what
 * the simulated positions mark against. Conflating them is how a desk ends up
 * marking open risk against a bar that closed four minutes ago.
 */

export interface Quote {
  /** The desk's canonical symbol, e.g. XAUUSD. */
  symbol: string;
  /** The vendor's own name for the instrument, kept for display and support. */
  instrument: string;
  bid: number;
  ask: number;
  /**
   * Midpoint of the top of book.
   *
   * Derived, not quoted: OANDA returns bid and ask ladders and defines no mid,
   * so this is our arithmetic, and the spread below is what the venue actually
   * published. For display and exposure. Nothing fills at it: an order trades
   * on the bid or the ask. See `src/lib/sim/execution.ts`.
   */
  mid: number;
  /** Spread in price units, from the same tick the prices came from. */
  spread: number;
  /** When the venue created this price, in epoch milliseconds. */
  quotedAt: number;
  /**
   * Whether the venue says the instrument can be traded right now — false over
   * a weekend or a market holiday. A price with this false is still a real
   * price, but it is not a tradeable one, and the desk says so.
   */
  tradeable: boolean;
}

export type QuoteFailureKind =
  | "not-configured"
  | "misconfigured"
  | "unauthorized"
  | "rate-limited"
  | "unsupported"
  | "unavailable";

/**
 * What the desk is currently marking against.
 *
 * `simulated` is not a failure — it is the honest state of a desk with no feed
 * configured, and it has to be visibly distinct from `live` rather than quietly
 * identical, because every P&L figure on screen descends from this.
 */
export type FeedStatus = "live" | "stale" | "simulated";

/**
 * Why a symbol's price cannot be traded on. Each is also an entry refusal.
 */
export type QuoteProblem =
  /** The feed did not mention the symbol. */
  | "quote-missing"
  /** A bid without an ask, or the reverse. */
  | "quote-side-missing"
  /** Not positive, crossed, or stamped in the future. */
  | "quote-invalid"
  /** Not on the instrument's published precision, or too coarse for a point. */
  | "quote-precision"
  | "quote-stale"
  | "quote-untradeable"
  /** A position priced by the market may not be filled on a modelled price. */
  | "quote-source-mismatch";

/** How old a live quote may be before the desk refuses to trade on it. */
export const QUOTE_STALE_MS = 20_000;

export interface QuoteSnapshot {
  quotes: Record<string, Quote>;
  /** Canonical symbols the configured feed cannot price. */
  unsupported: string[];
  /** Symbols whose price arrived and was refused, and why. */
  problems?: Record<string, QuoteProblem>;
  /** When this snapshot was taken, in epoch milliseconds. */
  fetchedAt: number;
  source: string;
}

export class QuoteFeedError extends Error {
  readonly kind: QuoteFailureKind;

  constructor(kind: QuoteFailureKind, message: string) {
    super(message);
    this.name = "QuoteFeedError";
    this.kind = kind;
  }
}
