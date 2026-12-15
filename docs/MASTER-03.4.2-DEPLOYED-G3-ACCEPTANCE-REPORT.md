# Master 03.4.2 — Deployed G3 outage-closure acceptance

## Verdict: **BLOCKED**

There were two attempts under this master, both blocked, for different
reasons. **Neither opened a position, and neither altered the desk.**

| Attempt | Time | Stopped at | Cause |
|---|---|---|---|
| First | 08:41:29Z | preflight | the desk's own daily loss limit, 488.62 of 250 |
| Second | 15:01:05Z | G0, after a passing preflight | **the harness asked for an invalid take-profit** |

The first blocker was the test desk behaving correctly. **The second is a
defect in the harness**, found only by running it against production:
§8 below has the diagnosis. G3a has still never executed, and the deployed
outage-closure property is still undemonstrated.

Sections 1–7 record the first attempt as written at the time. Section 8
records the second.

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

**BLOCKED** — twice. The first attempt stopped at the preflight on the test
desk's own daily loss limit, 488.62 used of 250. The second passed every
preflight condition and was refused by the desk at G0, because the harness
computed a take-profit the desk could not accept. No proposal was ever
accepted, no position was opened, no desk state was altered, and no risk
control was touched or weakened in either attempt.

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
