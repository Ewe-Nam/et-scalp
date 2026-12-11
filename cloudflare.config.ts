import { bindings, defineConfig, defineWorker, exports } from "cf/config";

const WORKER_NAME = "et-scalp";

export default defineConfig({
  worker: defineWorker({
    name: WORKER_NAME,
    // Not `vinext/server/fetch-handler` directly any more. The desk's Durable
    // Object class has to be exported by the Worker that defines it, and a
    // class cannot be added to a module inside a package, so `src/worker.ts`
    // is the entry and re-exports vinext's handler unchanged.
    entrypoint: "./src/worker.ts",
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
    exports: {
      // The desk itself: one instance per operator, holding the accounts,
      // strategies, positions and bot state that used to live in a browser's
      // localStorage, and stepping forward on an alarm rather than on a
      // setInterval in an open tab.
      //
      // SQLite-backed, which is the storage engine to use for new classes.
      DeskBot: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      ASSETS: bindings.assets(),
      // Same Worker, so `worker` is this Worker's own name.
      DESK: bindings.durableObject({ worker: WORKER_NAME, exportName: "DeskBot" }),
      // Holds the operator account and session rows for Better Auth, and the
      // desk journal. The journal is here rather than in Durable Object
      // storage because it is append-only and grows without bound, while the
      // rest of the desk's state is one bounded blob rewritten on every tick.
      DB: bindings.d1({ name: "et-scalp-auth" }),

      // Declared so the local loader will read them out of `.dev.vars`; keys
      // that are not declared here are deliberately ignored. No value lives in
      // this file — locally they come from `.dev.vars` (gitignored), and in the
      // deployed Worker from `npx cf workers secrets update <NAME>
      // --type secret_text` (NOT `cf secret put`, which this CLI does not
      // have — it fails with "Unknown commands" and sets nothing).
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

      // The shared secret the laptop engine authenticates with. Declared only
      // now, after the value was set on the Worker — declaring it earlier
      // would have blocked every unrelated deploy, which is the same trap the
      // Exness note below describes.
      //
      // Declaring it is what lets the local loader read it out of `.dev.vars`
      // too: keys that are not declared here are deliberately ignored, so
      // without this line the agent could not be tested against `vite dev`.
      ENGINE_AGENT_TOKEN: bindings.secret(),
      // Exness read-only credentials (phase B) are deliberately NOT declared
      // here yet. `bindings.secret()` declares a secret the Worker *requires*,
      // and the deploy refuses to go out until every declared secret is set —
      // so declaring four credentials nobody holds yet blocks every unrelated
      // deploy with them. They go in alongside the key, in one line each, at
      // the moment there is a key. Until then `credentialsFrom` reads them
      // defensively and the desk reports "not connected", which is the truth.
    },
  }),
});
