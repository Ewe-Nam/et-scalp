# Master 03.4.2 — Deployed G3 outage-closure acceptance

## Verdict: **substance demonstrated; strict G3a NOT RUN**

Four attempts.

| Attempt | Time | Outcome |
|---|---|---|
| First | 08:41:29Z | BLOCKED at preflight — the desk's own daily loss limit, 488.62 of 250 |
| Second | 15:01:05Z | BLOCKED at G0 — the harness asked for an invalid take-profit |
| Third | 15:16:01Z | 11 passed — but G3a's closure landed 2.5s in, before the desk marked the engine absent (§9) |
| Fourth | 15:36:15Z | **7 passed, G3a NOT RUN** under the tightened assertion (§10) |

**What is demonstrated.** The desk closes positions it holds with **no
engine instruction of any kind**, records them in history under their own
tickets, journals each closure once, duplicates nothing, refuses proposals
from an absent engine and journals that refusal, and sees the engine again on
reconnection. All of that has passed against production, twice.

**What is not.** That the desk closes a position *after* it has marked the
engine absent. Both runs that opened a position had it close within seconds —
2.5s and 8s — because a take-profit 0.40 away is reached almost immediately.
§10.4 shows why this will keep happening and what offset would actually
test it.

The fourth run is a **correct NOT RUN, not a regression**: the desk behaved
identically, and the assertion simply stopped accepting evidence that does
not bear on the claim.

Sections 1–7 record the first attempt as written at the time; §8 the second;
§9 the third; §10 the fourth.

---

## 1. Commits

| | |
|---|---|
| Starting commit | `ab0d76c` |
| Final commit | `477fe2a` |
| Branch | `feature/python-engine-foundation` |
| `main` | `9c10f72`, untouched |

## 2. Execution command — **not executed**

The authorized command, with the repository's actual argument names
(`--desk` is required and is part of the existing interface):

```
engine\.venv\Scripts\python.exe engine\scripts\verify_deployed.py ^
  --only g3 --g --bound ^
  --desk d809bf82-02df-49ff-8db4-31d605f28ae1 ^
  --session-file <dedicated-session-file>
```

**It was not run under this master.** §3 authorizes execution only after
every preflight condition passes, and condition 4 did not. The preflight was
performed read-only, through the same judgements the harness itself uses.

## 3. Live preflight — 2026-12-15 08:41:29Z

Read from the deployed desk at the moment of the attempt. Nothing was taken
from yesterday's report or from the scheduled clearance time.

| # | Condition | Value | Result |
|---|---|---|---|
| 1 | Dedicated test operator session | HTTP 200 from `/api/desk` | **PASS** |
| 2 | Desk bound to the engine grant | `engine.bound = true` | **PASS** |
| 3 | Desk Running, live quote | `botState Running`, feed `live`, XAUUSD mid **3703.335** | **PASS** |
| 4 | Rolling 24h daily-loss permits entry | **488.62 used of 250**, 16 trades inside the window | **FAIL — `daily-loss`** |
| 5 | Drawdown and consecutive-loss permit entry | not reached; both were clear when last computed | not reached |
| 6 | `maxOpenPositions` / `positionsPerSetup` permit the entry | ceiling check **PERMIT**, 0 of 6 held | **PASS** |
| 7 | `maxOrdersPerMinute` and frequency controls | **PERMIT** | **PASS** |
| 8 | No unexpected open positions | **0 open positions** | **PASS** |
| 9 | No other engine polling this desk | no local engine process; desk reports engine **absent** | **PASS** |

**Preflight verdict: STOP — `daily-loss`.**

### Effective rules on the selected account

Resolved through `effective_rules`, the same strategy → account → global →
defaults chain the Durable Object uses. Not approximated, and not read from
`defaults` alone.

| Rule | Value |
|---|---|
| `dailyLossLimit` | **250** |
| `maxDrawdownPct` | 8 |
| `maxConsecutiveLosses` | 4 |
| `maxOpenPositions` | 6 |
| `positionsPerSetup` | **2** |
| `maxOrdersPerMinute` | 4 |
| `maxTradesPerHour` | 12 |
| Account equity | 9,593.34 |

### The production calculation, not an approximation

`judge_entry_halts` mirrors `computeMetrics` in `src/lib/metrics.ts` and the
halt arm of `accountGate` in `src/lib/sim/admit.ts`: a rolling 24 hours,
`dailyLossUsed = max(0, -(realized + min(0, unrealized)))`, `Pending` orders
contributing nothing, drawdown over the whole closed history as a share of
current equity, and `pnl <= 0` counting as a loss.

```
4-5. halts (loss/dd/streak): BLOCK [daily-loss]
      the account has used 488.62 of its 250 daily loss limit
      over 16 trade(s) in the last 24h, so entries are halted
```

### When it clears

Computed from the live desk against production's own rule, **not assumed
from a schedule**:

| | |
|---|---|
| Usage now | 488.62 of 250 |
| Trades inside the rolling window | 16 |
| Oldest / newest of them | 2026-12-14 13:01:30Z / 15:00:08Z |
| **Clears at** | **2026-12-15 15:00:09Z** (6.3 hours after this preflight) |

The losses are clustered at the end of that run, so no partial ageing brings
usage under the limit beforehand; it drops from 488.62 straight to 0.00 as
the last trade leaves the window. **This must be re-read immediately before
any future attempt.** It is a rolling window over the account's own trades,
so any trade closed in the meantime moves it.

## 4. G3 evidence

Every assertion is **NOT RUN**. The run stopped before G1.

| Assertion | Result | Reason |
|---|---|---|
| G1 — contact established and verified | **NOT RUN** | preflight stopped the run |
| G0 — one ordinary proposal | **NOT RUN** | nothing was sent |
| G3a — a held position closes naturally during the outage | **NOT RUN** | no position was opened |
| G3b — closed-trade history under the matching ticket | **NOT RUN** | depends on G3a |
| G3c — the journal event present exactly once | **NOT RUN** | depends on G3a |
| G3d — no duplicate closure or journal event | **NOT RUN** | depends on G3a |
| G5 — no new position admitted while absent | **NOT RUN** | no outage was created |
| Reconnect — connectivity restored after the outage | **NOT RUN** | no outage was created |

**G3a is not claimed.** Per §5, G3a is mandatory for a successful
outage-closure acceptance, and no evidence for it was produced.

### Identifiers

None. No proposal ID, position ID, ticket, entry price or target exists,
because no proposal was constructed or sent.

### Request sequence

**Empty.** The only network traffic was authenticated **read-only** `GET
/api/desk` calls performed by the preflight. No `POST` to
`/api/engine/poll` or `/api/engine/proposal` was made under this master, so
the question of a heartbeat during an outage does not arise — there was no
outage.

## 5. What was not changed

| | |
|---|---|
| `dailyLossLimit`, `maxDrawdownPct`, `maxConsecutiveLosses` | **unchanged** |
| `maxOpenPositions`, `positionsPerSetup`, `maxOrdersPerMinute` | **unchanged** |
| P&L, trade history, balances, drawdown, consecutive-loss state | **unchanged** |
| Positions opened, closed or modified | **none** |
| Synthetic positions or closure events | **none** |
| Desk settings or bindings | **unchanged** |
| Application source code | **unchanged** |
| Deployments or production configuration | **none** |
| Broker execution, MT5, Exness, live trading | **not touched** |
| Phases run | **none** — not `main`, not `d3`, not the full suite |
| Desk used | the dedicated test desk `d809bf…8ae1`, never the ordinary operator's |
| `main` | `9c10f72` |

## 6. An observation worth recording

The brief's preflight condition 6 asks that the controls "permit one new
position". The desk's effective `positionsPerSetup` is **2**, so an accepted
G0 opens one *setup* of **two** positions, not one. With a ceiling of 6 and
nothing held, that fits comfortably and the check passes either way — but the
wording and the desk's behaviour differ, and the difference is recorded here
rather than left to be discovered during a run.

This also bears on the blocker: two positions per setup is part of why the
Master 03.3.3 run accumulated 16 closed trades, and 488.62 of realized loss,
quickly enough to halt the desk for a full day.

## 7. What a future attempt needs

1. **Re-read the live desk.** The clearance above is computed, not scheduled.
2. The daily-loss usage under 250 at the moment of the attempt.
3. A valid session for the dedicated test operator `engine-test@et-scalp.invalid`,
   its cookie header in a file, path passed to `--session-file`.
4. The desk bound, `Running`, feed live.
5. **Nothing else polling the desk.** The harness establishes contact itself
   at G1 and is the only thing recording it; a heartbeat from a Python agent
   running alongside would end the absence being measured.
6. No operator action during the run.

Even with all of that, **G3a remains at the market's discretion**: the
harness can ask for a take-profit a few tenths from the mark, but whether
gold travels that far inside the outage window is not the harness's to
arrange. A window that closes with the position still open is NOT RUN, never
a pass.

---

## Final verdict

**Substance demonstrated; strict G3a NOT RUN.** Against the deployed desk,
positions opened through the ordinary route closed on the desk's own
lifecycle with the harness entirely silent, were recorded and journalled
correctly, nothing was duplicated, a proposal from the absent engine was
refused and journalled, and the engine was seen again on reconnection.

The one thing still unproven is a closure landing *after* the desk marks the
engine absent. Both closures came within seconds, and §10.4 explains why a
0.40 target makes that the near-certain outcome. The assertion that now
catches this is in place and correct; what it needs is a target sized to
survive the absence threshold.

No risk control was touched, raised or bypassed in any of the four attempts.
No application source was changed, nothing was deployed, the ordinary
operator's desk was never used, and `main` is still `9c10f72`.

**Master 03 remains conditionally accepted.** The deployed G3 outage-closure
property has still not been demonstrated against production.

Master 04 has not been started.

---

## 8. Second attempt — 2026-12-15, authorised after the limit cleared

### 8.1 The window cleared on its own

No limit was changed, no history was cleared and no balance was touched. The
two −235.78 closures of 2026-12-14T15:00:08Z aged out of the rolling 24-hour
window, and the used figure fell from 488.62 straight to 0.00, exactly as
§3 predicted and at the predicted time.

### 8.2 Live preflight — 2026-12-15 15:01:05Z

| # | Condition | Result |
|---|---|---|
| 1 | Test operator session valid | PASS — HTTP 200 |
| 2 | Desk bound to the engine grant | PASS |
| 3 | `botState` Running, feed live, XAUUSD mid **3696.555** | PASS |
| 4–5 | Daily loss / drawdown / consecutive losses | **PERMIT — 0.00 of 250 used** |
| 6 | Position ceiling | PASS — 0 of 6 |
| 7 | Frequency controls | PASS |
| 8 | No unexpected open positions | PASS — 0 |
| 9 | Nothing else polling the desk | PASS — no Python agent process running |

`PREFLIGHT -> GO`. Only then was the command executed, exactly as §3 of the
brief specifies and with no flag altered:

```
engine/.venv/Scripts/python.exe engine/scripts/verify_deployed.py \
  --only g3 --g --bound \
  --desk d809bf82-02df-49ff-8db4-31d605f28ae1 \
  --session-file <test operator session file>
```

Run `1797346897`.

### 8.3 Result — 1 passed, 1 failed, G2–G5 not applicable

| Test | Result |
|---|---|
| G1 the bound desk sees a connected engine | **PASS** — HTTP 200, connected |
| G0 one position is opened for the outage to close | **FAIL** — HTTP 422, `invalid-take-profit` |
| G2, G3, **G3a**, G3b, G3c, G3d, G4, G5 | **N/A** — no position was opened |

The harness stopped at the refusal and sent nothing further, as §4 requires.
No alternative proposal was constructed.

### 8.4 Diagnosis — the defect is in the harness, not the desk

The harness proposed a take-profit of **3695.55 against a mark of 3695.15**:
`mid + 0.40`, the `--g-tp` default. The desk refused it.

The desk is right to. `resolveEntryPrice` (src/lib/desk/engine.ts:186) opens a
**long at the ask** whenever the feed is live — not at the mid the harness
read:

```ts
const side = proposal.direction === "long" ? quote.ask : quote.bid;
```

and `targetsFromProposal` (src/lib/desk/engine.ts:238) then requires the
take-profit to sit strictly above *that* entry:

```ts
if (long && tp <= entry) return { rejection: "invalid-take-profit" };
```

So the offset the harness adds to the mid has to cover two things it does not
account for: **half the spread**, and **any drift between the harness's read
and the desk's resolution**. A live quote read immediately after the run:

| | |
|---|---|
| bid | 3696.14 |
| ask | 3696.55 |
| mid | 3696.345 |
| spread | **0.41** |
| ask − mid | **0.205** |
| harness offset (`--g-tp`) | **0.40** |

The margin is 0.40 − 0.205 ≈ **0.195** — smaller than gold moves between two
ticks. The mark had risen about 1.2 over the minutes around the run, so by
the time the Durable Object resolved the entry, the ask had passed the
take-profit the harness had already committed to. The refusal is a race the
harness loses whenever price ticks up in the interval, and it will recur.

This is the same class of defect as the one Master 03.4.1 fixed in G1: an
assumption in the harness about the desk's behaviour that only a live run
disproves. Unit tests could not have caught it — they mock the transport, so
there is no spread and no drift.

### 8.5 G3a is not claimed

| Assertion | Result |
|---|---|
| G3a the held position reaches its close during the outage | **NOT RUN** |
| G3b closure recorded in history | **NOT RUN** |
| G3c closure journalled with the ticket | **NOT RUN** |
| G3d no duplicate book entry | **NOT RUN** |
| G4 a proposal from an absent engine is refused | **NOT RUN** |
| G5 the desk sees the engine again | **NOT RUN** |

**Identifiers: none.** No proposal was accepted, so no position id, ticket,
entry or target exists. **Nothing is claimed about outage closure.**

### 8.6 What was not changed

Read back from the deployed desk immediately after the run:

| | Before | After |
|---|---|---|
| Open positions | 0 | **0** |
| Closed trades | 16 | **16** |
| Equity | 9,593.34 | **9,593.34** |
| `botState` | Running | **Running** |
| `dailyLossLimit`, `maxDrawdownPct`, `maxConsecutiveLosses`, `maxOpenPositions`, `positionsPerSetup`, `maxOrdersPerMinute` | — | **untouched** |

No code was deployed, no desk configuration was changed, and the ordinary
operator's desk was never used. `main` is still `9c10f72`.

### 8.7 What a third attempt needs

A harness correction, which **this master does not authorise** (§9 permits
one isolated attempt, and it has been spent):

1. Derive the take-profit from the side the desk will actually open at —
   `ask` for a long, `bid` for a short — rather than from `mid`.
2. Add a margin over that side large enough to absorb tick drift, and make it
   a named constant with the reasoning attached, not a bare default.
3. Re-read the quote immediately before sending, so the gap between the read
   and the desk's resolution is as small as the network allows.
4. Treat a refusal caused by the harness's own arithmetic as a harness
   failure in the report, distinct from a desk refusal — the current output
   reports both as a failed G0.

Point 1 alone would have let this run proceed. Even then, **G3a stays at the
market's discretion**: whether gold travels far enough inside the outage
window is not the harness's to arrange, and a window that closes with the
position still open is NOT RUN, never a pass.

---

## 9. Third attempt — 2026-12-15, with the harness corrected

### 9.1 The correction, committed before the run

`2ad38e4`, on `feature/python-engine-foundation`. The harness now reads the
side the desk will actually open at (`entry_side`), places the target beyond
that (`take_profit_for`), refuses an offset inside the price's own noise
(`judge_entry_offset`, `ENTRY_DRIFT_MARGIN = 0.25`), re-reads the quote
immediately before G0, and attributes a refusal to the harness or the desk
(`refusal_origin`). The main run's G phase carried the identical defect and
was corrected with it. **No file under `src/` was changed and nothing was
deployed.** Python 459 → 494 passed, TypeScript 527 passed, `tsc` clean.

### 9.2 Live preflight — 2026-12-15 15:16:01Z

All nine conditions passed: session valid, desk bound, `Running`, feed live
at mid 3696.955, **0.00 of 250 daily loss used**, 0 of 6 positions held,
frequency controls permitting, nothing open, and no Python agent process
running. `PREFLIGHT -> GO`. Run `1797347772`.

### 9.3 Result — 11 passed, 0 failed

| Test | Result | Evidence |
|---|---|---|
| G1 the bound desk sees a connected engine | **PASS** | HTTP 200, connected |
| G0 one position is opened for the outage to close | **PASS** | HTTP 201, **2 positions** opened at **3696.88** (`quote-ask`), tickets 483799230 / 483799231 |
| G2 the engine is absent, nothing opened, logged once | **PASS** | absent, 0 held, none opened, journalled once |
| G3 the desk kept managing the book it already held | **PASS** | 2 closed normally, none opened |
| **G3a a held position reached its close** | **PASS** | both tickets closed — see §9.4 |
| G3b the closed trade is in history under its own ticket | **PASS** | 2 rows, one each, joined by ticket |
| G3c the journal records the closure once | **PASS** | 2 `order.partial-tp` entries, one per ticket |
| G3d nothing was duplicated by the outage | **PASS** | 0 open, 18 closed, no ticket in both |
| G4 a proposal from an absent engine is refused | **PASS** | HTTP 422 `engine-not-connected`, nothing opened |
| G4a the refusal is in the operator's journal | **PASS** | journalled once |
| G5 the engine reconnects and the desk sees it | **PASS** | connected again |

G6 was deliberately not run: it opens a position to prove what G5 just read.

**Verified independently of the harness**, by reading the desk afterwards
through the operator session:

| | |
|---|---|
| Open positions | 0 |
| Closed trades | **18** (16 before) |
| Ticket 483799230 | entry 3696.88 → exit **3697.28**, `Take profit`, pnl **+2.00** |
| Ticket 483799231 | entry 3696.88 → exit **3697.28**, `Take profit`, pnl **+2.00** |
| Equity | 9,593.34 → **9,597.34** |
| Daily loss used after the run | 0.00 of 250 |

Both exits landed on the target the harness asked for, to the cent. The
`quote-ask` entry source is the fix working: the desk opened where the
corrected harness predicted it would.

### 9.4 The qualification — what G3a actually established

Both positions closed at **15:16:23.477Z**. The outage began at
**15:16:21Z**. The closure was **2.5 seconds** into a 260-second window.

The desk does not consider an engine absent until **240 seconds** of silence
(`ENGINE_STALE_SECONDS * 2`). At 15:16:23 it still saw the engine as
connected. So:

- **Established.** The desk closed two positions it held with **no engine
  instruction of any kind** — the harness sent nothing between G0 at
  15:16:21Z and G5 at 15:20:45Z. The close came from the desk's own
  lifecycle, at its own marking, and was recorded and journalled correctly.
  This is the substance of the property Master 03 claims.
- **Not established.** That the desk closes a position *after* it has marked
  the engine absent. G3a is worded "reached its close with the engine
  absent"; `judge_closed_through_lifecycle` compares the open tickets in two
  snapshots and never reads `closedAt`, so it cannot tell when inside the
  window the close happened. The wording claims more than the assertion
  checks.

This is the third defect of the same family in this harness — after the G1
ordering fault (03.4.1) and the mid-versus-ask mispricing (§8) — and it has
the same shape: an assertion whose English is stronger than its code. It is
recorded here rather than quietly fixed, because the run it qualifies has
already been reported as a pass.

A 0.40 target makes an early close *likely* rather than incidental: gold
covers that in seconds. The run did not get unlucky; the design made this
outcome the probable one.

### 9.5 What a strict G3a needs

1. Assert `closedAt` falls **after** the moment the desk would have marked
   the engine absent — outage start plus `ENGINE_STALE_SECONDS * 2` — and
   report NOT RUN, not PASS, when it lands earlier.
2. Lengthen the outage window well past that threshold (260s leaves only 20s
   of genuine absence; ~600s would leave ~360s) so there is a real interval
   in which the close can occur.
3. Keep the target reachable. The tension is real: a target far enough away
   to survive the first 240s is also one the market may never reach. A window
   that closes with the position still open remains NOT RUN, never a pass.

None of this is authorised by the present master and none of it was done.

### 9.6 What was not changed

| | |
|---|---|
| `dailyLossLimit`, `maxDrawdownPct`, `maxConsecutiveLosses`, `maxOpenPositions`, `positionsPerSetup`, `maxOrdersPerMinute` | **untouched** |
| Balances, drawdown records, trade history | **not edited** — the two new rows were written by the desk closing its own positions |
| Desk configuration, binding, grants | **unchanged** |
| Application source (`src/`) | **unchanged** |
| Deployment | **none** |
| `main` | **`9c10f72`** |
| Ordinary operator's desk | **never used** |

Two positions were opened and closed on the dedicated test desk, which is
what the authorised run exists to do. Equity rose 4.00 as a result.

---

## 10. Fourth attempt — 2026-12-15, under the tightened G3a

### 10.1 The tightening, committed before the run

`4f67a81`. `judge_closed_while_absent` calls the old lifecycle check first,
then requires at least one closure stamped **at or after outage start +
`ENGINE_STALE_SECONDS * 2`** (240s). An early close is NOT RUN, not a
failure. A closure with no usable `closedAt` blocks rather than being
assumed late. The default outage window went **260s → 600s**, because 260
left only twenty seconds of genuine absence for a closure to occur in. Both
`g3_only` and the main run's G phase use it. Python 494 → 509 passed,
TypeScript 527, `tsc` clean, no `src/` change.

One test asserts that the *old* judgement accepts the 2.5s close, so a
future revert documents exactly what it gives up.

### 10.2 Live preflight — 2026-12-15 15:36:15Z

All nine conditions passed: session valid, bound, `Running`, feed live at mid
**3685.845**, 0.00 of 250 daily loss used, 0 of 6 held, frequency permitting,
nothing open, no agent process. `PREFLIGHT -> GO`. Run `1797348992`.

### 10.3 Result — 7 passed, G3a NOT RUN

| Test | Result |
|---|---|
| G1 the bound desk sees a connected engine | **PASS** |
| G0 one position is opened for the outage to close | **PASS** — 2 positions at **3685.995** (`quote-ask`), tickets 483392710 / 483392711 |
| G2 the engine is absent, nothing opened, logged once | **PASS** |
| G3 the desk kept managing the book it already held | **PASS** — 2 closed normally, none opened |
| **G3a closed while the engine was absent** | **NOT RUN** — closed **232.6s before** the absence threshold |
| G3b, G3c, G3d | **NOT RUN** — dependent on G3a |
| G4 a proposal from an absent engine is refused | **PASS** |
| G4a the refusal is journalled | **PASS** |
| G5 the engine reconnects and the desk sees it | **PASS** |

Verified independently against the desk afterwards:

| | |
|---|---|
| Open positions | 0 |
| Closed trades | **20** (18 before) |
| Both tickets | entry 3685.995 → exit **3686.395**, `Take profit`, pnl **+2.00** each |
| Equity | 9,597.34 → **9,601.34** |
| Outage began | 15:36:40Z |
| Both closed at | **15:36:48.000Z** — **8 seconds in** |
| Daily loss used after | 0.00 of 250 |

**The desk behaved exactly as it did in the third run.** Nothing regressed.
The assertion changed, and it correctly declined to call this evidence of
outage closure.

### 10.4 Why 0.40 will never produce a late close

The third run closed 2.5s in; the fourth, 8s in, in a market that had fallen
11 points over the preceding twenty minutes. Direction barely mattered,
because tick noise covers 0.40 almost immediately.

First-passage time for a price barrier scales roughly with the **square of
the distance**. Taking the observed ~8s for 0.40, the offset needed for a
median closure around 400s — comfortably past the 240s threshold and inside
a 600s window — is approximately:

```
0.40 × √(400 / 8) ≈ 0.40 × 7.07 ≈ 2.8
```

So a target around **2.5–3.0** is the right order of magnitude, against the
current `--g-tp` default of 0.40. That is an estimate from two samples, not a
measurement, and it should be stated as such.

Cost is not the obstacle: a 0.40 move produced pnl of 2.00 per position, so
~2.8 would be roughly 14 per position and 28 for the pair, against a 250
daily limit. Several attempts are affordable without approaching any control.

The real obstacle is that a larger target may not be reached at all inside
the window, and a long in a falling market may never reach it. **A late close
cannot be arranged, only made more likely.** Any run can legitimately end
NOT RUN, and that remains the correct outcome rather than a failure.

A further consideration, not acted on: the harness opens a long only, so it
is exposed to direction. A nearer, symmetric stop would make a late close
possible in either direction, at the cost of a small loss when the stop is
the one that fires. The current stop sits ~1% away (≈37 points) and is
effectively unreachable inside ten minutes.

### 10.5 What was not changed

| | |
|---|---|
| `dailyLossLimit`, `maxDrawdownPct`, `maxConsecutiveLosses`, `maxOpenPositions`, `positionsPerSetup`, `maxOrdersPerMinute` | **untouched** |
| Balances, trade history | **not edited** — the two new rows are the desk closing its own positions |
| Desk configuration, binding, grants | **unchanged** |
| Application source (`src/`) | **unchanged** |
| Deployment | **none** |
| `main` | **`9c10f72`** |

Four trades were opened and closed across the third and fourth runs on the
dedicated test desk, for +8.00 in total. Daily loss used remains 0.00 of 250.

### 10.6 What a strict pass still needs

1. Raise `--g-tp` to roughly **2.5–3.0** and keep the 600s window.
2. Accept that the outcome is probabilistic, and treat a NOT RUN as a NOT
   RUN rather than grounds to shrink the target until something closes early.
3. Consider a nearer symmetric stop so a move in either direction can close
   the position late, weighing the small loss that brings.

None of this is authorised by the present master and none of it was done.

