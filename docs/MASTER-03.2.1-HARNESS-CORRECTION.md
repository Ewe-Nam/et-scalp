# Master 03.2.1 — Acceptance harness correction and validation

**Branch:** `feature/python-engine-foundation`
**Starting commit:** `80ae87a`
**`main`:** untouched at `9c10f72`
**Deployed Worker:** unchanged at version `5528cea8-26ee-4692-b525-e0d9179d3980`
**Date:** 2026-12-14 (UTC)
**Execution mode:** PAPER ONLY. No broker order was placed. No production code changed.

> **Scope.** This phase changed the *test harness only*. Nothing under `src/`
> was touched, so there was nothing to redeploy and the deployed Worker is the
> same build Master 03.2 verified. Production tests A, D and G remain **NOT
> RUN**: they are now ready to run, and still blocked on the test-operator
> sign-in recorded in
> [`MASTER-03.2-FINAL-ACCEPTANCE-REPORT.md`](MASTER-03.2-FINAL-ACCEPTANCE-REPORT.md) §7.

---

## 1. The defect, and what it was worth

`engine/scripts/verify_deployed.py` asserted the A2 duplicate-retry case this
way:

```python
body.get("status") == (accept and (body.get("status")))
```

`accept` is the proposal dictionary. A non-empty dict is truthy, so `and`
returns its right operand and the whole expression collapses to
`body.get("status") == body.get("status")`. **It could not fail.**

That matters more than a tautology usually does, because of *which* test it
was. A2 is the test that says a retried proposal does not open a second
position. The old assertion would have passed against a desk that answered
`accepted` twice and opened two positions — the exact defect the proposal
ledger, the `blockConcurrencyWhile` claim and the whole of Master 03.1's
idempotency work exist to prevent. The one test guarding that guarantee was
the one test that could not fail.

Test D was weak in a different way: it accepted **any** HTTP 400 or 422. Every
desk refusal is a 422 and every schema refusal is a 400, so D passed on
`desk-not-bound`, on `stale-quote`, on a malformed field — on anything at all
except an acceptance. It never established that the proposal reached a risk
control, which was its only purpose.

---

## 2. What changed

| File | Change |
|---|---|
| `engine/src/et_engine/acceptance.py` | **New.** Every judgement the harness makes, as pure functions. No network, no clock, no files. |
| `engine/tests/test_acceptance.py` | **New.** 89 tests driving those functions, including negative tests for each weakness above. |
| `engine/scripts/verify_deployed.py` | Rewritten around them; reads the desk through the operator's own session. |

The judgements were extracted rather than fixed in place for the reason the
defect existed at all: an assertion written inline in a script that only runs
against production is an assertion nobody ever sees fail. These run in CI-speed
unit tests, and the script calls the same functions, so a corrected judgement
is corrected in the thing production actually runs.

### 2.1 A2, corrected

Every comparison is now against the **first** answer, captured before the retry
is sent:

- the retry reuses the original proposal id (and a fresh id is rejected as not
  being a retry at all);
- the HTTP status, `status`, `positions`, `entryPrice` and `entrySource` all
  equal the first answer's;
- the retry carries no `reason`;
- and the desk's **own position count**, read before and after through
  `GET /api/desk`, is unchanged.

That last one is the part a response body can never provide. The route's answer
is a claim about what happened; only the desk's position list says what did.

### 2.2 D, corrected

Each D check now names the exact `DeskRejection` it is aiming at and refuses
everything else. A refusal collected on the way to a control proves nothing
about that control, so the harness classifies:

- an **edge** refusal (HTTP 400, `{"error": …}`) → blocker `edge-<error>`;
- any of thirteen **unrelated** desk refusals (`desk-not-bound`,
  `stale-quote`, `bot-not-running`, …) → blocker named after the reason;
- a **different control** firing → failure naming both;
- an **acceptance** → loud failure;
- the expected reason, HTTP 422, matching proposal id, **and** an unchanged
  position count → pass, then cross-checked against the desk's own stored
  record of the decision.

Two D checks are run, chosen for what they can prove:

| Check | Expected reason | Depends on the market? |
|---|---|---|
| D1 take-profit on the wrong side of a limit entry | `invalid-take-profit` | No — a limit entry resolves from the proposal's own price |
| D2 stop on the wrong side of the price the **desk** resolved | `stop-on-wrong-side` | Yes — only a market order can diverge from the edge's view, and that needs a live quote |

> **Superseded in part by Master 03.3.** Both of these are proposal
> *validation* tests, not evidence that a risk limit refused an entry. A third
> check, D3, now targets `max-open-positions` and asserts the control named on
> the desk's own stored record, which is what makes `risk-blocked` usable as
> an assertion at all.

**A finding worth recording:** `risk-blocked` would have been the obvious
reason to expect, and it is unusable as an assertion. The desk returns it both
for an exposure cap and for a spread wider than the strategy allows
(`symbolGate` in `src/lib/sim/admit.ts`), and from outside those are
indistinguishable. A weekend spread would produce a passing `risk-blocked`
that proved nothing. `invalid-take-profit` has exactly one cause, which is why
it is the primary.

### 2.3 G, implemented

G did not exist. The script printed it as skipped and had no code for it. It
now runs as six checks:

| Check | Asserts |
|---|---|
| G1 | the bound desk sees a **connected** engine before anything is stopped |
| G2 | after the silence window: **absent**, no position opened, and `engine.degraded` journalled **exactly once** — not once per tick |
| G3 | the desk's heartbeat advanced, so the Durable Object is still ticking and still managing what it holds |
| G4 | a proposal arriving while the engine is absent opens no position |
| G5 | contact resumes and the desk sees the engine as connected again |
| G6 | a valid proposal is accepted again, with the position count to prove it |

**A second finding, and this one is a real gap.** G4 is in the brief as a
requirement — *stale or absent engine proposals cannot open new positions* —
and the deployed system does not enforce it. `admitProposal`
(`src/lib/desk/engine.ts`) checks binding, desk ownership, expiry, bot state,
the account gate, the symbol, the price, the stop and the targets. It does
**not** check engine connectivity. A proposal arriving from an engine the desk
considers absent would be admitted on its merits.

In practice nothing exploits this: a stopped agent sends nothing, and a bound
desk never runs its own signal generator, so an absent engine genuinely opens
nothing. But the guarantee is circumstantial rather than enforced, and the
harness states this rather than quietly redefining G around it. G4 will fail if
a position opens. **No code was changed to close the gap** — that is a
behaviour change, outside a test-quality correction, and it needs its own
decision.

> **Closed in Master 03.3 (2026-12-14).** The gap was accepted as real and
> fixed: `admitProposal` now refuses a proposal from an engine it has not
> heard from inside the connected window, with its own reason
> `engine-not-connected`, failing closed on unreadable state. G4 is no longer
> an observation — it asserts the refusal. See
> [`MASTER-03.3-CONNECTIVITY-AND-RISK-ENFORCEMENT-REPORT.md`](MASTER-03.3-CONNECTIVITY-AND-RISK-ENFORCEMENT-REPORT.md).

### 2.4 The operator session, and why the bound tests now demand one

`--session-file` points at a file holding the test operator's `Cookie` header.
Without it, A, D and G are reported **NOT RUN** and the run fails, instead of
running blind against the route's own claims.

This is the test operator's ordinary session, obtained through the ordinary
sign-in. Nothing bypasses authentication, no desk binding is forged, and the
cookie is read from a file so it never appears on a command line, in output or
in this report. The agent token still does everything an engine does; the
session does only what an operator does — read its own desk.

---

## 3. Local validation — automated unit tests, actually executed

| Suite | Command | Result |
|---|---|---|
| Harness judgements | `.venv/Scripts/python -m pytest -q tests/test_acceptance.py` | **89 passed, 0 failed** |
| Python, whole suite | `.venv/Scripts/python -m pytest -q` | **212 passed, 0 failed** |
| TypeScript | `npx vitest run` | **404 passed, 0 failed** (13 files) |
| Type check | `npx tsc --noEmit` | **clean** |
| Production build | `npm run build` | **Build complete** |
| Harness, unbound path, against production | `verify_deployed.py --desk <test desk>` | **7 passed, 0 failed** |
| Harness, `--bound` with no session | same, `--bound` | refuses to run: **1 failed**, "A/D/G could not be run: no `--session-file`" |

The Python total went from 123 to 212: **89 added, none removed, weakened,
skipped or rewritten.**

What the 89 cover, as the brief asks:

- the corrected A2 comparison, including a test that a retry which opened a
  second position **fails**, and one that records executably what the old
  tautology was worth;
- every one of the thirteen unrelated desk refusals proven unable to pass D,
  parameterised so none can be forgotten;
- six edge 400s proven unable to pass D;
- malformed bodies, missing fields, a bool where a count belongs, an unknown
  `entrySource`, a decision with no `proposalId`, a rejection with no reason;
- position counts read before and after every judgement, including the case
  where the route's claim and the desk's reality disagree;
- the connectivity thresholds, checked against the desk's own 120/240-second
  rule;
- journal flooding, an unlogged absence, a frozen heartbeat.

**These are mocks and fixtures. They prove the harness judges correctly. They
prove nothing whatsoever about production**, and no production acceptance claim
rests on them.

---

## 4. What is still not run

| Item | State |
|---|---|
| Deployed Test A | **NOT RUN** — needs the test-operator sign-in |
| Deployed Test A2 | **NOT RUN** — same |
| Deployed Tests D1 / D2 | **NOT RUN** — same (D2 additionally needs an open market) |
| Deployed Test G | **NOT RUN** — same |
| Cloudflare dashboard preview confirmation | **PENDING MANUAL CONFIRMATION** |
| G4's missing connectivity gate | **Closed** in Master 03.3 (`engine-not-connected`) |

To run them once a session exists:

```
cd engine
./.venv/Scripts/python.exe scripts/verify_deployed.py \
  --desk <test desk id> --bound --session-file <path to cookie file>
# add --g for Test G; it waits out the ~4-minute absence window
```

The seven previously passing deployed checks (E1, E2, E3, A0, F, B, C) remain
separately classified and are **not** A, D or G.

---

## 5. Scope

Nothing was started, integrated or changed beyond the harness: no Master 04, no
MT5 or Exness, no broker execution, no new strategy or indicator, no change to
Durable Object ownership of the trading loop, no change to the agent's
outbound-only architecture, no change to risk limits, authentication, grants or
account ownership. The dedicated test operator, its desk and its grant are
retained. No credential appears in this report, in the harness output or in
Git.
