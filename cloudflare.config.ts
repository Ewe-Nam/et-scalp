import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "sentinel-trade-desk",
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
      DB: bindings.d1({ name: "sentinel-trade-desk-auth" }),

      // Declared so the local loader will read them out of `.dev.vars`; keys
      // that are not declared here are deliberately ignored. No value lives in
      // this file — locally they come from `.dev.vars` (gitignored), and in the
      // deployed Worker from `npx cf secret put`.
      BETTER_AUTH_SECRET: bindings.secret(),
      BETTER_AUTH_URL: bindings.secret(),
    },
  }),
});
