# Master 27: paper desk corrections

27 December 2026. Findings 9 to 12 were taken up in [Master 28](MASTER-28-FINAL-RISK-POLICY-REVIEW.md). The text below is as it stood.

Paper trading only. Every figure here is simulated or worked out by hand. Nothing was deployed, no strategy was enabled and no order was placed.

## 1. Result

**All confirmed desk defects are fixed. No historical research result needs to be re-run.**

| # | Finding | Status |
|---|---|---|
| 1 | Size ignored the proposal's stop (Master 26 D1) | **ALREADY FIXED** in `2ba1720`. Precision check, operator edits and built-in setups added here |
| 2 | Each order of a setup took the full risk setting | **FIXED**, after the account owner decided the policy |
| 3 | R was wrong after a position met its first real price (D2) | **FIXED** |
| 4 | Parts of one position counted as separate trades (D3) | **FIXED** |
| 5 | Daily loss used a rolling 24 hours (D4) | **FIXED** |
| 6 | Percentage drawdown used today's equity (D5) | **FIXED** |
| 7 | Manual closes never reached the account balance (**new**) | **FIXED** |
| 8 | Research fills stops at their exact price (D6) | **Documented and measured.** No script changed |
| 9 | Drawdown leaves out open losses | **REQUIRES POLICY DECISION** |
| 10 | Whether the losing streak resets at 00:00 UTC | **REQUIRES POLICY DECISION** |
| 11 | No limit on total open risk | **REQUIRES POLICY DECISION** |
| 12 | Cutting a position's size by hand records no result | **UNRESOLVED**, outside this task |

These defects were in the paper desk. **They did not cause the research strategies to lose**, and no research conclusion changes.

## 2. Starting point

- Branch `feature/python-engine-foundation`, commit `2ba1720f3970becce2acc4b2f8f5ec2c64aeaa90`, clean.
- `main` at `9c10f729666a0f50688585b1b0dafae23582196d`, not touched.
- Of the Master 26 findings, only D1 had been corrected.

## 3. Risk policy used

**The risk setting covers the whole setup and is shared equally by its orders.**

The documents disagreed, so I stopped and asked:

| Source | What it implies |
|---|---|
| The setting's name, "Risk per trade" | Unclear |
| Removed replay code: "A trade is one setup: every order opened together" | Whole setup |
| Master 05 baseline: about $99 at risk on 0.5% of $10,000, two orders | Each order |
| The desk's code | Each order |

The account owner chose **whole setup** on 27 December 2026. It is recorded as D2 in [RISK-POLICY-DECISIONS.md](RISK-POLICY-DECISIONS.md).

| Level | Rule |
|---|---|
| One order | The setup's allowance divided by the number of orders, rounded down to 0.01 lots |
| One setup | At most the configured percentage or cash amount |
| Whole desk | At most six XAUUSD positions, pending included. Unchanged. No limit on total risk in money exists |

**Consequences:**

- Any account with two orders per setup now risks half what it did.
- On $10,000 at the default 0.5% and two orders, each order gets $25. **A stop more than $25 away is refused**, because 0.01 lots would risk more.
- A fixed lot names a size, not a risk, so it is not shared or checked against a risk setting.

## 4. What changed

| Correction | Where |
|---|---|
| **Shared risk.** Size comes from the order's share and the real stop. Built-in setups use the same path and also round down | `riskPerOrder`, `sizeFor`, `ordersPerSetup`, `symbolGate` in `src/lib/sim/admit.ts` |
| **Stop used as sent.** A stop finer than the symbol's price is refused, not rounded. One value is checked, sized and stored | `admitOnRoute` in `src/lib/desk/engine.ts` |
| **Edits.** An operator's change is refused if it would raise an order's risk above its current share. Smaller sizes and tighter stops always stand | `withinRisk`, `modifyPosition` in `src/lib/desk/reduce.ts` |
| **Stable R.** When a position moves to real prices, its opening stop and entry record move too | `applyQuoteSnapshot` in `src/lib/desk/reduce.ts` |
| **Position R.** Each closing now records its position and the money first risked. Position R is total P&L over that amount | `closedTrade` in `src/lib/sim/engine.ts`, `ClosedTrade` in `src/lib/types.ts` |
| **Completed trades.** Parts are added together. A position still partly open is not a trade. Every part is kept as its own record | `completedTrades` in `src/lib/metrics.ts` |
| **Entry limits.** The hourly and per-minute limits count a position once, not once per part | `openingTimes` in `metrics.ts`, `accountGate`, `computeActivity` |
| **Drawdown.** Both figures come from the running equity peak, which moves only on a new high | `equityCurve`, `computeMetrics` |
| **Daily loss.** Starts again at 00:00 UTC, worked out from epoch time so no local timezone matters | `utcDayStart`, `computeMetrics` |
| **Balance.** Manual closes and close-all now add their result to balance and equity | `markAccounts`, `closePosition`, `closeAllPositions` |
| **Screens.** History counts positions and lists executions. Daily figures say UTC. The risk field says it covers the setup | `history/page.tsx`, `LiveOverviewWorkspace.tsx`, `RightPanel.tsx`, `PositionControlWorkspace.tsx` |

**The new defect (7).** Only the timed loop added results to the balance. A trade closed by hand showed its P&L in History, but the account's equity stayed the same. That skewed the next trade's size and the drawdown base, so it had to be fixed here.

**Unchanged:** the retirement guard, six-position limit, 55-point spread limit, risk percentages, loss thresholds, eligibility rules and all strategies.

## 5. Hand-worked examples

"Before" is the same test run on `2ba1720`. "After" matched the expected value in every row. Gold is 100 ounces a lot, and slippage is $0.05 except on targets.

### Sizing and setup risk

| Input | Expected and after | Before |
|---|---|---|
| Long, 1% of $10,000, stop $5 away, 35 pips configured | 0.20 lots, $100 | Same (fixed in `2ba1720`) |
| Short, stop $8 away | 0.12 lots, $96 | Same |
| **Two orders**, stop $5 away | 2 x 0.10, **$100** | 2 x 0.20, **$200** |
| Two orders, short, stop $7 away | 2 x 0.07, $98 | 2 x 0.14, $196 |
| Three orders, $100 fixed cash, stop $5 away | 3 x 0.06, $90 | 3 x 0.20, $300 |
| Two orders at 0.5%, stop $30 away | Refused | Opened both |
| Two setups of two orders, stops $5 and $10 away | $100 each | $200 each |
| Two accounts, $10,000 and $5,000, two orders | $100 and $50 | $200 and $100 |
| Ten proposals at once, one position open, one pending | 4 open, 6 in total | Same |
| Stop at 3995.155 | Refused | Opened |
| Edit: double the size at the same stop | Refused | Accepted |
| Edit: half the size, stop twice as far | Accepted, still $100 | Same |

### R

Long 0.20 lots at 4000, stop 3995, so $100 at risk.

| Input | Expected and after |
|---|---|
| Stopped at 3995 | -$101, -1.01 R |
| Short, stop 4005, stopped | -$101, -1.01 R |
| Next quote is 3990 | -$201, -2.01 R |
| Stop moved to 4000, then hit | -$1, -0.01 R |
| Stop trailed to 4008, then hit | +$159, +1.59 R. Risk still $100 |
| Opened at a modelled 3750 with stop 3745, first real price 4000, then stopped | -$101, -1.01 R |

The first five were already right for one closing. In the last, the old code left the opening stop at 3745 while the entry moved to 4000. It would have divided by $255 instead of $5, reporting about **-0.02 R**.

### Partial closes

| Input | Expected and after | Before |
|---|---|---|
| 50% at 4005, 30% at 4010, rest stopped | $89.80, **1 trade, 1 win**, 0.898 R | 3 trades, 2 wins, 1 loss |
| 50% at 4005, rest stopped | -$0.50, **1 trade, 1 loss** | 2 trades, 50% win rate |
| 50% at 4005, rest still open | $50 realised, **0 trades** | 1 trade, 1 win |

### Drawdown

Start $10,000, then +1,000, -550, -550, +600, +1,500, -600.

| Stage | Equity | Peak | Drawdown | Percent |
|---|---|---|---|---|
| Rise | $11,000 | $11,000 | $0 | 0% |
| Fall | $10,450 | $11,000 | $550 | 5% |
| Further fall | $9,900 | $11,000 | $1,100 | **10%** |
| Recovery | $10,500 | $11,000 | $500 | 4.55% |
| New high | $12,000 | $12,000 | $0 | 0% |
| Fall again | $11,400 | $12,000 | $600 | 5% |

The old formula divided $1,100 by today's $11,400 and gave 9.65%. In a second example, $1,000 then -200, +9,200 and -500, the largest percentage fall is 20%. The old code said 5.26%.

### Daily loss

| Input | Expected and after | Before |
|---|---|---|
| -$200 at 23:59:59.999, read then, at 00:00 and at 00:01 | 200, **0, 0** | 200, 200, 200 |
| Opened 22:00, closed 00:10, -$80 | 80, on the new day | 80 |
| +$50 banked before midnight, -$30 still open, read before and after | 0, **30** | 0, 0 |
| The same -$30 closed after midnight | 30, once | 0 |

### Balance

| Input | Expected and after | Before |
|---|---|---|
| 0.20 lots at 4000 closed by hand at bid 4005 | +$99, balance **$10,099** | +$99, balance $10,000 |

## 6. How research fills stops

| Study | Trigger | Assumed fill |
|---|---|---|
| Tick studies (16, 17, 18 and adaptive exit) | The quote that crossed | Worse of the stop and that quote, plus slippage |
| Minute studies (13, 14, 22, 25) | The bid's low for a buy, the ask's high for a sell | The stop, or that minute's opening quote if it was already past. Plus slippage |

- **Observed:** bid and ask at each minute's open, high, low and close.
- **Assumed:** that the stop's own price traded when it was crossed inside a minute, and $0.05 slippage.
- Gaps between minutes are already handled conservatively. If one minute touches both stop and target, the stop counts.
- Bid and ask sides are correct.

**Measured effect.** I used the tick re-pricing saved during Master 26: 12,744 trades, 8,349 of them stopped. No new data was downloaded.

| Experiment | Trades | Reported R | At the crossing quote | Change | Worst the minute allows |
|---|---|---|---|---|---|
| 22 full setup | 438 | -0.077 | -0.082 | -0.004 | -0.152 |
| 22 raid only | 9,724 | -0.133 | -0.144 | -0.011 | -0.297 |
| 25 A | 535 | -0.179 | -0.188 | -0.009 | -0.305 |
| 25 B | 483 | -0.080 | -0.091 | -0.011 | -0.242 |
| 25 C | 75 | -0.194 | -0.202 | -0.008 | -0.318 |
| 13 zones (A4) | 1,207 | -0.073 | -0.078 | -0.005 | -0.165 |
| 13 X4, 2023-24 | 282 | +0.070 | +0.066 | -0.004 | +0.016 |

The 2R exit throughout. The crossing quote was $0.033 worse than the stop on average (median $0.018, largest $5.67). "Worst the minute allows" fills every stop at the minute's extreme. That is a limit, not an estimate.

**No reassessment is needed.** The assumption made results slightly too good, so correcting it only makes losing strategies lose a little more. No sign changes. X4 is not a tradable result: Master 13 rejected it, failing four of its nine marks.

**No research script was changed.** The real crossing price cannot be known from minute candles, and adding an allowance would be a new slippage assumption. Future studies should use the crossing quote wherever ticks exist. The OANDA minute results cannot be checked this way, because there are no OANDA ticks here.

## 7. Tests

New: `src/lib/desk/corrections.test.ts` with 24 tests, and one test for built-in setups in `signals.test.ts`. Expected values are written out by hand, not taken from the code. **19 of the 24 fail on the old code**. The other five are controls or were already right.

| Command | Result |
|---|---|
| `npx vitest run` | 1,578 passed |
| `npx vitest run --config integration/six-positions/vitest.config.ts` | 27 passed, on the real Durable Object runtime, locally |
| `cd engine && .venv/Scripts/python -m pytest -q -p no:cacheprovider` | 159 passed. Engine not changed |
| `npx tsc --noEmit` | No errors |
| `npm run build` | Succeeded |
| `npx vitest run src/lib/desk/corrections.test.ts` with `TZ=Pacific/Kiritimati`, then `TZ=America/Los_Angeles` | 24 passed each |
| `SHOW_WORKING=1 npx vitest run src/lib/desk/corrections.test.ts` | Prints name, input, expected and actual for every example |

There is no lint script. I did not open the changed screens in a browser, because they need a sign-in.

**Older tests changed.** No test was removed. 54 failed after the changes, for three reasons:

- **Smaller share.** Seven test files used stops too wide for half the risk. Six now use a closer stop. `strategy-execution.test.ts` uses 400 pips instead of 500.
- **Edits.** `position-size`, `size-freeze` and one `retirement` test moved a stop further out than the setting allows. The first two now use a fixed lot, and the third a tighter stop.
- **Losing streaks.** Two `signals` tests gave several trades the same ticket, so they now counted as one position. They have separate tickets.

## 8. Decisions and limits

**For the account owner:**

1. **Should drawdown include open losses?** It still counts closed trades only, over the account's whole history.
2. **Should the losing streak reset at 00:00 UTC?** It still uses the last 24 hours. It now counts whole positions, so two losing orders of one setup are still two losses.
3. **Should there be a limit on total open risk?** None is documented, so none was added.

**Limits to know about:**

- **Open losses at midnight.** An open loss counts in full on each day it is open, because the desk does not store equity at midnight.
- **Halts.** One already in force stays until the operator presses Run, even after midnight.
- **Cutting size by hand.** Reducing a position's lots records no closing, so the result on the removed part is lost. Fixing that means deciding how a manual partial close should fill.
- **Older accounts.** Starting equity is worked out as balance less all recorded results. An account with manual closes before this change will be off by those results. Editing a balance also shifts it.
- **Older records.** Parts closed earlier are matched by account, symbol, ticket and opening time. A position already moved to real prices under the old code keeps its wrong opening stop.
- **Maximum lots and lot steps.** These are each broker's own and are not modelled.

## 9. Final state

Branch `feature/python-engine-foundation`. The final commit is the one containing this report, on top of `2ba1720`. `main` is unchanged. **Nothing is deployed**, so the live site still has the old calculations.
