import { env } from "cloudflare:workers";
import { validateProposal } from "@/lib/engine/proposal";
import type { EngineErrorBody, ProposalRecord } from "@/lib/engine/types";
import { deskExists } from "@/lib/engine/desks";
import { DESK_NOT_AUTHORIZED, deskAuthorized } from "@/lib/engine/authorization";
import { d1NonceStore, engineTokenFrom, verifyEngineRequest } from "@/lib/engine/verify";
import { decisionFromDesk, unavailableBody } from "@/lib/engine/deskCall";

/**
 * Where a proposal arrives.
 *
 * Five authorities, in order, and each one can refuse on its own:
 *
 *  1. The envelope — token, clock, nonce. Decided here. Answers *is this our
 *     engine?* and nothing else.
 *  2. The payload's shape. Decided here.
 *  3. That this engine is **authorized** for the desk it named. Decided here,
 *     against server-side grants. This is the check Master 03 did not have:
 *     without it, a valid token plus an edited `deskId` reached any bound
 *     desk on the account.
 *  4. That the desk exists, so `idFromName` cannot be used to mint a Durable
 *     Object — and refused with the *same* answer as an unauthorized desk, so
 *     neither can be used to discover the other.
 *  5. Everything else — binding, account, prices, risk, idempotency. Decided
 *     by the desk, inside the Durable Object, which is the only component
 *     allowed to say yes.
 *
 * This route cannot open a position. It has no code path that creates one, and
 * what it returns is a report of the desk's decision rather than a decision of
 * its own. Nothing downstream reaches a broker.
 */

export const dynamic = "force-dynamic";

/** The desk's answer, translated to a status an agent can act on. */
const STATUS: Record<string, number> = {
  // Well formed, and the desk refused it. Not the agent's fault and not
  // retryable with the same payload.
  rejected: 422,
  // Already decided. Idempotent: say so plainly rather than refusing, because
  // an agent that retried after a timeout did the right thing.
  duplicate: 200,
  accepted: 201,
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function POST(request: Request): Promise<Response> {
  const verification = await verifyEngineRequest(request, {
    token: engineTokenFrom(env),
    nonces: d1NonceStore(env.DB),
  });

  if (!verification.ok) {
    const body: EngineErrorBody = {
      error: verification.reason,
      detail: `The request was refused: ${verification.reason}.`,
    };
    return json(body, verification.status);
  }
  const requestId = verification.metadata.requestId;

  const payload = (await request.json().catch(() => null)) as { proposal?: unknown } | null;
  const validation = validateProposal(payload?.proposal, Date.now());

  if (!validation.ok) {
    const body: EngineErrorBody = {
      error: validation.reason,
      // The validator's own wording, which never contains the submitted value.
      detail: validation.field ? `${validation.field}: ${validation.detail}` : validation.detail,
      requestId,
    };
    return json(body, 400);
  }

  const { proposal } = validation;

  // Authorization before existence, and one answer for both. A 404 for an
  // unknown desk beside a 403 for an unauthorized one would hand an engine a
  // way to enumerate the account's operators one id at a time.
  const granted = await deskAuthorized(env.DB, verification.engineId, proposal.deskId);
  if (!granted || !(await deskExists(env.DB, proposal.deskId))) {
    return json({ ...DESK_NOT_AUTHORIZED, requestId }, 403);
  }

  /**
   * Ask the desk, and classify whatever comes back.
   *
   * The three ways this can fail — the stub rejecting, a non-success
   * response, and a success that is not a decision — are told apart in
   * `decisionFromDesk`, along with why they all end in the same answer and
   * why that answer says *unknown* rather than *rejected*. Nothing is
   * retried from here.
   */
  const stub = env.DESK.get(env.DESK.idFromName(proposal.deskId));
  const decision = await decisionFromDesk(() =>
    stub.fetch("https://desk.internal/proposal?desk=" + encodeURIComponent(proposal.deskId), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ proposal, receivedAt: Date.now() }),
    }),
  );

  if (decision.kind === "unavailable") {
    console.error("[engine] desk could not decide", {
      requestId,
      failure: decision.failure,
      status: decision.status,
    });
    return json(unavailableBody(requestId), 503);
  }

  const { record } = decision;

  if (record.outcome.kind === "accepted") {
    return json(
      {
        status: "accepted",
        proposalId: record.proposalId,
        // Counted, not listed. Position ids are the desk's internal handles
        // and an engine has no use for them.
        positions: record.outcome.positionIds.length,
        entryPrice: record.outcome.entryPrice,
        entrySource: record.outcome.entrySource,
        requestId,
      },
      STATUS.accepted!,
    );
  }

  const { reason, detail } = record.outcome;
  const duplicate = reason === "duplicate";

  return json(
    {
      status: duplicate ? "duplicate" : "rejected",
      proposalId: record.proposalId,
      reason,
      // The desk's own operator-facing wording. It names a rule, never a
      // balance, a position or anything else about the desk's contents.
      detail,
      requestId,
    },
    duplicate ? STATUS.duplicate! : STATUS.rejected!,
  );
}
