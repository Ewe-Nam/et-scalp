/**
 * Master 04D.1 — only a live session may establish a desk's owner.
 *
 * Master 04D made the stored owner the operator identity for eligibility.
 * This proves the other half: that the owner can only be written by the
 * session-authenticated route, and that an engine reaching the same Durable
 * Object cannot create one, replace one, or gain automation by trying.
 *
 * The project has no Workers test pool, so the Durable Object's request
 * handler cannot be executed here. The decision it makes was therefore
 * extracted into `resolveDeskOwner`, which is tested directly, and the route
 * wiring that feeds it is pinned by reading the route sources below.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

// About other controls, so entries are let through to reach them. The real
// policy is tested in `strategy/retirement.test.ts`.
vi.mock("../strategy/approvals", () => import("../strategy/approvals-fixture"));
vi.mock("../strategy/entry-rules", () => import("../strategy/entry-rules-fixture"));

import { setAllLoops, syncLoops } from "./loops";
import {
  ownerOf,
  resolveDeskOwner,
  SESSION_OWNER_HEADER,
  type OwnerDecision,
} from "./identity";
import { advance, applyCommand, seedDeskData } from "./reduce";
import { admitProposal } from "./engine";
import { INITIAL_ENGINE_STATE, type Proposal } from "../engine/types";
import { OPEN_CONFIG } from "../strategy/candle-fixtures";
import { eligibleAccount, evidenceFor, TEST_OPERATOR } from "../sim/admission-fixtures";
import type { BrokerAccount, StrategyProfile } from "../types";
import type { DeskData } from "./types";

const OPERATOR = "user-operator-1";
const OTHER = "user-operator-2";

/** An engine request: it named a desk, and it has no session behind it. */
const engineRequest = (deskParam: string, storedOwner: string | null = null) =>
  resolveDeskOwner({ storedOwner, deskParam, sessionOwner: null });

/** A request through the authenticated desk route. */
const sessionRequest = (
  sessionOwner: string,
  deskParam: string,
  storedOwner: string | null = null,
) => resolveDeskOwner({ storedOwner, deskParam, sessionOwner });

describe("establishing a desk owner", () => {
  it("lets an authenticated desk request establish the owner", () => {
    const d = sessionRequest(OPERATOR, OPERATOR);
    expect(d).toEqual({ kind: "establish", owner: OPERATOR });
    expect(ownerOf(d)).toBe(OPERATOR);
  });

  it("does not let an engine poll establish an owner on first contact", () => {
    const d = engineRequest(OPERATOR);
    expect(d.kind).toBe("unowned");
    // The point of the phase: nothing is written, and nobody is trusted.
    expect(ownerOf(d)).toBeNull();
  });

  it("does not let an engine proposal establish an owner on first contact", () => {
    // The proposal route addresses the desk by `proposal.deskId`, so this is
    // the same shape as a poll: a desk name, and no session.
    const d = engineRequest(OPERATOR);
    expect(d.kind).toBe("unowned");
    expect(ownerOf(d)).toBeNull();
  });

  it("does not let a proposal claim a desk merely by naming one", () => {
    // An engine inventing a desk id reaches a Durable Object named after it.
    // Before 04D.1 that first contact recorded the invented id as the owner.
    const d = engineRequest("desk-the-engine-made-up");
    expect(d.kind).not.toBe("establish");
    expect(ownerOf(d)).toBeNull();
  });

  it("refuses a session whose owner is not the desk it names", () => {
    expect(sessionRequest(OTHER, OPERATOR)).toEqual({
      kind: "refuse",
      reason: "owner-mismatch",
    });
  });

  it("refuses a request that names no desk", () => {
    expect(resolveDeskOwner({ storedOwner: null, deskParam: null, sessionOwner: OPERATOR })).toEqual(
      { kind: "refuse", reason: "desk-id-missing" },
    );
  });
});

describe("an owner that already exists", () => {
  it("is never overwritten by an engine request", () => {
    const d = engineRequest(OPERATOR, OPERATOR);
    expect(d).toEqual({ kind: "existing", owner: OPERATOR });
    // `establish` is the only branch the Durable Object writes on.
    expect(d.kind).not.toBe("establish");
  });

  it("is never overwritten by a session claiming to be someone else", () => {
    expect(sessionRequest(OTHER, OPERATOR, OPERATOR)).toEqual({
      kind: "refuse",
      reason: "owner-mismatch",
    });
  });

  it("refuses a desk identifier that is not the stored owner", () => {
    expect(engineRequest("some-other-desk", OPERATOR)).toEqual({
      kind: "refuse",
      reason: "desk-id-mismatch",
    });
  });

  it("keeps serving the engine on a desk that is already set up", () => {
    // The regression this phase must not cause: ordinary check-ins.
    const d = engineRequest(OPERATOR, OPERATOR);
    expect(d.kind).toBe("existing");
    expect(ownerOf(d)).toBe(OPERATOR);
  });

  it("writes on exactly one branch, for every combination of inputs", () => {
    const values = [null, OPERATOR, OTHER, "desk-x"];
    const establishing: OwnerDecision[] = [];
    for (const storedOwner of values) {
      for (const deskParam of values) {
        for (const sessionOwner of values) {
          const d = resolveDeskOwner({ storedOwner, deskParam, sessionOwner });
          if (d.kind === "establish") establishing.push(d);
          // Nothing may ever establish over an existing owner.
          if (storedOwner !== null) expect(d.kind).not.toBe("establish");
          // Nothing without a session may ever establish.
          if (sessionOwner === null) expect(d.kind).not.toBe("establish");
        }
      }
    }
    // And every establish that did happen was a session naming its own desk.
    expect(establishing.length).toBeGreaterThan(0);
    establishing.forEach((d) => {
      if (d.kind === "establish") expect(values).toContain(d.owner);
    });
  });
});

/* ------------------------------------------------- what the owner unlocks */

const NOW = Date.UTC(2026, 11, 21, 15, 0, 0);
const ALWAYS = () => 0;

const BASE: BrokerAccount = {
  id: "acc-1",
  kind: "broker",
  providerId: null,
  broker: "Test Broker",
  platform: "MT5",
  label: "Test Account",
  mode: "Paper",
  status: "Connected",
  server: "test-server",
  accountId: "0000",
  currency: "USD",
  balance: 10_000,
  equity: 10_000,
  freeMargin: 10_000,
  leverage: 500,
  symbolMap: [],
  enabled: true,
  automationEnabled: true,
  lastUpdate: new Date(NOW).toISOString(),
};

const STRATEGY: StrategyProfile = {
  ...OPEN_CONFIG,
  id: "str-1",
  name: "Test Strategy",
  accountIds: ["acc-1"],
  updatedAt: new Date(NOW).toISOString(),
};

const { account: ELIGIBLE, providers: PROVIDERS } = eligibleAccount(BASE);

/**
 * Phase A4: give the fixture's own accounts their loops.
 *
 * `seedDeskData()` now carries `accountLoops` for the *seed* accounts, and
 * these fixtures replace the account list wholesale — so the loops are
 * rebuilt here against the accounts the fixture actually declares, and put
 * into whatever desk-wide state it asked for. This is the same pair of
 * functions the `setBotState` command uses; the fixture is not reaching for
 * a test-only back door into the loop map.
 */
function withLoops(base: DeskData, now: number): DeskData {
  return setAllLoops(syncLoops({ ...base, accountLoops: {} }, now), base.botState, now);
}

function desk(): DeskData {
  const base = seedDeskData();
  return withLoops(
    {
      ...base,
      providers: PROVIDERS,
      accounts: [ELIGIBLE],
      strategies: [STRATEGY],
      activeStrategyId: STRATEGY.id,
      selectedAccountId: "acc-1",
      botState: "Running",
      simPrices: { XAUUSD: 3750 },
      engine: { ...INITIAL_ENGINE_STATE, ...base.engine, bound: true, lastSeenAt: NOW },
    },
    NOW,
  );
}

const proposal = (deskId: string): Proposal => ({
  proposalId: "prop-1",
  deskId,
  symbol: "XAUUSD",
  direction: "long",
  entryType: "market",
  entryPrice: null,
  stopLoss: 3700,
  takeProfits: [3800],
  strategyId: "engine-strat",
  regime: "trend",
  setupScore: 0.8,
  createdAt: NOW,
  expiresAt: NOW + 60_000,
});

describe("a desk with no established owner", () => {
  it("cannot open an eligibility-dependent entry", () => {
    // The whole chain, as the tick runs it: an engine-only desk resolves to
    // no owner, and `advance` opens nothing on an account whose eligibility
    // it cannot attribute to anyone.
    const operator = ownerOf(engineRequest("acc-owner-never-signed-in"));
    expect(operator).toBeNull();

    const stepped = advance(desk(), NOW, ALWAYS, operator);
    expect(stepped.data.positions).toHaveLength(0);
  });

  it("stays unowned after a status read", () => {
    // `/api/engine/status` has a session but sends no owner context, so it
    // resolves the same way an engine check-in does: no owner, nothing
    // written, and no automation unlocked by having been looked at.
    const d = resolveDeskOwner({
      storedOwner: null,
      deskParam: OPERATOR,
      sessionOwner: null,
    });
    expect(d.kind).toBe("unowned");
    expect(ownerOf(d)).toBeNull();
  });

  it("refuses an engine proposal it would otherwise have accepted", () => {
    const operator = ownerOf(engineRequest("acc-owner-never-signed-in"));
    const r = admitProposal({
      data: desk(),
      proposal: proposal(TEST_OPERATOR),
      deskId: operator,
      prices: { XAUUSD: 3750 },
      spreads: { XAUUSD: 20 },
      receivedAt: NOW,
      now: NOW,
    });
    expect(r.record.outcome.kind).toBe("rejected");
  });
});

describe("a desk whose owner was established by a session", () => {
  it("admits an engine proposal normally", () => {
    const operator = ownerOf(sessionRequest(TEST_OPERATOR, TEST_OPERATOR));
    expect(operator).toBe(TEST_OPERATOR);

    const r = admitProposal({
      data: desk(),
      proposal: proposal(TEST_OPERATOR),
      deskId: operator,
      prices: { XAUUSD: 3750 },
      spreads: { XAUUSD: 20 },
      receivedAt: NOW,
      now: NOW,
    });
    expect(r.record.outcome.kind).toBe("accepted");
  });

  it("still records an engine check-in", () => {
    // `recordEngineSeen` is what the poll route sends, and it carries no
    // operator. It must keep working: the engine's presence is not an
    // eligibility decision.
    const r = applyCommand(
      desk(),
      { type: "recordEngineSeen", at: NOW },
      { operatorId: null, now: NOW },
    );
    expect(r.data.engine?.lastSeenAt).toBe(NOW);
  });
});

describe("evidence attribution is unchanged by this phase", () => {
  it("still refuses to store evidence for an unattributed command", () => {
    // Master 04C.3's rule, re-asserted here because 04D.1 moved the *other*
    // identity. Writing evidence needs a live session on the stack; the
    // stored desk owner is deliberately not a substitute for it.
    const withEvidence: BrokerAccount = {
      ...ELIGIBLE,
      automationEligibility: {
        ...ELIGIBLE.automationEligibility!,
        verifiedRestrictions: [
          evidenceFor(ELIGIBLE, "paper-trading-only", { verifiedBy: "someone-who-said-so" }),
        ],
      },
    };
    const r = applyCommand(
      desk(),
      { type: "upsertAccount", account: withEvidence },
      { operatorId: null, now: NOW },
    );
    // The whole command is refused and the account is left as it was.
    expect(r.data.accounts[0].automationEligibility?.verifiedRestrictions ?? []).toHaveLength(0);
    expect(r.events.some((e) => e.type === "compliance.evidence-rejected")).toBe(true);
  });
});

/* ------------------------------------------------------- the route wiring */

describe("route wiring", () => {
  const read = (p: string) => readFileSync(p, "utf8");

  it("sets the trusted owner header in the authenticated desk route", () => {
    const src = read("src/app/api/desk/route.ts");
    expect(src).toContain("SESSION_OWNER_HEADER");
    // From the session, never from the incoming request.
    expect(src).toContain("headersWithOwner.set(SESSION_OWNER_HEADER, userId)");
  });

  it.each([
    "src/app/api/engine/poll/route.ts",
    "src/app/api/engine/proposal/route.ts",
  ])("authenticates %s by engine token, which cannot establish ownership", (path) => {
    const src = read(path);
    // An engine token, not a session: there is no operator behind these.
    expect(src).toContain("engineTokenFrom");
    expect(src).not.toContain("getSession");
    // And so they cannot carry the one context that establishes an owner.
    expect(src).not.toContain("SESSION_OWNER_HEADER");
    expect(src).not.toContain(SESSION_OWNER_HEADER);
  });

  it("leaves the status route session-authenticated, read-only, and unable to establish ownership", () => {
    // This route is NOT engine-token authenticated — it is guarded by the
    // operator's own session and takes its desk from `session.user.id`, so it
    // could assert an owner correctly. It deliberately does not: ownership is
    // established by one designated route, `/api/desk`, and nowhere else.
    const src = read("src/app/api/engine/status/route.ts");
    expect(src).toContain("getSession");
    expect(src).toContain("session.user.id");
    // Read-only: no POST handler.
    expect(src).not.toContain("export async function POST");
    // The deliberate omission this test exists to pin.
    expect(src).not.toContain("SESSION_OWNER_HEADER");
    expect(src).not.toContain(SESSION_OWNER_HEADER);
  });

  it("establishes ownership from exactly one route", () => {
    const routes = [
      "src/app/api/desk/route.ts",
      "src/app/api/engine/poll/route.ts",
      "src/app/api/engine/proposal/route.ts",
      "src/app/api/engine/status/route.ts",
    ];
    // Either form counts: the imported constant, or the literal header name.
    const setters = routes.filter((p) => {
      const src = read(p);
      return src.includes("SESSION_OWNER_HEADER") || src.includes(SESSION_OWNER_HEADER);
    });
    expect(setters).toEqual(["src/app/api/desk/route.ts"]);
  });

  it("never copies an incoming request's headers onto a desk call", () => {
    // The header is only trustworthy because no route forwards what arrived.
    const src = read("src/app/api/desk/route.ts");
    expect(src).not.toContain("request.headers");
  });
});
