# Master 04E — Phase A3: strategy assignments and configuration fingerprints

Paper-trading-only throughout. No order was placed, no broker was connected, no
credential was handled, no migration was run, and nothing was deployed.

---

## 1. Verified starting state

Checked before any edit, per §2:

| Condition | Required | Found |
|---|---|---|
| Repository | `Ewe-Nam/et-scalp` | `https://github.com/Ewe-Nam/et-scalp.git` ✓ |
| Branch | `feature/python-engine-foundation` | same ✓ |
| HEAD | `a56efcc9d1aa56c8fcec934cf47e8ff03bba6877` | same ✓ |
| `main` | `9c10f729666a0f50688585b1b0dafae23582196d` | same ✓ |
| Working tree | clean | clean ✓ |

All five matched exactly. No reset, rebase, cherry-pick or discard was needed or
performed.

**One filename discrepancy, located rather than replaced.** §2 names
`MASTER-04C.1-ELIGIBILITY-RESTRICTION-SEMANTICS-REPORT.md`. The existing report
is `docs/MASTER-04C.1-ELIGIBILITY-AND-RISK-VALIDATION-REPORT.md`. That file was
read; no replacement was invented.

## 2. Final state

- Branch: `feature/python-engine-foundation`
- Final commit: **see §14** (recorded after the commit, from `git rev-parse`)
- `main`: untouched at `9c10f729666a0f50688585b1b0dafae23582196d`
- Working tree: clean after the commit

## 3. Files changed

From `git diff --cached --numstat`. Not estimated.

| File | + | − |
|---|---:|---:|
| `src/lib/strategy/assignment.ts` (new) | 347 | 0 |
| `src/lib/strategy/assignments-view.ts` (new) | 234 | 0 |
| `src/lib/strategy/assignment.test.ts` (new) | 665 | 0 |
| `src/components/workspace/StrategyWorkspace.tsx` | 171 | 15 |
| `src/lib/desk/reduce.ts` | 114 | 0 |
| `src/lib/store/useDesk.ts` | 57 | 0 |
| `src/lib/desk/types.ts` | 44 | 0 |
| `src/lib/desk/bot.ts` | 28 | 2 |
| **Total** | **1660** | **17** |

No file outside this list was modified. `admit.ts`, `metrics.ts`, `ledger.ts`,
`src/lib/compliance/`, `src/lib/exness/` and `drizzle/` were not touched —
verified by filtering the staged file list.

One incident worth recording: an attempt to run `npx next lint` opened an
interactive ESLint setup prompt which reformatted `tsconfig.json` before being
cancelled. That change was unrelated to A3 and was reverted
(`git checkout -- tsconfig.json`); it is not in the commit. The project has no
ESLint configuration and none was added.

## 4. The assignment model

`StrategyAssignment` in `src/lib/strategy/assignment.ts`:

```ts
interface StrategyAssignment {
  id: string;                  // stable, unique
  strategyId: string;
  accountId: string;
  config: StrategyAssignmentConfig;   // its own parameters, deep-copied
  configFingerprint: string;          // "<version>:<sha-256 hex>"
  enabled: boolean;
  compliance: AssignmentComplianceState;
  createdAt: string;
  updatedAt: string;
}
```

`DeskData.assignments?: StrategyAssignment[]` is **optional**, exactly as
`engine?` already is. That is what makes A3 additive: a desk stored before this
phase simply has no such field, and nothing about its behaviour changes.

## 5. Inherited vs assignment-specific fields

`StrategyProfile` was inspected in full. Every field was classified:

**Stored independently in the assignment's `config` (12 fields):**
`kind`, `symbols`, `direction`, `timeframe`, `sessions`, `customWindow`,
`trendFilter`, `volatilityFilter`, `spreadLimitPoints`, `cooldownSeconds`,
`newsBlackout`, `entrySensitivity`.

**Inherited as defaults only** — copied from the parent strategy when the
assignment is created (`configFromStrategy`), and thereafter independent. There
is no live pointer back to the strategy.

**Not in the assignment config at all (5 fields):**

| Field | Why |
|---|---|
| `id`, `name` | Identity and display, not configuration |
| `preset` | A template label. Two assignments with identical parameters and different presets *are* the same configuration |
| `accountIds` | That is the assignment, not its configuration |
| `updatedAt` | Volatile metadata |

Six of the twelve included fields — `sessions`, `timeframe`, `customWindow`,
`trendFilter`, `volatilityFilter`, `newsBlackout` — are **not currently read by
the simulated execution loop** (confirmed by grepping `src/lib/sim/`,
`reduce.ts` and `engine.ts`). They are included deliberately. A fingerprint that
ignored them would report two visibly different configurations as identical,
which is precisely the misleading fingerprint §3.2.6 forbids.

**No shared references.** `configFromStrategy` and `cloneConfig` copy `symbols`,
`sessions` and `customWindow` into fresh objects, and the reducer deep-copies on
every write. Tested directly with `not.toBe` identity assertions.

## 6. Fingerprint algorithm

**Version:** `a3.1`, carried as a prefix: `a3.1:<64 hex chars>`.

Prefixed rather than stored alongside, so an old fingerprint can never be
silently compared against a new algorithm — the strings differ before the hashes
are reached. The version is also inside the hashed form.

**Canonicalization** (`canonicalizeConfig`), producing the exact string hashed:

1. Reject anything that is not an object.
2. Reject unknown fields by name.
3. Validate each field: `kind`/`direction`/`timeframe`/`sessions` against their
   literal sets; `symbols` as non-empty strings; the three flags as booleans;
   `customWindow` as `{enabled, start, end}` with `HH:mm` times;
   `spreadLimitPoints` ≥ 0, `cooldownSeconds` ≥ 0, `entrySensitivity` in 1–10;
   all numbers finite.
4. Normalise `-0` to `0`.
5. Sort and de-duplicate `symbols` and `sessions` — **documented set
   semantics**: order is how the operator ticked boxes, not a difference in
   configuration.
6. Serialise as a JSON array of `[key, value]` pairs **in a fixed order**, not
   `JSON.stringify(config)`, because that preserves insertion order and two
   structurally identical configurations built in different orders must not hash
   differently. Same reasoning and same remedy as the proposal fingerprint in
   `src/lib/desk/ledger.ts`.
7. On any failure, return the issues — **no fingerprint is produced**. A
   fingerprint over a malformed configuration would be a stable, confident
   answer about something nobody can act on.

**Hash:** `crypto.subtle.digest("SHA-256", ...)`, hex-encoded.

**No dependency was added.** `crypto.subtle` is the cryptographic hash the
runtime provides, in both workerd and Node. It is asynchronous, and there is no
synchronous cryptographic hash common to both; adding a package to avoid an
`await` would be a poor trade. The repository already does exactly this in
`ledger.ts:89`.

**Consequence, and how it was handled.** Reducers are synchronous. The
fingerprint is therefore computed at the **Durable Object boundary**
(`bot.ts`, before `mutateDesk`'s synchronous callback) and handed to the reducer
through `CommandContext.assignmentFingerprint` — the same pattern Master 04C.3
used for `operatorId`. Fingerprints are keyed by command position, not by
assignment id, so two writes to the same id in one batch each get their own.

This also satisfies "never trust a client-supplied fingerprint" structurally
rather than by policy: the command type permits a `configFingerprint`, and the
reducer **discards it and stores the server's**. Tested.

**Validation on use.** `verifyFingerprint(config, stored)` returns `valid`,
`mismatch`, `version` or `malformed`. The three failure modes are kept apart
because they mean different things — a version mismatch is an upgrade, a hash
mismatch is an edit nobody recorded.

## 7. Legacy `accountIds` preservation

No migration, no shape change, no migration-on-load.

`derivedAccountIds(strategy, assignments)` has two branches, chosen by whether
the strategy has assignments **at all** — never a merge of the two, which would
let a disabled assignment be resurrected by the legacy list it replaced:

- **No assignments** → the stored `accountIds`, returned verbatim. A legacy
  strategy behaves exactly as it did before A3.
- **Any assignments** → the accounts of the *usable* ones, plus any legacy
  account the operator has not converted yet. Converting one account does not
  silently unassign the others.

Legacy accounts are surfaced through `LegacyAssignmentView`, which is
deliberately **not** a `StrategyAssignment`: it has no id, no config and no
fingerprint, because it has none of those things. Manufacturing them would claim
the operator configured something they did not. The UI labels them "legacy" and
the operator converts one by re-ticking the account.

**One real bug was found and fixed while testing this.** Removing the *last*
assignment of a strategy dropped it back into the legacy branch, which reads the
stored `accountIds` verbatim — and that list had already been updated to include
the account. The account the operator had just unassigned reappeared.
`removeAssignment` now writes the removal through the compatibility list as
well. Covered by a test that failed before the fix.

## 8. How derived `accountIds` is computed

`withAssignments()` in `reduce.ts` runs after every assignment command and does
two things in one step, because they must move together:

1. `applyDuplicateBlocks(...)` — recompute same-provider duplicate blocks first,
   so a newly-blocked assignment drops out of the derived view immediately
   rather than one command later.
2. `withDerivedAccountIds(...)` — refresh `accountIds` on every strategy.

An assignment is **usable** only when `enabled && compliance.blocks.length === 0`.
Disabled, malformed, or duplicate-blocked assignments are excluded. This is the
fail-closed link into admission: an invalid assignment does not reach the entry
path at all, because the account never enters the list the entry path reads.

## 9. Duplicate same-provider fingerprint detection

`duplicateFingerprints(assignments, accounts, providers)` groups **enabled**
assignments by `(providerId, configFingerprint)` and returns groups of size > 1.

- **Same provider, not same account.** The restriction is about running one
  configuration across a provider's accounts.
- **Different providers are not flagged.** Two accounts at different providers
  sharing a fingerprint is not this rule's business.
- **Read from policy, not hardcoded.** `requiresDistinctConfigs()` looks for a
  `strategy-identity-required` restriction with `appliesWhileUnverified` on the
  provider. FundedNext is the case this exists for. No new provider permission
  was invented.
- **Accounts with no provider declared are skipped here** — they are refused by
  `providerPermits()` long before this matters, and flagging them twice would
  say the wrong thing about why.

**Blocks are re-evaluated when the inputs change, not only on assignment
writes.** An automated security review of the first commit flagged a fail-open
state drift here, and it was correct. `upsertAccount` can change an account's
`providerId`, so two identical assignments on accounts at *different* providers
— correctly unflagged — became a same-provider duplicate the moment one account
moved, with no block raised and both accounts still in the derived view. The
block would not have appeared until the next assignment write, which may never
come. `upsertAccount` and `removeAccount` now recompute through the same
`withAssignments` path. `removeAccount` additionally drops assignments for the
deleted account and strips it from the compatibility list, since a dangling
assignment is a stale pointer rather than a configuration. Three tests cover
this; two of them failed before the fix.

`applyDuplicateBlocks` stamps `duplicate-config` onto each member and clears it
when configurations diverge. It touches **only** that block; a block raised for
another reason is left exactly as it was, because this function has nothing to
say about those and recomputing them from here would quietly clear a fault it
never checked. Tested.

## 10. Assignment compliance vs provider and account eligibility

`AssignmentComplianceState` is **narrowing only, by shape**:

```ts
interface AssignmentComplianceState {
  blocks: AssignmentBlock[];   // empty means "nothing to say"
  evaluatedAt: string;
}
```

There is deliberately **no "permitted" value**. The only states are "nothing to
say" and "blocked", so there is no shape in which this could widen a provider's
answer, override a restriction, turn an ineligible account eligible, convert an
acknowledgement into verified evidence, or stand in for account-bound
`RestrictionEvidence`.

`automationPermitted()` and `providerPermits()` are untouched and remain the
sole authority on whether an account may be automated. A3 adds a second gate
that can only subtract. A test asserts the derived account set after applying
blocks is always a subset of the set before.

FundedNext's disputed restrictions remain restrictive, XM remains manual-only,
and Exness transport restrictions are unchanged — all three asserted against the
real `SEED_PROVIDERS`, which was not modified.

**A matching fingerprint is not proof of permission.** It is evidence that two
configurations differ, and nothing else. This is stated in the module header, in
the UI copy, and here.

## 11. No multi-account execution was introduced

Confirmed. A3 adds configuration and a derived view; it does not touch the
execution path.

- `src/lib/sim/admit.ts` — **not modified**.
- Proposal handling, the ledger, idempotency keys and replay semantics —
  **not modified**.
- The Durable Object scheduling model — **not modified**. The only `bot.ts`
  change is computing fingerprints before the existing `mutateDesk` call.
- No proposal fan-out. One account per step, unchanged.

Assignments are **not consulted inside the synchronous admission loop at all**.
The derived `accountIds` continues to feed admission exactly as before, so the
existing one-account-per-step behaviour is preserved by construction rather than
by care.

No conflict with the existing architecture emerged, and no A4 work was needed as
a workaround.

## 12. Proposal account selection and A2 controls intact

The nine §4 properties were re-checked:

1. The engine proposal still carries no unrestricted `accountId` — the proposal
   path was not modified.
2. The engine still cannot choose or redirect the destination account.
3. Authorisation is resolved server-side; the fingerprint is computed server-side.
4. Provider policy and account eligibility remain mandatory — `admit.ts`
   untouched, and tested: an assignment to an account with no eligibility record
   still produces zero entries.
5. Invalid configuration or fingerprint fails closed — the reducer refuses the
   write when the server computed no fingerprint, and a blocked assignment is
   excluded from the derived view.
6. An assignment cannot widen permission (§10).
7. No silent fallback — an assignment to `acc-1` never puts `acc-2` in the
   derived list. Tested.
8. Existing position management unchanged.
9. Existing risk and admission checks in force — 837 pre-existing tests still
   pass unmodified.

The duplicate-block drift found by the post-commit security review (§9) was a
real fail-open and is fixed in the follow-up commit.

## 13. Tests

**No existing assertion was weakened, deleted or rewritten.** The 837 tests that
existed at the starting commit all still pass, unchanged.

New file `src/lib/strategy/assignment.test.ts` — **40 tests**: fingerprints (8),
the assignment model (9), `accountIds` compatibility (7), same-provider
duplicates (8), block re-evaluation on account change (3), the A3/A2 boundary
(3), plus 2 shared checks.

### Exact commands and results

| Command | Result | Exit |
|---|---|---|
| `npx vitest run src/lib/strategy/assignment.test.ts` | **40 passed**, 0 failed, 0 skipped | 0 |
| `npx vitest run` | **877 passed**, 27 files, 0 failed, 0 skipped | 0 |
| `engine/.venv/Scripts/python.exe -m pytest -q` | **526 passed** | 0 |
| `npx tsc --noEmit` | no output | 0 |
| `npm run build` | `Build complete.` | 0 |

Before A3: 837 tests in 26 files. After: 877 in 27. Delta +40, matching the new
file exactly — no existing test was removed.

### Mutation check

Tests are only worth what they catch, so two deliberate faults were introduced:

1. `canonicalizeConfig` stopped sorting the set-valued arrays.
2. `assignmentUsable` ignored compliance blocks.

Result: **3 of 37 failed**. Both were reverted from backups and the suite
returned to passing. A third mutation — removing the `upsertAccount`
recomputation added for the security finding — failed 1 of 40 and was likewise
reverted.

The `removeAssignment` bug in §7 was found this way too — by a test, before the
code was trusted.

**These are local tests. Nothing was deployed and no deployed behaviour was
verified.** There is no Workers test pool in this project
(`@cloudflare/vitest-pool-workers` is not installed), so the Durable Object
fingerprinting path in `bot.ts` is **not** covered by an integration test — see
§15.

## 14. Commit

Implementation and this report were committed together on
`feature/python-engine-foundation` and pushed. `main` was not modified.

- Final commit: `afff2a358360020953551f4e159287e96ad3341e`
- Working tree after commit: clean

## 15. Limitations, unresolved questions, deferred work

1. **The Durable Object fingerprinting path is untested by integration.** The
   `bot.ts` code that computes fingerprints before `mutateDesk` has no test,
   because there is no Workers test pool in this project. The logic it calls is
   fully tested as pure functions, and the reducer's fail-closed refusal is
   tested, but the wiring between them is verified by reading, not by running.
   This is the same gap recorded in Master 04D.1.

2. **The optimistic UI replay cannot fingerprint.** A browser click on an
   assignment edit does not change local state; the change lands when the server
   answers. The UI shows "fingerprint pending" rather than a value the browser
   guessed. This is correct but is a visible latency the operator will notice.

3. **Stored fingerprints are not yet re-verified on load.** `verifyFingerprint`
   exists and is tested, but the Durable Object does not currently run it over
   every assignment at load time. A tampered stored fingerprint would therefore
   be detected on the next write, not on the next read. Closing this needs a
   load-time async pass, which touches the DO's startup path — deliberately not
   done in A3, and flagged for A4 where that path is already being changed.

4. **Six configuration fields are not read by the execution loop.** `sessions`,
   `timeframe`, `customWindow`, `trendFilter`, `volatilityFilter` and
   `newsBlackout` are fingerprinted but not yet acted on by the simulator. They
   are in the fingerprint for the reason given in §5, but an operator could
   reasonably expect changing them to change behaviour, and today it does not.

5. **`deskDataOf` in `useDesk.ts` still omits `engine`.** Pre-existing, not
   introduced here; `assignments` was added alongside it. Left as found.

6. **The duplicate rule is provider-wide, not program-wide.** If a provider's
   terms distinguish between programs or phases, this does not model that. No
   evidence was found that they do, and inventing the distinction would be
   exactly the kind of invented permission §3.3 forbids.

## 16. Explicit confirmations

- **No migration** was written, run, or implied. No `schemaVersion`, no
  migration-on-load, no shape change. `DeskData.assignments` is optional.
- **No deployment.** Nothing was pushed to Cloudflare. No production acceptance
  test was run.
- **No production desk, account or eligibility record was modified.**
- **No broker connection** of any kind. No MT5, no Exness REST, no XM, no
  FundedNext connectivity.
- **No credential was handled, requested, stored or logged.** No password, no
  token, no account number appears in the code, the tests or this report.
- **No live order, and no live execution path**, was created. ET Scalp remains
  paper-trading-only.
- **No account identifier belonging to a real operator** appears in this report
  or in any committed file.
- **A3 is complete and stops here.** A4 was not begun.
