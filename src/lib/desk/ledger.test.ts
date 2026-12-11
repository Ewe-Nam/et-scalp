import { describe, expect, it } from "vitest";
import {
  LEDGER_PREFIX,
  LEDGER_RETENTION_MS,
  classifyClaim,
  expiredLedgerKeys,
  fingerprint,
  ledgerKey,
  type LedgerEntry,
} from "./ledger";
import type { Proposal, ProposalRecord } from "../engine/types";

/**
 * Idempotency, which is a reliability property and a safety one at once.
 *
 * The failure this guards against is not abstract. A lost response, a retry,
 * two agents started by mistake, a Durable Object evicted mid-flight — each of
 * them ends with the same proposal arriving twice, and the wrong answer opens
 * a second paper position against limits that were sized for one.
 */

const NOW = Date.UTC(2026, 0, 2, 12, 0, 0);

function proposal(over: Partial<Proposal> = {}): Proposal {
  return {
    proposalId: "prop-1",
    deskId: "desk-1",
    symbol: "XAUUSD",
    direction: "long",
    entryType: "market",
    entryPrice: null,
    stopLoss: 3700,
    takeProfits: [3800],
    strategyId: "alpha",
    regime: "trend",
    setupScore: 0.8,
    createdAt: NOW,
    expiresAt: NOW + 60_000,
    ...over,
  };
}

const record = (id: string): ProposalRecord => ({
  proposalId: id,
  symbol: "XAUUSD",
  direction: "long",
  entryType: "market",
  strategyId: "alpha",
  regime: "trend",
  setupScore: 0.8,
  createdAt: NOW,
  expiresAt: NOW + 60_000,
  receivedAt: NOW,
  outcome: { kind: "accepted", positionIds: ["pos-1"], entryPrice: 3750, entrySource: "sim-mid" },
});

const entry = (fp: string, decidedAt = NOW): LedgerEntry => ({
  fingerprint: fp,
  record: record("prop-1"),
  decidedAt,
});

/* ------------------------------------------------------- fingerprint */

describe("the proposal fingerprint", () => {
  it("is stable across identical proposals", async () => {
    expect(await fingerprint(proposal())).toBe(await fingerprint(proposal()));
  });

  it("ignores the proposal id, because the id is the key", async () => {
    // Including it would make every fingerprint unique and the conflict check
    // would never fire.
    expect(await fingerprint(proposal({ proposalId: "a" }))).toBe(
      await fingerprint(proposal({ proposalId: "b" })),
    );
  });

  it.each([
    ["symbol", { symbol: "EURUSD" }],
    ["direction", { direction: "short" as const }],
    ["entry type", { entryType: "limit" as const }],
    ["entry price", { entryPrice: 3740 }],
    ["stop", { stopLoss: 3690 }],
    ["targets", { takeProfits: [3900] }],
    ["desk", { deskId: "desk-2" }],
    ["strategy", { strategyId: "beta" }],
    ["regime", { regime: "range" }],
    ["score", { setupScore: 0.4 }],
    ["creation time", { createdAt: NOW + 1 }],
    ["expiry", { expiresAt: NOW + 120_000 }],
  ])("changes when the %s changes", async (_label, over) => {
    expect(await fingerprint(proposal(over))).not.toBe(await fingerprint(proposal()));
  });

  it("does not depend on the order the object was built in", async () => {
    // JSON.stringify preserves insertion order, so a fingerprint taken over
    // the raw object would make two identical proposals hash differently
    // purely because of how they were assembled.
    const a = proposal();
    const reordered = {
      expiresAt: a.expiresAt,
      createdAt: a.createdAt,
      setupScore: a.setupScore,
      regime: a.regime,
      strategyId: a.strategyId,
      takeProfits: a.takeProfits,
      stopLoss: a.stopLoss,
      entryPrice: a.entryPrice,
      entryType: a.entryType,
      direction: a.direction,
      symbol: a.symbol,
      deskId: a.deskId,
      proposalId: a.proposalId,
    } as Proposal;
    expect(await fingerprint(reordered)).toBe(await fingerprint(a));
  });

  it("produces a hex digest, not something that could echo the payload", async () => {
    expect(await fingerprint(proposal())).toMatch(/^[0-9a-f]{64}$/);
  });
});

/* ----------------------------------------------------- the three cases */

describe("classifying a claim", () => {
  it("treats an id never seen as fresh", () => {
    expect(classifyClaim(undefined, "abc")).toEqual({ kind: "fresh" });
  });

  it("treats the same id with the same contents as a replay", () => {
    const prior = entry("abc");
    expect(classifyClaim(prior, "abc")).toEqual({ kind: "replay", entry: prior });
  });

  it("treats the same id with different contents as a conflict", () => {
    const prior = entry("abc");
    expect(classifyClaim(prior, "def")).toEqual({ kind: "conflict", entry: prior });
  });

  it("carries the original decision on a replay, not merely the word duplicate", () => {
    // The reason this matters: an agent whose first response was lost cannot
    // learn from "duplicate" alone whether a position exists.
    const verdict = classifyClaim(entry("abc"), "abc");
    expect(verdict.kind).toBe("replay");
    if (verdict.kind === "replay") {
      expect(verdict.entry.record.outcome.kind).toBe("accepted");
    }
  });
});

/* -------------------------------------------------------- retention */

describe("retention", () => {
  it("keeps an entry inside the window", () => {
    const entries = new Map([[ledgerKey("p1"), entry("abc", NOW - LEDGER_RETENTION_MS + 1000)]]);
    expect(expiredLedgerKeys(entries, NOW)).toEqual([]);
  });

  it("drops an entry past the window", () => {
    const entries = new Map([[ledgerKey("p1"), entry("abc", NOW - LEDGER_RETENTION_MS - 1000)]]);
    expect(expiredLedgerKeys(entries, NOW)).toEqual([ledgerKey("p1")]);
  });

  it("covers the maximum proposal lifetime many times over", () => {
    // The guarantee is bounded, and the bound has to be justified rather than
    // asserted. A proposal's expiry is capped at ten minutes from creation by
    // the edge validator, so anything old enough to fall out of the ledger is
    // far past being accepted on its own merits.
    const MAX_PROPOSAL_LIFETIME_MS = 10 * 60 * 1000;
    expect(LEDGER_RETENTION_MS / MAX_PROPOSAL_LIFETIME_MS).toBeGreaterThanOrEqual(100);
  });

  it("sweeps an entry whose timestamp is missing or nonsense", () => {
    // A record nobody can age out is a leak.
    const entries = new Map<string, LedgerEntry>([
      [ledgerKey("p1"), { fingerprint: "abc", record: record("p1") } as LedgerEntry],
    ]);
    expect(expiredLedgerKeys(entries, NOW)).toEqual([ledgerKey("p1")]);
  });

  it("keys entries under a prefix of their own, apart from desk state", () => {
    expect(ledgerKey("p1")).toBe(`${LEDGER_PREFIX}p1`);
    expect(ledgerKey("p1")).not.toBe("state");
  });
});

/* ------------------------------------------- the claim, as the DO runs it */

/**
 * A stand-in for Durable Object storage and its input gate.
 *
 * `blockConcurrencyWhile` is modelled honestly: callbacks queue and run one at
 * a time, which is what the real gate guarantees. Without it, the interleaving
 * below is exactly what production would do.
 */
class FakeDurableObject {
  storage = new Map<string, unknown>();
  private chain: Promise<unknown> = Promise.resolve();
  positions = 0;

  async blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => undefined);
    return next;
  }

  /** The claim-decide-persist sequence `bot.ts` performs, in miniature. */
  async submit(p: Proposal, gated = true): Promise<string> {
    const fp = await fingerprint(p);
    const key = ledgerKey(p.proposalId);

    const body = async (): Promise<string> => {
      const prior = this.storage.get(key) as LedgerEntry | undefined;
      const verdict = classifyClaim(prior, fp);
      if (verdict.kind === "replay") return "replay";
      if (verdict.kind === "conflict") return "conflict";

      // Stands in for the journal write: a real await on a different store,
      // which is precisely what used to open the gate mid-decision.
      await new Promise((r) => setTimeout(r, 0));

      this.positions += 1;
      this.storage.set(key, { fingerprint: fp, record: record(p.proposalId), decidedAt: NOW });
      return "accepted";
    };

    return gated ? this.blockConcurrencyWhile(body) : body();
  }
}

describe("the claim as the Durable Object takes it", () => {
  it("opens exactly one position for a first valid proposal", async () => {
    const desk = new FakeDurableObject();
    expect(await desk.submit(proposal())).toBe("accepted");
    expect(desk.positions).toBe(1);
  });

  it("opens no second position for a repeated identical proposal", async () => {
    const desk = new FakeDurableObject();
    await desk.submit(proposal());
    expect(await desk.submit(proposal())).toBe("replay");
    expect(desk.positions).toBe(1);
  });

  it("refuses the same id carrying a different trade, and opens nothing", async () => {
    const desk = new FakeDurableObject();
    await desk.submit(proposal());
    expect(await desk.submit(proposal({ direction: "short", stopLoss: 3900 }))).toBe("conflict");
    expect(desk.positions).toBe(1);
  });

  it("opens at most one position for concurrent identical submissions", async () => {
    const desk = new FakeDurableObject();
    const answers = await Promise.all([
      desk.submit(proposal()),
      desk.submit(proposal()),
      desk.submit(proposal()),
      desk.submit(proposal()),
    ]);
    expect(desk.positions).toBe(1);
    expect(answers.filter((a) => a === "accepted")).toHaveLength(1);
    expect(answers.filter((a) => a === "replay")).toHaveLength(3);
  });

  it("would open four without the gate — which is why the gate is there", async () => {
    // Not a test of the fix; a test of the bug, kept so nobody removes
    // `blockConcurrencyWhile` believing it was decorative. The await inside
    // the body is a D1 journal write in the real thing.
    const desk = new FakeDurableObject();
    await Promise.all([
      desk.submit(proposal(), false),
      desk.submit(proposal(), false),
      desk.submit(proposal(), false),
      desk.submit(proposal(), false),
    ]);
    expect(desk.positions).toBe(4);
  });

  it("still refuses a duplicate after the object is evicted and rebuilt", async () => {
    const desk = new FakeDurableObject();
    await desk.submit(proposal());

    // What an eviction actually does: the instance is dropped, storage is not.
    const rebuilt = new FakeDurableObject();
    rebuilt.storage = new Map(JSON.parse(JSON.stringify([...desk.storage])));

    expect(await rebuilt.submit(proposal())).toBe("replay");
    expect(rebuilt.positions).toBe(0);
  });

  it("returns the original outcome to a retry after a lost response", async () => {
    const desk = new FakeDurableObject();
    await desk.submit(proposal());
    const prior = desk.storage.get(ledgerKey("prop-1")) as LedgerEntry;
    expect(prior.record.outcome.kind).toBe("accepted");
    expect(await desk.submit(proposal())).toBe("replay");
    expect(desk.positions).toBe(1);
  });

  it("decides a genuinely different proposal independently", async () => {
    const desk = new FakeDurableObject();
    await desk.submit(proposal({ proposalId: "prop-1" }));
    await desk.submit(proposal({ proposalId: "prop-2" }));
    expect(desk.positions).toBe(2);
  });
});
