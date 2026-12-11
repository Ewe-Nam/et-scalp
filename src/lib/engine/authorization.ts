/**
 * Which desk an authenticated engine is allowed to touch.
 *
 * Master 03 answered one question — *is this our engine?* — and then let the
 * answer stand in for a second, different question: *may this engine reach
 * that desk?* A desk id arriving in a request body is a claim. Treating it as
 * a permission meant any holder of the shared token could update any existing
 * desk's heartbeat, and submit proposals to any bound desk, by changing one
 * string in a JSON payload.
 *
 * The rule here is the missing half, and it is deliberately boring:
 *
 *   authenticate  ->  resolve identity  ->  check the grant  ->  act
 *
 * Every step is server-side. Nothing in the request body influences steps two
 * or three. An engine with no grant reaches no desk, because the default has
 * to be "no" — an authorization check that defaults to yes when its table is
 * empty is not a check.
 */

/** The narrow slice of D1 this needs. Typed locally so tests can fake it. */
export interface GrantLookup {
  prepare(query: string): {
    bind(...values: unknown[]): {
      first<T>(): Promise<T | null>;
      all<T>(): Promise<{ results: T[] }>;
    };
  };
}

/**
 * The identity behind a verified request.
 *
 * With one shared token there is exactly one identity and it is a constant.
 * That is stated rather than disguised: deriving an id from a hash of the
 * token would look like per-engine identity while providing none, and would
 * tie credential rotation to a database row for no benefit.
 *
 * The shape is what matters. When per-engine tokens arrive, this function
 * resolves whichever token matched to its own id, every caller is unchanged,
 * and the grant table already keys on it.
 */
export const DEFAULT_ENGINE_ID = "default";

export function engineIdentityFor(_verifiedToken: string): string {
  return DEFAULT_ENGINE_ID;
}

/** Desk ids are operator user ids. Anything outside this is not one. */
export function wellFormedDeskId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64;
}

/**
 * May this engine reach this desk?
 *
 * Fails closed on every path: a malformed id, an empty table, a missing row
 * and a database error all return false. The caller cannot tell them apart,
 * and neither can the engine — which is the point of the generic refusal the
 * routes return.
 *
 * Note what is deliberately NOT checked here: whether the desk exists. A grant
 * naming a desk that was never created is simply a grant that matches nothing,
 * and answering "unauthorized" for both an unauthorized desk and an unknown
 * one is what stops an engine enumerating which operators exist. Master 03
 * answered 404 for an unknown desk and 2xx for a known one, which told a
 * caller exactly that.
 */
export async function deskAuthorized(
  db: GrantLookup,
  engineId: string,
  deskId: unknown,
): Promise<boolean> {
  if (!wellFormedDeskId(deskId)) return false;
  if (engineId.length === 0 || engineId.length > 64) return false;

  try {
    const row = await db
      .prepare(
        "SELECT 1 AS granted FROM engine_desk_grant WHERE engine_id = ? AND desk_id = ? LIMIT 1",
      )
      .bind(engineId, deskId)
      .first<{ granted: number }>();
    return row !== null;
  } catch (error) {
    // A lookup that cannot run is not permission. Logged without the ids,
    // because the operator's user id is not something to scatter through logs.
    console.error("[engine] authorization lookup failed", error);
    return false;
  }
}

/**
 * Every desk this engine may reach.
 *
 * Only used by the operator-facing status route, so the UI can say which desks
 * an engine is configured for rather than leaving the operator to guess.
 */
export async function authorizedDesks(db: GrantLookup, engineId: string): Promise<string[]> {
  try {
    const { results } = await db
      .prepare("SELECT desk_id FROM engine_desk_grant WHERE engine_id = ? ORDER BY desk_id")
      .bind(engineId)
      .all<{ desk_id: string }>();
    return results.map((r) => r.desk_id);
  } catch (error) {
    console.error("[engine] authorized desk listing failed", error);
    return [];
  }
}

/**
 * The one refusal shape both engine routes use for an authorization failure.
 *
 * Identical whether the desk is unknown, belongs to another operator, or has
 * simply never been granted. The status is 403 rather than 404 for the same
 * reason: 404 would answer "does this desk exist?", which is not a question an
 * engine gets to ask.
 */
export const DESK_NOT_AUTHORIZED = {
  error: "desk-not-authorized",
  detail: "This engine is not authorized for that desk.",
} as const;
