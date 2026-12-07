/**
 * The configuration the desk starts from.
 *
 * It no longer ships any accounts or strategies. It used to open with five
 * invented broker accounts - FBS, IC Markets, Pepperstone, a sandbox bridge
 * and a FundedNext evaluation - carrying made-up balances, server names and
 * login numbers, plus three strategy profiles written against them. They made
 * the desk look populated before anyone had connected anything, which is a
 * poor trade: an operator reading a balance has to work out whether it is
 * theirs, and a screenshot of the desk shows accounts that do not exist.
 *
 * The desk now opens empty and says so. Both the accounts page and the
 * strategy workspace already had an empty state with a create action, so
 * there is nothing to connect first except your own account.
 *
 * What remains here is configuration that belongs to no account: the default
 * risk rule set, and the one symbol-tier override that carries real tuning
 * (see the gold spread note below). Everything in this file is still
 * simulated - this build never sends an order to a broker.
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

/* ------------------------------------------------------------------ accounts */

/**
 * No shipped accounts. Add yours on the Accounts page.
 *
 * The desk reads this as the starting list only; once an operator adds an
 * account it lives in their own persisted state, not here.
 */
export const SEED_ACCOUNTS: BrokerAccount[] = [];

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

/**
 * Overrides that belong to no account.
 *
 * The account-scoped entries went with the accounts they named, and the
 * strategy-scoped one with the strategy it named - an override keyed to an id
 * nothing holds is dead weight that still shows up in the precedence chain.
 * Gold's tier stays: it is measured against a real feed, not invented.
 */
export const SEED_OVERRIDES: RiskOverrideMap = {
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
};

/* ---------------------------------------------------------------- strategies */

/**
 * No shipped strategies.
 *
 * The three that used to live here - a gold momentum profile, an FX mean
 * reversion one and an index breakout - were each bound to accounts that no
 * longer exist, and a strategy pointed at a missing account cannot trade. The
 * strategy workspace offers to create one when none is selected.
 */
export const SEED_STRATEGIES: StrategyProfile[] = [];

/*
 * The account, strategy, position, closed-trade, journal and alert fixtures
 * all lived in this file at one time or another.
 *
 * The trading records went first, with the order engine: the desk opens,
 * manages and closes its own simulated orders, so shipping a day of invented
 * history would have put fabricated results beside produced ones with nothing
 * to tell them apart. The accounts and strategies followed for the same
 * reason - an invented balance sits on screen looking exactly like a real
 * one.
 *
 * Git has the trading fixtures at 241b4b5 and the accounts and strategies at
 * 3ca7692, if one is ever wanted for a test.
 */
