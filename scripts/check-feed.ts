/**
 * Exercise the desk's own price and candle code against OANDA practice.
 *
 *   npx tsx scripts/check-feed.ts [minutes]
 *
 * Read-only: instruments, pricing and candles. Credentials come from
 * `.dev.vars` and are never printed, and neither is the account id. Prints
 * summaries, not prices, because the data is OANDA's.
 */
import fs from "node:fs";
import { fetchCandles, fetchQuotes, resolveInstruments } from "../src/lib/quotes/providers/oanda";
import { fromFeed, quoteProblem, spreadPoints } from "../src/lib/sim/execution";
import { checkSeries } from "../src/lib/strategy/market-data";
import { sessionOpen } from "../src/lib/strategy/sessions";

const minutes = Number(process.argv[2] ?? 1);
const vars = Object.fromEntries(
  fs.readFileSync(".dev.vars", "utf8").split(/\r?\n/)
    .map((l) => /^([A-Z_]+)=(.*)$/.exec(l)).filter((m) => m !== null)
    .map((m) => [m[1], m[2].trim().replace(/^"|"$/g, "")]),
);
const creds = { token: vars.OANDA_API_TOKEN, accountId: vars.OANDA_ACCOUNT_ID };
if (!creds.token || !creds.accountId) throw new Error("No OANDA credentials in .dev.vars");

const instruments = await resolveInstruments(creds);
console.log("instruments", Object.fromEntries(Object.entries(instruments).map(([s, i]) => [s, i.displayPrecision])));

for (const timeframe of ["1m", "5m", "15m"] as const) {
  const { candles, malformed } = await fetchCandles({ ...creds, instrument: instruments.XAUUSD.name, timeframe, count: 400 });
  const now = Date.now();
  const r = checkSeries(
    { symbol: "XAUUSD", timeframe, mode: "live", source: "check", fetchedAt: now, candles, malformed },
    { symbol: "XAUUSD", timeframe, feed: "live", minBars: 115, now },
  );
  console.log(timeframe, {
    received: candles.length, malformed, forming: candles.filter((c) => !c.complete).length,
    ...(r.ok ? { usable: r.bars.length, missingIntervals: r.gaps, newestClosedMsAgo: now - r.closedAt } : { refused: r.reason }),
  });
}

const started = Date.now();
const by = new Map<string, number[]>();
const problems: Record<string, number> = {};
const ages: number[] = [];
const ticks = new Set<number>();
let reads = 0;
let failures = 0;
do {
  try {
    const batch = await fetchQuotes({ ...creds, instruments });
    reads += 1;
    for (const [s, p] of Object.entries(batch.problems)) problems[`${s} ${p}`] = (problems[`${s} ${p}`] ?? 0) + 1;
    const now = Date.now();
    const q = batch.quotes.find((x) => x.symbol === "XAUUSD");
    const problem = quoteProblem(q && fromFeed(q), now);
    if (problem) problems[`XAUUSD ${problem}`] = (problems[`XAUUSD ${problem}`] ?? 0) + 1;
    if (q) {
      ages.push(now - q.quotedAt);
      ticks.add(q.quotedAt);
      for (const s of ["Tokyo", "London", "New York"] as const) if (sessionOpen(s, now)) by.set(s, [...(by.get(s) ?? []), spreadPoints("XAUUSD", q.bid, q.ask)]);
    }
  } catch (error) {
    failures += 1;
    console.log("read failed:", (error as { kind?: string }).kind ?? "unknown");
  }
  await new Promise((r) => setTimeout(r, 5_000));
} while (Date.now() - started < minutes * 60_000);

ages.sort((a, b) => a - b);
console.log(new Date(started).toISOString(), "to", new Date().toISOString());
console.log({ reads, failures, distinctTicks: ticks.size, problems, ageMs: { min: ages[0], median: ages[ages.length >> 1], max: ages[ages.length - 1] } });
for (const [s, points] of by) {
  points.sort((a, b) => a - b);
  console.log(s, "spread", { samples: points.length, median: points[points.length >> 1], max: points[points.length - 1], above55: points.filter((p) => p > 55).length });
}
