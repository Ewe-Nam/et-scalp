import { describe, expect, it } from "vitest";
import { validateProposal } from "./proposal";
import { MAX_TAKE_PROFITS, PROPOSAL_MAX_TTL_MS, type ProposalValidation } from "./types";

const NOW = 1_765_000_000_000;

/** A proposal that passes, so each test can break exactly one thing. */
function good(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    proposalId: "prop-01HQ8Z7Y4N",
    deskId: "operator-1",
    symbol: "XAUUSD",
    direction: "long",
    entryType: "limit",
    entryPrice: 4100,
    stopLoss: 4085,
    takeProfits: [4120, 4140],
    strategyId: "breakout-v1",
    regime: "trending",
    setupScore: 0.62,
    createdAt: NOW - 1_000,
    expiresAt: NOW + 60_000,
    ...overrides,
  };
}

function rejected(result: ProposalValidation) {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected a rejection");
  return result;
}

describe("validateProposal", () => {
  it("accepts a well-formed proposal", () => {
    const result = validateProposal(good(), NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.proposal.symbol).toBe("XAUUSD");
    expect(result.proposal.takeProfits).toEqual([4120, 4140]);
  });

  it("returns only known fields, so an unexpected one cannot ride along", () => {
    const result = validateProposal(good({ lots: 99, execute: true }), NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.proposal).not.toHaveProperty("lots");
    expect(result.proposal).not.toHaveProperty("execute");
  });

  it.each([
    ["null", null],
    ["a string", "proposal"],
    ["a number", 7],
    ["an array", [good()]],
    ["undefined", undefined],
  ])("refuses %s", (_label, input) => {
    expect(rejected(validateProposal(input, NOW)).reason).toBe("not-an-object");
  });

  it.each([
    "proposalId",
    "deskId",
    "symbol",
    "direction",
    "entryType",
    "entryPrice",
    "stopLoss",
    "takeProfits",
    "strategyId",
    "regime",
    "setupScore",
    "createdAt",
    "expiresAt",
  ])("refuses a proposal missing %s", (field) => {
    const body = good();
    delete body[field];
    const result = rejected(validateProposal(body, NOW));
    expect(result.reason).toBe("missing-field");
    expect(result.field).toBe(field);
  });

  /* ------------------------------------------------------- numbers */

  it.each([
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
  ])("refuses a %s stop loss", (_label, value) => {
    // Each of these passes `typeof x === "number"` and each does something
    // quietly wrong downstream: a NaN stop never triggers at all.
    expect(rejected(validateProposal(good({ stopLoss: value }), NOW)).reason).toBe("not-finite");
  });

  it.each([
    ["zero", 0],
    ["negative", -4085],
    ["absurd", 1e12],
  ])("refuses a %s stop loss", (_label, value) => {
    expect(rejected(validateProposal(good({ stopLoss: value }), NOW)).reason).toBe("out-of-range");
  });

  it("refuses a numeric string where a number is required", () => {
    expect(rejected(validateProposal(good({ stopLoss: "4085" }), NOW)).reason).toBe("wrong-type");
  });

  it("refuses NaN inside the take-profit ladder", () => {
    const result = rejected(validateProposal(good({ takeProfits: [4120, Number.NaN] }), NOW));
    expect(result.reason).toBe("not-finite");
    expect(result.field).toBe("takeProfits[1]");
  });

  it("accepts an empty ladder but not a missing one", () => {
    expect(validateProposal(good({ takeProfits: [] }), NOW).ok).toBe(true);
    expect(rejected(validateProposal(good({ takeProfits: null }), NOW)).reason).toBe("wrong-type");
  });

  it("refuses an over-long ladder", () => {
    const many = Array.from({ length: MAX_TAKE_PROFITS + 1 }, (_, i) => 4120 + i);
    expect(rejected(validateProposal(good({ takeProfits: many }), NOW)).reason).toBe(
      "too-many-take-profits",
    );
  });

  it.each([
    ["below zero", -0.1],
    ["above one", 1.1],
  ])("refuses a setup score %s", (_label, value) => {
    expect(rejected(validateProposal(good({ setupScore: value }), NOW)).reason).toBe(
      "out-of-range",
    );
  });

  it("accepts the ends of the setup score range", () => {
    expect(validateProposal(good({ setupScore: 0 }), NOW).ok).toBe(true);
    expect(validateProposal(good({ setupScore: 1 }), NOW).ok).toBe(true);
  });

  /* ----------------------------------------------------- identity */

  it.each([
    ["too short", "abc"],
    ["too long", "a".repeat(65)],
    ["a space", "prop 01"],
    ["traversal", "../../etc"],
    ["not a string", 12345],
  ])("refuses a proposal id that is %s", (_label, value) => {
    expect(rejected(validateProposal(good({ proposalId: value }), NOW)).reason).toBe(
      "malformed-id",
    );
  });

  it.each([
    ["invented", "DOGEUSD"],
    ["lower case", "xauusd"],
    ["a broker suffix", "XAUUSDm"],
    ["empty", ""],
    ["not a string", 7],
  ])("refuses a symbol that is %s", (_label, value) => {
    // Checked against the desk's own table rather than a pattern: a symbol the
    // desk cannot price is one it could never act on.
    expect(rejected(validateProposal(good({ symbol: value }), NOW)).reason).toBe("unknown-symbol");
  });

  it("refuses a prototype-pollution probe as an unknown symbol", () => {
    // `Object.hasOwn` rather than `in`, so inherited keys are not symbols.
    expect(rejected(validateProposal(good({ symbol: "constructor" }), NOW)).reason).toBe(
      "unknown-symbol",
    );
    expect(rejected(validateProposal(good({ symbol: "__proto__" }), NOW)).reason).toBe(
      "unknown-symbol",
    );
  });

  it.each([
    ["sideways", "sideways"],
    ["empty", ""],
    ["not a string", 1],
  ])("refuses a direction of %s", (_label, value) => {
    expect(rejected(validateProposal(good({ direction: value }), NOW)).reason).toBe("wrong-type");
  });

  /* --------------------------------------------------- entry rules */

  it("accepts a market entry with a null price", () => {
    const result = validateProposal(
      good({ entryType: "market", entryPrice: null, stopLoss: 4085 }),
      NOW,
    );
    expect(result.ok).toBe(true);
  });

  it("refuses a market entry that carries a price anyway", () => {
    expect(
      rejected(validateProposal(good({ entryType: "market", entryPrice: 4100 }), NOW)).reason,
    ).toBe("wrong-type");
  });

  it("refuses a limit entry with no price", () => {
    expect(
      rejected(validateProposal(good({ entryType: "limit", entryPrice: null }), NOW)).reason,
    ).toBe("wrong-type");
  });

  it("refuses a long whose stop sits above its entry", () => {
    // The sign error that arrives wearing valid credentials: an instruction to
    // close at a profit and run the loss unbounded.
    const result = rejected(
      validateProposal(good({ direction: "long", entryPrice: 4100, stopLoss: 4120 }), NOW),
    );
    expect(result.reason).toBe("stop-on-wrong-side");
  });

  it("refuses a short whose stop sits below its entry", () => {
    const result = rejected(
      validateProposal(
        good({ direction: "short", entryPrice: 4100, stopLoss: 4085, takeProfits: [4060] }),
        NOW,
      ),
    );
    expect(result.reason).toBe("stop-on-wrong-side");
  });

  it("accepts a correctly-sided short", () => {
    const result = validateProposal(
      good({ direction: "short", entryPrice: 4100, stopLoss: 4115, takeProfits: [4080] }),
      NOW,
    );
    expect(result.ok).toBe(true);
  });

  it("refuses a stop exactly at the entry", () => {
    expect(
      rejected(validateProposal(good({ entryPrice: 4100, stopLoss: 4100 }), NOW)).reason,
    ).toBe("stop-on-wrong-side");
  });

  it("does not check the stop side on a market entry, and says why in the docs", () => {
    // There is no entry price to compare against yet. The desk checks it
    // against the fill when it acts, which is Master 03.
    const result = validateProposal(
      good({ entryType: "market", entryPrice: null, direction: "long", stopLoss: 9999 }),
      NOW,
    );
    expect(result.ok).toBe(true);
  });

  /* --------------------------------------------------------- time */

  it("refuses a proposal that expired before it arrived", () => {
    const result = rejected(
      validateProposal(good({ createdAt: NOW - 90_000, expiresAt: NOW - 30_000 }), NOW),
    );
    expect(result.reason).toBe("expired");
  });

  it("refuses a proposal expiring exactly now", () => {
    expect(
      rejected(validateProposal(good({ createdAt: NOW - 1000, expiresAt: NOW }), NOW)).reason,
    ).toBe("expired");
  });

  it("refuses an expiry before its own creation", () => {
    expect(
      rejected(validateProposal(good({ createdAt: NOW, expiresAt: NOW - 1 }), NOW)).reason,
    ).toBe("out-of-range");
  });

  it("refuses a proposal that would live too long", () => {
    const result = rejected(
      validateProposal(
        good({ createdAt: NOW, expiresAt: NOW + PROPOSAL_MAX_TTL_MS + 1 }),
        NOW,
      ),
    );
    expect(result.reason).toBe("expiry-too-distant");
  });

  it.each([
    ["a float", 1_765_000_000_000.5],
    ["negative", -1],
    ["zero", 0],
    ["NaN", Number.NaN],
    ["a string", "1765000000000"],
    ["beyond safe integers", 1e300],
  ])("refuses a createdAt that is %s", (_label, value) => {
    expect(rejected(validateProposal(good({ createdAt: value }), NOW)).reason).toBe("not-finite");
  });
});
