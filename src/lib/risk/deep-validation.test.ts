import { describe, expect, it } from "vitest";
import { validateOverride } from "./validate";
import { isSafe, resolveRules } from "./resolve";
import type { BrokerAccount, RiskOverrideMap, RiskRuleSet, StrategyProfile } from "../types";

/**
 * Nested values, validated all the way down.
 *
 * Phase A1 checked that `breakEven` and `trailing` were objects carrying a
 * boolean `enabled`, and that `partials` summed to no more than 100. That was
 * the lid, not the box. It admitted `{ enabled: true, triggerPips: NaN }` — a
 * rule the desk would act on and no arithmetic could satisfy — and a partial
 * level with no id, no label and a negative distance, as long as the
 * percentages happened to add up.
 *
 * The second half of this file is the part that matters more. Validating a
 * field is only useful if the rest of the override is refused along with it:
 * a scope that contains one bad value must contribute nothing at all, the
 * next valid scope down must still apply, and `isSafe()` must say so.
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
  accountId: "12345678",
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

const resolve = (overrides: RiskOverrideMap) =>
  resolveRules(DEFAULTS, overrides, {
    accountId: ACCOUNT.id,
    strategyId: STRATEGY.id,
    symbol: "XAUUSD",
    accounts: [ACCOUNT],
    strategies: [STRATEGY],
  });

const rejects = (patch: unknown, field?: string) => {
  const issues = validateOverride(patch);
  expect(issues.length).toBeGreaterThan(0);
  if (field) expect(issues.some((i) => i.field === field)).toBe(true);
};

const accepts = (patch: Partial<RiskRuleSet>) => expect(validateOverride(patch)).toEqual([]);

/* --------------------------------------------------------------- break-even */

describe("break-even is validated field by field", () => {
  it("accepts a complete, sound rule", () => {
    accepts({ breakEven: { enabled: true, triggerPips: 20, offsetPips: 2 } });
    accepts({ breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 } });
  });

  it("rejects a missing trigger", () => {
    rejects({ breakEven: { enabled: true, offsetPips: 2 } }, "breakEven");
  });

  it("rejects a missing offset", () => {
    rejects({ breakEven: { enabled: true, triggerPips: 20 } }, "breakEven");
  });

  it("rejects a missing enabled flag", () => {
    rejects({ breakEven: { triggerPips: 20, offsetPips: 2 } }, "breakEven");
  });

  it("rejects a non-boolean enabled flag", () => {
    rejects({ breakEven: { enabled: "yes", triggerPips: 20, offsetPips: 2 } }, "breakEven");
  });

  it("rejects non-numeric distances", () => {
    rejects({ breakEven: { enabled: true, triggerPips: "20", offsetPips: 2 } }, "breakEven");
    rejects({ breakEven: { enabled: true, triggerPips: null, offsetPips: 2 } }, "breakEven");
  });

  it("rejects non-finite distances", () => {
    rejects({ breakEven: { enabled: true, triggerPips: NaN, offsetPips: 2 } }, "breakEven");
    rejects({ breakEven: { enabled: true, triggerPips: Infinity, offsetPips: 2 } }, "breakEven");
    rejects({ breakEven: { enabled: true, triggerPips: 20, offsetPips: -Infinity } }, "breakEven");
  });

  it("rejects negative distances", () => {
    rejects({ breakEven: { enabled: true, triggerPips: -1, offsetPips: 2 } }, "breakEven");
    rejects({ breakEven: { enabled: true, triggerPips: 20, offsetPips: -5 } }, "breakEven");
  });

  it("validates a disabled rule just as strictly", () => {
    // A disabled rule carrying damaged numbers is still damaged, and it goes
    // live the moment somebody toggles it.
    rejects({ breakEven: { enabled: false, triggerPips: NaN, offsetPips: 0 } }, "breakEven");
  });

  it("rejects unrecognised nested fields", () => {
    rejects(
      { breakEven: { enabled: true, triggerPips: 20, offsetPips: 2, sneaky: 1 } },
      "breakEven",
    );
  });

  it("rejects an array dressed as a rule", () => {
    rejects({ breakEven: [] }, "breakEven");
    rejects({ breakEven: null }, "breakEven");
  });
});

/* ------------------------------------------------------------ trailing stop */

describe("trailing stop is validated field by field", () => {
  it("accepts a complete, sound rule", () => {
    accepts({ trailing: { enabled: true, startPips: 35, distancePips: 18 } });
    accepts({ trailing: { enabled: false, startPips: 0, distancePips: 0 } });
  });

  it("rejects missing fields", () => {
    rejects({ trailing: { enabled: true, startPips: 35 } }, "trailing");
    rejects({ trailing: { enabled: true, distancePips: 18 } }, "trailing");
    rejects({ trailing: { startPips: 35, distancePips: 18 } }, "trailing");
  });

  it("rejects non-numeric and non-finite distances", () => {
    rejects({ trailing: { enabled: true, startPips: "35", distancePips: 18 } }, "trailing");
    rejects({ trailing: { enabled: true, startPips: 35, distancePips: NaN } }, "trailing");
    rejects({ trailing: { enabled: true, startPips: Infinity, distancePips: 18 } }, "trailing");
  });

  it("rejects negative distances", () => {
    rejects({ trailing: { enabled: true, startPips: -1, distancePips: 18 } }, "trailing");
    rejects({ trailing: { enabled: true, startPips: 35, distancePips: -18 } }, "trailing");
  });
});

/* ------------------------------------------------------------ partial exits */

describe("every partial level is validated individually", () => {
  const level = (over: Record<string, unknown> = {}) => ({
    id: "tp-1",
    label: "TP1",
    distancePips: 25,
    closePercent: 40,
    ...over,
  });

  it("accepts sound levels", () => {
    accepts({ partials: [level(), level({ id: "tp-2", label: "TP2", distancePips: 45 })] });
  });

  it("rejects a level that is not an object", () => {
    rejects({ partials: [null] }, "partials");
    rejects({ partials: ["TP1"] }, "partials");
    rejects({ partials: [[]] }, "partials");
  });

  it("rejects a missing or empty id", () => {
    rejects({ partials: [level({ id: undefined })] }, "partials");
    rejects({ partials: [level({ id: "" })] }, "partials");
    rejects({ partials: [level({ id: "   " })] }, "partials");
    rejects({ partials: [level({ id: 1 })] }, "partials");
  });

  it("rejects unrecognised fields on a level", () => {
    // Correction D. `breakEven` and `trailing` already refused unknown
    // fields; partial levels did not. A level carrying `closePct` beside a
    // correct `closePercent` is a typo that would otherwise apply silently at
    // the wrong size.
    rejects({ partials: [level({ closePct: 40 })] }, "partials");
    rejects({ partials: [level({ unexpected: true })] }, "partials");
  });

  it("names the unrecognised field so the typo is findable", () => {
    const issues = validateOverride({ partials: [level({ closePct: 40 })] });
    expect(issues.some((i) => i.message.includes("closePct"))).toBe(true);
  });

  it("rejects an unrecognised field even when every known field is sound", () => {
    const issues = validateOverride({ partials: [level({ extra: "harmless" })] });
    expect(issues).toHaveLength(1);
    expect(issues[0].field).toBe("partials");
  });

  it("rejects negative infinity as well as positive", () => {
    rejects({ partials: [level({ distancePips: -Infinity })] }, "partials");
    rejects({ partials: [level({ closePercent: -Infinity })] }, "partials");
    rejects({ partials: [level({ closePercent: Infinity })] }, "partials");
  });

  it("rejects a repeated id", () => {
    rejects({ partials: [level(), level({ distancePips: 45 })] }, "partials");
  });

  it("rejects a missing or empty label", () => {
    rejects({ partials: [level({ label: undefined })] }, "partials");
    rejects({ partials: [level({ label: "" })] }, "partials");
    rejects({ partials: [level({ label: 5 })] }, "partials");
  });

  it("rejects a non-finite or non-numeric distance", () => {
    rejects({ partials: [level({ distancePips: NaN })] }, "partials");
    rejects({ partials: [level({ distancePips: "25" })] }, "partials");
    rejects({ partials: [level({ distancePips: Infinity })] }, "partials");
  });

  it("rejects a zero or negative distance", () => {
    rejects({ partials: [level({ distancePips: 0 })] }, "partials");
    rejects({ partials: [level({ distancePips: -25 })] }, "partials");
  });

  it("rejects percentages outside bounds", () => {
    rejects({ partials: [level({ closePercent: 0 })] }, "partials");
    rejects({ partials: [level({ closePercent: -10 })] }, "partials");
    rejects({ partials: [level({ closePercent: 101 })] }, "partials");
    rejects({ partials: [level({ closePercent: NaN })] }, "partials");
  });

  it("rejects an aggregate above 100%", () => {
    rejects(
      {
        partials: [
          level({ closePercent: 60 }),
          level({ id: "tp-2", label: "TP2", distancePips: 45, closePercent: 60 }),
        ],
      },
      "partials",
    );
  });

  it("rejects more than five levels", () => {
    rejects(
      {
        partials: Array.from({ length: 6 }, (_, i) =>
          level({ id: `tp-${i}`, label: `TP${i}`, distancePips: i + 1, closePercent: 1 }),
        ),
      },
      "partials",
    );
  });

  it("catches a malformed level even when the aggregate is fine", () => {
    // The A1 validator's exact blind spot: percentages add to 80, so the only
    // check it ran passed, while the level itself had no id and a negative
    // distance.
    const issues = validateOverride({
      partials: [
        level({ closePercent: 40 }),
        { id: "", label: "", distancePips: -5, closePercent: 40 },
      ],
    });
    expect(issues.length).toBeGreaterThan(0);
  });

  it("reports each bad level separately", () => {
    const issues = validateOverride({
      partials: [level({ distancePips: -1 }), { id: "tp-2", label: "", distancePips: 2, closePercent: 10 }],
    });
    expect(issues.length).toBeGreaterThanOrEqual(2);
  });
});

/* ------------------------------------------------------- scope consequences */

describe("one bad nested value invalidates the whole scope", () => {
  it("discards every field of the affected override", () => {
    const r = resolve({
      "account:acc-1": {
        dailyLossLimit: 100,
        maxSpreadPoints: 25,
        breakEven: { enabled: true, triggerPips: NaN, offsetPips: 2 },
      },
    });
    // None of the three applied, including the two that were sound.
    expect(r.rules.dailyLossLimit).toBe(250);
    expect(r.rules.maxSpreadPoints).toBe(32);
    expect(r.rules.breakEven).toEqual(DEFAULTS.breakEven);
  });

  it("marks the resolution unsafe", () => {
    const r = resolve({
      "account:acc-1": { trailing: { enabled: true, startPips: -1, distancePips: 18 } },
    });
    expect(isSafe(r)).toBe(false);
    expect(r.rejections?.[0]).toMatchObject({ scope: "account", scopeKey: "account:acc-1" });
  });

  it("does not silently convert a malformed value to a default", () => {
    const r = resolve({
      "account:acc-1": { partials: [{ id: "", label: "", distancePips: -1, closePercent: 50 }] },
    });
    expect(r.rules.partials).toEqual(DEFAULTS.partials);
    expect(isSafe(r)).toBe(false);
  });
});

describe("an unrecognised partial field invalidates its whole scope", () => {
  it("discards every other field of that override", () => {
    const r = resolve({
      "account:acc-1": {
        dailyLossLimit: 100,
        partials: [
          { id: "tp-1", label: "TP1", distancePips: 25, closePercent: 40, closePct: 40 },
        ],
      } as unknown as Partial<RiskRuleSet>,
    });
    expect(r.rules.dailyLossLimit).toBe(250);
    expect(r.rules.partials).toEqual(DEFAULTS.partials);
    expect(isSafe(r)).toBe(false);
  });

  it("falls through to a sound lower-priority scope", () => {
    const r = resolve({
      "symbol:XAUUSD": {
        maxSpreadPoints: 25,
        partials: [{ id: "tp-1", label: "TP1", distancePips: 25, closePercent: 40, oops: 1 }],
      } as unknown as Partial<RiskRuleSet>,
      "account:acc-1": { maxSpreadPoints: 28 },
    });
    expect(r.rules.maxSpreadPoints).toBe(28);
    expect(r.provenance.maxSpreadPoints.source).toBe("account");
    expect(r.rejections?.[0]).toMatchObject({ scope: "symbol" });
    expect(isSafe(r)).toBe(false);
  });
});

describe("the next valid scope down still applies", () => {
  it("falls through to a sound provider override", () => {
    const r = resolve({
      "account:acc-1": {
        dailyLossLimit: 100,
        breakEven: { enabled: true, triggerPips: NaN, offsetPips: 2 },
      },
      "provider:fundednext": { dailyLossLimit: 150 },
    });
    expect(r.rules.dailyLossLimit).toBe(150);
    expect(r.provenance.dailyLossLimit.source).toBe("provider");
    expect(isSafe(r)).toBe(false);
  });

  it("keeps a sound strategy override above a rejected account one", () => {
    const r = resolve({
      "strategy:str-1": { maxOpenPositions: 2 },
      "account:acc-1": {
        maxOpenPositions: 4,
        trailing: { enabled: "no" },
      } as unknown as Partial<RiskRuleSet>,
    });
    expect(r.rules.maxOpenPositions).toBe(2);
    expect(r.provenance.maxOpenPositions.source).toBe("strategy");
  });

  it("rejects several scopes independently", () => {
    const r = resolve({
      "symbol:XAUUSD": {
        maxSpreadPoints: 25,
        partials: [{ id: "x" }],
      } as unknown as Partial<RiskRuleSet>,
      "account:acc-1": { maxSpreadPoints: 28, breakEven: { enabled: true, triggerPips: -1, offsetPips: 0 } },
      "provider:fundednext": { maxSpreadPoints: 30 },
    });
    expect(r.rejections).toHaveLength(2);
    expect(r.rules.maxSpreadPoints).toBe(30);
    expect(r.provenance.maxSpreadPoints.source).toBe("provider");
  });

  it("falls all the way to the shipped default when every override is rejected", () => {
    const r = resolve({
      "account:acc-1": {
        dailyLossLimit: 100,
        breakEven: { enabled: 1 },
      } as unknown as Partial<RiskRuleSet>,
      "provider:fundednext": { dailyLossLimit: 150, trailing: { enabled: true, startPips: NaN, distancePips: 1 } },
      global: { dailyLossLimit: 300, partials: [{ id: "", label: "", distancePips: 1, closePercent: 1 }] },
    });
    expect(r.rules.dailyLossLimit).toBe(250);
    expect(r.provenance.dailyLossLimit.source).toBe("global");
    expect(r.rejections).toHaveLength(3);
    expect(isSafe(r)).toBe(false);
  });
});

describe("sound overrides are untouched by the deeper checking", () => {
  it("still applies nested rules through the precedence chain", () => {
    const r = resolve({
      "provider:fundednext": { breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 } },
      "account:acc-1": { trailing: { enabled: true, startPips: 10, distancePips: 5 } },
    });
    expect(r.rules.breakEven).toEqual({ enabled: false, triggerPips: 0, offsetPips: 0 });
    expect(r.provenance.breakEven.source).toBe("provider");
    expect(r.rules.trailing).toEqual({ enabled: true, startPips: 10, distancePips: 5 });
    expect(r.provenance.trailing.source).toBe("account");
    expect(isSafe(r)).toBe(true);
  });

  it("applies a sound partials override", () => {
    const partials = [
      { id: "tp-1", label: "TP1", distancePips: 25, closePercent: 40 },
      { id: "tp-2", label: "TP2", distancePips: 45, closePercent: 35 },
    ];
    const r = resolve({ "account:acc-1": { partials } });
    expect(r.rules.partials).toEqual(partials);
    expect(isSafe(r)).toBe(true);
  });

  it("keeps the full precedence order working", () => {
    const r = resolve({
      global: { maxSlippagePoints: 20 },
      "provider:fundednext": { dailyLossLimit: 150, maxDrawdownPct: 5 },
      "account:acc-1": { maxDrawdownPct: 6 },
      "strategy:str-1": { maxOpenPositions: 2 },
      "symbol:XAUUSD": { maxSpreadPoints: 25 },
    });
    expect(r.rules.maxSpreadPoints).toBe(25);
    expect(r.rules.maxOpenPositions).toBe(2);
    expect(r.rules.maxDrawdownPct).toBe(6);
    expect(r.rules.dailyLossLimit).toBe(150);
    expect(r.rules.maxSlippagePoints).toBe(20);
    expect(isSafe(r)).toBe(true);
  });

  it("leaves a desk with no overrides exactly as it was", () => {
    const r = resolve({});
    expect(r.rules).toEqual(DEFAULTS);
    expect(isSafe(r)).toBe(true);
  });
});

describe("mixed malformed and valid fields in one scope", () => {
  it("rejects a scope mixing a sound number with a damaged nested rule", () => {
    const issues = validateOverride({
      dailyLossLimit: 150,
      breakEven: { enabled: true, triggerPips: -1, offsetPips: 2 },
    });
    expect(issues.some((i) => i.field === "breakEven")).toBe(true);
    expect(issues.some((i) => i.field === "dailyLossLimit")).toBe(false);
  });

  it("rejects a scope where two different nested rules are damaged", () => {
    const issues = validateOverride({
      breakEven: { enabled: true, triggerPips: NaN, offsetPips: 2 },
      trailing: { enabled: true, startPips: 10, distancePips: -1 },
    });
    expect(issues.some((i) => i.field === "breakEven")).toBe(true);
    expect(issues.some((i) => i.field === "trailing")).toBe(true);
  });

  it("still discards the sound fields of that scope at resolution", () => {
    const r = resolve({
      "account:acc-1": {
        dailyLossLimit: 150,
        breakEven: { enabled: true, triggerPips: -1, offsetPips: 2 },
      },
    });
    expect(r.rules.dailyLossLimit).toBe(250);
    expect(isSafe(r)).toBe(false);
  });
});
