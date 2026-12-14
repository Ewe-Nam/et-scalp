# Master 03.3.1 — Concurrency, risk precondition and deployed journal verification

**Branch:** `feature/python-engine-foundation`
**Starting commit:** `9aab29a`
**Implementation commits:** `5bcc3be`, `3da5ac9`, `6f7e0db` — the deployed
build is this source tree; only documentation changed after the deploy
**`main`:** untouched at `9c10f72`
**Deployed version:** `72e468b8-e283-4448-83ba-d1a114de6448`, deployed 2026-12-14T09:04:25Z, serving 100%
**Execution mode:** PAPER ONLY. No broker order, no MT5, no Exness, no live execution.

Four findings from the Master 03.3 review, closed. No architecture was
redesigned and no feature was added.

> **Corrected 2026-12-14 (Master 03.3.2).** One defect in the harness added
> here, found in review of this phase:
>
> **D3's retry was not a retry.** It called the proposal builder a second
> time with the same id, and that builder stamps `createdAt` and `expiresAt`
> from the clock. The desk fingerprints the whole proposal rather than its
> id, so the second request was a *different* proposal wearing the same name.
> Deployed, it would have been answered `idempotency-conflict` — correct
> production behaviour, and the wrong question for the test to have asked, so
> D3c would have failed rather than passed falsely. The payload is now built
> once and resent unchanged, and the harness asserts that identity itself
> before sending. 21 regression tests cover it, including one per field that
> must not change.
>
> **D3 was NOT RUN deployed before the correction and is NOT RUN after it**,
> for the same unrelated reason: the test desk is unbound. Nothing in the
> deployed evidence below changes. See
> [`MASTER-03.3.2-D3-REPLAY-CORRECTION-REPORT.md`](MASTER-03.3.2-D3-REPLAY-CORRECTION-REPORT.md).

---

## 1. Task A — concurrency between a check-in and a proposal

### 1.1 What was traced

| Path | Where state is read | What happens in between | Where it is written |
|---|---|---|---|
| Poll → `recordEngineSeen` | `handle()` POST commands | `appendJournal` (D1) | `save()` |
| Proposal → claim → decide | inside `blockConcurrencyWhile` | nothing | one `storage.put` |
| Alarm / GET tick | `tick()` | `loadQuotes()` (outbound fetch) | `save()` |

### 1.2 The finding — real, and not what the proposal path already fixed

A Durable Object serialises *deliveries*, not *transactions*. Its input gate
closes around storage operations, so a handler that only reads and writes is
safe for nothing. The desk had two handlers that were not that shape:

- the **tick** read the price feed between loading the desk and saving it, and
- the **command path** wrote the journal to D1 in the same window.

Both of those are outbound I/O, both open the gate, and both sat *between* the
read and the write. A check-in arriving while a tick waited on a quote was
loaded, applied and saved — and then buried under the copy the tick had read
before it ever happened. The reverse interleaving loses the tick's work
instead.

Master 03.3 made this matter more than it used to. A lost `lastSeenAt` is now
a desk refusing proposals for an outage that never happened. The brief's own
bullets — "a check-in must not be lost because a concurrent proposal writes
older state", "a proposal must not overwrite a newer check-in" — were
therefore **not** satisfied before this phase, despite the proposal path
having solved the problem for itself inline.

### 1.3 The correction — the narrowest one that holds

Rather than repeat the proposal path's inline gate in two more places and rely
on each remembering, every mutation now goes through one function,
`mutateDesk` in `src/lib/desk/critical.ts`:

```ts
export async function mutateDesk(gate: Gate, store: DeskStore, step: (data: DeskData) => DeskStep) {
  return gate(async () => {
    const before = await store.load();
    const after = step(before);
    await store.save(after.data);
    return after;
  });
}
```

- **`step` is synchronous.** An `await` inside a decision would open the gate
  again and undo the point of having one. The type enforces it.
- **`step` is handed the state loaded inside the gate**, never a copy the
  caller read earlier — that copy is exactly the stale read this prevents.
- **The slow I/O stays outside.** Quotes are fetched before the gate; journal
  rows are written after it. Holding the desk shut across a network call to
  price a symbol would serialise every request behind the slowest thing in the
  loop and buy nothing, since neither touches desk state.
- **No nesting.** Every caller is reached from `fetch` or `alarm` with no gate
  held, so there is nothing to deadlock against. The proposal path keeps its
  own existing gate, unchanged, because it also writes the ledger claim in the
  same `put`.
- **Journal after state**, the same ordering and the same reason as the
  proposal path: a failure may lose a journal row, never open a position
  twice.

No second trading-loop owner was introduced, and no redundant lock: the
proposal path was already correct and was left alone.

### 1.4 Evidence (8 tests, `src/lib/desk/critical.test.ts`)

These do not re-test workerd. They test whether the desk's read-decide-write
is one step when the work either side of it yields — the thing that was
actually wrong. Overlap is produced the way it happens in production, by
making the store's I/O take time, not by calling a reducer twice with the same
input (which cannot interleave and so cannot fail).

| Test | Shows |
|---|---|
| check-in during another write | both land |
| check-in during a proposal decision | heartbeat and position both survive |
| proposal after a newer check-in | the check-in is not buried |
| state read inside the gate | the second step sees the first one's write |
| **the same two mutations with the gate removed** | one update is lost — the gate is load-bearing, not decoration |
| events returned, not written inside | the journal stays outside the gate |
| a step that throws | does not wedge the queue |
| ordering | the next load happens after the previous save |

Decision-path cases live beside the gate they exercise in
`src/lib/desk/engine.test.ts`: a check-in immediately before a proposal (it is
admitted), a check-in immediately after a refusal (the refusal stands, the
record still says why, and the *next* proposal is admitted), and deciding a
proposal leaving `lastSeenAt` exactly as it found it.

---

## 2. Task C — one classification of a heartbeat

### 2.1 The inconsistency

`engineFresh` refused an unreadable heartbeat; `connectivity` pushed it
through arithmetic that could disagree. `(now - Infinity)` is hugely negative,
so an infinity passed the "within 120 seconds" test and the operator's panel
would have read **connected** beside a desk refusing proposals because it was
not. A timestamp in the future read as connected for the same reason.

### 2.2 The correction

The two now have one definition: `connectivity()` classifies, and
`engineFresh` is `connectivity(state, now) === "connected"` and nothing else.
Thresholds are unchanged and there is no second arithmetic.

| Heartbeat | State | Gate |
|---|---|---|
| missing / `null` / `NaN` / `±Infinity` / string / `undefined` | `never-seen` | refuses |
| more than one window in the future | `absent` | refuses |
| within the future window | `connected` | admits |
| exactly 120 s old | `connected` | admits |
| 120 s + 1 ms | `stale` | refuses |
| exactly 240 s | `stale` | refuses |
| beyond that | `absent` | refuses |
| a fresh check-in | `connected` | admits |
| an unreadable clock | `absent` | refuses |

An unreadable value reads as `never-seen` because that is what it is: no
usable record of contact. The operator is told so — `degradedReason` says the
engine has never checked in, rather than inventing a recency it cannot
support.

**14 tests**, all against a fixed clock. One asserts case for case that
`engineFresh(s, NOW) === (connectivity(s, NOW) === "connected")` across every
value above, so the two cannot drift apart again.

---

## 3. Task B — the D3 precondition, matched to production

### 3.1 What was wrong

The harness read `len(snapshot.positions)` against `defaults.maxOpenPositions`.
Production (`accountGate`, `src/lib/sim/admit.ts`) does none of those three
things the same way.

### 3.2 What it does now

```
account    = the SELECTED account, if the active strategy trades it and it is
             enabled, automation-enabled and Connected   (no fallback: the
             proposal path passes allowAnyEligibleAccount: false)
openCount  = positions on THAT account with status !== "Pending"
rules      = resolveRules(defaults, overrides, {accountId, strategyId})
             — strategy, then account, then global, then the shipped default
binds iff    openCount + rules.positionsPerSetup > rules.maxOpenPositions
```

`effective_rules()` and `gate_account()` in `acceptance.py` mirror
`resolveRules` and the eligibility half of `accountGate` for exactly this
context (no symbol is known at the account gate, so there is no symbol scope).

**Three halts are checked ahead of the ceiling** — daily loss, max drawdown,
consecutive losses — and any of them answers `limit-halt` instead. The harness
cannot compute those from a snapshot and does not pretend to: if one fires,
the test reports the reason the desk actually gave as its blocker rather than
claiming the ceiling was tested.

The precondition is **read, never created**. The harness does not edit the
desk's limits and does not open or close positions to manufacture one. When
the ceiling would not bind it prints `NOT RUN`, names the blocker, and tells
the operator what to set. **No risk limit was widened, moved or disabled.**

**17 tests**, including the ones that would have passed under the old
approximation: Pending orders excluded, another account's positions excluded,
`positionsPerSetup` in the sum, an account override beating the default, a
strategy override beating the account, a global override beating the shipped
default, an ineligible or disconnected account named as the blocker.

### 3.3 D3's assertions, as required

| # | Assertion | How |
|---|---|---|
| 1 | HTTP 422, `risk-blocked` | `judge_risk_control_rejection` |
| 2 | the persisted record is for this proposal | same, via `engine.last` |
| 3 | `outcome.control === "max-open-positions"` | same |
| 4 | no new position | same (before/after count) |
| 5 | the count is unchanged | same |
| 6 | a journal event exists for it | `D3a`, below |
| 7 | the retry replays and adds nothing | `D3b` + `D3c` |

`invalid-take-profit` (D1) and `stop-on-wrong-side` (D2) are retained,
unchanged, as **proposal-validation** tests and are reported separately. They
are not risk-control evidence and the harness does not treat them as such.

---

## 4. Task D — deployed journal verification

The journal is D1, a separate store with a separate write, read back only
through the **operator's** authenticated desk snapshot. `engine.last` holds a
single decision and is overwritten by the next proposal, so inferring
journalling from it proves nothing. The harness now reads the journal itself.

`judge_journalled_rejection` requires, for the proposal under test:

- an entry whose `details.proposalId` is **this** proposal (an unrelated
  nearby event is a blocker, not a pass),
- type `engine.proposal-rejected` (a fill for the same id is `wrong-event-type`),
- severity `warning`,
- `details.reason` matching, and `details.control` matching when one is expected,
- **exactly one** such entry.

`judge_journal_unchanged_by_retry` then re-reads after the duplicate and
requires the same number of entries with the same ids — a second entry would
mean the ledger claim had been missed, which on an acceptance would be a
second position.

### 4.1 The one production change this needed

The rejection journal entry now carries `details.control` alongside
`details.reason`. `risk-blocked` is a family — the desk answers it for a
position ceiling and for a wide spread alike — so without it the operator's
own record could not answer the one question it exists to answer. It is
written to the operator's journal only: **not** returned on the wire, and a
test asserts the control stays out of the `detail` an engine is shown. Nothing
private is exposed to the Python engine or to the proposal response.

---

## 5. Task E — security and regression protection

| Check | State | Evidence |
|---|---|---|
| Authentication required on poll and proposal | unchanged | E1–E3 deployed |
| Desk grants checked server-side | unchanged | E1–E3 deployed |
| Request-supplied desk identity authorizes nothing | unchanged | E3: unknown and unauthorized desks get a byte-identical answer |
| Proposals cannot self-assert heartbeat or connectivity | holds | injected `lastSeenAt` / `connectivity` / `engine` ignored; deciding leaves `lastSeenAt` untouched |
| Replay protection and idempotency | intact | A2 unchanged; D3b/D3c added |
| Unknown DO outcomes stay uncertain | unchanged | `desk-unavailable`, never a rejection |
| No secret in logs, reports or the browser | holds | none in this report, the harness output or Git |
| No risk limit widened or disabled | holds | no rule file changed; the harness refuses to edit limits |
| No test bypass in production admission | holds | nothing in `admitProposal` reads a test flag |

---

## 6. Regression — commands and actual results

Run from the implementation commit, in the repository root unless stated.

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **clean** |
| `npx vitest run` | **470 passed, 0 failed** (14 files) |
| `engine/.venv/Scripts/python.exe -m pytest -q` (in `engine/`) | **278 passed, 0 failed** |
| `npm run build` | **Build complete** |
| `./node_modules/.bin/cf deploy` | version `72e468b8-e283-4448-83ba-d1a114de6448` |
| `.venv/Scripts/python.exe scripts/verify_deployed.py --desk <test desk>` | **7 passed, 0 failed** |

440 → **470** TypeScript (**+30**): 8 concurrency, 14 heartbeat
classification, 3 journal, 3 check-in-around-a-proposal, 2 others.
244 → **278** Python (**+34**): 17 ceiling precondition, 16 journal, 7
rejected-retry, less the ceiling tests the old approximation needed.

Run with `engine/.venv`, never the system interpreter — that one has no
`pytest-asyncio` and reports a meaningless 34 failures.

Nothing was skipped, removed, weakened or rewritten to pass. The existing
Python tests and the A2 duplicate-retry assertions are intact.

---

## 7. Task G — deployed verification

**Version `72e468b8-e283-4448-83ba-d1a114de6448`**, 2026-12-14T09:04:25Z,
100% of traffic. No source file changed after the deploy; only documentation.

Harness run against the dedicated test desk `d809bf…8ae1`, 2026-12-14
~09:05Z: **7 passed, 0 failed** — E1, E2, E3, A0, F, B, C.

| # | Required check | Result |
|---|---|---|
| 1 | deployed version matches the implementation commit | **PASS** |
| 2 | a bound desk with a fresh check-in proceeds to normal admission | **NOT RUN** |
| 3 | a stale or absent engine is refused `engine-not-connected` | **NOT RUN** |
| 4 | positions keep being managed while the engine is absent | **NOT RUN** |
| 5 | a fresh check-in restores admission | **NOT RUN** |
| 6 | D3 reaches `max-open-positions` and is journalled | **NOT RUN** |
| 7 | A2 duplicate replay still correct | **NOT RUN** deployed; B (the unbound equivalent) passed |
| 8 | unbound paper behaviour unchanged | **PASS** — F, B, C |

**The blocker for 2–7 is unchanged and structural.** The test desk is
**unbound**, and `desk-not-bound` is decided before connectivity and before
the account gate, so every proposal stops at the first check. Binding it needs
the dedicated test operator signed in, which has not happened. The ordinary
operator's desk was not used and must not be. Nothing was bypassed and no
limit was altered to force a result.

Everything in 2–6 is verified **locally**, against the same code, by the tests
in §6. That is a different class of evidence and is recorded as such.

To run them once a session exists:

```
cd engine
./.venv/Scripts/python.exe scripts/verify_deployed.py \
  --desk <test desk id> --bound --session-file <cookie file> --g
```

D3 additionally needs the selected account to be at its effective ceiling;
the harness reports that as a blocker rather than arranging it.

---

## 8. Local evidence versus deployed evidence

| Claim | Local | Deployed |
|---|---|---|
| Connectivity gate refuses stale/absent/never-seen | ✅ 29 tests | ❌ NOT RUN |
| Heartbeat classification consistent | ✅ 14 tests | ❌ not observable while unbound |
| Check-in and proposal cannot lose each other | ✅ 8 tests | ❌ NOT RUN |
| `max-open-positions` refuses an entry, named | ✅ tests both sides | ❌ NOT RUN |
| Journal entry, once, with the control | ✅ tests | ❌ NOT RUN |
| Positions managed through an outage | ✅ tests | ❌ NOT RUN |
| Auth, grants, enumeration, idempotency on an unbound desk | ✅ | ✅ 7/7 |

---

## 9. Outstanding blockers and operator actions

| # | Item | Needed |
|---|---|---|
| 1 | Production A, A2, D1, D2, D3, G | sign in as the dedicated test operator and bind its paper desk |
| 2 | D3's precondition | that desk's selected account at its effective `maxOpenPositions` |
| 3 | Cloudflare dashboard preview confirmation | a Cloudflare sign-in (unchanged since 03.2) |
| 4 | D2 at the desk | market-dependent: a market order needs a live quote |
| 5 | Operator password rotation (audit W4) | still outstanding from an earlier phase |

---

## 10. Scope and Git

Durable Object remains the sole owner of the trading loop, admission, risk,
positions and the journal. Python remains outbound-only. No inbound port,
tunnel, VPN or browser-to-localhost path. Bound desks still never reach the
generator; unbound desks are unchanged. No broker order, no MT5, no Exness, no
new strategy or indicator, no UI redesign, no change to authentication, grants
or risk policy. The dedicated test operator, its desk and its grant are
retained. **Master 04 has not been started.**

Four commits on `feature/python-engine-foundation`: `5bcc3be` the critical
section, `3da5ac9` the heartbeat classification and the journalled control,
`6f7e0db` the harness, `acd361a` these documents. `main` remains at `9c10f72`.

> **Corrected 2026-12-14 (Master 03.3.2).** This line previously named
> `44df9c0` as the documentation commit. That was the hash before the commit
> was amended to carry these very hashes, and `acd361a` is the one that
> exists. Nothing else in this report is changed by that correction.
