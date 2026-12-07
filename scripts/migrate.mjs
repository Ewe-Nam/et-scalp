/**
 * Applies the generated SQL under `drizzle/` to a D1 database.
 *
 * Usage:
 *   npm run db:migrate:local
 *   npm run db:migrate:remote -- --database-id <uuid>
 *
 * Drizzle Kit writes the migrations; `drizzle-kit migrate` cannot reach D1,
 * because D1 is addressed through a Worker binding or the Cloudflare API
 * rather than a connection string. So the statements are replayed here with
 * the `cf` CLI instead.
 *
 * Each statement is wrapped in `IF NOT EXISTS` by Drizzle's SQLite output for
 * tables it creates, and re-running is otherwise tolerated by skipping
 * "already exists" errors, so this is safe to run more than once.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const LOCAL_DATABASE_ID = "DB-et-scalp";
const MIGRATIONS_DIR = "drizzle";

const CF_BIN = path.join(
  path.dirname(createRequire(import.meta.url).resolve("cf/package.json")),
  "bin",
  "cf",
);

function parseArgs(argv) {
  const args = { remote: false, databaseId: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--remote") args.remote = true;
    else if (argv[i] === "--database-id") args.databaseId = argv[++i];
  }
  if (!args.databaseId && !args.remote) args.databaseId = LOCAL_DATABASE_ID;
  return args;
}

function runSql(databaseId, remote, sql) {
  // `--sql=<value>` rather than `--sql <value>`: a statement that opens with a
  // `--` SQL comment is otherwise read by the CLI's parser as another flag,
  // and the migration fails with "Unknown argument" naming the comment text.
  const argv = ["d1", "raw", databaseId, `--sql=${sql}`];
  if (!remote) argv.push("--local");

  // node directly rather than the npx .cmd shim — see scripts/create-operator.mjs.
  const result = spawnSync(process.execPath, [CF_BIN, ...argv], {
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
  });

  const output = (result.stdout || "") + (result.stderr || "");
  if (result.error) {
    throw new Error(`Could not run the cf CLI (${result.error.code}).`);
  }
  if (result.status !== 0) {
    // Re-running a migration is not a failure worth stopping for.
    if (/already exists/i.test(output)) return "skipped";
    throw new Error(output.trim());
  }
  return "applied";
}

function main() {
  const { remote, databaseId } = parseArgs(process.argv.slice(2));

  if (!databaseId) {
    console.error(
      "--remote needs the database UUID. Find it with `npx cf d1 list`, then pass\n" +
        "  npm run db:migrate:remote -- --database-id <uuid>",
    );
    process.exit(1);
  }

  if (!fs.existsSync(MIGRATIONS_DIR)) {
    console.error(`No ${MIGRATIONS_DIR}/ directory. Run \`npm run db:generate\` first.`);
    process.exit(1);
  }

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  if (!files.length) {
    console.error(`No .sql files in ${MIGRATIONS_DIR}/. Run \`npm run db:generate\` first.`);
    process.exit(1);
  }

  let applied = 0;
  let skipped = 0;

  for (const file of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
    const statements = sql
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);

    for (const statement of statements) {
      if (runSql(databaseId, remote, statement) === "applied") applied += 1;
      else skipped += 1;
    }
    console.log(`  ${file}: ${statements.length} statement(s)`);
  }

  const target = remote ? "the deployed D1 database" : "the local D1 database";
  console.log(`Applied ${applied}, skipped ${skipped} (already present) against ${target}.`);
}

try {
  main();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
