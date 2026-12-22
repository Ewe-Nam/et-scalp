import { describe, expect, it } from "vitest";
import {
  ACTIVE_PARAMETERS, APPROVED_PAPER_PARAMETERS as A, graded, PROPOSED_PARAMETERS,
} from "./parameters";

/** The approval itself. A change here is a change to what was approved. */

describe("approved-paper-1", () => {
  it("is what the desk runs, under its own name", () => {
    expect(ACTIVE_PARAMETERS).toBe(A);
    expect(A.version).toBe("approved-paper-1");
    expect(PROPOSED_PARAMETERS.version).toBe("proposed-1");
  });

  it("holds exactly the approved values", () => {
    expect(A).toEqual({
      version: "approved-paper-1",
      atrBars: 14,
      trend: { factor: { "1m": 5, "5m": 3, "15m": 4 }, averageBars: 20 },
      volatility: { baselineBars: 50, min: 0.5, max: 2 },
      momentumPullback: {
        lookbackBars: 20,
        minLegAtr: { selective: 4, permissive: 2 },
        minRetrace: 0.2,
        maxRetrace: { selective: 0.382, permissive: 0.618 },
      },
      meanReversion: { averageBars: 20, minDeviations: { selective: 2.5, permissive: 1.5 } },
      breakout: {
        rangeBars: 20,
        minExpansion: { selective: 2, permissive: 1.2 },
        retestBars: 5,
        retestAtr: 0.25,
      },
    });
  });

  it("changes nothing but the name from what was proposed", () => {
    expect({ ...A, version: "" }).toEqual({ ...PROPOSED_PARAMETERS, version: "" });
  });

  it("interpolates in a straight line at 1, 3, 5, 7 and 10", () => {
    const at = (g: { selective: number; permissive: number }) =>
      [1, 3, 5, 7, 10].map((s) => Number(graded(g, s).toFixed(4)));
    expect(at(A.momentumPullback.minLegAtr)).toEqual([4, 3.5556, 3.1111, 2.6667, 2]);
    expect(at(A.momentumPullback.maxRetrace)).toEqual([0.382, 0.4344, 0.4869, 0.5393, 0.618]);
    expect(at(A.meanReversion.minDeviations)).toEqual([2.5, 2.2778, 2.0556, 1.8333, 1.5]);
    expect(at(A.breakout.minExpansion)).toEqual([2, 1.8222, 1.6444, 1.4667, 1.2]);
  });
});
