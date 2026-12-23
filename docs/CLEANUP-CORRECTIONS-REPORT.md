# Cleanup corrections

2026-12-23, `feature/python-engine-foundation`, on top of the cleanup commit
`f762dae`. Three corrections, nothing else. **Paper trading only.** Nothing was
deployed or started, no strategy was added or approved, and `main` was not touched.

## 1. What changed

| Area | Files | Change |
|---|---|---|
| News | `src/lib/news/` (deleted), `NewsPolicyCard.tsx` (deleted), `desk/bot.ts`, `desk/reduce.ts`, `desk/engine.ts`, `sim/signals.ts`, `strategy/*`, types, store, strategy page, docs, `.dev.vars.example` | Integration removed |
| Stop loss | `desk/position-size.ts`, `desk/reduce.ts`, `trades/ModifyDialog.tsx`, journal page, `types.ts` | A stop can no longer be cleared |
| Engine | `src/lib/engine/routes.test.ts`, `engine/tests/test_submit_proposal.py` | Tests only; no engine code changed |

## 2. News

**Removed:** the Financial Modeling Prep client, the calendar and its refresh, the
blackout check for built-in and engine entries, the news policy card and command,
the blackout switch, the `FMP_API_KEY` example, and their tests. No package was
used only by news. Nothing replaces it: **the desk no longer has any protection
around economic events.**

**What remains for pausing by hand:** the bot's Run, Pause and Stop, which act on
the whole desk; and per account, the enable and automation switches. Pause stops
new entries from the desk's own rules and from the engine. Open positions keep
their stops and targets. Tests cover both.

**Other controls are unchanged:** direction, sessions, spread, cooldown, position
sizing, daily loss, account eligibility, the retirement guard. Accepted engine
entries still record the strategy, assignment and configuration fingerprint
that allowed them; that used to travel with the news details, so it was kept.

**Assignments must be saved once more.** The blackout switch was part of the saved
configuration that each fingerprint covers, so the fingerprint version went from
`a3.1` to `a3.2`. An assignment saved earlier is blocked with
`fingerprint-version` and takes no entries until a setting on it is changed, or
its account is unticked and ticked again, on the Bot page. Nothing is restamped
silently.

## 3. Stop loss

**Cause:** the dialog treated an empty box as valid and always sent the stop. An
empty number becomes `null` on the way to the server, and the server stored
whatever arrived. The position then had no stop.

**Now:**

- The desk itself accepts a stop only if it is a positive number on the losing side
  of the market. Anything else is refused, journalled as "Stop change refused", and
  the existing stop stays exactly as it was. There is no way to remove a stop.
- The dialog blocks a cleared or unreadable box and says why.
- The dialog sends the stop only if it was edited. Before, changing only the size
  resent the stop from when the dialog opened, which could undo a trailing stop.
- Size and stop are judged separately, so a refused stop does not hold up a
  reduction. Closing is untouched.
- An order that has not filled yet is measured from its own entry price.

A valid stop may still be moved further away, as before.

Covered by `stop-loss.test.ts` (long, short, pending, no stop, reduce, close, and the
position still closing at its stop after a clear attempt) and new cases in
`ModifyDialog.test.ts`. Two expectations in that file changed because they
required the unedited stop to be sent.

## 4. Engine behaviour now covered by tests

The cleanup left the individual rules tested, but nothing ran the two engine
routes as a whole, and sending a proposal from Python had almost no tests.

| Behaviour | Where |
|---|---|
| Missing, malformed, wrong or unconfigured credentials; old timestamp; nothing read or written first | routes |
| A captured request sent again | routes |
| A desk not granted, or that does not exist: same answer, desk not touched | routes |
| Malformed proposals: 400, never reach the desk | routes |
| A valid proposal opens one simulated entry, journalled with its assignment | routes |
| The same proposal again, or twice at once, opens nothing more; same id with a different trade is refused | routes |
| Wrong-side stop, or a symbol the strategy does not trade | routes |
| Each retired strategy refuses on the shipped policy, whatever the engine claims | routes |
| An engine that stopped checking in is refused until it polls again | routes |
| A desk that cannot answer is reported as unknown, and a retry is safe | routes, Python |
| Python: every kind of answer, timeout, lost connection, unreadable reply; never retried or taken as accepted | Python |
| Python: local health page says disconnected and shows no token, address or desk; loopback only | Python |

The route tests run the real route, verification, desk class and SQL (the
repository's migrations, in memory). Durable Object storage is a stand-in, so
these are not workerd integration tests.

## 5. Results

| Check | Result |
|---|---|
| Web tests | 1,517 passed, 53 files |
| Engine tests | 159 passed (140 before) |
| Type check | Clean |
| Production build | Succeeds; no news code or test fixtures in the output |
| Nine deliberate breaks of the guards above, in a copy | Every one made tests fail |
| Local pages | Bot, Trades and Journal load; news controls gone. The stop dialog was tested by its tests, not clicked, because no position was open |

The web total was 1,615. The tests that went with the news code were removed; no
other test was deleted.

## 6. Known risks and limits

- No protection around news except pausing by hand in time.
- Assignments saved earlier need saving once, as above. No strategy is approved, so
  nothing could open an entry today in any case.
- Old stored desks may still hold unused news fields. They are ignored.
- A stop that the market has already passed cannot be typed in; close the position
  instead.
- Execution timing, polling and market data were not reviewed or changed.
- The deployed app does not have these corrections until it is deployed.
