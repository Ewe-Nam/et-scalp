/**
 * Replay the approved strategies over downloaded history. Research only.
 *
 *   npx tsx scripts/backtest.ts quality
 *   npx tsx scripts/backtest.ts run <strategy> <variant>   (see KINDS and MODELS)
 *   npx tsx scripts/backtest.ts report
 *   npx tsx scripts/backtest.ts spreads      XAUUSD spread by session
 *   npx tsx scripts/backtest.ts compare      the desk's pricing before and since 04H
 *
 * Needs `data/history/` from `scripts/fetch-history.mjs`. Offline: it reads
 * files, writes `data/backtest/`, and touches no desk, network or broker.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import { candles, chronological, indexAt, parseCandleCsv, type Dataset } from "../src/lib/backtest/dataset";
import { BASE_MODEL, DESK_MODEL, replay, type ExecutionModel, type ReplayInput, type Trade } from "../src/lib/backtest/replay";
import { SPREAD_SESSIONS, spreadsBySession, spreadStats } from "../src/lib/backtest/spreads";
import { quantile, REGIME_BARS, regimeOf, sessionBucket, stats, type Stats } from "../src/lib/backtest/stats";
import { DEFAULT_RULES, SEED_OVERRIDES } from "../src/lib/mock/seed";
import { eligibleAccount, TEST_OPERATOR } from "../src/lib/sim/admission-fixtures";
import { DEFAULT_SESSIONS } from "../src/lib/strategy/defaults";
import { fingerprintConfig, type StrategyAssignmentConfig } from "../src/lib/strategy/assignment";
import { aggregate, TIMEFRAME_MS } from "../src/lib/strategy/market-data";
import { ACTIVE_PARAMETERS } from "../src/lib/strategy/parameters";
import { sessionOpen } from "../src/lib/strategy/sessions";
import type { StrategyKind, Timeframe } from "../src/lib/types";

const KINDS: StrategyKind[] = ["momentum-pullback", "mean-reversion", "breakout"];
const SENSITIVITIES = [1, 3, 5, 7, 10];
const day = (s: string) => Date.parse(`${s}T00:00:00Z`);

/** Fixed before the first run. Nothing was fitted, so nothing was tuned on any of them. */
const PERIODS = chronological([
  { name: "development", from: day("2023-01-01"), to: day("2025-01-01") },
  { name: "validation", from: day("2025-01-01"), to: day("2026-01-01") },
  { name: "holdout", from: day("2026-01-01"), to: day("2026-12-19") },
]);

/**
 * What the strategy editor gave a new gold strategy at 04G.1, with news
 * blackout off because there is no historical calendar to replay. The `tokyo`
 * variants run Tokyo alone, and the `desk` ones all three sessions, the default
 * since 04G.3.
 */
const CONFIG: StrategyAssignmentConfig = {
  kind: "momentum-pullback",
  symbols: ["XAUUSD"],
  direction: "both",
  timeframe: "5m",
  sessions: ["London", "New York"],
  customWindow: { enabled: false, start: "08:00", end: "17:00" },
  trendFilter: true,
  volatilityFilter: true,
  spreadLimitPoints: 55,
  cooldownSeconds: 240,
  newsBlackout: false,
  entrySensitivity: 5,
};

/** An invented account that passes admission. It exists only in this process. */
const { account, providers } = eligibleAccount({
  id: "backtest", kind: "broker", providerId: null, broker: "Backtest", platform: "MT5",
  label: "Backtest", mode: "Paper", status: "Connected", server: "none", accountId: "backtest",
  currency: "USD", balance: 10_000, equity: 10_000, freeMargin: 10_000, leverage: 100,
  symbolMap: [], enabled: true, lastUpdate: "2023-01-01T00:00:00Z", automationEnabled: true,
});

function read(timeframe: Timeframe): Dataset {
  const path = `data/history/XAUUSD-${timeframe}`;
  const text = fs.readFileSync(`${path}.csv`, "utf8");
  const manifest = JSON.parse(fs.readFileSync(`${path}.json`, "utf8"));
  const sha256 = createHash("sha256").update(text).digest("hex");
  if (sha256 !== manifest.sha256) throw new Error(`${path}.csv is not the file its manifest describes.`);
  return parseCandleCsv(text, { symbol: "XAUUSD", timeframe, source: manifest.source, sha256 });
}

const inSession = (t: number) => sessionOpen("London", t) || sessionOpen("New York", t);
const inTokyo = (t: number) => sessionOpen("Tokyo", t);

type Variant = "costed" | "before-costs" | "no-cap" | "no-cap-before-costs" | "no-cap-favourable-first" | "no-cap-one-minute-late" | "no-cap-one-pip-slippage" | "as-shipped"
  | "desk-before" | "desk" | "desk-no-slippage" | "desk-no-cap-before" | "desk-no-cap" | "desk-no-cap-no-slippage"
  | "tokyo" | "tokyo-no-cap" | "tokyo-no-cap-before-costs" | "tokyo-as-shipped";

const MODELS: Record<Variant, { model?: Partial<ExecutionModel>; cap?: false; equity?: "running"; tokyo?: true; desk?: true; at: number[] }> = {
  costed: { at: SENSITIVITIES },
  "before-costs": { model: { prices: "mid" }, at: SENSITIVITIES },
  // The shipped 55-point cap refuses most gold entries from late 2023 on, so
  // the rules themselves can only be measured across years with it lifted.
  "no-cap": { cap: false, at: SENSITIVITIES },
  "no-cap-before-costs": { cap: false, model: { prices: "mid" }, at: SENSITIVITIES },
  "no-cap-favourable-first": { cap: false, model: { path: "favourable-first" }, at: [5] },
  "no-cap-one-minute-late": { cap: false, model: { delayBars: 1 }, at: [5] },
  "no-cap-one-pip-slippage": { cap: false, model: { slippagePoints: 10 }, at: [5] },
  "as-shipped": { equity: "running", at: SENSITIVITIES },
  // The paper desk's own pricing before and since Master 04H.
  "desk-before": { desk: true, model: { prices: "mid" }, at: [5] },
  desk: { desk: true, model: DESK_MODEL, at: [5] },
  "desk-no-slippage": { desk: true, at: [5] },
  "desk-no-cap-before": { desk: true, cap: false, model: { prices: "mid" }, at: [5] },
  "desk-no-cap": { desk: true, cap: false, model: DESK_MODEL, at: [5] },
  "desk-no-cap-no-slippage": { desk: true, cap: false, at: [5] },
  tokyo: { tokyo: true, at: SENSITIVITIES },
  "tokyo-no-cap": { tokyo: true, cap: false, at: SENSITIVITIES },
  "tokyo-no-cap-before-costs": { tokyo: true, cap: false, model: { prices: "mid" }, at: SENSITIVITIES },
  "tokyo-as-shipped": { tokyo: true, equity: "running", at: SENSITIVITIES },
};

interface Row {
  kind: StrategyKind;
  sensitivity: number;
  variant: Variant;
  period: string;
  fingerprint: string;
  halt: { at: number; reason: string } | null;
  openAtEnd: number;
  refused: Record<string, number>;
  trades: Array<Omit<Trade, "decision"> & { range: number; efficiency: number }>;
}

async function run(kind: StrategyKind, variant: Variant) {
  if (!ACTIVE_PARAMETERS) throw new Error("No approved parameters.");
  const signal = read("5m");
  const execution = read("1m");
  const step = TIMEFRAME_MS["5m"];
  const rows: Row[] = [];
  const spec = MODELS[variant];
  for (const sensitivity of spec.at) {
    const config: StrategyAssignmentConfig = { ...CONFIG, kind, ...(spec.tokyo ? { sessions: ["Tokyo"] } : spec.desk ? { sessions: [...DEFAULT_SESSIONS] } : {}), entrySensitivity: sensitivity, ...(spec.cap === false ? { spreadLimitPoints: 0 } : {}) };
    const print = await fingerprintConfig(config);
    if (typeof print !== "string") throw new Error("The configuration has no fingerprint.");
    const overrides: ReplayInput["overrides"] =
      spec.cap === false
        ? { ...SEED_OVERRIDES, "symbol:XAUUSD": { ...SEED_OVERRIDES["symbol:XAUUSD"], maxSpreadPoints: 1e6 } }
        : SEED_OVERRIDES;
    for (const period of PERIODS) {
      const r = replay({
        signal, execution, period, account, providers, overrides,
        operatorId: TEST_OPERATOR,
        strategy: { ...config, id: kind, name: kind, preset: "Custom", accountIds: ["backtest"], updatedAt: "" },
        defaults: DEFAULT_RULES,
        parameters: ACTIVE_PARAMETERS,
        model: { ...BASE_MODEL, ...spec.model },
        equity: spec.equity ?? "fixed",
      });
      rows.push({
        kind, sensitivity, variant, period: period.name, fingerprint: print, halt: r.halt, openAtEnd: r.openAtEnd,
        refused: r.refused as Record<string, number>,
        trades: r.trades.map(({ decision, ...t }) => {
          const end = indexAt(signal, decision.barClosedAt! - step) + 1;
          return { ...t, ...regimeOf(candles(signal, end - REGIME_BARS, end))! };
        }),
      });
    }
  }
  fs.mkdirSync("data/backtest", { recursive: true });
  fs.writeFileSync(`data/backtest/${kind}.${variant}.json`, JSON.stringify({
    parameters: ACTIVE_PARAMETERS.version,
    datasets: [signal, execution].map((d) => ({
      timeframe: d.timeframe, source: d.source, sha256: d.sha256,
      from: new Date(d.time[0]).toISOString(), to: new Date(d.time[d.length - 1]).toISOString(),
    })),
    periods: PERIODS, rows,
  }));
}

/* ---------------------------------------------------------------- quality */

function quality(inHours = inSession) {
  const fine = read("1m");
  for (const tf of ["5m", "15m"] as const) {
    const d = read(tf);
    console.log(tf, d.length, new Date(d.time[0]).toISOString(), new Date(d.time[d.length - 1]).toISOString(), JSON.stringify(d.quality));
    // Two downloads of one market: rebuild the coarse bars from the fine ones.
    const step = TIMEFRAME_MS[tf];
    const built = new Map(aggregate(candles(fine, 0, fine.length), 60_000, step / 60_000).map((b) => [b.time, b]));
    let same = 0, differ = 0, absent = 0, worst = 0;
    for (const b of candles(d, 0, d.length)) {
      if (b.time < fine.time[0]) continue;
      const x = built.get(b.time);
      if (!x) { absent += 1; continue; }
      const off = Math.max(...(["open", "high", "low", "close"] as const).map((k) => Math.abs(x[k] - b[k])));
      worst = Math.max(worst, off);
      if (off < 0.0011) same += 1; else differ += 1;
    }
    console.log("  rebuilt from 1m:", { same, differ, absent, worst });
  }
  console.log("1m", fine.length, new Date(fine.time[0]).toISOString(), new Date(fine.time[fine.length - 1]).toISOString(), JSON.stringify(fine.quality));

  const quarters = new Map<string, { n: number; under: number; spreads: number[]; price: number }>();
  let inside = 0, jumps = 0;
  for (let i = 0; i < fine.length; i += 1) {
    const t = fine.time[i];
    if (t < PERIODS[0].from || !inHours(t)) continue;
    inside += 1;
    if (i > 0 && t - fine.time[i - 1] === 60_000 && Math.abs(fine.mid[0][i] / fine.mid[3][i - 1] - 1) > 0.005) jumps += 1;
    const d = new Date(t);
    const q = `${d.getUTCFullYear()} Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
    const s = quarters.get(q) ?? { n: 0, under: 0, spreads: [], price: 0 };
    const spread = Math.round((fine.ask![0][i] - fine.bid![0][i]) * 100);
    s.n += 1; s.under += spread <= 55 ? 1 : 0; s.spreads.push(spread); s.price += fine.mid[0][i];
    quarters.set(q, s);
  }
  console.log("in-session minutes", inside, "minute-to-minute opening jumps over 0.5%:", jumps);
  console.log("| Quarter | Mean price | Spread p10 / median / p90 (points) | Minutes at or under the 55-point cap |\n|---|---|---|---|");
  for (const [q, s] of quarters) {
    console.log(`| ${q} | ${(s.price / s.n).toFixed(0)} | ${[0.1, 0.5, 0.9].map((p) => quantile(s.spreads, p)).join(" / ")} | ${((100 * s.under) / s.n).toFixed(1)}% |`);
  }
}

/* ----------------------------------------------------------------- report */

function report(scope: "london-new-york" | "tokyo") {
  const tokyo = scope === "tokyo";
  const variants = (Object.keys(MODELS) as Variant[]).filter((v) => !MODELS[v].desk && (MODELS[v].tokyo ?? false) === tokyo);
  const inHours = tokyo ? inTokyo : inSession;
  const files = KINDS.flatMap((k) =>
    variants.map((v) => JSON.parse(fs.readFileSync(`data/backtest/${k}.${v}.json`, "utf8"))),
  );
  const rows = files.flatMap((f) => f.rows as Row[]);
  const signal = read("5m");

  // Weekdays with trading in session, for the daily rate.
  const days: Record<string, number> = {};
  const ranges: number[] = [];
  const efficiencies: number[] = [];
  for (const p of PERIODS) {
    const seen = new Set<number>();
    for (let i = indexAt(signal, p.from); i < indexAt(signal, p.to); i += 1) {
      if (!inHours(signal.time[i])) continue;
      seen.add(Math.floor(signal.time[i] / 86_400_000));
      if (p.name === "development" && i % 3 === 0) {
        const g = regimeOf(candles(signal, i + 1 - REGIME_BARS, i + 1))!;
        ranges.push(g.range); efficiencies.push(g.efficiency);
      }
    }
    days[p.name] = seen.size;
  }
  days.all = PERIODS.reduce((s, p) => s + days[p.name], 0);
  const cut = { range: [quantile(ranges, 1 / 3), quantile(ranges, 2 / 3)], efficiency: quantile(efficiencies, 0.5) };
  console.log("trading days", days, "regime cut-offs (development only)", cut);

  const n = (x: number | null, d = 2) => (x === null ? "n/a" : x.toFixed(d));
  const pick = (v: Variant, kind: StrategyKind | null, s: number, period: string | null) =>
    rows.filter((r) => r.variant === v && (kind === null || r.kind === kind) && r.sensitivity === s && (period === null || r.period === period))
      .flatMap((r) => r.trades) as unknown as Array<Trade & { range: number; efficiency: number }>;
  const HEAD = "Trades | W / L | Win rate | Gross profit | Gross loss | PF | Net USD | Exp. USD | Exp. R [95%] | Avg win / loss | Max DD | Losing run | Hold min | Per day |";
  const line = (s: Stats) =>
    `${s.trades}${s.sufficient ? "" : " *"} | ${s.wins} / ${s.losses} | ${s.winRate === null ? "n/a" : (100 * s.winRate).toFixed(1) + "%"} | ${n(s.grossProfit, 0)} | ${n(s.grossLoss, 0)} | ${n(s.profitFactor)} | ${n(s.net, 0)} | ${n(s.expectancy)} | ${n(s.expectancyR, 3)}${s.rInterval ? ` [${n(s.rInterval[0], 3)}, ${n(s.rInterval[1], 3)}]` : ""} | ${n(s.averageWin, 1)} / ${n(s.averageLoss, 1)} | ${n(s.maxDrawdown, 0)} | ${s.maxConsecutiveLosses} | ${n(s.averageHoldMinutes, 1)} | ${n(s.tradesPerDay)} |`;
  const table = (title: string, first: string, body: string[]) =>
    console.log(`\n### ${title}\n\n| ${first} | ${HEAD}\n|${"---|".repeat(first.split("|").length + HEAD.split("|").length - 1)}\n${body.join("\n")}`);

  for (const v of variants.filter((x) => MODELS[x].at.length > 1 && !MODELS[x].equity)) {
    table(v, "Strategy | Sens. | Period", KINDS.flatMap((k) => SENSITIVITIES.flatMap((s) =>
      [...PERIODS.map((p) => p.name), "all"].map((p) =>
        `| ${k} | ${s} | ${p} | ${line(stats(pick(v, k, s, p === "all" ? null : p), days[p]))}`))));
    table(`${v}, all three strategies side by side`, "Sens. | Period", SENSITIVITIES.flatMap((s) =>
      [...PERIODS.map((p) => p.name), "all"].map((p) =>
        `| ${s} | ${p} | ${line(stats(pick(v, null, s, p === "all" ? null : p), days[p]))}`)));
  }
  if (!tokyo) table("stress at sensitivity 5, all periods", "Strategy | Variant", KINDS.flatMap((k) =>
    (["no-cap", "no-cap-favourable-first", "no-cap-one-minute-late", "no-cap-one-pip-slippage"] as Variant[]).map((v) =>
      `| ${k} | ${v} | ${line(stats(pick(v, k, 5, null), days.all))}`)));

  const groups: Array<[string, (t: Trade & { range: number; efficiency: number }) => string]> = [
    ["session", (t) => sessionBucket(t.openedAt)],
    ["range", (t) => (t.range < cut.range[0] ? "low" : t.range < cut.range[1] ? "middle" : "high")],
    ["direction", (t) => (t.efficiency < cut.efficiency ? "ranging" : "directional")],
    ["year", (t) => String(new Date(t.openedAt).getUTCFullYear())],
  ];
  for (const v of (tokyo ? ["tokyo", "tokyo-no-cap"] : ["costed", "no-cap"]) as Variant[]) for (const [name, of] of groups) {
    const body: string[] = [];
    for (const k of KINDS) {
      const all = pick(v, k, 5, null);
      for (const g of [...new Set(all.map(of))].sort()) {
        body.push(`| ${k} | ${g} | ${line(stats(all.filter((t) => of(t) === g), days.all))}`);
      }
    }
    table(`${v}, sensitivity 5, by ${name}`, "Strategy | Group", body);
  }

  console.log("\n### as-shipped desk: until the first halt\n\n| Strategy | Sens. | Period | Trades | Net USD | Halted | Limit |\n|---|---|---|---|---|---|---|");
  for (const r of rows.filter((x) => MODELS[x.variant].equity)) {
    console.log(`| ${r.kind} | ${r.sensitivity} | ${r.period} | ${r.trades.length} | ${r.trades.reduce((s, t) => s + t.pnl, 0).toFixed(0)} | ${r.halt ? new Date(r.halt.at).toISOString().slice(0, 16) : "never"} | ${r.halt?.reason ?? ""} |`);
  }
  const main: Variant = tokyo ? "tokyo" : "costed";
  console.log(`\nrefusals, ${main}, sensitivity 5`);
  for (const r of rows.filter((x) => x.variant === main && x.sensitivity === 5)) console.log(r.kind, r.period, JSON.stringify(r.refused), "open at end", r.openAtEnd);
  console.log("\nexits, sensitivity 5");
  for (const k of KINDS) {
    const c: Record<string, number> = {};
    for (const t of pick(main, k, 5, null)) c[t.exits[t.exits.length - 1]] = (c[t.exits[t.exits.length - 1]] ?? 0) + 1;
    console.log(k, c, "mean spread pips", n(stats(pick(main, k, 5, null), 1).averageSpreadPips));
  }
  console.log("\nfingerprints");
  for (const r of rows.filter((x) => x.period === "holdout" && (x.variant === main || x.variant === (tokyo ? "tokyo-no-cap" : "no-cap")))) console.log(r.variant, r.kind, r.sensitivity, r.fingerprint);
  console.log("\nresult hash", createHash("sha256").update(JSON.stringify(rows)).digest("hex"));
}

/* ---------------------------------------------------------------- spreads */

function spreads() {
  const fine = read("1m");
  const last = fine.time[fine.length - 1] + 1;
  const spans = [
    { name: "2023-01 to 2026-12-18", from: PERIODS[0].from, to: last },
    ...[2023, 2024, 2025, 2026].map((y) => ({ name: String(y), from: day(`${y}-01-01`), to: day(`${y + 1}-01-01`) })),
    { name: "2026 Q4", from: day("2026-10-01"), to: last },
    { name: "last 20 weekdays", from: day("2026-11-23"), to: last },
    { name: "last 5 weekdays", from: day("2026-12-14"), to: last },
  ];
  const limit = CONFIG.spreadLimitPoints;
  console.log(`source ${fine.source} sha256 ${fine.sha256}\n| Period | Session | Samples | Median | Mean | p75 | p90 | p95 | Min | Max | Above ${limit} |\n|${"---|".repeat(11)}`);
  for (const span of spans) {
    const by = spreadsBySession(fine, span);
    for (const s of SPREAD_SESSIONS) {
      const x = spreadStats(by[s], limit);
      if (!x) { console.log(`| ${span.name} | ${s} | 0 |`); continue; }
      console.log(`| ${span.name} | ${s} | ${x.samples} | ${x.median} | ${x.mean.toFixed(1)} | ${x.p75} | ${x.p90} | ${x.p95} | ${x.min} | ${x.max} | ${(100 * x.aboveLimit).toFixed(1)}% |`);
    }
  }
}

/** One table: the same signals under each way of pricing them. */
function compare() {
  const variants = (Object.keys(MODELS) as Variant[]).filter((v) => MODELS[v].desk);
  const all: Row[] = [];
  console.log(`| Strategy | Pricing | Trades | Win rate | PF | Net USD | Exp. R [95%] | Max DD | Spread cost | Slippage |\n|${"---|".repeat(10)}`);
  for (const k of KINDS) for (const v of variants) {
    const rows = JSON.parse(fs.readFileSync(`data/backtest/${k}.${v}.json`, "utf8")).rows as Row[];
    all.push(...rows);
    const trades = rows.flatMap((r) => r.trades) as unknown as Trade[];
    const s = stats(trades, 1);
    const sum = (f: (t: Trade) => number) => trades.reduce((a, t) => a + f(t), 0).toFixed(0);
    console.log(`| ${k} | ${v} | ${s.trades} | ${(100 * (s.winRate ?? 0)).toFixed(1)}% | ${s.profitFactor?.toFixed(2)} | ${s.net.toFixed(0)} | ${s.expectancyR?.toFixed(3)} [${s.rInterval?.map((x) => x.toFixed(3)).join(", ")}] | ${s.maxDrawdown.toFixed(0)} | ${sum((t) => t.spreadCost)} | ${sum((t) => t.slippageCost)} |`);
  }
  console.log("result hash", createHash("sha256").update(JSON.stringify(all)).digest("hex"));
}

const [command, kind, variant] = process.argv.slice(2);
if (command === "quality") quality(kind === "tokyo" ? inTokyo : inSession);
else if (command === "run" && KINDS.includes(kind as StrategyKind) && Object.hasOwn(MODELS, variant ?? "")) {
  await run(kind as StrategyKind, variant as Variant);
}
else if (command === "report") report(kind === "tokyo" ? "tokyo" : "london-new-york");
else if (command === "spreads") spreads();
else if (command === "compare") compare();
else throw new Error("usage: quality | run <strategy> <variant> | report | spreads | compare");
