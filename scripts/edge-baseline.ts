/**
 * Master 05: what the three strategies did, whether the replay can be believed,
 * and where the money went. Research only, offline.
 *
 *   npx tsx scripts/edge-baseline.ts audit      re-price every recorded trade independently
 *   npx tsx scripts/edge-baseline.ts tables     results by session, regime and side
 *   npx tsx scripts/edge-baseline.ts diagnose   what the entries and exits are each worth
 *
 * Reads `data/backtest/<strategy>.desk.json` and `.desk-no-cap.json`, written by
 * `scripts/backtest.ts run <strategy> desk` and `desk-no-cap`.
 */
import fs from "node:fs";
import { candles, indexAt, type Dataset } from "../src/lib/backtest/dataset";
import { readHistory } from "../src/lib/backtest/history";
import { dayBootstrap } from "../src/lib/backtest/lab";
import type { Trade } from "../src/lib/backtest/replay";
import { quantile, REGIME_BARS, regimeOf, stats } from "../src/lib/backtest/stats";
import { APPROVED_PAPER_PARAMETERS } from "../src/lib/strategy/parameters";
import { assess } from "../src/lib/strategy/rules";
import { sessionOpen } from "../src/lib/strategy/sessions";

const KINDS = ["momentum-pullback", "mean-reversion", "breakout"] as const;
type Row = Trade & { range: number; efficiency: number; period: string };
const load = (kind: string, variant: string): Row[] =>
  JSON.parse(fs.readFileSync(`data/backtest/${kind}.${variant}.json`, "utf8")).rows.flatMap(
    (r: { period: string; trades: Row[] }) => r.trades.map((t) => ({ ...t, period: r.period })),
  );
const PIP = 0.1;
const SLIP = 0.05;
const MIN = 60_000;

/**
 * The desk's exits written a second time, from the published description and
 * not from `sim/engine.ts`. If the two disagree on any trade, one is wrong.
 */
function reprice(d: Dataset, t: Row): { pnl: number; closedAt: number } {
  const long = t.direction === "long";
  const s = long ? 1 : -1;
  const out = long ? d.bid! : d.ask!;
  const lots = t.lots / 2;
  const first = indexAt(d, t.openedAt);
  const entry = Number(((long ? d.ask![0][first] : d.bid![0][first]) + s * SLIP).toFixed(6));
  if (Math.abs(entry - t.entry) > 1e-6) return { pnl: NaN, closedAt: 0 };
  let stop = entry - s * 45 * PIP;
  let moved = false;
  let open = lots;
  let total = 0;
  const ladder = [[30, 50], [60, 30], [95, 20]].map(([p, share]) => ({ at: entry + s * p * PIP, lots: Number(((lots * share) / 100).toFixed(2)), hit: false }));
  const cash = (px: number, l: number) => Number((Number(((s * (px - entry)) / PIP).toFixed(6)) * 10 * l).toFixed(2));
  const EPS = 1e-9;
  for (let j = first; j < d.length; j += 1) {
    const opened = d.time[j];
    // Open, adverse extreme, favourable extreme, close, on the closing side.
    const path: Array<[number, number, boolean]> = [
      [out[0][j], opened, false],
      [out[long ? 2 : 1][j], opened + 15_000, true],
      [out[long ? 1 : 2][j], opened + 30_000, true],
      [out[3][j], opened + 59_999, true],
    ];
    for (const [raw, at, inside] of j === first ? path.slice(1) : path) {
      const px = Number(raw.toFixed(6));
      if (s * (px - stop) <= EPS) {
        const fill = (inside ? stop : s * (px - stop) < 0 ? px : stop) - s * SLIP;
        return { pnl: 2 * total + 2 * cash(fill, open), closedAt: at };
      }
      for (const l of ladder) {
        if (l.hit || s * (px - l.at) < -EPS) continue;
        const take = Math.min(open, l.lots);
        if (take <= 0) continue;
        l.hit = true;
        total += cash(l.at, take);
        open = Number((open - take).toFixed(2));
      }
      if (open <= 0.005) return { pnl: 2 * total, closedAt: at };
      const gain = (s * (px - entry)) / PIP;
      if (!moved && gain >= 20 - EPS) {
        const be = entry + s * 2 * PIP;
        if (s * (be - stop) >= -EPS) { stop = be; moved = true; }
      }
      if (gain >= 35 - EPS) {
        const tr = px - s * 18 * PIP;
        if (s * (tr - stop) >= -EPS) { stop = tr; moved = true; }
      }
      if (at - t.openedAt >= 45 * MIN) {
        return { pnl: 2 * total + 2 * cash(px - s * SLIP, open), closedAt: at };
      }
    }
  }
  return { pnl: NaN, closedAt: 0 };
}

function audit() {
  const d = readHistory("1m");
  const signal = readHistory("5m");
  for (const v of ["desk", "desk-no-cap"]) for (const k of KINDS) {
    const rows = load(k, v);
    let same = 0, worst = 0, sum = 0, recorded = 0, late = 0, overBreak = 0, overBreakPnl = 0, dup = 0;
    let foreseen = 0;
    const seen = new Set<number>();
    for (const t of rows) {
      // Ask the rule again with only the bars that had closed by the entry.
      let last = indexAt(signal, t.openedAt - 300_000 + 1);
      if (signal.time[last] + 300_000 > t.openedAt || last >= signal.length) last -= 1;
      const known = candles(signal, last - 398, last + 1);
      const said = assess({ kind: k, direction: "both", trendFilter: true, volatilityFilter: true, entrySensitivity: 5, timeframe: "5m" }, known, APPROVED_PAPER_PARAMETERS);
      if (said.side !== t.direction) foreseen += 1;
      const x = reprice(d, t);
      const off = Math.abs(x.pnl - t.pnl);
      if (off < 0.021 && x.closedAt === t.closedAt) same += 1;
      else if (process.argv[3] === "show") console.log(new Date(t.openedAt).toISOString(), t.direction, t.entry, t.pnl, x.pnl, new Date(t.closedAt).toISOString(), x.closedAt ? new Date(x.closedAt).toISOString() : "", t.exits.join());
      worst = Math.max(worst, off || 0); sum += x.pnl; recorded += t.pnl;
      if (t.openedAt % 300_000 !== 0) late += 1;
      if (t.closedAt - t.openedAt > 50 * MIN) { overBreak += 1; overBreakPnl += t.pnl; }
      if (seen.has(t.openedAt)) dup += 1;
      seen.add(t.openedAt);
    }
    console.log(k, v, { trades: rows.length, same, signalNotReproduced: foreseen, worst: +worst.toFixed(2), recorded: +recorded.toFixed(2), repriced: +sum.toFixed(2), enteredAfterFirstMinute: late, heldPast50min: overBreak, heldPnl: +overBreakPnl.toFixed(0), duplicateTimes: dup });
  }
}

/* ----------------------------------------------------------------- tables */

const SESSIONS = {
  Tokyo: (t: number) => sessionOpen("Tokyo", t),
  London: (t: number) => sessionOpen("London", t),
  "New York": (t: number) => sessionOpen("New York", t),
  "London/New York overlap": (t: number) => sessionOpen("London", t) && sessionOpen("New York", t),
};

function tables() {
  const signal = readHistory("5m");
  const dev = { from: Date.UTC(2023, 0, 1), to: Date.UTC(2025, 0, 1) };
  const ranges: number[] = [], effs: number[] = [];
  const days: Record<string, Set<number>> = { all: new Set() };
  for (const s of Object.keys(SESSIONS)) days[s] = new Set();
  for (let i = indexAt(signal, dev.from); i < signal.length; i += 1) {
    const t = signal.time[i];
    let any = false;
    for (const [s, on] of Object.entries(SESSIONS)) if (on(t)) { days[s].add(Math.floor(t / 86_400_000)); any = true; }
    if (!any) continue;
    days.all.add(Math.floor(t / 86_400_000));
    if (t < dev.to && i % 3 === 0) { const g = regimeOf(candles(signal, i + 1 - REGIME_BARS, i + 1))!; ranges.push(g.range); effs.push(g.efficiency); }
  }
  const cut = { range: quantile(ranges, 0.5), eff: quantile(effs, 0.5) };
  console.log("median cut-offs from 2023-2024:", cut, "days", Object.fromEntries(Object.entries(days).map(([k, v]) => [k, v.size])));
  const n = (x: number | null, d = 2) => (x === null ? "n/a" : x.toFixed(d));
  for (const v of ["desk", "desk-no-cap"]) {
    console.log(`\n### ${v}\n\n| Strategy | Group | Trades | Win % | Gross profit | Gross loss | Spread cost | Slippage | Net USD | PF | USD per trade | R per trade [95%] | Avg win / loss | Max DD | Losing run | Hold min | Per day |\n|${"---|".repeat(17)}`);
    for (const k of KINDS) {
      const all = load(k, v);
      const line = (name: string, ts: Row[], d: number) => {
        const s = stats(ts, d);
        const b = dayBootstrap(ts.map((t) => ({ at: t.openedAt, r: t.r })));
        const cost = (f: "spreadCost" | "slippageCost") => ts.reduce((a, t) => a + t[f], 0).toFixed(0);
        console.log(`| ${k} | ${name} | ${s.trades}${s.sufficient ? "" : " *"} | ${n(s.winRate === null ? null : 100 * s.winRate, 1)} | ${n(s.grossProfit, 0)} | ${n(s.grossLoss, 0)} | ${cost("spreadCost")} | ${cost("slippageCost")} | ${n(s.net, 0)} | ${n(s.profitFactor)} | ${n(s.expectancy)} | ${n(s.expectancyR, 3)} [${n(b.low, 3)}, ${n(b.high, 3)}] | ${n(s.averageWin, 0)} / ${n(s.averageLoss, 0)} | ${n(s.maxDrawdown, 0)} | ${s.maxConsecutiveLosses} | ${n(s.averageHoldMinutes, 0)} | ${n(s.tradesPerDay)} |`);
      };
      line("all", all, days.all.size);
      for (const p of ["development", "validation", "holdout"]) line(p, all.filter((t) => t.period === p), [...days.all].filter((x) => { const y = new Date(x * 86_400_000).getUTCFullYear(); return p === "development" ? y < 2025 : p === "validation" ? y === 2025 : y === 2026; }).length);
      for (const [s, on] of Object.entries(SESSIONS)) line(s, all.filter((t) => on(t.openedAt)), days[s].size);
      line("trending", all.filter((t) => t.efficiency >= cut.eff), days.all.size);
      line("ranging", all.filter((t) => t.efficiency < cut.eff), days.all.size);
      line("high volatility", all.filter((t) => t.range >= cut.range), days.all.size);
      line("low volatility", all.filter((t) => t.range < cut.range), days.all.size);
      line("long", all.filter((t) => t.direction === "long"), days.all.size);
      line("short", all.filter((t) => t.direction === "short"), days.all.size);
    }
  }
}

/* --------------------------------------------------------------- diagnose */

function diagnose() {
  const d = readHistory("1m");
  const HORIZONS = [5, 15, 30, 45, 60, 120, 240, 480];
  // Development data only: what is learnt here shapes the candidates.
  const dev = (k: string) => load(k, "desk-no-cap").filter((t) => t.period === "development");
  const lots = 0.22, usdPerPip = lots * 10;
  for (const k of KINDS) {
    const rows = dev(k);
    console.log(`\n## ${k}, development, limit lifted, ${rows.length} trades`);
    console.log("forward mid move after entry, pips in the trade's favour [95% by day]; cost of a round trip", (rows.reduce((s, t) => s + (t.spreadCost + t.slippageCost) / usdPerPip, 0) / rows.length).toFixed(2), "pips");
    for (const h of HORIZONS) {
      const xs = rows.flatMap((t) => {
        const a = indexAt(d, t.openedAt), b = indexAt(d, t.openedAt + h * MIN);
        if (b >= d.length || d.time[b] - t.openedAt > (h + 30) * MIN) return [];
        return [{ at: t.openedAt, r: ((t.direction === "long" ? 1 : -1) * (d.mid[0][b] - d.mid[0][a])) / PIP }];
      });
      const b = dayBootstrap(xs);
      console.log(`  ${String(h).padStart(3)} min  ${b.mean.toFixed(2)} [${b.low.toFixed(2)}, ${b.high.toFixed(2)}]  n=${xs.length}`);
    }
    const by: Record<string, { n: number; net: number; cost: number }> = {};
    for (const t of rows) {
      const key = [...new Set(t.exits)].join(" + ");
      const e = (by[key] ??= { n: 0, net: 0, cost: 0 });
      e.n += 1; e.net += t.pnl; e.cost += t.spreadCost + t.slippageCost;
    }
    console.log("  by exit:", Object.entries(by).sort((a, b) => b[1].n - a[1].n).map(([x, e]) => `${x}: ${e.n} trades, net ${e.net.toFixed(0)}, cost ${e.cost.toFixed(0)}`).join("\n           "));
    let mfe = 0, mae = 0, reach: number[] = [0, 0, 0, 0];
    for (const t of rows) {
      const s = t.direction === "long" ? 1 : -1, a = indexAt(d, t.openedAt);
      let up = 0, down = 0;
      for (let j = a; j < d.length && d.time[j] < t.openedAt + 45 * MIN; j += 1) {
        const hi = s > 0 ? d.bid![1][j] - t.entry : t.entry - d.ask![2][j];
        const lo = s > 0 ? t.entry - d.bid![2][j] : d.ask![1][j] - t.entry;
        up = Math.max(up, hi); down = Math.max(down, lo);
      }
      mfe += up / PIP; mae += down / PIP;
      [20, 30, 45, 60].forEach((x, i) => { if (up / PIP >= x) reach[i] += 1; });
    }
    console.log(`  in 45 min, after costs: best ${(mfe / rows.length).toFixed(1)} pips, worst ${(mae / rows.length).toFixed(1)} pips; reached +20/30/45/60: ${reach.map((x) => ((100 * x) / rows.length).toFixed(0) + "%").join(" / ")}`);
    // Repeat entries: the same side within 45 minutes of the one before.
    const last: Record<string, number> = {};
    const first: Row[] = [], repeat: Row[] = [];
    for (const t of [...rows].sort((a, b) => a.openedAt - b.openedAt)) {
      (t.openedAt - (last[t.direction] ?? -Infinity) <= 45 * MIN ? repeat : first).push(t);
      last[t.direction] = t.openedAt;
    }
    for (const [name, ts] of [["first of a run", first], ["repeat within 45 min", repeat]] as const) {
      const g = ts.reduce((s, t) => s + t.pnl + t.spreadCost + t.slippageCost, 0) / ts.length;
      console.log(`  ${name}: ${ts.length} trades, ${stats(ts, 1).expectancyR?.toFixed(3)} R net, ${(g / 99).toFixed(3)} R before costs`);
    }
    // The same exits on entries that know nothing: same moment, opposite side.
    const flip = rows.map((t) => {
      const j = indexAt(d, t.openedAt), long = t.direction !== "long";
      const entry = Number(((long ? d.ask![0][j] : d.bid![0][j]) + (long ? SLIP : -SLIP)).toFixed(6));
      return reprice(d, { ...t, direction: long ? "long" : "short", entry }).pnl / 99;
    });
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const shifted = rows.flatMap((t) => {
      const at = t.openedAt + (rand() < 0.5 ? -1 : 1) * 86_400_000 * 7 * (1 + Math.floor(rand() * 4));
      const j = indexAt(d, at);
      if (j >= d.length || d.time[j] !== at || at < Date.UTC(2023, 0, 1) || at >= Date.UTC(2025, 0, 1)) return [];
      const long = t.direction === "long";
      const entry = Number(((long ? d.ask![0][j] : d.bid![0][j]) + (long ? SLIP : -SLIP)).toFixed(6));
      return [reprice(d, { ...t, openedAt: at, entry }).pnl / 99];
    });
    const avg = (x: number[]) => (x.reduce((a, b) => a + b, 0) / x.length).toFixed(3);
    console.log(`  same exits: as traded ${avg(rows.map((t) => t.pnl / 99))} R, opposite side ${avg(flip)} R, another week at the same time ${avg(shifted)} R (n=${shifted.length})`);
  }
}

const command = process.argv[2];
if (command === "audit") audit();
else if (command === "tables") tables();
else if (command === "diagnose") diagnose();
else throw new Error("usage: audit | tables | diagnose");
