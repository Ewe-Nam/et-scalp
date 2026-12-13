import { env } from "cloudflare:workers";
import { recordHeartbeat } from "@/lib/engine/heartbeat";
import type { EngineErrorBody, PollResponse } from "@/lib/engine/types";
import { deskExists } from "@/lib/engine/desks";
import {
  DESK_NOT_AUTHORIZED,
  deskAuthorized,
  wellFormedDeskId,
} from "@/lib/engine/authorization";
import { d1NonceStore, engineTokenFrom, verifyEngineRequest } from "@/lib/engine/verify";
import { checkInWithDesk } from "@/lib/engine/deskCall";

/**
 * The engine asks whether there is anything to do. There is not.
 *
 * This is the whole of the agent's inbound surface in Master 02, and it
 * deliberately does nothing beyond proving that an authenticated request from
 * a laptop reaches the Worker and comes back with a structured answer. It
 * creates no task, generates no signal, and touches no desk.
 *
 * The Worker never dials the laptop. There is no inbound path to one, and
 * designing as if there were is how a system ends up depending on a tunnel.
 * Every exchange starts here, with the agent asking.
 */

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/**
 * How long the agent should wait before asking again.
 *
 * Returned by the server rather than fixed in the agent, so the polling rate
 * can be changed without shipping a new laptop build — and so a Worker under
 * load can ask every agent to back off without relying on any of them to
 * interpret a 429 correctly.
 */
const NEXT_POLL_SECONDS = 30;

export async function POST(request: Request): Promise<Response> {
  const verification = await verifyEngineRequest(request, {
    token: engineTokenFrom(env),
    nonces: d1NonceStore(env.DB),
  });

  if (!verification.ok) {
    const body: EngineErrorBody = {
      error: verification.reason,
      // Names the protocol rule that was broken and nothing else. No reason
      // code here narrows the token, and none repeats what was sent.
      detail: `The request was refused: ${verification.reason}.`,
    };
    return json(body, verification.status);
  }

  const now = Date.now();
  const payload = (await request.json().catch(() => null)) as Record<string, unknown> | null;

  // The desk the agent says it serves. A claim, not a permission — which is
  // precisely what Master 03 got wrong here. Authorization is decided below,
  // from server-side state, before anything at all is written.
  const claimedDesk = wellFormedDeskId(payload?.deskId) ? payload.deskId : null;

  if (claimedDesk !== null) {
    // Resolved by the verifier from the credential that just passed, never
    // from the body.
    const engineId = verification.engineId;

    // Authorization first, existence second, and the same refusal for both.
    // Answering differently would let an engine enumerate which operators
    // exist by watching which desk ids come back 404 and which come back 403.
    const granted = await deskAuthorized(env.DB, engineId, claimedDesk);
    const known = granted && (await deskExists(env.DB, claimedDesk));

    if (!granted || !known) {
      // Refused before the heartbeat is recorded, before the namespace is
      // touched, and before anything is written anywhere. An unauthorized
      // poll must leave no trace that could make another operator's desk look
      // connected — that was the whole of the vulnerability.
      return json({ ...DESK_NOT_AUTHORIZED, requestId: verification.metadata.requestId }, 403);
    }
  }

  // Agent-reported, therefore untrusted. Capped and stored for display only;
  // nothing below or downstream reads it to make a decision.
  await recordHeartbeat(env.DB, now, payload?.agentVersion, payload?.state);

  const deskId = claimedDesk;

  /**
   * The desk check-in, which must not be able to fail the poll.
   *
   * Non-fatal by design — the global heartbeat above already proved the agent
   * is alive — but reported rather than swallowed, so a desk that has quietly
   * stopped recording check-ins stops looking like a healthy poll.
   */
  let deskCheckIn: PollResponse["deskCheckIn"] = "not-requested";

  if (deskId !== null) {
    const stub = env.DESK.get(env.DESK.idFromName(deskId));
    const outcome = await checkInWithDesk(() =>
      stub.fetch(`https://desk.internal/?desk=${encodeURIComponent(deskId)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ commands: [{ type: "recordEngineSeen", at: now }] }),
      }),
    );
    deskCheckIn = outcome.state;
    if (outcome.state === "unavailable") {
      console.warn("[engine] desk check-in not recorded", {
        failure: outcome.failure,
        status: outcome.status,
      });
    }
  }

  const response: PollResponse = {
    work: "none",
    serverTime: now,
    nextPollSeconds: NEXT_POLL_SECONDS,
    requestId: verification.metadata.requestId,
    ingestionEnabled: true,
    // Non-null only for a desk this engine is authorized for and that exists.
    // An agent naming no desk gets null; one naming a desk it may not reach
    // never arrives here at all.
    deskId,
    deskCheckIn,
  };
  return json(response);
}
