import { env } from "cloudflare:workers";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { drizzle } from "drizzle-orm/d1";
import { authOptions } from "./options";
import * as schema from "./schema";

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
