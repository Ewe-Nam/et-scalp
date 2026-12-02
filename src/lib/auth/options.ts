import type { BetterAuthOptions } from "better-auth";

/**
 * Everything about the auth setup that does not depend on the database.
 *
 * It lives apart from the instance in `./index.ts` for one practical reason:
 * the real instance binds to Cloudflare D1 through `cloudflare:workers`, which
 * only resolves inside workerd. The schema generator has to run in plain Node,
 * so it imports these options and supplies its own throwaway database.
 */
export const authOptions = {
  appName: "Sentinel Trade Desk",

  emailAndPassword: {
    enabled: true,

    /**
     * This desk has exactly one operator, created deliberately with
     * `npm run operator:create`. Leaving the sign-up endpoint open would let
     * anyone who finds the Worker mint themselves an account, so it is
     * switched off at the route: POST /api/auth/sign-up/email returns 400.
     */
    disableSignUp: true,

    /** Longer than the 8-character default; this is the only credential. */
    minPasswordLength: 12,
    maxPasswordLength: 256,
  },

  session: {
    /**
     * Idle timeout. A session that goes unused for 8 hours — about one
     * trading session — stops working and the operator signs in again.
     */
    expiresIn: 60 * 60 * 8,

    /** Active use slides the expiry forward, at most twice an hour. */
    updateAge: 60 * 30,
  },

  rateLimit: {
    /**
     * On by default only in production; the desk turns it on everywhere so
     * the limit is exercised in development rather than first meeting real
     * traffic in the Worker.
     */
    enabled: true,
    window: 60,
    max: 60,

    /**
     * Memory storage is per-isolate, and Cloudflare runs many isolates, so an
     * in-memory counter would reset constantly and barely limit anything.
     * D1 is shared across them.
     */
    storage: "database",

    customRules: {
      // Five password attempts per five minutes, per IP.
      "/sign-in/email": { window: 300, max: 5 },
    },
  },

  advanced: {
    ipAddress: {
      /**
       * Cloudflare sets this header itself and overwrites anything the client
       * sent, so it is trustworthy here. Without it every request would share
       * one rate-limit bucket and a single attacker could lock out the
       * operator.
       */
      ipAddressHeaders: ["cf-connecting-ip"],
    },
  },
} satisfies BetterAuthOptions;
