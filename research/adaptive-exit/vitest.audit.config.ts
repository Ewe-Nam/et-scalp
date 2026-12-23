import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** The six-position audit. Kept apart from the app's own suite: `npx vitest run --config research/adaptive-exit/vitest.audit.config.ts` */
const root = fileURLToPath(new URL("../..", import.meta.url));
export default defineConfig({
  root,
  resolve: { alias: { "@": `${root}/src` } },
  test: { environment: "node", include: ["research/adaptive-exit/*.audit.test.ts"] },
});
