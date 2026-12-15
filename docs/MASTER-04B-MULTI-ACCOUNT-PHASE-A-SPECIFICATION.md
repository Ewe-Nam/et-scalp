# Master 04B — Multi-account architecture decisions and Phase A specification

**Specification only. Phase A has not been implemented.** No file under
`src/`, no migration, no Durable Object behaviour, no execution path and no
risk limit was changed. No broker was connected, no credential was requested
or handled, nothing was deployed.

ET Scalp remains **paper-trading only**.

---

## 0. Starting state, verified

| | Required by §1 | Actual |
|---|---|---|
| Branch | `feature/python-engine-foundation` | `feature/python-engine-foundation` ✓ |
| Starting commit | `9e3bc78` | `9e3bc78566078c3684f1a3027a09b509c6ad5c0e` ✓ |
| Working tree | — | clean ✓ |
| Protected `main` | `9c10f72` | `9c10f729666a0f50688585b1b0dafae23582196d` ✓ |

Evidence markers carry forward from Master 04A: **[CODE]** read from this
repository at `9e3bc78`; **[OFFICIAL]** from a provider's own document;
**[THIRD-PARTY]** from commentary; **[ASSUMPTION]** my inference.

### 0.1 Three findings that change the plan

The audit for Master 04A read the account model, the loop and the provider
registry. Preparing this specification meant reading the *decision path*, and
it turned up three things that make Phase A materially smaller and safer than
04A estimated. They are stated here because they change what should be built.

**(1) Strategy-bound routing is already about 70% built.**
`StrategyProfile.accountIds: string[]` already exists **[CODE:
`src/lib/types.ts:229`]**, and the admission gate already enforces it:

```ts
const eligible = (a: BrokerAccount) =>
  strategy.accountIds.includes(a.id) && a.enabled && a.automationEnabled;
```
**[CODE: `src/lib/sim/admit.ts:161-162`]**

D1 is not a new mechanism. It is the completion of one that exists, is
enforced, and is covered by tests **[CODE: `src/lib/sim/signals.test.ts`,
`src/lib/desk/engine.test.ts`]**.

**(2) The security property D1 must preserve is already written down, and
already implemented.** `accountGate` takes `allowAnyEligibleAccount`, and its
docstring states the reasoning **[CODE: `src/lib/sim/admit.ts`]**:

> *"The generator falls back to the first eligible account when the selected
> one will not do… The proposal path does not: an engine proposal landing on
> an account the operator was not looking at, and whose limits are not the
> ones on screen, is exactly the silent choice that must not happen."*

§3's requirement that a strategy cannot route itself to an arbitrary account
is therefore not a new control to invent. It is an existing, deliberate,
documented one to **extend without weakening**.

**(3) There is already a precedent for schema migration without a version
field.** `DeskData.engine?: DeskEngineState` is optional *specifically*
because desks stored before Master 03 do not carry it, and every reader goes
through `engineState()`, which reads a missing value as unbound **[CODE:
`src/lib/desk/types.ts`]**. Its comment says why:

> *"a desk that silently stopped taking paper entries after a deploy would be
> the worst possible migration."*

This matters for §6. Additive, optional, accessor-mediated fields need no
migration at all. An explicit version field is still required — but for the
one change that genuinely rewrites shape, not for all of Phase A.

---

## 1. Final decisions

### D1 — Strategy-bound account routing · APPROVED

The engine identifies a strategy. The Durable Object resolves
`strategyId → authorised accountId → provider adapter`. `Proposal` does **not**
gain an unrestricted `accountId`.

### D2 — Provider policy entries for brokers as well as prop firms · APPROVED

`SEED_PROVIDERS` extends to Exness and XM. Provider policy never grants
execution permission; it only ever constrains it.

### D5 — Provider scope in the risk-rule architecture · APPROVED

`RiskScopeKind` gains `provider`. Precedence is defined in §5.

### D6 — Per-account loop state in one Durable Object · APPROVED

Option B. Not one Durable Object per account. The single-selected-account
execution assumption does not survive as the final architecture.

### D7 — Exness via its REST/WebSocket Trader API · APPROVED

Not forced through an MT5 terminal. XM and FundedNext remain MT5 adapter
candidates, subject to §9 and §10.

### D8 — UTC 00:00 daily risk boundary, established before account-specific
daily limits · APPROVED

Semantics specified in §11. Not implemented in this task.

### D3, D4, D9 — unresolved

Carried in §9, §10 and §12. None may be defaulted into an approval.

---

## 2. Decision flow

The resolution chain, end to end. Everything after the engine boundary is
inside the Durable Object's trusted path.

```
  Python engine (outbound only)
        │  proposal { proposalId, strategyId, symbol, direction,
        │             entryType, entryPrice, stopLoss, takeProfits,
        │             regime, setupScore, createdAt, expiresAt }
        │  — carries NO accountId, by design
        ▼
  ┌─────────────────────────────────────────────────────────────┐
  │ DURABLE OBJECT — sole owner of everything below             │
  │                                                             │
  │  1. Engine authentication        (agent token; existing)    │
  │  2. Desk binding check            (existing)                │
  │  3. Idempotency / replay claim    (existing: ledgerKey +    │
  │       blockConcurrencyWhile atomic put)                     │
  │                                                             │
  │  4. STRATEGY RESOLUTION                   ← D1, new work    │
  │       strategyId → StrategyProfile                          │
  │       unknown id             → reject  no-strategy          │
  │       accountIds empty       → reject  no-eligible-account  │
  │                                                             │
  │  5. ACCOUNT RESOLUTION                    ← D1, new work    │
  │       candidates = accounts where                           │
  │         strategy.accountIds.includes(id)                    │
  │         && enabled && automationEnabled                     │
  │         && automationEligibility.posture === "eligible"     │
  │         && status === "Connected"                           │
  │       zero candidates        → reject                       │
  │       one candidate          → proceed                      │
  │       many candidates        → §4.3 multi-assignment rule   │
  │                                                             │
  │  6. PROVIDER POLICY GATE                  ← D2, new work    │
  │       provider policy → account eligibility → strategy      │
  │       assignment → effective execution permission           │
  │       missing / unknown policy → FAIL CLOSED                │
  │                                                             │
  │  7. SYMBOL + CONTRACT RESOLUTION          ← new work        │
  │       canonical symbol → account.symbolMap → brokerSymbol   │
  │       contract specs for THAT account only                  │
  │       missing specs          → refuse, never guess          │
  │                                                             │
  │  8. RISK GATE   (per-account state and effective limits)    │
  │       resolveRules(defaults, overrides, {                   │
  │         symbol, strategyId, accountId, providerId })        │
  │       computeMetrics(account, its positions, its trades)    │
  │       halts: daily-loss | max-drawdown | consecutive-losses │
  │       blocks: open positions, setups, trades/hour,          │
  │               orders/minute, spread, exposure               │
  │                                                             │
  │  9. DECISION + JOURNAL  (account-tagged)                    │
  │ 10. EXECUTION INSTRUCTION issued           ← Phase E        │
  │       named account, broker symbol, volume, idempotency key │
  └─────────────────────────────────────────────────────────────┘
        │  instruction (polled by the engine; the Worker never
        │  initiates a connection to the laptop)
        ▼
  Provider adapter: Exness REST  |  MT5 terminal (one per account)
        │  receipt
        ▼
  Durable Object reconciles. Broker is the source of truth.
```

Steps 1–3, 8 and 9 exist today. Steps 4–5 exist in part (§0.1). Steps 6, 7 and
10 are new.

---

## 3. Strategy-to-account resolution design (D1)

### 3.1 What exists

| Piece | State |
|---|---|
| `StrategyProfile.accountIds: string[]` | **exists** **[CODE: types.ts:229]** |
| Assignment enforced in the gate | **exists** **[CODE: admit.ts:162]** |
| Unknown strategy rejected | **exists** — `no-strategy` **[CODE: admit.ts]** |
| Unassigned strategy rejected | **exists** — `no-eligible-account`; tested **[CODE: signals.test.ts:401]** |
| Disabled account rejected | **exists** — `a.enabled` |
| Engine cannot pick the account | **exists** — `Proposal` has no `accountId`; `allowAnyEligibleAccount: false` on the proposal path |
| Risk uses the resolved account's own state | **exists** — `computeMetrics(account, mine, theirs, …)` |
| Decision and position tagged with the account | **exists** — `SimulatedPosition.accountId`, `ClosedTrade.accountId` |
| Idempotency account-safe | **exists in form** — see §3.4 |
| Automation eligibility verified independently | **MISSING** — `automationEnabled` is an operator switch, not a verified permission |
| Provider policy consulted at decision time | **MISSING** |
| Resolution across *several* assigned accounts | **MISSING** — one account per step |
| Contract specs applied after resolution | **MISSING** — `SymbolMapping` has no specs |

### 3.2 What changes

**Add `automationEligibility` to `BrokerAccount`** as a record, not a boolean:

```ts
export type AutomationPosture =
  | "eligible"        // independently verified; automation permitted
  | "manual-only"     // provider or account terms forbid automation
  | "read-only"       // monitoring only
  | "unverified";     // DEFAULT. Never permits automation.

export interface AutomationEligibility {
  posture: AutomationPosture;
  /** Who recorded it. Operator-entered; never derived from a default. */
  verifiedBy: string | null;
  /** When. Null until verified. */
  verifiedAt: string | null;
  /** Operator-supplied reference to the written evidence. */
  evidenceRef: string;
  /** Re-verification date, if the provider's terms are time-bound. */
  expiresAt: string | null;
  notes?: string;
}
```

`automationEnabled` stays as the operator's switch. Eligibility is the
*permission the switch requires*. Both must be true, and eligibility must be
`"eligible"` and unexpired, for automated execution. **An account whose
eligibility is `"unverified"` is manual-only, whatever the switch says.**

This is the §4C constraint from Master 04A made structural: *"Do not enable
automation merely because the account uses MT5."*

**Extend `eligible()` in `accountGate`:**

```ts
const eligible = (a: BrokerAccount) =>
  strategy.accountIds.includes(a.id) &&
  a.enabled &&
  a.automationEnabled &&
  automationPermitted(a, now) &&          // new: eligibility record
  providerPermits(a, providers, now);     // new: D2 policy gate
```

Both new predicates **fail closed**: a missing eligibility record, a missing
provider policy, an unknown provider id or an expired verification all return
false.

### 3.3 Can a strategy be assigned to multiple accounts?

**Investigated, as §3 requires.** `accountIds` is already a list, the UI
already offers checkboxes per account **[CODE:
`src/components/workspace/StrategyWorkspace.tsx:343-348`]**, and a test
already covers two **[CODE: `engine.test.ts:304`]**. So the model permits it
today — but the loop collapses it to one account per step, deliberately
**[CODE: `admit.ts`]**:

> *"One account per step. Trading several at once from a single loop is how a
> desk ends up with correlated risk it never sized for."*

**Recommendation: permit multi-assignment, with three conditions.**

1. **Each assignment is a distinct, independently identifiable
   configuration.** Not a shared strategy pointed at N accounts. §3's
   FundedNext requirement is explicit that *"distinct strategy identity alone
   is not sufficient proof of different configurations. The actual
   configuration must be independently represented and verifiable."* So the
   assignment carries the configuration:

```ts
export interface StrategyAssignment {
  id: string;
  strategyId: string;
  accountId: string;
  /** This assignment's own parameters. Never shared by reference. */
  config: StrategyAssignmentConfig;
  /** Hash of `config`, for proving two assignments differ. */
  configFingerprint: string;
  enabled: boolean;
  /** Per-assignment compliance state; stricter than the account's. */
  compliance: AssignmentComplianceState;
  createdAt: string;
  updatedAt: string;
}
```

   `configFingerprint` is what makes "different configurations" *verifiable*
   rather than asserted. Two assignments of the same strategy whose
   fingerprints match are, by FundedNext's reported rule, not permitted on two
   accounts of that provider — and the desk can now detect that rather than
   trust it.

2. **One decision per (strategy, account) per step.** The correlated-risk
   warning in `admit.ts` stands. Resolving to several accounts means several
   independent decisions, each through the full gate with its own limits — not
   one decision fanned out. A global rule may still cap total concurrent
   exposure across accounts (§7).

3. **`accountIds` becomes derived, not authoritative.** Keep the field as a
   read-through of `assignments` for one release so existing desks and tests
   keep working, then retire it. This follows the `engine?` precedent (§0.1):
   additive first, removal later.

### 3.4 Idempotency stays account-safe

Today the ledger key is `ledgerKey(proposal.proposalId)` **[CODE:
`src/lib/desk/bot.ts`]**, and the claim is atomic:

```ts
await this.ctx.storage.put({ state: result.data, [key]: entry });
```

with the whole claim-decide-persist sequence inside `blockConcurrencyWhile`,
*because* an outbound D1 journal write would otherwise leave a window where
two copies of one request could both pass the "is this id new?" check
**[CODE: bot.ts]**.

When one proposal can resolve to several accounts, one proposal id maps to
several decisions. **The ledger entry must therefore hold the set of
per-account outcomes, not a single outcome** — keyed by proposal id still, so
a replay returns the same verbatim answer, with each account's result inside
it. Changing the key to `proposalId:accountId` would be wrong: it would let
the same proposal id be re-submitted and resolve to a *different* account set
without tripping the conflict check.

The existing `classifyClaim` fingerprint comparison stays as it is, and the
conflict path — *"Same name, different trade"* — keeps refusing loudly.

---

## 4. Provider policy and risk precedence (D2, D5)

### 4.1 Provider policy registry extended

`SEED_PROVIDERS` holds only FundedNext **[CODE:
`src/lib/compliance/providers.ts`]**, and its header already names the
extension path: *"append a `ProviderPolicy` to `SEED_PROVIDERS`. No other file
needs to change."*

Two tensions to resolve in Phase A:

- `providerId` is documented *"Null for broker accounts"* **[CODE:
  types.ts]**. It must become non-null for Exness and XM.
- `ComplianceProfile` is documented *"Present on prop-firm accounts"*
  **[CODE: types.ts]**. Broker accounts need an eligibility record too — which
  is what §3.2's `automationEligibility` provides, on *every* account,
  independent of `compliance`.

Seed entries, with the posture each must carry:

| Provider | `kind` | MT5 | MT4 | cTrader | Match-Trader | REST |
|---|---|---|---|---|---|---|
| **FundedNext** | prop-firm | automation-capable *(existing)* | automation-capable *(existing)* | manual-only *(existing)* | manual-only *(existing)* | n/a |
| **XM** | broker | **manual-only** | **manual-only** | n/a | n/a | n/a |
| **Exness** | broker | manual-only | manual-only | n/a | n/a | **automation-capable, subject to verified API and account permissions** |

XM is manual-only on every platform until written consent is verified (§9).
Exness's automation posture attaches to the REST transport, not to MT5 — a
distinction the current `PlatformPolicy` shape cannot express, so
`ProviderPolicy` gains a `transports` map alongside `platforms`.

### 4.2 Policy precedence

As §4 requires:

```
provider policy → account eligibility → strategy assignment
                → effective execution permission
```

Resolution rules:

1. Each stage can only **narrow**, never widen. A provider marked manual-only
   cannot be overridden to automated by an account setting.
2. Account eligibility may be **stricter** than the provider default. An
   Exness account whose API permissions are unverified is manual-only even
   though the provider policy permits automation.
3. A strategy assignment may be **stricter** still (disabled, or
   compliance-restricted) but never looser.
4. **Missing or unknown at any stage → no automated execution.** An unknown
   `providerId`, an absent policy entry, an absent eligibility record, an
   expired verification: all fail closed.
5. The effective permission is recorded with its **provenance** — which stage
   produced the restriction — matching the existing `Provenance` pattern in
   `resolveRules` **[CODE: `src/lib/risk/resolve.ts`]** so the UI can explain
   *why* an account is manual-only.

### 4.3 Risk override hierarchy with provider scope (D5)

Today **[CODE: `src/lib/risk/resolve.ts`]**:

```ts
export const SCOPE_PRECEDENCE: RiskScopeKind[] =
  ["symbol", "strategy", "account", "global"];
```

with `RiskScopeKind = "global" | "account" | "symbol" | "strategy"` **[CODE:
types.ts:308]** — note it already differs from `RuleScopeKind`, which *does*
have `"provider"` **[CODE: types.ts:110]**. D5 closes that asymmetry.

**Proposed precedence, most specific first:**

```
symbol  >  strategy  >  account  >  provider  >  global
```

`provider` sits between `account` and `global`: more specific than a desk-wide
default, less specific than a decision made about one account. This is the
only placement consistent with §5's requirement that *"a provider-level change
cannot silently overwrite account-specific risk decisions"* — above `account`,
it would do exactly that.

**Conflict resolution.** Unchanged in mechanism: the first scope in the chain
that defines a field wins, and every other field falls through. The resolver
already returns per-field provenance, so a field taken from the provider scope
will say so.

**Absent overrides.** A provider with no override contributes nothing and the
chain continues to `global`. Identical to how an account with no override
behaves today — no new branch.

**Malformed or conflicting values — fail closed.** `src/lib/risk/validate.ts`
exists **[CODE]** and must be extended to the provider scope. Fail-closed here
means: a provider override that fails validation is **not applied and not
silently dropped**. The resolution refuses, the account is treated as
restricted, and the desk raises an alert. Falling back to the global default
would be fail-*open* — a malformed tighter limit would silently become a
looser one.

**Worked examples.**

*Example A — Exness, no provider override.*
Global `dailyLossLimit: 250`. No provider or account override.
→ 250, provenance `global`. Unchanged from today.

*Example B — FundedNext, provider tightens, account tightens further.*
Global 250; provider `fundednext` → 150; account `fn-25k` → 100.
→ **100**, provenance `account`. The provider's 150 does not overwrite the
account's deliberate 100. This is §5's central requirement.

*Example C — FundedNext, provider tightens, account has no override.*
Global 250; provider `fundednext` → 150; no account override.
→ **150**, provenance `provider`.

*Example D — XM, provider override malformed.*
Provider `xm` → `dailyLossLimit: -40`. Validation fails.
→ Resolution **refuses**; the account is restricted and an alert is raised.
Not 250.

*Example E — strategy beats provider.*
Provider `fundednext` → `maxOpenPositions: 4`; strategy override → 2.
→ **2**, provenance `strategy`. Strategy is more specific.

**Persisted representation and migration.** `RiskOverrideMap` is
`Record<string, Partial<RiskRuleSet>>` keyed by `scopeKey(kind, key)`, i.e.
`"account:acc-1"`, `"global"` **[CODE: resolve.ts]**. Adding `provider` adds
keys of the form `"provider:fundednext"`. **No existing key changes, no stored
value moves, and a desk with no provider keys resolves exactly as it does
today.** This is the cheapest part of Phase A and the reason to do it now
rather than retrofit it: the key space is additive, but only while nothing
else is being migrated at the same time.

---

## 5. Multi-account data model

### 5.1 Keep unchanged

`BrokerAccount`'s existing fields; `SimulatedPosition.accountId`;
`ClosedTrade.accountId`; `loggedBreaches` keyed `accountId:ruleKey` **[CODE:
`src/lib/desk/types.ts`]** — already account-scoped; the `ComplianceProfile`
shape, which already carries `program`, `phase`, `accountSize`, `platform`,
`region`, `eaAddon`, `vpsAddon`, `rulesConfirmed`, `lastVerified`,
`ruleSourceRef` and `reviewState` **[CODE: types.ts]** and covers nearly all of
§10.

### 5.2 Add to `BrokerAccount`

| Field | Type | Why |
|---|---|---|
| `transport` | `"exness-rest" \| "mt5-terminal" \| "none"` | Exactly one execution path per account. Structural defence against double execution. |
| `marginUsed` | `number` | §3 of Master 04A requires margin; only `freeMargin` exists. |
| `automationEligibility` | `AutomationEligibility` | §3.2. The permission `automationEnabled` requires. |
| `credentialRef` | `string \| null` | Opaque pointer to a credential record. **Never the credential.** |
| `contractSpecs` | `ContractSpec[]` | §7 of Master 04A. Volume cannot be computed without them. |

### 5.3 Extend `SymbolMapping`

Today: `id`, `canonical`, `brokerSymbol` **[CODE: types.ts:20]**. Add per
account:

```ts
export interface ContractSpec {
  canonical: string;
  brokerSymbol: string;
  contractSize: number;
  tickSize: number;
  tickValue: number;
  digits: number;
  minVolume: number;
  maxVolume: number;
  volumeStep: number;
  stopLevelPoints: number;
  /** Where these came from and when. Never assumed. */
  source: "broker-terminal" | "provider-api" | "operator-entered";
  fetchedAt: string | null;
}
```

**An account with no contract spec for a symbol must refuse to size an order,
not guess.** This is the single highest-consequence correctness requirement in
the whole master: a strategy sizing with another provider's contract size
places an order of the wrong magnitude.

### 5.4 Per-account loop state (D6)

Replace the singular pair with a map, keeping the old fields readable:

```ts
export interface AccountLoopState {
  accountId: string;
  botState: BotState;
  /** Assignments active for this account. */
  assignmentIds: string[];
  connection: ConnectionStatus;
  lastHeartbeat: number;
  /** Why this account stopped, if it did. Does not affect others. */
  halt: { reason: HaltReason; message: string; since: number } | null;
  /** Counters reset at the UTC boundary — see §11. */
  dailyAnchor: number;
}
```

`DeskData` gains `accountLoops: Record<string, AccountLoopState>`.
`botState`, `activeStrategyId` and `selectedAccountId` **stay** — the first as
a desk-wide rollup, the latter two as the UI's current selection, which is
genuinely view state once the loop no longer depends on them. That is the
honest resolution of the comment currently on those fields **[CODE:
`src/lib/desk/types.ts`]**: they became bot properties only because the loop
had nothing else to read, and this gives the loop something else to read.

### 5.5 Explicitly do not add

- A second trading-loop owner, in any form.
- `accountId` on `Proposal`.
- Positions keyed by anything other than `accountId`.
- A shared mutable strategy object referenced by several assignments —
  §3.3 requires each assignment's configuration to be independently
  represented.

---

## 6. Durable Object state, migration and rollback (D6)

### 6.1 The risk

One key holds everything: `storage.get<DeskData>("state")` /
`storage.put("state", data)` **[CODE: `src/lib/desk/bot.ts:63,69`]**. A bad
migration loses accounts, strategies, positions, closed trades, journal
references, risk overrides and account bindings **together**.

### 6.2 Two classes of change, and only one needs a migration

**Additive, optional, accessor-mediated** — `automationEligibility`,
`transport`, `marginUsed`, `credentialRef`, `contractSpecs`, provider override
keys. These follow the `engine?: DeskEngineState` precedent exactly **[CODE:
`src/lib/desk/types.ts`]**: declare optional, read through an accessor that
gives a safe default, never write unless set. **A desk stored today keeps
working untouched.** The safe default is always the restrictive one —
a missing `automationEligibility` reads as `"unverified"`, i.e. manual-only.

**Shape-changing** — `accountLoops`, and the retirement of `accountIds` in
favour of `assignments`. This one needs the full apparatus below.

### 6.3 The ten requirements of §6

1. **Explicit schema versioning.** `DeskData.schemaVersion?: number`, absent
   meaning 1. Added as an *additive* change in Phase A, before any
   shape-changing migration — so the version field itself never needs
   migrating.
2. **Recoverable backup key and lifecycle.**
   `backup:v<from>:<timestamp>` holding the pre-migration `DeskData` verbatim.
   Retained for a fixed number of successful ticks after the migration, then
   deleted. Never more than two backups retained.
3. **Migration from the current schema.** A pure `migrate(data, from, to)`
   function with no I/O, so it is unit-testable against real captured desk
   blobs. Not a method on the Durable Object.
4. **Idempotency.** Keyed on `schemaVersion`. Running `migrate` twice is a
   no-op the second time. The migration must be safe to re-enter after a crash
   at any point.
5. **Interrupted-migration recovery.** Backup write, migration and state write
   all inside one `blockConcurrencyWhile`, ending in a **single**
   `storage.put({ state, [backupKey], … })` — the same atomicity the proposal
   ledger already relies on **[CODE: bot.ts]**. There is then no moment at
   which the backup exists without the state, or the new state without the
   backup.
6. **Rollback.** Restore the backup key to `state` and reset `schemaVersion`.
   Operator-initiated, never automatic — an automatic rollback loop on a
   migration that fails deterministically would thrash.
7. **Backup verification.** Read the backup back and compare counts —
   accounts, strategies, positions, closed trades, override keys — against the
   pre-migration values **before** writing the migrated state. A mismatch
   aborts.
8. **Preservation.** Positions, journal references, closed-trade history, risk
   settings and overrides, strategy assignments and account bindings all
   survive. Proven by test, not by inspection (§13).
9. **If backup or validation fails.** The migration does not proceed. The desk
   **continues to run on the old schema**, raises an alert, and refuses new
   automated execution until an operator intervenes. It does not retry in a
   loop and it does not proceed unbacked. A desk that keeps paper-trading on
   the old schema is a far better failure than one that migrates unbacked.
10. **Tests.** §13.

**Not implemented in this task**, as §6 requires.

---

## 7. Account isolation (§6 of the brief)

### 7.1 Already isolated **[CODE]**

Balance and equity per account; positions filtered `p.accountId === account.id`;
closed trades filtered `t.accountId === account.id`; `computeMetrics` run per
account with that account's own rules; per-account risk overrides via the
`account` scope; halts returned carrying `accountId`; breach logging keyed
`accountId:ruleKey`.

### 7.2 Not isolated today

`botState` is desk-wide; `selectedAccountId` is singular; alerts are a flat
list; the journal is desk-wide; connection state is per-account in `status`
but there is no per-account recovery state.

### 7.3 Requirements

1. Every item §6 of the brief lists — connection state, balance and equity
   snapshots, open positions, pending orders, risk counters, daily loss,
   drawdown, consecutive losses, order-frequency counters, strategy
   assignments, execution permissions, journal references, idempotency
   records — is keyed by `accountId` and read only through an account-scoped
   accessor. No global read of any of them.
2. **A halt is account-scoped by default.** Escalation to other accounts
   happens *only* when a rule explicitly declares itself global. Silent
   escalation is the failure mode to design against.
3. **A provider outage halts that provider's accounts only.** An Exness REST
   outage must not stop an MT5-backed FundedNext account, and an MT5 terminal
   crash must not stop Exness.
4. **Exactly one execution transport per account** (§5.2), so one intent
   cannot be executed twice by two paths.
5. **Cross-account credential use is structurally impossible**: every
   credential record carries its `account_id` and every use path asserts the
   match (§12).

---

## 8. Exness REST and MT5 adapter boundaries (D7)

### 8.1 What actually exists — stated precisely, as §7 requires

**[CODE: `src/lib/exness/`]** — `client.ts`, `sign.ts`, `sign.test.ts`,
`types.ts`, plus `src/app/api/exness/status`.

| Piece | State |
|---|---|
| Ed25519 signing | **Implemented and tested** — `signRequest`, `importSigningKey`, `sha256Base64url`, `SIGN_VERSION` **[CODE: `sign.ts`, `sign.test.ts`]** |
| Credential loading from env | **Implemented** — `credentialsFrom(env)` **[CODE: `client.ts:65`]** |
| Read client | **Implemented** — `ExnessReader` **[CODE: `client.ts:158`]** |
| Response types | **Implemented** — including `ExnessOrder`, `ExnessPosition`, `OrderState`, `OrderReason`, and `OrderType` with `"sltp"` **[CODE: `types.ts`]** |
| **Order placement** | **NOT IMPLEMENTED.** The request function hard-codes GET and takes no method **[CODE: `client.ts`]** |
| **Order modify / cancel / close** | **NOT IMPLEMENTED** |
| **Server Events consumption** | **NOT IMPLEMENTED** |
| **Idempotency key handling** | **NOT IMPLEMENTED** |
| **Reconciliation** | **NOT IMPLEMENTED** |

Worth stating plainly, because it is easy to misread: `types.ts` *does* type
orders, positions and the `sltp` order object. That reflects what the **read**
endpoints return, not a write path. **Typed is not implemented.** The
integration is read-only by construction, and §7's warning — *"Do not assume
the REST integration is production-ready merely because documentation or
scaffolding exists"* — is exactly right.

### 8.2 Exness adapter boundary

The adapter must preserve, per §7: Ed25519 signing (**exists, reuse — do not
reimplement**); account-scoped write credentials (full access covers exactly
one account **[OFFICIAL, via `LIVE-EXECUTION-SCOPE.md` citing the Exness API
Developer Portal]** — a constraint that works *for* isolation); IP-pinnable
credentials where supported; idempotency; server-side SL/TP objects;
execution confirmation; position reconciliation; error handling (extend
`ExnessFailure` **[CODE: `client.ts:35`]** to write failures); credential
isolation.

**Boundary:** the adapter translates an *instruction already authorised by the
Durable Object* into signed REST calls and returns a receipt. It makes no
admission decision, applies no risk rule, and never chooses an account. The
Durable Object remains the execution authority.

**Asynchrony is the real design constraint.** Exness mutations return an ACK
plus an `operation_id`, with the result arriving via Server Events
**[OFFICIAL, via `LIVE-EXECUTION-SCOPE.md`]**. So "the order was accepted" and
"the order was filled" are two separate events, and the instruction ledger
must model both. MT5's synchronous return does not. **One adapter interface
cannot hide this difference honestly** — the ledger must be async-shaped, and
the MT5 adapter completes both transitions at once.

### 8.3 MT5 adapter boundary

**[THIRD-PARTY — MQL5 community; no official MetaQuotes statement found]** One
terminal per process; every call after `initialize()` goes to that terminal;
concurrency requires separate terminal installations in separate folders with
separate Python processes; without an explicit `path` the package may attach
to the wrong terminal, including the Strategy Tester's.

Requirements:

1. **One OS process per MT5 account.** Not threads.
2. **Each process asserts its identity after `initialize()`** — terminal path,
   login and server — against the account it was started for, and **refuses to
   trade on a mismatch**. This is the cross-account attribution defence and
   gets its own test (§13).
3. The adapter polls the Durable Object for instructions. **The Worker never
   initiates a connection to the laptop** — Master 02's constraint, unchanged.
4. The engine does not become a loop owner: it polls, executes an authorised
   instruction, and reports a receipt.

### 8.4 Laptop shutdown

If the laptop sleeps mid-instruction, the desk cannot know whether the order
reached the broker. **An unreconciled instruction blocks further automation on
that account** until reconciliation against the broker's own history. It is
never retried. The broker is the source of truth. There is no clever solution
here, only a conservative one.

---

## 9. XM — unresolved (D3)

**[OFFICIAL — XM Client Agreement / XMGlobal Client Agreement]** Clients may
not use automated software, algorithms, trading signals or trading strategies
other than those XM makes available on its Electronic Trading Platform,
**without XM's prior written consent**.

**[THIRD-PARTY]** Commentary sites widely claim EAs are freely permitted. They
contradict the agreement and each other. Per §9: *"Do not treat third-party
commentary as provider authorization."*

**Design:**

- `automationEligibility.posture` defaults to `"unverified"` → manual-only.
- Provider policy marks every XM platform `manual-only` (§4.1).
- Read-only monitoring where technically and contractually permitted.
- Automation becomes possible only when an operator records written consent:
  `posture: "eligible"`, `verifiedBy`, `verifiedAt`, `evidenceRef`. **Nothing
  derives this.**
- The **contracting entity** must be identified first — XM operates multiple
  regulated entities with different agreements. Record it on the account; an
  account with no identified entity cannot reach `"eligible"`.

**Unknowns, unchanged:** which entity governs the operator's account; whether
consent is per-account or per-client; whether XM offers any API (**no evidence
found — assumed terminal-only [ASSUMPTION]**); XM's symbol naming and contract
specifications (**not verified — §5.3 must not be populated from
assumption**).

---

## 10. FundedNext — unresolved (D4)

**[THIRD-PARTY, policy most cited dated 8 September 2026]** EAs reportedly
permitted only on accounts **under $50,000**; MT4/MT5 only; separate
non-refundable paid add-on; identical configurations across one's own accounts
not allowed; no switching manual↔automated across challenge and funded stages;
grid banned; bots designed to pass challenges prohibited. **At least two
sources contradict the cap.** Unresolved.

**Per §10, the disputed $50,000 threshold is NOT hardcoded as fact.** It is
represented as a provider-level *restriction pending verification*:

```ts
export interface ProviderRestriction {
  key: RuleKey;
  /** What the restriction is believed to be. */
  statement: string;
  /** "verified" | "reported" | "disputed" — never silently "verified". */
  confidence: "verified" | "reported" | "disputed";
  sourceRef: string;
  /** While unverified, the restriction applies. Fail closed. */
  appliesWhileUnverified: true;
}
```

A `reported` or `disputed` restriction **still restricts**. Verification can
only ever *lift* a restriction, never impose one retroactively — so the
conservative reading governs by construction, without the number being
asserted as fact anywhere.

**Mapping to what exists [CODE]:**

| §10 requirement | Existing primitive |
|---|---|
| MT5 platform eligibility | `PlatformPolicy.automation` |
| Challenge vs funded classification | `ComplianceProfile.phase` |
| Account-size restrictions | `ComplianceProfile.accountSize`, `ProviderPolicy.accountSizes` |
| EA add-on status and evidence | `ComplianceProfile.eaAddon`, `ruleSourceRef`, `lastVerified`; `RuleKey: ea-addon-confirmed` |
| Distinct strategy configurations | `RuleKey: strategy-identity-required` + §3.3 `configFingerprint` |
| Strategy allocation limits | new, per-assignment |
| Compliance eligibility and review | `ComplianceProfile.reviewState`, `RuleKey: account-eligibility-review` |
| Manual-only fallback | `automationEligibility.posture` (§3.2) |

Almost all of it exists. The gap is enforcement at decision time, and the
`configFingerprint` that makes distinctness verifiable.

`FUNDEDNEXT_DISCLAIMER` **[CODE]** stays quoted verbatim wherever a profile is
created or edited. No FundedNext account is pre-approved. Restrictions are
never bypassed.

---

## 11. UTC daily risk accounting (D8)

### 11.1 What exists

```ts
const DAY_MS = 24 * 60 * 60 * 1000;
const today = closed.filter((t) => now - new Date(t.closedAt).getTime() <= DAY_MS);
```
**[CODE: `src/lib/metrics.ts`]** — a **trailing 24-hour window**, not a
calendar day. `dailyLossUsed`, `trades`, `wins`, `losses`, `winRate`,
`avgWin`, `avgLoss`, `profitFactor` and `consecutiveLosses` all read that same
`today` set. `maxDrawdownPct` does **not** — it runs over the full closed-trade
history.

The operator decision recorded in `docs/RISK-POLICY-DECISIONS.md` **[CODE]**
is that this becomes a calendar-day control resetting at **00:00 UTC**.

### 11.2 Exact semantics

1. **Boundary.** A trading day is `[00:00:00.000Z, 24:00:00.000Z)`. Computed
   from epoch milliseconds only — `floor(ms / DAY_MS)` — with no timezone
   library and no local-time conversion.
2. **Attribution of realised P&L.** A closed trade belongs to the UTC day of
   its **`closedAt`**, not its `openedAt`. This matches the current field used
   for filtering and keeps a loss attributed to the day it was realised.
3. **Trades opened before midnight, closed after.** They count on the
   **closing** day, from (2). A position open across the boundary therefore
   contributes nothing to the old day's realised figure after it rolls, and
   its full realised result to the new day.
4. **Open-position unrealised losses.** Today `dailyLossUsed` includes
   `Math.min(0, unreal)` — unrealised losses count against the daily limit
   **[CODE: metrics.ts]**. **This behaviour is preserved.** An open losing
   position contributes to the current UTC day regardless of when it was
   opened. The alternative — only counting realised — would let a desk hold a
   large loser across the boundary and start the new day unconstrained.
5. **Deposits, withdrawals, commissions, swaps, fees.** Not modelled today;
   `ClosedTrade.pnl` is a single figure. The specification requires: fees,
   commissions and swaps are **part of realised P&L** and count toward the
   daily limit. Deposits and withdrawals are **equity events, not P&L** —
   they change `equity` (and so the drawdown denominator, `maxDd / equityBase`
   **[CODE: metrics.ts:110]**) but never the daily loss figure. Without that
   separation a withdrawal would read as a loss and halt the account.
6. **Restart and delayed data.** The boundary is derived from `closedAt`
   timestamps, not from a counter the desk increments, so it is **stateless
   and restart-safe**: recomputing after a restart gives the same answer.
   `AccountLoopState.dailyAnchor` (§5.4) is a cache for display, never the
   source of truth. Trades arriving late, after the boundary, are attributed
   by their own `closedAt` — so a late arrival credits the *previous* day and
   can retroactively breach it. That must raise an alert, not silently pass.
7. **Duplicate trade-history events.** Deduplicate on the broker's own trade
   or deal identifier, held per account. `SimulatedPosition` already carries a
   ticket; the reconciliation ledger (§12) holds the broker reference. A
   closed trade whose broker reference is already present is **not counted
   twice**, and the attempt is journalled.
8. **Independence across accounts.** `computeMetrics` already takes one
   account's trades **[CODE]**. Each account carries its own daily figure. No
   account's boundary, counters or halt affects another's.

### 11.3 Auditability

A reset changes **no stored data**. It is a *window* over the closed-trade
history, not an operation on it. No journal entry and no closed trade is ever
erased, amended or hidden by a reset. This follows from making the window
derived rather than stored, and it is the strongest reason to keep it derived.

### 11.4 Consecutive losses — still open

`consecutiveLosses` reads the same `today` set **[CODE: metrics.ts]**, so it
inherits whatever the window is. Whether a losing streak *should* reset at
00:00 UTC is a separate operator decision, open as question 5 in
`docs/RISK-POLICY-DECISIONS.md` **[CODE]** and **not decided by D8**. Phase A
must make the two windows independently configurable rather than silently
coupling them.

**Not implemented in this task**, as §8 requires.

---

## 12. Security design

Carried forward unchanged **[CODE, Masters 02/03]**: the Worker never
initiates a connection to the laptop; FastAPI binds `127.0.0.1`; the agent
token is a Worker secret and an `engine/.env` entry, never in Git, logs, React
or diagnostics; verification fails closed; replay protection lives in D1 and
in Durable Object storage, not an in-memory Map.

Added for multi-account:

1. **Account authentication is separate from engine authentication.** The
   agent token says *which engine*. A credential says *which account*. Neither
   substitutes for the other. An engine authorised for desk X cannot use
   account Y's credential.
2. **Prefer local credential handling.** For MT5 the terminal already holds
   the login. The target is that **no MT5 password exists in ET Scalp at
   all** — the operator logs the terminal in themselves and the agent attaches
   to an already-authenticated terminal. This also satisfies the standing
   instruction not to request credentials.
3. **Encrypt what must be stored.** Exness needs a signing key the Worker can
   reach, so it cannot be laptop-local. Encrypted at rest, with a fingerprint
   stored for identity checks. Never returned by any endpoint, diagnostics
   included.
4. **Scope keys as narrowly as the provider allows.** Exness full-access keys
   cover exactly one account **[OFFICIAL, via `LIVE-EXECUTION-SCOPE.md`]** —
   use that, plus the allowed-IP list.
5. **Revocation is a state, not a deletion.** Disconnecting revokes, stops
   automation and keeps the audit trail.
6. **Never log an authentication payload.** Extends the existing rule to
   broker credentials and signed headers.
7. **Cross-account credential use structurally impossible**: each credential
   record carries `account_id`; every use path asserts the match.

### 12.1 Proposed D1 tables — **not implemented in this task**

**`0005_account_credentials`** — `account_id` (PK), `desk_id`, `provider`,
`transport`, `secret_ciphertext`, `secret_fingerprint`, `created_at`,
`rotated_at`, `revoked_at`. Every read scoped by `desk_id`.

**`0006_execution_instruction`** — instruction id, account id, proposal id,
idempotency key, `issued_at`, `acknowledged_at`, `reconciled_at`,
`broker_ref`, `operation_id` (Exness async), terminal identity, state. Models
the existing `0003_engine_authorization` ledger **[CODE: `drizzle/`]**, which
already refuses replays.

Existing migrations are `0000`–`0004` **[CODE]**; there is **no accounts table
in D1** — accounts live in the Durable Object blob, which is why credentials
need new tables rather than a column.

### 12.2 Audit logging

Every account resolution, every eligibility refusal, every provider-policy
restriction and every instruction transition is journalled with its
`accountId` and its provenance. A refusal must be as legible as an
acceptance — the current `AdmissionBlock` union **[CODE: `admit.ts`]** is the
right model and gains new members for the eligibility and provider gates.

---

## 13. Implementation sequence and per-module specification

### 13.1 Phases

| Phase | Content | Depends on |
|---|---|---|
| **A1** | Additive model: `automationEligibility`, `transport`, `marginUsed`, `credentialRef`, `schemaVersion`; provider registry extended; provider risk scope. **No shape change.** | — |
| **A2** | Enforcement: eligibility and provider gates in `accountGate`; fail-closed accessors; new `AdmissionBlock` members | A1 |
| **A3** | Strategy assignments with `configFingerprint`; `accountIds` becomes derived | A1; D1 |
| **A4** | Per-account loop state; backup, migration, rollback | A1, A3; **the only shape-changing step** |
| **A5** | Contract specs and per-account symbol resolution | A1 |
| **A6** | UTC daily accounting (D8) | A1 |
| **A7** | UI: Add Account workflow, account list, eligibility surfaces | A1–A3 |
| **B** | MT5 connection and account discovery, **read-only** | A2, A5 |
| **C** | Provider adapters (Exness read first) | B |
| **D** | Credential storage and `0005` | A1, C |
| **E** | Instruction ledger, receipts, reconciliation, `0006` | A4, C, D |
| **F** | Paper/demo integration tests | E |
| **G** | Compliance verification and controlled demo execution | F; **D3, D4, D9** |
| **H** | Production-readiness assessment | G |

A1 is deliberately first and deliberately boring: it is the whole of the cheap
work, it changes no behaviour, and it needs no migration.

### 13.2 Per-module specification

**`src/lib/types.ts`** — *Purpose:* shared model. *Dependencies:* none.
*Reuse:* `BrokerAccount`, `ComplianceProfile`, `RiskScopeKind`,
`StrategyProfile`. *Change:* add `AutomationPosture`,
`AutomationEligibility`, `ContractSpec`, `StrategyAssignment`,
`ProviderRestriction`; add the five `BrokerAccount` fields; add `"provider"`
to `RiskScopeKind`. *Risks:* every consumer type-checks against this — a
required field breaks compilation across the app, so **all new fields are
optional**. *Tests:* type-level only; behaviour tested at use sites.
*Migration:* none (additive optional).

**`src/lib/risk/resolve.ts`** — *Purpose:* scope precedence and provenance.
*Reuse:* `scopeChain`, `scopeKey`, `resolveRules`, the `Provenance` return.
*Change:* insert `provider` between `account` and `global` in
`SCOPE_PRECEDENCE` and `scopeChain`; add `providerId` to `ResolveContext`; add
a `labelFor` case. *Risks:* precedence is the heart of risk resolution —
placing `provider` above `account` would silently override account decisions,
the exact failure §5 names. *Tests:* §14 precedence matrix. *Migration:* none;
`RiskOverrideMap` keys are additive.

**`src/lib/risk/validate.ts`** — *Change:* validate provider-scope overrides;
a malformed override **refuses and alerts**, never falls back. *Risks:*
fail-open is the danger — a dropped tighter limit silently becomes looser.
*Tests:* malformed provider override → refusal, not the global default.

**`src/lib/compliance/providers.ts`** — *Reuse:* `SEED_PROVIDERS`, `policy()`,
the disclaimers. *Change:* add Exness and XM; add a `transports` map; add
`ProviderRestriction[]` with the FundedNext items at `reported`/`disputed`.
*Risks:* the file's own header warns it is a seed, not fact — restrictions
must carry confidence, never silent `verified`. *Tests:* XM manual-only on
every platform; unknown provider fails closed; a `disputed` restriction still
restricts.

**`src/lib/sim/admit.ts`** — *Purpose:* the admission gate. *Reuse:*
`accountGate`, `eligible()`, `allowAnyEligibleAccount`, the `AdmissionBlock`
union, `computeMetrics` per account. *Change:* extend `eligible()` with
`automationPermitted` and `providerPermits`; resolve several assigned accounts
as several independent decisions; add block reasons
`automation-not-eligible`, `provider-restricted`, `contract-specs-missing`.
*Risks:* **this is the highest-risk file in Phase A.** It is the single point
where a mistake permits execution that should have been refused. Every new
predicate fails closed. *Tests:* the largest block of §14. *Migration:* none.

**`src/lib/sim/signals.ts`** — *Reuse:* `describeEntryBlock`, the existing
`strategy.accountIds.includes(account.id)` check at line 93. *Change:* read
assignments; explain the new refusals in operator language. *Risks:* an
unexplained refusal is an operator calling it a bug. *Tests:* each new block
reason yields a distinct, human message.

**`src/lib/desk/types.ts`** — *Change:* add `schemaVersion?`,
`accountLoops?`, `assignments?`; keep `botState`, `activeStrategyId`,
`selectedAccountId`. *Reuse:* the `engine?` optional-plus-accessor precedent.
*Risks:* this is `DeskData` — the blob. *Migration:* A1 additive; A4
shape-changing.

**`src/lib/desk/bot.ts`** — *Reuse:* `blockConcurrencyWhile`, the atomic
`storage.put({ state, [key]: entry })`, `ledgerKey`, `classifyClaim`, the
fingerprint comparison. *Change:* migration-on-load guarded by
`schemaVersion`; ledger entries hold per-account outcomes (§3.4). *Risks:*
migration-on-load runs on every cold start — it must be idempotent and cheap
when already current. *Tests:* §14 migration block. *Migration:* §6.

**`src/lib/desk/reduce.ts`** — *Change:* per-account halts; account-scoped
alerts; assignment commands. *Risks:* `selectedAccountId` is referenced at
several points including account deletion **[CODE: reduce.ts:206-207]** —
removing it would break deletion. Keep it. *Tests:* a halt on A leaves B
running.

**`src/lib/metrics.ts`** — *Change:* UTC-day window; fees/commissions/swaps in
realised P&L; deposits/withdrawals as equity events; broker-reference
deduplication; decouple the consecutive-loss window. *Risks:* every risk halt
reads this; the drawdown denominator is `equityBase` and a deposit moves it.
*Tests:* §14 boundary block. *Migration:* none — the window is derived.

**`src/lib/exness/client.ts`** — *Change:* **none in Phase A.** Write paths
are Phase C. *Reuse at that point:* `signRequest`, `credentialsFrom`,
`ExnessFailure`, the response types.

**`src/components/accounts/*`, `src/components/compliance/*`** — *Reuse:*
`AccountEditor`, `AccountCard`, `AccountDetailsDrawer`,
`ComplianceProfileStep`, `AccountBadges`, `ComplianceDetails` **[CODE]**.
*Change:* §14's workflow. *Risks:* §9 of Master 04A — do not redesign
unrelated screens.

---

## 14. UI workflow

**Add Account** — a sequence that cannot end early:

1. **Provider** — Exness, XM, FundedNext, Other.
2. **Platform / transport** — from the provider's policy. Manual-only options
   are shown *with that posture*, never hidden.
3. **Account identity** — identifier, server, currency, leverage, type.
   Masked by default, as `accountId`'s docstring already requires **[CODE]**.
4. **Compliance** — the existing `ComplianceProfileStep`, extended.
5. **Automation eligibility** — posture, evidence reference, verifier, date.
   **Leaving it unverified creates a manual-only account.** The relevant
   disclaimer is quoted verbatim.
6. **Risk limits** — per-account overrides, defaulting to global, showing
   provenance including any provider-scope value.
7. **Review** — states the automation posture in plain words, and *why*
   (which stage of §4.2 produced it).

Automation is **off** on creation in every path.

**Account list** — provider, nickname, masked identifier, platform,
transport, account type, balance, equity, connection state, and **automation
eligibility and automation status as two separate indicators**, plus the
active risk profile. The two indicators are separate precisely because
"permitted" and "switched on" are different facts and conflating them is how
an ineligible account gets automated.

**Strategy assignment** — the existing checkbox list **[CODE:
`StrategyWorkspace.tsx:343`]** extended so each ticked account gets its own
configuration panel and shows its `configFingerprint`, with a visible warning
when two assignments of one provider share a fingerprint (§10).

No unrelated dashboard screens are touched.

---

## 15. Test matrix

All offline and deterministic unless marked. Existing suites — 527 TypeScript
tests, 509 Python — must stay green; §13 of the brief requires proving
existing single-account behaviour intact.

**Strategy-to-account routing**
- A strategy cannot select an arbitrary account: a proposal naming a strategy
  assigned to A never opens on B.
- Unknown `strategyId` → `no-strategy`.
- Unassigned strategy → `no-eligible-account` *(exists: signals.test.ts:401)*.
- Disabled account rejected.
- `allowAnyEligibleAccount: false` on the proposal path still refuses to fall
  back *(regression guard for the property in §0.1)*.
- Multi-assignment: one proposal, two assigned accounts, two independent
  decisions each through its own limits.
- Two assignments with identical `configFingerprint` on one provider → flagged.

**Automation eligibility**
- Missing eligibility record → manual-only *(fail closed)*.
- `automationEnabled: true` + `posture: "unverified"` → refused.
- Expired verification → refused.
- Only `posture: "eligible"`, unexpired, plus the switch, permits execution.

**Provider policy**
- XM manual-only on every platform.
- Unknown `providerId` → fail closed.
- A `disputed` restriction still restricts.
- Provider policy cannot be widened by an account setting.
- FundedNext account at or above the reported size cap → refused while the
  restriction is unverified.

**Risk precedence**
- Full matrix for `global / provider / account / strategy / symbol`.
- Examples A–E of §4.3, each asserting both value and provenance.
- Provider override does **not** overwrite an account override.
- Malformed provider override → refusal and alert, **not** the global default.
- A desk with no provider keys resolves exactly as today *(regression)*.

**Account isolation**
- Halt on A leaves B trading.
- Positions never attributed across accounts.
- Closed trades, metrics, alerts and journal filter by `accountId`.
- A global rule halts both **only when declared global**.
- An Exness transport outage does not halt an MT5 account, and vice versa.

**UTC daily reset**
- A trade closing at `23:59:59.999Z` and one at `00:00:00.000Z` fall on
  different days.
- A trade opened before midnight and closed after counts on the closing day.
- An open losing position counts against the current day.
- A deposit changes equity and drawdown denominator but not daily loss.
- A withdrawal does not read as a loss.
- Commissions and swaps count toward the daily limit.
- Recomputing after a restart gives the identical figure.
- A late-arriving trade attributed to the previous day raises an alert.
- Daily figures independent across accounts.
- Consecutive-loss window independently configurable from the daily window.

**Trade-history deduplication**
- The same broker reference ingested twice counts once and is journalled.

**State migration**
- Old-schema desk loads and runs unmigrated *(the `engine?` precedent)*.
- Migration is idempotent; running twice is a no-op.
- Backup verified before the state write; count mismatch aborts.
- Interruption at any point leaves a recoverable state.
- Rollback restores accounts, strategies, positions, closed trades, overrides,
  assignments and bindings.
- Backup or validation failure → desk keeps running on the old schema, alerts,
  refuses new automated execution, does not retry in a loop.
- New-schema restart preserves everything.

**Symbols and contracts**
- One canonical symbol maps to different broker symbols per account.
- Volume computed with A's specs is never applied to B.
- An account with no contract spec **refuses to size**, never guesses.

**Exness adapter** *(Phase C+)*
- Idempotency key replayed → one order.
- A write credential for account A cannot be used for B.
- A revoked credential refuses.
- No endpoint returns a secret, diagnostics included.
- No log line contains a credential or an authorisation header.
- Async ACK then Server Event: both ledger transitions recorded.

**MT5 adapter failure and recovery** *(Phase B+)*
- `initialize()` attaching to the wrong path/login/server → **refuses to
  trade** *(the cross-account attribution defence)*.
- Disconnected terminal → blocked instruction, never a silent skip.
- An unreconciled instruction blocks further automation on that account.
- Agent restart does not re-execute instructions.
- Expired instruction refused.

**Live, Phase G only**
- A broker-side SL/TP fires while the client is disconnected. The simulated
  desk demonstrates this; **that proves nothing about any real broker**, and
  the qualification in `MASTER-03.4.2` §10.4 applies to each provider
  separately.

---

## 16. Items requiring further user approval

| # | Item | Status |
|---|---|---|
| **D3** | XM automated execution | **Blocked.** Needs XM's written consent and the contracting entity identified. Design is manual-only until then. |
| **D4** | FundedNext EA terms | **Blocked.** Sources contradict. Restrictive reading governs; the $50k figure is represented as `disputed`, not fact. |
| **D9** | Risk limits 250 / 8% | **Unapproved shipped defaults.** Not presented as approved; not changed. Must be settled before account-specific risk settings are finalised. |
| **Q5** | Does the consecutive-loss streak reset at 00:00 UTC? | **Open** (`RISK-POLICY-DECISIONS.md`). Not decided by D8. |
| **Q1/Q2** | Drawdown semantics; operator-visible drawdown reset | **Open.** `maxDrawdownPct` runs over full history, unaffected by D8. |
| **—** | Begin Phase A implementation | **Requires explicit approval.** Not started. |
| **—** | Exness demo environment | **Unknown.** No documented demo environment; if access is live-only the first order is real money. Must be resolved before Phase G. |
| **—** | Exness account-type eligibility | **Unknown.** Which account types qualify for API access is undocumented. |

### 16.1 The four distinctions §11 requires

| Category | Examples here |
|---|---|
| **Shipped defaults** | `dailyLossLimit: 250`, `maxDrawdownPct: 8` — seeded, never approved |
| **Provider constraints** | XM written consent; FundedNext add-on, size cap, distinct configurations; Exness one-account write keys |
| **User-approved risk settings** | **None yet.** D9 is open. |
| **Account-specific overrides** | The `account:` scope keys — supported today, not yet populated for real accounts |
| **Unresolved risk decisions** | D9, Q1, Q2, Q5 |

---

## Final position

This is a specification. **Phase A has not been implemented**, no migration
was written, no Durable Object behaviour changed, no credential was handled,
no broker was connected, nothing was deployed, and no risk limit was altered.

What changed relative to Master 04A:

1. **D1 is substantially cheaper than estimated.** `accountIds` exists, the
   gate enforces it, and the security property is already implemented with a
   docstring explaining it. The work is completion and verification, not
   invention.
2. **Phase A splits into a large additive part and one small shape-changing
   part.** Only `accountLoops` and the retirement of `accountIds` need the
   backup-and-rollback apparatus; everything else follows the existing
   `engine?` optional-field precedent and needs no migration at all.
3. **The eligibility record, not the automation switch, is the control that
   matters.** `automationEnabled` is an operator preference. Permission has to
   be a separate, verified, expiring, evidence-bearing fact — otherwise "do
   not enable automation merely because the account uses MT5" is a sentence in
   a document rather than a property of the system.

Awaiting explicit approval before Phase A.
