# Master 03.3 — Server-side connectivity enforcement and risk-control acceptance

**Branch:** `feature/python-engine-foundation`
**Starting commit:** `5f3d5d4`
**`main`:** untouched at `9c10f72`
**Deployed version:** `92fc89fe-7d10-44b7-b33e-ae45c92ae311` (2026-12-14)
**Execution mode:** PAPER ONLY. No broker order was placed, and no code added a path to one.

> **Reviewed 2026-12-14 (Master 03.3.1).** Four findings from the review of
> this phase are closed in
> [`MASTER-03.3.1-CONCURRENCY-AND-ACCEPTANCE-REPORT.md`](MASTER-03.3.1-CONCURRENCY-AND-ACCEPTANCE-REPORT.md):
> a check-in could be lost to a concurrent tick or command (the journal and
> quote I/O sat between the read and the write); `connectivity()` could call an
> infinite or future timestamp connected while the gate refused it; the D3
> ceiling precondition read totals and `defaults` rather than production's
> account-scoped, override-resolved sum; and D3 did not inspect the journal.
> Nothing recorded below is withdrawn — the deployed state of A, D and G is
> unchanged, and still NOT RUN.
>
> **What this phase is, and is not.** Two gaps found while reviewing Master
> 03.2.1 are closed. Production acceptance tests A, D and G are **still
> outstanding** — they need the dedicated test operator signed in, which has
> not happened. Nothing here makes Master 03.2 accepted.

---

## 1. The connectivity gap

A bound desk admitted a well-formed proposal whatever it thought of its
engine's connectivity. `admitProposal` checked binding, desk ownership,
expiry, bot state, the account gate, the symbol, the price, the stop and the
targets — and never asked whether the engine was there.

Nothing exploited it. A stopped agent sends nothing, and a bound desk does not
fall back to the built-in generator, so an absent engine did in fact open
nothing. **But the guarantee was circumstantial.** It held because of what
callers happened to do, not because the desk enforced it, and the difference
only shows on the day something else calls the route — a replayed capture, a
second caller added later, an agent that keeps proposing while its polling
thread is wedged.

The desk knew the engine was gone the whole time: `connectivity()` has
classified `never-seen` / `connected` / `stale` / `absent` since Master 03, the
panel shows it, and the tick journals the degraded episode. Admission simply
never consulted it.

---

## 2. The correction

`src/lib/desk/engine.ts`:

```ts
export function engineFresh(state: DeskEngineState, now: number): boolean {
  const seen = state.lastSeenAt;
  if (typeof seen !== "number" || !Number.isFinite(seen)) return false;
  if (!Number.isFinite(now)) return false;
  if (seen - now > ENGINE_STALE_SECONDS * 1000) return false;
  return connectivity({ ...state, lastSeenAt: seen }, now) === "connected";
}
```

and in `admitProposal`, after the bot-state check and before any risk work:

```ts
if (!engineFresh(state, now)) {
  return no("engine-not-connected", connectivity(state, now));
}
```

### 2.1 Where it sits, and why there

| Order | Check | About |
|---|---|---|
| 1 | `desk-not-bound` | this desk |
| 2 | `wrong-desk` | this proposal's address |
| 3 | `expired` | this proposal's age |
| 4 | `bot-not-running` | this desk's state |
| **5** | **`engine-not-connected`** | **this desk's engine** |
| 6+ | account, symbol, price, stop, targets, risk | the expensive work |

Everything that can open a position is downstream of line 5. The check is
inside the **Durable Object**, which is the only component that can say yes —
not in the route that happens to call it today. A check in the route is a
check that holds until somebody adds a second caller.

### 2.2 Thresholds — one definition, not a second one

Unchanged, and taken from the existing `connectivity()`:

| State | Last authenticated poll | Proposals |
|---|---|---|
| `connected` | within **120 s** (`ENGINE_STALE_SECONDS`) | admitted, subject to everything else |
| `stale` | within **240 s** | refused |
| `absent` | longer ago | refused |
| `never-seen` | no poll ever recorded | refused |

`engineFresh` delegates to `connectivity()` rather than re-deriving the
arithmetic, so the gate and the panel cannot drift apart. The boundary is
inclusive at 120 s, pinned by a test with a fixed clock.

### 2.3 Failing closed

Anything unreadable is "not connected": absent, `null`, `NaN`, `±Infinity`, a
string left by a bad migration, or a timestamp more than one window in the
**future** (the desk writes it from its own clock, so one ahead of now means a
clock that jumped or a value from somewhere it should not have come from).
Five parameterised tests cover these.

### 2.4 Nothing the sender says counts

- `lastSeenAt` is written **only** by `recordEngineSeen`, which only the
  authenticated poll route sends. Deciding a proposal does not touch it —
  there is a test that a refusal and an acceptance both leave it exactly as
  they found it.
- Timestamps, a claimed `connectivity`, an injected `engine` object: all
  ignored. A test attaches each of them to a proposal and the desk still
  refuses.
- An acceptance does not extend the window for the next proposal.

### 2.5 Recovery

Admission resumes only after the desk itself records a fresh authenticated
check-in. Tested through `applyCommand(data, { type: "recordEngineSeen", … })`
— the poll route's own command — not by editing state.

### 2.6 The journal says it once

A connectivity refusal is a fact about the desk, and during an outage every
proposal gets the same answer for the same reason. `decideProposal` writes the
first one and suppresses the immediately following ones; anything else
happening in between restores its voice. **Every decision is still recorded in
full** — the ledger entry and `engine.last` — so idempotency and the audit
trail are untouched. Only the duplicate journal line is withheld.

### 2.7 Open positions are untouched

The gate is on *admission*. The tick that marks, trails and closes positions
does not pass through `admitProposal`, and the bound-desk branch in
`reduce.ts` keeps running whatever the engine is doing. Two tests: the book is
still marked and the heartbeat still advances during an absence, and nothing
new opens. There is no blanket trading-loop shutdown, and unbound desks are
untouched.

---

## 3. The risk-control gap, and the control chosen

Master 03.2.1's Test D used `invalid-take-profit`. That is proposal
validation: it proves the desk checks a trade's shape, not that a **limit**
refused an entry.

`risk-blocked` was the obvious replacement and was unusable as written: the
desk returns it for the position ceiling, open-setup and frequency limits, an
exposure cap and a spread cap alike, and from outside they are the same
answer. A wide weekend spread would have produced a passing "risk" test that
exercised no risk rule at all.

### 3.1 The smallest justified testability improvement

The rejected outcome now carries an optional `control` naming the limit that
fired, taken from the gate's own reason. **No risk rule changed, none was
added, and nothing was widened.** The field is persisted on the desk's record
and deliberately **not** returned on the wire: an operator may know which of
their limits bound; an engine has no use for it, and telling it would describe
the desk's contents to the least trusted component in the system. A test
asserts `detail` does not contain it.

### 3.2 The control selected: `max-open-positions`

`rules.maxOpenPositions`, enforced in `accountGate`:

```ts
const openCount = mine.filter((p) => p.status !== "Pending").length;
if (openCount + rules.positionsPerSetup > rules.maxOpenPositions) {
  return { kind: "blocked", reason: "max-open-positions" };
}
```

Why it is the right one to test:

- **Deterministic.** It depends on the desk's own book and its own configured
  ceiling, and on nothing a market does. It behaves identically at 3 a.m. on a
  Sunday.
- **Genuine.** An existing production rule, enforced before any position is
  built, on the same path as every other entry.
- **Representative.** It is an `accountGate` block — the same return that
  carries the exposure cap and the frequency limits — so a test that reaches
  it has travelled the whole admission path through binding, connectivity,
  account eligibility and price resolution.
- **Observable.** Its precondition can be *read* rather than created: the
  harness checks the desk's position count against its ceiling and reports a
  blocker if the ceiling would not bind. **It never edits the desk's limits.**
  A test that arranges its own result proves only that it can edit.

### 3.3 The three refusals stay apart

| Class | Reason asserted | What it proves |
|---|---|---|
| Proposal validation | `invalid-take-profit` | the desk checks the trade's shape |
| Connectivity | `engine-not-connected` | the desk will not act on an absent engine |
| Risk control | `risk-blocked` **+** `control = max-open-positions` | a configured limit refused an entry |

They are separate checks with separate results. None can pass on another's
evidence: `engine-not-connected` is in the harness's unrelated-reasons set, so
a connectivity refusal fails a risk test and says why.

---

## 4. Tests added — automated unit tests, actually executed

### 4.1 TypeScript — `src/lib/desk/engine.test.ts`, 54 → 90

Connectivity (29): accepted while connected; the boundary pinned with a fixed
clock at 120 s inclusive; refused at `stale`, `absent` and `never-seen`, each
naming the state in `control`; nothing opened in any of them; five fail-closed
cases; a future timestamp; no engine block at all; the proposal's own
timestamps ignored; injected `lastSeenAt` / `connectivity` / `engine` fields
ignored; deciding never refreshes the heartbeat; an acceptance does not extend
the window; **two proposals around the threshold both refused**; each proposal
decided against the clock at its own decision time; one that went quiet in
flight; the journal written once and not four times; every suppressed decision
still recorded; the voice restored after something else; a repeated id still
idempotent; the book still managed during an outage; nothing opened by the
desk itself; admission restored by `recordEngineSeen`; **the unbound desk
unchanged**.

Risk control (6): `max-open-positions` named; `max-open-setups` named when
that is what bound; no `control` where the reason says everything; the control
kept out of the wire `detail`; persisted on the desk's record; journalled with
its reason.

### 4.2 Python — `engine/tests/test_acceptance.py`, 89 → 121

Connectivity judgements (6), risk-control judgements (8), the book during an
outage (6), the ceiling precondition (6), plus `judge_record` asserting a
control. Including the negatives the brief asks for: an acceptance fails a
rejection test, a position created during a refusal fails, a different limit
firing fails (`control-spread-too-wide`), a record with no control fails, a
connectivity refusal cannot pass a risk test, a new position during an outage
fails, a vanished position is a blocker, a frozen heartbeat fails.

**The A2 duplicate-retry assertions from Master 03.2.1 are intact and
unchanged.** No test was removed, weakened, skipped or rewritten; the 212
Python tests that existed before this phase all still run.

### 4.3 One fixture change, and why it is not a weakening

`bound()` in `engine.test.ts` now fills in a fresh `lastSeenAt`. A bound desk
whose engine has never checked in is, from this phase onward, a desk that
refuses proposals — so a fixture meaning "bound and working" has to say so.
Cases that want an absent or stale engine build their state directly and
several do. No assertion was relaxed.

---

## 5. Regression — the final commit

| Suite | Command | Result |
|---|---|---|
| TypeScript | `npx vitest run` | **440 passed, 0 failed** (13 files) |
| Python | `engine/.venv/Scripts/python -m pytest -q` | **244 passed, 0 failed** |
| Type check | `npx tsc --noEmit` | **clean** |
| Production build | `npm run build` | **Build complete** |
| Harness unit tests | `pytest -q tests/test_acceptance.py` | **121 passed** |
| Deployed integration | `verify_deployed.py --desk <test desk>` | **7 passed, 0 failed** |

404 → 440 TypeScript (**36 added**), 212 → 244 Python (**32 added**). Run in
`engine/.venv`; the system interpreter has no `pytest-asyncio` and reports a
meaningless 34 failures.

The connectivity tests were run three times to confirm they are not
clock-flaky. One first-draft test was: it compared two separate `Date.now()`
readings a millisecond apart, and the exact-boundary case could decide either
way inside a test run. Both were rewritten — the boundary against a fixed
clock through `engineFresh`, the others at safe margins.

---

## 6. Deployment and deployed verification

**Version `92fc89fe-7d10-44b7-b33e-ae45c92ae311`**, deployed 2026-12-14,
serving 100% of traffic.

`verify_deployed.py` against the dedicated test desk (`d809bf…`),
2026-12-14 **07:03:28Z → 07:03:35Z**: **7 passed, 0 failed** — E1, E2, E3
(identical answer, enumeration oracle closed), A0, F, B, C.

### What could not be verified on the deployment, and why

The test desk is **unbound**, and `desk-not-bound` is checked before
connectivity, so every proposal to it is refused at line 1 of the order in
§2.1. **The connectivity gate cannot be exercised on the deployment until a
desk is bound.** It is proven by 29 local tests against the same code, and
that is a different class of evidence, recorded as such.

| Required by the brief | State |
|---|---|
| Connectivity rejection verified deployed | **NOT RUN** — blocker: the test desk is unbound; binding needs the test-operator sign-in |
| Positions still managed during disconnection, deployed | **NOT RUN** — same blocker |
| Reconnection restores admission, deployed | **NOT RUN** — same blocker |
| Production A, D, G | **NOT RUN** — same blocker, unchanged from Master 03.2 |

Locally, all three are verified: positions keep being marked and the heartbeat
keeps advancing during an absence, nothing opens, and `recordEngineSeen`
restores admission.

---

## 7. Security and failure handling

| Check | Evidence |
|---|---|
| No proposal can self-assert connectivity | tests: injected `lastSeenAt`, `connectivity`, `engine` all ignored |
| No request body overrides the heartbeat | `recordEngineSeen` is sent only by the poll route; test that deciding leaves `lastSeenAt` unchanged |
| Authentication still mandatory | unchanged; E1–E3 deployed |
| Desk grants still enforced, missing grant fails closed | unchanged; `deskAuthorized`, E1–E3 deployed |
| Unauthorized desk still rejected, identically to unknown | E3 deployed, byte-identical answer |
| DO storage errors are not false acceptances | the gate refuses on unreadable state; the boundary returns 500, never a decision |
| Unknown outcomes are not called rejections | unchanged: `desk-unavailable` with "outcome is unknown" |
| Retries reuse the same proposal id | unchanged; A2 assertions intact |
| Replay protection and the ledger | untouched |
| No secret logged, committed or exposed | no credential in this report, the harness output or Git |

---

## 8. What remains

| # | Item | State |
|---|---|---|
| 1 | Production A, A2, D1, D2, D3, G | **NOT RUN** — test-operator sign-in |
| 2 | Deployed connectivity, management-during-outage, recovery | **NOT RUN** — the test desk must be bound |
| 3 | Cloudflare dashboard preview confirmation | **PENDING MANUAL CONFIRMATION** |
| 4 | D3's precondition | the test desk's `maxOpenPositions` must equal the positions it holds; the harness reports a blocker rather than arranging it |
| 5 | D2 (`stop-on-wrong-side` at the desk) | market-dependent: a market order needs a live quote |

To run everything once a session exists:

```
cd engine
./.venv/Scripts/python.exe scripts/verify_deployed.py \
  --desk <test desk id> --bound --session-file <cookie file> --g
```

---

## 9. Scope

Durable Object remains the sole owner of the trading loop and the sole
authority for admission, risk, positions and the journal. Python remains
outbound-only. No inbound port, tunnel, VPN or browser-to-localhost path was
added. Bound desks still never use the generator; unbound desks are unchanged.
No broker order, no MT5, no Exness, no new strategy or indicator, no UI
redesign, no change to authentication or grants, no risk limit touched. The
dedicated test operator, its desk and its grant are retained. **Master 04 has
not been started.**
