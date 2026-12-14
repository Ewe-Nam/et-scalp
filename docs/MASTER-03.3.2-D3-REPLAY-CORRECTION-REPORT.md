# Master 03.3.2 — D3 replay correction and report accuracy

**Branch:** `feature/python-engine-foundation`
**Starting commit:** `acd361a` (clean tree, in sync with origin)
**Commits:** `b46f510` the harness correction and its tests, `5361397` these
documents, plus the small follow-up that records these hashes (§9)
**`main`:** untouched at `9c10f72`
**Deployed version:** unchanged — `72e468b8-e283-4448-83ba-d1a114de6448`
**Execution mode:** PAPER ONLY. No broker order, no MT5, no Exness.

A harness and documentation correction. **No production code was changed**:
the diff against `acd361a` touches nothing under `src/`, and no dependency.

---

## 1. Files changed

| File | Change |
|---|---|
| `engine/scripts/verify_deployed.py` | D3 builds its payload once and resends it; steps renumbered D3a–D3d |
| `engine/src/et_engine/acceptance.py` | `replay_of`, `judge_identical_payload` |
| `engine/tests/test_acceptance.py` | 21 regression tests |
| `docs/MASTER-03.3.1-CONCURRENCY-AND-ACCEPTANCE-REPORT.md` | commit hash corrected; dated 03.3.2 note |
| `docs/MASTER-03.3.2-D3-REPLAY-CORRECTION-REPORT.md` | this report |

---

## 2. The defect

```python
# before
status, body = post(..., {"proposal": proposal(desk_id, pid_r3, entryType="limit", ...)})
...
# the "retry"
status, body = post(..., {"proposal": proposal(desk_id, pid_r3, entryType="limit", ...)})
```

`proposal()` stamps `createdAt` from the clock and `expiresAt` 120 s after it.
Two calls milliseconds apart therefore produce two different payloads.

The desk takes its idempotency claim on a **fingerprint of the whole
proposal**, not on the id — deliberately, so that reusing a name for a
different trade is caught rather than silently honoured. `classifyClaim` would
have seen the same id with a different fingerprint and returned a **conflict**,
and the desk would have answered `idempotency-conflict`.

Two things follow, and both matter:

- **Production was right.** Nothing in the desk, the ledger or the
  fingerprint needed changing, and nothing was changed.
- **The test would have failed, not passed falsely.** `judge_rejection_retry`
  compares the retry's reason against the first answer's, so
  `idempotency-conflict` against `risk-blocked` is a failure. The defect was
  a test that could not demonstrate what it claimed to, which is still a test
  that must not be trusted — and because D3 has never run deployed, it had
  never surfaced.

A2 (the accepted-path retry) was already correct: it builds `accept_body`
once and resends it. So does B on the unbound path. D3 was the only one.

---

## 3. The correction

```python
# built once, and kept
ceiling_body = proposal(desk_id, pid_r3, entryType="limit",
                        entryPrice=4000.0, stopLoss=3995.5, takeProfits=[4009.0])
post(..., {"proposal": ceiling_body})
...
retry_body = acc.replay_of(ceiling_body)          # a deep copy of the same request
say("D3b the retry resends the original payload, field for field",
    acc.judge_identical_payload(ceiling_body, retry_body), 0)
post(..., {"proposal": retry_body})
```

- `replay_of` returns a **deep copy**, so anything the harness later does to
  either dict cannot reach the other.
- `judge_identical_payload` compares the two field for field and names the
  first difference. It is asserted **by the harness itself**, immediately
  before the retry is sent — not only in the unit tests — because the defect
  it guards against is an edit that rebuilds the payload, and that would
  otherwise surface as a confusing failure two steps later.
- No timestamp is regenerated, no field is altered, the id is unchanged, and
  the production fingerprint and ledger are untouched.

### 3.1 Payload identity, before and after

| Field | Before: first → retry | After: first → retry |
|---|---|---|
| `proposalId` | same | same |
| `createdAt` | **differs** (clock) | same |
| `expiresAt` | **differs** (clock) | same |
| every other field | same | same |
| desk's fingerprint | **differs** → conflict | same → replay |

---

## 4. New regression tests (21, in `engine/tests/test_acceptance.py`)

- the replay equals the original, field for field;
- the identity judgement passes a genuine replay;
- **13 parameterised cases**, one per field, each asserting that an altered
  field is *not* a replay and is named as the blocker — `createdAt` and
  `expiresAt` first, since those are the two the defect changed;
- a dropped field and an added field are both refused;
- the copy shares no mutable state with the original (mutating one list or
  key does not reach the other);
- a non-mapping payload is refused rather than coerced;
- a genuine replay still has to be judged on the desk's *answer*
  (`judge_rejection_retry`), because payload identity is necessary and not
  sufficient;
- an `idempotency-conflict` answer on the retry is **not** accepted as a
  replay — the exact answer the uncorrected harness would have received.

No existing test was skipped, weakened or removed. The A2, D3, journal and
idempotency assertions are intact.

---

## 5. The D3 sequence, re-checked (Task C)

| # | Required | Where |
|---|---|---|
| 1 | the selected account's genuine ceiling | `at_position_ceiling` — account-scoped, Pending excluded, overrides resolved |
| 2 | the production `max-open-positions` control | `judge_risk_control_rejection` |
| 3 | exact reason and control | same: wire `risk-blocked` **and** stored `control` |
| 4 | no additional position | same: counts before and after |
| 5 | persisted decision | same: `engine.last` is for this proposal |
| 6 | exactly one journal event | **D3a** |
| 7 | the duplicate replays the refusal | **D3b** (payload) + **D3c** (answer) |
| 8 | the duplicate adds no journal event | **D3d** |

The precondition is still **read, never created**. The harness does not edit
limits and does not open, close or modify positions. If the ceiling would not
bind, D3 prints `NOT RUN` with the blocker and what the operator must set.

---

## 6. Regression — commands and actual results

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **clean** |
| `npx vitest run` | **470 passed, 0 failed** (14 files) |
| `engine/.venv/Scripts/python.exe -m pytest -q` (in `engine/`) | **299 passed, 0 failed** |
| `npm run build` | **Build complete** |
| `git diff --stat acd361a -- src/ package.json package-lock.json` | **empty** — no production or dependency change |

278 → **299** Python (**+21**). TypeScript unchanged at 470, as expected for a
harness correction, and run anyway.

---

## 7. Deployment decision

**No deployment was made, and none was needed.** This phase changed only the
acceptance harness, its unit tests and documentation — nothing under `src/`,
so the Worker's behaviour is byte-identical to the deployed build. Deploying
to "re-run D3" would not have helped either: D3 cannot run against the
deployed desk at all while that desk is unbound.

The existing deployed version and its evidence stand unchanged:
`72e468b8-e283-4448-83ba-d1a114de6448`, 2026-12-14T09:04:25Z, with the
harness's 7 passed / 0 failed against the dedicated test desk recorded in the
Master 03.3.1 report.

**Deployed D3 was NOT RUN.** It was NOT RUN before this correction and is NOT
RUN after it, for an unrelated reason: the desk is unbound. Nothing in this
report should be read as D3 having passed.

---

## 8. Outstanding acceptance blockers

Unchanged by this phase.

| # | Item | Blocked on |
|---|---|---|
| 1 | Master 03.2 production A, A2, D1, D2, D3, G | the dedicated test operator's authenticated session, and its paper desk bound |
| 2 | Deployed connectivity, outage-management and reconnection (Master 03.3) | the same |
| 3 | D3's precondition | the selected account at its effective `maxOpenPositions` |
| 4 | Deployed EnginePanel check | the same session |
| 5 | Cloudflare dashboard preview confirmation | a Cloudflare sign-in |
| 6 | D2 at the desk | market-dependent: a market order needs a live quote |
| 7 | Operator password rotation (audit W4) | outstanding from an earlier phase |

**Master 03.2 is not accepted. Master 03.3 is not accepted deployed.** The
implementation evidence in §4 and §6 is local, and is recorded as local.

---

## 9. Git

Three commits on `feature/python-engine-foundation`: `b46f510` the harness
correction with its tests, `5361397` these documents, and `84c0fef` adding
these hashes to this section -- a plain commit rather than an amend, because
`5361397` was already pushed and rewriting a pushed commit is not worth the
tidier history. (`84c0fef` could not name itself; a fourth commit,
documentation-only, records it.) Working tree clean, branch synchronized with origin, `main` untouched at `9c10f72`.
No commit was reset, rebased or rewritten. No credential appears in this
report or in Git.

**Out of scope and untouched:** Master 04, trading strategies, broker
integration, MT5, Exness, live execution, risk policy, the Durable Object
design, authentication, grants, the production UI, and the dedicated test
operator (retained).
