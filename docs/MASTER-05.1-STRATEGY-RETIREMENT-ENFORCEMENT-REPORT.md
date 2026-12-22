# Master 05.1: strategy retirement enforcement

Paper trading only. Nothing was deployed and no bot was started.

## Result

Momentum pullback, mean reversion and breakout can no longer open a position in
this code, whoever asks. No strategy type is approved, so **the desk opens no
automated positions at all** until one is approved in a reviewed commit.

**This is not in force on the deployed app** until this branch is deployed.

Open positions are still marked, protected, reduced, closed and recorded.

## The policy

`src/lib/strategy/approvals.ts` is the whole policy: a list of approved types,
which is empty, and a list of the three retired ones.

- A type missing from the approved list is refused, whatever it is called.
- Retired wins if a type is ever in both lists.
- It is source code. No command, stored field, browser payload or engine message
  can change it.

## Enforcement points

| Entry path | Where it is refused | Reason recorded |
|---|---|---|
| Built-in signals | `accountGate` in `sim/admit.ts` | `strategy-retired` or `strategy-not-approved` on the account, and one journal line |
| Python engine proposals | The same `accountGate`, once per account | The same reason, in the journal, the proposal ledger and the answer to the engine |
| Resting orders | `runEngine` in `sim/engine.ts`, before a fill | A mark on the order, and one journal line |

These are the only paths. Every new position is built by one function, both of
its callers pass `accountGate` first, and no command adds a position.

**What is judged**

- **Signals and proposals:** the strategy type in the desk's own stored
  assignment, or the stored strategy where the account has no assignment. The
  proposal's own strategy label is not used.
- **Resting orders:** the type the desk stamped on the order when it was made. An
  order without a stamp is refused, because what its strategy is set to today
  does not show what made it.

**Order of checks.** The check comes after the daily-loss, drawdown and
losing-run halts. A loss limit is therefore still noticed on a retired strategy.

**Resting orders are kept, not deleted.** A blocked one stays in the book with
the reason and the time. The operator can cancel it. The current code creates no
resting orders, so this covers stored ones.

**Before starting.** The readiness list and the bot's start event now say that
the strategy type is retired. As a result the Start control is unavailable.
Position management does not depend on it: the desk keeps running while any
position is open.

## Unchanged

- Strategy rules, parameters, the 55-point spread limit, the 5-point slippage
  assumption, risk limits and execution costs.
- The strategy code, trade records, past results and backtest tools. The offline
  replay passes its own list so that it can still run the retired rules, and a
  test checks that nothing in the app imports the replay.

## Tests

| Requirement | Shown by |
|---|---|
| 1-3. No type can open a position | Each type on its own setup: refused, and journalled once |
| 4. Python cannot bypass it | A valid proposal on each type, and on an unapproved one |
| 5. Client claims are ignored | Approval fields sent with a strategy, an assignment, a proposal and a position edit; a retired strategy renamed to a new type |
| 6. Positions are still managed | Marking, stop, partial target, trailing, resize, new stop, close and close-all |
| 7. Resting orders cannot fill | Each type, no stamp, deleted strategy, and a symbol with no price |
| 8. Nothing else changes | Accounts, configuration and bot state compared before and after; the daily-loss halt still fires |
| 9. Unapproved types are refused | Unknown, misspelt, empty and malformed types |

The refusals of the three types have a control: the same desk, with that type
approved for the test only, does open. So they are not refused for another reason.

| Check | Result |
|---|---|
| Web tests | 1,693 of 1,693, in 57 files. 31 are new |
| Engine tests | 530 passed |
| Type check | No errors |
| Production build | Complete. Not deployed |
| Replays of all three strategies | Byte-identical to earlier results |
| Deliberate faults | 7 of 8 caught. The eighth asks the policy about open positions as well, and changes no behaviour because its answer is only used for resting orders |

**Existing tests.** With the policy in place, 251 existing tests failed, because
they open positions with these strategies to test something else: limits, news,
routing. Their assertions are unchanged. Eleven of those files now run with
test-only approvals, a twelfth can switch between those and the real policy, and
one resting-order fixture gained a stamp. The new suite runs on the real policy.

Most desk tests run the real reducer. One runs the real Durable Object class
with in-memory storage and shows the alarm opening nothing. None is a Cloudflare
integration test.

## Limitations

1. **Deployment.** See the top: the deployed app keeps its old behaviour.
2. **Engine proposals after a future approval.** The desk can check the type
   assigned to an account, but not which logic the Python engine really used.
   With nothing approved this cannot matter. Decide whether engine proposals are
   allowed when you approve the first new type.
3. **Blocked resting orders still count** towards the open-setup limit until
   cancelled, as resting orders always have.
4. **Strategy pages** still let these types be selected and saved. Selecting one
   has no effect on entries.
5. **Browser.** The changed readiness text was tested in code, not opened in a
   browser.

## Commits

| | Commit |
|---|---|
| Start | `d393526b88e103c2f51dac80088aadf753a0b8dc` |
| Enforcement and tests | `b074d08b2dbdfa8c2412a2af0ab85fb8bfe2101c` |
| Final | the commit that adds this report |

`main` is unchanged at `9c10f729666a0f50688585b1b0dafae23582196d`.
