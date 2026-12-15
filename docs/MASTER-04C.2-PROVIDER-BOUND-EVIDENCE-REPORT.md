# MASTER 04C.2 — Provider-Bound Restriction Evidence and Strict Partial Validation

**Repository:** `Ewe-Nam/et-scalp`
**Branch:** `feature/python-engine-foundation`
**Starting commit:** `7d27500`
**Final commit:** `1f64c68` (implementation `97ad90f`, report `1f64c68`).
**`main` preserved at:** `9c10f729666a0f50688585b1b0dafae23582196d`
**Build posture:** Paper trading / simulated only. No live execution, no broker credentials, no deployment.

| Correction | Status |
|---|---|
| **A** — bind evidence to provider and account | **Fully implemented** |
| **B** — separate policy confidence from account verification | **Fully implemented** |
| **C** — authenticated verifier and auditability | **Partially implemented** — validation done; server-side stamping blocked by §8 (see §5) |
| **D** — strict partial take-profit validation | **Fully implemented** |

**Phase A2 was not started. Eligibility enforcement is still not wired into the trading loop.**

---

## 1. Starting and final commits

Audited before any change was made:

```
branch       feature/python-engine-foundation
HEAD         7d275002f35ffcf7e934f4134b5685b21dd8827d
main         9c10f729666a0f50688585b1b0dafae23582196d
divergence   0  0   (origin/feature/python-engine-foundation...HEAD)
status       clean
```

HEAD matched the brief's stated starting commit exactly.

---

## 2. Files changed and why

| File | Why | Lines |
|---|---|---|
| `src/lib/types.ts` | `RestrictionEvidence` gains provider, account and broker-account binding, audit fields; `RestrictionConfidence` docstring records the confidence/verification separation | +74 −10 |
| `src/lib/compliance/eligibility.ts` | Identity-first evidence resolution, duplicate detection, withdrawal, verifier attribution, operator context; `pendingRestrictions` no longer reads `confidence` | +242 −52 |
| `src/lib/risk/validate.ts` | Partial levels reject unrecognised fields | +13 |
| `src/lib/compliance/eligibility.test.ts` | Threaded operator context; one test flipped to the corrected confidence semantics | +70 −17 |
| `src/lib/compliance/restriction-evidence.test.ts` | Rewritten for binding, duplicates, withdrawal, attribution and confidence separation — 38 → 53 tests | +737 −249 |
| `src/lib/risk/deep-validation.test.ts` | Unrecognised-field and scope-consequence tests — 41 → 47 tests | +56 |

**`src/lib/compliance/providers.ts` was not changed.** No provider policy, permission or default was altered; §8 forbids changing them to make tests pass, and nothing required it.

---

## 3. Previous defects and exact corrections

### Defect A — evidence matched on restriction key alone

```ts
const evidence = (records ?? []).find((r) => r && r.key === restriction.key);
```

One `find`, one field. Consequences, all of which the new tests now pin:

- FundedNext evidence satisfied an Exness restriction, because both providers carry an `account-eligibility-review` key.
- Evidence gathered for one account satisfied every other account on the desk.
- Repointing an account at a different provider carried its old evidence across intact.
- `find` returns the first match, so a second, contradictory record was never noticed.

**Correction.** Evidence now carries `providerId`, `accountId` (the desk's `BrokerAccount.id`) and `brokerAccountId` (the broker's own number), and resolution is identity-first:

1. Collect every record whose `key` matches.
2. None → `restriction-unverified`.
3. Filter to records whose provider, account **and** broker account number all match the subject built *from the account under decision* — never from the record itself, which would be circular.
4. None match → report why the first candidate failed: `restriction-evidence-mismatched`, naming the provider or account it was actually for, or `restriction-evidence-malformed` where an identity field is absent.
5. More than one matches → `restriction-evidence-ambiguous`. Which record governs is undecidable, so none does.
6. Exactly one → validate its contents.

### Defect B — policy confidence removed restrictions from the decision

```ts
.filter((r) => r.appliesWhileUnverified && r.confidence !== "verified")
```

This conflated two unrelated questions: how reliable the *statement about the provider* is, and whether *this account* has been checked against it. A policy author marking a statement `verified` means only that the term is well sourced — which, if anything, is a reason to enforce it. Under the old test a one-word edit in the provider registry lifted the restriction for every account at once, with no account ever having been checked.

**Correction.** `pendingRestrictions()` no longer reads `confidence` at all:

```ts
return (policy.restrictions ?? []).filter((r) => r.appliesWhileUnverified);
```

`confidence` now governs display only. A test asserts the decision is byte-identical for `verified` and `disputed` policies.

### Defect C — `verifiedBy` was free-form text

Validated only as a non-empty string, so a record could name "compliance" or anyone at all.

### Defect D — partial levels accepted unrecognised fields

`breakEven` and `trailing` rejected unknown fields; `partials` did not. A level carrying `closePct` alongside a correct `closePercent` passed, and the typo applied silently at the wrong size.

**Correction.** Levels are checked against a closed field list, and the unrecognised field is named in the message so the typo is findable.

---

## 4. Evidence identity and invalidation semantics

A record resolves a restriction only when **all** of the following hold:

| Requirement | Refusal if not |
|---|---|
| The restriction is acknowledged | `restriction-unacknowledged` |
| A record exists for that key | `restriction-unverified` |
| It names a provider, account and broker account | `restriction-evidence-malformed` |
| All three match the account under decision | `restriction-evidence-mismatched` |
| Exactly one record matches | `restriction-evidence-ambiguous` |
| It has not been withdrawn | `restriction-evidence-invalidated` |
| It references something | `restriction-evidence-malformed` |
| It names the desk's authenticated operator | `restriction-evidence-unattributed` |
| Its check date parses and is not in the future | `restriction-evidence-malformed` |
| `recordedAt` and `supersedes`, where present, are well formed | `restriction-evidence-malformed` |
| Its expiry is after the check date and after now | `restriction-evidence-malformed` / `-expired` |

**Invalidation is implicit and automatic** wherever identity changes. There is no "revoke" step to forget: moving an account to another provider, renaming its desk id, or repointing it at a different broker account number all strand the existing evidence, because the subject is rebuilt from the account on every decision.

**Withdrawal is explicit.** `invalidatedAt` (with optional `invalidatedBy`) marks a record withdrawn, and a withdrawn record never resolves — checked before contents, so a withdrawn record with a perfect date and a future expiry still refuses.

**Legacy records fail closed.** A record written before binding existed has no `providerId`, so it is malformed and the restriction stays unverified. Nothing upgrades it silently. A test pins this.

**Audit trail.** `recordedAt` (when it was written down, distinct from `verifiedAt` when the provider was asked), `supersedes` (the `evidenceRef` replaced), and `invalidatedAt` / `invalidatedBy` cover creation, replacement, expiry and invalidation.

---

## 5. Verifier authentication and audit approach — **partially implemented**

### What the existing model already provides

`src/app/api/desk/route.ts` resolves the session server-side and routes by user id:

```ts
const session = await getAuth().api.getSession({ headers: await headers() });
if (!session) return null;
const userId = session.user.id;
const stub = env.DESK.get(env.DESK.idFromName(userId));
```

One desk per operator, named by user id. **No authentication redesign is needed to know who the verifier is** — the identity is already established on every command, and the desk's command path is single-owner, so the only party who can write to a desk is the operator it belongs to.

### What was implemented

`verifiedBy` is no longer free-form. Decisions take an `EligibilityContext { operatorId }`, and a record is refused as `restriction-evidence-unattributed` when it names anyone other than that operator — or when the caller supplies no operator at all, which fails closed on the grounds that a decision made without knowing who is asking has nobody to attribute the verification to.

### What is blocked, and why

Full security would also **stamp** `verifiedBy` server-side at write time rather than validating a client-supplied value. The only write path is the `upsertAccount` command, which writes a whole `BrokerAccount`; stamping would mean changing the command reducer in `src/lib/desk/reduce.ts`, or the Durable Object in `src/lib/desk/bot.ts`. **§8 prohibits modifying both files in this task.** Per §5.6 I have not invented an alternative.

The practical exposure is small but real and should not be glossed: because only the desk owner can send commands to their own desk, a client-supplied `verifiedBy` equal to that owner is in fact accurate. The gap is that the value is *asserted* rather than *observed*, so it records what the client said rather than what the server saw. Closing it is a small change to the command path and should be authorised alongside the eligibility UI in Phase A2.

### What evidence does not claim

`evidenceRef` records **what was reviewed**. It is not independent confirmation from the provider, and nothing in this build attempts to prove the referenced document is genuine. This is stated in the type's own docstring so it cannot be mistaken later.

No public or unauthenticated approval path was created.

---

## 6. Policy-confidence semantics

| | Describes | Set by | Can lift a restriction? |
|---|---|---|---|
| `RestrictionConfidence` | How reliable the statement about the provider's terms is | Provider-registry author | **No** |
| `RestrictionEvidence` | Whether this account was checked against that term | The desk's operator | Yes, for that one restriction |

`appliesWhileUnverified` remains the only policy-authoring flag that can keep a restriction out of the pending list; it is a deliberate statement that a term is informational, not a confidence judgement. Every restriction in the current registry has it `true`.

Tests prove that flipping confidence across all three FundedNext restrictions changes neither the pending list (3 either way) nor the decision for any account, and that it cannot grant automation across several accounts at once.

---

## 7. Partial validation rules

Each level is an object carrying exactly `id`, `label`, `distancePips`, `closePercent` — and nothing else.

| Field | Rule |
|---|---|
| `id` | Non-empty string, unique within the list |
| `label` | Non-empty string |
| `distancePips` | Finite number, greater than zero |
| `closePercent` | Finite number, within `(0, 100]` |
| list | At most five levels; aggregate `closePercent` at most 100 |

Rejected: unrecognised fields (named in the message), missing fields, wrong types, negatives, `NaN`, `Infinity` and `-Infinity`, out-of-range percentages, aggregate overflow, too many levels, duplicate ids, and non-object levels. The aggregate check runs last and is skipped when a percentage was unusable, so a malformed entry produces its own precise error rather than a misleading total.

**Scope behaviour is unchanged and re-pinned:** one invalid entry rejects the *entire* override scope — sound fields in the same scope do not apply, invalid entries are never silently dropped — `isSafe()` returns `false`, `rejections` names the scope, and the next valid lower-priority scope applies with correct provenance. Precedence remains `symbol → strategy → account → provider → global`.

---

## 8. Compatibility and persistence analysis

**No migration was introduced, and none is required.** Evidence from the live desk, read read-only through the authenticated session:

```
accounts: 1
with automationEligibility: 0
with transport: 0
with a non-null providerId: 0
```

There are **no persisted eligibility records anywhere**, so the reshaped `RestrictionEvidence` cannot invalidate stored data. Confirmed independently by tracing every reference to `RestrictionEvidence` and `verifiedRestrictions`: they appear only in `types.ts` and `eligibility.ts`. No UI, API route or desk command creates one today. The single stored account has `providerId: null` and is already refused with `provider-undeclared`.

`DeskData` is unchanged. `SEED_ACCOUNTS` remains empty — no account was seeded, approved or pre-verified.

The one additive-compatibility note: `RestrictionEvidence` gained three **required** fields. Because no record exists, nothing breaks; and had one existed, it would read as malformed and refuse rather than resolve. That is the correct direction for a safety field.

Preserved unchanged, as §7 requires: strategy-bound account routing; the engine cannot select a destination account; no unrestricted `accountId` proposal field; `automationEnabled` remains an operator switch distinct from `automationEligibility`; XM manual-only; FundedNext restrictive; Exness REST and MT5 terminal policies separate; provider risk precedence; existing single-account paper behaviour.

---

## 9. Test results and commands

Run at this commit. No historical totals are reused.

```
$ npx tsc --noEmit
(no output)                                            exit 0

$ npx vitest run
 Test Files  23 passed (23)
      Tests  751 passed (751)                          exit 0
       — 0 failed, 0 skipped

$ engine/.venv/Scripts/python.exe -m pytest -q
509 passed in 1.55s                                    exit 0
       — 0 failed, 0 skipped

$ npm run build
Build complete.                                        exit 0
```

Focused runs for the four corrections:

```
$ npx vitest run src/lib/compliance src/lib/risk
 ✓ src/lib/compliance/restriction-evidence.test.ts   (53 tests)
 ✓ src/lib/risk/deep-validation.test.ts              (47 tests)
 ✓ src/lib/compliance/eligibility.test.ts            (39 tests)
 ✓ src/lib/risk/resolve.test.ts                      (27 tests)
 ✓ src/lib/compliance/providers.test.ts              (23 tests)
 ✓ src/lib/risk/validate.test.ts                     (17 tests)
      Tests  206 passed (206)
```

04C.1 ended at **730 across 23 files**; this correction adds 21 (15 evidence + 6 partials) for **751 across 23**.

### One test changed meaning

`"does not treat a verified restriction as pending"` asserted `pendingRestrictions()` returned zero for a `confidence: "verified"` restriction. That assertion *was* Defect B. It is now `"keeps a restriction pending even when the policy statement is verified"` and asserts the opposite. Reported rather than quietly rewritten. Every other existing test passes unchanged except for mechanical threading of the new operator-context argument.

### Diff inspection

```
 M src/lib/compliance/eligibility.test.ts
 M src/lib/compliance/eligibility.ts
 M src/lib/compliance/restriction-evidence.test.ts
 M src/lib/risk/deep-validation.test.ts
 M src/lib/risk/validate.ts
 M src/lib/types.ts
```

None of `admit.ts`, `signals.ts`, `reduce.ts`, `bot.ts`, `metrics.ts`, `providers.ts`, `seed.ts`, `drizzle/` or any migration appears. No unintended changes.

---

## 10. Security limitations and unresolved decisions

1. **`verifiedBy` is validated, not stamped.** See §5. Asserted by the client, checked against the desk owner. Closing this needs the command path, prohibited here.
2. **Evidence references are not authenticated artefacts.** `evidenceRef` records what was reviewed. Nothing proves the ticket or email exists or says what it is claimed to say. This is a deliberate limit, stated in the type.
3. **No expiry is mandatory.** `expiresAt: null` means "does not expire". Whether certain restriction classes should carry a maximum age is unresolved.
4. **Withdrawal is advisory.** `invalidatedAt` is honoured on read, but nothing prevents an operator deleting the record outright instead of withdrawing it — the audit trail depends on the writer choosing to leave one. Append-only evidence would need the command path.
5. **Eligibility enforcement remains unwired.** Every account lacks an eligibility record, so enforcing would halt the running paper desk; seeding records would be pre-approving accounts. Unchanged from 04C.1.
6. **D3, D4 and D9** from Master 04A remain unresolved.
7. **Symbol precedence** stays at the top of the chain, as flagged in Phase A1.

---

## 11. Phase A2 confirmation

**Phase A2 was not started.** No call to `automationPermitted`, `providerPermits`, `restrictionState` or `unresolvedRestrictions` exists anywhere in the trading loop. `admit.ts`, `signals.ts`, `reduce.ts`, `bot.ts` and `metrics.ts` are untouched. No per-account loop state, no multi-account execution, no proposal-routing change, no migration, no broker connection, no order placed or simulated, no risk limit altered, no deployment, no production account approved or modified.

`main` remains at `9c10f72`. Work is pushed only to `feature/python-engine-foundation`.

Awaiting architectural review and explicit approval before Master 04D / Phase A2.
