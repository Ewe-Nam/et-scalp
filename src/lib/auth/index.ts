import { env } from "cloudflare:workers";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { drizzle } from "drizzle-orm/d1";
import { authOptions } from "./options";
import {
  SIGN_IN_ACCOUNT_RULE,
  SIGN_IN_SUBNET_RULE,
  accountKey,
  judgeAttempt,
  subnetKey,
  type LimitRule,
} from "./account-limit";
import * as schema from "./schema";

const SIGN_IN_PATH = "/sign-in/email";

/**
 * Count one attempt against an account and say whether it may proceed.
 *
 * The statement is the whole of `stepAttempt` from `./account-limit`, written
 * as SQL so that the read, the decision and the write are one atomic step in
 * D1 rather than three that two isolates could interleave. The `CASE` arms are
 * that function's two branches: a window that has run out starts again at one,
 * and a window still open counts up without moving its own start. `RETURNING`
 * hands back what was stored, so nothing has to be read again to judge it.
 */
async function countSignInAttempt(key: string, now: number, rule: LimitRule) {
  const row = await env.DB.prepare(
    `INSERT INTO rate_limit (id, key, count, last_request)
     VALUES (?1, ?2, 1, ?3)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN ?3 - rate_limit.last_request >= ?4
                    THEN 1 ELSE rate_limit.count + 1 END,
       last_request = CASE WHEN ?3 - rate_limit.last_request >= ?4
                           THEN ?3 ELSE rate_limit.last_request END
     RETURNING count, last_request`,
  )
    .bind(key, key, now, rule.windowMs)
    .first<{ count: number; last_request: number }>();

  // Fail closed only on a missing row, which RETURNING should make impossible;
  // treating an unreadable result as "allowed" would hand an attacker a way to
  // switch the limit off by breaking the write.
  if (!row) {
    throw new APIError("TOO_MANY_REQUESTS", {
      message: "Too many sign-in attempts. Try again later.",
    });
  }

  return judgeAttempt({ count: row.count, lastRequest: row.last_request }, now, rule);
}

function createAuth() {
  const secret = env.BETTER_AUTH_SECRET;
  if (!secret) {
    throw new Error(
      "BETTER_AUTH_SECRET is not set. Sessions cannot be signed without it. " +
        "Set it in .dev.vars locally, or with `npx cf secret put BETTER_AUTH_SECRET` for the deployed Worker.",
    );
  }

  const baseURL = env.BETTER_AUTH_URL || undefined;

  return betterAuth({
    ...authOptions,
    secret,
    // Optional. Left unset, the origin is taken from the incoming request,
    // which is correct for a single-domain Worker.
    baseURL,
    advanced: {
      ...authOptions.advanced,
      /**
       * Better Auth marks the cookie `Secure` in production already. Deriving
       * it from the scheme instead makes it certain rather than dependent on
       * how NODE_ENV happens to be set inside the Worker — and still leaves
       * plain-HTTP localhost working during development.
       */
      useSecureCookies: baseURL ? baseURL.startsWith("https://") : true,
    },
    database: drizzleAdapter(drizzle(env.DB, { schema }), {
      provider: "sqlite",
      schema,
    }),
    hooks: {
      /**
       * The per-account half of the sign-in limit. Better Auth's own rule
       * still runs — this does not replace it — and bounds one address; these
       * two bound one account, first per attacking network and then across
       * all of them, so guessing is limited without the account itself
       * becoming something a stranger can lock.
       *
       * It runs before the credential is checked and spends the budget for
       * every address alike, so the 429 is the same whether or not anyone
       * holds that address. The response says nothing a guesser could use.
       */
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== SIGN_IN_PATH) return;
        const email = (ctx.body as { email?: unknown } | undefined)?.email;
        if (typeof email !== "string" || email.length === 0) return;

        const now = Date.now();
        const ip = ctx.headers?.get("cf-connecting-ip") ?? null;

        // Both buckets are spent on every attempt, so neither can be starved
        // by an attacker who only ever trips the other.
        const [bySubnet, byAccount] = await Promise.all([
          countSignInAttempt(await subnetKey(email, ip, secret), now, SIGN_IN_SUBNET_RULE),
          countSignInAttempt(await accountKey(email, secret), now, SIGN_IN_ACCOUNT_RULE),
        ]);

        const verdict = !bySubnet.allowed ? bySubnet : byAccount;
        if (verdict.allowed) return;

        throw new APIError("TOO_MANY_REQUESTS", {
          message: "Too many sign-in attempts. Try again later.",
          // Seconds, as Better Auth's own limiter reports them. It names a
          // wait, not a reason, and never whether the address is registered.
          retryAfter: verdict.retryAfterSeconds,
        });
      }),

      /**
       * A sign-in that worked costs nothing. Clearing the bucket is what keeps
       * the limit aimed at failures: an operator signing in and out through a
       * working day never accumulates, while a guess loop — which by
       * definition never reaches here — accumulates every time.
       */
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== SIGN_IN_PATH) return;
        if (!ctx.context.newSession) return;
        const email = (ctx.body as { email?: unknown } | undefined)?.email;
        if (typeof email !== "string" || email.length === 0) return;

        const ip = ctx.headers?.get("cf-connecting-ip") ?? null;
        const keys = await Promise.all([
          subnetKey(email, ip, secret),
          accountKey(email, secret),
        ]);
        await env.DB.batch(
          keys.map((key) =>
            env.DB.prepare("DELETE FROM rate_limit WHERE key = ?1").bind(key),
          ),
        );
      }),
    },
    // Must come last. It lets Server Actions — the sign-in and sign-out forms —
    // write the session cookie, which they otherwise cannot do.
    plugins: [nextCookies()],
  });
}

/**
 * Inferred rather than written as `ReturnType<typeof betterAuth>`: Better Auth
 * narrows its return type from the options it is given, and the broad form
 * loses the typed `api` surface the callers rely on.
 */
type AuthInstance = ReturnType<typeof createAuth>;

let cached: AuthInstance | null = null;

/**
 * The Better Auth instance for this Worker.
 *
 * Built on first use rather than at module scope so that importing this file
 * cannot throw while the Worker is still starting up, and so a missing secret
 * surfaces as a handled error on the request that needed it rather than taking
 * down every route in the app.
 *
 * The instance is cached per isolate. That is safe because a D1 binding is a
 * handle, not a live connection — unlike a Postgres pool it carries no
 * per-request state.
 */
export function getAuth(): AuthInstance {
  if (!cached) {
    cached = createAuth();
  }
  return cached;
}
