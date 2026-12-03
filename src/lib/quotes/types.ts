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
  /**
   * The price open positions are marked against.
   *
   * The last traded price, not a midpoint. The vendor publishes no two-sided
   * quote on this plan, and naming the field `mid` would assert a symmetry
   * around a spread that was never quoted.
   */
  price: number;
  /**
   * Top of book, where the vendor publishes it.
   *
   * Null rather than a copy of `price` when it does not. A bid equal to an ask
   * is a claim that the spread is zero, which is never true of a real market;
   * the desk would show a position opening at break-even and a cost of trading
   * that does not exist.
   */
  bid: number | null;
  ask: number | null;
  /** Spread in price units, null when the two sides were not quoted. */
  spread: number | null;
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

export interface QuoteSnapshot {
  quotes: Record<string, Quote>;
  /** Canonical symbols the configured feed cannot price. */
  unsupported: string[];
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
