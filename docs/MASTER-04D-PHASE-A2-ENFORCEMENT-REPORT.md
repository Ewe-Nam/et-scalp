# Master 04D — Phase A2: automation eligibility and provider enforcement

**Status: implemented, tested locally, NOT deployed.**

This build remains **paper-trading-only**. Nothing here places a broker order,
connects to a broker, or stores a credential.

---

## 1. Commits

| | |
|---|---|
| Starting commit | `cf37ab2663b41adf58b5b45e27e0c8f8ef6a319b` |
| Branch | `feature/python-engine-foundation` |
| Protected baseline | `main` at `9c10f72`, untouched |
| Final commit | `e7d154391ae12393d8a28eebfafc816f87e8c9e4` |

### Reconciliation against the last reviewed 04C.3 state

The brief named `1f8314b` as the reviewed 04C.3 state. HEAD was three commits
past it. All three were produced in this session and none touches the
TypeScript admission or eligibility surface:

| Commit | What it changed |
|---|---|
| `c0b55a2` | the 04C.3 report only — recorded the hold on the evidence store |
| `73474f3` | `engine/` Python only — the desk check-in log line and its tests |
| `cf37ab2` | `.gitignore` only — widened to `.env*` |

Working tree was clean before implementation began.

---

## 2. Files changed

> **Corrected 2026-12-21 (Master 04D.1).** The line counts in the tables below
> were originally written from memory and several were wrong — the new test
> file was given as +488 when the actual diff is +647. Every figure here is now
> taken from `git diff --numstat cf37ab2 e7d1543`.
>
> **Superseded in part.** §4 below describes the stored desk owner as the
> trusted operator. That remains true, but at the time of this report *any*
> first contact could establish that owner, including an engine poll or
> proposal on a desk no operator had opened. Master 04D.1 corrected it; see
> `docs/MASTER-04D.1-SESSION-BOUND-OWNER-REPORT.md`.

### Production code

| File | Lines | What |
|---|---|---|
| `src/lib/sim/admit.ts` | +153 −6 | the enforcement itself: eligibility gate, operator guard, risk-safety checks, new block reasons |
| `src/lib/sim/signals.ts` | +16 | `providers` and `operatorId` on `SignalInput`, threaded into the admission context |
| `src/lib/desk/engine.ts` | +29 −1 | proposal path supplies the registry and the trusted operator; two new refusal reasons mapped and labelled |
| `src/lib/engine/types.ts` | +15 | `automation-not-permitted` and `unsafe-risk-config` added to `DeskRejection` |
| `src/lib/desk/reduce.ts` | +16 | **context propagation only** — `advance()` carries an operator; passed to `generateSignals` |
| `src/lib/desk/bot.ts` | +8 −1 | **context propagation only** — reads `this.owner()` and passes it to `advance()` |

`reduce.ts` and `bot.ts` are the two files §8 permits to change for "strictly
necessary justified context propagation". Neither contains a decision. The
full diff of both is twenty-four added lines, all of them plumbing and the comments
explaining where the identity comes from.

### Tests

| File | Lines | What |
|---|---|---|
| `src/lib/sim/admission-enforcement.test.ts` | +647 (new) | the 37 Phase A2 cases |
| `src/lib/sim/admission-fixtures.ts` | +133 (new) | test-only fixtures (see §13) |
| `src/lib/sim/signals.test.ts` | +26 −5 | fixture account made genuinely eligible |
| `src/lib/desk/engine.test.ts` | +22 −2 | same, plus an `advance` wrapper supplying the operator |
| `src/lib/desk/reduce.test.ts` | +12 −2 | same |
| `src/lib/desk/routing.test.ts` | +30 −2 | account factory now builds eligible accounts |

No existing assertion was deleted, weakened or skipped. The changes to the
four existing suites give their fixture accounts a genuine, account-bound
eligibility record, because strict enforcement means an account without one
can no longer open anything — without that, every suite would fail at the new
gate and prove nothing about the gate it was written for.

### Files NOT changed

Confirmed untouched: `src/lib/desk/metrics.ts`, `src/lib/desk/ledger.ts`,
`src/lib/exness/`, `drizzle/`, `src/lib/compliance/` (the eligibility model
itself), any broker execution path, any evidence persistence.

---

## 3. Admission architecture, before and after

### Before

`accountGate()` decided eligibility with one predicate:

```ts
const eligible = (a) => strategy.accountIds.includes(a.id) && a.enabled && a.automationEnabled;
```

Then `status === "Connected"`. Then it resolved risk rules:

```ts
const { rules } = resolveRules(...);   // `rejections` destructured away
```

The compliance model from Master 04B and 04C — `automationPermitted()`,
`providerPermits()`, `unresolvedRestrictions()` — existed and was wired into
the **readiness and compliance screens**, but **nothing in the trading
admission path called it**. An account could be shown as "Compliance review
required" on one page and open a simulated position on the next tick.

### After

The order of `accountGate()` is now:

1. Strategy assignment, `enabled`, `automationEnabled` — unchanged, and still
   the **selection** predicate.
2. `status === "Connected"` — unchanged.
3. **Trusted operator established** — new. Null refuses.
4. **`automationPermitted(account, ctx.providers, now, { operatorId })`** —
   new. Covers the eligibility record, its posture, its expiry, the provider's
   platform or transport policy, and account-bound evidence for every
   restriction the policy leaves standing.
5. **`isSafe(effective)`** on the resolved account-scoped rules — new.
6. Existing risk, exposure, frequency, cooldown and spread controls —
   unchanged.

`symbolGate()` gained its own `isSafe()` check, because the symbol tier is
resolved separately and can carry its own rejected patch.

### Why the eligibility gate sits *after* selection, not inside `eligible()`

Folding it into the predicate would have made an ineligible account invisible
to the selector, and `allowAnyEligibleAccount: true` would have quietly moved
on to the next account in the strategy. That is exactly the cross-account
fallback §3.D forbids. Placed after selection, an eligibility refusal is
terminal and names itself.

This is tested: *"does not fall back to another account when the selected one
is ineligible"*.

---

## 4. How the authenticated operator reaches the decision

The identity is the **desk owner**, read from Durable Object storage.

`src/lib/desk/bot.ts` writes it on first contact and **never overwrites it**:

```ts
const deskId = new URL(request.url).searchParams.get("desk");
if ((await this.owner()) === null) {
  this.deskId = deskId;
  await this.ctx.storage.put("deskId", deskId);
}
```

That value originates in `src/app/api/desk/route.ts`, which takes it from the
resolved session (`session.user.id`) and never from a request body. The
Durable Object is not addressable from outside the Worker, and its own name is
`idFromName(userId)` — so the stored id always equals the DO's own name.

Both entry paths then carry it:

- **Tick path**: `bot.ts` reads `await this.owner()` and passes it to
  `advance(priced, now, Math.random, owner)`, which passes it to
  `generateSignals`, which puts it in the admission context. `advance()` has
  exactly one non-test caller, so there is no second route in.
- **Proposal path**: `bot.ts` already resolved `const owner = await this.owner()`
  and passed it to `decideProposal` as `deskId`. `admitProposal` now uses that
  same value as `operatorId`. The proposal's own `deskId` field is checked
  *against* it (`wrong-desk`) and is never used as the identity.

### A distinction from Master 04C.3 that is worth stating plainly

04C.3 deliberately **refused** to derive the operator from the desk id when
*writing* evidence, and that is still the case — `applyCommand` takes its
operator from the session, via `CommandContext`, and the engine poll path
cannot supply one.

This phase uses the desk id when *evaluating* eligibility. These are not in
conflict, and the reason is the direction of trust:

- Writing evidence is an **assertion** ("I, the operator, verified this"). It
  needs the identity of whoever is making the assertion right now, which only
  a live session can supply.
- Evaluating eligibility asks **whose desk is this** — which is a property of
  the desk, established once from an authenticated session, and the same
  answer whether a tick, an alarm or a proposal is asking.

An engine reaching the poll route can only name a desk it holds a grant for
(`engine_desk_grant`) that also exists (`deskExists`), with a 403 on either
failure. So the stored desk id is always a real operator's user id that the
operator themselves granted. It is never a value the engine chose.

**No blocker was hit here.** The identity was available on the existing
authenticated path and no new trust mechanism was invented.

---

## 5. Both entry paths enforce the same decision

Both call the same `accountGate()` on the same `AdmissionContext` shape. The
simulated generator passes `allowAnyEligibleAccount: true` and the proposal
path `false`; that affects *selection* only, and the eligibility gate runs
after selection either way.

Tested, with actual results:

- the signal generator cannot bypass eligibility — **passes**
- an engine proposal cannot bypass eligibility — **passes**
- both paths refuse the same account for the same stated reason
  (`automation-not-permitted` / control `eligibility-missing` on the proposal
  path; `eligibility-missing` from the gate on the signal path) — **passes**
- no fallback to an unrelated account — **passes**
- the engine cannot choose a different account by changing proposal fields —
  **passes**

---

## 6. Provider-specific enforcement — actual results

All against the real `SEED_PROVIDERS` registry, not a fixture.

| Case | Result | Refusal |
|---|---|---|
| XM on MT5, fully evidenced | refused | `platform-restricted` |
| FundedNext with its disputed restriction unevidenced | refused | `restriction-unverified` |
| Exness over `exness-rest`, evidenced | **admitted** | — |
| Exness over `mt5-terminal`, identically evidenced | refused | `transport-restricted` |
| Exness REST with no account-specific evidence | refused | `restriction-unverified` |
| Unknown provider id | refused | `provider-unknown` |
| Empty provider registry | refused | `provider-unknown` |
| Exness with no transport declared | refused | `transport-undeclared` |
| No provider declared at all | refused | `provider-undeclared` |

XM remains manual-only and MT5 support does not infer permission. FundedNext's
disputed restrictions remain restrictive and acknowledgement alone never
resolves one (tested separately). Exness REST and MT5 terminal are evaluated
as distinct transports over the same account. The disputed $50,000 threshold
was not hardcoded anywhere; nothing in this change reads an account size.

---

## 7. Risk override safety — actual results

`resolveRules()` returns a complete rule set even when it rejects a patch,
because the Effective Rules panel has to render something. A rejected patch
falls through to the scope underneath, which is usually **looser** than what
the operator wrote. Both call sites previously destructured `{ rules }` and
discarded `rejections`, so a malformed account override silently authorised
trading on global defaults.

Both sites now check `isSafe()`:

| Case | Result |
|---|---|
| malformed account-scoped override | refused, `unsafe-risk-config` |
| the same desk with no override | admitted, rules identical to defaults |
| valid higher-priority override (`riskPerTrade: 0.25`) | admitted, value retained |
| malformed symbol-scoped override | no position opened |
| existing valid configuration | calculations unchanged (`toEqual` on the whole rule set) |

Precedence (symbol → strategy → account → provider → global) is unchanged; no
risk limit was altered and no new default limit was introduced. The refusal
names the scopes to check so the operator knows which override to open.

---

## 8. Existing-position management — verified explicitly

The gate controls **admission of new positions only**. Tested on a desk whose
account has had its eligibility record removed, with one open position:

| Case | Result |
|---|---|
| new entry refused while eligibility is refused | **passes** |
| the open position is still managed by the tick | **passes** — still present and marked after `advance()` |
| the open position can still be closed through the normal lifecycle | **passes** — `closePosition` removes it |
| no new position appears while eligibility is refused | **passes** — count stays at 1 |

---

## 9. Test results — exact counts

| Check | Command | Result |
|---|---|---|
| New enforcement suite | `npx vitest run src/lib/sim/admission-enforcement.test.ts` | **37 passed**, 0 failed |
| Full Vitest suite | `npx vitest run` | **814 passed**, 25 files, 0 failed, 0 skipped |
| Full Python suite | `pytest -q` (engine) | **526 passed** in 1.62s |
| TypeScript typecheck | `npx tsc --noEmit` | **exit 0**, no output |
| Production build | `npm run build` | **`Build complete.`**, exit 0 |

The suite before this phase was 777 passing; it is now 814. The 37 added are
the new file. No test was removed.

### Mutation check

To confirm the new tests actually bite rather than passing vacuously, the
eligibility refusal and the account-scope risk-safety check were each disabled
(`if (false && ...)`) and the suite re-run:

- **24 of 37 failed** under mutation.
- **37 passed** again after restoring from backup.

### Coverage against §7's required cases

All 35 required cases are covered, plus two added during implementation
(see §10). Eligibility 10/10 · provider policies 7/7 (plus "no provider
declared") · risk safety 5/5 · entry-path parity 5/5 · existing positions 4/4 ·
regression 4/4.

---

## 10. A real gap found and closed during implementation

The first draft of the operator test used an account on a provider that states
restrictions, and it passed. A second case was then written against a provider
that states **no** restrictions, with `operatorId: null`. It **failed**:
admission returned `ok`.

The cause: `automationPermitted()` needs the operator in order to attribute
evidence, so it reports a missing operator only while there *is* evidence to
attribute. An account whose provider leaves nothing standing has none, and a
desk that could not say whose it was would have admitted it — contrary to §3.E.

Fixed by guarding at the admission gate, before the record is read:

```ts
if (ctx.operatorId === null) {
  return { kind: "blocked", reason: "automation-not-permitted",
           refusal: "account-unidentified", ... };
}
```

Placed in `admit.ts` rather than in `src/lib/compliance/eligibility.ts`, so
this is enforcement in the admission path — not a second eligibility
implementation and not a change to the compliance model.

---

## 11. Explicit confirmations

- **No account was pre-approved.** No eligibility record was created, no
  account was marked eligible, and no evidence was generated for any real
  account. Existing accounts with missing eligibility records are now
  ineligible for new automated entries, as the brief requires. The operator
  must enter genuine account-specific information through the supported
  workflow before automation is permitted.
- **No evidence-store redesign and no migration.** The existing
  `AutomationEligibility` and `RestrictionEvidence` structures are read as they
  stand. No table was added, no append-only store introduced, no replacement or
  invalidation logic redesigned, no migration written. The existing record
  remains **mutable** and is described here as **tamper-recorded**, not
  tamper-evident, append-only or immutable. The mutability decision remains
  open and held for architectural review.
- **No production deployment.** Nothing was deployed. No acceptance test was
  run against the production desk. No production account, risk limit,
  eligibility record, credential or session was modified.
- **No live execution.** No broker connection, no order placement, no
  credential storage. Paper-trading-only is unchanged.
- **Scope held.** No A3, A4, A5, A6 or A7 work. No MT5 terminal integration,
  no Exness REST execution, no XM or FundedNext connection, no new accounts, no
  change to risk limits.

---

## 12. Not run / not verified

- **No browser verification.** The change is in pure admission logic covered by
  unit tests; the UI was not exercised and no screenshot was taken.
- **No deployed verification of any kind.** Everything in §9 is a local unit
  or build result. None of it is evidence that the deployed Worker behaves
  this way, and none of it should be described as deployed verification.
- **Durable Object behaviour is not integration-tested.** The project has no
  `@cloudflare/vitest-pool-workers`, so every TypeScript test is a
  pure-function test. The identity propagation in `bot.ts` is verified by
  reading the code and by testing the functions it calls, **not** by running a
  Durable Object.

---

## 13. A note on the test fixture module

`src/lib/sim/admission-fixtures.ts` is imported only by `*.test.ts` files and
never by application code, so it does not reach a bundle. It builds plain
objects for tests to pass in; there is no path from it to the Durable Object,
and it cannot make an account eligible in a running desk. It exists because
four suites now need a genuinely eligible account and four hand-written copies
of that record would drift apart.

It is flagged here because it is a new non-test-suffixed file in `src/`, which
is outside the shape of the other changes.

---

## 14. Remaining blockers and open decisions

1. **The evidence store is mutable.** Held for architectural review by the
   operator's decision of 2026-12-21 (`c0b55a2`), and §5 of this brief forbids
   touching it. Enforcement did not require changing it: the gate reads the
   current record and refuses when it is missing, malformed, expired,
   unattributed or bound to another account. But a record that can be rewritten
   is a record whose history lives only in the journal.
2. **The Exness demo-environment restriction remains unresolved**, and
   therefore restrictive. Unchanged by this phase.
3. **Every existing real account is now ineligible for new automated entries**
   until its operator enters genuine eligibility information. This is the
   intended effect of strict enforcement and was explicitly authorised, but it
   is an operational change that takes effect the moment this is deployed.
4. **No deployment is authorised.** A2 must be reviewed first.

---

## 15. Completion

| §11 criterion | Status |
|---|---|
| Both entry paths enforce eligibility and provider gates | Met |
| Unsafe risk configuration cannot authorise an entry | Met |
| Missing or invalid evidence fails closed | Met |
| Authenticated operator identity trusted and correctly propagated | Met |
| Existing positions remain manageable | Met, tested explicitly |
| No account automatically pre-approved | Met |
| All regression checks pass | Met — 814 Vitest, 526 pytest, tsc, build |
| Report documents implementation and limitations | This document |

Stopping after Master 04D. A3, A4 and later phases not begun. Awaiting review
and explicit approval before any deployment or operational acceptance test.
