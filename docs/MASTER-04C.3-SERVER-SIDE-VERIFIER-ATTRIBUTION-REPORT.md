# Master 04C.3 — Server-side verifier attribution and evidence audit integrity

**Branch:** `feature/python-engine-foundation`
**Protected baseline:** `main` at `9c10f72` — unchanged.
**Commit:** `819a11b` — *fix(compliance): let the server, not the client, name the verifier*
**Scope:** a narrow security correction. Phase A2 was not begun. Eligibility was not wired into the trading loop.

| Requirement | Status |
|---|---|
| §3 — server-side verifier stamping | **Fully implemented** |
| §4 — timestamp semantics | **Fully implemented** |
| §5 — evidence audit integrity | **Partially implemented** — lifecycle independently recorded; deletion *not* prevented. See §5 below. |
| §6 — required tests | **Fully implemented** |

---

## 1. Starting state, and one discrepancy

The brief names `1f64c68` as the starting commit. The actual HEAD was **`20a0289`**.

That is not a divergence: `1f64c68` is an ancestor, and the single commit between them is
`20a0289 docs(master-04c.2): record the final commit ids`, which touches one file —
`docs/MASTER-04C.2-PROVIDER-BOUND-EVIDENCE-REPORT.md`. It was the stamp recording 04C.2's own
commit ids, written after the report was first committed. No code differs between the brief's
stated start and the real one. Recorded here rather than glossed over.

Verified before editing:

```
branch:      feature/python-engine-foundation
HEAD:        20a0289a9be49dcfea590d35cfca94fc52ada068
main:        9c10f72
divergence:  0  0   (origin/feature/python-engine-foundation...HEAD)
working tree: clean
```

## 2. What the audit found

The brief says not to trust 04C.2's architectural description. The code was re-read. The
description held, with two findings that changed the design.

**The authenticated identity is real and server-side.** `src/app/api/desk/route.ts` resolves
`session.user.id` through the existing `better-auth` layer and names the Durable Object by it.
No redesign was needed, and §5.6 of 04C.2 — "stop for architectural approval" — did not apply.

**But the desk id could not be used as the operator.** The desk id equals the operator's user
id, which makes it tempting to read identity from `this.deskId` inside the Durable Object. That
would have been wrong. `src/app/api/engine/poll/route.ts` also fetches the same Durable Object
with `?desk=<id>`, to record the engine's check-in. Had identity been derived from the desk id,
an engine poll would have been indistinguishable from the operator. It cannot sign evidence, and
now structurally cannot.

**The journal is insert-only.** `appendJournal` in `src/lib/desk/bot.ts` only ever `INSERT`s into
the D1 table `desk_journal`. There is no `DELETE`, `DROP` or `TRUNCATE` against that table
anywhere in `src/`. `readJournal` caps what it *displays* at 400 rows; the rows themselves
persist. `resetDesk` reseeds `DeskData` and does not touch the journal. This is what made a real
audit trail possible without a schema change — see §5.

## 3. Server-side verifier stamping

A third argument was added to the reducer:

```ts
export interface CommandContext {
  operatorId: string | null;
  now: number;
}

export function applyCommand(data: DeskData, command: DeskCommand, ctx: CommandContext): CommandResult
```

`ctx` is supplied by the caller, never parsed from a command. Three callers exist, and the
difference between them is the whole mechanism:

| Caller | `operatorId` | Can record evidence |
|---|---|---|
| `src/app/api/desk/route.ts` → Durable Object | `session.user.id` | yes |
| `src/app/api/engine/poll/route.ts` → Durable Object | not set → `null` | no |
| `src/lib/store/useDesk.ts` (browser, optimistic) | `null` | no |

The route sends the identity in the body it constructs:

```ts
body: JSON.stringify({ commands, operatorId: userId }),
```

The body is built fresh. Only `commands` is read from what the client sent, and it is not spread,
so a client-supplied `operatorId` cannot survive into it. A Durable Object is not addressable
from outside the Worker, so the Durable Object may trust what its own route wrote.

**Policy, as implemented and tested:**

- `verifiedBy` is **overwritten** with the authenticated operator on every stored record.
- A submitted `verifiedBy` naming **anyone else** causes the entire `upsertAccount` to be
  **refused** — the brief's stated preference, rejection over silent correction. An operator who
  believes they are recording a colleague's verification is told no, rather than having their
  meaning quietly changed into a claim about themselves.
- A missing authenticated identity **fails closed**: the write is refused, not stored
  unattributed.
- Refusal is whole-command. A partially applied account whose evidence silently differs from what
  the operator just submitted would be worse than no write at all.

Provider, account and broker-account bindings from 04C.2 are untouched. The server fills in *who
verified*; it never alters *what was verified about*. Evidence still cannot be transferred
between accounts or providers. XM, FundedNext and Exness restrictions are unchanged —
`src/lib/compliance/providers.ts` was not modified.

No new endpoint was added. No unauthenticated path to approving eligibility exists.

## 4. Timestamp semantics

| Field | Who sets it | Behaviour |
|---|---|---|
| `verifiedAt` | the operator | **Never replaced.** Preserved exactly as submitted. |
| `recordedAt` | the server | Generated from `ctx.now`. A client-supplied value is overwritten. |
| `invalidatedAt` | the server | Stamped when a record is newly withdrawn. |

`verifiedAt` is deliberately left alone. It is the operator's claim about a real-world act — a
check made against the provider — that the server did not witness. Overwriting it with the
current time would manufacture evidence of a check that may never have happened. The 04C.2
validation that rejects a *future* `verifiedAt` still runs.

`recordedAt` is preserved when a record is resubmitted unchanged, and restamped only when the
claim itself changes (`evidenceRef`, `verifiedAt` or `expiresAt`). Without that, renaming an
account would restate when its evidence was accepted.

**Limitation, stated plainly:** an operator can still *backdate* `verifiedAt` within the
permitted range. The server can prove when it accepted a record; it cannot prove when a human
looked at a provider's portal. No change at this layer can close that, and none is claimed to.

## 5. Evidence audit integrity — partially implemented

This is the part the brief anticipated might not fit, and it does not fit completely.

**What was achieved.** Every evidence lifecycle transition now writes a journal event to D1,
which is insert-only:

- `compliance.evidence-recorded` — a new record, with the operator and the server's recording time
- `compliance.evidence-replaced` — with `supersedes` set to the prior `evidenceRef`
- `compliance.evidence-invalidated` — withdrawal, and also removal from the account record
- `compliance.evidence-rejected` — a write the server would not attribute

`supersedes` is preserved when the client sets it and derived server-side when it does not.
Invalidation records both who and when.

**What was not achieved, and why.** The only write path for evidence is `upsertAccount`, which
replaces a whole `BrokerAccount`. A later `upsertAccount` can simply omit an evidence record, and
nothing in this layer can stop it. Preventing that needs either a per-record command surface or a
separate evidence table — a data-model change, which §7 directs me to report rather than
undertake.

So, precisely:

> **Deletion and replacement of evidence in `DeskData` are not prevented. They are independently
> recorded.** The journal row survives in D1 after the `DeskData` record is gone.

This is the "independently recorded" branch of §5.6, not the "prevented" branch. **This build does
not have an append-only evidence store, and this report does not claim one.** The current state of
an account's evidence lives in a mutable blob; the history of what happened to it lives in an
insert-only table. Reconstructing the history means reading the journal, not the account.

**What a full fix would require** — flagged for architectural review, not attempted:

1. A dedicated evidence table in D1, keyed by `(accountId, restrictionKey, evidenceRef)`, with no
   `UPDATE` or `DELETE` grant; or
2. Narrow commands (`recordEvidence`, `invalidateEvidence`) replacing whole-account writes for
   this field, so omission is not expressible.

Either is a migration. Neither belongs in a narrow security correction.

No audit record was fabricated to satisfy a test. The refusal tests assert that the desk is
returned **unchanged** (`expect(refused.data).toBe(first.data)`), which is identity, not
equality — a refused write cannot quietly produce a new state object.

## 6. Tests

New file `src/lib/desk/evidence-attribution.test.ts` — **26 tests**, in four groups matching §6:

- **Attribution (7):** stamping from the authenticated operator; stamping over a blank value;
  accepting an agreeing value; rejecting a contradictory one; failing closed with no operator;
  *not* breaking ordinary writes that carry no evidence (the engine check-in path); identity
  bindings left intact.
- **Timestamps (5):** `recordedAt` server-generated; a client value overwritten; `verifiedAt`
  untouched; `recordedAt` preserved across an unrelated edit; restamped when the claim changes.
- **Audit integrity (5):** recording, replacement with `supersedes`, withdrawal stamped and
  journalled, removal journalled, and a refused write leaving the desk byte-identical.
- **Regression (6) + gate integration (3):** accounts without eligibility unchanged; eligibility
  without evidence unchanged; update-not-duplicate; other accounts untouched by a refusal;
  automation *not* enabled as a side effect; mode still `Paper`. The gate tests confirm the
  stamped record now satisfies `unresolvedRestrictions()` for its own operator, still refuses a
  different reader, and still refuses a withdrawn record.

**The tests were checked for bite.** `verifiedBy: operatorId` was temporarily mutated to
`verifiedBy: record.verifiedBy` — trusting the client. Two tests failed; the implementation was
restored and all 26 passed again. A suite that passes against the defect it exists to catch is
worth nothing, and this one does not.

### Verification — actually executed, exit codes as reported

| Check | Result | Exit |
|---|---|---|
| `npx tsc --noEmit` | no output | **0** |
| `npx vitest run` | **777 passed**, 24 files, 0 failed, 0 skipped | **0** |
| `npx vitest run src/lib/desk` | 229 passed (before the new file) | 0 |
| `npx vitest run src/lib/desk/evidence-attribution.test.ts` | **26 passed** | 0 |
| `pytest -q` (engine) | **509 passed** in 3.52s | **0** |
| `npm run build` | `Build complete.` | **0** |

TypeScript totals moved 751 → 777 (+26, all new). Python is unchanged at 509; nothing in this
change touches the engine. No test was removed, skipped, weakened or rewritten to pass.

## 7. Scope

**Modified, all within §7's permitted list:**
`src/app/api/desk/route.ts`, `src/lib/desk/bot.ts`, `src/lib/desk/reduce.ts`,
`src/lib/desk/types.ts`, `src/lib/types.ts`, `src/lib/desk/reduce.test.ts`,
`src/lib/desk/engine.test.ts`, and the new test and this report.

**Two files outside that list were changed. Both are mechanical consequences of the signature
change, and both are declared here rather than buried in the diff:**

1. `src/lib/store/useDesk.ts` — one call site. The browser runs the same reducer optimistically;
   it would not compile without the third argument. It passes `operatorId: null`, so the browser
   previews ordinary commands and declines to preview an evidence write. Correct by design: the
   client cannot stamp, and the authoritative snapshot carries the stamped record.
2. `src/app/(desk)/journal/page.tsx` — the event-label map is `Record<JournalEventType, string>`,
   which is exhaustive. Adding four event types made it a type error until the four labels were
   added. They were also added to the compliance filter list, since they are compliance events.

Neither changes trading, risk, provider-policy or broker code.

**Confirmed untouched:** `admit.ts`, `signals.ts`, `metrics.ts`,
`src/lib/compliance/providers.ts`, `src/lib/mock/seed.ts`, and all migrations.

**Not done, per §7 and §10:** eligibility was not wired into trading decisions or the proposal
admission path; Phase A2 was not begun; no account was enabled, seeded or pre-approved; no
provider policy or risk limit changed; no broker credentials, MT5 or Exness execution added; no
orders placed or simulated; no new unauthenticated endpoint; nothing deployed; `main` untouched;
no history rewritten.

## 8. Security review

- The operator identity originates from the session and nowhere else. It is not read from a
  request body, query parameter, header, or command field.
- The engine cannot record evidence. It can say it saw the desk; it cannot say an operator
  verified anything.
- The browser cannot record evidence. Its optimistic replay is unattributed by construction.
- Failure is closed throughout: no operator means no write.
- No secret, token, password or credential appears in this change, in the journal payloads, or in
  this report. Journal details carry the restriction key, provider id, broker account id and
  evidence reference — operator-supplied compliance references, not credentials.
- Paper trading only. Nothing here moves closer to live execution.

## 9. What this does not claim

- It does not claim an append-only audit trail. Evidence in `DeskData` can still be overwritten or
  dropped; only the journal record of it survives. §5 states the exact limitation.
- It does not claim to know when an operator actually checked a provider's terms. It knows when
  the server accepted their statement about it.
- It does not claim any account is eligible, compliant, or approved. No account was approved.
- It is not legal, regulatory, broker or prop-firm compliance advice.

## 10. Open decision

The evidence store's mutability is the one thing in 04C.3 that could not be closed within scope.
It needs an architectural decision — a dedicated insert-only evidence table, or narrow
per-record commands — before anyone should describe this system's evidence as tamper-evident
rather than tamper-recorded.

**Decision, 2026-12-21: held for architectural review.** The operator was offered the choice
between holding and closing it now, and chose to hold. So the limitation in §5 stands
deliberately, not by oversight, and is not to be closed without approval — whichever of the two
routes is eventually taken is an architectural call, not an implementation detail to be settled
inside a later brief's scope.

Until then, the honest description of this system's evidence is **tamper-recorded**: a change is
always written to the journal, and never silently prevented. Nothing downstream should describe
it as tamper-evident, append-only, or immutable.

Stopping here, as §10 directs.
