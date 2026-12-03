/**
 * Deterministic seed data.
 *
 * Everything below is SIMULATED. Values are generated from a fixed seed and a
 * fixed anchor timestamp so that the server render and the first client render
 * agree (no hydration drift), and so screenshots are reproducible.
 */

import type {
  BrokerAccount,
  PartialTakeProfit,
  RiskOverrideMap,
  RiskRuleSet,
  StrategyProfile,
} from "../types";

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
    // Gold quotes wider than FX and the cap has to reflect that, or the rule
    // silently becomes a ban. Measured against a live OANDA practice feed it
    // sits around 40 points and reaches 46; at the previous 40 the strategy
    // rejected every gold entry it generated. 55 leaves room for normal
    // widening without waving through a genuinely bad market.
    maxSpreadPoints: 55,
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
    // Gold only, which is what the name always said.
    //
    // EURUSD used to sit here too, and the two symbols were competing for the
    // same three setup slots on a coin flip. They do not release those slots at
    // the same rate: gold's stop is 45 pips of 0.1, about $4.50, which it
    // covers in minutes, while EURUSD inherits a 35-pip stop of 0.0001 that it
    // can sit inside for the full 45-minute holding cap. So EURUSD took slots
    // and kept them, gold took slots and gave them straight back, and the desk
    // silently filled with EURUSD until no gold entry could open at all.
    // EURUSD loses nothing by leaving: FX Mean Reversion already trades it.
    symbols: ["XAUUSD"],
    direction: "both",
    timeframe: "5m",
    sessions: ["London", "New York"],
    customWindow: { enabled: false, start: "08:00", end: "17:00" },
    trendFilter: true,
    volatilityFilter: true,
    spreadLimitPoints: 55,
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

/*
 * The position, closed-trade, journal and alert fixtures lived here.
 *
 * They were removed with the order engine: the desk now opens, manages and
 * closes its own simulated orders, so shipping a day of invented history
 * would put fabricated results beside produced ones with nothing to tell
 * them apart. What remains below this point is configuration - accounts,
 * strategies, risk overrides - which the operator edits and the engine reads.
 *
 * Git has them at 241b4b5 if a fixture is ever wanted for a test.
 */
