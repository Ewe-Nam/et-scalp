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
  /** True while proposal ingestion is switched off, as it is in Master 02. */
  ingestionEnabled: false;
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
  /** False in Master 02, always. */
  ingestionEnabled: boolean;
  /**
   * What the desk would do right now if it were bound to an engine.
   *
   * Reported, not enforced. Binding is Master 03; this is here so the status
   * route can answer the question the operator will actually ask, which is
   * "would my desk be trading?"
   */
  wouldOpenPositions: false;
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
