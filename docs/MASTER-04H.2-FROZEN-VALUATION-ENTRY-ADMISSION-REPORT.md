# Master 04H.2: account entry block during frozen valuation

**Status: complete, for review.** Paper trading only. Nothing was deployed, no
desk was started and no trading was started.

While an account holds an open position with no usable quote, that account opens
nothing new. Other accounts, and the account's other positions, carry on. The
block lifts by itself when every open position on the account has a usable quote.

## Commits

| | |
|---|---|
| Branch | `feature/python-engine-foundation` |
| Starting commit | `9b75a318d3ed37fd38d298a9ff8e425cc6a46928`, clean tree |
| Code commit | `e4653f6ebe6fc5ae3c5cf62f671aecb88ef6ed19` |
| Final commit | The one that adds this report, directly after the code commit |
| `main` | `9c10f729666a0f50688585b1b0dafae23582196d`, unchanged |

## Admission paths protected

Position orders are created in one function, `buildPositions()`, which has two
callers. A waiting order can also become open. Those are all the ways in.

| Path | Where it is stopped |
|---|---|
| Built-in strategy signal | `accountGate()` in `src/lib/sim/admit.ts` |
| Engine proposal, from the engine or sent as an ordinary command | The same `accountGate()` |
| A resting order filling | `runEngine()` in `src/lib/sim/engine.ts` |

Two gaps were found by reading the code rather than the 04H.1 report:

- **Resting orders never passed the account gate.** They filled inside the tick.
  They now wait, uncancelled. No current command creates one, but the code to fill
  them exists and stored desks may hold them.
- **The `unmanaged` flag is as old as the last tick.** A proposal can arrive after
  a quote has aged out and before the next tick. The desk now re-checks its own
  quotes when each proposal arrives. It uses the existing 20-second check; there
  is no second rule.

The check runs after the daily-loss, drawdown and losing-streak halts, so their
precedence is unchanged, and before every other limit.

## What the operator sees

- **Built-in strategies:** the account's latest decision is
  `account-valuation-frozen`, with the symbols and the time of the oldest price.
  The block is immediate. The journal line comes once, after 60 seconds, the same
  wait 04H.1 uses for the position itself.
- **Engine proposals:** one journal line naming the account and symbols. It is not
  repeated while the previous proposal got the same answer for the same symbols.
- **Alert:** the existing "Valuation is not current" alert now adds that the
  account opens nothing new.
- **The engine** gets only the reason. It is not told the account or the symbols.
- **When the whole feed is down,** built-in strategies still report 04H's
  `market-data-unavailable`, with the frozen symbols in the details.

## Files changed

| File | Change |
|---|---|
| `src/lib/sim/admit.ts` | The block, in the shared gate |
| `src/lib/sim/engine.ts` | Resting orders wait |
| `src/lib/sim/signals.ts` | Symbols and time recorded on the decision |
| `src/lib/desk/engine.ts` | Re-check on arrival; refusal wording |
| `src/lib/desk/reduce.ts` | Journal lines; position edits limited to stop and size |
| `src/lib/engine/types.ts`, `src/lib/strategy/decision.ts`, `src/lib/valuation.ts` | The new reason, its text, and when it is journalled |
| `src/lib/store/selectors.ts`, `docs/STRATEGY-RULES.md` | Wording |
| `src/lib/desk/frozen-admission.test.ts` | New tests |
| `src/lib/desk/strategy-execution.test.ts` | One test removed, see below |

## Tests

| Command | Result |
|---|---|
| `npx vitest run` | 1,533 passed, 0 failed (1,516 before) |
| `cd engine && ./.venv/Scripts/python.exe -m pytest -q` | 528 passed |
| `npx tsc --noEmit` | 0 errors |
| `npm run build` | Complete |

The new file has 18 tests at fixed times. The A2, A3, A4, 04G, 04H and 04H.1
suites are part of the first run.

**One 04H.1 test was removed.** It asserted that an account with a frozen position
*could* still enter, which this brief reverses. The new tests assert the opposite.

**12 deliberate breakages** were tried. Eleven were caught at once. The other
showed a missing check on two resting orders. It was added and now catches it.

**One older test is timing-sensitive.** `ledger.test.ts`, "would open four without
the gate", failed in one full run. It removes a lock on purpose and expects four
overlapping calls to collide every time. Run six at a time it failed 3 times in
30. It uses nothing changed here except a type, which does not exist at run time.
The next two full runs passed. It was left unchanged.

## Isolation and recovery evidence

| Requirement | Shown by |
|---|---|
| Another account still enters | Two accounts and one frozen: only the other opens, on both paths |
| The desk and the account's loop keep running | Both stay `Running` |
| Good quotes still apply in the affected account | One gold position is re-marked and another closes at its stop, while the euro position is frozen |
| The frozen position is untouched | Its stale price is through its stop; it stays open with the same mark |
| Recovery needs every position | Two frozen, one recovers: still blocked. Both recover: entries resume on both paths |
| Only this restriction lifts | With the position limit reached, recovery gives `max-open-positions`, not an entry |

## Security review

**Automated review of the code commit: completed, "no security issues found".**
That is one automated reading of 11 files, not proof that there are none. The 04H.1
code-commit review did not complete, and is not described as passed.

**Manual review:**

| Question | Result |
|---|---|
| Alternate entry paths | Resting orders were one. Closed. No other code opens a position |
| Client-supplied state | **A gap was found and closed.** `modifyPosition` stored any field the signed-in browser sent, so a crafted edit could clear `unmanaged` or move the position to another account. It now accepts only the stop and the size |
| Engine proposals | Extra fields claiming a current valuation or another account have no effect |
| Account routing | Each account is judged on its own positions. The selected account makes no difference |
| Information returned to the engine | No account, symbol or position is disclosed |

## Remaining limitations

- **The operator can still increase the size of an open position.** This was
  possible before, and no risk limit checks it at any time, frozen or not. It opens
  no new position, so it was left for a decision.
- **Closing the frozen position, removing its account or resetting the desk ends
  the block.** A frozen position cannot be closed at a price while it is frozen.
- **A waiting resting order writes no journal line of its own.**
- **Quiet markets will block entries briefly.** Any gap over 20 seconds in a held
  symbol counts.
- **Not run in a real Durable Object or checked in a browser.** The tests run the
  real decision code with invented prices.

## 04H execution economics unchanged

`src/lib/sim/execution.ts` was not edited. The 04H replay was run again for all
three strategies and the result files are **byte-for-byte identical**. Slippage is
still 5 points and the spread limit still 55.

Strategy rules, risk limits, the quote threshold, news, eligibility, migration,
backup and the Durable Object were not changed.
