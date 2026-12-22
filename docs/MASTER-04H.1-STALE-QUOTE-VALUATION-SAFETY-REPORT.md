# Master 04H.1: stale-quote valuation safety

**Status: complete, for review.** Paper trading only. Nothing was deployed and
no desk was started.

A stale, untradeable or undated quote could move a position's mark, and with it
equity, open P&L and the daily loss. It no longer can. The position keeps its
last valid mark, and the screens say that the figure is not current.

04H already stopped such quotes from *filling* anything, so no stop or target
was falsely executed by this defect.

## Commits

| | |
|---|---|
| Branch | `feature/python-engine-foundation` |
| Starting commit | `b3707d2e31fda10cda7ce161de1692c740453a7f`, clean tree |
| Code commit | `fbbdfca554386b8baab7474ce2d4a797b5272914` |
| Final commit | The one that adds this report, directly after the code commit |
| `main` | `9c10f729666a0f50688585b1b0dafae23582196d`, unchanged |

## Root cause

`applyQuoteSnapshot()` in `src/lib/desk/reduce.ts` had its own, weaker check: a
positive bid, and an ask not below it. It ignored age, the timestamp and the
tradeable flag. Fills used the full check, `quoteProblem()`.

| Step | Before | Now |
|---|---|---|
| OANDA answer, `providers/oanda.ts` | Refuses missing, crossed, undated or imprecise prices | Unchanged |
| **Marking, `applyQuoteSnapshot()`** | **Weak check** | `quoteProblem()` |
| Equity, `markAccounts()` | Followed the bad mark | Follows the last valid mark |
| Stops, targets, trailing, time limit, `runEngine()` | `quoteProblem()` | Unchanged |
| New entries and proposals | `quoteProblem()` | Unchanged |

Two related faults were found while tracing this:

- **The journal notice could never fire for one bad symbol.** 04H timed the
  60-second notice from the incoming quote or the last feed read. Both keep
  moving while one symbol is missing or closed on a working feed. It is now timed
  from the last valid mark. The 04H report's claim that held positions are
  reported after 60 seconds was true only when the whole feed was down.
- **The Held tag missed stale quotes.** It looked only at whether a quote existed.

## What changed

- **One rule.** Marking uses the same `quoteProblem()` as fills, for each symbol
  separately. There is no second definition of freshness; the limit is still 20
  seconds.
- **`markedAt`** on a position: when the venue made the price behind its mark.
- **`unmanaged`** on a position is now set on the first step without a usable
  price, with the reason and the time of the last valid mark. Before, it was set
  only after 60 seconds.
- **`src/lib/valuation.ts`** answers which figures rest on a frozen mark.
- **A symbol the provider refused** is not marked or traded, even if a price came
  with it.
- **An older position waiting to be moved onto market prices** is no longer
  moved onto a stale one.

## What the operator sees

| Where | Sign |
|---|---|
| Trades page | **Held 3m ago** beside the price, with the reason on hover |
| Equity in the account cards, table, details, account menu and side panel | **Last known**, with symbols and age on hover |
| Overview: net P&L, unrealized P&L, daily loss remaining, open exposure | **Last known** |
| Top bar | **Partly held** when the feed works but a held symbol has no price |
| Alerts | "Valuation is not current", per account |
| Close dialog | Says the position will stay open unless a price arrives |
| Journal | One warning after 60 seconds, with symbol, reason, last valid mark and its time; one line on recovery |

Gaps under 60 seconds are shown on screen but not journalled, because a quiet
market can cause them often.

## Calculations protected

| Calculation | During a bad quote |
|---|---|
| Mark, unrealized P&L, equity | Last valid mark |
| Daily loss, exposure, position size | Use that equity and mark |
| Drawdown | From closed trades, plus equity as above |
| Stop, target, break-even, trailing, time limit | Not evaluated |
| Manual close | Refused, with the reason |
| Other symbols and accounts | Valued and managed normally |

## Tests

| Command | Result |
|---|---|
| `npx vitest run` | 1,516 passed, 0 failed (1,473 before) |
| `cd engine && ./.venv/Scripts/python.exe -m pytest -q` | 528 passed |
| `npx tsc --noEmit` | 0 errors |
| `npm run build` | Complete |

The A2, A3, A4, 04G and 04H suites are part of the first run.

- `src/lib/desk/stale-valuation.test.ts` covers cases 1 to 13 of the brief with
  fixed times. Twelve kinds of bad quote are each tried far below the stop and
  far above the target.
- **12 deliberate breakages** were tried, including the original bug. Eleven were
  caught at once. The other, a wrong mark time, showed a missing check. It was
  added and now catches it.
- **Existing tests changed.** One in `reduce.test.ts` expected an outage to leave
  the stored position identical; it now also expects the held flag. The position
  fixture in `market-data.test.ts` gained the new `markedAt` field.

## 04H spread and slippage preserved

Fill pricing was not edited. The 04H replay was run again for all three
strategies, 5,279 simulated trades, and the result files are **byte-for-byte
identical**. Slippage is still 5 points and the spread limit still 55.

Strategy thresholds, risk limits, eligibility, news settings, permissions and
the Durable Object were not changed.

## Remaining limitations

- **Risk checks use the last known value.** If one symbol is frozen, its account
  can still enter another, as the brief requires. Its real loss may be larger than
  the figure used. The journal line for such an entry, or for a halt, names the
  frozen symbols.
- **A held position's stop is not working.** When prices return, a crossed stop
  fills at the price then.
- **The screens were not checked in a browser.** The Last known tag and the top bar
  were tested as rendered text; the other placements only by type check and build.
- **Not run in a real Durable Object**, and no real OANDA outage was observed. Bad
  quotes in the tests are invented.
- **Positions stored before this change** have no `markedAt`. If one is already
  without a price at the upgrade, its age counts from the first step after it.
