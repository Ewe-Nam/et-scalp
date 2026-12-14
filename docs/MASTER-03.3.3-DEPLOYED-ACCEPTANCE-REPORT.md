# Master 03.3.3 — Deployed acceptance: harness corrections and a clean run

**Branch:** `feature/python-engine-foundation`
**Starting commit:** `e193d9d` (clean tree, in sync with origin)
**Commits:** `221288b` the first correction and its tests, `b84f669` the three
outage corrections and theirs, plus this report (§11)
**`main`:** untouched at `9c10f72`
**Deployed version:** unchanged — `72e468b8-e283-4448-83ba-d1a114de6448`,
deployed 2026-12-14T09:04:25.993699Z
**Execution mode:** PAPER ONLY. No broker order, no MT5, no Exness.

The deployed acceptance tests that Master 03.2 left blocked have now run, and
pass. **No production code was changed in this phase**: the diff against
`e193d9d` touches nothing under `src/` and no dependency, so nothing here
required a deployment.

Every failure encountered today was a fault in the harness. The desk behaved
as specified throughout, including in the six cases where the harness reported
it had not.

---

## 1. What was actually blocking acceptance

Nothing technical. The dedicated test operator `engine-test@et-scalp.invalid`
existed, was verified, held a credential and a desk grant, and had **zero
sessions** — nobody had ever signed in as it. There is no email sender, no
verification gate, no OTP and no reset flow anywhere in the application, so
the `.invalid` address was never an obstacle: it is a valid address string,
and nothing in this build ever mails one.

The operator signed in at 11:10:57Z and bound the desk. That removed the
blocker standing since Master 03.2.

---

## 2. Desk preparation (operator actions, recorded)

The test desk was new and empty, so proposals were refused at the first gate.
These commands were sent through `POST /api/desk` — the same session-
authenticated path the UI uses — at 13:00:56Z:

| Command | Value |
|---|---|
| `upsertAccount` | Custom Broker / MT5, mode **Paper**, status Connected, 10,000 USD, XAUUSD mapped through |
| `setAutomationEnabled` | on, as its own command so it journals as an operator decision |
| `upsertStrategy` | XAUUSD, both directions, cooldown 0, news blackout off |
| `setActiveStrategy`, `selectAccount` | the pair above |
| `setBotState` | Running |

No provider and no prop-firm profile, so no compliance profile was created and
**no account was pre-approved**. Compliance is not part of `accountGate`
eligibility, so none was needed.

Two further operator actions, each taken deliberately between phases and never
by the harness:

- **The paper book was cleared** once, before the D1/D2 phase.
- **`maxOpenPositions` was lowered to 1** for the ceiling phase and **restored
  to 6** immediately afterwards.

---

## 3. The four harness defects

### 3.1 `F` and `B` were run against a bound desk

`F` asserts that an **unbound** desk refuses a proposal with `desk-not-bound`.
Once the operator bound the desk, that is not an answer the desk can give, so
`F` failed while production was behaving exactly as specified — and `B`, which
replays `F`'s refusal, failed with it.

Reported now as **N/A**, a third outcome. Counting such a test as a pass or a
failure is a false statement in one direction or the other.

### 3.2 The entry levels were a year out of date

The harness carried `entryPrice=4000.0, stopLoss=3995.5, takeProfits=[4009.0]`
— the market when they were typed. Gold's live mid on the desk's own feed was
**3702.94**. The desk marks every position against that feed, so the limit
filled 300 above the mark and was stopped out on the next tick:

```
order.filled   Simulated buy setup on XAUUSD from an engine proposal: 2 order(s) at 4000
stop.loss-hit  Simulated position 483882121 on XAUUSD closed by stop loss at 3995.5, result -49.50
stop.loss-hit  Simulated position 483882120 on XAUUSD closed by stop loss at 3995.5, result -49.50
```

`A` still passed — the proposal **was** accepted — and `A2` then failed,
because by the time it looked the positions were gone. Both results were
correct about the desk and wrong about the test.

### 3.3 The run spent its own order budget

`maxOrdersPerMinute` is 2 setups' worth. `F` opened two and `A` opened two, so
`D1` and `D2` met `risk-blocked` on the way to the validation rules they exist
to test.

### 3.4 `G3` could never have passed

It matched held positions against closed trades by `id`. `closedTrade(...)` in
`src/lib/sim/engine.ts:213` is handed a fresh `nextId()` and carries only the
position's `ticket` across, so the match found nothing and every position that
closed during an outage read as stranded.

Its own fixture hid this by giving the closed trade the **same id** as the
position — a record no desk produces. The test agreed with the bug.

### 3.5 `G2` counted the desk's whole history

"Logged once" meant once ever rather than once in the episode. A test desk
that had been through four outages in a day read as one flooding its journal
four times. Every entry was correct.

### 3.6 `D1`, `D2` and `G6` checked only the position ceiling

`accountGate` enforces four concurrency and frequency limits. Three
acceptance runs inside an hour spend the hourly budget, and all three tests
then failed against a desk enforcing precisely the control it was configured
to enforce:

```
rejected control: max-trades-per-hour | risk-blocked
```

---

## 4. Two findings that are not defects

**`expired` is unreachable from outside.** `admitProposal` checks it ahead of
the bot-state and connectivity gates, but the route's schema rejects a past
`expiresAt` with HTTP 400 before the desk decides anything. The rejection can
only arise from a proposal that expires in flight. This was discovered by
trying to use it as a stable refusal for `B`, and it is why `B` is N/A on a
bound desk rather than rewritten.

**`D1`/`D2` and `D3` cannot share a desk state.** `accountGate` reaches
`max-open-positions` before the stop-side and take-profit rules, so a ceiling
tight enough for `D3` turns `D1` and `D2` away before they arrive. This is why
`D3` had been permanently NOT RUN: the only ceiling that let a run reach it
was one that could not bind. `D3` now has its own phase, `--only d3`.

---

## 5. The corrections

| Correction | Where |
|---|---|
| `F`/`B` reported N/A when the desk is bound; `C` moves after `A` and uses the id `A` decided | `verify_deployed.py` |
| Levels taken from the mid the desk is marking against, stop a proportional 1% away | `verify_deployed.py`, `price_levels` |
| The run waits out `maxOrdersPerMinute` rather than raising it | `verify_deployed.py` |
| `D3` given its own phase, `--only d3` | `verify_deployed.py` |
| `A2` gains an identity-based companion, `A2a` | `judge_opened_nothing_new` |
| Closed trades matched on `ticket` | `judge_positions_managed` |
| Absence entries counted within the episode | `judge_absence`, `journal_ids` |
| The precondition walks all four limits in production's order | `will_take_an_entry` |
| An unrelated `risk-blocked` is named from the desk's own record | `judge_desk_rejection` |

On that last point: the route answers the engine with a reason and nothing
more, deliberately — `control` is operator-facing wording and the engine is a
research service, not an operator. The limit is therefore read from the desk
snapshot the harness already holds, not from the response.

**The harness still never arranges its own preconditions.** It reads them and
says what is missing. Clearing the book and moving the ceiling were operator
actions, taken between phases and recorded in §2.

---

## 6. New judgements (`engine/src/et_engine/acceptance.py`)

`desk_bound`, `live_mid`, `price_levels`, `position_ids`,
`judge_opened_nothing_new`, `has_entry_room`, `journal_ids`,
`will_take_an_entry`, `_opened_within`.

Modified: `judge_positions_managed`, `judge_absence`, `judge_desk_rejection`.

Tests grew **299 → 379** (`221288b` took it to 362, `b84f669` to 379).
Among them: `has_entry_room` is proved the exact inverse of
`at_position_ceiling` across every book size from 0 to 8; and a regression
asserts a closed trade's id differs from its position's while the tickets
agree, so the §3.4 defect cannot return through the fixture that hid it.

---

## 7. Acceptance results

All three phases ran against `72e468b8-e283-4448-83ba-d1a114de6448` with the
dedicated test operator's own session.

| Phase | Run | Result |
|---|---|---|
| Unbound (earlier, ~09:05Z) | — | 7 passed; `F` answered `desk-not-bound` |
| Bound, desk unconfigured | `1797253272` (13:01:12Z) | 7 passed, 6 failed — all `bot-not-running` |
| **Main, corrected** | `1797255201` (13:33:21Z) | **13 passed, 0 failed** |
| **Ceiling (`--only d3`)** | after the ceiling was lowered to 1 | **9 passed, 0 failed** |
| **Main + G** | `1797257338` (14:08:58Z) | **21 passed, 0 failed** |

The final run, in full: `E1`, `E2`, `E3`, `A0`, `A`, `A1`, `A2`, `A2a`, `C`,
`D1` and `D2` with both desk records agreeing, `G1`–`G6`, `G4a`. `F`, `B` and
`D3` reported N/A for the reasons in §3.1 and §4.

Selected evidence:

```
A    accepted, 2 position(s) opened at 3703.86 (proposal)
C    HTTP 422 reason=idempotency-conflict
D1   refused as invalid-take-profit; no position opened
D2   refused as stop-on-wrong-side; no position opened
D3   refused by max-open-positions; no position opened
D3a  journalled once as risk-blocked (max-open-positions)
D3d  1 journal entry unchanged by the retry
G2   engine absent, 2 position(s) held and none opened, engine-absent journalled exactly once
G3   2 position(s) still managed, 0 closed normally, none opened
G4   refused as engine-not-connected; no position opened
G6   accepted, 2 position(s) opened at 3703.86 (proposal)
```

**One caveat, stated rather than glossed.** In the final run nothing closed
during the absence window — the stop sat 1% away and the market did not travel
— so `G3` exercised the "still open" branch, not the "closed and matched by
ticket" branch. The §3.4 fix is proved by unit test, **not yet demonstrated in
production.**

`D3` passed twice: once incidentally in the 13:33Z main run where the book
happened to be full, and once in its own phase against an empty book with the
ceiling at 1 — where `max-open-positions` is the only control that could have
fired. The second is the evidence that counts.

---

## 8. Regression — commands and actual results

| Command | Result |
|---|---|
| `engine/.venv/Scripts/python.exe -m pytest engine/ -q` | **379 passed** |
| `npx vitest run` | **470 passed, 14 files** (14:17:15Z) |
| `git diff --stat e193d9d HEAD -- src/` | **empty** |
| `git status -sb` | clean, in sync with origin |
| `git log --oneline -1 main` | **`9c10f72`**, untouched |

Python must be run as `engine/.venv/Scripts/python.exe`; the system
interpreter lacks `pytest-asyncio` and reports a spurious 34 failures.

---

## 9. Deployment decision

**No deployment was made, and none is needed.** The diff against `e193d9d`
touches only `engine/` and `docs/`. The Worker running today's acceptance is
the same `72e468b8-e283-4448-83ba-d1a114de6448` deployed at 09:04:25Z, which
is what makes these results evidence about the deployed build rather than
about a build made to suit them.

---

## 10. Session handling and outstanding items

The operator's session cookie was read from a file, never from a command line,
and both cookie files were deleted when the runs finished. One operational
slip is recorded rather than omitted: while checking the file's **shape**, the
first 24 characters of the 81-character cookie were printed to the session
transcript. The remaining 57 were not, so the value is not reconstructable
from it, but the session should be signed out rather than left to expire at
19:32Z. No password, token or secret appears in this repository.
*(Master 03.3.4 records the supported revocation for that session.)*

Outstanding across phases, unchanged by this one:

- **W4 — rotate the operator password burned into a terminal scrollback in an
  earlier session.** Still outstanding, still the highest-priority item.
  *(Master 03.3.4, 2026-12-14: the account is identified and the procedure
  established — see `MASTER-03.3.4-W4-CREDENTIAL-ROTATION-READINESS.md`. The
  rotation itself remains the operator's to perform.)*
- W1 per-email sign-in rate limit; W3 security headers.
- The Cloudflare dashboard preview confirmation.
- The loss-limit decision (audit 10.4) and Exness phase B's four open
  questions.
- `engine/.env` still points `ET_WORKER_BASE_URL` at `http://127.0.0.1:3001`.
- Repeated acceptance runs exhaust the desk's hourly trade budget and degrade
  one another. A `resetDesk` between runs would be cleaner than waiting; the
  final run here simply waited for slots to age out.
- `G3`'s ticket matching awaits a production run in which a position closes
  during the absence window.

Master 04 has not been started.

---

## 11. Git

Four commits on `feature/python-engine-foundation`: `221288b` the first
harness correction with its tests, `b84f669` the three outage corrections with
theirs, `124397c` this report and the protocol note, and a documentation-only
follow-up recording these hashes — `124397c` could not name itself, and
amending a pushed commit to tidy that is not worth rewriting history for.
`main` is untouched at `9c10f72` and the working tree is clean.
