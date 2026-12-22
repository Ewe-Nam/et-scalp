# Master 04F — Phase A4: per-account Durable Object state, execution loops and recoverable migration

**Branch:** `feature/python-engine-foundation`
**Base commit:** `03fe82ccbf7ed5d0ce2c17d3dda07c84f676dccb`
**`main`:** `9c10f729666a0f50688585b1b0dafae23582196d` — untouched.
**Date:** 2026-12-21
**Status:** paper trading only. Nothing in this phase connects to a broker, submits an order, or creates a live execution path. Nothing was deployed and no production migration was run.

> **Corrected by A4.1** (`MASTER-04F-A4.1-RETENTION-CONCURRENCY-REPORT.md`). Three statements in §8 were
> wrong or incomplete as built: retention did not run inside the gate; a refused migration's backup was
> deleted after three ticks rather than kept; and a rolled-back desk is migrated again on its next event.
> A4.1 fixes the first two. The third is open.

---

## 1. Starting state verification (§2)

All five required conditions were checked before any file was edited.

| Condition | Required | Found |
| --- | --- | --- |
| Remote | `Ewe-Nam/et-scalp` | `https://github.com/Ewe-Nam/et-scalp.git` ✓ |
| Branch | `feature/python-engine-foundation` | same ✓ |
| HEAD | `03fe82cc…` | `03fe82ccbf7ed5d0ce2c17d3dda07c84f676dccb` ✓ |
| `03fe82c` an ancestor of HEAD | yes | yes — it *is* HEAD ✓ |
| `main` | `9c10f729…` | `9c10f729666a0f50688585b1b0dafae23582196d` ✓ |
| Working tree | clean | clean ✓ |

### Documentation discrepancy

§2 asks for "the A2, A2.1 and A2.1.1 implementation and review reports". `docs/` contains
`MASTER-04D-PHASE-A2-ENFORCEMENT-REPORT.md` and `MASTER-04D.1-SESSION-BOUND-OWNER-REPORT.md`,
but **there is no `MASTER-04D.1.1` report file**. The 04D.1.1 correction amended the 04D.1
report in place rather than producing a new document. The 04D.1 report as it stands therefore
carries both. Recorded here rather than silently absorbed, following the precedent A3 set for
its own filename discrepancy.

---

## 2. Implementation map (§2)

Produced before editing, from reading `bot.ts`, `critical.ts`, `reduce.ts`, `engine.ts`,
`admit.ts`, `signals.ts`, `ledger.ts`, `assignment.ts`, `assignments-view.ts`, `types.ts`, the
API routes and the existing tests.

**State read/write path.** `load()` returned `cached` if set, else
`ctx.storage.get<DeskData>("state") ?? seedDeskData()`. No version, no validation, no migration
hook. `save()` set the cache and `ctx.storage.put("state", data)`.

**Gate model.** `mutateDesk(gate, store, step)` in `critical.ts` loads, decides and saves inside
`blockConcurrencyWhile`; `step` must be synchronous. `bot.ts` documents that the gate is
"deliberately never entered from inside another one". This is why migration cannot live in
`load()` — `load()` is called both inside and outside the gate.

**Alarm/tick path.** `TICK_MS = 2500`. `tick()` fetched quotes outside the gate, then ran
`advance()` inside `mutateDesk`, then appended journal events. `busy(data)` was
`botState === "Running" || positions.length > 0` — desk-wide.

**Proposal path.** `decideProposal` runs in its own `blockConcurrencyWhile` (not `mutateDesk`)
because it writes state and a ledger entry together at `bot.ts:428` via
`put({ state, [key]: entry })`.

**Account-selection assumptions found.** `data.activeStrategyId` and `data.selectedAccountId`
were the loop's routing authority. `admit.ts:217` carries the comment "One account per step."
`proposal.strategyId` is the *engine's own label*, never a desk strategy id — the Python
harness sends `"test-harness"` — so it was never a routing key.

**Risk/position path.** Already account-scoped: `computeMetrics(account, positions.filter(p =>
p.accountId === account.id), …)`, `realizedFor(accountId)`, per-account overrides. The one real
isolation defect found was in `reduce.ts`, which set `botState = "Paused"` **desk-wide** when
`signal.halt` fired for a single account.

**Migration-sensitive storage operations** (tests excluded): `bot.ts:65` get state; `:71` put
state; `:118` get deskId; `:236/239/240/246/248` alarm operations; `:326` put deskId; `:376`
get `LedgerEntry`; `:428` the two-key proposal write.

`grep -rn schemaVersion src` returned **no matches**: every stored desk is an implicit v1.

---

## 3. The A4 data model (§3)

`AccountLoopState` was added to `src/lib/desk/types.ts` exactly as specified: `accountId`,
`botState`, `assignmentIds`, `connection`, `lastHeartbeat`, `halt`, `dailyAnchor`. `DeskData`
gained `schemaVersion?`, `accountLoops?` and `loopCursor?`.

`botState` on `DeskData` is now a **rollup**, recomputed by `advance()` and by every desk-wide
bot command. `activeStrategyId` and `selectedAccountId` are UI selection only and no longer
decide anything the loop does.

All loop access goes through account-scoped accessors in `src/lib/desk/loops.ts` — no scattered
direct indexing. `accountLoops(data)` iterates **`data.accounts`**, not `Object.keys(accountLoops)`,
which makes an unknown loop key structurally unreachable rather than merely filtered.

---

## 4. Multi-account paper execution (§4)

`advance()` now, per tick:

1. collects running, unhalted loops;
2. applies a round-robin window of `ENTRY_ACCOUNTS_PER_TICK = 8` via `loopCursor`, so no
   unbounded work per alarm and no account is starved;
3. per account, inside `try`/`catch`, resolves `primaryRoute(data, accountId)` and generates
   signals with `strategies: [effectiveStrategy(route)]`;
4. on `signal.halt`, halts **that one loop** with a journal event scoped to the account;
5. on a thrown error, sets **that one loop** to `Error` and continues to the next account.

**Position management is deliberately not windowed.** Only entry generation is cursor-bounded.
Delaying an entry by a tick is harmless; delaying a stop is not.

Quote loading remains once per tick, outside the gate.

### Routing authority

`routesFor()` resolves a destination from stored assignment data only. `effectiveStrategy()`
narrows `accountIds` to `[accountId]`, which makes cross-account fallback **structurally**
impossible, independent of the `allowAnyEligibleAccount` flag.

An engine proposal still carries `strategyId` (the engine's own label) and never an account.
`admitProposal` resolves the destination set from running loops with usable routes, then makes
**one independent decision per account**.

---

## 5. Risk and account isolation (§5)

Every loop uses only its own account's positions, trades, balance, metrics, counters, cooldown,
assignment configuration, connection, halt and journal attribution. The precedence chain
`symbol > strategy > account > provider > global`, `isSafe()` and the malformed-risk refusal are
unchanged.

A halt blocks new entries only. **Open positions on a halted or disconnected account continue
through the existing simulated position-management and closure lifecycle** — they are not
abandoned. This is asserted in `reduce.test.ts`.

Rollup aggregation rules, stated explicitly: `Error` if any loop is in error; else `Running` if
any loop is running and unhalted; else `Paused` if any loop is paused or running-but-halted;
else `Stopped`, including a desk with no accounts.

---

## 6. Load-time fingerprint verification (§6)

`src/lib/strategy/verify.ts`. Runs once per Durable Object instance at the state-loading
boundary — **not per tick**, which §6 forbids. Hashing happens outside the gate; verdicts are
applied inside one.

Four outcomes are distinguished: `valid`, `mismatch`, `version`, `malformed`, each with its own
operator-facing diagnostic. Invalid assignments are blocked from new entries.

Nothing is ever rewritten: no stored fingerprint is regenerated, no mismatch is converted to
valid, no migration default repairs one. `a3.1:` remains the current version and was not changed.

**The race defence.** Every verdict carries the exact fingerprint string it judged, and
`applyFingerprintBlocks` discards any verdict whose fingerprint is no longer the one on the
assignment. A rewritten assignment therefore has no applicable verdict and is left alone — it
was already verified by the write path. The guarantee is structural: there is no ordering of
events in which a stale verdict can be applied, because a stale verdict does not match.

Only the three blocks this verification owns are added or cleared. `duplicate-config` and
`assignment-disabled` are decided elsewhere and are never touched.

A new journal event type `strategy.assignment-unverified` was added rather than reusing a
compliance type — a compliance breach is a rule the operator's trading broke; this is the desk
saying it cannot vouch for what it has stored.

---

## 7. Schema versioning and migration (§7)

`SCHEMA_VERSION = 2`. `versionOf()` reads the stored field and nothing else — a blob holding
`accountLoops` but no version is still v1, which is asserted. A nonsensical version (0, negative,
fractional, NaN, a string) reads as 1 rather than being trusted.

`migrate(data, from, to)` in `src/lib/desk/migrate.ts` is **pure**: no storage, no clock, no
network, no Durable Object dependency. It is idempotent, deterministic, refuses downgrades and
unknown paths, and refuses a blob that is not shaped like a desk.

**Nothing is dropped.** The result is built by spreading the input, not by enumerating fields —
the way not to drop a field you have never heard of is not to list the ones you have. A test
plants an unknown field and asserts it survives; another asserts that migration adds exactly
`schemaVersion` and `accountLoops` and changes nothing else.

### Initial loop mapping — conservative by design

- A desk-wide `Running` does **not** start every account.
- The account the old loop actually operated (`selectedAccountId`, when it names exactly one
  real account) may inherit `Running`.
- If the old running state cannot be attributed unambiguously — empty, blank or unknown
  selection — **every loop is `Paused`**. New entries pause rather than being guessed at.
- Every other account is `Paused`. Existing positions continue to be managed regardless.
- `assignmentIds` come only from actual assignment records on that same account, sorted. Legacy
  accounts get `[]` — no ids are manufactured.

### `dailyAnchor`

Set to `data.dataEpoch`, the desk's own existing epoch. A pure function cannot read a clock, and
**nothing in A4 reads `dailyAnchor`** — it is carried so that A6 has a field to define. A6's UTC
daily-reset behaviour is explicitly not implemented here.

---

## 8. Backup, atomicity and rollback (§8)

`src/lib/desk/backup.ts` (storage-facing helpers) and `src/lib/desk/schema.ts` (the sequence).

Backups are keyed `backup:v<from>:<timestamp>` and hold the pre-migration `DeskData` verbatim.
Retained for **three successful completed ticks**, counted in `tick()` after the tick finished —
never on an attempt, never because the new schema was written. **Never more than two backups.**

### A conflict inside §8, and how it was resolved

§8 asks for both:

> "Use a single atomic storage write for the backup and migrated state"

and

> "Before committing the migrated state: 1. Read back and verify the backup."

These cannot both be satisfied literally: a value cannot be read back before it is written, and
it cannot be written by the operation that is gated on reading it.

**Resolved in favour of verification**, which is the stronger guarantee and is itself a numbered
requirement. The sequence, all inside one `blockConcurrencyWhile`:

1. shape-check the stored state (so no backup is taken of a non-desk);
2. write the backup;
3. read it back and compare preservation counts;
4. migrate (pure);
5. validate the result structurally;
6. commit the new state and reset the retention counter in **one** `put`.

The safety property §6.3.5 actually wants is preserved exactly: **the new state is never
committed without a verified backup already durable.** A crash between steps 2 and 6 leaves a
backup beside a still-v1 state — the recoverable intermediate, from which the next entry simply
migrates again. There is a test for that re-entry. The opposite ordering could leave a migrated
desk with nothing to go back to, which is the failure worth designing against.

Cloudflare's documented Storage API was checked rather than assumed: *"Each method is implicitly
wrapped inside a transaction, such that its results are atomic and isolated from all other
storage operations, even when accessing multiple key-value pairs"*, with the object form of
`put()` supporting up to 128 pairs. Step 6 is therefore one atomic commit — the same guarantee
the existing proposal-ledger write at `bot.ts:428` already relies on.

### Validation before committing

Preservation counts (accounts, strategies, positions, closed trades, override keys, assignments,
alerts, rules, providers), structural validity, loop keys and account references, and assignment
references are all checked. Any failure refuses.

### On failure

The old schema stays active. The refusal is recorded under its own key, `state` is untouched, and
the backup is **kept**. The refusal is not retried on the next alarm — a test asserts zero
additional storage writes on re-entry. A v1 desk has no `accountLoops`, so `advance()` takes no
new entries at all while continuing to manage open positions: the fail-closed behaviour §8
requires falls out of the data model rather than depending on a flag.

### Rollback

Operator-authenticated through `/api/desk` only. `operatorId` is read by that route from
`session.user.id` and can never come from a request body; `grep -rn operatorId src/app/api/engine/`
returns **nothing**, so no engine-token route can invoke rollback. Rejected without an operator,
rejected for a key that is not a backup key, rejected for a backup that is not stored, and
verified before restoring.

The caller names a **backup key, not a state**. There is deliberately no command that writes an
arbitrary blob to storage — a test asserts that `state`, `migration:ticks`, `deskId` and a
planted non-desk blob are all refused. The target version comes from the key, not from the blob.
The backup is preserved after rollback, because a rollback is verified by the desk running on it.
The outcome is journalled. Rollback is never automatic.

---

## 9. Position management and journal integrity (§9)

The D1 journal was **not** migrated into Durable Object storage.

`decideProposal` now emits one `order.filled` event **per accepting account**, each with its own
`accountId` and its own positions, so journal attribution stays correct when one proposal opens
on several accounts.

Proposal idempotency and ledger retention were **not** rewritten. One change was necessary and is
isolated here: position-id generation changed from `proposalId.slice(0,8)` to
`${proposalId.slice(0,8)}-${accountId}`, because one proposal opening on several accounts in the
same millisecond would otherwise collide on position id. This is an A4 correctness issue that did
not exist when a proposal could only ever reach one account.

`ProposalRecord.outcome` keeps its shape — the Python engine reads `outcome.kind`, `.reason`,
`.control` and `.positionIds` — and per-account detail is **added** as an optional
`accounts?: ProposalAccountOutcome[]`. The wire contract is unchanged.

---

## 10. Explicit exclusions (§10)

No second Durable Object and no second trading-loop owner. No broker connectivity, adapters, MT5,
Exness REST orders, or XM/FundedNext execution. No credential-storage changes. No live orders,
reconciliation or balances. No A5 contract specifications. No A6 UTC accounting. No A7 Add Account
workflow or account-management UI redesign. No provider-permission or eligibility changes. No
risk-limit or default changes. No evidence-store redesign. No automatic account approval. No
deployment, production migration or production acceptance testing.

### The six A3 fields

`sessions`, `timeframe`, `customWindow`, `trendFilter`, `volatilityFilter` and `newsBlackout` are
**preserved with their fingerprints and are still not read by the simulator.** A4 does not resolve
this and no market filters were invented.

What A4 *does* establish, which is what §10 asks to be reported: the new account-loop
architecture **can** safely carry assignment-specific configuration into the simulator.
`effectiveStrategy(route)` already substitutes all twelve configuration fields from the
assignment into the strategy handed to `generateSignals`, per account. The six fields arrive
there today; the simulator simply does not yet act on them. Implementing their behavioural
semantics is a separate piece of work and remains open.

---

## 11. Testing (§11)

### Tooling reassessment

`@cloudflare/vitest-pool-workers` is **not installed**. The project also has **no Wrangler
configuration file at all** — no `wrangler.toml`, `wrangler.json` or `wrangler.jsonc` — and no
`wrangler` dependency; bindings live in the `@cloudflare/vite-plugin` configuration. Adding the
Workers pool would require a Wrangler config duplicating those binding definitions, two new dev
dependencies, and a second Vitest project alongside the existing Node one, in the middle of a
phased state migration. §11 permits a real integration test only "if it can be added without
destabilising the project"; it cannot, so it was not added.

**What was done instead.** The Durable Object's schema sequence was extracted into
`src/lib/desk/schema.ts` so it can be driven at its real boundary: the same functions, the same
ordering, the same gate discipline, against an in-memory store whose semantics follow the
documented Storage API and `serialGate()` (the project's existing stand-in for
`blockConcurrencyWhile`, already used by `critical.test.ts`).

**These are boundary tests, not Durable Object integration tests, and are not described as such
anywhere.** What remains unverified: workerd's own `blockConcurrencyWhile`, and the real
atomicity of a multi-key `put` — both are taken from Cloudflare's documentation, not from an
executed test.

### Suites added

| File | Tests | Covers |
| --- | --- | --- |
| `src/lib/desk/migrate.test.ts` | 45 | pure migration, v1 fixtures, preservation, loop mapping, validation |
| `src/lib/desk/schema.test.ts` | 31 | backup, verification, atomicity ordering, refusal, retention, rollback, re-entry, concurrency |
| `src/lib/desk/loops.test.ts` | 30 | account-scoped access, halt/error isolation, rollup, lifecycle |
| `src/lib/strategy/verify.test.ts` | 22 | fingerprint verdicts, block application, the stale-verdict race |
| `src/lib/desk/account-routing.test.ts` | 18 | assignment routing, blocked/disabled assignments, legacy path |

`src/lib/desk/a4-fixtures.ts` holds the v1 blobs and the in-memory store. It is imported only by
`*.test.ts` and never by the app, following `src/lib/sim/admission-fixtures.ts`.

### Commands run, and their actual results

| Command | Result |
| --- | --- |
| `npx vitest run src/lib/desk/migrate.test.ts` | **45 passed (45)**, 0 failed, 0 skipped |
| `npx vitest run src/lib/desk/schema.test.ts` | **31 passed (31)**, 0 failed, 0 skipped |
| `npx vitest run src/lib/desk/loops.test.ts` | **30 passed (30)**, 0 failed, 0 skipped |
| `npx vitest run src/lib/strategy/verify.test.ts` | **22 passed (22)**, 0 failed, 0 skipped |
| `npx vitest run src/lib/desk/account-routing.test.ts` | **18 passed (18)**, 0 failed, 0 skipped |
| `npx vitest run` (full) | **Test Files 32 passed (32); Tests 1026 passed (1026)**, 0 failed, 0 skipped |
| `engine/.venv/Scripts/python.exe -m pytest -q` | **526 passed** in 7.04s, 0 failed, 0 skipped |
| `npx tsc --noEmit` | exit **0**, no output |
| `npm run build` | exit **0**, "Build complete." |

### One flaky run, reported rather than hidden

On the **first** full-suite run after the last test file was added, Vitest reported
`Test Files 1 failed | 31 passed (32)` / `Tests 1 failed | 1025 passed (1026)`. **The failing test
name was not captured.** Ten subsequent full runs — six in file order, four with
`--sequence.shuffle` — were clean at 1026/1026.

The flake was not reproduced and so is **not** claimed to be fixed. The most likely source is
pre-existing: `src/lib/desk/routing.test.ts` reads the real clock at lines 275, 283 and 306, which
pre-date A4. One further real-clock read (line 278) was added by this phase in the same style as
the surrounding file. Making that file deterministic is a change to test infrastructure outside
A4's scope (§12: do not modify unrelated behaviour) and was left alone.

### Existing security assertions

Four pre-A4 tests failed against the new routing, all of them encoding the superseded premise
"the proposal lands on `selectedAccountId` or nowhere". **None was deleted or weakened.** Each was
rewritten to assert the property it was protecting, in a form that is stronger because it no
longer depends on the selection mechanism that A4 removes:

- *"does not quietly trade a different account"* → an account the operator never assigned is
  never traded, however eligible and running it is; plus a new test that an ineligible assigned
  account is refused **on its own line** in `record.accounts` while a sibling's acceptance opens
  nothing on it.
- *"refuses when the selected account is not assigned, with no fallback"* → the same desk routes
  to the assigned account whichever account is selected, and the verdict is identical either way;
  plus a new test that an unassigned account never receives a position.
- *"the engine cannot choose a different account by changing proposal fields"* → sending the
  proposal with and without a bogus `accountId` produces **identical** outcomes and identical
  per-account results. A field the desk does not read cannot be a lever. This is a direct proof
  where the old one was indirect.
- *"opens nothing when the desk has no strategy selected"* → replaced with the real
  nothing-to-trade condition (an account assigned to no strategy), plus a new test for A4 §11's
  *"UI selection changes do not redirect background execution"*.

---

## 12. Implementation quality (§12)

Existing architecture and naming preserved; no broad rewrites. Pure migration (`migrate.ts`) and
account-state resolution (`loops.ts`, `account-routing.ts`) are separate from Durable Object I/O
(`schema.ts`, `bot.ts`). External I/O stays outside the gate. Persisted data is validated at the
boundary, and malformed or unknown persisted state is treated as unsafe for new entries while
existing positions continue to be managed.

No security assertion was weakened, deleted or rewritten to make a test pass — see §11 above.

**No new dependencies were added.**

One design change worth recording: a legacy route carries `config: null` rather than a
configuration derived from its parent strategy. Deriving one would be inventing the very thing
Master 04E §3.4 forbids inventing, and it also removed a crash (`strategy.sessions is not
iterable`) that the derivation introduced.

---

## 13. Deviations and judgement calls

1. **`accountLoops` is optional (`accountLoops?`)**, not the non-optional form in §3's code
   block. This follows the `engine?` / `assignments?` precedent that Master 04B §13.2 itself
   specifies, and the accessors in `loops.ts` supply the "carefully defined migration/defaulting
   boundary" §3 asks for. It is also what makes the fail-closed behaviour of an unmigrated desk
   fall out of the type rather than depend on a flag.
2. **Backup ordering** — see §8 above. The brief contains two requirements that cannot both be
   met literally; verification-before-commit was chosen and the stronger safety property is
   preserved.
3. **`migrate` is called from `fetch`/`alarm`, not from `load()`**, because `load()` is called
   from inside two different critical sections and the gate is never nested.
4. **A new journal event type** (`strategy.assignment-unverified`) rather than reusing a
   compliance type.
5. **Position-id suffixing** — the one proposal-path change, justified in §9.
6. **`ProposalRecord.accounts?` added rather than `outcome` replaced**, to keep the Python
   engine's wire contract intact.

---

## 14. What remains open

1. The six A3 fingerprinted fields reach the simulator but are not acted on (§10 above).
2. No Durable Object integration test exists; the boundary tests' limits are stated in §11.
3. Optimistic UI replay still cannot fingerprint (A3 §15.3) — unchanged.
4. `deskDataOf` omits `engine` (A3 §15.5) — pre-existing, left as found.
5. The duplicate-configuration rule is provider-wide, not program-wide (A3 §15.6) — unchanged.
6. The one unreproduced flaky run (§11).
7. The evidence-store mutability question remains held for architectural review by the operator's
   own decision; A4 §10 forbids touching it.

---

## 15. Change summary

Source and tests, excluding this report: 26 files — 12 new, 14 modified. **4,486 lines added,
210 deleted** (`git diff --numstat`).

New: `loops.ts`, `migrate.ts`, `backup.ts`, `schema.ts`, `account-routing.ts`,
`strategy/verify.ts`, `a4-fixtures.ts`, and five test suites.

Modified: `bot.ts`, `reduce.ts`, `engine.ts`, `desk/types.ts`, `engine/types.ts`, `types.ts`,
`sim/admit.ts`, `sim/signals.ts`, `journal/page.tsx`, and five existing test files.

---

## 16. Completion (§14)

Committed and pushed to `feature/python-engine-foundation` only. `main` is untouched at
`9c10f729666a0f50688585b1b0dafae23582196d`. The working tree is clean.

**Not deployed. No production migration was run. No production desk, account, assignment or
eligibility record was modified. No broker was connected and no order was submitted.**

Stopping after A4 for review. A5, A6 and A7 have not been started.
