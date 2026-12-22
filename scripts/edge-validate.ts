/**
 * Master 05: one look at a later period for candidates already frozen below.
 *
 *   npx tsx scripts/edge-validate.ts validation
 *   npx tsx scripts/edge-validate.ts holdout      refused unless validation passed
 */
import fs from "node:fs";
import { dayBootstrap, type LabTrade } from "../src/lib/backtest/lab";
import { bench, SESSION, type Config, type Kind } from "./edge-rules";
import { sessionOpen } from "../src/lib/strategy/sessions";

/** Chosen on 2023 and 2024 by the rule in MASTER-05-RESEARCH-PROTOCOL.md. Momentum pullback had none. */
const FROZEN: Array<{ kind: Kind; g: Config }> = [
  { kind: "breakout", g: { bars: 96, quiet: 99, h1: 1, expand: 0, stop: 1.5, target: 0, session: 3 } },
  { kind: "mean-reversion", g: { z: 3, range: 0.35, confirm: 1, h4: 0, stop: 4, target: 0, session: 0 } },
];
const PERIODS: Record<string, [number, number]> = {
  development: [Date.UTC(2023, 0, 1), Date.UTC(2025, 0, 1)],
  validation: [Date.UTC(2025, 0, 1), Date.UTC(2026, 0, 1)],
  holdout: [Date.UTC(2026, 0, 1), Date.UTC(2026, 11, 19)],
};
const RECORD = "data/edge/validated.json";
const name = process.argv[2];
if (!PERIODS[name]) throw new Error("usage: development | validation | holdout");
const passed: string[] = name === "holdout" ? JSON.parse(fs.readFileSync(RECORD, "utf8")) : FROZEN.map((c) => c.kind);
if (passed.length === 0) throw new Error("No candidate passed validation. The holdout stays closed.");

const b = bench(...PERIODS[name]);
const mean = (ts: LabTrade[]) => ts.reduce((s, t) => s + t.r, 0) / ts.length;
const pf = (ts: LabTrade[]) => ts.reduce((s, t) => s + Math.max(0, t.r), 0) / -ts.reduce((s, t) => s + Math.min(0, t.r), 0);
const f = (x: number) => x.toFixed(3);
const ok: string[] = [];
for (const { kind, g } of FROZEN.filter((c) => passed.includes(c.kind))) {
  const sides = b.sidesFor(kind, g);
  const show = (label: string, ts: LabTrade[]) => {
    if (!ts.length) return console.log(`  ${label}: no trades`);
    const i = dayBootstrap(ts);
    let sum = 0, peak = 0, dd = 0, run = 0, longest = 0;
    for (const t of ts) { sum += t.r; peak = Math.max(peak, sum); dd = Math.max(dd, peak - sum); run = t.r < 0 ? run + 1 : 0; longest = Math.max(longest, run); }
    console.log(`  ${label}: n ${ts.length}, net ${f(i.mean)} R [${f(i.low)}, ${f(i.high)}], before costs ${f(ts.reduce((s, t) => s + t.r + t.cost, 0) / ts.length)}, PF ${pf(ts).toFixed(2)}, win ${((100 * ts.filter((t) => t.r > 0).length) / ts.length).toFixed(1)}%, max drawdown ${dd.toFixed(1)} R, losing run ${longest}, hold ${(ts.reduce((s, t) => s + t.closedAt - t.at, 0) / ts.length / 60_000).toFixed(0)} min`);
  };
  const ts = b.run(g, sides);
  console.log(`\n${kind} ${JSON.stringify(g)} on ${name}, session ${SESSION[g.session]}`);
  show("all", ts);
  show("within the 55-point spread limit", b.run(g, sides, 0.55));
  show("long", ts.filter((t) => t.long));
  show("short", ts.filter((t) => !t.long));
  for (const s of ["Tokyo", "London", "New York"] as const) show(s, ts.filter((t) => sessionOpen(s, t.at)));
  show("London/New York overlap", ts.filter((t) => sessionOpen("London", t.at) && sessionOpen("New York", t.at)));
  const months = new Map<string, number>();
  for (const t of ts) { const m = new Date(t.at).toISOString().slice(0, 7); months.set(m, (months.get(m) ?? 0) + t.r); }
  const total = ts.reduce((s, t) => s + t.r, 0), best = Math.max(...months.values());
  console.log("  R by month:", [...months].map(([m, x]) => `${m} ${x.toFixed(1)}`).join(", "));
  console.log(`  total ${total.toFixed(1)} R, without its best month ${(total - best).toFixed(1)} R`);
  const pass = mean(ts) > 0 && pf(ts) > 1 && ts.length >= 100 && total - best > 0;
  console.log(`  ${pass ? "PASSES" : "FAILS"} the ${name} rule`);
  if (pass) ok.push(kind);
}
if (name === "validation") fs.writeFileSync(RECORD, JSON.stringify(ok));
