import { env } from "cloudflare:workers";
import { recordHeartbeat } from "@/lib/engine/heartbeat";
import type { EngineErrorBody, PollResponse } from "@/lib/engine/types";
import { deskExists } from "@/lib/engine/desks";
import { d1NonceStore, engineTokenFrom, verifyEngineRequest } from "@/lib/engine/verify";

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

  // Agent-reported, therefore untrusted. Capped and stored for display only;
  // nothing below or downstream reads it to make a decision.
  await recordHeartbeat(env.DB, now, payload?.agentVersion, payload?.state);

  // The desk the agent says it serves, recorded so that desk can show its own
  // connectivity rather than the global agent's. Untrusted: an agent naming a
  // desk it does not serve gets that desk's clock updated and nothing else —
  // it cannot bind a desk, and it cannot make one accept a proposal.
  const deskId = typeof payload?.deskId === "string" && payload.deskId.length > 0 && payload.deskId.length <= 64
    ? payload.deskId
    : null;

  // Checked before the namespace is touched at all. `idFromName` is total, so
  // fetching a stub for an id nobody owns would create a Durable Object and
  // its storage — one per invented id, at one request each.
  const known = deskId !== null && (await deskExists(env.DB, deskId));

  if (deskId !== null && known) {
    try {
      const stub = env.DESK.get(env.DESK.idFromName(deskId));
      await stub.fetch(`https://desk.internal/?desk=${encodeURIComponent(deskId)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ commands: [{ type: "recordEngineSeen", at: now }] }),
      });
    } catch (error) {
      // A desk that cannot record a check-in must not fail the poll. The agent
      // is up either way, and the global heartbeat above already proves it.
      console.warn("[engine] desk check-in not recorded", error);
    }
  }

  const response: PollResponse = {
    work: "none",
    serverTime: now,
    nextPollSeconds: NEXT_POLL_SECONDS,
    requestId: verification.metadata.requestId,
    ingestionEnabled: true,
    // Null when the agent named no desk, and also when it named one that does
    // not exist: a misconfigured agent sees its own setting fail to come back.
    deskId: known ? deskId : null,
  };
  return json(response);
}
