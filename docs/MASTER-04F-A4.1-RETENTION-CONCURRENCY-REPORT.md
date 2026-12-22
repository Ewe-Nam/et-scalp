# A4.1: retention concurrency and routing test determinism

- **Branch:** `feature/python-engine-foundation`
- **Starting HEAD:** `726bb9dc209547fd3e1daf265721910aca19ba4f` (verified, tree clean)
- **`main`:** `9c10f729666a0f50688585b1b0dafae23582196d`, untouched
- **Date:** 2026-12-22
- **Scope:** paper trading only. Nothing deployed, no production migration, no production state touched.

## 1. Needs a decision: a rollback does not last

Found while testing; **not changed**, because migration redesign is excluded from this correction.

After a successful rollback the desk is at v1, and the instance clears its "schema confirmed" flag.
The next alarm or request runs the ordinary load path, sees v1, and migrates it to v2 again. This was
confirmed by running the real `DeskBot` class on the in-memory store: v1 after the rollback, v2 after
the next alarm, with two backups on disk.

So a rollback restores the backed-up *data*, but the desk stays on the *old schema* only until its
next event, and a running desk has one within seconds. That is usable for undoing bad data. It is not
usable for backing out of schema v2 unless older code is deployed at the same time. The A4 report did
not say this.

## 2. What was wrong with retention

| # | Defect in A4 | Consequence |
| --- | --- | --- |
| 1 | `countTick` ran outside the gate | A rollback could land between its steps. Its reset counter was overwritten, or the backup it had just restored from was deleted |
| 2 | A tick from before a rollback could be counted after it | It spent one of the restored desk's three ticks. **The gate alone does not fix this** |
| 3 | `rollback()` replaced the cached desk after the gate was released | A tick already queued could save the old desk over the restored one |
| 4 | Ticks were counted while a migration refusal was on record | The backup was deleted after three ticks, although the A4 report (§8) said it is kept |
| 5 | A restarted object assumed it had no backups | A restart inside the retention window stopped counting, and the backup was never removed |

The brief named defect 1 and required the outcome of defect 2. Defects 3 to 5 are in the same code and
break the same guarantees, so they are fixed here too.

## 3. The fix

**`schema.ts`**

- `countTick(gate, store, isCurrent)` runs its whole sequence inside the gate: list, read, increment,
  decide, delete. Keys and counter are read there, never passed in.
- `isCurrent` is asked inside the gate. If the desk was replaced after the tick ran, nothing is
  counted and nothing is deleted.
- While a refusal is on record, ticks are not counted. Only the two-backup ceiling applies, and that
  can never return the last backup.
- `ensureSchema` and `rollbackTo` take an optional callback, called inside the gate just after the
  new state is committed. Their existing steps and their order are unchanged.

**`bot.ts`**

- `lineage` counts how often the desk has been replaced. A tick records it while holding the gate and
  presents it when it is counted.
- The cache, `lineage` and related flags now change inside the gate.
- `backupsPresent` starts true, meaning "not yet looked".

**Requirements**

- *No nesting:* `countTick` is called after the tick's own gate has been released.
- *External I/O:* quotes and D1 remain outside the gate.
- *Three ticks, two backups:* both rules and their functions in `backup.ts` are unchanged.

**Cost:** one extra `list` on the first tick after a restart. A desk with a refused migration does one
`list` and two reads per tick until an operator acts.

## 4. Concurrency tests

`retention.test.ts` (11) stops one operation at a chosen storage call and starts the other against it.

- **Controls:** with no gate, the same schedules do overwrite the counter, delete the restored-from
  backup, and lose a count.
- **Rollback during retention:** all 13 stopping points, from counts 0, 1 and 2.
- **Retention during rollback:** every stopping point. This is the requested proof that stale state
  cannot delete a backup during or after a rollback.
- **Retention against migration:** both directions, at every gated stopping point.

`bot-retention.test.ts` (4) runs the real `DeskBot` class: a rollback queued behind a tick, a rollback
completing during a tick's journal write, a tick queued behind a rollback, and a restart.

Each protection was then broken on purpose, and the tests caught every case:

| Protection removed | Tests failing |
| --- | --- |
| The gate | 6 |
| The stale-tick check | 4 |
| Holding a refused desk's backup | 6 |
| Updating the cache inside the gate | 1 |
| Recording `lineage` inside the tick | 0 at first; 1 after a test was added for it |
| Looking for backups after a restart | 1 |

**Not verified:** these are not Durable Object integration tests. The Workers base class, storage, D1,
the quote feed and `blockConcurrencyWhile` are stand-ins, and workerd's own gate was not exercised.

## 5. Routing test determinism

All four `Date.now()` reads in `routing.test.ts` now use the existing `NOW`.

That was not sufficient alone: `decideProposal` reads the system clock itself, so five tests then
failed on expiry. The file therefore also pins `Date` to `NOW` for each test. Production code was not
changed for this, and no assertion was changed.

**The earlier failed run remains unreproduced.** One A4 full-suite run reported 1 failed and 1025
passed, and the test name was not captured. Nothing here shows that the clock reads caused it, so this
change is not claimed as its fix. Other suites, including `engine.test.ts`, still read the real clock.

## 6. Results

| Command | Result |
| --- | --- |
| `vitest run` `retention.test.ts` | 11 passed |
| `vitest run` `bot-retention.test.ts` | 4 passed |
| `vitest run` `schema.test.ts` (rollback and retention) | 31 passed |
| `vitest run` `routing.test.ts` | 19 passed |
| `npx vitest run` | 34 files, **1041 passed**, 0 failed, 0 skipped |
| `python -m pytest -q` | **526 passed**, 0 failed, 0 skipped |
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0 |

The full Vitest suite ran six times on the final code, three of them shuffled. All six passed 1041 of
1041, with no flaky run. During development, five routing tests failed for the reason given in §5.

1041 is the previous 1026 plus 15 new tests. In `schema.test.ts` only the calls to `countTick` changed,
to match its new signature; no assertion did.

## 7. Exclusions

No change to the migration function, account routing, fingerprints, risk limits, provider eligibility,
brokers or live execution. A5, A6 and A7 not started.
