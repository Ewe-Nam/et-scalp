# Cleanup report

Branch `feature/python-engine-foundation`, starting from `6d3a5d2`. Everything
removed can be recovered from that commit.

The change deletes about 9,100 lines and adds about 250, not counting this file.
No setting, limit or risk check was changed, and no strategy is approved.

## 1. Inspected

- All of `src/`: pages, API routes, components, store, Durable Object, risk,
  compliance, quotes, news, broker and strategy modules.
- `engine/`, `scripts/`, `research/`, `docs/`, the database tables and the
  package dependencies.

Every module and export was traced from the app's entry points before a decision.

## 2. Removed

| Part | Why |
| --- | --- |
| Code and thresholds of the three retired strategies | Refused since Master 05.1, so they could never open a trade |
| `src/lib/backtest/`, `scripts/backtest.ts`, `scripts/edge-*.ts` | Research on those strategies only |
| Python acceptance harness: `acceptance.py`, `verify_deployed.py`, two test files | A hand-run Master 03 tool that nothing in the engine used. The retirement guard now refuses the entries its tests relied on |
| `research/master10/acquire.py`, `ingest.py` | The paid-data route, which was abandoned |
| `/api/quotes` | No caller. The Durable Object fetches prices itself |
| Four desk commands: `upsertRule`, `removeRule`, `setDefaults`, `setAccountCompliance` | No screen sent them |
| 21 unused functions, types, icons and components, plus unused imports | No caller |

## 3. Simplified

- **Retirement guard.** Its only override, an optional approvals list used by the
  old backtest, is gone. The guard now reads one server-side list, and no caller
  can supply another.
- **Strategy rules.** The shared checks (trend, volatility, direction, candle
  quality) stay. Rules now live in one table, `entry-rules.ts`, which is empty.
- **Strategy screen.** It offered a choice of three strategies that cannot trade.
  It now says they are retired.
- **Parameters.** There were two copies of the same values; there is now one. The
  remaining values are unchanged.
- **Root folder.** Three early phase reports moved to `docs/`.

## 4. Kept on purpose

| Part | Why |
| --- | --- |
| Spread limit (55 points), stops, sizing, stale-quote refusal, isolation, sign-in, engine authorization, replay protection | Protected by the brief. No duplicate check was found that could be merged without risk |
| Desk migration and backup code | A deployed desk may still need it |
| Exness module and `/api/exness/status` | Broker structure for later MT5 work. Read-only and not configured |
| `/api/engine/status` | Part of the engine protocol, though no screen uses it |
| `setPlatformPolicy` | No screen uses it, but the README documents it as the owner's control |
| News calendar | News blackout depends on it |
| `ET_TEST_PROPOSAL` fixture in the engine | Small, off by default, and the only way to exercise the proposal path |
| Three old strategy names | Saved in existing profiles, and part of each assignment's fingerprint |
| `research/master10` (study), `master10r`, `master11` | Finished studies, outside the app. `master10r/exness.py` reads tick data and could help the scalper |
| All master reports, database tables and dependencies | In use, or history |

`scripts/check-feed.ts` and `fetch-history.mjs` are still useful. The old scripts
in the ignored `data/research-06` and `data/research-08` folders need commit
`6d3a5d2` to run.

## 5. Files changed

23 deleted, 3 moved, 52 edited and 4 added (this report included). The added code
files are `entry-rules.ts`, `entry-rules-fixture.ts` (tests only) and
`botStateStyle.ts`, which replaces `BotStatePill.tsx`. Run
`git show --stat` on the cleanup commit for the full list.

## 6. Tests and builds

| Check | Before | After |
| --- | --- | --- |
| Web tests | 1,693 passed | 1,615 passed |
| Engine tests | 530 passed | 140 passed |
| Research tests | not run | 28 passed |
| Type check | clean | clean |
| Production build | not run | succeeds, without the removed code or test stand-ins |

**Why there are fewer tests.** Each web test that disappeared was listed: 84 went
and 6 were added.

- 65 tested the backtest.
- 15 tested the retired rules and their thresholds.
- 3 tested a removed command or function.
- 1 tested the backtest's override of the guard. A stricter test replaces it.

The 390 engine tests covered the removed harness.

Thirteen web test files need some strategy that asks for an entry. They now use
short stand-in rules that exist only in tests.

**Checked in a local copy of the dashboard**

- Signed out, the desk and candle routes return 401. So do engine calls without
  a token.
- Sign-in, all five pages, the engine status and candles work.
- A paper account and a strategy profile can be added.
- The locked paper-only rule cannot be switched off.

The bot was not started, so opening, managing and closing paper trades is covered
by the automated tests and not by a live session.

**Hidden dependencies found**

- `check-feed.ts` used a small spread helper from the backtest folder. It is now
  inside the script, which was run against the practice feed.
- The type check read the ignored `data/` scripts. `data/` is now excluded.

## 7. What still needs attention

1. **The desk is too slow for a scalper that trades in seconds.** The loop runs
   every 2.5 seconds, prices are cached for 5 seconds, the shortest candle is one
   minute, and the engine polls every 30 seconds by default. Settle this first.
2. **Clock.** This laptop ran about 4.6 seconds behind OANDA's clock during the
   check. Correct it before any timing research.
3. **Stop-loss box.** Clearing it can remove a position's stop. This was already
   recorded, and belongs with the next position-management change.
4. **Adding a strategy** means a new type name, a rule in `entry-rules.ts` and an
   approval in `approvals.ts`. The strategy screen will need its choice back.
5. **No deployed test tool.** With the old harness gone, the next deployment needs
   a short check of its own.
6. **Private ids in old reports.** The Master 03.4, 03.4.1 and 03.4.2 reports hold
   internal user ids, and this repository is public. They are identifiers, not
   passwords. They were left as they are, because the reports are history.
7. **`reduce.ts` is about 2,150 lines.** It works and is well tested, so it was
   left alone.

## 8. Confirmation

- `main` was not modified. It is still
  `9c10f729666a0f50688585b1b0dafae23582196d`.
- Nothing was deployed, the bot was not started, and no live account or broker
  order was involved. Nothing was purchased.
