import { describe, expect, it } from "vitest";
import { applyCommand, seedDeskData } from "./reduce";
import type { CommandContext, DeskData } from "./types";
import type { BrokerAccount, ProviderPolicy, RestrictionEvidence } from "../types";
import { unresolvedRestrictions } from "../compliance/eligibility";
import { SEED_PROVIDERS } from "../compliance/providers";

/**
 * Master 04C.3 — server-side verifier attribution.
 *
 * Master 04C.2 could check a verifier's name against the desk owner but could
 * not supply it, so the stored record said what the client claimed. These
 * tests cover the half that closes: the server stamps the verifier, stamps
 * when it accepted the record, refuses what it cannot attribute, and leaves a
 * trail in the journal when evidence is recorded, replaced or withdrawn.
 *
 * Paper trading only. Nothing here opens, closes or routes an order.
 */

const OPERATOR = "user-operator-1";
const OTHER_OPERATOR = "user-operator-2";
const NOW = Date.UTC(2026, 11, 16, 9, 30, 0);
const STAMPED_AT = new Date(NOW).toISOString();

const ctx = (operatorId: string | null, now = NOW): CommandContext => ({ operatorId, now });

const ACCOUNT_ID = "acc-1";
const BROKER_ACCOUNT_ID = "87654321";
const PROVIDER_ID = "fundednext";

/** An evidence record as a browser would submit it: no server-set fields. */
function submitted(over: Partial<RestrictionEvidence> = {}): RestrictionEvidence {
  return {
    key: "paper-trading-only",
    providerId: PROVIDER_ID,
    accountId: ACCOUNT_ID,
    brokerAccountId: BROKER_ACCOUNT_ID,
    verifiedBy: "",
    verifiedAt: new Date(Date.UTC(2026, 11, 10, 8, 0, 0)).toISOString(),
    evidenceRef: "FN ticket 4471",
    expiresAt: null,
    ...over,
  };
}

function account(over: Partial<BrokerAccount> = {}): BrokerAccount {
  return {
    id: ACCOUNT_ID,
    kind: "prop-firm",
    providerId: PROVIDER_ID,
    broker: "FundedNext",
    platform: "MT5",
    label: "Evaluation account",
    mode: "Paper",
    status: "Connected",
    server: "FN-Demo-01",
    accountId: BROKER_ACCOUNT_ID,
    currency: "USD",
    balance: 10_000,
    equity: 10_000,
    freeMargin: 10_000,
    leverage: 100,
    symbolMap: [],
    enabled: true,
    lastUpdate: STAMPED_AT,
    automationEnabled: false,
    ...over,
  };
}

/** An account carrying evidence, as submitted. */
function withEvidence(records: RestrictionEvidence[], over: Partial<BrokerAccount> = {}) {
  return account({
    automationEligibility: {
      posture: "eligible",
      verified: true,
      verifiedBy: OPERATOR,
      verifiedAt: STAMPED_AT,
      evidenceRef: "FN ticket 4471",
      expiresAt: null,
      acknowledgedRestrictions: ["paper-trading-only"],
      verifiedRestrictions: records,
    },
    ...over,
  });
}

const upsert = (a: BrokerAccount) => ({ type: "upsertAccount" as const, account: a });

/** The desk after one upsert, plus whatever the journal recorded. */
function store(a: BrokerAccount, operatorId: string | null, base?: DeskData) {
  const data = base ?? seedDeskData();
  const result = applyCommand(data, upsert(a), ctx(operatorId));
  return {
    data: result.data,
    events: result.events,
    stored: result.data.accounts.find((x) => x.id === a.id),
    evidence: result.data.accounts.find((x) => x.id === a.id)?.automationEligibility
      ?.verifiedRestrictions,
  };
}

/* ------------------------------------------- authentication and attribution */

describe("verifier attribution", () => {
  it("stamps the verifier from the authenticated operator, not the submission", () => {
    const { evidence } = store(withEvidence([submitted()]), OPERATOR);
    expect(evidence?.[0].verifiedBy).toBe(OPERATOR);
  });

  it("stamps a verifier the submission left blank", () => {
    const { evidence } = store(withEvidence([submitted({ verifiedBy: "" })]), OPERATOR);
    expect(evidence?.[0].verifiedBy).toBe(OPERATOR);
  });

  it("accepts a submitted verifier that agrees with the authenticated operator", () => {
    const { evidence, events } = store(
      withEvidence([submitted({ verifiedBy: OPERATOR })]),
      OPERATOR,
    );
    expect(evidence?.[0].verifiedBy).toBe(OPERATOR);
    expect(events.some((e) => e.type === "compliance.evidence-rejected")).toBe(false);
  });

  it("rejects a submitted verifier naming someone other than the operator", () => {
    const { stored, events } = store(
      withEvidence([submitted({ verifiedBy: OTHER_OPERATOR })]),
      OPERATOR,
    );
    // The whole command is refused rather than silently rewritten: an
    // operator recording someone else's check is told no.
    expect(stored).toBeUndefined();
    expect(events.map((e) => e.type)).toContain("compliance.evidence-rejected");
  });

  it("refuses an evidence write with no authenticated operator", () => {
    const { stored, events } = store(withEvidence([submitted()]), null);
    expect(stored).toBeUndefined();
    expect(events.map((e) => e.type)).toContain("compliance.evidence-rejected");
  });

  it("still accepts an ordinary account write with no authenticated operator", () => {
    // The engine's authenticated poll reaches the same reducer to record a
    // check-in. It must not be collateral damage of failing evidence closed.
    const { stored, events } = store(account(), null);
    expect(stored?.id).toBe(ACCOUNT_ID);
    expect(events).toHaveLength(0);
  });

  it("does not let evidence name a different account or provider", () => {
    // The identity bindings from Master 04C.2 are untouched by stamping: the
    // server fills in who verified, never what was verified about.
    const { evidence } = store(
      withEvidence([submitted({ providerId: "exness", brokerAccountId: "11112222" })]),
      OPERATOR,
    );
    expect(evidence?.[0].providerId).toBe("exness");
    expect(evidence?.[0].brokerAccountId).toBe("11112222");
    expect(evidence?.[0].accountId).toBe(ACCOUNT_ID);
  });
});

/* ------------------------------------------------------- timestamp semantics */

describe("evidence timestamps", () => {
  it("generates recordedAt from the server clock", () => {
    const { evidence } = store(withEvidence([submitted()]), OPERATOR);
    expect(evidence?.[0].recordedAt).toBe(STAMPED_AT);
  });

  it("overwrites a recordedAt the client supplied", () => {
    const lie = new Date(Date.UTC(2020, 0, 1)).toISOString();
    const { evidence } = store(withEvidence([submitted({ recordedAt: lie })]), OPERATOR);
    expect(evidence?.[0].recordedAt).toBe(STAMPED_AT);
  });

  it("leaves verifiedAt exactly as the operator stated it", () => {
    // The server did not witness the check against the provider. Replacing
    // this with the current time would invent evidence of one.
    const claimed = new Date(Date.UTC(2026, 11, 10, 8, 0, 0)).toISOString();
    const { evidence } = store(withEvidence([submitted({ verifiedAt: claimed })]), OPERATOR);
    expect(evidence?.[0].verifiedAt).toBe(claimed);
  });

  it("keeps the original recordedAt when the record is resubmitted unchanged", () => {
    const first = store(withEvidence([submitted()]), OPERATOR);
    const again = store(
      withEvidence([submitted()], { label: "Renamed" }),
      OPERATOR,
      first.data,
    );
    // An unrelated edit to the account must not restate when the evidence
    // was accepted.
    expect(again.evidence?.[0].recordedAt).toBe(STAMPED_AT);
    expect(again.stored?.label).toBe("Renamed");
  });

  it("restamps recordedAt when the claim itself changes", () => {
    const first = store(withEvidence([submitted()]), OPERATOR);
    const later = NOW + 86_400_000;
    const result = applyCommand(
      first.data,
      upsert(withEvidence([submitted({ evidenceRef: "FN ticket 5120" })])),
      ctx(OPERATOR, later),
    );
    const evidence = result.data.accounts[0].automationEligibility?.verifiedRestrictions;
    expect(evidence?.[0].recordedAt).toBe(new Date(later).toISOString());
  });
});

/* --------------------------------------------------------- audit integrity */

describe("evidence audit trail", () => {
  it("journals a new record with the operator who recorded it", () => {
    const { events } = store(withEvidence([submitted()]), OPERATOR);
    const recorded = events.find((e) => e.type === "compliance.evidence-recorded");
    expect(recorded).toBeDefined();
    expect(recorded?.details.verifiedBy).toBe(OPERATOR);
    expect(recorded?.details.evidenceRef).toBe("FN ticket 4471");
    expect(recorded?.compliance?.ruleKey).toBe("paper-trading-only");
  });

  it("journals a replacement and records what it supersedes", () => {
    const first = store(withEvidence([submitted()]), OPERATOR);
    const second = store(
      withEvidence([submitted({ evidenceRef: "FN ticket 5120" })]),
      OPERATOR,
      first.data,
    );
    const replaced = second.events.find((e) => e.type === "compliance.evidence-replaced");
    expect(replaced).toBeDefined();
    expect(second.evidence?.[0].supersedes).toBe("FN ticket 4471");
  });

  it("stamps and journals a withdrawal", () => {
    const first = store(withEvidence([submitted()]), OPERATOR);
    const withdrawn = store(
      withEvidence([submitted({ invalidatedAt: "whenever" })]),
      OPERATOR,
      first.data,
    );
    const record = withdrawn.evidence?.[0];
    expect(record?.invalidatedAt).toBe(STAMPED_AT);
    expect(record?.invalidatedBy).toBe(OPERATOR);
    expect(withdrawn.events.map((e) => e.type)).toContain("compliance.evidence-invalidated");
  });

  it("journals evidence that is dropped from the account record", () => {
    const first = store(withEvidence([submitted()]), OPERATOR);
    // The whole-account write model means a later upsert can simply omit it.
    // It cannot be prevented here, so it is recorded instead.
    const dropped = store(account(), OPERATOR, first.data);
    expect(dropped.evidence).toBeUndefined();
    const event = dropped.events.find((e) => e.type === "compliance.evidence-invalidated");
    expect(event?.details.removedBy).toBe(OPERATOR);
  });

  it("changes nothing on the desk when a write is refused", () => {
    const first = store(withEvidence([submitted()]), OPERATOR);
    const refused = applyCommand(
      first.data,
      upsert(withEvidence([submitted({ verifiedBy: OTHER_OPERATOR, evidenceRef: "forged" })])),
      ctx(OPERATOR),
    );
    expect(refused.data).toBe(first.data);
    const kept = refused.data.accounts[0].automationEligibility?.verifiedRestrictions;
    expect(kept?.[0].evidenceRef).toBe("FN ticket 4471");
  });
});

/* -------------------------------------------------------------- regression */

describe("unrelated command behaviour", () => {
  it("writes an account with no eligibility exactly as before", () => {
    const { stored, events } = store(account(), OPERATOR);
    expect(stored?.automationEligibility).toBeUndefined();
    expect(events).toHaveLength(0);
  });

  it("writes eligibility that carries no evidence list without a journal entry", () => {
    const a = account({
      automationEligibility: {
        posture: "unverified",
        verified: false,
        verifiedBy: null,
        verifiedAt: null,
        evidenceRef: "",
        expiresAt: null,
        acknowledgedRestrictions: [],
      },
    });
    const { stored, events } = store(a, OPERATOR);
    expect(stored?.automationEligibility?.posture).toBe("unverified");
    expect(events).toHaveLength(0);
  });

  it("updates an existing account rather than adding a second one", () => {
    const first = store(account(), OPERATOR);
    const second = store(account({ label: "Renamed" }), OPERATOR, first.data);
    expect(second.data.accounts).toHaveLength(1);
    expect(second.stored?.label).toBe("Renamed");
  });

  it("leaves other accounts untouched when one is refused", () => {
    const other = account({ id: "acc-2", accountId: "99990000" });
    const base = store(other, OPERATOR).data;
    const refused = applyCommand(
      base,
      upsert(withEvidence([submitted({ verifiedBy: OTHER_OPERATOR })])),
      ctx(OPERATOR),
    );
    expect(refused.data.accounts).toHaveLength(1);
    expect(refused.data.accounts[0].id).toBe("acc-2");
  });

  it("does not enable automation as a side effect of recording evidence", () => {
    // Evidence settles whether automation is *permitted*. Switching it on
    // stays a separate, explicit operator act.
    const { stored } = store(withEvidence([submitted()]), OPERATOR);
    expect(stored?.automationEnabled).toBe(false);
  });

  it("keeps the account in paper mode", () => {
    const { stored } = store(withEvidence([submitted()]), OPERATOR);
    expect(stored?.mode).toBe("Paper");
  });
});

/* ------------------------------------------- the gate this evidence feeds */

describe("stamped evidence and the eligibility gate", () => {
  const policy: ProviderPolicy = {
    ...SEED_PROVIDERS.find((p) => p.id === PROVIDER_ID)!,
    restrictions: [
      {
        key: "paper-trading-only",
        statement: "Automation is permitted on simulated accounts only.",
        confidence: "reported",
        sourceRef: "Provider terms, section 4",
        appliesWhileUnverified: true,
        evidenceRequirement: "Written confirmation naming this account.",
      },
    ],
  };

  const subject = {
    providerId: PROVIDER_ID,
    accountId: ACCOUNT_ID,
    brokerAccountId: BROKER_ACCOUNT_ID,
    operatorId: OPERATOR,
  };

  it("resolves the restriction once the server has stamped the record", () => {
    // The point of the whole change: 04C.2 would refuse this record as
    // unattributed unless the client happened to name the right operator.
    // Now the server names them, so the evidence stands on what it saw.
    const { stored } = store(withEvidence([submitted()]), OPERATOR);
    const outstanding = unresolvedRestrictions(
      policy,
      stored!.automationEligibility!,
      subject,
      NOW,
    );
    expect(outstanding).toHaveLength(0);
  });

  it("still refuses the restriction when the reader is a different operator", () => {
    const { stored } = store(withEvidence([submitted()]), OPERATOR);
    const outstanding = unresolvedRestrictions(
      policy,
      stored!.automationEligibility!,
      { ...subject, operatorId: OTHER_OPERATOR },
      NOW,
    );
    expect(outstanding).toHaveLength(1);
    const state = outstanding[0].state;
    expect(state.resolved).toBe(false);
    if (!state.resolved) expect(state.reason).toBe("restriction-evidence-unattributed");
  });

  it("still refuses a withdrawn record", () => {
    const first = store(withEvidence([submitted()]), OPERATOR);
    const withdrawn = store(
      withEvidence([submitted({ invalidatedAt: "whenever" })]),
      OPERATOR,
      first.data,
    );
    const outstanding = unresolvedRestrictions(
      policy,
      withdrawn.stored!.automationEligibility!,
      subject,
      NOW,
    );
    const state = outstanding[0].state;
    expect(state.resolved).toBe(false);
    if (!state.resolved) expect(state.reason).toBe("restriction-evidence-invalidated");
  });
});
