/**
 * Validating a proposal from the engine.
 *
 * Nothing here accepts a proposal — Master 02 refuses every one of them at the
 * route. What this does is decide whether a proposal is *well formed*, so that
 * both sides can be built and tested against the same rules before either side
 * is allowed to act on one.
 *
 * The posture, stated once so the individual checks below do not each have to
 * argue for themselves: a proposal is untrusted input. It arrives over an
 * authenticated channel from a process we wrote, on a laptop we own, and none
 * of that is a reason to relax a single check. The channel proves the sender
 * holds the token; it says nothing about whether the Python that built the
 * payload had a bug, and a bug that reaches this far would be arriving with
 * full credentials. Validate it exactly as if it came from a stranger.
 *
 * Every numeric field is checked for finiteness explicitly. `NaN`,
 * `Infinity`, `-Infinity` and `-0` all survive `typeof x === "number"`, and
 * every one of them does something quietly wrong further downstream: a NaN
 * stop never triggers, an Infinity price passes every comparison, and a
 * negative lot size inverts a position.
 */

import { SYMBOL_BY_NAME } from "../mock/symbols";
import {
  MAX_TAKE_PROFITS,
  PROPOSAL_ID_PATTERN,
  PROPOSAL_MAX_TTL_MS,
  type Proposal,
  type ProposalDirection,
  type ProposalEntryType,
  type ProposalInvalid,
  type ProposalValidation,
} from "./types";

const DIRECTIONS: readonly ProposalDirection[] = ["long", "short"];
const ENTRY_TYPES: readonly ProposalEntryType[] = ["market", "limit", "stop"];

/** The largest price this desk will entertain. Gold is ~4,000; indices ~45,000. */
const MAX_PRICE = 1_000_000;

/** Opaque engine-supplied labels are length-capped rather than parsed. */
const MAX_LABEL = 64;

const invalid = (
  reason: ProposalInvalid["reason"],
  field: string | null,
  detail: string,
): ProposalInvalid => ({ ok: false, reason, field, detail });

/** A real, finite, positive-or-zero number inside a sane magnitude. */
function finitePrice(value: unknown, field: string): ProposalInvalid | number {
  if (typeof value !== "number") return invalid("wrong-type", field, `${field} must be a number.`);
  if (!Number.isFinite(value)) {
    return invalid("not-finite", field, `${field} must be a finite number.`);
  }
  if (value <= 0) return invalid("out-of-range", field, `${field} must be greater than zero.`);
  if (value > MAX_PRICE) {
    return invalid("out-of-range", field, `${field} is larger than this desk prices anything.`);
  }
  return value;
}

function label(value: unknown, field: string): ProposalInvalid | string {
  if (typeof value !== "string") return invalid("wrong-type", field, `${field} must be a string.`);
  if (value.length === 0 || value.length > MAX_LABEL) {
    return invalid("out-of-range", field, `${field} must be 1 to ${MAX_LABEL} characters.`);
  }
  return value;
}

const failed = (value: unknown): value is ProposalInvalid =>
  typeof value === "object" && value !== null && (value as ProposalInvalid).ok === false;

/**
 * Is this a proposal the desk could act on, if it were allowed to?
 *
 * `now` is injected rather than read, so expiry is testable and so two checks
 * inside one validation cannot straddle a millisecond boundary.
 */
export function validateProposal(input: unknown, now: number): ProposalValidation {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return invalid("not-an-object", null, "A proposal must be a JSON object.");
  }
  const raw = input as Record<string, unknown>;

  for (const field of [
    "proposalId",
    "deskId",
    "symbol",
    "direction",
    "entryType",
    "stopLoss",
    "takeProfits",
    "strategyId",
    "regime",
    "setupScore",
    "createdAt",
    "expiresAt",
  ]) {
    // `entryPrice` is deliberately absent from this list: it is required to be
    // *present*, but null is a legitimate value for a market order, so it is
    // checked by type below rather than by presence here.
    if (!(field in raw)) return invalid("missing-field", field, `${field} is required.`);
  }
  if (!("entryPrice" in raw)) {
    return invalid("missing-field", "entryPrice", "entryPrice is required, and may be null.");
  }

  if (typeof raw.proposalId !== "string" || !PROPOSAL_ID_PATTERN.test(raw.proposalId)) {
    return invalid("malformed-id", "proposalId", "proposalId must be 8 to 64 URL-safe characters.");
  }
  if (typeof raw.deskId !== "string" || raw.deskId.length === 0 || raw.deskId.length > MAX_LABEL) {
    return invalid("malformed-id", "deskId", "deskId must be a non-empty identifier.");
  }

  if (typeof raw.symbol !== "string" || !Object.hasOwn(SYMBOL_BY_NAME, raw.symbol)) {
    // Checked against the desk's own table, not a pattern. An engine that
    // invents a symbol is a bug worth surfacing loudly, and a symbol the desk
    // cannot price is one it could never act on anyway.
    return invalid("unknown-symbol", "symbol", "symbol is not one this desk prices.");
  }

  if (!DIRECTIONS.includes(raw.direction as ProposalDirection)) {
    return invalid("wrong-type", "direction", "direction must be long or short.");
  }
  if (!ENTRY_TYPES.includes(raw.entryType as ProposalEntryType)) {
    return invalid("wrong-type", "entryType", "entryType must be market, limit or stop.");
  }
  const direction = raw.direction as ProposalDirection;
  const entryType = raw.entryType as ProposalEntryType;

  let entryPrice: number | null = null;
  if (entryType === "market") {
    if (raw.entryPrice !== null) {
      return invalid("wrong-type", "entryPrice", "A market entry carries no price.");
    }
  } else {
    const price = finitePrice(raw.entryPrice, "entryPrice");
    if (failed(price)) return price;
    entryPrice = price;
  }

  const stopLoss = finitePrice(raw.stopLoss, "stopLoss");
  if (failed(stopLoss)) return stopLoss;

  if (!Array.isArray(raw.takeProfits)) {
    return invalid("wrong-type", "takeProfits", "takeProfits must be an array, possibly empty.");
  }
  if (raw.takeProfits.length > MAX_TAKE_PROFITS) {
    return invalid(
      "too-many-take-profits",
      "takeProfits",
      `A ladder of more than ${MAX_TAKE_PROFITS} is a mistake, not a plan.`,
    );
  }
  const takeProfits: number[] = [];
  for (let i = 0; i < raw.takeProfits.length; i += 1) {
    const target = finitePrice(raw.takeProfits[i], `takeProfits[${i}]`);
    if (failed(target)) return target;
    takeProfits.push(target);
  }

  /*
    The stop has to be on the losing side of the entry.

    This is the one check here that is about trading rather than about types,
    and it earns its place: a long whose stop sits above its entry is not a
    conservative order, it is an instruction to close at a profit and run the
    loss unbounded. It is also exactly what an off-by-one sign error in a
    strategy produces, which makes it the most likely bug to arrive wearing
    valid credentials.

    Measured against the entry price where there is one. A market entry has no
    price yet, so the desk checks it against the fill at the moment it acts —
    which is Master 03's problem, and is noted in the protocol document rather
    than silently skipped here.
  */
  if (entryPrice !== null) {
    const stopIsBelow = stopLoss < entryPrice;
    if (direction === "long" && !stopIsBelow) {
      return invalid("stop-on-wrong-side", "stopLoss", "A long's stop must sit below its entry.");
    }
    if (direction === "short" && stopIsBelow) {
      return invalid("stop-on-wrong-side", "stopLoss", "A short's stop must sit above its entry.");
    }
  }

  const strategyId = label(raw.strategyId, "strategyId");
  if (failed(strategyId)) return strategyId;
  const regime = label(raw.regime, "regime");
  if (failed(regime)) return regime;

  if (typeof raw.setupScore !== "number" || !Number.isFinite(raw.setupScore)) {
    return invalid("not-finite", "setupScore", "setupScore must be a finite number.");
  }
  if (raw.setupScore < 0 || raw.setupScore > 1) {
    return invalid("out-of-range", "setupScore", "setupScore must be between 0 and 1.");
  }

  for (const field of ["createdAt", "expiresAt"] as const) {
    const value = raw[field];
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
      return invalid("not-finite", field, `${field} must be epoch milliseconds.`);
    }
  }
  const createdAt = raw.createdAt as number;
  const expiresAt = raw.expiresAt as number;

  if (expiresAt <= createdAt) {
    return invalid("out-of-range", "expiresAt", "expiresAt must be after createdAt.");
  }
  if (expiresAt - createdAt > PROPOSAL_MAX_TTL_MS) {
    return invalid(
      "expiry-too-distant",
      "expiresAt",
      "A proposal may not live longer than ten minutes.",
    );
  }
  if (expiresAt <= now) {
    // Expired on arrival. Not an error in the engine so much as a slow
    // network or a slow laptop, but it must never be treated as fresh.
    return invalid("expired", "expiresAt", "This proposal had already expired when it arrived.");
  }

  return {
    ok: true,
    proposal: {
      proposalId: raw.proposalId,
      deskId: raw.deskId,
      symbol: raw.symbol,
      direction,
      entryType,
      entryPrice,
      stopLoss,
      takeProfits,
      strategyId,
      regime,
      setupScore: raw.setupScore,
      createdAt,
      expiresAt,
    } satisfies Proposal,
  };
}
