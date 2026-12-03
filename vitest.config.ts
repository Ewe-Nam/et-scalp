import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Tests run against plain Node, deliberately outside the Worker setup.
 *
 * `vite.config.ts` loads the Cloudflare plugin, which builds for workerd and
 * pulls in the whole app. Nothing under test needs any of that: the engine and
 * the signal generator are pure functions of prices, positions and rules, with
 * no store, clock, fetch or DOM behind them. That is what makes them testable
 * at all, and this config keeps it that way - a test that needed a Worker to
 * run would be testing the wrong thing.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
