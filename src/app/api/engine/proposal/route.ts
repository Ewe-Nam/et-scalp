import { env } from "cloudflare:workers";
import { validateProposal } from "@/lib/engine/proposal";
import type { EngineErrorBody, ProposalRecord } from "@/lib/engine/types";
import { deskExists } from "@/lib/engine/desks";
import { d1NonceStore, engineTokenFrom, verifyEngineRequest } from "@/lib/engine/verify";

/**
 * Where a proposal arrives.
 *
 * Four authorities, in order, and each one can refuse on its own:
 *
 *  1. The envelope — token, clock, nonce. Decided here.
 *  2. The payload's shape. Decided here.
 *  3. That the desk named actually exists. Decided here, against the user
 *     table, because `idFromName` will happily mint a Durable Object for any
 *     string an agent cares to send and a desk conjured that way would be a
 *     real object holding real storage.
 *  4. Everything else — binding, account, prices, risk, duplication. Decided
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

  if (!(await deskExists(env.DB, proposal.deskId))) {
    // Deliberately the same wording whether the id is malformed, belongs to a
    // deleted operator or was never anyone's. An agent has no business
    // enumerating which desk ids exist.
    return json(
      { error: "unknown-desk", detail: "No desk is registered under that id.", requestId },
      404,
    );
  }

  const stub = env.DESK.get(env.DESK.idFromName(proposal.deskId));
  const response = await stub.fetch("https://desk.internal/proposal?desk=" + encodeURIComponent(proposal.deskId), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ proposal, receivedAt: Date.now() }),
  });

  if (!response.ok) {
    return json(
      { error: "desk-unavailable", detail: "The desk could not decide the proposal.", requestId },
      503,
    );
  }

  const { record } = (await response.json()) as { record: ProposalRecord };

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
