# MASTER 04H.4: Position size validation

**Paper trading only.** Nothing was deployed, no desk was started and no trading was authorised.

The desk now accepts a position size only when it is a finite number of at least 0.01 lots, whether or not the account is frozen. The edit dialog blocks an invalid size before it is sent, and sends no size at all when only the stop changed.

## Commits

| | |
|---|---|
| Branch | `feature/python-engine-foundation` |
| Start | `ae5daa35e9daaa04c89f2384f246591c6b35a7f0` (HEAD equal to origin, clean tree) |
| Code | `598f9376ad704fd5e8c38397688fb8c8900a18ba` |
| Final | the commit that adds this report |
| `main` | `9c10f729666a0f50688585b1b0dafae23582196d`, unchanged |

## Files changed

| File | Change |
|---|---|
| `src/lib/desk/position-size.ts` | New. The minimum (0.01) and the one check that both the desk and the dialog use |
| `src/lib/desk/reduce.ts` | `modifyPosition` refuses an invalid size before the 04H.3 freeze check |
| `src/lib/types.ts` | New journal event type, `position.size-rejected` |
| `src/app/(desk)/journal/page.tsx` | Label "Position size refused", shown under Orders and fills |
| `src/components/trades/ModifyDialog.tsx` | The edit dialog, moved out of the trades page so it can be tested, with validation |
| `src/app/(desk)/trades/page.tsx` | Uses the moved dialog |
| `src/components/ui/Field.tsx` | Optional `strict` mode for number boxes, used only by the size box |
| `src/lib/desk/position-size.test.ts` | New, 76 tests |
| `src/components/trades/ModifyDialog.test.ts` | New, 23 tests |

## Which paths can change a size

- **`modifyPosition`** is the only ordinary command that writes the size of an existing position. The check is there.
- **Take-profit steps** in the engine only reduce. Their sizes are rounded to 0.01, so what remains is at least 0.01 or the position closes.
- **New positions** take their size from the strategy. That path was not changed.
- **Restoring a backup** brings back whatever sizes it holds. It is operator-only and outside this phase.

## Server-side behaviour

| What the command says about size | Result |
|---|---|
| Nothing (`lots` absent) | No size change requested |
| A finite number of at least 0.01 | Valid. The freeze rule then applies |
| `lots` present with anything else | Refused |

Refused values are an empty string, whitespace, any text (including `"0.25"`), `null`, an explicit `undefined`, booleans, arrays, objects, `NaN`, both infinities, zero, negatives and anything below 0.01. Nothing is converted.

Each refusal writes one journal warning with:

- `reason`: `position-size-invalid`
- `condition.problem`: `missing`, `not-a-number`, `not-finite` or `below-minimum`
- `condition.minimumLots`: 0.01
- the ticket, account and symbol

The value that was sent is not recorded, because it can be anything. The Journal page shows the message.

JSON has no `undefined`, `NaN` or infinity. Over the network an explicit `undefined` arrives as no size, and the other two arrive as `null`, which is refused. A number too large for JavaScript, such as `1e999`, arrives as infinity and is refused.

## Dialog behaviour

- An empty, non-numeric or below-0.01 size shows a message under the box and disables **Review change**.
- The size box now keeps exactly what was typed. Before, it dropped characters it did not recognise, so `0,5` became `5` lots and `1e5` became `15`. Other number boxes in the app still work the old way.
- A size above the current one no longer turns the box red. It is a valid request, and the desk decides on it.
- The confirmation shows the exact size, or "size unchanged".

## Stop-loss-only edits

- The dialog sends a size only if the operator changed it, so a stop on its own carries no size.
- This also removes a wrinkle from 04H.3, where a stop change could look like a size increase if part of the position had just closed.
- If a command carries a stop and an invalid size, the stop moves and the size does not.

## Freeze behaviour

The 04H.3 check is unchanged and runs after the new one. In a frozen account, valid reductions are accepted and valid increases are refused. An invalid size is refused as invalid and does not use up the freeze's one journal line. Other accounts are unaffected. Quote freshness, the entry block and valuation were not touched.

## Test results

| Check | Result |
|---|---|
| App tests | 1,650 of 1,650 passed, 55 files (1,551 before, 99 new) |
| Engine tests | 528 passed |
| Type check | 0 errors |
| Production build | Complete |
| 04H strategy replay | Byte-identical for all three strategies |
| Deliberate breakages | 16 of 16 caught by the tests |

No existing test was changed. The earlier suites passed within the full run:

| Suite | Tests |
|---|---|
| 04H execution (`execution.test.ts`) | 31 |
| 04H.1 (`stale-valuation.test.ts`) | 40 |
| 04H.2 (`frozen-admission.test.ts`) | 18 |
| 04H.3 (`size-freeze.test.ts`) | 18 |

All 20 server cases in the brief are covered in `position-size.test.ts`. The case for unchanged figures compares profit, exposure, daily loss and the account record for both accounts. The dialog tests render it to text and call its buttons directly.

**In a browser:** the dialog was also run in a real browser, on a temporary page with one invented position and no server. That page is not in the repository.

| Typed | Result |
|---|---|
| Empty, `0,5`, `abc`, `0.005` | Message shown, review button disabled |
| `0.25` | Sent stop 1.05 and size 0.25 |
| Stop changed to 1.06 only | Sent the stop and no size |

## Security review

- **Automatic:** the review of commit `598f937` (9 files) completed and reported no security issues. It is an automated reading, not proof. The 04H.1 code-commit review never completed, and this result does not cover it.
- **Manual:** the check runs on the server's own copy of the position. The command's other fields are still ignored, and the refused value is never stored or journalled.
- The code commit was scanned for private ids, email and local secret values: 0 hits.

## Limitations

- **Stops are not validated.** An empty stop box passes the dialog's check and would reach the desk as no stop, which removes the position's stop. The desk stores whatever stop it is sent. This was already the case and is outside this brief.
- **No maximum, lot step or risk check on increases.** The brief excludes them until broker rules are known. A size such as 0.505 is stored as sent, but trade records round sizes to 0.01.
- **The dialog closes before the desk answers.** A refusal by the desk, such as a freeze, appears in the Journal and not in the dialog.
- **Not run in a real Durable Object** or in the signed-in app. The desk tests call its command logic directly.
