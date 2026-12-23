# Master 15: six-position limit on the real Durable Object runtime

Paper trading only. Nothing was deployed, no bot or strategy was started, no order was sent and nothing was bought.

## Verdict: PASS

On Cloudflare's own runtime, `workerd`, running locally with real SQLite-backed Durable Object storage, the desk never held a seventh gold position that it had admitted itself. That includes concurrent proposals, waiting orders, crashes and retries.

- **No defect was found, so no application code changed.**
- 27 of 27 tests passed on the first complete version of the suite, and again on two repeat runs.
- Removing the limit, or the lock over slow storage, made the tests fail or over-admit as they should.
- This was a local run of the runtime, not Cloudflare's production network. See [Limitations](#limitations).

## Environment

| Part | Used | Real or stand-in |
|---|---|---|
| Runtime | `workerd` 1.20261129.1, started by Miniflare 5.20261129.0-beta (both already installed) | Real |
| Object | The shipped `DeskBot`, in a test subclass that adds doors for setup, reading and crashing | Real decision code |
| Storage | SQLite-backed Durable Object storage on disk, as `cloudflare.config.ts` declares | Real |
| Concurrency | The runtime's own input gates, `blockConcurrencyWhile` and alarms | Real |
| Journal | Local D1, using the project's own migration | Real |
| Settings | Compatibility date 2026-12-02 and `nodejs_compat`, as shipped | Real |
| Gold price | A price server inside the test, in the provider's format. All outbound traffic is intercepted, so nothing leaves the computer | Stand-in |
| Strategy approvals | The project's existing test approvals and entry rules, because no strategy is approved | Stand-in |

Test 9 runs the real approval list: all 10 proposals were refused as `strategy-retired`, so the retirement guard is intact.

**How counts were read.** Final counts come from storage, read by a new object instance after the one that made the decisions was destroyed. They are not read from the object's memory.

**Setup.** Starting positions were written straight into storage. The account's other limits were set out of the way, so only the desk-wide six could refuse.

## Results

"Proposed", "accepted" and "rejected" count positions, not messages: one proposal on a desk with three accounts proposes three. `4+2` means four open and two waiting. Every row ran on the real runtime.

### 1. One limit for the whole desk

| Test | Held at start | Proposed | Accepted | Rejected | Held at end | What storage showed |
|---|---|---|---|---|---|---|
| 1a six held on 3 accounts | 6 | 3 | 0 | 3 | 6 | refusal stored in the ledger; new instance reads 6 |
| 1b filled in turn, 4 accounts | 0 | 16 | 6 | 10 | 6 | one write per proposal; new instance reads 6 |
| 1c starts over the limit | 8 | 6 | 1 | 5 | 6 | 8 kept, none added; 3 closed, then 1 opened |

### 2. Proposals arriving together

| Test | Held at start | Proposed | Accepted | Rejected | Held at end | What storage showed |
|---|---|---|---|---|---|---|
| 2a 25 desks x 40 requests at once | 5 each | 1000 | 25 | 975 | 6 each | state and claim in one locked write; 40 claims per desk |
| 2b 200 at once, 3 accounts | 5 | 600 | 1 | 599 | 6 | highest count in any write: 6 |
| 2c racing alarms and polls | 3 | 360 | 3 | 357 | 6 | 3 tick writes among 180 decisions, all locked |
| 2d 10 crashes mid-race, all resent | 3 each | 200 | 30 | 170 | 6 each | 197 answers lost, none opened twice |
| 2e write: fail | 5 | 11 | 1 | 10 | 6 | after it: 5 positions, 0 claims |
| 2e write: crash-before | 5 | 11 | 1 | 10 | 6 | after it: 5 positions, 0 claims |
| 2e write: crash-after | 5 | 11 | 1 | 10 | 6 | after it: 5 positions, 0 claims |
| 2f 5 desks x 40, slow storage | 5 each | 200 | 5 | 195 | 6 each | 5 ms added to every read and write |

- A position and the record that its proposal was handled are saved in **one write, inside the lock**. When a write failed, or the object died on it, neither half was kept, and sending the proposal again opened exactly one position.
- In 2c, alarms and polls ran among the proposals. The three free places were taken early, so most of that run tests holding at six.
- In 2d, "answers lost" are requests that were cut off by the crash. All were sent again and none opened twice.

### 3. Several positions per setup

| Test | Held at start | Proposed | Accepted | Rejected | Held at end | What storage showed |
|---|---|---|---|---|---|---|
| 3 2 a setup, 10 at once | 5 | 20 | 0 | 20 | 5 | accepted ids match stored positions |
| 3 2 a setup, 10 at once | 4 | 20 | 2 | 18 | 6 | accepted ids match stored positions |
| 3 2 a setup, 10 at once | 3 | 20 | 2 | 18 | 5 | accepted ids match stored positions |
| 3 3 a setup, 10 at once | 4 | 30 | 0 | 30 | 4 | accepted ids match stored positions |
| 3 3 a setup, 10 at once | 3 | 30 | 3 | 27 | 6 | accepted ids match stored positions |
| 3 7 a setup, 10 at once | 0 | 70 | 0 | 70 | 0 | accepted ids match stored positions |
| 3 pairs on 2 accounts | 3 | 4 | 2 | 2 | 5 | first account's pair opened, second's refused whole |

The number counted, the ids returned and the positions stored agreed every time. A setup that does not fit is refused whole.

### 4. Waiting orders

| Test | Held at start | Proposed | Accepted | Rejected | Held at end | What storage showed |
|---|---|---|---|---|---|---|
| 4a 4 open + 2 waiting | 4+2 | 60 | 0 | 60 | 4+2 | waiting orders counted from storage |
| 4b 3 waiting fill in one tick | 3+3 | 135 | 0 | 135 | 6+0 | 3 to 6 open in one locked write |
| 4c too many waiting, 2 ticks | 5+4 | 4 | 1 | 3 | 6+3 | highest open count in any write: 6 |
| 4c too many waiting, 2 ticks | 4+4 | 4 | 2 | 2 | 6+2 | highest open count in any write: 6 |
| 4c too many waiting, 2 ticks | 6+3 | 3 | 0 | 3 | 6+3 | highest open count in any write: 6 |
| 4d a close and a fill together | 6+1 | 1 | 1 | 0 | 6+0 | successive writes: 5+1, 6+0 |

- For 4c and 4d, "proposed" and "accepted" are waiting orders and fills, not proposals.
- 4c, 4d and 1c start above six in total on purpose, to test a desk that is already over. The number **open** never passed six in 4c. In 4d it started at six, dropped to five, then returned to six.
- **Nothing in the app creates waiting orders today.** They were placed in storage by the test, then filled by the real desk code on a real alarm.

### 5. Closing and reducing

| Test | Held at start | Proposed | Accepted | Rejected | Held at end | What storage showed |
|---|---|---|---|---|---|---|
| 5a close one, 3 times | 6 | 60 | 3 | 57 | 6 | 3 closes and 3 openings stored |
| 5b two reductions | 6 | 40 | 0 | 40 | 6 | smaller sizes stored, still 6 positions |
| 5c all stopped out, then 20 at once | 6 | 60 | 6 | 54 | 6 | 6 stop-loss results stored, then 6 new positions |
| 5d cancel a waiting order | 5+1 | 11 | 1 | 10 | 6+0 | cancelled order gone from storage |

### 6. Position identity

| Test | Held at start | Proposed | Accepted | Rejected | Held at end | What storage showed |
|---|---|---|---|---|---|---|
| 6a 10 desks x 8 alike, 3 accounts | 0 each | 240 | 60 | 180 | 6 each | 40 positions shared a millisecond, no shared ids |
| 6b 52 copies of one proposal, 2 accounts | 0 | 104 | 2 | 102 | 2 | one claim; every copy given the first answer |
| 6c refused, one closed, resent | 6 | 2 | 0 | 2 | 5 | stored refusal returned |

### Built-in strategy path and a full restart

| Test | Held at start | Proposed | Accepted | Rejected | Held at end | What storage showed |
|---|---|---|---|---|---|---|
| 7 built-in path, 8 accounts, one tick | 0 | 8 | 6 | 2 | 6 | all six in one locked write |
| 8 runtime stopped and restarted | 5 | 6 | 1 | 5 | 6 | read back from the SQLite file by a new process |

## Can these tests fail?

| Test | Held at start | Proposed | Accepted | Rejected | Held at end | What storage showed |
|---|---|---|---|---|---|---|
| CONTROL limit removed | 5 | 40 | 40 | 0 | 45 | the test can see a missing limit |
| CONTROL lock removed, slow storage | 5 | 40 | 40 | 0 | 6 | one place given out many times over; writes overwrote each other |
| INFO lock removed, normal speed, 5 desks | 5 each | 200 | 5 | 195 | - | the runtime's own gates were enough here |

- **Lock removed:** over slow storage, all 40 proposals were told "accepted" for one free place. Only 6 positions were stored because the writes overwrote each other, which is itself a serious fault. With the shipped lock over the same slow storage (2f), exactly one was accepted.
- **At normal storage speed the lock made no visible difference.** The runtime's own gates were enough in that test. The lock still matters whenever storage is slower.

Five faults were also put into throwaway copies of the source, one at a time. Each was caught:

| Fault | Tests that failed |
|---|---|
| Waiting orders not counted | 3 |
| A pair counted as one position | 1 |
| Fills not counted before the next fill | 1 |
| Limit applied per account instead of per desk | 14 |
| Account and proposal left out of position ids | 4 |

## Defects and changes

No concurrency or storage defect was found. No file under `src/` changed. Added, for testing only:

- `integration/six-positions/worker.ts`: the test Worker around `DeskBot`
- `integration/six-positions/runtime.ts`: starts `workerd`
- `integration/six-positions/shapes.ts`: shared types
- `integration/six-positions/six-positions.test.ts`: the 27 tests
- `integration/six-positions/vitest.config.ts`: keeps them out of the fast suite

Problems in the test suite itself, fixed before the results above:

- The first crash test never landed a crash during a decision, so it proved nothing and failed its own check. It now uses slow storage.
- The first lock-removed control could not produce a race. The slow-storage version can.
- One of the five faults was first written wrongly and crashed the code. It was corrected and run again.

## Commands and results

| Command | Result |
|---|---|
| `npx vitest run --config integration/six-positions/vitest.config.ts` | 27 passed, about 50 seconds |
| `npx vitest run` | 1541 passed |
| `npx tsc --noEmit` | no errors |
| `npx vite build` | succeeded |
| `python -m pytest -q` in `engine/` | 159 passed |

## Limitations

- **Not Cloudflare's production network.** Moving an object between machines, network failures and storage replication were not tested. Cloudflare documents the same one-instance and storage guarantees there, but this work did not verify them. Miniflare here is a beta version.
- **The public web route was not tested.** Proposals went from a Worker to the object, as the route sends them, but the route's sign-in and validation were skipped.
- **Slow storage was simulated** by adding 5 ms to each read and write.
- **The limit is per desk.** Each operator has one desk and one object. Two operators would each have their own six.
- **Tests sample behaviour.** They cannot try every possible ordering. The support beyond sampling is that every recorded write of the desk was made inside the lock.
- The strategies' trading window in the test ends at 23:59 UTC, so a run in the last minute of the UTC day could fail for that reason alone.
