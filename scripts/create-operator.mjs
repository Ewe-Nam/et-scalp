/**
 * Creates (or re-passwords) the single operator account for Sentinel Trade Desk.
 *
 * Sign-up is disabled in the auth options, so there is deliberately no way to
 * create an account through the app. This script is the only route in, and it
 * has to be run by someone with access to the database.
 *
 * Usage:
 *   npm run operator:create -- --email you@example.com            # local D1
 *   npm run operator:create -- --email you@example.com --remote   # deployed D1
 *
 * The password is read from the terminal without echoing, or from
 * OPERATOR_PASSWORD when stdin is not a TTY (CI). It is hashed with Better
 * Auth's own scrypt implementation before it goes anywhere near the database,
 * and is never printed or written to disk.
 */
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import readline from "node:readline";
import { hashPassword } from "better-auth/crypto";

const MIN_PASSWORD_LENGTH = 12;

/** Resolved from the installed package so the path holds on any platform. */
const CF_BIN = path.join(
  path.dirname(createRequire(import.meta.url).resolve("cf/package.json")),
  "bin",
  "cf",
);

/**
 * Locally the database is addressed as `DB-<worker name>`; the bare binding
 * name is not accepted. Remotely it is the real UUID, which `cf d1 list`
 * prints and which has to be passed with --database-id.
 */
const LOCAL_DATABASE_ID = "DB-sentinel-trade-desk";

function parseArgs(argv) {
  const args = { remote: false, email: null, databaseId: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--remote") args.remote = true;
    else if (a === "--email") args.email = argv[++i];
    else if (a === "--database-id") args.databaseId = argv[++i];
  }
  if (!args.databaseId) {
    args.databaseId = args.remote ? null : LOCAL_DATABASE_ID;
  }
  return args;
}

/** Reads a line from the terminal with echo suppressed. */
function promptHidden(question) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error("stdin is not a TTY — set OPERATOR_PASSWORD instead."));
      return;
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const onData = (char) => {
      // Repaint the prompt so the typed characters never reach the screen.
      if (![`\n`, `\r`, `\u0004`].includes(char.toString())) {
        process.stdout.write(`\u001b[2K\u001b[200D${question}`);
      }
    };
    process.stdin.on("data", onData);
    rl.question(question, (answer) => {
      process.stdin.removeListener("data", onData);
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

function runD1(databaseId, remote, sql, params) {
  // `raw` rather than `query`: it is the one of the two with a local
  // implementation, and it behaves the same against the deployed database.
  const argv = ["cf", "d1", "raw", databaseId, "--sql", sql];
  if (params.length) argv.push("--params", ...params);
  if (!remote) argv.push("--local");

  // The cf entry script is run with node directly rather than through `npx`.
  // Going through the .cmd shim would need `shell: true`, and on Windows that
  // re-splits every argument on whitespace, tearing a SQL statement into
  // fragments — and recent Node refuses to spawn a .cmd without a shell at all.
  const result = spawnSync(process.execPath, [CF_BIN, ...argv.slice(1)], {
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
  });

  if (result.error) {
    throw new Error(`Could not run the cf CLI (${result.error.code}). Is it installed?`);
  }
  if (result.status !== 0) {
    throw new Error(`cf d1 raw failed:\n${(result.stderr || "") + (result.stdout || "")}`);
  }

  // cf prefixes npm notices, so take the JSON from the first bracket onward.
  const text = result.stdout ?? "";
  const start = text.indexOf("[");
  if (start === -1) return [];
  try {
    return JSON.parse(text.slice(start));
  } catch {
    return [];
  }
}

/** First cell of the first row, or null when the query matched nothing. */
function firstCell(parsed) {
  const rows = parsed?.[0]?.results?.rows;
  return Array.isArray(rows) && rows.length ? rows[0][0] : null;
}

async function main() {
  const { remote, email, databaseId } = parseArgs(process.argv.slice(2));

  if (!email || !email.includes("@")) {
    console.error("Pass an email address: npm run operator:create -- --email you@example.com");
    process.exit(1);
  }

  if (!databaseId) {
    console.error(
      "--remote needs the database UUID. Find it with `npx cf d1 list`, then pass\n" +
        "  npm run operator:create -- --email you@example.com --remote --database-id <uuid>",
    );
    process.exit(1);
  }

  let password = process.env.OPERATOR_PASSWORD;
  if (!password) {
    password = await promptHidden("Operator password: ");
    const again = await promptHidden("Confirm password: ");
    if (password !== again) {
      console.error("Passwords did not match. Nothing was written.");
      process.exit(1);
    }
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    console.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters. Nothing was written.`);
    process.exit(1);
  }

  const hash = await hashPassword(password);
  const now = Date.now();
  const target = remote ? "the deployed D1 database" : "the local D1 database";

  // Re-running with the same address replaces the stored hash rather than
  // failing on the unique index, so this doubles as a password reset.
  const existing = firstCell(
    runD1(databaseId, remote, "SELECT id FROM user WHERE email = ?", [email]),
  );
  const userId = existing ?? randomUUID();

  if (existing) {
    runD1(
      databaseId,
      remote,
      "UPDATE account SET password = ?, updated_at = ? WHERE user_id = ? AND provider_id = 'credential'",
      [hash, String(now), userId],
    );
    // Any session signed with the old password is no longer trustworthy.
    runD1(databaseId, remote, "DELETE FROM session WHERE user_id = ?", [userId]);
    console.log(`Password updated for ${email} in ${target}.`);
    console.log("Existing sessions were revoked — sign in again.");
  } else {
    runD1(
      databaseId,
      remote,
      "INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at) VALUES (?, ?, ?, 1, NULL, ?, ?)",
      [userId, email.split("@")[0], email, String(now), String(now)],
    );
    runD1(
      databaseId,
      remote,
      "INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at) VALUES (?, ?, 'credential', ?, ?, ?, ?)",
      [randomUUID(), userId, userId, hash, String(now), String(now)],
    );
    console.log(`Operator ${email} created in ${target}.`);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
