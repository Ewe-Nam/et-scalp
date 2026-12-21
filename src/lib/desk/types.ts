import type {
  AssignmentComplianceState,
  StrategyAssignment,
} from "../strategy/assignment";
import type {
  BotState,
  BrokerAccount,
  ClosedTrade,
  ComplianceProfile,
  ComplianceRule,
  ComplianceStatus,
  DeskAlert,
  JournalEvent,
  JournalEventType,
  Platform,
  PlatformAutomation,
  ProviderPolicy,
  RiskOverrideMap,
  RiskRuleSet,
  RiskScopeKind,
  RuleKey,
  Severity,
  SimulatedPosition,
  StrategyProfile,
} from "../types";
import type { FeedStatus, Quote, QuoteFailureKind } from "../quotes/types";
import type { DeskEngineState, Proposal } from "../engine/types";

/**
 * The desk's view of its price feed.
 *
 * First-class state because every currency figure on screen - open P&L,
 * equity, whether a stop was hit - is computed from the prices it describes.
 * If the desk cannot say where a price came from and how old it is, it cannot
 * honestly show any of them.
 */
export interface FeedState {
  status: FeedStatus;
  /** Who priced it, for display. Null while simulated. */
  source: string | null;
  /** When the last successful read landed, in epoch ms. Null if never. */
  fetchedAt: number | null;
  /** Canonical symbols the configured feed cannot price. */
  unsupported: string[];
  quotes: Record<string, Quote>;
  /** Why the last read failed, if it did. */
  failure: QuoteFailureKind | null;
}

/**
 * Everything the trading loop owns.
 *
 * This is the state that used to live in `localStorage` and tick forward on a
 * `setInterval` inside a browser tab. It lives in a Durable Object now, which
 * is the whole point of this phase: a bot that stops when you close the tab is
 * a limitation of the old design, not a feature of it.
 *
 * Deliberately excluded is anything that is only a view preference - theme,
 * which account is selected, which tab is open, how wide the rail is. Those
 * belong to a browser, differ between two of them, and would be wrong for the
 * server to have an opinion about. They stay in `localStorage`.
 *
 * The journal is excluded too, for a different reason: it is append-only and
 * grows without bound, so it lives in D1 beside this rather than inside it.
 */
export interface DeskData {
  accounts: BrokerAccount[];
  strategies: StrategyProfile[];
  defaults: RiskRuleSet;
  overrides: RiskOverrideMap;
  positions: SimulatedPosition[];
  closedTrades: ClosedTrade[];
  alerts: DeskAlert[];
  /** Data-driven compliance rules. Editable by the account owner. */
  rules: ComplianceRule[];
  /** Prop-firm provider registry, including per-platform automation policy. */
  providers: ProviderPolicy[];
  botState: BotState;
  /**
   * The strategy the bot runs, and the account it runs it on.
   *
   * These were view state until the loop moved off the page: the signal
   * generator read "the strategy on screen" and "the account on screen", which
   * worked only because the loop and the screen were the same thing. With
   * nobody watching, an empty selection means a bot that never trades, so what
   * the bot trades is now the bot's own property and outlives every tab.
   *
   * The desk still binds its selectors to them, so choosing an account on
   * screen still chooses the account the bot trades — which is the behaviour
   * the live panel has always implied.
   */
  activeStrategyId: string;
  selectedAccountId: string;
  /**
   * Modelled price per symbol, used only while no feed is configured.
   *
   * Per symbol rather than per position, so two positions on the same
   * instrument cannot wander away from each other and from the chart.
   */
  simPrices: Record<string, number>;
  lastHeartbeat: number;
  /** What the desk is currently marking its simulated positions against. */
  feed: FeedState;
  /** Wall-clock anchor the seeded timestamps are expressed against. */
  dataEpoch: number;
  /**
   * Keys (`accountId:ruleKey`) of behaviour breaches already journalled, so a
   * re-render or a reload never writes the same breach twice. A key drops out
   * when its breach clears, so a recurrence is logged again.
   */
  loggedBreaches: string[];
  /**
   * The desk's relationship with an external engine.
   *
   * Optional in the type because desks stored before Master 03 do not carry
   * it, and a desk that silently stopped taking paper entries after a deploy
   * would be the worst possible migration. Every reader goes through
   * `engineState()`, which reads a missing value as unbound — the behaviour
   * those desks already have.
   */
  engine?: DeskEngineState;
  /**
   * Strategy-to-account assignments, each with its own configuration.
   *
   * Optional for the same reason `engine` is: desks stored before Master 04E
   * do not carry it, and a desk that silently stopped trading after a deploy
   * would be the worst possible migration. A strategy with no assignment
   * records keeps using its own `accountIds` verbatim — see
   * `src/lib/strategy/assignments-view.ts`, where that choice lives.
   */
  assignments?: StrategyAssignment[];
}

/** What a reader gets back: the owned state plus the recent journal. */
export interface DeskSnapshot extends DeskData {
  journal: JournalEvent[];
}

export interface BreachInput {
  ruleKey: RuleKey;
  name: string;
  detail: string;
  evidence?: string;
  blocking: boolean;
}

export interface BreachContext {
  accountLabel: string;
  status: ComplianceStatus;
  providerId: string | null;
  phase: string | null;
}

/**
 * Every change an operator can make to the desk.
 *
 * One union rather than a REST surface per noun. The client applies a command
 * locally for an immediate response and sends the same value to the Durable
 * Object, which applies it with the same function; the snapshot that comes
 * back is the authority. Two implementations of "what does this button do"
 * would drift within a week.
 */
export type DeskCommand =
  | { type: "upsertAccount"; account: BrokerAccount }
  | { type: "removeAccount"; id: string }
  | { type: "toggleAccount"; id: string; enabled: boolean }
  | { type: "setAccountCompliance"; id: string; compliance: ComplianceProfile | undefined }
  | { type: "setAutomationEnabled"; id: string; enabled: boolean }
  | { type: "upsertRule"; rule: ComplianceRule }
  | { type: "toggleRule"; id: string; enabled: boolean }
  | { type: "setRuleValue"; id: string; patch: Partial<ComplianceRule> }
  | { type: "removeRule"; id: string }
  | { type: "resetRules" }
  | { type: "setPlatformPolicy"; providerId: string; platform: Platform; automation: PlatformAutomation }
  | { type: "upsertStrategy"; strategy: StrategyProfile }
  /**
   * Create or edit one strategy-to-account assignment. (Master 04E, A3.)
   *
   * Carries the configuration, never the fingerprint: that is computed by the
   * server from the config in this command and supplied through
   * `CommandContext`. A fingerprint sent by a client is discarded, because a
   * fingerprint the sender chose proves nothing about the configuration it
   * claims to describe.
   */
  | {
      type: "upsertAssignment";
      assignment: Omit<StrategyAssignment, "configFingerprint" | "compliance"> & {
        configFingerprint?: string;
        compliance?: AssignmentComplianceState;
      };
    }
  | { type: "removeAssignment"; id: string }
  | { type: "setAssignmentEnabled"; id: string; enabled: boolean }
  | { type: "renameStrategy"; id: string; name: string }
  | { type: "removeStrategy"; id: string }
  | { type: "setDefaults"; patch: Partial<RiskRuleSet> }
  | { type: "setOverride"; kind: RiskScopeKind; key: string | undefined; patch: Partial<RiskRuleSet> }
  | { type: "clearOverrideField"; kind: RiskScopeKind; key: string | undefined; field: keyof RiskRuleSet }
  | { type: "clearScope"; kind: RiskScopeKind; key?: string }
  | { type: "closePosition"; id: string }
  | { type: "closeAllPositions"; accountId?: string }
  | { type: "modifyPosition"; id: string; patch: Partial<Pick<SimulatedPosition, "stopLoss" | "lots">> }
  | { type: "setBotState"; state: BotState; note?: string; accountId?: string | null }
  | {
      type: "logEvent";
      eventType: JournalEventType;
      severity: Severity;
      message: string;
      details?: JournalEvent["details"];
      accountId?: string | null;
      symbol?: string | null;
      compliance?: JournalEvent["compliance"];
    }
  | { type: "setActiveStrategy"; id: string }
  | { type: "selectAccount"; id: string }
  | { type: "acknowledgeAlert"; id: string }
  | { type: "syncComplianceBreaches"; accountId: string; active: BreachInput[]; context: BreachContext }
  /**
   * Bind or release this desk, which decides where its entries come from.
   *
   * Operator-only. It reaches the Durable Object through the same
   * session-authenticated path as every other command in this union, and
   * there is deliberately no agent-authenticated route that can produce it:
   * the agent token authenticates a research service, not an operator.
   */
  | { type: "setEngineBinding"; bound: boolean }
  /**
   * Hand a validated proposal to the desk. The desk still decides.
   *
   * Carries the proposal unchanged rather than a pre-digested entry, because
   * the reducer re-checks all of it. Schema validation at the edge means the
   * shape is known; it does not mean the proposal is acceptable, and nothing
   * about arriving over an authenticated channel makes it so.
   */
  | { type: "ingestProposal"; proposal: Proposal; receivedAt: number; deskId: string | null }
  /** An authenticated agent poll reached the Worker for this desk. */
  | { type: "recordEngineSeen"; at: number }
  | { type: "resetDesk" };

/**
 * The result of applying a command.
 *
 * Journal events come back separately rather than prepended to a list, because
 * the two halves of the state are stored in different places - the data in
 * Durable Object storage, the journal in D1. Mixing them here would mean the
 * caller has to pull them apart again.
 */
export interface CommandResult {
  data: DeskData;
  events: JournalEvent[];
}

/**
 * What the server knows about who sent a command, and when it arrived.
 *
 * Supplied by the caller rather than read from the request, because the only
 * caller entitled to assert an operator is the one that resolved the session:
 * `src/app/api/desk/route.ts`. Everything else — the engine's authenticated
 * poll, the browser's optimistic replay — passes `operatorId: null` and is
 * therefore unable to record evidence at all.
 *
 * This is the mechanism that makes verifier attribution *observed* rather
 * than *asserted*. A command body cannot carry an operator id into here: the
 * route builds this object from `session.user.id` and nothing else, and the
 * Durable Object is not addressable except through the Worker.
 */
export interface CommandContext {
  /** The authenticated operator, or null where none was established. */
  operatorId: string | null;
  /** Server clock when the command was accepted, epoch milliseconds. */
  now: number;
  /**
   * The fingerprint of this command's assignment configuration, computed by
   * the server. (Master 04E, A3.)
   *
   * Supplied the same way and for the same reason as `operatorId`: hashing is
   * asynchronous — `crypto.subtle.digest` is the cryptographic hash the
   * runtime offers — and the reducer is synchronous, so the value is computed
   * at the Durable Object boundary and handed in. Absent means the server did
   * not compute one, and an assignment write is then refused rather than
   * stored with a fingerprint nobody can vouch for.
   */
  assignmentFingerprint?: string | null;
}
