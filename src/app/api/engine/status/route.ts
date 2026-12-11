import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { readStatus } from "@/lib/engine/heartbeat";
import { connectivity, degradedReason, engineState } from "@/lib/desk/engine";
import type { DeskEngineStatus, EngineErrorBody } from "@/lib/engine/types";
import type { DeskSnapshot } from "@/lib/desk/types";
import { engineTokenFrom } from "@/lib/engine/verify";

/**
 * Whether an engine is attached, for the operator looking at the desk.
 *
 * Guarded by the operator's existing session, not by the agent token. Two
 * different callers asking two different questions: the agent proves it is the
 * agent, and the operator proves they are the operator. Accepting the agent
 * token here would mean anything holding it could also read the desk's status,
 * and accepting a session on the agent routes would mean a browser could
 * impersonate the engine. Neither is a theoretical concern — they are the same
 * mistake, in opposite directions.
 *
 * It never returns the token, its length, or any part of it. The only thing it
 * says about configuration is whether a token exists at all, which the
 * operator needs to know and which tells an attacker nothing they could not
 * learn by sending one request to the poll route.
 */

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function GET(): Promise<Response> {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) {
    const body: EngineErrorBody = {
      error: "unauthenticated",
      detail: "Sign in to read the engine status.",
    };
    return json(body, 401);
  }

  const now = Date.now();
  const status = await readStatus(env.DB, engineTokenFrom(env) !== null, now);

  // The desk's own view, which is the one the operator actually asked for.
  // Read through the same Durable Object as every other desk read, so it can
  // never disagree with what the desk page is showing.
  const deskId = session.user.id;
  const stub = env.DESK.get(env.DESK.idFromName(deskId));
  const response = await stub.fetch(`https://desk.internal/?desk=${encodeURIComponent(deskId)}`);
  const snapshot = (await response.json()) as DeskSnapshot;

  const state = engineState(snapshot);
  const link = connectivity(state, now);

  const desk: DeskEngineStatus = {
    bound: state.bound,
    boundAt: state.boundAt,
    connectivity: link,
    lastSeenAt: state.lastSeenAt,
    lastProposal: state.last,
    degraded: state.bound ? degradedReason(state, now) : null,
    // An unbound desk opens entries from its own generator, which is not what
    // this field is about: it answers whether an arriving proposal could open
    // anything. Deliberately false for an unbound desk, because a proposal
    // sent to one is refused.
    wouldOpenPositions:
      state.bound && snapshot.botState === "Running" && link === "connected",
    paperOnly: true,
  };

  // The agent token is never in either half of this, in any form.
  return json({ ...status, desk });
}
