/**
 * The wire contract between the Cloudflare Worker and the Python engine.
 *
 * `docs/ENGINE-PROTOCOL.md` is the prose version of this file and the two are
 * meant to be read together; where they disagree, this file is what actually
 * runs and the document is the bug.
 *
 * Deliberately free of React, of desk state and of anything from
 * `src/lib/desk`. The engine is a separate process on a separate machine
 * written in a different language, and the only thing the two sides share is
 * the shapes below. Importing a desk type here would make the protocol depend
 * on the desk's internals, which is exactly the coupling a wire contract
 * exists to prevent.
 *
 * Nothing here executes, opens, closes or proposes anything in this phase.
 * `Proposal` is defined so that both sides can be written and tested against
 * the same shape; the route that receives one refuses it.
 */

/* ------------------------------------------------------------ envelope */

/**
 * The headers every authenticated engine request carries.
 *
 * Headers rather than body fields, so the envelope is identical whether the
 * request has a body or not, and so a proxy log shows the request id without
 * anything having to parse JSON.
 */
export const ENGINE_HEADERS = {
  authorization: "authorization",
  timestamp: "x-engine-timestamp",
  nonce: "x-engine-nonce",
  requestId: "x-engine-request-id",
} as const;

/** Decimal milliseconds since the Unix epoch, as a string. */
export type EpochMillisString = string;

export interface EngineRequestMetadata {
  /** Epoch milliseconds the agent stamped the request with. */
  timestamp: number;
  /** 32 lowercase hex characters: 128 bits of randomness. */
  nonce: string;
  /** The agent's own id for this attempt, echoed in the response. */
  requestId: string;
}

/* ------------------------------------------------------- verification */

/**
 * Why a request was refused.
 *
 * A closed union rather than a string, so a route cannot invent a reason and
 * the test file can be exhaustive. The wire sends these verbatim: they name
 * the protocol rule that was broken and none of them narrows the token.
 *
 * `invalid-token` deliberately does not distinguish "wrong token" from "token
 * of the wrong length" — see verify.ts.
 */
export type EngineRejection =
  | "no-token-configured"
  | "missing-authorization"
  | "malformed-authorization"
  | "invalid-token"
  | "missing-metadata"
  | "malformed-timestamp"
  | "timestamp-outside-window"
  | "malformed-nonce"
  | "malformed-request-id"
  | "replayed-nonce"
  | "nonce-store-unavailable";

export interface EngineVerified {
  ok: true;
  metadata: EngineRequestMetadata;
  /**
   * Who the Worker decided this is, from the credential that authenticated.
   *
   * Returned here rather than recomputed by each route so that "resolve the
   * trusted engine identity" happens in exactly one place — the place that
   * checked the credential. A route that derived identity separately could
   * drift from the one that verified it, and the gap between those two is
   * where an authorization bug lives.
   */
  engineId: string;
}

export interface EngineRefused {
  ok: false;
  reason: EngineRejection;
  /** The status the route should answer with. */
  status: 400 | 401 | 409 | 503;
}

export type EngineVerification = EngineVerified | EngineRefused;

/**
 * Claims a nonce, atomically, across every isolate.
 *
 * An interface rather than a concrete D1 call so the verifier can be tested in
 * plain Node — `vitest.config.ts` runs outside workerd on purpose — and so the
 * replay store can be swapped without touching the rule that uses it.
 *
 * Contract, and all three parts matter:
 *   - returns true  — this nonce had not been seen; it is now claimed.
 *   - returns false — it had been seen. The request is a replay.
 *   - throws        — the store could not answer. The caller MUST refuse the
 *                     request. Never treat a store failure as a fresh nonce.
 */
export interface NonceStore {
  claim(nonce: string, expiresAt: number): Promise<boolean>;
}

/* ------------------------------------------------------------ polling */

/** What the agent is doing, as it reports it. Untrusted; display only. */
export type AgentState = "starting" | "idle" | "working" | "degraded";

export interface PollRequest {
  /** The agent's own version string, for the operator's status page. */
  agentVersion: string;
  state: AgentState;
  /** Epoch ms the agent process started. Display only. */
  startedAt: number;
}

/**
 * The answer to a poll.
 *
 * A union with one arm today. It is a union anyway because the second arm is
 * the entire point of the endpoint existing — Master 03 adds work to it — and
 * a response shape that has to change from an object to a union later is a
 * breaking change to a protocol two codebases have been written against.
 */
export type PollResponse = {
  /** Discriminant. `none` is the only value this phase can return. */
  work: "none";
  /** The Worker's clock, so the agent can detect its own drift. */
  serverTime: number;
  /** How long the agent should wait before asking again, in seconds. */
  nextPollSeconds: number;
  /** Echoed from the request. */
  requestId: string;
  /**
   * Whether `/api/engine/proposal` will consider a proposal at all.
   *
   * True from Master 03. It says the route is open, and nothing more: a
   * proposal still has to survive the desk's binding, its accounts, its prices
   * and every risk rule the operator configured. An agent reading this as
   * "my proposals will be accepted" has misread it.
   */
  ingestionEnabled: boolean;
  /**
   * The desk the agent named on this poll, echoed back, or null.
   *
   * Echoed so a misconfigured agent finds out. An agent polling with a desk id
   * nobody owns would otherwise look identical to one polling correctly.
   */
  deskId: string | null;
  /**
   * Whether this poll's check-in actually reached the desk.
   *
   * A poll reports the agent's liveness, and a desk that could not record the
   * check-in does not make the agent any less alive — so this never fails the
   * poll. It is reported rather than swallowed because the two are not the
   * same thing: before this existed, a desk that had silently stopped
   * recording check-ins looked exactly like a healthy one from here, while
   * its own panel drifted towards "engine absent" with no explanation.
   *
   * `not-requested` when the agent named no desk.
   */
  deskCheckIn: "recorded" | "unavailable" | "not-requested";
};

/* ----------------------------------------------------------- proposals */

export type ProposalDirection = "long" | "short";
export type ProposalEntryType = "market" | "limit" | "stop";

/**
 * A suggestion from the engine. Never an instruction.
 *
 * The desk re-checks every risk and compliance rule on the server before it
 * acts on one of these, and it is the desk that decides. That is not a
 * politeness: an engine on a laptop is the least trustworthy component in the
 * system, it is reachable by anything running on that machine, and a proposal
 * is attacker-shaped input that happens to arrive over an authenticated
 * channel.
 *
 * Not accepted in Master 02. The route validates one and then refuses it.
 */
export interface Proposal {
  /** Agent-generated, unique. Same format as a nonce's alphabet. */
  proposalId: string;
  /** The desk this is for: the operator's user id. */
  deskId: string;
  /** The desk's canonical symbol, e.g. XAUUSD. Not a broker's name for it. */
  symbol: string;
  direction: ProposalDirection;
  entryType: ProposalEntryType;
  /** Required for limit and stop; null for market. */
  entryPrice: number | null;
  /** Required. A proposal without a stop is refused, in every phase. */
  stopLoss: number;
  /** Optional ladder. Empty is allowed; absent is not. */
  takeProfits: number[];
  /** The engine's own strategy id. Opaque to the desk. */
  strategyId: string;
  /** The engine's regime label at the moment it fired. Opaque, display only. */
  regime: string;
  /** The engine's own confidence, 0 to 1 inclusive. Advisory. */
  setupScore: number;
  createdAt: number;
  /** After this instant the proposal is stale and must never be acted on. */
  expiresAt: number;
}

/** Why a proposal was refused. Also a closed union, for the same reason. */
export type ProposalRejection =
  | "not-an-object"
  | "missing-field"
  | "wrong-type"
  | "not-finite"
  | "out-of-range"
  | "malformed-id"
  | "unknown-symbol"
  | "stop-on-wrong-side"
  | "expired"
  | "expiry-too-distant"
  | "too-many-take-profits";

export interface ProposalValid {
  ok: true;
  proposal: Proposal;
}

export interface ProposalInvalid {
  ok: false;
  reason: ProposalRejection;
  /** Which field failed, where one field is responsible. */
  field: string | null;
  /** Safe to show an operator. Never contains the submitted value verbatim. */
  detail: string;
}

export type ProposalValidation = ProposalValid | ProposalInvalid;

/* -------------------------------------------------------------- status */

/**
 * What the operator's desk can say about the engine.
 *
 * Five states rather than a boolean, because "connected" and "useful" are
 * different questions and the desk has to be able to tell an operator which
 * one is false. `signals.ts` learned this the expensive way: a desk ran for 27
 * hours reporting Running and generating nothing, because an unconfigured
 * component and a quiet one look identical from outside.
 */
export type EngineConnectivity =
  /** No token is configured on the Worker. The protocol is switched off. */
  | "unconfigured"
  /** Configured, but nothing has ever checked in. */
  | "never-seen"
  /** Checked in within the freshness window. */
  | "connected"
  /** Checked in, but not recently enough to be relied on. */
  | "stale"
  /** Checked in long enough ago to be treated as gone. */
  | "absent";

export interface EngineStatus {
  connectivity: EngineConnectivity;
  /** Epoch ms of the last accepted poll, or null if there has never been one. */
  lastSeenAt: number | null;
  /** Seconds since that poll, or null. */
  secondsSinceLastSeen: number | null;
  /** Reported by the agent. Untrusted, length-capped, display only. */
  agentVersion: string | null;
  agentState: AgentState | null;
  /** Accepted polls since the table was created. */
  pollCount: number;
  /** Whether the proposal route is open. True from Master 03. */
  ingestionEnabled: boolean;
}

/**
 * The operator's view of one desk's engine relationship.
 *
 * Separate from `EngineStatus`, which is about the agent process and is the
 * same for every desk. This is about a desk: whether it is bound, what it last
 * decided, and whether anything would open if a proposal arrived this second.
 */
export interface DeskEngineStatus {
  bound: boolean;
  boundAt: number | null;
  connectivity: EngineConnectivity;
  lastSeenAt: number | null;
  /** The last proposal this desk decided, with its outcome. */
  lastProposal: ProposalRecord | null;
  /** Why no new entries are being opened, or null if they would be. */
  degraded: DegradedReason | null;
  /**
   * Whether a valid proposal arriving now could open a simulated position.
   *
   * False for an unbound desk, a paused bot, or a desk whose engine is out of
   * contact. True is not a promise: every risk rule is still ahead of it.
   */
  wouldOpenPositions: boolean;
  /** Always true in this build, and stated so the UI never has to assume. */
  paperOnly: true;
}

/* --------------------------------------------------------------- error */

/** Every non-2xx body from an `/api/engine/*` route is this shape. */
export interface EngineErrorBody {
  error: EngineRejection | ProposalRejection | "ingestion-disabled" | "unauthenticated";
  detail: string;
  /** Echoed where the request got far enough to have one. */
  requestId?: string;
}

/* ------------------------------------------------------------ constants */

/**
 * How far a request's timestamp may be from the Worker's clock, in ms.
 *
 * Two minutes each way. Generous for a laptop that may have slept, tight
 * enough that a captured request is useless within the time it takes to notice
 * the capture. The agent checks its own drift against `serverTime` and logs it,
 * so a clock quietly going wrong is visible before it starts failing requests.
 */
export const CLOCK_SKEW_MS = 120_000;

/**
 * How long a claimed nonce is kept, in ms.
 *
 * Must exceed the *full* acceptance window, which is twice the skew: a request
 * stamped two minutes in the future is accepted now, and its nonce has to
 * still be on file two minutes from now when a replay of it would also be
 * inside the window. Four minutes is the floor; five is used.
 */
export const NONCE_TTL_MS = 300_000;

/** 32 lowercase hex characters. */
export const NONCE_PATTERN = /^[0-9a-f]{32}$/;

/** Conservative, URL-safe, and long enough for a UUID or a ULID. */
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/** The same alphabet, for proposal ids. */
export const PROPOSAL_ID_PATTERN = REQUEST_ID_PATTERN;

/** Beyond this a poll is stale; beyond twice it, the engine is absent. */
export const ENGINE_STALE_SECONDS = 120;

/** The largest sane proposal lifetime. Longer is a bug or an attack. */
export const PROPOSAL_MAX_TTL_MS = 600_000;

/** More than this is not a ladder, it is a mistake. */
export const MAX_TAKE_PROFITS = 8;

/** Agent-reported strings are truncated to this before they are stored. */
export const MAX_REPORTED_STRING = 64;

/* ------------------------------------------------------- desk-side state */

/**
 * Why the desk refused a proposal it had already authenticated and parsed.
 *
 * Deliberately separate from `ProposalRejection`, which is about the shape of
 * the payload. These are about the desk: its binding, its accounts, its risk
 * rules, its prices. A proposal can be perfectly well formed and still be
 * refused by every code below.
 *
 * The split matters because the two are decided in different places by
 * different authorities. The schema is checked at the edge, where the request
 * arrives; these are decided by the reducer inside the Durable Object, which
 * is the only component allowed to say yes.
 */
export type DeskRejection =
  | "desk-not-bound"
  /**
   * The desk is bound, but it has not heard from its engine recently enough
   * to act on anything the engine says.
   *
   * Decided by the desk, from state only the desk writes. A proposal is not
   * evidence that its sender is connected: the desk records contact when an
   * authenticated *poll* arrives and at no other time, so an agent cannot
   * vouch for itself by proposing. Master 03.3; see `engineFresh`.
   */
  | "engine-not-connected"
  | "wrong-desk"
  | "duplicate"
  // Same id, different contents. Never a retry; always a mistake somewhere,
  // and the one case where answering "duplicate" would hide a real trade.
  | "idempotency-conflict"
  | "expired"
  | "no-strategy"
  /**
   * The account's strategy type may not open positions: retired, or never
   * approved in the desk's own policy. Added by Master 05.1.
   */
  | "strategy-retired"
  | "strategy-not-approved"
  | "symbol-not-in-strategy"
  | "no-eligible-account"
  | "account-not-connected"
  /**
   * The destination account's own configuration does not permit the entry: its
   * direction, sessions, custom window or news blackout. `control` says which,
   * and for news it is the calendar's own reason. (`src/lib/news/calendar.ts`)
   * Added by Master 04G.
   */
  | "strategy-config-blocked"
  | "no-quote"
  | "stale-quote"
  | "untradeable-quote"
  /**
   * A limit or stop proposal whose price the market is not at. The desk holds
   * no resting orders for an engine. Added by Master 04H.
   */
  | "price-not-reached"
  | "stop-on-wrong-side"
  | "invalid-take-profit"
  | "risk-blocked"
  | "limit-halt"
  /* ------------------------------------------- added by Master 04D (A2) */
  /**
   * The account may not be automated: the provider's terms, its eligibility
   * record, or its restriction evidence refused it.
   *
   * Distinct from `risk-blocked` because it is not a limit the operator can
   * raise. It is a permission the operator has to go and obtain. The `control`
   * field carries the specific refusal.
   */
  | "automation-not-permitted"
  /**
   * The effective risk configuration could not be resolved safely, so there is
   * no trustworthy set of limits to admit against.
   */
  | "unsafe-risk-config"
  /**
   * An open position on the account has no usable quote, so there is no current
   * valuation to judge a new entry against. `control` names the symbols and
   * stays on the desk. Added by Master 04H.2.
   */
  | "account-valuation-frozen"
  | "bot-not-running";

/**
 * Where an accepted entry's price came from.
 *
 * Recorded on the position rather than inferred later, because "the engine
 * named this price" and "the desk read it off the book" are different claims
 * and only one of them can be checked against a quote afterwards.
 *
 * `proposal` is no longer written: since Master 04H every entry is priced off
 * the desk's own quote. Kept for the records that hold it.
 */
export type EntrySource = "proposal" | "quote-ask" | "quote-bid" | "sim-mid";

/** What the desk decided about a proposal. */
export type ProposalOutcome =
  | {
      kind: "accepted";
      /** The simulated positions it opened. Paper only, in every phase. */
      positionIds: string[];
      entryPrice: number;
      entrySource: EntrySource;
    }
  | {
      kind: "rejected";
      reason: DeskRejection;
      detail: string;
      /**
       * Which specific limit refused it, where the reason alone cannot say.
       *
       * `risk-blocked` is returned for every account- and symbol-scoped limit
       * the desk enforces, so from the outside an exposure cap and a spread
       * cap are the same answer. This names the control that actually fired.
       *
       * Persisted on the record and deliberately **not** returned on the
       * wire: an operator reading their own desk may know which of their
       * limits bound, an engine has no business knowing. Added in Master 03.3
       * so a risk-control acceptance test can assert the control it aimed at
       * rather than the family it belongs to.
       */
      control?: string;
    };

/**
 * A proposal the desk has seen, and what became of it.
 *
 * Carries the engine's own labels (`strategyId`, `regime`, `setupScore`)
 * because they are the only way an operator can tell two proposals apart on
 * screen. They are opaque to the desk and never influence a decision.
 */
export interface ProposalRecord {
  proposalId: string;
  symbol: string;
  direction: ProposalDirection;
  entryType: ProposalEntryType;
  strategyId: string;
  regime: string;
  setupScore: number;
  createdAt: number;
  expiresAt: number;
  /** When the desk took delivery, by the desk's clock, not the engine's. */
  receivedAt: number;
  /**
   * The desk's answer, as one verdict.
   *
   * Unchanged in shape and meaning, and still the only thing returned on the
   * wire. When a proposal resolves to several accounts (Phase A4) this is the
   * rollup of `accounts` below: accepted if any account accepted, carrying
   * every position it opened; otherwise the first account's refusal, in the
   * desk's own account order. A desk with one running account — which is
   * every desk before an operator starts a second one — produces exactly the
   * record it produced before A4.
   */
  outcome: ProposalOutcome;
  /**
   * What each destination account decided, where more than routing was
   * involved. (Master 04F §4, Phase A4.)
   *
   * Optional, and absent for every refusal taken before accounts are
   * resolved at all — an unbound desk, a wrong desk, an expired proposal, a
   * disconnected engine. Those are facts about the desk and have no
   * per-account story to tell.
   *
   * Added rather than replacing `outcome` deliberately. Master 04B §3.4
   * requires the ledger entry to hold the set of per-account outcomes once
   * one proposal id can map to several decisions, and A4 §9 requires any
   * change here to be isolated and explained. Keeping `outcome` as a
   * truthful rollup means the engine protocol, the Python agent's reading of
   * `outcome.kind` / `reason` / `control` / `positionIds`, and the stored
   * records of every proposal decided before A4 all stay valid.
   */
  accounts?: ProposalAccountOutcome[];
}

/** One destination account's own decision on a proposal. */
export interface ProposalAccountOutcome {
  accountId: string;
  outcome: ProposalOutcome;
  /**
   * What stood between this entry and scheduled news, for the journal. Absent
   * when the account was refused before that was asked. Like `control`, never
   * returned on the wire. (Master 04G.2.)
   */
  news?: Record<string, string | number | boolean | null>;
}

/** Why a bound desk is not opening entries. */
export type DegradedReason =
  | "engine-never-seen"
  | "engine-stale"
  | "engine-absent"
  | "no-proposal";

/**
 * There is no "holding an expired proposal" state, because the desk never
 * holds one. A proposal is decided when it arrives; an expired one is refused
 * then and journalled as a rejection with its own id. What follows is simply
 * a desk with no proposal, which is what `no-proposal` says.
 */

/**
 * Gone in Master 03.1, and deliberately not replaced here.
 *
 * Deduplication used to be a bounded array inside this state blob. It is now a
 * durable per-proposal ledger in Durable Object storage — see
 * `src/lib/desk/ledger.ts` — because the blob could record only that an id had
 * been seen, never what was decided or what was proposed. Keeping the array as
 * well would be two sources of truth for one question.
 */
export const PROCESSED_LIMIT_REMOVED = true;

/**
 * The desk's engine state, as the Durable Object owns it.
 *
 * `bound` is the only field an operator sets. Everything else is written by
 * the desk as it goes, and nothing here is writable by the agent: an engine
 * that could bind itself would be an engine that could decide to start
 * trading, which is the one decision this whole design exists to keep with the
 * operator.
 */
export interface DeskEngineState {
  /** Set only by the authenticated operator. Never by a poll or a proposal. */
  bound: boolean;
  boundAt: number | null;
  /** Last authenticated agent contact, by the desk's clock. */
  lastSeenAt: number | null;
  /**
   * The last proposal decided, accepted or rejected.
   *
   * There is deliberately no "pending" slot beside it. The desk decides on
   * arrival, inside the Durable Object, against the prices its own last tick
   * wrote — at most 2.5 seconds old, and the same ones every other entry is
   * admitted against. A queue would add a field that is null in every
   * observable state and a second place for a proposal to be lost.
   */
  last: ProposalRecord | null;
  /** Business-level deduplication: proposal ids already decided. */

  /**
   * The degraded episode already journalled.
   *
   * Persisted rather than held in memory on purpose: a Durable Object is
   * evicted and rebuilt freely, and an in-memory flag would let one continuous
   * outage write a fresh journal row every time the object woke up.
   */
  degraded: { reason: DegradedReason; since: number } | null;
}

/** What a desk starts with, and what an existing desk migrates to. */
export const INITIAL_ENGINE_STATE: DeskEngineState = {
  bound: false,
  boundAt: null,
  lastSeenAt: null,
  last: null,

  degraded: null,
};
