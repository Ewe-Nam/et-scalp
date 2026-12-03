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

      // Market data, read by src/app/api/candles/route.ts for the chart's
      // history and src/app/api/quotes/route.ts for the prices open positions
      // are marked against. One key serves both, and both spend from the same
      // daily credit allowance.
      //
      // Optional in effect: with no key set, the chart stays on the simulated
      // series and the desk marks positions against simulated prices, both
      // labelled as such rather than failing. It buys price data only — this
      // build has no order path of any kind, and the key it holds could not
      // reach one.
      TWELVEDATA_API_KEY: bindings.secret(),
    },
  }),
});
