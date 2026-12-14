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
 * The attempting client's address, as Cloudflare reports it.
 *
 * `cf-connecting-ip` is set by Cloudflare itself and overwrites whatever the
 * client sent, which is why `authOptions` already trusts it for Better Auth's
 * own limiter. Both places the middleware can carry headers are tried,
 * because which one is populated is the framework's business and getting
 * `null` here is not harmless: the per-subnet bucket would collapse back to
 * one bucket per account, which is precisely the design that let a stranger
 * lock the operator out. It still would not open a hole — the key is salted
 * and scoped per account either way — but the lockout would return unnoticed.
 */
function clientIp(ctx: { headers?: Headers; request?: Request }): string | null {
  return (
    ctx.headers?.get("cf-connecting-ip") ??
    ctx.request?.headers?.get("cf-connecting-ip") ??
    null
  );
}

/**
 * Count one attempt against an account and say whether it may proceed.
 *
 * The statement is the whole of `stepAttempt` from `./account-limit`, written
 * as SQL so that the read, the decision and the write are one atomic step in
 * D1 rather than three that two isolates could interleave. The `CASE` arms are
 * that function's two branches: a window that has run out starts again at one,
 * and a window still open counts up without moving its own start. `RETURNING`
 * hands back what was stored, so nothing has to be read again to judge it.
 *
 * The rows live in `sign_in_attempt` and not in Better Auth's `rate_limit`,
 * where they started. Better Auth prunes that table on its own schedule —
 * `deleteExpiredRows` in its rate limiter removes every row older than the
 * longest window *it* knows about, five minutes — and it took these with it.
 * A fifteen-minute window silently reset every five, and an attacker pacing
 * slower than that accumulated nothing. That was found in production, by ten
 * attempts across two batches leaving a counter reading five, not by reading
 * the library.
 */
async function countSignInAttempt(key: string, now: number, rule: LimitRule) {
  const row = await env.DB.prepare(
    `INSERT INTO sign_in_attempt (key, count, last_request)
     VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN ?2 - sign_in_attempt.last_request >= ?3
                    THEN 1 ELSE sign_in_attempt.count + 1 END,
       last_request = CASE WHEN ?2 - sign_in_attempt.last_request >= ?3
                           THEN ?2 ELSE sign_in_attempt.last_request END
     RETURNING count, last_request`,
  )
    .bind(key, now, rule.windowMs)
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
        const ip = clientIp(ctx);

        // Both buckets are spent on every attempt, so neither can be starved
        // by an attacker who only ever trips the other.
        const [bySubnet, byAccount] = await Promise.all([
          countSignInAttempt(await subnetKey(email, ip, secret), now, SIGN_IN_SUBNET_RULE),
          countSignInAttempt(await accountKey(email, secret), now, SIGN_IN_ACCOUNT_RULE),
        ]);

        // Nothing else prunes this table now, which is the point of having
        // it. Sign-ins on a one-operator desk are rare enough that clearing
        // dead rows on each attempt costs nothing and needs no scheduler.
        await env.DB.prepare("DELETE FROM sign_in_attempt WHERE last_request < ?1")
          .bind(now - SIGN_IN_ACCOUNT_RULE.windowMs)
          .run();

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

        const ip = clientIp(ctx);
        const keys = await Promise.all([
          subnetKey(email, ip, secret),
          accountKey(email, secret),
        ]);
        await env.DB.batch(
          keys.map((key) =>
            env.DB.prepare("DELETE FROM sign_in_attempt WHERE key = ?1").bind(key),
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
