/**
 * Master 05: candidate search on development data. Research only, offline.
 * Rules are in docs/MASTER-05-RESEARCH-PROTOCOL.md.
 *
 *   npx tsx scripts/edge-search.ts <momentum-pullback|mean-reversion|breakout>
 *
 * It cannot be pointed at a later period: the data is cut at the end of 2024.
 */
import fs from "node:fs";
import { dayBootstrap } from "../src/lib/backtest/lab";
import { bench, SESSION, type Config, type Kind } from "./edge-rules";

const START = Date.UTC(2023, 0, 1);
const END = Date.UTC(2025, 0, 1);
const kind = process.argv[2] as Kind;
const { RULES, sidesFor, run } = bench(START, END);
const spec = RULES[kind];
if (!spec) throw new Error("usage: edge-search <strategy>");
const keys = Object.keys(spec.grid);
let combos: Config[] = [{}];
for (const k of keys) combos = combos.flatMap((c) => spec.grid[k].map((v) => ({ ...c, [k]: v })));
const EXIT = new Set(["stop", "target", "session"]);
const cache = new Map<string, Int8Array>();
const mean = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN);
const split = Date.UTC(2024, 0, 1);

const results = combos.map((g) => {
  const key = keys.filter((k) => !EXIT.has(k)).map((k) => g[k]).join();
  let sides = cache.get(key);
  if (!sides) { sides = sidesFor(kind, g); cache.set(key, sides); }
  const ts = run(g, sides);
  const a = ts.filter((t) => t.at < split).map((t) => t.r), b = ts.filter((t) => t.at >= split).map((t) => t.r);
  const win = ts.reduce((s, t) => s + Math.max(0, t.r), 0), loss = -ts.reduce((s, t) => s + Math.min(0, t.r), 0);
  return { g, n: [a.length, b.length], y: [mean(a), mean(b)], all: mean(ts.map((t) => t.r)), pf: win / loss, gross: mean(ts.map((t) => t.r + t.cost)), ts };
});
/** Mean result of configurations one step away on one axis. */
const near = (r: (typeof results)[number]) => {
  const xs = results.filter((q) => {
    const diff = keys.filter((k) => q.g[k] !== r.g[k]);
    return diff.length === 1 && diff[0] !== "session" && Math.abs(spec.grid[diff[0]].indexOf(q.g[diff[0]]) - spec.grid[diff[0]].indexOf(r.g[diff[0]])) === 1;
  });
  return mean(xs.map((q) => q.all));
};
const enough = results.filter((r) => Math.min(...r.n) >= 100);
const positive = enough.filter((r) => Math.min(...r.y) > 0 && r.pf > 1);
const ok = positive.filter((r) => near(r) > 0).sort((p, q) => Math.min(...q.y) - Math.min(...p.y));
const f = (x: number) => x.toFixed(3);
console.log(`\n# ${kind}: ${results.length} configurations, ${enough.length} with 100 trades a year, ${enough.filter((r) => r.all > 0).length} above zero after costs, ${enough.filter((r) => r.gross > 0).length} above zero before costs, ${positive.length} positive in both years, ${ok.length} qualify`);
console.log("median net", f([...enough].sort((a, b) => a.all - b.all)[enough.length >> 1]?.all ?? NaN), "median gross", f([...enough].sort((a, b) => a.gross - b.gross)[enough.length >> 1]?.gross ?? NaN));
for (const k of keys) console.log(`  ${k}:`, spec.grid[k].map((v) => { const x = enough.filter((r) => r.g[k] === v); return `${k === "session" ? SESSION[v] : v} net ${f(mean(x.map((r) => r.all)))} gross ${f(mean(x.map((r) => r.gross)))} (${x.length})`; }).join(" | "));
for (const r of (ok.length ? ok : enough.sort((p, q) => Math.min(...q.y) - Math.min(...p.y))).slice(0, 12)) {
  const b = dayBootstrap(r.ts);
  console.log(JSON.stringify(r.g), "n", r.n.join("/"), "years", r.y.map(f).join("/"), "all", f(r.all), `[${f(b.low)}, ${f(b.high)}]`, "gross", f(r.gross), "PF", r.pf.toFixed(2), "near", f(near(r)));
}
fs.mkdirSync("data/edge", { recursive: true });
fs.writeFileSync(`data/edge/${kind}.search.json`, JSON.stringify(results.map(({ ts, ...r }) => ({ ...r, trades: ts.length }))));

/* Walk-forward inside development: choose on twelve months by the same rule,
 * trade the next six with that choice, move on. */
const month = (y: number, m: number) => Date.UTC(y, m, 1);
const part = (r: (typeof results)[number], a: number, b: number) => r.ts.filter((t) => t.at >= a && t.at < b);
const rs = (ts: { r: number }[]) => ts.map((t) => t.r);
for (const [a, m, b, z] of [[month(2023, 0), month(2023, 6), month(2024, 0), month(2024, 6)], [month(2023, 6), month(2024, 0), month(2024, 6), month(2025, 0)]]) {
  const best = results
    .map((r) => ({ r, x: part(r, a, m), y: part(r, m, b) }))
    .filter((q) => Math.min(q.x.length, q.y.length) >= 50)
    .sort((p, q) => Math.min(mean(rs(q.x)), mean(rs(q.y))) - Math.min(mean(rs(p.x)), mean(rs(p.y))))[0];
  if (!best) continue;
  const next = part(best.r, b, z);
  console.log("walk-forward", new Date(b).toISOString().slice(0, 7), JSON.stringify(best.r.g), "chosen on", f(mean(rs([...best.x, ...best.y]))), "then", f(mean(rs(next))), "n", next.length);
}
