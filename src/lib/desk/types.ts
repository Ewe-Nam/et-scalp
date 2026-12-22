import type {
  AssignmentComplianceState,
  StrategyAssignment,
} from "../strategy/assignment";
import type {
  BotState,
  BrokerAccount,
  ConnectionStatus,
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
import type { FeedStatus, Quote, QuoteFailureKind, QuoteProblem } from "../quotes/types";
import type { DeskEngineState, Proposal } from "../engine/types";
import type { NewsPolicy, NewsStatus } from "../news/calendar";
import type { RecordedDecision } from "../strategy/decision";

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
  /** Symbols whose price arrived and was refused, and why. */
  problems?: Record<string, QuoteProblem>;
  quotes: Record<string, Quote>;
  /** Why the last read failed, if it did. */
  failure: QuoteFailureKind | null;
}

/**
 * Why an account's loop stopped taking new entries.
 *
 * The same vocabulary the admission gate already speaks (`HaltReason` in
 * `src/lib/sim/admit.ts`), plus the halts that are not risk limits. Declared
 * here rather than imported to keep `desk/types.ts` free of a dependency on
 * the simulator, which imports from here.
 */
export type LoopHaltReason =
  | "daily-loss"
  | "max-drawdown"
  | "consecutive-losses"
  /** The account's provider or transport is unavailable. */
  | "provider-unavailable"
  /** Stored state could not be verified; new entries refuse until resolved. */
  | "state-unverified";

/**
 * One account's own execution loop. (Master 04B §5.4, Phase A4.)
 *
 * Before A4 the desk had a single `botState` and a single `selectedAccountId`,
 * and the loop read both. That made the UI's current selection the execution
 * routing authority, and it made one account's daily-loss limit pause every
 * other account on the desk. Both are fixed by giving each account its own
 * record of what it is doing.
 *
 * Read through the accessors in `src/lib/desk/loops.ts`, never by indexing
 * `accountLoops` directly: a loop whose key is not a real account, or whose
 * `accountId` disagrees with its key, must not be treated as an account.
 */
export interface AccountLoopState {
  /** Always equal to this record's key in `accountLoops`. Checked on read. */
  accountId: string;
  /** What this account is doing. Not the desk-wide rollup. */
  botState: BotState;
  /**
   * Assignments active for this account.
   *
   * Populated only from real `StrategyAssignment` records. A legacy account —
   * one reached through `StrategyProfile.accountIds` with no assignment — has
   * an empty list here and is resolved through the legacy compatibility path
   * instead. Master 04E §3.4 forbids manufacturing assignment ids for those.
   */
  assignmentIds: string[];
  connection: ConnectionStatus;
  lastHeartbeat: number;
  /** Why this account stopped, if it did. Does not affect other accounts. */
  halt: { reason: LoopHaltReason; message: string; since: number } | null;
  /**
   * Wall-clock anchor this account's daily counters are measured from.
   *
   * Carried, not yet consulted. Master 04B §11 (Phase A6) defines the UTC
   * reset semantics; A4 only has to preserve a value through migration
   * without inventing day-boundary behaviour that has not been specified.
   */
  dailyAnchor: number;
  /**
   * The latest entry decision per symbol, or under `*` when the account was
   * refused before any symbol was looked at. (Master 04G.)
   *
   * Diagnostic only: nothing reads it to decide an entry. Optional because
   * desks stored before 04G do not carry it, and absent means "none yet", so
   * it needs no migration.
   */
  decisions?: Record<string, RecordedDecision>;
  /**
   * The freeze a refused size increase was last journalled for, so repeating
   * the edit does not repeat the line. Nothing reads it to decide an edit.
   */
  sizeRefusalTold?: string;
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
  /**
   * Which shape this blob is in. (Master 04B §6.3.1, Phase A4.)
   *
   * Absent means 1 — the shape every desk stored before A4 is in. The field
   * is read, never inferred: a desk is treated as migrated because it says
   * version 2, not because some field A4 happens to add is present. Inferring
   * from field presence is how a half-written migration gets mistaken for a
   * finished one.
   */
  schemaVersion?: number;
  /**
   * Each account's own execution loop, keyed by `accountId`. (Phase A4.)
   *
   * Optional in the type for the same reason `engine` and `assignments` are:
   * a desk stored before A4 does not carry it, and `DeskData` describes both
   * the blob that comes off disk and the one that goes back. After migration
   * every account has a loop; before it, none do.
   *
   * Never index this directly. `src/lib/desk/loops.ts` holds the accessors,
   * and they refuse a loop whose key is not a real account and a loop whose
   * `accountId` disagrees with its key — neither of which may become an
   * executable account by accident.
   */
  accountLoops?: Record<string, AccountLoopState>;
  /**
   * Where the bounded per-tick entry window starts next. (Phase A4.)
   *
   * Only meaningful on a desk with more running accounts than one tick
   * generates entries for; absent and zero mean the same thing. Stored
   * rather than derived so the round-robin survives a hibernation, which is
   * what stops the first few accounts in the list from getting every turn.
   */
  loopCursor?: number;
  /**
   * Which scheduled events close entries, and for how long. (Master 04G.2.)
   *
   * The operator's, desk-wide. Absent means the proposed starting values in
   * `src/lib/news/calendar.ts`. Whether an account heeds it at all is that
   * account's own `newsBlackout`.
   */
  newsPolicy?: NewsPolicy;
  /** The calendar as of the last tick, or null when no running account uses it. */
  news?: NewsStatus | null;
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
  /** Replace the news policy. The desk checks it and names the version. */
  | { type: "setNewsPolicy"; policy: Omit<NewsPolicy, "version"> }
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
  /**
   * Restore a verified pre-migration backup. (Master 04B §6.3.6, Phase A4.)
   *
   * Operator-only and deliberately narrow: it names the backup to restore and
   * the schema version to return to, and it is the only path that can put a
   * previously stored blob back. There is no general "write this to storage"
   * command, because that is what a rollback would become if it accepted the
   * state rather than the key of a backup the desk itself wrote.
   *
   * The Durable Object checks the operator and verifies the backup before
   * acting; the reducer never sees this command, because restoring a whole
   * blob is a storage operation rather than a state transition.
   */
  | { type: "rollbackSchema"; backupKey: string }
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
