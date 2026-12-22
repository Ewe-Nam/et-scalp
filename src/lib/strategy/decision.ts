/**
 * What the desk decided about an entry, and why.
 *
 * One record per symbol an account looked at, or one for the account when it
 * was refused before any symbol was. It goes to two existing places: the
 * account's own loop state, which holds the latest answer, and the journal,
 * which holds the ones worth keeping.
 */

import type { AdmissionBlock } from "../sim/admit";
import type { FeedStatus, QuoteProblem } from "../quotes/types";
import type { StrategyKind, Timeframe } from "../types";
import { UNMANAGED_NOTICE_MS } from "../valuation";
import { TIMEFRAME_MS, type CandleRefusal } from "./market-data";
import type { Conditions, RuleRefusal, Side } from "./rules";
import type { NewsDetails, NewsRefusal } from "../news/calendar";
import type { PermissionRefusal } from "./sessions";

export type EntryRefusal =
  | AdmissionBlock
  | PermissionRefusal
  | NewsRefusal
  | RuleRefusal
  | CandleRefusal
  /** No operator has approved the strategies' thresholds. */
  | "parameters-not-approved"
  | QuoteProblem
  /** The price feed is failing. Nothing on the desk has a price. */
  | "market-data-unavailable"
  | "spread-unavailable"
  /** This account already entered on this bar's signal. */
  | "signal-already-used";

export interface EntryDecision {
  strategyId: string;
  kind: StrategyKind;
  timeframe: Timeframe;
  /** Null on a legacy route, which has no assignment to name. */
  assignmentId: string | null;
  configFingerprint: string | null;
  /** Which parameter set was applied; null when none was. */
  parameters: string | null;
  /** The account's blackout switch. Off means nothing guards against news. */
  newsBlackout: boolean;
  /** What the calendar said, from `newsGuard`. Absent on older records. */
  news?: NewsDetails;
  /** Null when the account was refused before a symbol was considered. */
  symbol: string | null;
  side: Side | null;
  /** Null means the entry was taken. */
  reason: EntryRefusal | null;
  /** Where the price came from: live, or modelled. */
  feed: FeedStatus;
  candleSource: string | null;
  candleMode: "live" | "simulated" | null;
  /** When the bar the decision was made on closed. */
  barClosedAt: number | null;
  conditions: Conditions;
}

/** The latest decision, and what the journal has already been told. */
export interface RecordedDecision extends EntryDecision {
  at: number;
  journalled: { key: string; at: number } | null;
}

const TEXT: Record<EntryRefusal, string> = {
  "no-strategy": "no strategy is assigned",
  "strategy-retired": "its strategy type is retired and may not open new positions",
  "strategy-not-approved": "no approved strategy type can be tied to it",
  "no-eligible-account": "the account is not enabled for the simulated bot",
  "account-not-connected": "the account is not connected",
  "max-open-positions": "the open-position limit is reached",
  "max-open-setups": "the open-setup limit is reached",
  "max-trades-per-hour": "the hourly trade limit is reached",
  "max-orders-per-minute": "the per-minute order limit is reached",
  cooldown: "the cooldown since the last entry has not passed",
  "symbol-not-priced": "the desk has no price for the symbol",
  "spread-too-wide": "the spread is wider than the limit",
  "exposure-cap": "the exposure limit would be exceeded",
  "automation-not-permitted": "the account is not permitted to be automated",
  "unsafe-risk-config": "the risk configuration could not be resolved safely",
  "account-valuation-frozen":
    "risk admission is unavailable because the account's valuation is not current; an open position has no usable price",
  "config-incomplete": "the strategy configuration is incomplete",
  "no-trading-hours": "no session or custom window is selected",
  "outside-session": "none of the selected sessions is open",
  "outside-custom-window": "the time is outside the custom window (UTC)",
  "direction-not-allowed": "the setup is in a direction the configuration does not allow",
  "news-feed-unavailable":
    "news blackout is on and no economic calendar is available, so the desk cannot tell whether an event is near",
  "news-feed-stale":
    "news blackout is on and the economic calendar is too old to rely on",
  "news-data-invalid":
    "news blackout is on and the economic calendar or its settings could not be read",
  "news-coverage-incomplete":
    "news blackout is on and the economic calendar does not cover this time, or has days missing",
  "news-event-blackout": "a scheduled economic event is inside its blackout window",
  "no-setup": "the entry conditions are not met",
  "ambiguous-setup": "the bars match a buy and a sell setup at once",
  "trend-filter": "the setup is not aligned with the higher-timeframe trend",
  "volatility-filter": "recent range is outside its normal bounds",
  "candles-unavailable": "no candle data is available",
  "candle-source-mismatch": "the candle data is not from the feed that prices the desk",
  "candles-malformed": "the candle data is malformed",
  "candles-insufficient": "there are not enough completed candles",
  "candles-stale": "the newest completed candle is too old",
  "candle-gap": "the newest candles are not consecutive",
  "parameters-not-approved": "the strategy thresholds are awaiting the operator's approval",
  "market-data-unavailable": "the price feed is not answering, so nothing can be priced",
  "quote-missing": "the feed sent no price for the symbol",
  "quote-side-missing": "the feed sent a bid without an ask, or an ask without a bid",
  "quote-invalid": "the feed's bid and ask are not usable: not positive, crossed, or wrongly dated",
  "quote-precision": "the price is not on the precision the venue publishes, or is too coarse to measure in points",
  "quote-source-mismatch": "the position was priced by the market and only a modelled price is available",
  "quote-stale": "the latest price is too old",
  "quote-untradeable": "the venue reports the symbol as not tradeable",
  "spread-unavailable": "the feed published no spread",
  "signal-already-used": "this candle's signal has already been traded",
};

export const refusalText = (reason: EntryRefusal): string => TEXT[reason];

/** Refusals of a setup that did appear. Each bar's is its own story. */
const OF_A_SETUP: ReadonlySet<EntryRefusal> = new Set<EntryRefusal>([
  "direction-not-allowed",
  "ambiguous-setup",
  "trend-filter",
  "volatility-filter",
  "spread-too-wide",
  "exposure-cap",
]);

/** The ordinary condition of a desk that is working. Never journalled. */
const QUIET: ReadonlySet<EntryRefusal> = new Set<EntryRefusal>([
  "no-setup",
  "cooldown",
  "signal-already-used",
  "symbol-not-priced",
]);

/**
 * Which event, and when. By the provider's id where there is one. FMP has
 * none, so there it is what the event is called and the currency it moves.
 */
export const newsEventKey = (news: NewsDetails | undefined): string =>
  `${news?.newsOccurrenceId ?? `${news?.newsTitle}|${news?.newsCurrency}`}@${news?.newsScheduledAt}`;

/**
 * Should this refusal go to the journal, and under what key?
 *
 * The loop runs every few seconds and a journal row per tick would bury
 * everything else. So a standing condition is written once until it changes,
 * a refused setup once per bar, and in either case no more than one row per
 * symbol per bar interval.
 */
export function journalKey(
  d: EntryDecision,
  last: RecordedDecision["journalled"],
  now: number,
): string | null {
  if (d.reason === null || QUIET.has(d.reason)) return null;
  const frozen = d.reason === "account-valuation-frozen";
  // The block is immediate. The line waits as long as the position's own does,
  // or a quiet market would write one at every short gap.
  if (frozen && !(now - Date.parse(String(d.conditions.frozenSince)) > UNMANAGED_NOTICE_MS)) return null;
  // An event is its own story, and so is the same event moved to a new time.
  const key =
    d.reason === "news-event-blackout"
      ? `${d.reason}@${newsEventKey(d.news)}`
      : OF_A_SETUP.has(d.reason)
        ? `${d.reason}@${d.barClosedAt}`
        : frozen
          ? `${d.reason}@${d.conditions.frozenSymbols}`
          : d.reason;
  if (last?.key === key) return null;
  const interval = TIMEFRAME_MS[d.timeframe] ?? TIMEFRAME_MS["1m"];
  if (last && now - last.at < interval) return null;
  return key;
}

/** The decision as a flat journal payload. */
export function decisionDetails(d: EntryDecision): Conditions {
  const conditions = Object.fromEntries(
    Object.entries(d.conditions).map(([k, v]) => [`condition.${k}`, v]),
  );
  return {
    strategyId: d.strategyId,
    strategyKind: d.kind,
    timeframe: d.timeframe,
    assignmentId: d.assignmentId,
    configFingerprint: d.configFingerprint,
    parameters: d.parameters,
    newsBlackout: d.newsBlackout,
    ...d.news,
    side: d.side,
    decision: d.reason ?? "entry",
    priceFeed: d.feed,
    candleSource: d.candleSource,
    candleMode: d.candleMode,
    candleClosedAt: d.barClosedAt === null ? null : new Date(d.barClosedAt).toISOString(),
    ...conditions,
  };
}
