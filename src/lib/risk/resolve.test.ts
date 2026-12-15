import { describe, expect, it } from "vitest";
import { isSafe, overrideCount, providerFor, resolveRules, SCOPE_PRECEDENCE, scopeChain, scopeKey } from "./resolve";
import type { BrokerAccount, RiskOverrideMap, RiskRuleSet, StrategyProfile } from "../types";

/**
 * Scope precedence, pinned.
 *
 * The provider scope arrived in Phase A1, and where it sits is the entire
 * decision: above `account` it would let a provider-wide default quietly
 * overwrite a limit an operator set on one account, which is the failure the
 * brief names. These tests fix its position from both sides, and fix the
 * behaviour of desks that have no provider overrides at all — which is every
 * desk that existed before this change.
 */

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);

const DEFAULTS: RiskRuleSet = {
  sizingMode: "percent-risk",
  riskPerTrade: 0.5,
  baseLotSize: 0.05,
  positionsPerSetup: 2,
  maxOpenSetups: 3,
  maxOpenPositions: 6,
  maxAccountExposurePct: 15,
  stopLossPips: 35,
  takeProfitPips: 70,
  partials: [],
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

const ACCOUNT: BrokerAccount = {
  id: "acc-1",
  kind: "prop-firm",
  providerId: "fundednext",
  broker: "FundedNext",
  platform: "MT5",
  label: "FN 25k",
  mode: "Paper",
  status: "Connected",
  server: "test-server",
  accountId: "0000",
  currency: "USD",
  balance: 25_000,
  equity: 25_000,
  freeMargin: 25_000,
  leverage: 100,
  symbolMap: [],
  enabled: true,
  automationEnabled: false,
  lastUpdate: new Date(NOW).toISOString(),
};

const STRATEGY: StrategyProfile = {
  id: "str-1",
  name: "Test Strategy",
  preset: "Balanced",
  kind: "momentum-pullback",
  accountIds: ["acc-1"],
  symbols: ["XAUUSD"],
  direction: "both",
  timeframe: "5m",
  sessions: ["London"],
  customWindow: { enabled: false, start: "08:00", end: "17:00" },
  trendFilter: true,
  volatilityFilter: true,
  spreadLimitPoints: 0,
  cooldownSeconds: 0,
  newsBlackout: false,
  entrySensitivity: 10,
  updatedAt: new Date(NOW).toISOString(),
};

const ctx = (over: Record<string, unknown> = {}) => ({
  accountId: ACCOUNT.id,
  strategyId: STRATEGY.id,
  symbol: "XAUUSD",
  accounts: [ACCOUNT],
  strategies: [STRATEGY],
  ...over,
});

const resolve = (overrides: RiskOverrideMap, over: Record<string, unknown> = {}) =>
  resolveRules(DEFAULTS, overrides, ctx(over));

describe("the precedence order itself", () => {
  it("runs symbol, strategy, account, provider, global", () => {
    expect(SCOPE_PRECEDENCE).toEqual(["symbol", "strategy", "account", "provider", "global"]);
  });

  it("puts provider below account and above global in the chain", () => {
    const chain = scopeChain(ctx()).map((s) => s.kind);
    expect(chain).toEqual(["symbol", "strategy", "account", "provider", "global"]);
    expect(chain.indexOf("provider")).toBeGreaterThan(chain.indexOf("account"));
    expect(chain.indexOf("provider")).toBeLessThan(chain.indexOf("global"));
  });

  it("keys provider overrides as provider:<id>", () => {
    expect(scopeKey("provider", "fundednext")).toBe("provider:fundednext");
  });
});

describe("where the provider comes from", () => {
  it("is derived from the resolved account when not given", () => {
    expect(providerFor(ctx())).toBe("fundednext");
  });

  it("can be given explicitly, for a provider with no account in hand", () => {
    expect(providerFor({ providerId: "exness" })).toBe("exness");
  });

  it("is null when the account names none", () => {
    const broker = { ...ACCOUNT, providerId: null };
    expect(providerFor({ accountId: broker.id, accounts: [broker] })).toBeNull();
  });

  it("drops the provider step entirely when there is none", () => {
    const broker = { ...ACCOUNT, providerId: null };
    const chain = scopeChain({ accountId: broker.id, accounts: [broker] }).map((s) => s.kind);
    expect(chain).not.toContain("provider");
  });
});

describe("a provider override binds where nothing more specific does", () => {
  it("applies, with provider provenance", () => {
    const r = resolve({ "provider:fundednext": { dailyLossLimit: 150 } });
    expect(r.rules.dailyLossLimit).toBe(150);
    expect(r.provenance.dailyLossLimit.source).toBe("provider");
  });

  it("labels itself by provider id", () => {
    const r = resolve({ "provider:fundednext": { dailyLossLimit: 150 } });
    expect(r.provenance.dailyLossLimit.sourceLabel).toBe("Provider — fundednext");
  });

  it("does not apply to an account of a different provider", () => {
    const other = { ...ACCOUNT, id: "acc-2", providerId: "exness" };
    const r = resolveRules(
      DEFAULTS,
      { "provider:fundednext": { dailyLossLimit: 150 } },
      { accountId: "acc-2", accounts: [other] },
    );
    expect(r.rules.dailyLossLimit).toBe(250);
    expect(r.provenance.dailyLossLimit.source).toBe("global");
  });
});

describe("a provider override never overwrites a more specific decision", () => {
  it("loses to an account override", () => {
    const r = resolve({
      "provider:fundednext": { dailyLossLimit: 150 },
      "account:acc-1": { dailyLossLimit: 100 },
    });
    expect(r.rules.dailyLossLimit).toBe(100);
    expect(r.provenance.dailyLossLimit.source).toBe("account");
  });

  it("loses to a strategy override", () => {
    const r = resolve({
      "provider:fundednext": { maxOpenPositions: 4 },
      "strategy:str-1": { maxOpenPositions: 2 },
    });
    expect(r.rules.maxOpenPositions).toBe(2);
    expect(r.provenance.maxOpenPositions.source).toBe("strategy");
  });

  it("loses to a symbol override", () => {
    const r = resolve({
      "provider:fundednext": { maxSpreadPoints: 40 },
      "symbol:XAUUSD": { maxSpreadPoints: 25 },
    });
    expect(r.rules.maxSpreadPoints).toBe(25);
    expect(r.provenance.maxSpreadPoints.source).toBe("symbol");
  });

  it("loses even when the account override is the looser number", () => {
    // Precedence is about specificity, not about which value is tighter. An
    // operator who widened one account's limit deliberately keeps that.
    const r = resolve({
      "provider:fundednext": { dailyLossLimit: 100 },
      "account:acc-1": { dailyLossLimit: 400 },
    });
    expect(r.rules.dailyLossLimit).toBe(400);
    expect(r.provenance.dailyLossLimit.source).toBe("account");
  });

  it("beats the global override", () => {
    const r = resolve({
      global: { dailyLossLimit: 300 },
      "provider:fundednext": { dailyLossLimit: 150 },
    });
    expect(r.rules.dailyLossLimit).toBe(150);
    expect(r.provenance.dailyLossLimit.source).toBe("provider");
  });

  it("mixes scopes field by field", () => {
    const r = resolve({
      global: { maxSlippagePoints: 20 },
      "provider:fundednext": { dailyLossLimit: 150, maxDrawdownPct: 5 },
      "account:acc-1": { maxDrawdownPct: 6 },
    });
    expect(r.rules.dailyLossLimit).toBe(150);
    expect(r.provenance.dailyLossLimit.source).toBe("provider");
    expect(r.rules.maxDrawdownPct).toBe(6);
    expect(r.provenance.maxDrawdownPct.source).toBe("account");
    expect(r.rules.maxSlippagePoints).toBe(20);
    expect(r.provenance.maxSlippagePoints.source).toBe("global");
  });
});

describe("desks that predate the provider scope are unaffected", () => {
  it("resolves to the shipped defaults with no overrides at all", () => {
    const r = resolve({});
    expect(r.rules).toEqual(DEFAULTS);
    expect(isSafe(r)).toBe(true);
  });

  it("gives the identical result with and without the provider step", () => {
    const overrides: RiskOverrideMap = {
      global: { maxSlippagePoints: 20 },
      "account:acc-1": { dailyLossLimit: 100 },
      "strategy:str-1": { maxOpenPositions: 2 },
      "symbol:XAUUSD": { maxSpreadPoints: 25 },
    };
    const withProvider = resolve(overrides);
    const withoutProvider = resolveRules(DEFAULTS, overrides, {
      ...ctx(),
      accounts: [{ ...ACCOUNT, providerId: null }],
    });
    expect(withProvider.rules).toEqual(withoutProvider.rules);
  });

  it("keeps every existing provenance source working", () => {
    const r = resolve({
      global: { maxSlippagePoints: 20 },
      "account:acc-1": { dailyLossLimit: 100 },
      "strategy:str-1": { maxOpenPositions: 2 },
      "symbol:XAUUSD": { maxSpreadPoints: 25 },
    });
    expect(r.provenance.maxSpreadPoints.source).toBe("symbol");
    expect(r.provenance.maxOpenPositions.source).toBe("strategy");
    expect(r.provenance.dailyLossLimit.source).toBe("account");
    expect(r.provenance.maxSlippagePoints.source).toBe("global");
    expect(r.provenance.riskPerTrade.source).toBe("global");
  });
});

describe("a malformed override is rejected, not quietly used", () => {
  it("does not apply a negative daily loss limit from the provider scope", () => {
    const r = resolve({ "provider:fundednext": { dailyLossLimit: -40 } });
    expect(r.rules.dailyLossLimit).toBe(250);
    expect(isSafe(r)).toBe(false);
  });

  it("names the scope that was rejected and why", () => {
    const r = resolve({ "provider:fundednext": { dailyLossLimit: -40 } });
    expect(r.rejections).toHaveLength(1);
    expect(r.rejections?.[0]).toMatchObject({ scope: "provider", scopeKey: "provider:fundednext" });
    expect(r.rejections?.[0].issues[0].field).toBe("dailyLossLimit");
  });

  it("rejects a malformed account override too", () => {
    const r = resolve({ "account:acc-1": { maxDrawdownPct: 500 } });
    expect(isSafe(r)).toBe(false);
    expect(r.rejections?.[0].scope).toBe("account");
  });

  it("rejects a malformed global override rather than letting it through", () => {
    const r = resolve({ global: { maxOpenPositions: 0 } });
    expect(r.rules.maxOpenPositions).toBe(6);
    expect(isSafe(r)).toBe(false);
  });

  it("discards the whole patch, not only the bad field", () => {
    // A patch that failed validation is not trustworthy in any part. Taking
    // the fields that happened to parse would be picking which half of a
    // damaged record to believe.
    const r = resolve({ "provider:fundednext": { dailyLossLimit: -40, maxSpreadPoints: 10 } });
    expect(r.rules.maxSpreadPoints).toBe(32);
  });

  it("keeps a sound override at another scope working", () => {
    const r = resolve({
      "provider:fundednext": { dailyLossLimit: -40 },
      "account:acc-1": { maxSpreadPoints: 25 },
    });
    expect(r.rules.maxSpreadPoints).toBe(25);
    expect(r.rejections).toHaveLength(1);
    expect(isSafe(r)).toBe(false);
  });

  it("is still safe when every override is sound", () => {
    expect(isSafe(resolve({ "provider:fundednext": { dailyLossLimit: 150 } }))).toBe(true);
  });
});

describe("the override counter", () => {
  it("counts provider-scope fields", () => {
    const overrides = { "provider:fundednext": { dailyLossLimit: 150, maxDrawdownPct: 5 } };
    expect(overrideCount(overrides, "provider", "fundednext")).toBe(2);
    expect(overrideCount(overrides, "provider", "exness")).toBe(0);
  });
});
