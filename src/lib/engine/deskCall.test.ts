import { describe, expect, it } from "vitest";
import {
  UNAVAILABLE_DETAIL,
  checkInWithDesk,
  decisionFromDesk,
  unavailableBody,
} from "./deskCall";
import type { ProposalRecord } from "./types";

/**
 * The Worker's side of the boundary.
 *
 * The behaviour being pinned here is not "errors are handled" — it is that an
 * infrastructure failure is reported as an **unknown** outcome rather than a
 * rejection. An agent told its proposal was rejected may reasonably submit
 * the trade again under a new id, which is the duplicate the whole ledger
 * exists to prevent, walked in through the front door.
 */

function decision(proposalId = "p1"): ProposalRecord {
  return {
    proposalId,
    symbol: "XAUUSD",
    direction: "long",
    entryType: "market",
    strategyId: "s",
    regime: "r",
    setupScore: 0.5,
    createdAt: 0,
    expiresAt: 0,
    receivedAt: 0,
    outcome: { kind: "accepted", positionIds: ["pos-1"], entryPrice: 4000, entrySource: "proposal" },
  } as ProposalRecord;
}

const ok = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("decisionFromDesk", () => {
  it("returns the decision when the desk decides", async () => {
    const record = decision();
    const result = await decisionFromDesk(async () => ok({ record }));

    expect(result).toEqual({ kind: "decided", record });
  });

  it("reports unavailable when the stub rejects before any response exists", async () => {
    const boom = new Error("Durable Object reset because its code was updated");
    const result = await decisionFromDesk(() => Promise.reject(boom));

    expect(result).toEqual({ kind: "unavailable", failure: "threw", error: boom });
  });

  it.each([400, 404, 409, 422])("reports unavailable for an ordinary %d", async (status) => {
    const result = await decisionFromDesk(async () => new Response("no", { status }));

    expect(result).toMatchObject({ kind: "unavailable", failure: "status", status });
  });

  it.each([500, 502, 503])("reports unavailable for an ordinary %d", async (status) => {
    const result = await decisionFromDesk(async () => new Response("no", { status }));

    expect(result).toMatchObject({ kind: "unavailable", failure: "status", status });
  });

  it("treats the desk's own boundary 500 as unavailable", async () => {
    const result = await decisionFromDesk(async () => ok({ error: "desk-error" }, 500));

    expect(result).toMatchObject({ kind: "unavailable", failure: "status", status: 500 });
  });

  it("a 200 whose body will not parse is not a decision", async () => {
    const result = await decisionFromDesk(
      async () => new Response("<html>gateway</html>", { status: 200 }),
    );

    expect(result).toMatchObject({ kind: "unavailable", failure: "unreadable" });
  });

  it("a 200 with no record is not a decision", async () => {
    const result = await decisionFromDesk(async () => ok({}));

    expect(result).toMatchObject({ kind: "unavailable", failure: "unreadable" });
  });

  it("a 200 with a record but no outcome is not a decision", async () => {
    const result = await decisionFromDesk(async () => ok({ record: { proposalId: "p1" } }));

    expect(result).toMatchObject({ kind: "unavailable", failure: "unreadable" });
  });

  it("never throws, whatever the call does", async () => {
    await expect(decisionFromDesk(() => Promise.reject("string"))).resolves.toMatchObject({
      kind: "unavailable",
    });
    await expect(
      decisionFromDesk(() => {
        throw new Error("sync");
      }),
    ).resolves.toMatchObject({ kind: "unavailable" });
  });
});

describe("the unavailable answer", () => {
  it("says the outcome is unknown, and never says rejected", () => {
    const body = unavailableBody("req-1");

    expect(body.error).toBe("desk-unavailable");
    expect(body.detail).toContain("unknown");
    expect(body.detail).not.toMatch(/reject/i);
    expect(body.detail).not.toMatch(/accept/i);
  });

  it("tells the agent the safe thing to do, which is retry under the same id", () => {
    expect(UNAVAILABLE_DETAIL).toMatch(/same proposalId/i);
    expect(UNAVAILABLE_DETAIL).toMatch(/will not open a second position/i);
  });

  it("carries the request id and nothing about the desk", () => {
    const body = unavailableBody("req-abc");

    expect(body.requestId).toBe("req-abc");
    // The advice legitimately mentions a position ("will not open a second
    // position"). What must not appear is anything ABOUT this desk: an id, a
    // balance, a count, a price.
    const text = JSON.stringify(body);
    expect(text).not.toMatch(/desk-[0-9a-f]{8}/);
    expect(text).not.toMatch(/\$|\b\d+\.\d+\b/);
    expect(text).not.toMatch(/balance|equity|accountId|positionIds/i);
  });
});

describe("checkInWithDesk", () => {
  it("reports recorded when the desk accepts the check-in", async () => {
    expect(await checkInWithDesk(async () => ok({}))).toEqual({ state: "recorded" });
  });

  it("reports unavailable when the stub rejects", async () => {
    expect(await checkInWithDesk(() => Promise.reject(new Error("gone")))).toMatchObject({
      state: "unavailable",
      failure: "threw",
    });
  });

  it("reports unavailable when the desk answers unsuccessfully", async () => {
    expect(await checkInWithDesk(async () => new Response("no", { status: 500 }))).toMatchObject({
      state: "unavailable",
      failure: "status",
      status: 500,
    });
  });

  it("never throws, so a poll can never fail on the check-in", async () => {
    await expect(
      checkInWithDesk(() => {
        throw new Error("sync");
      }),
    ).resolves.toMatchObject({ state: "unavailable" });
  });
});

describe("a retry after an uncertain outcome", () => {
  /**
   * The case the wording exists for.
   *
   * The desk decides a proposal and opens a position, and then the response
   * is lost on the way back — the stub rejects, or the body never arrives.
   * The agent is told the outcome is unknown. It retries under the same id,
   * which is what the answer told it to do, and the ledger recognises the
   * claim and replays the original decision instead of opening a second
   * position.
   */
  function deskWithLedger() {
    const ledger = new Map<string, ProposalRecord>();
    let positions = 0;
    return {
      positions: () => positions,
      decide(proposalId: string): ProposalRecord {
        const prior = ledger.get(proposalId);
        if (prior) return prior;
        positions += 1;
        const record = decision(proposalId);
        ledger.set(proposalId, record);
        return record;
      },
    };
  }

  it("does not create a duplicate position when the first response was lost", async () => {
    const desk = deskWithLedger();

    // First attempt: the desk decides and opens, then the response is lost.
    const first = await decisionFromDesk(async () => {
      desk.decide("p-lost");
      throw new Error("connection reset after the desk had already decided");
    });

    expect(first).toMatchObject({ kind: "unavailable", failure: "threw" });
    expect(desk.positions()).toBe(1);

    // The agent does exactly what the answer told it to: same id.
    const second = await decisionFromDesk(async () => ok({ record: desk.decide("p-lost") }));

    expect(second.kind).toBe("decided");
    expect(desk.positions()).toBe(1);
  });

  it("does not create a duplicate when the first response was an unreadable 200", async () => {
    const desk = deskWithLedger();

    const first = await decisionFromDesk(async () => {
      desk.decide("p-garbled");
      return new Response("not json", { status: 200 });
    });

    expect(first).toMatchObject({ kind: "unavailable", failure: "unreadable" });
    expect(desk.positions()).toBe(1);

    const second = await decisionFromDesk(async () => ok({ record: desk.decide("p-garbled") }));

    expect(second.kind).toBe("decided");
    expect(desk.positions()).toBe(1);
  });
});
