# Master 04C — Phase A1 implementation report

Phase A1 is implemented. The change is **additive**: no migration was
written, no stored desk changes shape, the Durable Object's trading loop is
untouched, and the behaviour of every existing desk is the same today as it
was at `b7d792e`.

**One decision is held open for you, and it is the central one.** The
eligibility gate is built, tested and *not wired into the trading loop*. §5
explains why — wiring it would have halted the running paper desk, which this
same brief forbids.

No broker was connected, no credential was requested or handled, no order was
placed, nothing was deployed, and no risk limit was changed. ET Scalp remains
**paper-trading only**.

---

## 1. Starting state and git discipline

| | Required | Actual |
|---|---|---|
| Branch | `feature/python-engine-foundation` | `feature/python-engine-foundation` ✓ |
| Starting commit | `b7d792e` | `b7d792e` ✓ |
| Protected `main` | `9c10f72` | `9c10f72`, untouched ✓ |
| Commits amended or rewritten | none | none ✓ |

---

## 2. Files changed

### Modified (5)

| File | Lines | What changed |
|---|---|---|
| `src/lib/types.ts` | +161 −2 | `RestrictionConfidence`, `ProviderRestriction`, `AccountTransport`, `TransportPolicy`, `AutomationPosture`, `AutomationEligibility`, `ScopeRejection`; three optional fields on `BrokerAccount`; three optional fields on `ProviderPolicy`; `"provider"` added to `RiskScopeKind`; `rejections?` on `EffectiveRules` |
| `src/lib/compliance/providers.ts` | +175 | XM and Exness entries; FundedNext gains `kind` and three pending restrictions |
| `src/lib/risk/resolve.ts` | +84 −3 | `provider` in `SCOPE_PRECEDENCE` and `scopeChain`; `providerFor()`; `ResolveContext.providerId`; per-patch validation with rejections; `isSafe()` |
| `src/lib/risk/validate.ts` | +120 −1 | `validateOverride()` for partial overrides |
| `src/components/workspace/PositionControlWorkspace.tsx` | +3 | one badge tone for the new provenance source |

### Added (6)

| File | Purpose |
|---|---|
| `src/lib/compliance/eligibility.ts` | The permission model and its fail-closed decision functions |
| `src/lib/compliance/eligibility.test.ts` | 39 tests |
| `src/lib/compliance/providers.test.ts` | 25 tests |
| `src/lib/risk/resolve.test.ts` | 27 tests |
| `src/lib/risk/validate.test.ts` | 12 tests |
| `src/lib/desk/routing.test.ts` | 18 tests — D1 security preservation |

**Not touched:** `src/lib/desk/bot.ts`, `src/lib/desk/reduce.ts`,
`src/lib/sim/admit.ts`, `src/lib/sim/signals.ts`, `src/lib/metrics.ts`,
`src/lib/exness/*`, `drizzle/*`. The trading loop, the proposal path, the
ledger, the metrics window and every migration are exactly as they were.

---

## 3. Data-model changes

Every field added is **optional**. Nothing stored needs rewriting, and every
reader that does not know about a field behaves as before.

### 3.1 `BrokerAccount`

```ts
automationEligibility?: AutomationEligibility;  // permission (vs the switch)
transport?: AccountTransport;                   // "none" | "exness-rest" | "mt5-terminal"
marginUsed?: number;                            // margin committed
```

### 3.2 `AutomationEligibility` — the point of the phase

```ts
posture: "eligible" | "manual-only" | "read-only" | "unverified";
verified: boolean;
verifiedBy: string | null;
verifiedAt: string | null;
evidenceRef: string;
expiresAt: string | null;
acknowledgedRestrictions: RuleKey[];
notes?: string;
```

`automationEnabled` remains the operator's switch and its meaning is
unchanged. Eligibility is the permission that switch requires. Both must hold.

The default is not a value anyone writes — it is what `eligibilityOf()`
returns for an account that has no record: posture `unverified`, which is
manual-only. The default object is **frozen**, because it is handed to every
caller reading a pre-A1 desk and one mutation would otherwise grant permission
to all of them at once. There is a test for that.

### 3.3 `ProviderPolicy`

```ts
kind?: AccountKind;                                        // broker | prop-firm
transports?: Partial<Record<AccountTransport, TransportPolicy>>;
restrictions?: ProviderRestriction[];
```

### 3.4 `ProviderRestriction` — how a disputed term binds without being asserted

```ts
key: RuleKey;
statement: string;                 // prose, not a threshold
confidence: "verified" | "reported" | "disputed";
sourceRef: string;
appliesWhileUnverified: boolean;   // true everywhere in this build
```

This type exists for one reason: §1 of the brief requires FundedNext's
disputed policy to keep restricting, while §10 of Master 04B forbids
hardcoding the reported $50,000 figure as established fact. Both hold here.
The restriction says *"permitted only on accounts below a stated size
threshold… sources disagree on the threshold"*, carries confidence
`disputed`, and **restricts until an operator acknowledges it for that
account**. No code compares an account size against 50,000, and a test asserts
the statement contains no such number. Verification can lift a restriction; it
can never impose one retroactively, so the conservative reading governs by
construction.

### 3.5 Risk scope

`RiskScopeKind` gains `"provider"`. Override keys gain the form
`provider:<id>`. `EffectiveRules` gains `rejections?: ScopeRejection[]`.

---

## 4. Behaviour implemented

### 4.1 Automation eligibility (brief §1)

`automationPermitted(account, providers, now)` returns a permit or one of
fourteen distinct refusals. Every gate fails closed:

| Condition | Refusal |
|---|---|
| Account disabled | `account-disabled` |
| No eligibility record | `eligibility-missing` |
| Bad shape, unknown posture, non-date | `eligibility-malformed` |
| Eligible but unverified; verified with no verifier, date or evidence; expiry at or before verification | `eligibility-contradictory` |
| Expiry at or before now | `eligibility-expired` |
| Posture not `eligible` | `posture-unverified` / `posture-manual-only` / `posture-read-only` |
| Account names no provider | `provider-undeclared` |
| Provider has no policy, or registry empty | `provider-unknown` |
| Platform manual-only | `platform-restricted` |
| Provider distinguishes transports, account names none | `transport-undeclared` |
| Transport undeclared or manual-only | `transport-restricted` |
| A pending restriction not acknowledged | `provider-restriction-unacknowledged` |
| Permission holds, switch off | `operator-switch-off` |

**The provider is consulted before the switch**, so an operator who has
verified eligibility, set the posture to eligible and turned the switch on
still gets `platform-restricted` on XM. That is the brief's *"do not allow an
operator switch to override provider restrictions"*, and it is the test I
would point you at first.

### 4.2 Provider policies (brief §2)

- **XM** — manual-only on all four platforms, no `transports` map that could
  route around it, and one pending restriction carrying the Client
  Agreement's written-consent requirement. `ruleSourceHint` tells the operator
  to identify the contracting entity first.
- **Exness** — all four platform entries manual-only (this build drives no
  terminal); a `transports` map marking `exness-rest` potentially
  automation-capable and `mt5-terminal` manual-only; one pending restriction
  recording that which account types qualify for API access is undocumented.
- **Unknown providers fail closed**, including an empty registry.

**One design decision worth flagging.** Where a provider declares
`transports`, the transport governs and the platform entries describe the
terminal path only. I built the platform gate first and it refused Exness over
REST for being an MT5 account — true of the account and irrelevant to how it
is driven. Both gates are still present; which one applies depends on whether
the provider distinguishes transports.

### 4.3 Provider risk scope (brief §3)

Precedence, most specific first:

```
symbol  >  strategy  >  account  >  provider  >  global
```

The brief gave this as `strategy → account → provider → global`. **I kept
`symbol` at the top**, where it already was. Removing it would change the
resolution of existing desks, which the same section forbids; I read the
brief's list as naming the part under discussion rather than redefining the
whole chain. If that reading is wrong, it is a one-line change — say so.

`provider` sits between `account` and `global` precisely because above
`account` it would let a provider-wide default overwrite a limit an operator
set deliberately on one account. Six tests fix its position from both sides.

The provider is **derived from the resolved account** when not given
explicitly, so every existing call site gained the scope without being
changed.

**Conflict resolution** is unchanged in mechanism: first scope in the chain
that defines a field wins, provenance records which. **Absent overrides**
contribute nothing and the chain continues — identical to how an absent
account override already behaved, which is why desks with no provider keys
resolve exactly as before.

### 4.4 Malformed overrides (brief §3)

`validateOverride()` judges a *fragment* on intrinsic bounds only — wrong
type, not finite, outside the range the field can hold at all. It deliberately
does not judge relationships between fields, because an override is a fragment
and judging it against the defaults underneath would invent relationships the
operator never wrote.

A patch that fails validation is **discarded whole**, not field by field: a
record that failed is not trustworthy in any part, and taking the fields that
happened to parse would be choosing which half of a damaged record to believe.

**Be clear about what "safe rejection" means here.** `resolveRules` must
return a complete, renderable rule set, so the field does fall through to
whatever sits beneath the rejected patch. The safety is not in the number — it
is in `rejections`, which `isSafe()` reports and which a caller must treat as a
refusal to authorise automation. Returning a looser value *and saying nothing*
is the failure this guards against; returning a looser value while flagging
the resolution untrustworthy is the honest option available to a pure
function. **A1 adds the flag. A2 must act on it**, and that is listed in §8.

---

## 5. D1 security preservation — and one finding

### 5.1 What the tests prove

`src/lib/desk/routing.test.ts`, 18 tests, all required cases:

| Required by brief §4 | Test |
|---|---|
| Proposals cannot select arbitrary accounts | "ignores an accountId smuggled onto the proposal" |
| Strategy assignment is enforced | "refuses an account the strategy is not assigned to" |
| Disabled accounts are rejected | "refuses a disabled account" |
| Unassigned accounts cannot receive proposals | "refuses a strategy assigned to no account at all" |
| No implicit fallback to the selected account | "refuses when the selected account is ineligible, though another is not" |

The smuggling test is the strongest one. `Proposal` has no `accountId` field,
so the test attaches one anyway — naming the account the desk did *not*
resolve — and asserts the position still opens on the resolved account. A type
that forbids something is a promise to the compiler; a test that forbids it is
a promise about what runs.

### 5.2 A finding: the property is stronger than Master 04B described

Master 04B said the engine identifies a strategy and the desk resolves the
account. Reading the proposal path to write these tests, the engine's
`strategyId` turns out not to select anything at all — it is a **label**
recorded on the position's origin, and the desk routes by its own
`activeStrategyId`. So the engine cannot influence strategy selection either,
not only account selection. There is now a test pinning that.

This does not change the approved D1 design. It means the starting point is
better than the specification assumed, and §3.3 of Master 04B — strategy
assignments carrying per-account configuration — is still the work to do in
A3.

### 5.3 A test-quality finding worth recording

My first `routing.test.ts` fixture omitted `...over`, so every case silently
received the default assignment. Five tests failed, but three *passed for the
wrong reason* — they would have passed against a gate that ignored
`accountIds` entirely. A security regression test that cannot fail is worse
than no test, because it reports safety that was never checked. The fixture is
fixed and all 18 now exercise what they claim.

---

## 6. Migration assessment

**No migration was performed, and none is needed.** Phase A1 is additive in
the strict sense:

1. Every new field on `BrokerAccount`, `ProviderPolicy` and `EffectiveRules`
   is optional.
2. No stored field changed type, name or meaning.
3. No stored field was removed. `StrategyProfile.accountIds` is untouched, as
   §5 requires.
4. `DeskData` is unchanged — no `accountLoops`, no `schemaVersion`, no
   per-account loop state.
5. The only accessor-mediated default is `eligibilityOf()`, which reads a
   missing record as `unverified`. It follows the `DeskData.engine?` precedent
   already in the codebase.
6. New override keys (`provider:<id>`) are additive in the key space. No
   existing key changes and no stored value moves.

A desk stored at `b7d792e` loads at this commit and resolves identical rules.
That is asserted by test, not by inspection — see §7.3.

**`schemaVersion` was deliberately not added.** The Phase A specification
proposed it in A1. Since A1 turned out to need no shape change at all, adding
a version field now would be the only non-additive thing in an additive phase,
for a migration that does not yet exist. It belongs with A4, where the
shape-changing work is.

---

## 7. Test evidence

All commands run from the repository root at the committed tree.

### 7.1 Suites

| Check | Before (`b7d792e`) | After | Result |
|---|---|---|---|
| `npx tsc --noEmit` | clean | clean | **pass** |
| `npx vitest run` | 527 in 16 files | **648 in 21 files** | **pass**, +121 |
| `engine/.venv/Scripts/python.exe -m pytest` | 509 | **509** | **pass**, unchanged |
| `npm run build` | — | Build complete | **pass** |

Python is unchanged because Phase A1 touches no engine code.

### 7.2 New tests by area

| Area | Tests | Covers |
|---|---|---|
| Eligibility defaults and postures | 11 | missing record, frozen default, each posture |
| Evidence validation | 12 | malformed shapes, self-contradictions |
| Expiry | 4 | passed, exactly-now boundary, future, none |
| Provider gating | 12 | switch cannot override, unknown, undeclared, transports |
| Restrictions | 4 | none, partial, all acknowledged, verified not pending |
| Provider registry | 25 | XM manual-only, Exness transports, FundedNext disputed |
| Risk precedence | 27 | position from both sides, mixed scopes, derivation |
| Malformed overrides | 8 | rejection, whole-patch discard, `isSafe` |
| D1 routing | 18 | the five required properties |

### 7.3 Existing single-account behaviour

Three independent pieces of evidence:

1. **All 527 pre-existing TypeScript tests pass unmodified.** No existing test
   was changed, skipped, weakened or rewritten.
2. **An explicit equivalence test** — "gives the identical result with and
   without the provider step" resolves the same override set for an account
   with a provider and one without, and asserts the rule sets are equal.
3. **The trading loop was not edited.** `admit.ts`, `signals.ts`, `reduce.ts`
   and `bot.ts` have no diff. Nothing calls the eligibility gate yet, which is
   the subject of §8.

---

## 8. The decision held open

**`automationPermitted()` is not called by the trading loop.**

Wiring it into `accountGate` is Phase A2 in the approved sequence, and the
brief's §6 says not to begin A2. But §1 also says *"Automation must require
both operator enablement and verified eligibility"*, which is enforcement. The
two pull against each other, and the tie-breaker is a third requirement in the
same brief: *"Demonstrate that existing single-account paper behaviour remains
unchanged."*

Those cannot all hold at once. Every account on every stored desk — including
the live acceptance desk used for the Master 03.4.2 runs — has no eligibility
record, so it reads as `unverified`. Enforcing eligibility in the gate today
would refuse every one of them and halt the running paper desk.

The two ways out were to enforce and seed eligibility records for existing
accounts, or to build the gate and not call it. **Seeding records would be
pre-approving accounts** — it would manufacture the evidence the record exists
to hold, and it contradicts the standing project constraint not to pre-approve
any account. So the gate is built, fully tested, and not called.

**What that means concretely:** `automationEnabled` alone still authorises
simulated automation today, exactly as it did before this commit. The
permission model is real code with 39 tests and no effect on the loop.

**What A2 requires from you:** turning it on will halt automation on every
existing account until an eligibility record is entered for each. That is the
correct behaviour and it is a visible operational event, not a silent one. It
needs your go-ahead and probably a short window to record eligibility for the
acceptance desk first.

---

## 9. Security review

| Area | Assessment |
|---|---|
| Credentials | None requested, handled, stored or logged. No credential field was added — `credentialRef` was deferred to Phase D, where the table that gives it meaning lands. |
| Secrets exposure | No new endpoint, no new log line, no new diagnostic output. |
| Engine authentication | Untouched. |
| D1 replay protection | Untouched; `bot.ts` has no diff. |
| Desk authorization | Untouched. |
| Proposal validation | Untouched, and now covered by 18 additional regression tests. |
| Fail-closed behaviour | Every new gate denies on missing, unknown, malformed, contradictory or expired input. Tests assert each path, including an empty provider registry. |
| Privilege direction | Every new mechanism can only narrow permission. Nothing added can widen it. |
| Mutable shared state | The unverified default is frozen, with a test. |
| Attack surface | No network, filesystem or storage access added. All new code is pure functions over in-memory values. |

**The one thing a reviewer should check hardest** is the order inside
`automationPermitted`: the provider gate runs before the operator's switch. If
someone later reorders those for tidiness, a restricted account would report
`operator-switch-off` instead of the restriction. The behaviour would still be
correct — both gates must pass — but the reported reason would mislead. There
is a test fixing the order.

---

## 10. Unresolved decisions

| # | Item | Status |
|---|---|---|
| **A2 wiring** | Enforce eligibility in the trading loop | **Needs your go-ahead.** §8. Will halt automation on existing accounts until records are entered. |
| **Precedence reading** | `symbol` kept at the top of the chain | **Confirm.** §4.3. One line to change if you intended otherwise. |
| **D3** | XM automated execution | **Blocked.** Manual-only in the registry. Needs written consent and the contracting entity identified. |
| **D4** | FundedNext EA terms | **Blocked.** Restrictions carried as `disputed` / `reported`; the $50,000 figure is not hardcoded. |
| **D9** | Risk limits 250 / 8% | **Unapproved shipped defaults.** Not changed, not presented as approved. |
| **Q5** | Does the consecutive-loss streak reset at 00:00 UTC? | **Open.** Not part of A1. |
| **Q1/Q2** | Drawdown semantics and operator-visible reset | **Open.** |
| **—** | Exness demo environment | **Unknown.** Must be resolved before any live order. |
| **—** | Exness account-type eligibility | **Unknown**, and now recorded as a pending restriction. |

### The four categories (§11 of Master 04B)

| Category | Current contents |
|---|---|
| **Shipped defaults** | `dailyLossLimit: 250`, `maxDrawdownPct: 8` — unchanged, unapproved |
| **Provider constraints** | XM written consent; FundedNext size/add-on/configuration; Exness API permissions and one-account write keys |
| **User-approved risk settings** | **None.** D9 is open. |
| **Account-specific overrides** | `account:` and now `provider:` keys — supported, not populated |
| **Unresolved risk decisions** | D9, Q1, Q2, Q5 |

---

## Final position

Phase A1 is complete and additive. 648 TypeScript tests, 509 Python tests, a
clean typecheck and a successful build. No migration, no loop change, no
execution change, no credentials, no deployment, `main` untouched at
`9c10f72`.

The permission model that the whole multi-provider design rests on now exists
in code rather than in prose — and it is not switched on. Phase A2 is where
that decision gets made, and it is yours.

Awaiting approval. A2 has not been started.
