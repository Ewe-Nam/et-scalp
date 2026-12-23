import { expect, it } from "vitest";
import { ACTIVE_PARAMETERS, APPROVED_PAPER_PARAMETERS } from "./parameters";

/** The approval itself. A change here is a change to what was approved. */
it("the desk runs exactly the approved values, under their own name", () => {
  expect(ACTIVE_PARAMETERS).toBe(APPROVED_PAPER_PARAMETERS);
  expect(APPROVED_PAPER_PARAMETERS).toEqual({
    version: "approved-paper-1",
    atrBars: 14,
    trend: { factor: { "1m": 5, "5m": 3, "15m": 4 }, averageBars: 20 },
    volatility: { baselineBars: 50, min: 0.5, max: 2 },
  });
});
