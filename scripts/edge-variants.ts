/**
 * Master 05: the original rules with one thing changed at a time, through the
 * desk's own replay. Development data only (2023 and 2024), spread limit lifted.
 *
 *   npx tsx scripts/edge-variants.ts <strategy> <variant>
 */
import { readHistory } from "../src/lib/backtest/history";
import { dayBootstrap } from "../src/lib/backtest/lab";
import { BASE_MODEL, DESK_MODEL, replay } from "../src/lib/backtest/replay";
import { stats } from "../src/lib/backtest/stats";
import { DEFAULT_RULES, SEED_OVERRIDES } from "../src/lib/mock/seed";
import { eligibleAccount, TEST_OPERATOR } from "../src/lib/sim/admission-fixtures";
import { DEFAULT_SESSIONS } from "../src/lib/strategy/defaults";
import { ACTIVE_PARAMETERS } from "../src/lib/strategy/parameters";
import type { RiskRuleSet, StrategyKind, StrategyProfile } from "../src/lib/types";

const gold = { ...SEED_OVERRIDES["symbol:XAUUSD"], maxSpreadPoints: 1e6 };
const OFF = { breakEven: { ...DEFAULT_RULES.breakEven, enabled: false }, trailing: { ...DEFAULT_RULES.trailing, enabled: false } };
const VARIANTS: Record<string, { strategy?: Partial<StrategyProfile>; rules?: Partial<RiskRuleSet>; gold?: Partial<RiskRuleSet> }> = {
  original: {},
  "15m bars": { strategy: { timeframe: "15m" } },
  "strictest entries": { strategy: { entrySensitivity: 1 } },
  "New York only": { strategy: { sessions: ["New York"] } },
  "no trend filter": { strategy: { trendFilter: false } },
  "45 minutes between entries": { strategy: { cooldownSeconds: 2700 } },
  "no break-even or trailing": { rules: OFF },
  "distances doubled, 3 hour limit": {
    rules: {
      breakEven: { ...DEFAULT_RULES.breakEven, triggerPips: 40, offsetPips: 4 },
      trailing: { ...DEFAULT_RULES.trailing, startPips: 70, distancePips: 36 },
      maxHoldingMinutes: 180,
    },
    gold: { stopLossPips: 90, partials: gold.partials!.map((p) => ({ ...p, distancePips: p.distancePips * 2 })) },
  },
};

const [kind, name] = [process.argv[2] as StrategyKind, process.argv[3]];
if (!ACTIVE_PARAMETERS) throw new Error("No approved parameters.");
const v = VARIANTS[name];
if (!v) throw new Error(`variants: ${Object.keys(VARIANTS).join(" | ")}`);
const { account, providers } = eligibleAccount({
  id: "backtest", kind: "broker", providerId: null, broker: "Backtest", platform: "MT5",
  label: "Backtest", mode: "Paper", status: "Connected", server: "none", accountId: "backtest",
  currency: "USD", balance: 10_000, equity: 10_000, freeMargin: 10_000, leverage: 100,
  symbolMap: [], enabled: true, lastUpdate: "2023-01-01T00:00:00Z", automationEnabled: true,
});
const strategy: StrategyProfile = {
  id: kind, name: kind, kind, preset: "Custom", accountIds: ["backtest"], updatedAt: "",
  symbols: ["XAUUSD"], direction: "both", timeframe: "5m", sessions: [...DEFAULT_SESSIONS],
  customWindow: { enabled: false, start: "08:00", end: "17:00" }, trendFilter: true, volatilityFilter: true,
  spreadLimitPoints: 0, cooldownSeconds: 240, newsBlackout: false, entrySensitivity: 5, ...v.strategy,
};
const { trades } = replay({
  signal: readHistory(strategy.timeframe), execution: readHistory("1m"),
  period: { name: "development", from: Date.UTC(2023, 0, 1), to: Date.UTC(2025, 0, 1) },
  strategy, account, providers, operatorId: TEST_OPERATOR,
  defaults: { ...DEFAULT_RULES, ...v.rules },
  overrides: { ...SEED_OVERRIDES, "symbol:XAUUSD": { ...gold, ...v.gold } },
  parameters: ACTIVE_PARAMETERS, model: { ...BASE_MODEL, ...DESK_MODEL }, equity: "fixed",
});
const s = stats(trades, 1);
const b = dayBootstrap(trades.map((t) => ({ at: t.openedAt, r: t.r })));
const cost = trades.reduce((a, t) => a + t.spreadCost + t.slippageCost, 0);
const f = (x: number | null, d = 3) => (x === null ? "n/a" : x.toFixed(d));
console.log(`| ${kind} | ${name} | ${s.trades} | ${f(100 * (s.winRate ?? 0), 1)} | ${f(s.profitFactor, 2)} | ${f(s.net, 0)} | ${f(cost, 0)} | ${f((s.net ?? 0) + cost, 0)} | ${f(b.mean)} [${f(b.low)}, ${f(b.high)}] | ${f(s.maxDrawdown, 0)} |`);
