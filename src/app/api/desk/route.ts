import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { SESSION_OWNER_HEADER } from "@/lib/desk/identity";
import type { DeskCommand } from "@/lib/desk/types";

/**
 * The desk's own state: read it, or send it commands.
 *
 * Thin on purpose. All it does is establish who is asking and hand the request
 * to that operator's Durable Object, which is where the accounts, strategies,
 * positions and bot state actually live. The routing decision — one desk per
 * operator — is the only thing this file knows that the Durable Object does
 * not.
 *
 * It still serves a simulation. Nothing downstream of here sends an order to a
 * broker.
 */

export const dynamic = "force-dynamic";

function unauthenticated(): Response {
  return new Response(JSON.stringify({ error: "unauthenticated" }), {
    status: 401,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

/**
 * The Durable Object for the signed-in operator.
 *
 * Named by the user id rather than numbered, so the same operator reaches the
 * same desk from any browser, and so one operator can never be handed
 * another's positions.
 */
async function deskFor(
  request: Request,
  init?: RequestInit | ((userId: string) => RequestInit),
): Promise<Response | null> {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return null;

  const userId = session.user.id;
  const stub = env.DESK.get(env.DESK.idFromName(userId));
  const url = `https://desk.internal/?desk=${encodeURIComponent(userId)}`;
  const resolved = typeof init === "function" ? init(userId) : init;

  /**
   * The one route that may tell a desk who owns it.
   *
   * Built here, from the session this function just resolved, onto a request
   * this function constructs — the incoming request's headers are never
   * forwarded, so a browser sending this header cannot have it reach the
   * desk. The engine routes reach the same Durable Object and deliberately
   * do not set it: an engine grant authorises talking to a desk, not being
   * its operator. See `src/lib/desk/identity.ts`.
   */
  const headersWithOwner = new Headers(resolved?.headers);
  headersWithOwner.set(SESSION_OWNER_HEADER, userId);

  const response = await stub.fetch(url, { ...resolved, headers: headersWithOwner });
  // The Durable Object's own cache-control would be absent; a trading snapshot
  // must never be served from any cache, so it is stated here.
  const out = new Response(response.body, response);
  out.headers.set("cache-control", "no-store");
  return out;
}

export async function GET(request: Request) {
  return (await deskFor(request)) ?? unauthenticated();
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { commands?: DeskCommand[] } | null;
  const commands = Array.isArray(body?.commands) ? body.commands : [];

  const response = await deskFor(request, (userId) => ({
    method: "POST",
    headers: { "content-type": "application/json" },
    // `operatorId` is the server's own answer to "who is this", taken from
    // the session and never from the request body. The client cannot set it:
    // only `commands` is read from what arrived, and this object is built
    // fresh rather than spread from it. The Durable Object uses it to stamp
    // restriction evidence, so a verifier is recorded because the server saw
    // who it was, not because the browser said so.
    body: JSON.stringify({ commands, operatorId: userId }),
  }));
  return response ?? unauthenticated();
}
