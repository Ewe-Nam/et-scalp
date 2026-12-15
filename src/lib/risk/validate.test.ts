import { describe, expect, it } from "vitest";
import { errorsOf, validateOverride } from "./validate";
import type { RiskRuleSet } from "../types";

/**
 * Override validation, pinned.
 *
 * `validateRules` judges a complete rule set and may warn. This judges a
 * fragment and only ever errors, because the caller needs a yes or no: an
 * override that cannot be trusted must not replace the value underneath it.
 *
 * The distinction these tests protect is between *unusual* and *untrustworthy*.
 * A tight daily loss limit is the operator's business. A daily loss limit of
 * NaN is a damaged record, and the two must not produce the same outcome.
 */

const ok = (patch: Partial<RiskRuleSet>) => expect(validateOverride(patch)).toEqual([]);
const bad = (patch: unknown, field?: string) => {
  const issues = validateOverride(patch);
  expect(issues.length).toBeGreaterThan(0);
  expect(errorsOf(issues).length).toBe(issues.length);
  if (field) expect(issues.some((i) => i.field === field)).toBe(true);
};

describe("an empty or absent patch", () => {
  it("accepts an empty patch", () => ok({}));

  it("ignores a field explicitly set to undefined", () => {
    ok({ dailyLossLimit: undefined } as Partial<RiskRuleSet>);
  });

  it("rejects something that is not an object", () => {
    bad(null, "scope");
    bad(42, "scope");
    bad("250", "scope");
    bad([], "scope");
  });
});

describe("numeric fields are checked against their own bounds", () => {
  it("accepts sound values", () => {
    ok({ dailyLossLimit: 150 });
    ok({ maxDrawdownPct: 5 });
    ok({ maxOpenPositions: 1 });
    ok({ maxSlippagePoints: 0 });
    ok({ takeProfitPips: 0 });
  });

  it("rejects a daily loss limit of zero or below", () => {
    bad({ dailyLossLimit: 0 }, "dailyLossLimit");
    bad({ dailyLossLimit: -40 }, "dailyLossLimit");
  });

  it("rejects a drawdown percentage outside 0–100", () => {
    bad({ maxDrawdownPct: 0 }, "maxDrawdownPct");
    bad({ maxDrawdownPct: 500 }, "maxDrawdownPct");
  });

  it("rejects counts below one", () => {
    bad({ maxOpenPositions: 0 }, "maxOpenPositions");
    bad({ positionsPerSetup: 0 }, "positionsPerSetup");
    bad({ maxOpenSetups: 0 }, "maxOpenSetups");
    bad({ maxConsecutiveLosses: 0 }, "maxConsecutiveLosses");
    bad({ maxTradesPerHour: 0 }, "maxTradesPerHour");
    bad({ maxOrdersPerMinute: 0 }, "maxOrdersPerMinute");
  });

  it("rejects negative distances", () => {
    bad({ maxSlippagePoints: -1 }, "maxSlippagePoints");
    bad({ minHoldingSeconds: -1 }, "minHoldingSeconds");
    bad({ baseLotSize: -0.1 }, "baseLotSize");
  });

  it("rejects a stop loss of zero — running without one is never permitted", () => {
    bad({ stopLossPips: 0 }, "stopLossPips");
  });

  it("rejects exposure percentages above 100", () => {
    bad({ maxAccountExposurePct: 101 }, "maxAccountExposurePct");
    bad({ maxConcurrentExposurePct: 101 }, "maxConcurrentExposurePct");
  });

  it("rejects values that are not finite numbers", () => {
    bad({ dailyLossLimit: NaN }, "dailyLossLimit");
    bad({ dailyLossLimit: Infinity }, "dailyLossLimit");
    bad({ dailyLossLimit: "250" as unknown as number }, "dailyLossLimit");
    bad({ dailyLossLimit: null as unknown as number }, "dailyLossLimit");
  });
});

describe("non-numeric fields", () => {
  it("accepts a known sizing mode and rejects an unknown one", () => {
    ok({ sizingMode: "percent-risk" });
    bad({ sizingMode: "martingale" as unknown as RiskRuleSet["sizingMode"] }, "sizingMode");
  });

  it("checks lockInProfit is a boolean", () => {
    ok({ lockInProfit: false });
    bad({ lockInProfit: "yes" as unknown as boolean }, "lockInProfit");
  });

  it("checks the break-even and trailing shapes", () => {
    ok({ breakEven: { enabled: false, triggerPips: 0, offsetPips: 0 } });
    bad({ breakEven: null as unknown as RiskRuleSet["breakEven"] }, "breakEven");
    bad({ trailing: { startPips: 1 } as unknown as RiskRuleSet["trailing"] }, "trailing");
  });

  it("checks partials", () => {
    ok({ partials: [] });
    ok({ partials: [{ id: "tp-1", label: "TP1", distancePips: 25, closePercent: 50 }] });
    bad({ partials: "none" as unknown as RiskRuleSet["partials"] }, "partials");
    bad(
      {
        partials: [
          { id: "a", label: "a", distancePips: 1, closePercent: 60 },
          { id: "b", label: "b", distancePips: 2, closePercent: 60 },
        ],
      },
      "partials",
    );
  });

  it("rejects a field that is not part of a rule set", () => {
    bad({ dailyLossLimitt: 150 } as unknown as Partial<RiskRuleSet>, "scope");
  });
});

describe("it reports every problem, not only the first", () => {
  it("returns one issue per bad field", () => {
    const issues = validateOverride({ dailyLossLimit: -1, maxDrawdownPct: 500 });
    expect(issues).toHaveLength(2);
  });
});
