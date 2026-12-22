# Master 04G: Strategy Execution Engine

Date: 2026-12-22. Branch: `feature/python-engine-foundation`, from `431372c`.
Paper trading only. Not deployed.

## Summary

The coin flip is gone. The three strategies are now separate, deterministic
rules over completed candles, and all twelve configuration fields affect the
account they belong to.

**The built-in strategies do not open entries yet, by design.** The repository
never defined their thresholds. A complete proposal is implemented and tested,
but it stays off until the operator approves it. Until then a desk with no
engine attached takes no new entries and says why in its journal.

## What was found

- Entries came from three random draws: symbol, whether to enter, and side.
- `kind`, `timeframe`, `sessions`, `customWindow`, `trendFilter`,
  `volatilityFilter` and `newsBlackout` were stored and fingerprinted, and
  never read. The interface described a "simulated calendar" that did not exist.
- OANDA candles were already fetched for the chart. The Durable Object never
  saw them, and the flag marking a bar as finished was being discarded.
- The generator did not check the age or tradeability of a live quote.
- Engine proposals were checked for symbol, but not for the account's
  direction or trading hours.
- There is no backtesting facility and no news source.

## Implemented and tested

| Item | Where |
|---|---|
| Three distinct rules, with sells mirrored from buys | `src/lib/strategy/rules.ts` |
| Sessions with daylight saving, custom window, direction, fail-safe news blackout | `src/lib/strategy/sessions.ts` |
| Candle validation: source, order, completeness, age, gaps, depth | `src/lib/strategy/market-data.ts` |
| Shared candle loader: bounded, remembered between ticks, no simulated fallback | `src/lib/quotes/candles.ts` |
| Each account assessed on its own assignment's configuration | `reduce.ts`, `signals.ts` |
| One entry per completed bar, and cooldown, both read from the stored book | `signals.ts`, `admit.ts` |
| Direction, hours and news blackout also applied to engine proposals | `src/lib/desk/engine.ts` |
| Decisions recorded in the journal and on the account's loop state | `decision.ts`, `reduce.ts` |
| Replay of fixture history through the real tick, reproducible and without look-ahead | `strategy-execution.test.ts` |

The Durable Object still makes every decision. Candles are fetched outside its
critical section. No second loop, no new dependency, no schema version change,
no change to the fingerprint algorithm or risk limits.

The Python engine's logic is unchanged. Its protocol carries no account or
assignment, so per-assignment decisions can only be made in the Durable Object.
Its acceptance harness learned the one new rejection name.

## Implemented but not integration-tested

- **Real OANDA candles.** The loader ran only against a stubbed OANDA. No
  request was made with real credentials.
- **The Durable Object under workerd.** The project has no Workers test pool.
  The real `DeskBot` class ran under vitest with in-memory storage.
- **The interface.** Two descriptions changed (news blackout and custom
  window). They were type-checked and built, not viewed in a browser.

## Blocked by missing strategy decisions

Rules and proposed values are in [STRATEGY-RULES.md](STRATEGY-RULES.md).

1. **Approve or edit the thresholds.** This is the only thing holding back
   built-in entries on a live-feed desk. It covers the leg, retracement,
   deviation, range, expansion, retest, trend and volatility numbers, the
   linear meaning of sensitivity, and reading "holds above the prior
   structure" as "stays above the start of the leg".
2. **Custom window time zone.** It was documented as "desk-local display time",
   which the server cannot know. It is read as **UTC**, now shown in the
   interface. Any window set with another zone in mind is shifted.
3. **Session hours.** Undefined, so the common FX hours are used.
4. **Trend and volatility filters on engine proposals.** Not applied today.

Items 2 and 3 are in force now, because without them sessions and windows could
not be enforced at all.

## Blocked by missing market data

- **News blackout.** No event source exists, so while the switch is on every
  automated entry is refused, **including engine proposals**. New strategies
  have it on by default. The default was left alone; the operator can turn it
  off per strategy or per assignment.
- **Desks without a live feed.** They have no candle history, so the built-in
  strategies take no entries. Building bars from the simulated price walk was
  rejected: it would be trading on random numbers again.

## Behaviour changes to expect

1. An unbound desk stops taking built-in entries until the thresholds are
   approved.
2. A bound desk refuses proposals outside the account's direction, sessions or
   window, or while news blackout is on. Accounts used by the deployed
   acceptance harness need blackout off and an open session, or its accepted-
   proposal checks will report a blocker.
3. A spread that is not a number is now refused. It used to pass every cap.

## Deliberately deferred

Everything in §8 of the brief, a historical backtesting tool, and any
measurement of performance.

## Tests

| Command | Result |
|---|---|
| `npx vitest run` | 1135 passed, 39 files |
| `cd engine && ./.venv/Scripts/python.exe -m pytest -q` | 527 passed |
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0 |

94 TypeScript tests are new. Python gained one because an existing test runs
once per rejection name.

Thirteen safeguards were each removed in turn, and a test failed every time:
the permission, approval, news, source, look-ahead, trend and tradeability
checks, side mirroring, symbol order, closed-trade reuse, proposal permission,
journal limiting and per-assignment configuration.

**Existing tests changed.** Suites that rigged the coin flip now supply candles
containing a real setup, with the same expectations. No test was removed or
skipped. The two that depended on dice order (long-only, and stop placement)
now assert the same properties with buy and sell setups. Two fixtures had
strategies with most fields missing, which used to trade; they are now
complete. `engine.test.ts` has its clock pinned, because proposals now depend
on trading hours.

The single unreproduced failure noted in the A4 report did not recur.
