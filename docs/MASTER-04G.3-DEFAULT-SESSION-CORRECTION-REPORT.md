# MASTER 04G.3: default session correction

22 December 2026. Paper trading only.

## Result

New strategy profiles now start with **Tokyo, London and New York, all three**.
In 04G.2 I had replaced London and New York with Tokyo; that is corrected.
Saved profiles and assignments are not changed. `main` is unchanged, nothing was
deployed and no desk was started.

## Commits

| | SHA |
|---|---|
| Start | `be49f2b3f77c8ad3c5d885ea2f87eae2c5f0579d`, clean tree |
| Code | `03c125303e66cfdc7fcc451d4bb514b4980b1f65` |
| This report | the commit after it, on `feature/python-engine-foundation` |
| `main`, local and remote | `9c10f729666a0f50688585b1b0dafae23582196d` |

A commit cannot contain its own SHA, so the final one is given with the handover.

## Default before and after

Checked in the code, not taken from the earlier report. One constant,
`DEFAULT_SESSIONS` in `src/lib/strategy/defaults.ts`, sets the default.

| | Before (04G.2) | After |
|---|---|---|
| New profile | Tokyo | Tokyo, London, New York |
| New assignment | Copies its strategy: Tokyo | Copies its strategy: all three |
| Strategy page | Showed the profile's own sessions | Same |
| Admission | Any selected session open | Same |

| Session | Hours | Zone |
|---|---|---|
| Tokyo | 09:00 to 18:00 | `Asia/Tokyo` |
| London | 08:00 to 17:00 | `Europe/London` |
| New York | 08:00 to 17:00 | `America/New_York` |

The hours did not change. Together they are open from 00:00 to 22:00 UTC in
winter and 00:00 to 21:00 in summer, Monday to Friday, without a break.

## Saved profiles and assignments

| Saved sessions | Treatment |
|---|---|
| Any selection, such as London and New York | Kept exactly |
| Tokyo alone, including from the 04G.2 default | Kept. It cannot be told apart from a deliberate choice |
| None selected | Kept. No entries, unless a custom window is on |
| Field missing altogether | No entries (`config-incomplete`). Not filled in |

There is no migration, and no path that applies the default to a saved profile.
The 04G.2 default was never deployed by me, so Tokyo-only profiles could only
come from a local copy of that build.

A new assignment copies its strategy's sessions at that moment. Assigning an
account to an existing London and New York strategy therefore gives it those two,
not all three.

## Tests

| Command | Result |
|---|---|
| `npx vitest run` | 1,344 passed, 45 files |
| `python -m pytest -q` in `engine` | 527 passed |
| `npx tsc --noEmit` | No errors |
| `npm run build` | Completed |

| Required proof | Covered by |
|---|---|
| 1 to 3. New profiles and assignments have all three | `sessions.test.ts` |
| 4 and 5. Saved selections unchanged | `sessions.test.ts`; Tokyo still refused for London and New York only in `default-sessions.test.ts` |
| 6. Removing one keeps the other two | `sessions.test.ts`, on the function the page uses |
| 7. Any one open session is enough | Every quarter hour of 2026 |
| 8. Zones and clock changes | Weekdays before and after each 2026 change in London and New York; Tokyo on the same dates |
| 9. News, spread, eligibility and risk still refuse | `default-sessions.test.ts`, for built-in entries and engine proposals |
| 10. Positions still managed | A stop is honoured after all three sessions close |

I also broke the change in four ways on purpose: Tokyo only, London and New York
only, requiring every session to be open, and clearing all when one is cleared.
Each made tests fail.

The 04G.2 assertions that expected Tokyo alone now expect all three, because
that expectation was the error. No other assertion was changed or removed.

These are not tests in a real Cloudflare runtime, and I did not open the
signed-in strategy page.

## Unchanged

- News policy: high-impact USD, JPY and CNY events, 30 minutes before and after.
  A missing, stale or invalid calendar still blocks entries.
- FXStreet is not connected.
- The 55-point spread limit, risk limits, strategy thresholds, account
  eligibility and provider permissions.

## Worth knowing

- **The strategy page still labels the news policy "Proposed, not validated".**
  Your brief calls it approved for paper evaluation. I left the label because
  the brief also says not to change the policy.
- **New profiles still take no entries as created**, because news blackout is on
  by default and there is no calendar.
- **The three sessions were not replayed together.** 04G.1 and 04G.2 tested
  London with New York, and Tokyo alone. Both lost money after the spread.

## Files changed

| File | Change |
|---|---|
| `src/lib/strategy/defaults.ts` | The default list |
| `src/lib/strategy/sessions.ts` | `toggleSession`, moved out of the page so it can be tested |
| `src/components/workspace/StrategyWorkspace.tsx` | Uses `toggleSession` |
| `src/lib/strategy/sessions.test.ts` | Updated and new tests |
| `src/lib/desk/default-sessions.test.ts` | New |
| `scripts/backtest.ts` | Comment only |
| `docs/STRATEGY-RULES.md` | Describes the new default |
| `docs/MASTER-04G.3-DEFAULT-SESSION-CORRECTION-REPORT.md` | New |
