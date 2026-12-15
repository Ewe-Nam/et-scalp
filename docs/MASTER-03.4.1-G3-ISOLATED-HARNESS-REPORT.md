# Master 03.4.1 — Isolated G3 outage-closure acceptance harness

**HARNESS READY** — local implementation and regression passed.
**G3 DEPLOYED ACCEPTANCE — NOT RUN** until separately authorized and executed.
**MASTER 03 — remains conditionally accepted**, pending deployed G3 closure
evidence and the outstanding operator decisions carried from Master 03.4.

Nothing in this master was deployed. No production trading logic, risk
threshold, desk setting or account record was changed.

---

## 1. Commits

| | |
|---|---|
| Starting commit | `433517c` |
| Final commit | `223aa5a` |
| Branch | `feature/python-engine-foundation` |
| `main` | `9c10f72`, untouched |

## 2. Files changed

| File | Change |
|---|---|
| `engine/src/et_engine/acceptance.py` | Added `judge_entry_halts`, `judge_g3_preconditions`, `judge_g3_arguments`, `judge_mode_isolation`, `tests_for_mode`, the `MODE_TESTS` and `ENTRY_SPENDING_TESTS` tables, and three private helpers |
| `engine/scripts/verify_deployed.py` | Added the `g3` choice to `--only`, an early branch that takes it before any other test, and `g3_only()` |
| `engine/tests/test_g3_only.py` | **New.** 62 offline tests |
| `docs/MASTER-03.4.1-G3-ISOLATED-HARNESS-REPORT.md` | **New.** This report |

No file under `src/` was touched. The Worker, the Durable Object, the risk
engine and the migrations are exactly as Master 03.4 left them.

---

## 3. The defect this corrects

Master 03.4's deployed G3 run was refused `limit-halt` on **every** proposal,
including the one G0 opens for the outage to close. Two separate things made
that happen, and only one of them was visible in the run's output.

### 3.1 Reaching G3 costs the budget G3 needs

On a bound desk the tests before G3 each submit a proposal, and an accepted
one opens a position. The Master 03.4 run opened positions through A, A1, D1
and D2 before the outage sequence began. Those positions close — mostly at a
small loss, which is what a scalping strategy does — and the losses count
against the account's rolling daily loss limit.

So the suite spends the budget that its own last test depends on. Running
everything in order to reach G3 is part of why G3 could not run.

### 3.2 The precondition that was supposed to catch this did not

G0 was **already** gated on `will_take_an_entry`. It returned ok, and the
proposal was sent anyway and refused. The reason is written in that
function's own docstring:

> The halts that precede them -- daily loss, drawdown, consecutive losses --
> cannot be computed from a snapshot and are not guessed at.

**That is not true.** The Master 03.4 report computed all three from the
deployed snapshot, to explain the failure after the fact. The snapshot
carries `closedTrades` with `pnl` and `closedAt`, which is exactly what
`computeMetrics` in `src/lib/metrics.ts` reads.

This was confirmed against the live desk rather than argued:

```
judge_entry_halts    -> BLOCKED | daily-loss
   the account has used 488.62 of its 250 daily loss limit over
   16 trade(s) in the last 24h, so entries are halted
will_take_an_entry   -> OK      | None        <-- the gate G0 actually used
```

The old gate says yes to the desk that refuses everything. That is the
regression, and `test_this_is_the_check_the_old_one_did_not_make` pins it.

### 3.3 What `judge_entry_halts` mirrors

Taken from `computeMetrics` and `accountGate`, not approximated:

- The daily figures are a **rolling 24 hours**, not a calendar day.
- `dailyLossUsed` includes unrealized loss on open positions, but only when
  it is a loss — `min(0, unrealized)`. An unrealized **profit** does not
  offset the day's realized losses.
- A `Pending` order contributes no unrealized P&L.
- Drawdown runs over the account's **entire** closed history and is a
  percentage of **current equity**. It therefore never decays — there is no
  reset path but raising the limit or clearing history.
- A consecutive loss is `pnl <= 0`. A flat trade does not break the run.

Each of those is a separate test, because each is a way to be quietly wrong.

---

## 4. The G3-only execution flow

`--only g3` branches in `main()` **before the E phase**, so nothing unrelated
is sent. In order:

1. **Argument contract** — `judge_g3_arguments`. `--bound` and
   `--session-file` are required. A g3-only invocation never falls back to
   the main run; it reports BLOCKED and exits.
2. **Read the desk** through the operator's session.
3. **Preconditions** — `judge_g3_preconditions`, in the desk's own order:
   bound → bot `Running` → feed live with a usable mark → **the three
   halts** → entry room and frequency limits. Any failure is a **BLOCKER**,
   not a FAIL, and **nothing is sent**.
   Connectivity is deliberately *not* checked here; see §4.1.
4. **Print the plan**, naming the single proposal it intends to submit and
   the exact take-profit and mark.
5. **G1** — one poll to establish contact, then confirm the desk reports
   the engine connected. If it does not, the run **blocks before G0**:
   without contact there is no outage to create.
6. **G0** — **exactly one** market proposal through the ordinary route, with
   the take-profit `--g-tp` above the mark. If refused, the run **stops**:
   no alternative is tried.
7. **Outage** — `--g-wait` seconds. **No heartbeat is sent** from here until
   G5. Both the start and the end are timestamped.
8. **G2** — the engine is absent, nothing opened, the episode logged once,
   counted from the journal baseline captured before the outage.
9. **G3** — the desk kept managing the book it held.
10. **G3a** — a held position reached its close during the outage. If it did
    not, **NOT RUN**, and G3b–G3d are not inspected.
11. **G3b / G3c / G3d** — history under the right ticket, the journal entry
    once within this episode, and no duplication.
12. **G4 / G4a** — one proposal from the absent engine, expected to be
    refused `engine-not-connected`, asserted to have opened nothing.
13. **G5** — one poll, then read the desk to confirm it sees the engine.
    **G6 is deliberately not run.**

### 4.1 Contact is established before it is asserted

The first live invocation of this mode blocked on `connectivity-absent`
against a desk that was otherwise ready, and that was a defect in this
master, not in the desk.

During this test **the harness is the engine**. Its own G1 poll is the only
thing recording contact. A preflight that demanded a connected engine before
polling could therefore never be satisfied by a run that had not already been
started by something else — which is not how the operator will invoke it.

Connectivity moved out of the preflight (`require_connected=False`) and into
G1, where contact is made and then asserted, still ahead of any proposal. A
desk that stays absent after the poll blocks before G0, because an outage
cannot interrupt contact that was never there. Three tests cover this, among
them `test_a_cold_desk_still_reaches_g1_and_opens_its_position`.

Verified live afterwards: against the halted test desk the mode now reaches
the halt check and reports `daily-loss` — the real blocker — **having sent
nothing at all**.

### What it sends, in total

**Four requests**: two polls (G1, G5) and two proposals (G0, G4). Exactly one
of them can open a position. `test_the_whole_run_sends_four_requests_and_no_more`
asserts the count directly.

### Why G6 is excluded

G6 opens a position to establish that the desk takes proposals again. G5
establishes that the desk sees the engine again by **reading** the desk.
Spending an entry to confirm what a read already showed is the behaviour this
master exists to stop. This is a deliberate reduction in what the isolated
mode asserts, and it is recorded here rather than left to be discovered.

---

## 5. Proof the unrelated tests cannot run

Two independent mechanisms, both tested.

**The mode table.** `MODE_TESTS["g3"]` lists only the G sequence.
`judge_mode_isolation("g3")` refuses any overlap with A, A1, A2, A2a, C, D1,
D2, D3, D3a–D3d, F, B, E1–E3, A0 or G6, and separately refuses any mode whose
entry-spending tests are not exactly `{G0}`.

**What it actually sends.** The sequence is driven through injected transport
in the tests, so the assertions are about recorded requests, not intentions:

| Test | Asserts |
|---|---|
| `test_unrelated_acceptance_tests_are_not_in_the_mode` | 18 parametrized cases, one per excluded test |
| `test_exactly_one_test_in_the_mode_can_open_a_position` | `{G0}` and nothing else |
| `test_the_whole_run_sends_four_requests_and_no_more` | the recorded request count |
| `test_it_opens_exactly_one_position` | one `g3-open` proposal |
| `test_it_sends_no_heartbeat_once_the_outage_has_begun` | no poll between the sleep and G5 |
| `test_it_never_sends_a_proposal_after_reconnecting` | nothing after the last poll |
| `test_it_does_not_try_a_second_proposal` | a refused G0 sends no alternative |
| `test_nothing_at_all_is_sent_when_the_desk_is_halted` | zero requests |
| `test_g3a_passes_only_when_a_held_position_actually_closed` | G3a needs a real close |
| `test_the_main_mode_is_unchanged` / `test_the_d3_mode_is_unchanged` | the other modes' contents |

The brief's seventeen required proofs are all covered; the mapping is the
table above plus `TestTheArgumentContract` (items 3–4) and
`TestPreconditionsStopItBeforeItSends` (items 5–10).

---

## 6. Local regression

Run after the change, on this working tree:

| Suite | Result |
|---|---|
| `pytest engine/` | **459 passed** (397 before, +62) |
| `npx vitest run` | **527 passed**, 16 files (unchanged) |
| `npx tsc --noEmit` | clean, no output |
| `npm run build` | **Build complete** |

No test was removed, weakened or skipped. The TypeScript counts are unchanged
because nothing under `src/` was touched.

**Deployed smoke test of the preserved modes.** `--only main` and `--only d3`
were each run unbound against production. Both reached the same point and
reported identically: **6 passed, 1 failed**, the failure being `F`, which is
the pre-existing condition recorded in Master 03.3.3 — `F` asserts what an
*unbound* desk answers, and the test desk is bound. That is unchanged by this
master.

---

## 7. Nothing production changed

| | |
|---|---|
| Files under `src/` changed | **none** |
| Risk thresholds changed | **none** — no limit was read for anything but a precondition |
| Desk settings changed | **none** |
| Historical trades cleared | **no** |
| Account balances or drawdown records altered | **no** |
| Migrations added or applied | **none** |
| Deployments made | **none** |
| Live trading / broker execution / MT5 / Exness | **not touched** |
| `main` | `9c10f72`, untouched |

The harness reads limits so it can refuse to start. It never writes one.

---

## 8. The operator's command for the deployed run

```
engine\.venv\Scripts\python.exe engine\scripts\verify_deployed.py ^
  --desk d809bf82-02df-49ff-8db4-31d605f28ae1 ^
  --bound --only g3 --session-file <path-to-cookie-header-file>
```

`--g-tp` (default 0.40) sets how far above the mark the take-profit sits, and
`--g-wait` (default 260) the outage length. Neither needs changing.

## 9. Operator preconditions

1. A session for the **dedicated test operator** `engine-test@et-scalp.invalid`
   — not the ordinary operator. The cookie header written to a file, path
   passed to `--session-file`. No credential through chat.
2. The test desk bound, with its bot `Running` and the feed live.
3. Nothing else polling the desk. **The harness establishes contact itself**
   at G1 and is the only thing recording it, which is what makes the outage
   an outage. Do not run the Python agent alongside it: a heartbeat from
   anywhere else during the window would end the absence being measured.
4. No operator action during the run. The harness controls the outage by
   simply not polling; the "stop the agent" line in the output is a
   precaution for the case where the agent is already running.
5. **The desk's daily loss limit not already spent.** This is the one that
   stopped Master 03.4, and the harness now checks it before sending
   anything. It must be read from the live desk, not assumed to have cleared
   on a schedule.

---

## 10. Known limitations and remaining blockers

**The deployed G3 has still not run.** Everything below is local unit-test
evidence. No deployed acceptance evidence was produced by this master.

- **The test desk was halted throughout.** Read live at **2026-12-15
  08:32Z**: **488.62** used of **250**, over 16 trades still inside the
  rolling 24 hours, all closed by the Master 03.3.3 run between 13:01:30Z
  and 15:00:08Z on 2026-12-14. The harness now reports this as a blocker
  instead of discovering it by being refused.
- **It clears at 2026-12-15 15:00:09Z**, computed from the live desk against
  production's own rule — one second after the newest of those trades falls
  outside the window, at which point usage drops to 0.00. The losses are
  clustered at the end of that run, so no partial ageing brings it under the
  limit beforehand. **This must be re-read before the run, not assumed**: it
  is a rolling window over the account's own trades, not a scheduled reset,
  and any trade closed in the meantime moves it.
- **G3a remains at the market's discretion.** The harness can ask for a
  take-profit a few tenths from the mark; whether gold travels that far
  inside the outage window is not the harness's to arrange. A window that
  closes with the position still open is reported NOT RUN, never a pass.
- **`will_take_an_entry` was left as it is.** The brief requires `main` and
  `d3` to keep their behaviour, so the new halt check was added to the
  isolated path rather than retrofitted into the shared gate. The same
  blindness therefore remains in `main` and `d3`, which is why those modes
  can still reach a proposal that the desk will refuse. **Recommended
  follow-up**, not done here: wire `judge_entry_halts` into
  `will_take_an_entry` so every mode benefits.
- **Unrealized P&L is computed only when the snapshot carries the fields**
  (`pipSize`, `pipValue`, `lots`, `currentPrice`, `entryPrice`). Where it
  does not, the contribution is zero, which can only make the precondition
  more permissive. The judgement says which case it is looking at.
- Everything carried from Master 03.4 is still open: the loss-limit policy
  decision, the Cloudflare dashboard confirmation of the preview setting, the
  static-asset header gap, no second factor on the operator account, and
  Exness phase B's four unanswered questions.

**Master 04 has not been started.**
