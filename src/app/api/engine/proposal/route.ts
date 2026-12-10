import { env } from "cloudflare:workers";
import { validateProposal } from "@/lib/engine/proposal";
import type { EngineErrorBody } from "@/lib/engine/types";
import { d1NonceStore, engineTokenFrom, verifyEngineRequest } from "@/lib/engine/verify";

/**
 * Where a proposal will arrive. It is refused.
 *
 * The route exists in this phase so both sides can be written and exercised
 * against the same contract before either is allowed to act on it: the agent
 * can learn to build a valid envelope, and the validator can be proven against
 * real payloads, while the answer to every single one of them is no.
 *
 * It validates first and refuses second, on purpose. Refusing before
 * validating would be one line shorter and would make the endpoint useless —
 * an engine author would get the same answer for a well-formed proposal and a
 * malformed one, and would learn nothing until the phase that accepts them.
 * So a bad proposal is rejected with the reason it is bad, and a good one is
 * rejected because ingestion is off.
 *
 * Nothing here opens a position, writes desk state, or reaches a Durable
 * Object. There is no code path from this file to one.
 */

export const dynamic = "force-dynamic";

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

  // Valid, and still refused. 501 rather than 403: the request was correct and
  // the operator is permitted to make it; the Worker has not implemented
  // acting on it yet. That distinction is what tells an engine author to keep
  // the payload and wait, rather than to go looking for a permission to fix.
  const body: EngineErrorBody = {
    error: "ingestion-disabled",
    detail:
      "The proposal is well formed and was not acted on. Proposal ingestion is not enabled in this build.",
    requestId,
  };
  return json(body, 501);
}
