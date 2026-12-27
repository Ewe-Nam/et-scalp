# Master 28: final desk risk policy and accounting review

27 December 2026. Paper trading only. Every figure is simulated or worked out by hand. Nothing was deployed, no strategy was enabled and no order was placed.

## 1. Result

**Realised profit and loss, open profit and loss, equity drawdown and remaining risk are now four separate figures, and none counts the same money twice.**

| Item | Status |
|---|---|
| Drawdown limit ignored open losses | **FIXED** |
| Equity peak was not kept | **FIXED**. Survives restarts |
| Reducing a position by hand recorded no result | **FIXED** |
| Limits could read an out-of-date balance in the tick a trade closed (**new**) | **FIXED** |
| Saving an account's settings reset its equity to the balance until the next price (**new**) | **FIXED** |
| Overview said its daily figures were "rolling 24-hour" (**new**) | **FIXED** |
| Remaining risk to the stops was not measured | **FIXED**. Shown, blocks nothing |
| Limit on total open risk | **POLICY DECISION REQUIRED**. None exists, none was added |
| Consecutive-loss halt | **ALREADY CORRECT**. Reset rule now documented |
| Daily loss, setup risk, per-order risk, six-position limit | **ALREADY CORRECT** |
| Increasing a position by hand invents profit or loss (**new**) | **POLICY DECISION REQUIRED** |
| Closed-trade drawdown never resets | **POLICY DECISION REQUIRED** |
| Python engine changes | **NOT APPLICABLE**. It holds no accounts or positions |
| Open losses from before this change | **UNRESOLVED**. Never stored, so they cannot be recovered |

## 2. Starting point

- Branch `feature/python-engine-foundation`, commit `1252442ff50c54f854be6b7d8662522e1a2541fc`, clean.
- `main` at `9c10f729666a0f50688585b1b0dafae23582196d`, not touched.

| Area | Behaviour found |
|---|---|
| Drawdown | Closed trades only, whole history, measured from the peak |
| Daily loss | Closings since 00:00 UTC plus open losses |
| Losing streak | Whole positions, last 24 hours, a win clears it |
| Total open risk | No figure, no limit, no documented policy |
| Manual reduction | Lots removed. No closing, no result, no change to the balance |
| Six-position limit | Whole desk, pending included, checked under a lock |

## 3. Decisions and why

**Drawdown counts open losses (D3).** Your brief proposed the policy. I added two details:

- **It uses the fall as it is now.** Otherwise a brief open loss past 8% would block the account for good, because there is no way to reset drawdown.
- **The closed-trade check stays.** The same limit applies to both, so nothing that was blocked before is now allowed.

**The losing streak is unchanged (D4).** It already meets every point in the brief. A loss drops out 24 hours after it closed, and midnight does not clear it. A result of exactly $0 counts as a loss.

**No open-risk limit.** I searched the project's documents and found no approved limit. The figure is shown, and a test confirms it blocks nothing.

**A reduction needs a price.** It is now a partial close, so with no usable price it is refused, the same as a manual close. Before, it was allowed.

All of these are in [RISK-POLICY-DECISIONS.md](RISK-POLICY-DECISIONS.md).

## 4. What changed

| Change | Where |
|---|---|
| Equity peak, worst fall and their dates kept for each account | `EquityHistory` in `src/lib/types.ts`, `trackEquity` in `src/lib/metrics.ts`, `markAccounts` in `src/lib/desk/reduce.ts` |
| Equity drawdown now and at worst, beside the closed-trade figure | `computeMetrics` |
| Drawdown limit also checks equity | `accountGate` in `src/lib/sim/admit.ts` |
| Remaining risk for a position, account and desk | `riskToStop`, `openRisk`, `deskOpenRisk` in `metrics.ts` |
| Manual reduction fills at the bid or ask with slippage, and is recorded | `reduceTo`, `modifyPosition` in `reduce.ts`, `closeAtMarket` in `src/lib/sim/engine.ts` |
| Limits read the balance after this tick's closings | `advance` in `reduce.ts` |
| Account edits: the peak moves with the balance, and the browser cannot set it | `upsertAccount` in `reduce.ts` |
| New figures and corrected wording on screen | `RightPanel.tsx`, `LiveOverviewWorkspace.tsx`, `ModifyDialog.tsx`, `selectors.ts` |

**Unchanged:** the retirement guard, six-position limit, 55-point spread limit, risk percentages, loss thresholds, eligibility rules and all strategies.

## 5. How the controls fit together

| Figure | Type | Counts | Scope |
|---|---|---|---|
| Setup risk, shared by its orders | Blocks | New setup only | Account |
| Six XAUUSD positions | Blocks | Open and pending | Whole desk |
| Daily loss | Blocks | Closed since 00:00 UTC, plus open losses | Account |
| Closed-trade drawdown | Blocks | Closed only | Account |
| Equity drawdown now | Blocks | Closed and open | Account |
| Losing streak | Blocks | Completed positions, 24 hours | Account |
| Worst equity drawdown | Shown only | Closed and open | Account |
| Open risk to stops | Shown only | Open and pending | Account and desk |

**Why nothing is counted twice:**

- When a loss closes, it leaves open profit and loss in the same step as it reaches the balance.
- Open risk runs from the **current** price to the stop. What has already been lost is in equity, not in open risk.
- Different limits may react to the same loss. That is intended: each measures something different.

If a position has no stop or no current price, or accounts use different currencies, open risk shows **Unknown**, not zero.

## 6. Hand-worked examples

Gold is 100 ounces a lot, so 0.20 lots move $20 for each $1. Slippage is $0.05. "After" matched the expected value in every row. "Before" is the same test on `1252442`.

### Equity drawdown

Long 0.20 lots at 4000, balance $10,000. The desk was saved and reloaded between stages.

| Stage | Equity | Peak | Drawdown now | Worst |
|---|---|---|---|---|
| 1. Bid 4010 | $10,200 | $10,200 | $0 | $0 |
| 2. Bid 3980 | $9,600 | $10,200 | $600, 5.88% | $600 |
| 3. Bid 3960 | $9,200 | $10,200 | $1,000, 9.80% | $1,000 |
| 4. Bid 3990 | $9,800 | $10,200 | $400, 3.92% | $1,000 |
| 5. Closed at 3989.95 | $9,799 | $10,200 | $401, 3.93% | $1,000 |
| 6. New trade, new high | $10,799 | $10,799 | $0 | $1,000 |

- Before, none of the peak or equity drawdown figures existed.
- At stage 5 the daily loss goes from $200 open to $201 closed, not $401. The extra $1 is slippage.
- Closed-trade drawdown at stage 5 is $201, or 2.01%.

| Input | Expected and after | Before |
|---|---|---|
| New proposal at 9.8% open drawdown, limit 8% | **Refused** | Accepted |
| The same after recovering to 3.9% | Accepted | Accepted |
| Older desk: +$1,000 and -$500 closed, -$400 open | Peak $11,000, down $900 | No figure |
| $5,000 added to the balance while $600 down | Still $600 down | No figure, equity shown as $15,000 instead of $14,600 |
| Stopped out for 9.03%, limit 8.5% | Halted in the same tick | Not halted in that tick, because it read 8.28% |

### Open risk

| Input | Expected and after |
|---|---|
| $100 and $80 on two accounts, plus $100 pending | $280 for the desk |
| Long at 4000, now 3998, stop 3995 | $60. The other $40 is already out of equity |
| Now 4010, stop trailed to 4002 | $160 that could be given back |
| Stop moved from 3995 to 3998 | $40 |
| Half closed, then closed | $50, then $0 |
| A position with no stop, one with no price, or two currencies | Unknown |
| $500,000 at risk, new proposal | Accepted, because no limit exists |

### Losing streak

All were already right before this change.

| Input | Expected and actual |
|---|---|
| Loss, loss | 2 |
| Loss, loss, win, loss, stored out of order | 1 |
| Loss, loss, win | 0 |
| One loss, then one position closing +$50 and -$80 | 2 |
| One loss, then one position closing +$80 and -$50 | 0 |
| One loss, then -$50 on a position still partly open | 1 |
| A loss 24 hours and 1 minute old, and a new one | 1 |
| A loss from yesterday, 13 hours old, and a new one | 2 |

### Manual reductions

0.20 lots at 4000 cut to 0.10. Before, every row recorded $0 and left the balance at $10,000.

| Input | Realised | Balance | Equity |
|---|---|---|---|
| Long, bid 4005 | +$49.50 | $10,049.50 | $10,099.50 |
| Long, bid 3998 | -$20.50 | $9,979.50 | $9,959.50 |
| Long, bid 4000.05 | $0 | $10,000 | $10,000.50 |
| Short, ask 3995 | +$49.50 | $10,049.50 | $10,099.50 |
| Short, ask 4002 | -$20.50 | $9,979.50 | $9,959.50 |
| Short, ask 3999.95 | $0 | $10,000 | $10,000.50 |

- **Rest closed at 4005:** two executions, **one trade**, +$99, 0.99 R on the original $100. Before: $49.50 and 0.495 R.
- **Entry price and original risk** stay as they were. The position stays open while any volume remains.
- **A removed part that is not a whole number of 0.01 lots** is refused, because it could not be recorded correctly.
- **A pending order** made smaller records no closing, because it never filled.

## 7. Tests

| Command | Result |
|---|---|
| `npx vitest run` | 1,595 passed |
| `npx vitest run --config integration/six-positions/vitest.config.ts` | 28 passed, on the real Durable Object runtime, locally |
| `cd engine && .venv/Scripts/python -m pytest -q -p no:cacheprovider` | 159 passed. Engine not changed |
| `SHOW_WORKING=1 npx vitest run src/lib/desk/risk-review.test.ts` | 17 passed. Prints every example |

- **New tests:** 17 in `src/lib/desk/risk-review.test.ts`, with answers written by hand. 13 fail on the old code. The other four cover behaviour that was already right.
- **Restart test:** one new Durable Object test throws the desk away three times. It reads the peak, worst fall, balance and partial close back from disk.
- **Concurrent proposals:** the existing race tests for the six-position limit still pass.

**Older tests changed.** Eight expected a reduction to record nothing, or compared every figure after a stop moved. I updated them in four files. One Durable Object test (5b) waited for *any* partly closed position, which a manual reduction now is, so it failed on the first run. It now waits for the right one. No test was removed.

## 8. Type check and build

| Command | Result |
|---|---|
| `npx tsc --noEmit` | No errors |
| `npm run build` | Succeeded |

There is no lint script. I did not look at the changed screens in a browser, because they need a sign-in.

## 9. Decisions still needed

1. **What should increasing a position by hand do?** The added lots take the old entry price, so profit appears from nowhere. Example: 0.10 lots bought at 4000, price now 4010. Raising it to 0.20 moves equity from $10,100 to $10,200 at once, and that false gain now sets the equity peak too. **I recommend refusing increases**, which also fits the no-averaging rule.
2. **Do you want a limit on total open risk?** I recommend one desk-wide percentage of combined equity, off until you enter a value. The policy file has the details.
3. **Should closed-trade drawdown ever reset?** It covers the whole history, so an account past its limit stays blocked for good.
4. **Are $250 a day and 8% drawdown your figures?** They are the app's starting values and were never approved.

## 10. Limits

- **Equity is read when the desk updates**, about every 2.5 seconds while it runs. A spike between readings is missed.
- **Positions without a price** keep their last value, so equity drawdown can be out of date. New entries on that account are already blocked.
- **Accounts switched off** are not updated until they are switched back on or a position closes.
- **Open risk leaves out slippage and gaps.**
- **Pending orders** count towards the six-position and setup limits, but not the account's own open-position limit. This is how it worked before, and I did not change it.
- **Editing an account** saves the balance that was on screen when the form opened. A trade that closes meanwhile is overwritten. This is an older fault, and I did not fix it.
- **Reductions made before this change** are not repaired.

## 11. Final state

Branch `feature/python-engine-foundation`. The final commit is the one containing this report, on top of `1252442`. `main` is unchanged. **Nothing is deployed.**
