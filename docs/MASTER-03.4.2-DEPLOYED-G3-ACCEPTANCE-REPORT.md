# Master 03.4.2 — Deployed G3 outage-closure acceptance

## Verdict: **BLOCKED**

The live preflight failed. **No proposal was sent, the harness was not
invoked, and the desk was not altered in any way.** Per §2 and §7 of the
brief the run stopped at the preflight and was not retried.

The blocker is the test desk's own daily loss limit, still in force from the
Master 03.3.3 run. It is not a defect, and nothing was done to get past it.

---

## 1. Commits

| | |
|---|---|
| Starting commit | `ab0d76c` |
| Final commit | FINAL_COMMIT |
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

**BLOCKED** — the live preflight failed on the test desk's own daily loss
limit, 488.62 used of 250. No proposal was sent, no desk state was altered,
and no risk control was touched or weakened to get past it.

**Master 03 remains conditionally accepted.** The deployed G3 outage-closure
property has still not been demonstrated against production.

Master 04 has not been started.
