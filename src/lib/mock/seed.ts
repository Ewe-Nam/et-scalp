/**
 * Deterministic seed data.
 *
 * Everything below is SIMULATED. Values are generated from a fixed seed and a
 * fixed anchor timestamp so that the server render and the first client render
 * agree (no hydration drift), and so screenshots are reproducible.
 */

import type {
  BrokerAccount,
  ClosedTrade,
  DeskAlert,
  JournalEvent,
  PartialTakeProfit,
  RiskOverrideMap,
  RiskRuleSet,
  SimulatedPosition,
  StrategyProfile,
} from "../types";
import { symbolMeta } from "./symbols";

/** Fixed clock anchor for all seeded data. */
export const SEED_NOW = new Date("2026-12-02T14:32:00.000Z");
export const SEED_NOW_MS = SEED_NOW.getTime();

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const iso = (minutesAgo: number) => new Date(SEED_NOW_MS - minutesAgo * 60_000).toISOString();

/* ------------------------------------------------------------------ accounts */

export const SEED_ACCOUNTS: BrokerAccount[] = [
  {
    id: "acc-fbs-01",
    kind: "broker",
    providerId: null,
    automationEnabled: true,
    broker: "FBS",
    platform: "MT5",
    label: "FBS Scalp Cent",
    mode: "Paper",
    status: "Connected",
    server: "FBS-Demo-03",
    accountId: "10294817",
    currency: "USD",
    balance: 10000,
    equity: 10184.3,
    freeMargin: 9123.4,
    leverage: 500,
    enabled: true,
    lastUpdate: iso(0.05),
    notes: "Primary simulation account for gold scalping research.",
    symbolMap: [
      { id: "map-1", canonical: "XAUUSD", brokerSymbol: "XAUUSDm" },
      { id: "map-2", canonical: "EURUSD", brokerSymbol: "EURUSDm" },
      { id: "map-3", canonical: "US30", brokerSymbol: "US30m" },
    ],
  },
  {
    id: "acc-icm-01",
    kind: "broker",
    providerId: null,
    automationEnabled: true,
    broker: "IC Markets",
    platform: "MT5",
    label: "IC Raw Spread",
    mode: "Paper",
    status: "Connected",
    server: "ICMarketsSC-Demo",
    accountId: "52338104",
    currency: "USD",
    balance: 25000,
    equity: 24786.5,
    freeMargin: 23110.0,
    leverage: 200,
    enabled: true,
    lastUpdate: iso(0.2),
    notes: "Tighter spreads; used for index and FX simulation.",
    symbolMap: [
      { id: "map-4", canonical: "XAUUSD", brokerSymbol: "XAUUSD" },
      { id: "map-5", canonical: "NAS100", brokerSymbol: "NAS100.cash" },
      { id: "map-6", canonical: "GBPUSD", brokerSymbol: "GBPUSD" },
    ],
  },
  {
    id: "acc-pep-01",
    kind: "broker",
    providerId: null,
    automationEnabled: true,
    broker: "Pepperstone",
    platform: "MT4",
    label: "Pepperstone Edge",
    mode: "Paper",
    status: "Delayed",
    server: "Pepperstone-Demo01",
    accountId: "61120943",
    currency: "USD",
    balance: 5000,
    equity: 4941.2,
    freeMargin: 4620.8,
    leverage: 400,
    enabled: true,
    lastUpdate: iso(4.5),
    notes: "Feed latency observed in simulation; treated as stale after 3 minutes.",
    symbolMap: [
      { id: "map-7", canonical: "XAUUSD", brokerSymbol: "GOLD" },
      { id: "map-8", canonical: "USOIL", brokerSymbol: "WTI" },
    ],
  },
  {
    id: "acc-custom-01",
    kind: "broker",
    providerId: null,
    automationEnabled: true,
    broker: "Custom Broker",
    platform: "MT5",
    label: "Sandbox Bridge",
    mode: "Paper",
    status: "Disconnected",
    server: "custom-bridge.local",
    accountId: "90017722",
    currency: "USD",
    balance: 2500,
    equity: 2500,
    freeMargin: 2500,
    leverage: 100,
    enabled: false,
    lastUpdate: iso(96),
    notes: "Generic adapter placeholder for a bring-your-own broker bridge.",
    symbolMap: [{ id: "map-9", canonical: "BTCUSD", brokerSymbol: "BTCUSD.x" }],
  },
  {
    /**
     * Seeded prop-firm account. It deliberately ships UNDER REVIEW: the profile
     * is partly filled in, the rules are not confirmed and no verification date
     * is recorded, so simulated bot controls stay disabled until the operator
     * completes and confirms the profile themselves.
     */
    id: "acc-fn-01",
    kind: "prop-firm",
    providerId: "fundednext",
    automationEnabled: false,
    broker: "FundedNext",
    platform: "MT5",
    label: "FundedNext Eval 50K",
    mode: "Paper",
    status: "Connected",
    server: "FundedNext-Demo",
    accountId: "77410236",
    currency: "USD",
    balance: 50000,
    equity: 50312.75,
    freeMargin: 48240.5,
    leverage: 100,
    enabled: true,
    lastUpdate: iso(0.1),
    notes: "Simulated prop-firm account. Compliance profile is incomplete by design.",
    symbolMap: [
      { id: "map-10", canonical: "XAUUSD", brokerSymbol: "XAUUSD" },
      { id: "map-11", canonical: "EURUSD", brokerSymbol: "EURUSD" },
      { id: "map-12", canonical: "NAS100", brokerSymbol: "NAS100" },
    ],
    compliance: {
      providerId: "fundednext",
      program: "Evaluation — 2 Step",
      phase: "Evaluation — Phase 1",
      accountSize: 50000,
      platform: "MT5",
      region: "United Kingdom",
      eaAddon: "unknown",
      vpsAddon: "unknown",
      rulesConfirmed: false,
      lastVerified: null,
      ruleSourceRef: "",
      reviewState: "review-required",
      notes: "Add-on state and rule source still to be confirmed with the provider.",
    },
  },
];

/* -------------------------------------------------------------- risk rule set */

const partials = (rows: Array<[number, number]>): PartialTakeProfit[] =>
  rows.map(([distancePips, closePercent], i) => ({
    id: `tp-${i + 1}`,
    label: `TP${i + 1}`,
    distancePips,
    closePercent,
  }));

export const DEFAULT_RULES: RiskRuleSet = {
  sizingMode: "percent-risk",
  riskPerTrade: 0.5,
  baseLotSize: 0.05,
  positionsPerSetup: 2,
  maxOpenSetups: 3,
  maxOpenPositions: 6,
  maxAccountExposurePct: 15,
  stopLossPips: 35,
  takeProfitPips: 70,
  partials: partials([
    [25, 40],
    [45, 35],
    [70, 25],
  ]),
  breakEven: { enabled: true, triggerPips: 20, offsetPips: 2 },
  trailing: { enabled: true, startPips: 35, distancePips: 18 },
  lockInProfit: true,
  maxHoldingMinutes: 45,
  dailyLossLimit: 250,
  maxDrawdownPct: 8,
  maxConsecutiveLosses: 4,
  maxSpreadPoints: 32,
  maxSlippagePoints: 12,
  minHoldingSeconds: 90,
  maxTradesPerHour: 12,
  maxOrdersPerMinute: 4,
  maxConcurrentExposurePct: 20,
};

/** Seeded overrides demonstrating account / symbol / strategy precedence. */
export const SEED_OVERRIDES: RiskOverrideMap = {
  "account:acc-icm-01": {
    riskPerTrade: 0.35,
    maxOpenPositions: 4,
    dailyLossLimit: 400,
  },
  "account:acc-pep-01": {
    maxSpreadPoints: 45,
    maxHoldingMinutes: 25,
  },
  "symbol:XAUUSD": {
    stopLossPips: 45,
    maxSpreadPoints: 40,
    partials: partials([
      [30, 50],
      [60, 30],
      [95, 20],
    ]),
  },
  "strategy:str-breakout": {
    positionsPerSetup: 1,
    trailing: { enabled: true, startPips: 50, distancePips: 25 },
  },
};

/* ---------------------------------------------------------------- strategies */

export const SEED_STRATEGIES: StrategyProfile[] = [
  {
    id: "str-momentum",
    name: "Gold Momentum — Balanced",
    preset: "Balanced",
    kind: "momentum-pullback",
    accountIds: ["acc-fbs-01", "acc-icm-01"],
    symbols: ["XAUUSD", "EURUSD"],
    direction: "both",
    timeframe: "5m",
    sessions: ["London", "New York"],
    customWindow: { enabled: false, start: "08:00", end: "17:00" },
    trendFilter: true,
    volatilityFilter: true,
    spreadLimitPoints: 32,
    cooldownSeconds: 180,
    newsBlackout: true,
    entrySensitivity: 5,
    updatedAt: iso(180),
  },
  {
    id: "str-meanrev",
    name: "FX Mean Reversion — Conservative",
    preset: "Conservative",
    kind: "mean-reversion",
    accountIds: ["acc-icm-01"],
    symbols: ["EURUSD", "GBPUSD", "USDJPY"],
    direction: "both",
    timeframe: "15m",
    sessions: ["Tokyo", "London"],
    customWindow: { enabled: true, start: "02:00", end: "11:30" },
    trendFilter: false,
    volatilityFilter: true,
    spreadLimitPoints: 14,
    cooldownSeconds: 600,
    newsBlackout: true,
    entrySensitivity: 3,
    updatedAt: iso(1440),
  },
  {
    id: "str-breakout",
    name: "Index Breakout — Custom",
    preset: "Custom",
    kind: "breakout",
    accountIds: ["acc-icm-01"],
    symbols: ["NAS100", "US30"],
    direction: "long",
    timeframe: "1m",
    sessions: ["New York"],
    customWindow: { enabled: true, start: "14:30", end: "16:00" },
    trendFilter: true,
    volatilityFilter: false,
    spreadLimitPoints: 40,
    cooldownSeconds: 90,
    newsBlackout: false,
    entrySensitivity: 7,
    updatedAt: iso(60),
  },
];

/* ----------------------------------------------------------------- positions */

interface PositionSpec {
  accountId: string;
  symbol: string;
  direction: "long" | "short";
  lots: number;
  offsetPips: number;
  ageMinutes: number;
  status: SimulatedPosition["status"];
  orderType: SimulatedPosition["orderType"];
  strategyId: string;
}

const POSITION_SPECS: PositionSpec[] = [
  {
    accountId: "acc-fbs-01",
    symbol: "XAUUSD",
    direction: "long",
    lots: 0.75,
    offsetPips: 18,
    ageMinutes: 14,
    status: "Open",
    orderType: "Market",
    strategyId: "str-momentum",
  },
  {
    accountId: "acc-fbs-01",
    symbol: "XAUUSD",
    direction: "long",
    lots: 0.35,
    offsetPips: 11,
    ageMinutes: 9,
    status: "Partially Closed",
    orderType: "Market",
    strategyId: "str-momentum",
  },
  {
    accountId: "acc-fbs-01",
    symbol: "EURUSD",
    direction: "short",
    lots: 0.9,
    offsetPips: -7,
    ageMinutes: 32,
    status: "Open",
    orderType: "Market",
    strategyId: "str-momentum",
  },
  {
    accountId: "acc-icm-01",
    symbol: "NAS100",
    direction: "long",
    lots: 12,
    offsetPips: 26,
    ageMinutes: 5,
    status: "Open",
    orderType: "Market",
    strategyId: "str-breakout",
  },
  {
    accountId: "acc-icm-01",
    symbol: "GBPUSD",
    direction: "short",
    lots: 1.4,
    offsetPips: -12,
    ageMinutes: 48,
    status: "Open",
    orderType: "Market",
    strategyId: "str-meanrev",
  },
  {
    accountId: "acc-icm-01",
    symbol: "XAUUSD",
    direction: "short",
    lots: 0.5,
    offsetPips: 0,
    ageMinutes: 2,
    status: "Pending",
    orderType: "Sell Limit",
    strategyId: "str-momentum",
  },
  {
    accountId: "acc-pep-01",
    symbol: "USOIL",
    direction: "long",
    lots: 0.6,
    offsetPips: -9,
    ageMinutes: 71,
    status: "Open",
    orderType: "Market",
    strategyId: "str-meanrev",
  },
];

export const SEED_POSITIONS: SimulatedPosition[] = POSITION_SPECS.map((spec, i) => {
  const meta = symbolMeta(spec.symbol);
  const rand = mulberry32(1000 + i);
  const entry = meta.basePrice * (1 + (rand() - 0.5) * 0.002);
  const dir = spec.direction === "long" ? 1 : -1;
  const current = entry + dir * spec.offsetPips * meta.pipSize;
  const stopDistance = meta.pipSize * 40;
  // Value of one pip for one lot. JPY-quoted pairs are converted at the current rate.
  const rawPipValue = meta.contractSize * meta.pipSize;
  const pipValue = meta.canonical.endsWith("JPY") ? rawPipValue / entry : rawPipValue;
  return {
    id: `pos-${i + 1}`,
    ticket: `${48210000 + i * 137}`,
    accountId: spec.accountId,
    symbol: spec.symbol,
    direction: spec.direction,
    lots: spec.lots,
    entryPrice: Number(entry.toFixed(meta.digits)),
    currentPrice: Number(current.toFixed(meta.digits)),
    stopLoss:
      spec.status === "Pending" ? null : Number((entry - dir * stopDistance).toFixed(meta.digits)),
    takeProfits: [
      {
        label: "TP1",
        price: Number((entry + dir * meta.pipSize * 30).toFixed(meta.digits)),
        closePercent: 50,
        hit: spec.status === "Partially Closed",
      },
      {
        label: "TP2",
        price: Number((entry + dir * meta.pipSize * 60).toFixed(meta.digits)),
        closePercent: 30,
        hit: false,
      },
      {
        label: "TP3",
        price: Number((entry + dir * meta.pipSize * 95).toFixed(meta.digits)),
        closePercent: 20,
        hit: false,
      },
    ],
    openedAt: iso(spec.ageMinutes),
    status: spec.status,
    orderType: spec.orderType,
    strategyId: spec.strategyId,
    pipValue,
    pipSize: meta.pipSize,
    spreadPoints: Math.round(meta.typicalSpreadPoints * (0.8 + rand() * 0.6)),
    slippagePoints: Math.round(rand() * 6),
  };
});

/* -------------------------------------------------------------- closed trades */

const EXIT_REASONS: ClosedTrade["exitReason"][] = [
  "Take profit",
  "Stop loss",
  "Trailing stop",
  "Manual close",
  "Time stop",
  "Session end",
];

/**
 * A short burst of fast simulated trades on the FundedNext evaluation account.
 *
 * Seeded on purpose so the behaviour rules in src/lib/compliance/engine.ts have
 * something real to measure instead of only reading the configured limits: 14
 * entries inside the last hour, several of them held for less than the 90s
 * minimum holding time configured for the account. None is held under 15s, so
 * the tick-scalping rule still passes and shows its evidence.
 *
 * All of it is simulated paper activity. No order in this build reaches a broker.
 */
const SEED_FN_BURST: ClosedTrade[] = (() => {
  const rand = mulberry32(5150);
  // Fixed win/loss sequence: 8 wins to 6 losses. Left to the generator the mix
  // drifted to an implausible 93% win rate, which reads as a performance claim.
  const WINS = [true, false, true, true, false, true, false, true, false, true, true, false, true, false];
  const meta = symbolMeta("XAUUSD");
  const out: ClosedTrade[] = [];
  for (let i = 0; i < 14; i++) {
    // Entries spread across the last ~55 minutes, so no single minute carries
    // more than one order: the per-minute rule passes while the hourly one does not.
    const openedMinutesAgo = 54 - i * 3.6 - rand() * 0.6;
    const heldSeconds = Math.round(22 + rand() * 118);
    const direction: "long" | "short" = rand() > 0.5 ? "long" : "short";
    const lots = Number((0.04 + rand() * 0.06).toFixed(2));
    const win = WINS[i];
    const rMultiple = win
      ? Number((0.5 + rand() * 1.0).toFixed(2))
      : -Number((0.6 + rand() * 0.7).toFixed(2));
    const pnl = Number((rMultiple * (26 + rand() * 18)).toFixed(2));
    const entry = meta.basePrice * (1 + (rand() - 0.5) * 0.004);
    const exit = entry + (direction === "long" ? 1 : -1) * rMultiple * 18 * meta.pipSize;
    out.push({
      id: `ct-fn-${i + 1}`,
      ticket: `${90120000 + i * 17}`,
      accountId: "acc-fn-01",
      symbol: "XAUUSD",
      direction,
      lots,
      entryPrice: Number(entry.toFixed(meta.digits)),
      exitPrice: Number(exit.toFixed(meta.digits)),
      openedAt: iso(openedMinutesAgo + heldSeconds / 60),
      closedAt: iso(openedMinutesAgo),
      pnl,
      rMultiple,
      strategyId: "str-momentum",
      exitReason: win ? "Take profit" : "Stop loss",
    });
  }
  return out;
})();

export const SEED_CLOSED_TRADES: ClosedTrade[] = (() => {
  const rand = mulberry32(90210);
  const accounts = ["acc-fbs-01", "acc-icm-01", "acc-pep-01"];
  const symbols = ["XAUUSD", "EURUSD", "GBPUSD", "NAS100", "US30", "USOIL"];
  const strategies = ["str-momentum", "str-meanrev", "str-breakout"];
  const out: ClosedTrade[] = [];
  for (let i = 0; i < 148; i++) {
    const accountId = accounts[Math.floor(rand() * accounts.length)];
    const symbol = symbols[Math.floor(rand() * symbols.length)];
    const meta = symbolMeta(symbol);
    const direction: "long" | "short" = rand() > 0.48 ? "long" : "short";
    const lots = Number((0.03 + rand() * 0.22).toFixed(2));
    const entry = meta.basePrice * (1 + (rand() - 0.5) * 0.01);
    const win = rand() > 0.44;
    const rMultiple = win ? Number((0.6 + rand() * 1.9).toFixed(2)) : -Number((0.4 + rand() * 0.8).toFixed(2));
    const riskCash = 18 + rand() * 46;
    const pnl = Number((rMultiple * riskCash).toFixed(2));
    const dirSign = direction === "long" ? 1 : -1;
    const movePips = rMultiple * 35;
    const exit = entry + dirSign * movePips * meta.pipSize;
    const minutesAgo = Math.floor(20 + i * 97 + rand() * 60);
    const held = Math.floor(3 + rand() * 40);
    out.push({
      id: `ct-${i + 1}`,
      ticket: `${47100000 + i * 53}`,
      accountId,
      symbol,
      direction,
      lots,
      entryPrice: Number(entry.toFixed(meta.digits)),
      exitPrice: Number(exit.toFixed(meta.digits)),
      openedAt: iso(minutesAgo + held),
      closedAt: iso(minutesAgo),
      pnl,
      rMultiple,
      strategyId: strategies[Math.floor(rand() * strategies.length)],
      exitReason: win
        ? EXIT_REASONS[Math.floor(rand() * 3)]
        : EXIT_REASONS[1 + Math.floor(rand() * 5)],
    });
  }
  return [...out, ...SEED_FN_BURST].sort((a, b) => b.closedAt.localeCompare(a.closedAt));
})();

/* ------------------------------------------------------------------- journal */

const complianceCtx = (status: JournalEvent["compliance"]) => status;

/** Simulated compliance events for the seeded FundedNext account. */
const SEED_COMPLIANCE_JOURNAL: JournalEvent[] = [
  {
    id: "jr-c1",
    timestamp: iso(2.1),
    accountId: "acc-fn-01",
    symbol: null,
    type: "compliance.start-blocked",
    severity: "error",
    message:
      "Simulated start was blocked — compliance review for this account is incomplete.",
    details: {
      blockingRules: "Account eligibility review required, EA add-on confirmed",
      reviewState: "review-required",
      simulated: true,
    },
    compliance: complianceCtx({
      providerId: "fundednext",
      phase: "Evaluation — Phase 1",
      status: "Review Required",
      ruleKey: "account-eligibility-review",
    }),
  },
  {
    id: "jr-c2",
    timestamp: iso(18),
    accountId: "acc-fn-01",
    symbol: "XAUUSD",
    type: "compliance.rule-breach",
    severity: "warning",
    message:
      "Simulated strategy run was halted — a position closed below the configured minimum holding time.",
    details: {
      configuredMinimumSeconds: 90,
      simulatedHoldingSeconds: 41,
      action: "Strategy paused in simulation",
      simulated: true,
    },
    compliance: complianceCtx({
      providerId: "fundednext",
      phase: "Evaluation — Phase 1",
      status: "Rule Breach",
      ruleKey: "min-holding-time",
    }),
  },
  {
    id: "jr-c3",
    timestamp: iso(42),
    accountId: "acc-fn-01",
    symbol: null,
    type: "risk.circuit-breaker",
    severity: "error",
    message: "Simulated risk halt — the configured daily loss limit was reached.",
    details: {
      dailyLossLimit: 1200,
      simulatedDailyLoss: 1212.4,
      action: "New simulated entries stopped for the day",
      simulated: true,
    },
    compliance: complianceCtx({
      providerId: "fundednext",
      phase: "Evaluation — Phase 1",
      status: "Rule Breach",
      ruleKey: "daily-loss-cap",
    }),
  },
  {
    id: "jr-c4",
    timestamp: iso(66),
    accountId: "acc-fn-01",
    symbol: null,
    type: "connection.error",
    severity: "warning",
    message: "Connection to the simulated account went stale for 6 minutes.",
    details: { staleSeconds: 372, threshold: 180, simulated: true },
    compliance: complianceCtx({
      providerId: "fundednext",
      phase: "Evaluation — Phase 1",
      status: "Review Required",
      ruleKey: "vps-agent-health",
    }),
  },
  {
    id: "jr-c5",
    timestamp: iso(88),
    accountId: "acc-fn-01",
    symbol: null,
    type: "compliance.manual-intervention",
    severity: "warning",
    message:
      "Manual intervention required — platform policy and add-on state must be verified with the provider.",
    details: {
      platform: "MT5",
      eaAddon: "unknown",
      vpsAddon: "unknown",
      simulated: true,
    },
    compliance: complianceCtx({
      providerId: "fundednext",
      phase: "Evaluation — Phase 1",
      status: "Review Required",
      ruleKey: "ea-addon-confirmed",
    }),
  },
  {
    id: "jr-c6",
    timestamp: iso(140),
    accountId: "acc-fn-01",
    symbol: null,
    type: "compliance.profile-updated",
    severity: "info",
    message: "Compliance profile created and set to Compliance review required.",
    details: {
      provider: "FundedNext",
      program: "Evaluation — 2 Step",
      accountSize: 50000,
      rulesConfirmed: false,
      simulated: true,
    },
    compliance: complianceCtx({
      providerId: "fundednext",
      phase: "Evaluation — Phase 1",
      status: "Review Required",
    }),
  },
];

export const SEED_JOURNAL: JournalEvent[] = [
  ...SEED_COMPLIANCE_JOURNAL,
  {
    id: "jr-1",
    timestamp: iso(0.6),
    accountId: "acc-fbs-01",
    symbol: "XAUUSD",
    type: "order.partial-tp",
    severity: "success",
    message: "TP1 reached on gold long — 50% of the position was closed in simulation.",
    details: {
      ticket: "48210137",
      level: "TP1",
      closedLots: 0.04,
      simulatedFill: 2421.18,
      remainingLots: 0.04,
      simulated: true,
    },
  },
  {
    id: "jr-2",
    timestamp: iso(1.4),
    accountId: "acc-fbs-01",
    symbol: "XAUUSD",
    type: "stop.moved",
    severity: "info",
    message: "Stop moved to break-even plus 2 pips after the trigger distance was met.",
    details: { ticket: "48210137", from: 2414.9, to: 2419.02, rule: "breakEven.triggerPips=20" },
  },
  {
    id: "jr-3",
    timestamp: iso(2.8),
    accountId: "acc-icm-01",
    symbol: "NAS100",
    type: "order.filled",
    severity: "success",
    message: "Simulated buy filled on US Tech 100 at the breakout retest level.",
    details: {
      ticket: "48210548",
      requestedPrice: 18240.2,
      simulatedFill: 18241.4,
      slippagePoints: 12,
      lots: 0.5,
    },
  },
  {
    id: "jr-4",
    timestamp: iso(3.1),
    accountId: "acc-icm-01",
    symbol: "NAS100",
    type: "order.submitted",
    severity: "info",
    message: "Breakout entry submitted to the paper execution engine.",
    details: { strategy: "str-breakout", orderType: "Market", lots: 0.5, sizingMode: "percent-risk" },
  },
  {
    id: "jr-5",
    timestamp: iso(5.2),
    accountId: "acc-icm-01",
    symbol: "GBPUSD",
    type: "signal.rejected",
    severity: "warning",
    message: "Mean-reversion signal rejected: spread was wider than the configured limit.",
    details: { observedSpreadPoints: 19, limitPoints: 14, rule: "strategy.spreadLimitPoints" },
  },
  {
    id: "jr-6",
    timestamp: iso(7.9),
    accountId: "acc-pep-01",
    symbol: null,
    type: "connection.error",
    severity: "error",
    message: "Price feed for Pepperstone Edge fell behind; the account is marked delayed.",
    details: { lastTickAgeSeconds: 272, threshold: 180, reconnectAttempts: 2 },
  },
  {
    id: "jr-7",
    timestamp: iso(11.5),
    accountId: "acc-fbs-01",
    symbol: "EURUSD",
    type: "signal.generated",
    severity: "info",
    message: "Momentum pullback signal generated on the 5-minute chart.",
    details: { score: 0.71, sensitivity: 5, trendFilter: "passed", volatilityFilter: "passed" },
  },
  {
    id: "jr-8",
    timestamp: iso(18.0),
    accountId: "acc-fbs-01",
    symbol: "XAUUSD",
    type: "stop.loss-hit",
    severity: "error",
    message: "Stop loss hit on a gold short — the simulated position closed for a loss.",
    details: { ticket: "48209881", exit: 2425.6, lossAccountCurrency: -42.8, rMultiple: -1 },
  },
  {
    id: "jr-9",
    timestamp: iso(24.0),
    accountId: "acc-icm-01",
    symbol: null,
    type: "risk.circuit-breaker",
    severity: "warning",
    message: "Consecutive-loss breaker paused new entries on IC Raw Spread for 30 minutes.",
    details: { consecutiveLosses: 4, limit: 4, pausedUntilMinutes: 30, scope: "account:acc-icm-01" },
  },
  {
    id: "jr-10",
    timestamp: iso(36.0),
    accountId: null,
    symbol: null,
    type: "config.changed",
    severity: "info",
    message: "Position control defaults updated: daily loss limit raised on IC Raw Spread.",
    details: { scope: "account:acc-icm-01", field: "dailyLossLimit", from: 250, to: 400 },
  },
  {
    id: "jr-11",
    timestamp: iso(42.0),
    accountId: null,
    symbol: null,
    type: "bot.resume",
    severity: "success",
    message: "Bot resumed taking new simulated entries after the manual pause.",
    details: { pausedForMinutes: 12, operator: "desk" },
  },
  {
    id: "jr-12",
    timestamp: iso(54.0),
    accountId: null,
    symbol: null,
    type: "bot.pause",
    severity: "warning",
    message: "New entries paused by the operator; open simulated positions were left running.",
    details: { openPositions: 5, reason: "manual" },
  },
  {
    id: "jr-13",
    timestamp: iso(96.0),
    accountId: null,
    symbol: null,
    type: "bot.start",
    severity: "success",
    message: "Bot started in paper mode after the pre-flight checklist passed.",
    details: {
      mode: "Paper",
      accounts: 2,
      checklist: "7/7 passed",
      realExecution: false,
    },
  },
];

/* -------------------------------------------------------------------- alerts */

export const SEED_ALERTS: DeskAlert[] = [
  {
    id: "al-0",
    kind: "compliance-review",
    severity: "warning",
    accountId: "acc-fn-01",
    title: "Compliance review required",
    message:
      "FundedNext Eval 50K has an incomplete compliance profile. Simulated bot controls stay disabled until you complete and confirm it.",
    timestamp: iso(2.1),
    acknowledged: false,
  },
  {
    id: "al-1",
    kind: "stale-data",
    severity: "warning",
    accountId: "acc-pep-01",
    title: "Price data is stale",
    message: "Pepperstone Edge last updated 4 minutes ago. Entries are blocked for this account.",
    timestamp: iso(4.4),
    acknowledged: false,
  },
  {
    id: "al-2",
    kind: "account-disconnected",
    severity: "error",
    accountId: "acc-custom-01",
    title: "Account disconnected",
    message: "Sandbox Bridge is not connected. It is excluded from all simulated activity.",
    timestamp: iso(96),
    acknowledged: false,
  },
  {
    id: "al-3",
    kind: "reconciliation-mismatch",
    severity: "warning",
    accountId: "acc-icm-01",
    title: "Reconciliation mismatch",
    message:
      "The simulated ledger shows 4 open tickets; the mock broker snapshot reported 3. Review before starting.",
    timestamp: iso(13),
    acknowledged: false,
  },
];
