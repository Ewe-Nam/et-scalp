/**
 * Schema-generation entry point. NOT used at runtime.
 *
 * `npm run auth:schema` points the Better Auth CLI at this file. The CLI runs
 * in plain Node, where `cloudflare:workers` does not exist, so it cannot import
 * the real instance in `src/lib/auth/index.ts`. The generated schema depends
 * only on the options and the provider, never on the live connection, so a
 * drizzle instance over a placeholder D1 handle produces exactly the schema the
 * Worker will use.
 */
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { drizzle } from "drizzle-orm/d1";
import { authOptions } from "./src/lib/auth/options";

// Never queried — the CLI only reads the schema shape from the adapter.
const placeholder = drizzle({} as never);

export const auth = betterAuth({
  ...authOptions,
  secret: "schema-generation-only-never-used-at-runtime",
  database: drizzleAdapter(placeholder, { provider: "sqlite" }),
});
