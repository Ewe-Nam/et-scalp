/**
 * Who a desk belongs to, and who is allowed to say so.
 *
 * Master 04D made the stored desk owner the operator identity for eligibility
 * decisions. It did not constrain who could *write* that owner: the Durable
 * Object recorded whatever `?desk=` said on first contact, and four Worker
 * routes reach it that way. An engine polling a desk nobody had opened yet
 * would have established that desk's owner.
 *
 * The four, by what actually authenticates them:
 *
 *  - `/api/desk` — the operator's live session. **The one route authorised to
 *    establish ownership.**
 *  - `/api/engine/poll` — engine token.
 *  - `/api/engine/proposal` — engine token.
 *  - `/api/engine/status` — the operator's live session, read-only. It takes
 *    its desk from `session.user.id`, so it *could* assert an owner
 *    correctly, and deliberately does not: owner establishment belongs to one
 *    designated route, not to every route that happens to hold a session. A
 *    status read on an unowned desk leaves it unowned.
 *
 * Two separate rules, then. An engine token says an engine may talk to a
 * desk, never that an operator is present. A session says an operator is
 * present, but only `/api/desk` is designated to act on that. This module is
 * where both are written down.
 *
 * Kept pure and separate from `bot.ts` on purpose: the project has no Workers
 * test pool, so a decision embedded in the Durable Object's request handler
 * cannot be tested directly. This can.
 */

/**
 * The internal header carrying the session-resolved operator.
 *
 * Set by `src/app/api/desk/route.ts` on a request it constructs itself, and
 * by nothing else — not by `/api/engine/status`, which holds a session of its
 * own and is deliberately left unable to establish ownership. It is never
 * copied from an incoming browser request: the desk route builds a fresh
 * `RequestInit` rather than forwarding the one it received, so a client
 * sending this header cannot have it reach the desk.
 *
 * A Durable Object stub is not addressable from outside the Worker, so the
 * header has no public surface to be spoofed on.
 */
export const SESSION_OWNER_HEADER = "x-et-session-owner";

export type OwnerRefusal =
  /** The request named no desk at all. */
  | "desk-id-missing"
  /** The desk named is not the one this object holds. */
  | "desk-id-mismatch"
  /** A session claimed an owner that is not this desk's. */
  | "owner-mismatch";

export type OwnerDecision =
  /** First contact from an authenticated operator: record this owner. */
  | { kind: "establish"; owner: string }
  /** The owner is already known; use it. */
  | { kind: "existing"; owner: string }
  /**
   * No owner, and nobody present who may establish one.
   *
   * The request proceeds — an engine check-in, or a status read, on a desk
   * the operator has not opened yet is not an error — but it proceeds with
   * **no operator**, so every eligibility-dependent decision downstream fails
   * closed. This is the case that used to silently mint an owner.
   */
  | { kind: "unowned" }
  /** Fail closed. */
  | { kind: "refuse"; reason: OwnerRefusal };

export interface OwnerInput {
  /** What the Durable Object already has in storage, or null. */
  storedOwner: string | null;
  /** The `?desk=` parameter, which also names this object. */
  deskParam: string | null;
  /**
   * The operator the authenticated desk route resolved from the session, or
   * null when the request did not come through that route — the two
   * engine-token routes, and the session-authenticated status route, which
   * does not send it.
   */
  sessionOwner: string | null;
}

/**
 * Decide the desk's operator for one request.
 *
 * The rules, in the order they are checked:
 *
 *  1. A request that names no desk is refused. It cannot be reasoned about.
 *  2. With an owner already stored, the desk named must be that owner, and a
 *     session claiming to be someone else is refused. A request carrying no
 *     owner context simply uses the stored owner, which is how engine
 *     check-ins and status reads keep working for desks already set up.
 *  3. With no owner stored, only the designated owner context may establish
 *     one, and only for itself. Everything else proceeds unowned.
 *
 * The stored owner is never replaced. There is no branch that writes over an
 * existing one, by any route.
 */
export function resolveDeskOwner(input: OwnerInput): OwnerDecision {
  const { storedOwner, deskParam, sessionOwner } = input;

  if (!deskParam) return { kind: "refuse", reason: "desk-id-missing" };

  if (storedOwner !== null) {
    // The object's own name is derived from the desk id, so a mismatch here
    // should be unreachable. Checked anyway: "unreachable" is a property of
    // today's callers, and this is the line that would otherwise let a fifth
    // one address the wrong desk.
    if (deskParam !== storedOwner) return { kind: "refuse", reason: "desk-id-mismatch" };
    if (sessionOwner !== null && sessionOwner !== storedOwner) {
      return { kind: "refuse", reason: "owner-mismatch" };
    }
    return { kind: "existing", owner: storedOwner };
  }

  // No owner yet, and no owner context on this request. An engine token
  // authorises reaching this desk without making an operator present; the
  // status route has an operator but is not the route designated to say so.
  // Neither creates an owner.
  if (sessionOwner === null) return { kind: "unowned" };

  // A session may only establish itself as the owner of its own desk.
  if (sessionOwner !== deskParam) return { kind: "refuse", reason: "owner-mismatch" };

  return { kind: "establish", owner: sessionOwner };
}

/** The operator a decision yields, or null where there is none to trust. */
export function ownerOf(decision: OwnerDecision): string | null {
  return decision.kind === "establish" || decision.kind === "existing" ? decision.owner : null;
}
