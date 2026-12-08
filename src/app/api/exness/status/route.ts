import { env } from "cloudflare:workers";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { ExnessReader, credentialsFrom } from "@/lib/exness/client";

/**
 * Whether the read-only Exness connection works, and what it sees.
 *
 * Phase B of `LIVE-EXECUTION-SCOPE.md`. This reads; it never writes. The
 * client behind it has no order path at all, so there is nothing here that
 * could place a trade even if this route were called with the wrong key.
 *
 * It exists to answer the only question that matters before anything is built
 * on top: does a signed request from a Cloudflare Worker reach Exness and come
 * back with this account's real balance? Every later phase assumes yes.
 */

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function GET(): Promise<Response> {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) return json({ error: "unauthenticated" }, 401);

  const credentials = credentialsFrom(env);
  if (!credentials) {
    // Not an error. A desk with no key is the normal state of this build, and
    // it should read as "nothing is connected" rather than as a fault.
    return json({
      connected: false,
      reason: "not-configured",
      detail:
        "No Exness credentials are set. The desk is running entirely on simulated data.",
      required: [
        "EXNESS_API_KEY",
        "EXNESS_PRIVATE_KEY",
        "EXNESS_GATEWAY_HOST",
        "EXNESS_ACCOUNT_ID",
      ],
    });
  }

  const reader = new ExnessReader(credentials);

  // Discovery first, because everything else needs the access point and
  // because a failure here is diagnostic: it means the gateway host or the
  // key is wrong, before any account-scoped permission is involved.
  const accessPoint = await reader.resolveAccessPoint();
  if (!accessPoint.ok) {
    return json({ connected: false, stage: "access-point", failure: accessPoint.failure }, 502);
  }

  const [account, snapshot] = await Promise.all([reader.account(), reader.snapshot()]);
  if (!account.ok) return json({ connected: false, stage: "account", failure: account.failure }, 502);
  if (!snapshot.ok) {
    return json({ connected: false, stage: "snapshot", failure: snapshot.failure }, 502);
  }

  return json({
    connected: true,
    // Never the key, never the signature, never the access point host — a
    // diagnostic route is still a route, and none of those help the operator
    // read this page.
    account: {
      accountId: account.value.account_id,
      currency: account.value.settings?.currency ?? null,
      leverage: account.value.settings?.leverage ?? null,
      tradeMode: account.value.settings?.trade_mode ?? null,
      status: account.value.settings?.account_status ?? null,
    },
    live: {
      balance: snapshot.value.account_state.balance,
      equity: snapshot.value.account_state.equity,
      usedMargin: snapshot.value.account_state.used_margin,
      openPositions: snapshot.value.positions?.length ?? 0,
      restingOrders: snapshot.value.orders?.length ?? 0,
    },
    note: "Read-only. This desk places no orders; the bot remains simulated.",
  });
}
