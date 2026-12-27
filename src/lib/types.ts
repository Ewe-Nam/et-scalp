import type { QuoteProblem } from "./quotes/types";
import type { Fill } from "./sim/execution";

/**
 * ET Scalp — core domain model.
 *
 * PHASE 1 SCOPE: every value in this model describes *simulated* (paper) activity.
 * No type here carries broker credentials, and nothing in this model is ever sent
 * to a broker. See README.md ("Integration boundaries") for where real adapters land.
 */

/* ------------------------------------------------------------------ accounts */

export type Platform = "MT4" | "MT5" | "cTrader" | "Match-Trader";
export const PLATFORMS: Platform[] = ["MT4", "MT5", "cTrader", "Match-Trader"];

/** A desk account is either an ordinary broker account or a prop-firm account. */
export type AccountKind = "broker" | "prop-firm";

export type TradingMode = "Paper" | "Live";
export type ConnectionStatus = "Connected" | "Delayed" | "Disconnected";

export interface SymbolMapping {
  id: string;
  /** Canonical symbol used across the desk, e.g. XAUUSD */
  canonical: string;
  /** Broker-specific instrument name, e.g. XAUUSDm */
  brokerSymbol: string;
}

/** What an account's equity has done, which closed trades alone cannot show. */
export interface EquityHistory {
  /** Highest equity recorded. A balance the operator edits moves it by the same amount. */
  peak: number;
  peakAt: string;
  /** Largest fall from a peak, in money. */
  maxDrawdown: number;
  /** Largest fall as a percentage of the peak it fell from. */
  maxDrawdownPct: number;
  /** When recording began. Open losses before this were never kept. */
  since: string;
}

export interface BrokerAccount {
  id: string;
  kind: AccountKind;
  /** Prop-firm provider id — see src/lib/compliance/providers.ts. Null for broker accounts. */
  providerId: string | null;
  broker: string;
  platform: Platform;
  label: string;
  mode: TradingMode;
  status: ConnectionStatus;
  server: string;
  /** Displayed masked by default. Mock data only — never a real credential. */
  accountId: string;
  currency: string;
  balance: number;
  equity: number;
  freeMargin: number;
  leverage: number;
  symbolMap: SymbolMapping[];
  enabled: boolean;
  /**
   * Highest equity and largest fall so far, open positions included. Kept by
   * the desk on every mark and never taken from a client. Absent until the
   * first mark after Master 28.
   */
  equityHistory?: EquityHistory;
  /** ISO timestamp of the last simulated data refresh. */
  lastUpdate: string;
  notes?: string;
  /**
   * Operator opt-in to the *simulated* bot controls for this account. Always
   * starts false; enabling it requires an explicit confirmation.
   */
  automationEnabled: boolean;
  /** Present on prop-firm accounts. Entirely operator-maintained. */
  compliance?: ComplianceProfile;

  /* ----------------------------------------- added in Master 04C (Phase A1) */

  /**
   * Whether automation is permitted, as opposed to switched on.
   *
   * Optional because desks stored before Phase A1 do not carry it, and every
   * reader goes through `eligibilityOf()`, which reads a missing value as
   * `unverified` — manual-only. That follows the same pattern as
   * `DeskData.engine`: additive, accessor-mediated, and defaulting to the
   * restrictive answer rather than the convenient one.
   */
  automationEligibility?: AutomationEligibility;
  /**
   * The one execution path authorised for this account.
   *
   * Read-only in Phase A1 — nothing executes on it yet.
   */
  transport?: AccountTransport;
  /** Margin currently committed, in account currency. */
  marginUsed?: number;
}

/* ------------------------------------------------------------- compliance */

/**
 * SCOPE NOTE — nothing in this section is legal, regulatory, broker or
 * prop-firm advice. Every field records what the *operator* entered and
 * confirmed. Program rules differ by provider, program, country, account size
 * and platform, and they change. The desk surfaces these settings for review;
 * it never verifies them against a provider.
 */

export type AddonState = "yes" | "no" | "unknown";

/** Operator-maintained review state for a prop-firm account. */
export type ComplianceReviewState =
  | "review-required"
  | "configured-eligible"
  | "restricted";

/** Overall status shown in the UI, derived from the profile and the rule run. */
export type ComplianceStatus =
  | "Eligible"
  | "Review Required"
  | "Restricted"
  | "Rule Breach";

export interface ComplianceProfile {
  providerId: string;
  /** Program / account type as the provider names it, entered by the operator. */
  program: string;
  /** Evaluation or funded phase, as the operator understands it. */
  phase: string;
  accountSize: number;
  platform: Platform;
  /** Account jurisdiction or region. */
  region: string;
  eaAddon: AddonState;
  vpsAddon: AddonState;
  /** The operator states they checked the provider's current rules themselves. */
  rulesConfirmed: boolean;
  /** When the operator last verified those rules. Null until they do. */
  lastVerified: string | null;
  /** Operator-supplied link or reference to the official rule source. */
  ruleSourceRef: string;
  reviewState: ComplianceReviewState;
  notes?: string;
}

/* ------------------------------------------------------------- rule engine */

export type RuleSeverity = "warning" | "blocking";
export type RuleScopeKind = "global" | "provider" | "account" | "strategy" | "symbol";
export type RuleOutcome = "pass" | "warn" | "block" | "unknown" | "not-applicable";
export type RuleValueKind = "none" | "number" | "boolean" | "text";

/** Stable identifiers the evaluator switches on. */
export type RuleKey =
  | "paper-trading-only"
  | "account-eligibility-review"
  | "platform-permitted"
  | "ea-addon-confirmed"
  | "min-holding-time"
  | "max-trades-per-hour"
  | "max-orders-per-minute"
  | "no-tick-scalping"
  | "no-copy-trading"
  | "no-cross-account-hedging"
  | "no-third-party-messaging"
  | "strategy-identity-required"
  | "daily-loss-cap"
  | "max-drawdown-cap"
  | "account-exposure-cap"
  | "vps-agent-health";

export interface ComplianceRule {
  id: string;
  key: RuleKey;
  name: string;
  description: string;
  enabled: boolean;
  severity: RuleSeverity;
  scope: { kind: RuleScopeKind; key?: string };
  /** Operator-supplied reference for where this rule came from. */
  source: string;
  lastVerified: string | null;
  /** Editable threshold, where the rule has one. */
  value: number | string | boolean | null;
  valueKind: RuleValueKind;
  unit?: string;
  /**
   * Locked rules cannot be edited or disabled. In this build only the
   * paper-trading safety restriction is locked.
   */
  locked?: boolean;
}

export interface RuleResult {
  rule: ComplianceRule;
  outcome: RuleOutcome;
  /** What the evaluator observed, in plain language. */
  detail: string;
  /** What the operator can do about it. */
  remedy?: string;
  /**
   * What the account's *simulated activity* showed, where the rule is measured
   * against behaviour and not only against configuration.
   */
  evidence?: string;
}

export interface ComplianceEvaluation {
  status: ComplianceStatus;
  /** One qualified line explaining the status. */
  statusDetail: string;
  results: RuleResult[];
  passed: RuleResult[];
  warnings: RuleResult[];
  blocks: RuleResult[];
  unknowns: RuleResult[];
  /** True only when no blocking rule fails for this account. */
  startPermitted: boolean;
  blockedReasons: string[];
  lastVerified: string | null;
}

/** Automation posture a provider policy assigns to a platform. */
export type PlatformAutomation = "automation-capable" | "manual-only";

export interface PlatformPolicy {
  automation: PlatformAutomation;
  note: string;
  /** True once the operator has changed the shipped default themselves. */
  userOverridden: boolean;
  updatedAt: string | null;
}

/**
 * How confident we are that a restriction reflects the provider's actual
 * current terms.
 *
 * Nothing is `verified` because it was read on a blog. `reported` means a
 * source stated it; `disputed` means sources contradict each other. Both of
 * those still restrict — see `ProviderRestriction.appliesWhileUnverified`.
 *
 * **This is a claim about the statement, not about any account.** `verified`
 * here means "we are confident the provider's terms say this", which is a
 * reason to enforce the restriction, not to lift it. Whether one account
 * satisfies the restriction is a separate question answered only by a
 * `RestrictionEvidence` record bound to that provider and that account.
 * Treating the two as the same thing meant a registry edit could grant
 * automation across every account at once; `pendingRestrictions()` no longer
 * reads this field at all.
 */
export type RestrictionConfidence = "verified" | "reported" | "disputed";

/**
 * A provider term that constrains automation, recorded without asserting it
 * as fact.
 *
 * This type exists so that a disputed rule — FundedNext's reported account
 * size cap being the live example — can restrict automation without the
 * number being written into the code as established truth. The statement is
 * prose, the confidence is explicit, and the operator acknowledges the
 * restriction per account rather than the desk silently applying a threshold
 * nobody has confirmed.
 */
export interface ProviderRestriction {
  /** Which compliance rule this bears on. */
  key: RuleKey;
  /** What the restriction is believed to be, in the provider's own terms. */
  statement: string;
  confidence: RestrictionConfidence;
  /** Where the operator can check it. */
  sourceRef: string;
  /**
   * Whether the restriction applies while its confidence is below `verified`.
   *
   * Always true in this build. Verification can lift a restriction; it can
   * never impose one retroactively, so the conservative reading governs by
   * construction.
   */
  appliesWhileUnverified: boolean;
  /**
   * What would actually settle this restriction for one account.
   *
   * Written for the operator, and deliberately specific: "the provider
   * confirmed X in writing" rather than "verified". A restriction is only
   * lifted by a `RestrictionEvidence` record, never by acknowledgement, so
   * this is the text that tells someone what they have to go and obtain.
   */
  evidenceRequirement: string;
}

/**
 * The execution path an account uses.
 *
 * `none` is the honest default: an account ET Scalp monitors but has no
 * authorised way to act on. Exactly one transport per account — two paths to
 * one account is how one intent becomes two orders.
 */
export type AccountTransport = "none" | "exness-rest" | "mt5-terminal";

export interface TransportPolicy {
  automation: PlatformAutomation;
  note: string;
}

export interface ProviderPolicy {
  id: string;
  name: string;
  /** Short, factual description. No marketing language. */
  summary: string;
  platforms: Record<Platform, PlatformPolicy>;
  programs: string[];
  phases: string[];
  accountSizes: number[];
  regions: string[];
  /** Where the operator should check the authoritative rules. */
  ruleSourceHint: string;
  /** Broker or prop firm. Optional: desks stored before Master 04C lack it. */
  kind?: AccountKind;
  /**
   * Automation posture per execution transport, where the provider's answer
   * depends on how it is reached rather than on which platform it runs.
   *
   * Exness is the case this exists for: its REST API and an MT5 terminal are
   * different permissions over the same account. A provider that declares
   * this map requires its accounts to name a transport, and a transport it
   * does not declare is refused.
   */
  transports?: Partial<Record<AccountTransport, TransportPolicy>>;
  /** Terms that constrain automation pending verification. */
  restrictions?: ProviderRestriction[];
}

/* ------------------------------------------------------ automation eligibility */

/**
 * Whether automation is *permitted* on an account.
 *
 * Distinct from `BrokerAccount.automationEnabled`, which is the operator's
 * switch. The switch says "I want this"; the posture says "this is allowed".
 * Both are required, and the posture is never derived from a default — an
 * account whose eligibility nobody recorded is `unverified`, which is
 * manual-only.
 */
export type AutomationPosture =
  | "eligible"
  | "manual-only"
  | "read-only"
  | "unverified";

/**
 * Evidence that one provider restriction was actually checked.
 *
 * The distinction this type exists to enforce: **acknowledgement is not
 * verification**. Phase A1 let a restriction fall away as soon as its key
 * appeared in `acknowledgedRestrictions`, which meant an operator could
 * tick past a disputed FundedNext term without ever contacting FundedNext.
 * Reading a warning and checking a fact are different acts, and only the
 * second one may lift anything.
 *
 * So a restriction is resolved only by one of these: a named person, a date,
 * a reference to what they actually saw, and an optional expiry for terms
 * that go stale. Anything missing, malformed or expired fails closed.
 */
export interface RestrictionEvidence {
  /** The restriction this settles, and only this one. */
  key: RuleKey;
  /**
   * The provider the check was made with. Matches `BrokerAccount.providerId`.
   *
   * Bound because "FundedNext confirmed it" says nothing about XM. Evidence
   * recorded against one provider must never settle another's restriction,
   * and moving an account to a different provider must strand the evidence
   * that was gathered under the old one rather than carry it across.
   */
  providerId: string;
  /**
   * The account the check was made for. Matches `BrokerAccount.id`.
   *
   * Not `BrokerAccount.accountId` — that is the broker's own number and is
   * carried separately below. The two names are asymmetric in `BrokerAccount`
   * for historic reasons, so this comment is the bridge between them.
   *
   * Bound because a provider's answer about one account is not an answer
   * about another, even for two accounts at the same provider: programme,
   * size, and paid add-ons differ per account.
   */
  accountId: string;
  /**
   * The broker's own account number at the time of the check. Matches
   * `BrokerAccount.accountId`.
   *
   * Carried in addition to `accountId` so that repointing a desk record at a
   * different broker account — same internal id, new number — strands the
   * evidence instead of silently inheriting it.
   */
  brokerAccountId: string;
  /**
   * The authenticated operator who recorded this, as a user id.
   *
   * Not a free-text name. The desk's command path is session-authenticated
   * and single-owner, so the only party who can write to a desk is the
   * operator the desk belongs to; this field is checked against that owner
   * rather than taken on trust. See `src/lib/compliance/eligibility.ts`.
   */
  verifiedBy: string;
  /** When the check was made against the provider, ISO 8601. */
  verifiedAt: string;
  /**
   * What they saw — a ticket, a reply, a policy page they read.
   *
   * This records what was reviewed. It is not independent confirmation from
   * the provider, and nothing here attempts to prove the referenced document
   * is genuine.
   */
  evidenceRef: string;
  /** When it must be checked again, where the term is time-bound. */
  expiresAt: string | null;
  /**
   * When this record was written to the desk, ISO 8601.
   *
   * Distinct from `verifiedAt`: one is when the provider was asked, the other
   * is when somebody wrote it down. A large gap between them is itself worth
   * seeing.
   */
  recordedAt?: string;
  /** The `evidenceRef` this record replaces, where it replaces one. */
  supersedes?: string;
  /** Set when the evidence was withdrawn. A withdrawn record never resolves. */
  invalidatedAt?: string | null;
  /** The operator who withdrew it. */
  invalidatedBy?: string;
  notes?: string;
}

export interface AutomationEligibility {
  posture: AutomationPosture;
  /** Set only when a human recorded the evidence below. */
  verified: boolean;
  /** Who recorded it. */
  verifiedBy: string | null;
  /** When, ISO 8601. */
  verifiedAt: string | null;
  /** Operator-supplied reference to the written permission. */
  evidenceRef: string;
  /** Re-verification date where the provider's terms are time-bound. */
  expiresAt: string | null;
  /**
   * Provider restrictions the operator has read and acknowledged.
   *
   * Necessary and **not sufficient**. Acknowledgement records that someone
   * saw the restriction; it never lifts one. See `verifiedRestrictions`.
   */
  acknowledgedRestrictions: RuleKey[];
  /**
   * Evidence that each restriction was checked against something real.
   *
   * Optional so a record written before this field existed reads as "no
   * evidence" — which refuses automation — rather than as malformed. Absent
   * and empty mean the same thing here, and both fail closed.
   */
  verifiedRestrictions?: RestrictionEvidence[];
  notes?: string;
}

/* --------------------------------------------------------------- strategies */

export type StrategyKind = "momentum-pullback" | "mean-reversion" | "breakout";
export type Direction = "long" | "short" | "both";
export type Timeframe = "1m" | "5m" | "15m";
export type SessionName = "Sydney" | "Tokyo" | "London" | "New York";
export type ProfilePreset = "Conservative" | "Balanced" | "Custom";

export interface TimeWindow {
  enabled: boolean;
  /**
   * HH:mm, read as UTC. The configuration carries no time zone and the server
   * has no display to take one from; see `src/lib/strategy/sessions.ts`.
   */
  start: string;
  end: string;
}

export interface StrategyProfile {
  id: string;
  name: string;
  preset: ProfilePreset;
  kind: StrategyKind;
  accountIds: string[];
  symbols: string[];
  direction: Direction;
  timeframe: Timeframe;
  sessions: SessionName[];
  customWindow: TimeWindow;
  trendFilter: boolean;
  volatilityFilter: boolean;
  /** Maximum spread, in points, that still allows an entry. */
  spreadLimitPoints: number;
  cooldownSeconds: number;
  /** 1 (very selective) ... 10 (very permissive). */
  entrySensitivity: number;
  updatedAt: string;
}

/* ------------------------------------------------------ risk / position rules */

export type SizingMode = "fixed-lot" | "fixed-cash" | "percent-risk";

export interface PartialTakeProfit {
  id: string;
  /** TP1 ... TP5 */
  label: string;
  distancePips: number;
  /** Percentage of the position closed at this level. */
  closePercent: number;
}

export interface BreakEvenRule {
  enabled: boolean;
  triggerPips: number;
  offsetPips: number;
}

export interface TrailingStopRule {
  enabled: boolean;
  startPips: number;
  distancePips: number;
}

export interface RiskRuleSet {
  sizingMode: SizingMode;
  /** Used by fixed-cash (account currency) and percent-risk (percent of equity). */
  riskPerTrade: number;
  baseLotSize: number;
  positionsPerSetup: number;
  maxOpenSetups: number;
  maxOpenPositions: number;
  /** Percentage of equity that may be committed across all open positions. */
  maxAccountExposurePct: number;
  stopLossPips: number;
  takeProfitPips: number;
  partials: PartialTakeProfit[];
  breakEven: BreakEvenRule;
  trailing: TrailingStopRule;
  lockInProfit: boolean;
  maxHoldingMinutes: number;
  /** Account-currency loss that halts new entries for the day. */
  dailyLossLimit: number;
  maxDrawdownPct: number;
  maxConsecutiveLosses: number;
  maxSpreadPoints: number;
  maxSlippagePoints: number;

  /* --- compliance limits: operator-maintained, read by the rule engine --- */
  /** Minimum time a simulated position must stay open. */
  minHoldingSeconds: number;
  /** Cap on simulated trades opened in a rolling hour. */
  maxTradesPerHour: number;
  /** Cap on simulated orders submitted in a rolling minute. */
  maxOrdersPerMinute: number;
  /** Cap on concurrent committed margin, as a percentage of equity. */
  maxConcurrentExposurePct: number;
}

export type RiskField = keyof RiskRuleSet;

export type RiskScopeKind = "global" | "provider" | "account" | "symbol" | "strategy";

/**
 * Partial overrides keyed by `global` | `provider:<id>` | `account:<id>` |
 * `symbol:<SYM>` | `strategy:<id>`.
 *
 * The `provider:` keys arrived in Phase A1. Nothing moved: a desk that holds
 * no provider key resolves exactly as it did before, because an absent scope
 * contributes nothing and the chain simply continues.
 */
export type RiskOverrideMap = Record<string, Partial<RiskRuleSet>>;

export interface Provenance {
  source: RiskScopeKind;
  sourceLabel: string;
}

/**
 * A scope whose override could not be trusted.
 *
 * Carried out of resolution rather than thrown, because resolution runs on
 * every render and a malformed override must not blank the screen. The
 * safety is in the refusal: a resolution with rejections must not authorise
 * automation. Dropping the patch and using the looser value underneath it
 * would be failing open.
 */
export interface ScopeRejection {
  scope: RiskScopeKind;
  scopeKey: string;
  issues: ValidationIssue[];
}

export interface EffectiveRules {
  rules: RiskRuleSet;
  provenance: Record<RiskField, Provenance>;
  /**
   * Overrides that failed validation and were not applied.
   *
   * Optional so that existing construction sites keep compiling; always
   * populated by `resolveRules`.
   */
  rejections?: ScopeRejection[];
}

export interface ValidationIssue {
  field: RiskField | "partials" | "scope";
  severity: "error" | "warning";
  message: string;
}

/* -------------------------------------------------------------- bot & trading */

export type BotState = "Stopped" | "Running" | "Paused" | "Error";

export type PositionStatus = "Open" | "Pending" | "Partially Closed";
export type OrderType = "Market" | "Buy Limit" | "Sell Limit" | "Buy Stop" | "Sell Stop";

export interface TakeProfitTarget {
  label: string;
  price: number;
  closePercent: number;
  hit: boolean;
}

/**
 * An engine proposal's fingerprint, carried by the position it opened.
 *
 * Every field is copied from the proposal rather than referenced, so the
 * record survives the proposal falling off the desk's bounded history. The
 * engine's own labels are kept verbatim and are display-only: nothing in the
 * desk reads `regime` or `setupScore` to make a decision.
 */
export interface PositionOrigin {
  kind: "engine-proposal";
  proposalId: string;
  /** The engine's strategy label, not the desk's strategy id. */
  engineStrategyId: string;
  regime: string;
  setupScore: number;
  /** When the engine created the proposal, by the engine's clock. */
  proposedAt: number;
  /**
   * Where the entry price came from.
   *
   * `sim-mid` is the honest one: the desk had no broker feed and opened at a
   * price it modelled itself. It must stay distinguishable from a price a
   * venue published, or a paper fill against an invented number becomes
   * indistinguishable from one against a real quote.
   */
  entrySource: "proposal" | "quote-ask" | "quote-bid" | "sim-mid";
}

export interface SimulatedPosition {
  id: string;
  ticket: string;
  accountId: string;
  symbol: string;
  direction: "long" | "short";
  lots: number;
  entryPrice: number;
  currentPrice: number;
  stopLoss: number | null;
  takeProfits: TakeProfitTarget[];
  openedAt: string;
  status: PositionStatus;
  orderType: OrderType;
  strategyId: string;
  /** Account-currency value per pip for one lot (simulation constant). */
  pipValue: number;
  pipSize: number;
  spreadPoints: number;
  slippagePoints: number;
  /**
   * Where this position came from, when it did not come from the generator.
   *
   * Absent on everything the simulated signal generator opens, which is every
   * position before Master 03 and every position on an unbound desk after it.
   * Present means an engine proposed it and the desk admitted it — and the
   * proposal id is the thread back to the journal row, the rejection history
   * and the engine's own labels.
   */
  origin?: PositionOrigin;
  /**
   * The size this position opened at.
   *
   * Partial take-profit percentages are shares of this, not of what is left,
   * so a 50/30/20 ladder closes the position exactly once. Without it, each
   * target would take its cut of a shrinking remainder and the position would
   * never quite close.
   *
   * Optional only for positions written before the engine existed; they are
   * read as having opened at their current size.
   */
  initialLots?: number;
  /**
   * Which rule last set the stop, so an exit can name itself honestly.
   *
   * A position closed on a stop that trailing had moved is a trailing stop,
   * and reporting it as the original stop loss would misdescribe both the
   * exit and the rule that produced it.
   */
  stopSource?: "initial" | "break-even" | "trailing";
  /**
   * Whether this position has been re-anchored to a real market price.
   *
   * The seeded positions are written against the static `basePrice` figures in
   * symbols.ts, which are a snapshot and drift further from the market every
   * day they are not edited. The first live quote for a symbol shifts its
   * positions onto current levels, keeping every pip distance - entry to
   * price, entry to stop, entry to each target - exactly as it was, so the
   * simulation is preserved while the numbers stop being absurd.
   *
   * Recorded per position and persisted, because this must happen once. A
   * second rebase would absorb real market movement into the entry price and
   * quietly erase the position's accumulated P&L.
   */
  markedToMarket?: boolean;
  /**
   * What last priced this position. One priced by the market is never filled on
   * a modelled price. Absent on positions from before Master 04H.
   */
  priceBasis?: "quote" | "modelled";
  /** The entry's price, and everything it was worked out from. */
  entryFill?: Fill;
  /** Why this resting order may not fill, set by the desk. It is kept, not executed. */
  entryBlocked?: { reason: "strategy-retired" | "strategy-not-approved"; since: number };
  /** Which built-in rules opened it. Absent before Master 05 and on engine proposals. */
  rules?: RulesUsed;
  /** The stop it opened with, which is what its result is measured against. Absent before Master 05. */
  initialStop?: number | null;
  /**
   * When the venue made the price behind `currentPrice`, epoch ms. Absent for a
   * modelled price, and on positions not marked since Master 04H.1.
   */
  markedAt?: number;
  /**
   * Set while the position has no usable price. `currentPrice` is then its last
   * valid mark, and its stop and targets are not being checked. `since` is when
   * that mark was made; `told` is whether the journal has said so. Records from
   * before 04H.1 lack `told` and were always journalled.
   */
  unmanaged?: { reason: QuoteProblem | "market-data-unavailable"; since: number; told?: boolean };
}

/**
 * One closing of a position, in whole or in part. A position closed in parts
 * has several; `completedTrades` in metrics.ts puts them back together.
 */
export interface ClosedTrade {
  id: string;
  ticket: string;
  /** The position this closed, or closed part of. Absent before Master 27. */
  positionId?: string;
  /**
   * What the whole position risked when it opened, in account currency: its
   * opening size to its opening stop. Null without a stop. Absent before Master 27.
   */
  initialRisk?: number | null;
  accountId: string;
  symbol: string;
  direction: "long" | "short";
  lots: number;
  entryPrice: number;
  exitPrice: number;
  openedAt: string;
  closedAt: string;
  pnl: number;
  /** This part's result over what this part risked. For the position's, see `completedTrades`. */
  rMultiple: number;
  strategyId: string;
  exitReason:
    | "Take profit"
    | "Stop loss"
    | "Trailing stop"
    | "Manual close"
    | "Time stop"
    | "Session end";
  /**
   * What the spread and assumed slippage took, already inside `pnl`. Absent
   * where the entry predates Master 04H and its quote was not kept.
   */
  costs?: { spread: number; slippage: number };
  /** Carried over from the position. */
  rules?: RulesUsed;
}

/** The exact rules behind a trade, so results of different versions are never pooled by mistake. */
export interface RulesUsed {
  kind: StrategyKind;
  /** The approved parameter set, by version. */
  parameters: string | null;
  /** The assignment's configuration, by fingerprint. Null on a legacy route. */
  configFingerprint: string | null;
}

/* ------------------------------------------------------------------- journal */

export type JournalEventType =
  | "bot.start"
  | "bot.pause"
  | "bot.resume"
  | "bot.stop"
  | "bot.restart"
  | "bot.emergency-stop"
  /** Started, but wired such that no entry can ever be taken. */
  | "bot.blocked"
  | "signal.generated"
  | "signal.rejected"
  | "order.submitted"
  | "order.filled"
  | "order.closed"
  | "order.partial-tp"
  | "stop.moved"
  /** The operator asked for a position size that is not a valid one. */
  | "position.size-rejected"
  /** The operator asked for a stop that would not protect the position. */
  | "position.stop-rejected"
  | "stop.loss-hit"
  | "risk.circuit-breaker"
  | "connection.error"
  | "config.changed"
  | "compliance.check"
  | "compliance.start-blocked"
  | "compliance.rule-breach"
  | "compliance.profile-updated"
  | "compliance.manual-intervention"
  /**
   * Restriction-evidence lifecycle.
   *
   * Written to the journal, which lives in D1 and is only ever inserted into,
   * so the history of a piece of evidence survives the account record being
   * rewritten underneath it. `DeskData` holds the current evidence; these
   * events hold what happened to it.
   */
  | "compliance.evidence-recorded"
  | "compliance.evidence-replaced"
  | "compliance.evidence-invalidated"
  /** Submitted evidence the server would not attribute, and refused. */
  | "compliance.evidence-rejected"
  /** The operator bound this desk to an engine, or released it. */
  | "engine.binding-changed"
  /** A bound desk could not open entries, and why. One per episode. */
  | "engine.degraded"
  /** A proposal arrived and was refused by the desk, with a reason. */
  | "engine.proposal-rejected"
  /**
   * A stored strategy assignment failed load-time fingerprint verification.
   * (Master 04F §6, Phase A4.)
   *
   * Its own type rather than a compliance breach, because it is not one: a
   * breach is a rule the operator's trading broke, and this is the desk
   * saying it cannot vouch for what it has stored. The remedies are
   * different and so is who has to act.
   */
  | "strategy.assignment-unverified";

export type Severity = "info" | "success" | "warning" | "error";

export interface JournalEvent {
  id: string;
  timestamp: string;
  accountId: string | null;
  symbol: string | null;
  type: JournalEventType;
  severity: Severity;
  /** Plain-language description shown in the timeline. */
  message: string;
  /** Expandable technical payload. */
  details: Record<string, string | number | boolean | null>;
  /** Compliance context captured when the event was written. */
  compliance?: {
    providerId: string | null;
    phase: string | null;
    status: ComplianceStatus | null;
    ruleKey?: RuleKey;
  };
}

/* -------------------------------------------------------------------- alerts */

export type AlertKind =
  | "compliance-review"
  | "compliance-breach"
  | "daily-loss-limit"
  | "drawdown-limit"
  | "stale-data"
  | "account-disconnected"
  | "risk-validation"
  | "reconciliation-mismatch";

export interface DeskAlert {
  id: string;
  kind: AlertKind;
  severity: Severity;
  /** Alerts are always scoped to one account — risk state is never global by accident. */
  accountId: string;
  title: string;
  message: string;
  timestamp: string;
  acknowledged: boolean;
}

/* -------------------------------------------------------------------- market */

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  /**
   * Whether the venue says this bar has finished. Absent on simulated bars and
   * on anything that did not say, and read as "not finished" by the strategies.
   */
  complete?: boolean;
}

export interface ChartMarker {
  time: number;
  price: number;
  kind: "entry" | "exit" | "stop" | "take-profit";
  direction?: "long" | "short";
  label: string;
}

export interface SymbolMeta {
  canonical: string;
  display: string;
  pipSize: number;
  digits: number;
  typicalSpreadPoints: number;
  basePrice: number;
  /** Units of the base instrument in one standard lot — used for margin maths. */
  contractSize: number;
  category: "Metals" | "FX" | "Indices" | "Crypto" | "Energy";
}

/* ------------------------------------------------------------- daily summary */

export interface DailySummary {
  date: string;
  accountId: string;
  trades: number;
  wins: number;
  losses: number;
  pnl: number;
  /** Running equity peak-to-trough, account currency. */
  drawdown: number;
}
