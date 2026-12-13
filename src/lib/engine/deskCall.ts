/**
 * Calling the desk, and being honest about what came back.
 *
 * Three things can go wrong between a Worker route and a Durable Object, and
 * they are not the same thing:
 *
 *  1. **The stub rejects.** No response is ever produced. The object may not
 *     have started, the call may have been evicted, the platform may have
 *     refused it. `response.ok` is never consulted because there is no
 *     response — only a `try` around the call catches this, and without one
 *     the route answers an unhandled 500.
 *  2. **The object answers, unsuccessfully.** It reached its own boundary and
 *     said so. Different cause, same consequence: no decision.
 *  3. **The object answers 200 with something that is not a decision.** A
 *     body that will not parse, or parses without an outcome, is not an
 *     answer however healthy its status line looks.
 *
 * All three end in the same thing being told to the agent, and the wording of
 * that is the point of this module. "Unavailable" is **not** "rejected". The
 * desk may have decided the proposal; it may have opened a position for it.
 * We do not know. Reporting a rejection here would be a lie an agent could
 * act on, and an agent that believed it might resubmit the same trade under a
 * fresh id — which is exactly the duplicate the ledger exists to prevent, let
 * in through the front door.
 *
 * So the answer says the outcome is unknown, and that retrying under the
 * **same** proposal id is safe. It is: the ledger decides a repeat by its id
 * and its contents, not by how the previous attempt ended. Nothing retries
 * automatically from here — a retry is the agent's decision, and one issued
 * from inside the route would be a request the agent never counted.
 */

import type { ProposalRecord } from "./types";

/** Which of the three went wrong. For logs and tests, never for the agent. */
export type DeskFailure =
  /** The stub call rejected; no response existed. */
  | "threw"
  /** A response arrived with a non-success status. */
  | "status"
  /** A success whose body was not a decision. */
  | "unreadable";

export type DeskDecision =
  | { kind: "decided"; record: ProposalRecord }
  | { kind: "unavailable"; failure: DeskFailure; status?: number; error?: unknown };

/** The detail returned whenever the outcome is genuinely unknown. */
export const UNAVAILABLE_DETAIL =
  "The desk could not be reached, so this proposal's outcome is unknown." +
  " Retrying with the same proposalId is safe and will not open a second position.";

/** The body a route returns for any of the three failures. */
export function unavailableBody(requestId: string) {
  return { error: "desk-unavailable", detail: UNAVAILABLE_DETAIL, requestId } as const;
}

/**
 * Ask the desk to decide, and classify whatever happens.
 *
 * `call` is the stub fetch, passed in rather than built here so this is
 * testable without a Durable Object namespace.
 */
export async function decisionFromDesk(call: () => Promise<Response>): Promise<DeskDecision> {
  let response: Response;
  try {
    response = await call();
  } catch (error) {
    return { kind: "unavailable", failure: "threw", error };
  }

  if (!response.ok) {
    return { kind: "unavailable", failure: "status", status: response.status };
  }

  try {
    const body = (await response.json()) as { record?: ProposalRecord } | null;
    const record = body?.record;
    // A 200 is not a decision. The outcome is what makes it one.
    if (!record?.outcome) {
      return { kind: "unavailable", failure: "unreadable" };
    }
    return { kind: "decided", record };
  } catch (error) {
    return { kind: "unavailable", failure: "unreadable", error };
  }
}

/**
 * Record a check-in with the desk, reporting rather than hiding a failure.
 *
 * A poll answers one question — is the agent alive — and the global heartbeat
 * answers it before this runs, so a desk that cannot record the check-in must
 * never fail the poll. What it must also not do is look like success. Before
 * this existed, a desk that had silently stopped recording check-ins was
 * indistinguishable from a healthy one at the route, while its own panel
 * drifted towards "engine absent" with nothing to explain it.
 */
export async function checkInWithDesk(
  call: () => Promise<Response>,
): Promise<{ state: "recorded" | "unavailable"; failure?: DeskFailure; status?: number }> {
  try {
    const response = await call();
    if (!response.ok) return { state: "unavailable", failure: "status", status: response.status };
    return { state: "recorded" };
  } catch {
    return { state: "unavailable", failure: "threw" };
  }
}
