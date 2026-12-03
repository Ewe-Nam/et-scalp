import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "et-scalp",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-02",
    // Better Auth relies on node:crypto and AsyncLocalStorage. The
    // compatibility date above already enables Node.js compat, but the flag
    // is stated explicitly so lowering the date later cannot silently break
    // password hashing and session handling.
    compatibilityFlags: ["nodejs_compat"],
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      // Holds the operator account and session rows for Better Auth.
      // No simulated trading data is stored here — that stays in the
      // browser, in the zustand store.
      DB: bindings.d1({ name: "et-scalp-auth" }),

      // Declared so the local loader will read them out of `.dev.vars`; keys
      // that are not declared here are deliberately ignored. No value lives in
      // this file — locally they come from `.dev.vars` (gitignored), and in the
      // deployed Worker from `npx cf secret put`.
      BETTER_AUTH_SECRET: bindings.secret(),
      BETTER_AUTH_URL: bindings.secret(),

      // Current market prices AND the chart's bars, read by
      // src/app/api/quotes/route.ts and src/app/api/candles/route.ts. Both
      // credentials are needed together: OANDA scopes pricing and its
      // instrument list to an account, so the token alone cannot fetch
      // either.
      //
      // One feed for both on purpose. The chart used to read a second vendor,
      // and the two drifted the moment this one went live - a chart drawn
      // from one firm's prices beside P&L marked against another's.
      //
      // Optional in effect: with either unset the desk marks positions against
      // simulated prices and labels every figure derived from them. Use a
      // PRACTICE account. It serves the same prices as the live environment
      // and cannot place a real order, which is the point - this build has no
      // order path, and the credentials it holds should not have one either.
      OANDA_API_TOKEN: bindings.secret(),
      OANDA_ACCOUNT_ID: bindings.secret(),
    },
  }),
});
