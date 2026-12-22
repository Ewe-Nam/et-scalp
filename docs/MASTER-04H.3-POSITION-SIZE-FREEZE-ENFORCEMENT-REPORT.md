# Master 04H.3: no larger positions during frozen valuation

**Status: complete, for review.** Paper trading only. Nothing was deployed, no
desk was started and no trading was started.

While an account holds an open position with no usable quote, none of its
positions can be made larger. Making one smaller, moving a stop and closing work
as before. The block lifts by itself when every open position on the account has a
usable quote.

## Commits

| | |
|---|---|
| Branch | `feature/python-engine-foundation` |
| Starting commit | `e001425fd292ea2bf646cfe285a9ae7bd1addd8e`, clean tree |
| Code commit | `1cae29ddb25626c2640ce3e4f241efc73e671517` |
| Final commit | The one that adds this report, directly after the code commit |
| `main` | `9c10f729666a0f50688585b1b0dafae23582196d`, unchanged |

## Files changed

| File | Change |
|---|---|
| `src/lib/desk/reduce.ts` | The check, in the `modifyPosition` command |
| `src/lib/desk/engine.ts` | 04H.2's `withFrozen()` is exported so the edit uses the same check |
| `src/lib/desk/types.ts` | One optional field per account, used only to avoid repeating a journal line |
| `src/lib/desk/size-freeze.test.ts` | New tests |

## Exact behaviour

| Edit, while the account is frozen | Result |
|---|---|
| Larger size, on any of its positions or resting orders | Refused, even if the edited position itself has a good price |
| Smaller size | Accepted |
| Same size | Accepted. The dialog sends this when only the stop changes |
| Negative size, or not a number | Refused. It is not a reduction |
| New stop, no size change | Accepted |
| New stop with a larger size | The stop moves. The size does not |

**Why the stop still moves in the last case.** The dialog always sends the stop and
the size together. If a target closes part of the position while the dialog is open,
a stop-only change arrives with the old, larger size. Refusing the whole edit would
have blocked a stop change, which this phase must not do.

Accounts that are not frozen behave exactly as before, whatever happens on another
account.

**What the operator sees.** One journal warning naming the account, the ticket and
every frozen symbol. It says size increases are blocked because the account's
valuation is not current, and that reductions are still accepted. It is written once
per account per freeze, and again if the frozen symbols change or a new freeze
starts. Repeated attempts are still refused, without another line.

## Quote-freshness recheck

The check does not rely on the flag from the last tick. When the edit is processed it
calls `withFrozen()`, the function 04H.2 added for engine proposals. That tests every
position against the desk's own stored quotes at the current time, using the existing
`positionProblem()` and its 20-second threshold. There is no second definition of
freshness, and the result is used for that one decision and not stored.

The time is read as the edit is processed, not when the request arrived, so waiting
behind other work cannot make an old quote look current.

A flag that is already set is lifted by the next tick, not by the edit. New quotes
arrive with a tick, so this adds no separate delay.

## Tests

| Command | Result |
|---|---|
| `npx vitest run` | 1,551 passed, 0 failed, 53 files (1,533 before) |
| `cd engine && ./.venv/Scripts/python.exe -m pytest -q` | 528 passed |
| `npx tsc --noEmit` | 0 errors |
| `npm run build` | Complete |

The 18 new tests use fixed times and fixed quotes. No existing test was changed or
removed. The 04H.2, A2, A3, A4, 04G, 04H and 04H.1 suites are part of the first run.

| Required test | Shown by |
|---|---|
| 1. Increase refused | On the frozen position, with the account and symbol named |
| 2. Refused when another position is the frozen one | Gold has a good price, the euro does not; the gold increase is refused |
| 3. Reduction permitted | On both the frozen and the priced position |
| 4. Quote expired since the last tick | Accepted at exactly 20 s, refused 1 ms later, with no flag set |
| 5. No frozen positions | Increase accepted |
| 6. Another account | Increase accepted while the first is frozen |
| 7. Lifts automatically | See below |
| 8. Client-supplied fields | See the manual review |
| 9. Earlier phases intact | Full suite |

**13 deliberate breakages** were tried. Twelve were caught at once. The other showed
that no test froze the same symbol twice in a row. That case was added and now
catches it. The full suite and type check were run again afterwards.

## Isolation and recovery evidence

- **Isolation:** with the first account frozen, the second account's increase is
  accepted and changes only its own position. A refusal on the first account leaves
  the second account's positions and loop record untouched.
- **Separate freezes:** with both accounts frozen, each gets its own journal line.
- **Recovery:** with two symbols frozen and one recovered, the increase is still
  refused and only the remaining symbol is named. When both recover, the same
  increase is accepted on the next attempt.

## Security review

### Automated

**Automatic review of the code commit: completed, "no security issues found".** That
is one automated reading of 4 files, not proof that there are none. It covers this
commit only. The 04H.1 code-commit review never completed and is not described as
passed.

### Manual

| Question | Result |
|---|---|
| Browser-supplied valuation or frozen state | No effect. Only the stop and size are read from the edit. Forged flags, times, prices, feed and positions were tried together, and separately before an increase |
| Values posing as a reduction | Closed. The server never checked the type of `lots`. A plain "is it larger?" test could have been passed by first storing text or a negative number. Anything not plainly the same or smaller is refused during a freeze |
| Alternate commands that raise size | None found among the ordinary commands. `modifyPosition` is the only one that writes `lots` on an existing position. The tick only reduces it, when a target is hit. Proposals create new positions, which 04H.2 blocks |
| Restoring a backup | It replaces the whole desk, so it can bring back an older, larger position. It needs the signed-in operator and a verified backup, and cannot be mixed with other commands. Not changed, because backup is excluded from this phase |
| Account-ID manipulation | The account is read from the stored position. An account id in the edit is ignored |
| Stale state between ticks | Rechecked as the edit is processed |
| Engine token | The engine's poll builds its own single check-in command. It cannot send an edit |

## Remaining limitations

- **Outside a freeze, nothing enforces the size limits.** The dialog marks a size
  below 0.01 or above the current one in red, but still lets it be applied, and the
  server accepts whatever it is sent. An empty size box would be stored as no size at
  all. This was already so, and existing validation was to be preserved.
- **No risk limit checks a size increase when the account is not frozen.** Also
  already so.
- **A repeated attempt in the same freeze is refused without a new journal line.** The
  dialog does not explain the refusal itself.
- **Not run in a real Durable Object or checked in a browser.** The tests run the
  real decision code with invented prices.

## 04H execution economics unchanged

`src/lib/sim/execution.ts` was not edited. The 04H replay was run again for all three
strategies and the result files are **byte-for-byte identical**.

Strategy rules, risk limits, the quote threshold, spread and slippage, news,
eligibility, migration, backup and the Durable Object were not changed.
