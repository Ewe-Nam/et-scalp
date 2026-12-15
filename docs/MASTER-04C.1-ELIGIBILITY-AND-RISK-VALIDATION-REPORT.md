# MASTER 04C.1 — Eligibility Restriction Semantics and Deep Risk Validation

**Repository:** `Ewe-Nam/et-scalp`
**Branch:** `feature/python-engine-foundation`
**Starting commit:** `089d932`
**`main` preserved at:** `9c10f729666a0f50688585b1b0dafae23582196d`
**Status:** Phase A1 correction only. Eligibility enforcement is **still not wired into the trading loop**. Phase A2 has not begun.
**Build posture:** Paper trading / simulated only. No live execution, no broker credentials, no deployment.

---

## 1. Objective and what was actually wrong

Two defects were reported against the Phase A1 foundation. Both were real, and both were worse than their one-line descriptions suggested.

### Defect 1 — acknowledgement was treated as verification

A1 resolved a provider restriction like this:

```ts
const acknowledged = new Set(eligibilityOf(account).acknowledgedRestrictions ?? []);
const unmet = pendingRestrictions(policy).find((r) => !acknowledged.has(r.key));
if (unmet) return deny("provider-restriction-unacknowledged", …);
```

The restriction disappeared from the automation decision the moment its key appeared in
`acknowledgedRestrictions`. That makes a disputed prop-firm term a checkbox. An operator could
tick past "Expert Advisor use may require a paid add-on" without anyone having asked FundedNext
anything, and the gate would then report the account as permitted.

The point of recording a disputed term is precisely that somebody has to go and settle it.
A1 recorded the term and then let the operator wave it away.

### Defect 2 — nested risk values were checked only at the lid

`validateOverride` checked that `breakEven` and `trailing` were objects carrying a boolean
`enabled`, and that `partials` summed to no more than 100%. Everything underneath was unchecked.

Two concrete admissions:

- `{ enabled: true, triggerPips: NaN, offsetPips: 2 }` — a break-even rule the desk would act on
  and no arithmetic could ever satisfy.
- `partials: [{ id: "tp-1", …, closePercent: 40 }, { id: "", label: "", distancePips: -5, closePercent: 40 }]`
  — the aggregate is 80%, so the only check A1 ran passed, while the second level had no id, no
  label, and a take-profit distance on the wrong side of entry.

Both defects are now corrected. This was a narrow security and validation correction; no feature
work was done alongside it.

---

## 2. Files changed

| File | Change | Lines |
|---|---|---|
| `src/lib/types.ts` | `RestrictionEvidence` added; `ProviderRestriction.evidenceRequirement` added; `AutomationEligibility.verifiedRestrictions` added | +52 −1 |
| `src/lib/compliance/eligibility.ts` | Evidence-based restriction resolution; four new refusal reasons; `account-unidentified` gate; `now` threaded through `providerPermits` | +157 −14 |
| `src/lib/compliance/providers.ts` | `evidenceRequirement` on all five existing restrictions; new Exness demo-environment restriction | +34 |
| `src/lib/risk/validate.ts` | Deep validation of `breakEven`, `trailing`, and every `partials` element | +147 −23 |
| `src/lib/compliance/eligibility.test.ts` | A1 tests updated for the corrected semantics | +50 −17 |
| `src/lib/compliance/providers.test.ts` | Registry tests updated and extended | +27 −3 |
| `src/lib/compliance/restriction-evidence.test.ts` | **New** — 38 tests | +504 |
| `src/lib/risk/deep-validation.test.ts` | **New** — 41 tests | +459 |

`src/lib/risk/resolve.ts` was **not** changed. The scope-rejection machinery it needed
(`rejections`, `isSafe()`, whole-scope discard) was already built in A1; deepening
`validateOverride` was sufficient, because `resolveRules` already validates each patch once up
front and discards the entire scope on any issue.

---

## 3. Correction A — the three states kept distinct

The correction makes explicit what A1 conflated.

| State | Meaning | Who supplies it | Lifts a restriction? |
|---|---|---|---|
| **Acknowledged** | Somebody read it | Operator | No |
| **Verified** | Somebody checked it against something real | Evidence record | Yes, for that one restriction |
| **Eligible** | This account, on this transport, has both | Derived | — |

Reading is necessary. Only checking lifts anything.

### The evidence record

```ts
export interface RestrictionEvidence {
  key: RuleKey;
  verifiedBy: string;
  verifiedAt: string;
  evidenceRef: string;
  expiresAt: string | null;
  notes?: string;
}
```

`verifiedRestrictions` is **optional** on `AutomationEligibility`. This is deliberate: an existing
record without the field reads as "no evidence" and therefore refuses, rather than reading as
malformed. An additive field that fails closed is safer than a required field that would make
every stored record invalid.

Each `ProviderRestriction` now carries `evidenceRequirement`: a sentence saying what would
actually settle it. It appears in the refusal message, so an operator who is blocked is told what
to go and obtain rather than being told only "no".

### Resolution order

`restrictionState()` evaluates one restriction against one account:

1. Not in `acknowledgedRestrictions` → `restriction-unacknowledged`
2. No evidence record for that key → `restriction-unverified`
3. Evidence names nobody, references nothing, has an unparseable date, or expires at or before it
   was checked → `restriction-evidence-malformed`
4. Evidence expired at `now` → `restriction-evidence-expired`
5. Otherwise resolved

`providerPermits` now reports on the **first unresolved restriction in policy order**, and
`unresolvedRestrictions()` exposes the full list for the UI.

### Provider-specific outcomes

**FundedNext.** All three restrictions remain pending and blocking. The disputed account-size rule
still carries `confidence: "disputed"` and its statement still says *"below a stated size
threshold"* with the note that *"sources disagree on the threshold"* — **no numeral is hardcoded**.
The paid add-on and distinct-configuration requirements stay restricted until verified
individually. Automation is not inferred from account size (a $6,000 account is refused),
from platform selection, or from `automationEnabled`.

**Exness.** REST transport policy stays separate from MT5 terminal policy; the transport gate
governs where a provider declares transports, and the platform entries describe the terminal path
only. Provider-level REST capability (`exness-rest` is marked `automation-capable`) does **not**
approve an individual account: the `account-eligibility-review` restriction requires evidence that
*this* account holds Trader API access, with the write scope, expiry and allowed IPs of its key.
A **second restriction was added** for the undocumented demo environment — a different question
from "may this account use the API", because it asks where a first order would land. If API access
is live-only, a first order is real money. Both must be verified before REST is permitted.

**XM.** Manual-only across MT4, MT5, cTrader and Match-Trader. XM declares no transports, so the
platform policy governs and naming a transport changes nothing. An account with every restriction
acknowledged *and* verified is still refused with `platform-restricted`. The consent restriction's
`evidenceRequirement` states explicitly that consent does not by itself change the manual-only
platform policy — that stays a separate, deliberate decision.

### Fail-closed matrix

| Condition | Refusal |
|---|---|
| No eligibility record | `eligibility-missing` |
| Record malformed or self-contradictory | `eligibility-malformed` |
| Eligibility expired | `eligibility-expired` |
| Posture not `eligible` | `posture-restricted` |
| Account has no internal id or no broker account id | `account-unidentified` |
| No provider id / unknown provider | `provider-unset` / `provider-unknown` |
| Transport not explicitly permitted | `transport-restricted` / `transport-unset` |
| Restriction unread | `restriction-unacknowledged` |
| Restriction read but unchecked | `restriction-unverified` |
| Evidence does not hold up | `restriction-evidence-malformed` |
| Evidence gone stale | `restriction-evidence-expired` |
| Account disabled / automation switch off | `account-disabled` / `automation-disabled` |

**No general-purpose override was introduced.** There is no operator flag, no "force", and no
account-level field that bypasses a provider restriction. The only path from restricted to
permitted is a per-restriction evidence record that survives validation.

---

## 4. Correction B — deep validation

### `breakEven` and `trailing`

Every field is required and every distance must be a finite, non-negative number:

- `breakEven`: `enabled` (boolean), `triggerPips`, `offsetPips`
- `trailing`: `enabled` (boolean), `startPips`, `distancePips`

Unrecognised nested fields are rejected.

Two judgement calls, stated plainly:

- **Non-negative rather than strictly positive.** A zero trigger or offset is a coherent
  instruction ("move the stop as soon as it is free to move"); a negative one asks for a stop on
  the wrong side of its own reference. The first is the operator's business, the second is
  malformed.
- **`enabled: false` is validated just as strictly.** A disabled rule carrying damaged numbers is
  still a damaged record, and it goes live the moment somebody toggles it in the editor.

### `partials`

Every element is validated individually: `id` must be a non-empty string and unique within the
list; `label` must be a non-empty string; `distancePips` must be finite and greater than zero;
`closePercent` must be finite and within `(0, 100]`. At most five levels. The aggregate check
(`> 100%`) now runs **last**, not alone — and is skipped when a percentage was unusable, so a
malformed entry produces its own precise error rather than a misleading total.

### Scope safety

Behaviour on rejection, all confirmed by test:

- The **entire** affected override scope is discarded. Sound fields in the same scope do not
  apply — `{ dailyLossLimit: 150, breakEven: {…malformed} }` contributes nothing at all.
- The next valid lower-priority scope applies in its place, with correct provenance.
- Several scopes are rejected independently; resolution falls through each in turn, and to the
  shipped default if every override is rejected.
- `isSafe(effective)` returns `false`, and `rejections` names each rejected scope and its issues.
- No malformed value is silently converted to a default — the default applies because the
  override was *refused*, and that refusal is recorded.
- Precedence `symbol → strategy → account → provider → global` is unchanged, and existing valid
  single-account behaviour is unchanged (a desk with no overrides resolves exactly to defaults).

---

## 5. Test evidence

New and changed tests, by file:

| File | Tests | Note |
|---|---|---|
| `src/lib/compliance/restriction-evidence.test.ts` | 38 | New — acknowledgement vs verification, per-provider semantics, evidence validation, fail-closed |
| `src/lib/risk/deep-validation.test.ts` | 41 | New — nested field validation, scope rejection, precedence preservation |
| `src/lib/compliance/eligibility.test.ts` | 39 | Updated for corrected semantics (see below) |
| `src/lib/compliance/providers.test.ts` | 23 | +3: Exness demo restriction, account-level evidence wording, every restriction states what settles it |
| `src/lib/risk/validate.test.ts` | 17 | Unchanged, still passing |
| `src/lib/risk/resolve.test.ts` | 27 | Unchanged, still passing |

### A1 tests that had to change, and why

Three A1 tests encoded the defective semantics and could not survive the correction. Reporting
them rather than quietly rewriting them:

1. **"permits one that has acknowledged all of them"** — asserted that acknowledgement alone
   permits automation. That is the defect. Renamed to *"permits one that has acknowledged AND
   verified all of them"* and given evidence records.
2. **Two refusal-reason assertions** named `provider-restriction-unacknowledged`, which no longer
   exists; it was split into four reasons that distinguish unread, unchecked, unsound and stale.
3. **"refuses one that has acknowledged only some of them"** acknowledged the *first* restriction
   via `all.slice(0, 1)`, so after the correction it refused with `restriction-unverified` rather
   than `restriction-unacknowledged`. The behaviour was right and the fixture was imprecise: it
   now uses `all.slice(1)`, leaving the first genuinely unacknowledged, and the
   acknowledged-but-unverified case is tested separately on its own terms.

Every other A1 test passes unchanged. Fixtures elsewhere in `eligibility.test.ts` that expected a
permit were given evidence records via a new `settled()` helper, so any case that does *not* use it
is visibly short of something.

### Exact commands and actual results

```
$ npx tsc --noEmit
(no output — exit 0)

$ npx vitest run
 Test Files  23 passed (23)
      Tests  730 passed (730)

$ engine/.venv/Scripts/python.exe -m pytest -q
509 passed in 1.45s

$ npm run build
Build complete.
```

These are the totals from this run, not carried over from Phase A1. For comparison, A1 ended at
**648 TS tests across 21 files**; this correction adds 82 (38 + 41 + 3) for **730 across 23**.
The Python suite is untouched by this work and remains at 509 — it is reported because §7 requires
it to have actually been run, and it was.

---

## 6. Scope compliance

Confirmed against the working tree (`git status --porcelain`):

```
 M src/lib/compliance/eligibility.test.ts
 M src/lib/compliance/eligibility.ts
 M src/lib/compliance/providers.test.ts
 M src/lib/compliance/providers.ts
 M src/lib/risk/validate.ts
 M src/lib/types.ts
?? src/lib/compliance/restriction-evidence.test.ts
?? src/lib/risk/deep-validation.test.ts
```

| Prohibited | Status |
|---|---|
| Wire eligibility enforcement into the trading loop | Not done |
| Modify `admit.ts`, `signals.ts`, `reduce.ts`, `bot.ts`, `metrics.ts` | None touched |
| Change proposal routing / introduce `accountId` into engine proposals | Not done |
| Implement per-account loop state | Not done |
| Add migrations or alter persisted `DeskData` shape | No migration files; `DeskData` unchanged |
| Change account eligibility records or seed approvals | `SEED_ACCOUNTS` is still empty; no account is pre-approved |
| Change daily loss, drawdown, exposure, position or frequency limits | `DEFAULT_RULES` unchanged |
| Connect to Exness, XM or FundedNext | No network code |
| MT5 terminal integration or broker execution | Not done |
| Deploy any Worker or application | Not done |
| Begin Phase A2 or Phase B | Not started |

No scope boundary had to be crossed to implement either correction, so there is no dependency to
report under §6's final clause.

Three additions are new data shape but **additive and optional**: `verifiedRestrictions?` on
`AutomationEligibility`, and the new `evidenceRequirement` field on `ProviderRestriction` (required
on the type, but `ProviderRestriction` values exist only in the in-code provider registry, never in
persisted desk state). Nothing persisted changes shape, so no migration is required.

---

## 7. Security review

- **No credentials.** Nothing in this change requests, stores, transmits or logs a password,
  investor password, API key or token. `evidenceRef` is a free-text reference (a ticket id, a
  document reference) and is never treated as a secret or a credential.
- **Fails closed throughout.** Every ambiguous state — missing record, malformed record,
  unparseable date, missing evidence, stale evidence, unidentifiable account, unknown provider,
  unpermitted transport — refuses. There is no path where a defect produces a permit.
- **No bypass.** No general-purpose override exists. Evidence resolves exactly the restriction it
  names, for exactly the provider whose policy lists it; one provider's evidence cannot settle
  another's restriction, and evidence for one restriction cannot settle a second one.
- **No pre-approval.** No account is seeded with eligibility. `SEED_ACCOUNTS` remains empty, and
  every FundedNext account defaults to compliance review required.
- **No promotional or advisory language.** The restriction statements describe what sources say and
  mark disagreement as disagreement. The disputed threshold remains unnumbered. Nothing in this
  change presents the application as providing legal, regulatory, broker or prop-firm compliance
  advice; the evidence requirements tell the operator to go and ask the provider.
- **Paper only.** No execution path was added or altered.

---

## 8. Decisions still held open

1. **Eligibility enforcement is still not wired in.** This remains the A1 position and the reason
   is unchanged: every stored account lacks an eligibility record, so enforcing the gate would halt
   the running paper desk, and seeding records to avoid that would be pre-approving accounts. This
   correction makes the gate *correct*; it does not make it *active*. Activating it needs an
   operator workflow for recording evidence, which is Phase A2 work.
2. **Who may record evidence** is unspecified. `verifiedBy` is currently free text. Whether that
   should be constrained to an authenticated operator identity, and whether evidence should be
   append-only and audited, is an architectural decision, not an implementation detail.
3. **Default expiry policy.** `expiresAt: null` means "does not expire". Whether certain
   restriction classes (a prop-firm programme rule, say) should carry a mandatory maximum age is
   unresolved.
4. **D3, D4 and D9** from the Master 04A report remain unresolved and untouched by this work.
5. **Symbol precedence**, flagged in the Phase A1 report, is unchanged: `symbol` stays at the top
   of the chain. Removing it would change existing desks' resolution.

---

## 9. What this does not claim

- It does not claim any provider permits automation. Every provider in the registry currently
  refuses, for stated reasons, pending evidence nobody has yet obtained.
- It does not claim the FundedNext size threshold is any particular figure. Sources disagree and
  the restriction says so.
- It does not claim an Exness demo environment exists. It records that none is documented, and
  treats that as a reason to stay restricted.
- It does not claim the eligibility gate protects the running desk. The gate is not called by the
  trading loop.

---

## 10. Next step

Hold here. Await architectural review and explicit authorization before activating eligibility
enforcement or beginning Phase A2.
