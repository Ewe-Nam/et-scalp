/**
 * Strategy assignments: one strategy, one account, its own configuration.
 *
 * Master 04B §3.3 is explicit that *"distinct strategy identity alone is not
 * sufficient proof of different configurations. The actual configuration must
 * be independently represented and verifiable."* A strategy pointed at four
 * accounts is one configuration run four times, whatever it is called. An
 * assignment is the thing that makes "these are different" checkable instead
 * of asserted: it carries the parameters itself, and a fingerprint over them.
 *
 * **A fingerprint proves two configurations differ. It proves nothing else.**
 * It is not evidence that a provider permits automation, not a substitute for
 * `automationPermitted()`, and not a contractual or regulatory fact. Two
 * assignments with different fingerprints are still refused if the account
 * underneath them is not eligible.
 *
 * Paper-trading-only. Nothing here places an order.
 */

import type {
  Direction,
  SessionName,
  StrategyKind,
  StrategyProfile,
  Timeframe,
  TimeWindow,
} from "../types";

/**
 * The fingerprint algorithm's version, carried in every fingerprint it makes.
 *
 * Prefixed rather than stored beside the hash so that an old fingerprint can
 * never be silently compared against a new algorithm: the strings differ
 * before the hashes are even reached. Bump this whenever the canonical form
 * changes — adding a field, changing array semantics, changing normalisation
 * — and old fingerprints will read as mismatched rather than as wrong-but-
 * equal, which is the failure this guards against.
 *
 * History:
 *   a3.1 — Master 04E (Phase A3). Initial version.
 *   a3.2 — News blackout removed. An assignment stamped by a3.1 takes no
 *          entries until the operator saves it again.
 */
export const FINGERPRINT_VERSION = "a3.2";

/* ------------------------------------------------------------------ model */

/**
 * The execution-relevant parameters of one assignment.
 *
 * Deliberately a *copy* of the strategy's parameters, not a pointer to them.
 * A pointer would make every assignment of a strategy identical by
 * construction, which is exactly the claim FundedNext's rule says must be
 * checkable.
 *
 * What is here and what is not:
 *
 *  - **Here**: every field an operator sets that governs whether and how an
 *    entry is taken. All of them are read by the entry decision since Master
 *    04G; a fingerprint that ignored one would report two configurations that
 *    trade differently as the same.
 *  - **Not here**: `id`, `name`, `preset` and `updatedAt`. Identity, display
 *    and volatile metadata. Two assignments whose parameters match are the
 *    same configuration whatever they are called or which preset they were
 *    built from.
 *  - **Not here**: `accountIds`. That is the assignment, not its
 *    configuration.
 */
export interface StrategyAssignmentConfig {
  kind: StrategyKind;
  symbols: string[];
  direction: Direction;
  timeframe: Timeframe;
  sessions: SessionName[];
  customWindow: TimeWindow;
  trendFilter: boolean;
  volatilityFilter: boolean;
  spreadLimitPoints: number;
  cooldownSeconds: number;
  entrySensitivity: number;
}

/** Why an assignment is not usable, where it is not. */
export type AssignmentBlock =
  /** The operator turned this assignment off. */
  | "assignment-disabled"
  /** The config does not satisfy the schema; it cannot be fingerprinted. */
  | "config-malformed"
  /** The stored fingerprint does not match the stored config. */
  | "fingerprint-mismatch"
  /** The fingerprint was made by a different version of the algorithm. */
  | "fingerprint-version"
  /**
   * Another enabled assignment on an account of the same provider has an
   * identical fingerprint, and that provider's policy leaves the
   * distinct-configuration restriction standing.
   */
  | "duplicate-config";

/**
 * Per-assignment compliance. **Narrowing only.**
 *
 * This can refuse an assignment the account would otherwise permit. It can
 * never do the reverse. There is deliberately no "permitted" value that
 * overrides anything: the only states are "nothing to say" and "blocked",
 * so there is no shape in which this could widen a provider's answer or
 * stand in for account-bound `RestrictionEvidence`.
 */
export interface AssignmentComplianceState {
  /** Blocks raised against this assignment. Empty means "nothing to say". */
  blocks: AssignmentBlock[];
  /** When the blocks were last recomputed. */
  evaluatedAt: string;
}

export interface StrategyAssignment {
  id: string;
  strategyId: string;
  accountId: string;
  /** This assignment's own parameters. Never shared by reference. */
  config: StrategyAssignmentConfig;
  /** `"<version>:<sha-256 hex>"` over the canonical config. */
  configFingerprint: string;
  enabled: boolean;
  compliance: AssignmentComplianceState;
  createdAt: string;
  updatedAt: string;
}

/* ----------------------------------------------------------- canonicalise */

export type ConfigCheck =
  | { ok: true; canonical: string }
  | { ok: false; issues: string[] };

const KINDS: readonly StrategyKind[] = ["momentum-pullback", "mean-reversion", "breakout"];
const DIRECTIONS: readonly Direction[] = ["long", "short", "both"];
const TIMEFRAMES: readonly Timeframe[] = ["1m", "5m", "15m"];
const SESSIONS: readonly SessionName[] = ["Sydney", "Tokyo", "London", "New York"];

/** The exact field set. An unknown field is a rejection, not a shrug. */
const CONFIG_FIELDS = [
  "kind",
  "symbols",
  "direction",
  "timeframe",
  "sessions",
  "customWindow",
  "trendFilter",
  "volatilityFilter",
  "spreadLimitPoints",
  "cooldownSeconds",
  "entrySensitivity",
] as const;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A finite number, with `-0` folded into `0` so the two never differ. */
function num(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value === 0 ? 0 : value;
}

/**
 * Turn a configuration into the exact string that gets hashed, or say why it
 * cannot be.
 *
 * Canonical form is a JSON array of `[key, value]` pairs with the keys in a
 * fixed order — not `JSON.stringify(config)`, because that preserves
 * insertion order, and two structurally identical configurations built in
 * different orders must not hash differently. This is the same reasoning,
 * and the same remedy, as the proposal fingerprint in `desk/ledger.ts`.
 *
 * Array semantics, documented because they are a choice:
 *
 *  - `symbols` and `sessions` are **sets**. Order carries no meaning — a
 *    strategy trading `[XAUUSD, EURUSD]` is the same strategy as one trading
 *    `[EURUSD, XAUUSD]` — so both are sorted and de-duplicated before
 *    hashing. Two configurations that differ only in the order an operator
 *    ticked the boxes produce one fingerprint.
 *
 * Rejection, rather than a best-effort hash, is the point of requirement 6:
 * a fingerprint over a malformed configuration would be a stable, confident
 * answer about something nobody can act on.
 */
export function canonicalizeConfig(config: unknown): ConfigCheck {
  const issues: string[] = [];
  const fail = (m: string): ConfigCheck => ({ ok: false, issues: [...issues, m] });

  if (config === null || typeof config !== "object" || Array.isArray(config)) {
    return fail("The configuration is not an object.");
  }
  const c = config as Record<string, unknown>;

  const unknown = Object.keys(c).filter(
    (k) => !(CONFIG_FIELDS as readonly string[]).includes(k),
  );
  if (unknown.length > 0) {
    issues.push(`Unsupported field(s): ${[...unknown].sort().join(", ")}.`);
  }

  if (!KINDS.includes(c.kind as StrategyKind)) issues.push("kind is not a known strategy kind.");
  if (!DIRECTIONS.includes(c.direction as Direction)) issues.push("direction is not valid.");
  if (!TIMEFRAMES.includes(c.timeframe as Timeframe)) issues.push("timeframe is not valid.");

  if (!Array.isArray(c.symbols) || c.symbols.some((v) => typeof v !== "string" || v === "")) {
    issues.push("symbols must be an array of non-empty strings.");
  }
  if (!Array.isArray(c.sessions) || c.sessions.some((v) => !SESSIONS.includes(v as SessionName))) {
    issues.push("sessions must be an array of known session names.");
  }

  for (const flag of ["trendFilter", "volatilityFilter"] as const) {
    if (typeof c[flag] !== "boolean") issues.push(`${flag} must be a boolean.`);
  }

  const spread = num(c.spreadLimitPoints);
  const cooldown = num(c.cooldownSeconds);
  const sensitivity = num(c.entrySensitivity);
  if (spread === null || spread < 0) issues.push("spreadLimitPoints must be a number >= 0.");
  if (cooldown === null || cooldown < 0) issues.push("cooldownSeconds must be a number >= 0.");
  if (sensitivity === null || sensitivity < 1 || sensitivity > 10) {
    issues.push("entrySensitivity must be a number between 1 and 10.");
  }

  const w = c.customWindow as TimeWindow | undefined;
  if (
    w === null ||
    typeof w !== "object" ||
    Array.isArray(w) ||
    typeof w.enabled !== "boolean" ||
    typeof w.start !== "string" ||
    typeof w.end !== "string" ||
    !HHMM.test(w.start) ||
    !HHMM.test(w.end)
  ) {
    issues.push("customWindow must be { enabled: boolean, start: 'HH:mm', end: 'HH:mm' }.");
  }

  if (issues.length > 0) return { ok: false, issues };

  const sorted = (xs: string[]) => [...new Set(xs)].sort();
  const window = w as TimeWindow;

  const canonical = JSON.stringify([
    ["version", FINGERPRINT_VERSION],
    ["kind", c.kind],
    ["symbols", sorted(c.symbols as string[])],
    ["direction", c.direction],
    ["timeframe", c.timeframe],
    ["sessions", sorted(c.sessions as string[])],
    ["customWindow", [window.enabled, window.start, window.end]],
    ["trendFilter", c.trendFilter],
    ["volatilityFilter", c.volatilityFilter],
    ["spreadLimitPoints", spread],
    ["cooldownSeconds", cooldown],
    ["entrySensitivity", sensitivity],
  ]);

  return { ok: true, canonical };
}

/* ------------------------------------------------------------- fingerprint */

/**
 * SHA-256 over the canonical form, prefixed with the algorithm version.
 *
 * Async because that is what the runtime offers: `crypto.subtle.digest` is
 * the cryptographic hash available in both workerd and Node, and it returns a
 * promise. There is no synchronous cryptographic hash common to both, and
 * adding a dependency to avoid an `await` would be a poor trade. The proposal
 * fingerprint in `desk/ledger.ts` already works this way, so the pattern — and
 * the consequence, that fingerprinting happens at the Durable Object boundary
 * rather than inside the synchronous reducer — is established.
 */
export async function fingerprintConfig(config: unknown): Promise<string | null> {
  const check = canonicalizeConfig(config);
  if (!check.ok) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(check.canonical));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${FINGERPRINT_VERSION}:${hex}`;
}

/** What a stored fingerprint turned out to be worth. */
export type FingerprintVerdict = "valid" | "mismatch" | "version" | "malformed";

/**
 * Check a stored fingerprint against the configuration it claims to describe.
 *
 * Requirement 9: a stored fingerprint is never taken on trust. A tampered or
 * stale one must be detected, and the three ways it can be wrong are kept
 * apart because they mean different things to an operator — a version
 * mismatch is an upgrade, a hash mismatch is an edit nobody recorded.
 */
export async function verifyFingerprint(
  config: unknown,
  stored: string,
): Promise<FingerprintVerdict> {
  // Another version's fingerprint covers another version's fields, so it is
  // asked about first: its configuration is old, not malformed.
  if (typeof stored !== "string" || !stored.startsWith(`${FINGERPRINT_VERSION}:`)) {
    return "version";
  }
  const expected = await fingerprintConfig(config);
  if (expected === null) return "malformed";
  return stored === expected ? "valid" : "mismatch";
}

/* --------------------------------------------------------------- defaults */

/**
 * The configuration a new assignment starts from: the parent strategy's own
 * parameters, deep-copied.
 *
 * Copied field by field rather than spread, so adding a field to
 * `StrategyProfile` does not silently add it to every assignment's
 * fingerprint. `symbols` and `sessions` get fresh arrays and `customWindow` a
 * fresh object, because an assignment that shared them with the strategy
 * would let editing one change the other — the exact aliasing §3.1 forbids.
 */
export function configFromStrategy(strategy: StrategyProfile): StrategyAssignmentConfig {
  return {
    kind: strategy.kind,
    symbols: [...strategy.symbols],
    direction: strategy.direction,
    timeframe: strategy.timeframe,
    sessions: [...strategy.sessions],
    customWindow: { ...strategy.customWindow },
    trendFilter: strategy.trendFilter,
    volatilityFilter: strategy.volatilityFilter,
    spreadLimitPoints: strategy.spreadLimitPoints,
    cooldownSeconds: strategy.cooldownSeconds,
    entrySensitivity: strategy.entrySensitivity,
  };
}

/**
 * A deep copy, so two assignments never share a mutable object or array.
 *
 * The field an earlier version stored is left behind, which is what lets an
 * old assignment be saved again.
 */
export function cloneConfig(config: StrategyAssignmentConfig): StrategyAssignmentConfig {
  const { newsBlackout: _retired, ...rest } = config as StrategyAssignmentConfig & { newsBlackout?: unknown };
  return {
    ...rest,
    symbols: [...config.symbols],
    sessions: [...config.sessions],
    customWindow: { ...config.customWindow },
  };
}
