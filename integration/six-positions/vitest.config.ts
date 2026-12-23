import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Starts real workerd processes, so it is kept out of the fast suite:
 * `npx vitest run --config integration/six-positions/vitest.config.ts`
 */
export default defineConfig({
  root: fileURLToPath(new URL("../..", import.meta.url)),
  test: { environment: "node", include: ["integration/six-positions/*.test.ts"], testTimeout: 60_000, hookTimeout: 60_000 },
});
