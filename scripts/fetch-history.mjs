/**
 * Download genuine historical candles from OANDA practice, for offline replay.
 *
 *   node scripts/fetch-history.mjs <5m|1m|15m> <from YYYY-MM-DD> <to YYYY-MM-DD> [XAUUSD]
 *
 * Read-only: one GET endpoint on the practice host, the same one the chart
 * uses. There is no order endpoint here. Credentials come from `.dev.vars` and
 * are never printed.
 *
 * Writes `data/history/<SYMBOL>-<tf>.csv` in the format
 * `src/lib/backtest/dataset.ts` validates, plus a `.json` manifest with the
 * file's SHA-256. The folder is not committed: the data is OANDA's.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";

const [tf, from, to, symbol = "XAUUSD"] = process.argv.slice(2);
const INSTRUMENT = { XAUUSD: "XAU_USD" }[symbol];
const SPEC = { "1m": ["M1", 60], "5m": ["M5", 300], "15m": ["M15", 900] }[tf];
const start = Date.parse(`${from}T00:00:00Z`) / 1000;
const end = Date.parse(`${to}T00:00:00Z`) / 1000;
if (!INSTRUMENT || !SPEC || !(start < end)) throw new Error("usage: <tf> <from> <to> [XAUUSD]");
const [granularity, step] = SPEC;

const env = Object.fromEntries(
  fs.readFileSync(".dev.vars", "utf8").split(/\r?\n/)
    .map((l) => /^([A-Z_]+)=(.*)$/.exec(l)).filter(Boolean)
    .map((m) => [m[1], m[2].trim().replace(/^"|"$/g, "")]),
);
const { OANDA_API_TOKEN: token, OANDA_ACCOUNT_ID: account } = env;
if (!token || !account) throw new Error("No OANDA credentials in .dev.vars");

const base = `https://api-fxpractice.oanda.com/v3/accounts/${account}/instruments/${INSTRUMENT}/candles`;

async function page(a, b) {
  for (let attempt = 1; ; attempt += 1) {
    let status = "network";
    try {
      const q = new URLSearchParams({ granularity, price: "MBA", from: String(a), to: String(b) });
      const r = await fetch(`${base}?${q}`, {
        headers: { Authorization: `Bearer ${token}`, "Accept-Datetime-Format": "UNIX" },
        signal: AbortSignal.timeout(60_000),
      });
      status = r.status;
      if (r.ok) return (await r.json()).candles;
    } catch { /* retried below; the message could name the account */ }
    // A window that cannot be fetched fails the download. It is never skipped.
    if (attempt === 5) throw new Error(`${tf} ${new Date(a * 1000).toISOString()}: ${status}`);
    await new Promise((r) => setTimeout(r, 1000 * attempt));
  }
}

// `to` is exclusive for OANDA, so consecutive windows do not overlap.
const span = step * 4500;
const windows = [];
for (let a = start; a < end; a += span) windows.push([a, Math.min(a + span, end)]);

const pages = new Array(windows.length);
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < windows.length) {
    const i = next++;
    const [a, b] = windows[i];
    pages[i] = (await page(a, b)).map((c) => {
      const p = [c.mid, c.bid, c.ask].flatMap((s) => [s.o, s.h, s.l, s.c].map(Number));
      return [Math.round(Number(c.time)) * 1000, c.volume, c.complete === true, ...p].join(",");
    });
    if (i % 50 === 0) console.log(`${tf} ${i + 1}/${windows.length}`);
  }
}));

const HEADER = "time,volume,complete,open,high,low,close,bid_open,bid_high,bid_low,bid_close,ask_open,ask_high,ask_low,ask_close";
const rows = pages.flat();
const text = `${HEADER}\n${rows.join("\n")}\n`;
fs.mkdirSync("data/history", { recursive: true });
const path = `data/history/${symbol}-${tf}.csv`;
fs.writeFileSync(path, text);
const manifest = {
  symbol, timeframe: tf, source: `OANDA v20 practice ${INSTRUMENT}`, prices: "mid, bid, ask",
  requestedFrom: from, requestedTo: to, rows: rows.length,
  sha256: createHash("sha256").update(text).digest("hex"),
  fetchedAt: new Date().toISOString(),
};
fs.writeFileSync(path.replace(".csv", ".json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(manifest);
