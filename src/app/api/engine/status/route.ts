import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { readStatus } from "@/lib/engine/heartbeat";
import type { EngineErrorBody } from "@/lib/engine/types";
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

  const status = await readStatus(env.DB, engineTokenFrom(env) !== null, Date.now());
  return json(status);
}
