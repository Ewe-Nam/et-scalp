import { defineConfig } from "drizzle-kit";

/**
 * Used only to turn `src/lib/auth/schema.ts` into SQL under `drizzle/`.
 *
 * Nothing here connects to a database: D1 is reached through the Worker
 * binding at runtime, and the generated SQL is applied with the `cf` CLI.
 */
export default defineConfig({
  schema: "./src/lib/auth/schema.ts",
  out: "./drizzle",
  dialect: "sqlite",
});
