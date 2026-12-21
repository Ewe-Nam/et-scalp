# Master 04D.1 — session-bound desk owner establishment

**Status: implemented, tested locally, NOT deployed.**

Paper-trading-only is unchanged. Nothing here places a broker order, connects
to a broker, or stores a credential.

---

> **Amended 2026-12-21 (Master 04D.1.1).** This report originally described
> all three `/api/engine/*` routes as engine-token authenticated. That was
> wrong: `/api/engine/status` is guarded by the operator's own session and is
> read-only. The security behaviour was correct and is unchanged — status
> never established ownership — but the classification was not. §2 and §4 are
> corrected, and the comments in `identity.ts` and `bot.ts` and the
> route-wiring tests were corrected with it.

## 1. Starting state

| | |
|---|---|
| Branch | `feature/python-engine-foundation` |
| Starting HEAD | `6ac5bb25d5935c7e5e80b3e2c6f09f8fdad9c229` |
| Protected baseline | `main` at `9c10f72`, untouched |
| Final commit | `5b2f1c4570825e268b2eacd9400a7a1fcaf7d354` |
| Working tree at start | clean |

HEAD matched the hash in the brief exactly. No reconciliation was needed.

---

## 2. The defect

Master 04D made the desk's **stored owner** the operator identity for every
eligibility decision. That part was right. What it did not constrain was who
could *write* that owner.

`src/lib/desk/bot.ts` recorded it on first contact, from the URL:

```ts
const deskId = new URL(request.url).searchParams.get("desk");
if (!deskId) return new Response("desk id required", { status: 400 });
if ((await this.owner()) === null) {
  this.deskId = deskId;
  await this.ctx.storage.put("deskId", deskId);
}
```

Four Worker routes reach that same Durable Object with `?desk=`:

| Route | Authenticated by | May establish ownership |
|---|---|---|
| `src/app/api/desk/route.ts` | the operator's **live session** | **Yes — the one designated route** |
| `src/app/api/engine/poll/route.ts` | engine token + desk grant | No |
| `src/app/api/engine/proposal/route.ts` | engine token + desk grant | No |
| `src/app/api/engine/status/route.ts` | the operator's **live session**, read-only | No, deliberately |

Only **poll and proposal** use engine-token authentication. `/api/engine/status`
is guarded by the operator's own session — its own docstring says so: *"Guarded
by the operator's existing session, not by the agent token"* — and it derives
its desk from `session.user.id`. It is a `GET` with no `POST` handler.

That makes status the interesting case. It holds a genuine operator session,
so it *could* assert an owner correctly. It deliberately does not. Owner
establishment belongs to **one designated route**, not to every route that
happens to hold a session: one writer is a boundary that can be read off the
code in a single place, four writers is a rule somebody has to remember. So
status does not send the owner context, and a status read on an unowned desk
leaves it unowned — the desk stays unowned, and no automated entry becomes
possible merely because the operator looked at the engine status page.

So on a desk whose Durable Object had never been touched, the **first request
of any kind would establish that desk's owner** — including an engine poll,
which has no operator behind it at all. The value written would be the
granted desk id, so in practice it would be the right user — but the
provenance was wrong, and provenance is the entire basis on which Master 04D
treats that value as a trusted operator identity.

Two distinct things were being treated as establishment. An engine grant says
an engine may talk to a desk; it does not say an operator is present. A
session on a read-only status route says an operator *is* present, but that
route is not the one designated to record it. Neither should write an owner,
and both could.

---

## 3. The correction

### A new, pure identity module

`src/lib/desk/identity.ts` (new, 116 lines) holds the decision and the header
name. It is pure and has no Durable Object dependency, which matters because
the project has no Workers test pool — a decision left inside the DO's request
handler could not have been tested directly.

```ts
export const SESSION_OWNER_HEADER = "x-et-session-owner";

export type OwnerDecision =
  | { kind: "establish"; owner: string }   // first contact from a session
  | { kind: "existing"; owner: string }    // already known; use it
  | { kind: "unowned" }                    // proceed with NO operator
  | { kind: "refuse"; reason: OwnerRefusal };
```

The rules, in order:

1. No desk named → refuse (`desk-id-missing`).
2. An owner is already stored → the desk named must equal it (else
   `desk-id-mismatch`), and a session claiming to be someone else is refused
   (`owner-mismatch`). An engine request simply gets `existing`.
3. No owner stored → **only a session may establish one, and only its own**
   (else `owner-mismatch`). Everything else gets `unowned`.

**There is no branch that overwrites an existing owner.** `establish` is the
only branch the Durable Object writes on, and it is unreachable when
`storedOwner !== null`. This is asserted exhaustively over every combination
of three inputs in the test suite.

### The authenticated route creates the context

`src/app/api/desk/route.ts` (+15 −1) sets the header on the request it builds
itself, for both GET and POST, inside the one function that resolved the
session:

```ts
const headersWithOwner = new Headers(resolved?.headers);
headersWithOwner.set(SESSION_OWNER_HEADER, userId);
const response = await stub.fetch(url, { ...resolved, headers: headersWithOwner });
```

`userId` is `session.user.id`. No client-supplied header or body field is
read. This is safe because `deskFor` constructs a fresh `RequestInit` rather
than forwarding the incoming request — a browser sending
`x-et-session-owner` cannot have it reach the desk, because the browser's
headers are never copied onto the stub call. A Durable Object stub is also not
addressable from outside the Worker, so the header has no public surface.

A test pins this: the desk route source must not contain `request.headers`.

### The Durable Object only establishes from it

`src/lib/desk/bot.ts` (+28 −7):

```ts
const decision = resolveDeskOwner({
  storedOwner: await this.owner(),
  deskParam: new URL(request.url).searchParams.get("desk"),
  sessionOwner: request.headers.get(SESSION_OWNER_HEADER),
});

if (decision.kind === "refuse") {
  return new Response(decision.reason, {
    status: decision.reason === "desk-id-missing" ? 400 : 403,
  });
}
if (decision.kind === "establish") {
  this.deskId = decision.owner;
  await this.ctx.storage.put("deskId", decision.owner);
}
```

---

## 4. Why no other route can establish or replace an owner

Verified three ways:

1. **They do not set the header.** Poll and proposal construct their headers as
   object literals containing only `content-type`; status sends no init at all.
   None forwards the incoming request's headers. Confirmed by grep across
   `src/` and pinned by tests that read each route's source — including one
   asserting that **exactly one** route in the set references the header, and
   that it is `/api/desk`.
2. **Without the header, `resolveDeskOwner` cannot return `establish`.** The
   `sessionOwner === null` path returns `unowned` before reaching the establish
   branch, and the exhaustive test asserts that no input combination with
   `sessionOwner: null` ever establishes.
3. **An existing owner is never a write target at all.** No branch writes when
   `storedOwner !== null`, also asserted exhaustively.

### What happens to a request on an unowned desk

It is **served**, not refused — an engine check-in, or a status read, against a
desk the operator has not opened is not an error, and §3.D forbids breaking
check-ins. But it runs with `operatorId: null`, so Master 04D's admission gate
refuses every eligibility-dependent entry. A status read therefore leaves an
unowned desk exactly as it found it: still unowned, still unable to open an
automated entry. This satisfies the brief's requirement that such
a request "must not cause eligibility-dependent automation to become
permitted" without changing engine behaviour for desks that are set up.

Two tests cover this end to end: `advance()` opens nothing, and
`admitProposal` rejects a proposal it would otherwise have accepted.

### What is deliberately unchanged

- The proposal's own `deskId` is still never the identity. It is checked
  *against* the stored owner (`wrong-desk`) and `admitProposal` takes
  `operatorId` from the desk, not the proposal.
- Engine authorization (`engine_desk_grant`) and desk-existence checks are
  untouched. No grant logic was weakened.
- **Master 04C.3's evidence attribution is untouched.** Writing evidence still
  requires a live session on the stack via `CommandContext.operatorId`, which
  the engine poll path does not supply. The stored desk owner is deliberately
  *not* a substitute for it: writing evidence is an assertion by a person
  present now; reading eligibility asks whose desk this is. A test re-asserts
  that an unattributed evidence write is refused and journalled as
  `compliance.evidence-rejected`.

---

## 5. Files changed

Figures from `git diff --numstat`.

| File | Lines | What |
|---|---|---|
| `src/lib/desk/identity.ts` | +116 (new) | the header name, the decision, and `ownerOf` |
| `src/lib/desk/bot.ts` | +28 −7 | first contact now goes through `resolveDeskOwner` |
| `src/app/api/desk/route.ts` | +15 −1 | sets the trusted owner header on GET and POST |
| `src/lib/desk/identity.test.ts` | +316 (new) | the 21 cases below |
| `docs/MASTER-04D-PHASE-A2-ENFORCEMENT-REPORT.md` | amended | corrected statistics; see §8 |

No route other than `/api/desk` was modified; the status route's behaviour is unchanged. No eligibility or evidence data model was
touched. No provider policy, risk limit or admission selection behaviour
changed.

---

## 6. Test results

| Check | Command | Result |
|---|---|---|
| New ownership suite | `npx vitest run src/lib/desk/identity.test.ts` | **23 passed**, 0 failed |
| Full Vitest suite | `npx vitest run` | **837 passed**, 26 files, 0 failed, 0 skipped |
| Full Python suite | `pytest -q` (engine) | **526 passed** |
| TypeScript typecheck | `npx tsc --noEmit` | **exit 0**, no output |
| Production build | `npm run build` | **`Build complete.`**, exit 0 |

The suite was 814 before this phase and is 837 after. The 23 added are the new
file (21 at 04D.1, plus 2 added by the 04D.1.1 route-classification correction). No existing test was removed, skipped, or had an assertion weakened.

### Mutation check

The original defect was reintroduced deliberately — `sessionOwner === null`
made to return `{ kind: "establish", owner: deskParam }`, which is exactly the
pre-04D.1 behaviour — and the suite re-run:

- **5 of 21 failed** under mutation.
- **21 passed** again after restoring from backup.

### Coverage against the brief's ten required cases

| # | Required | Covered by |
|---|---|---|
| 1 | authenticated request can establish | "lets an authenticated desk request establish the owner" |
| 2 | engine poll cannot establish | "does not let an engine poll establish an owner on first contact" |
| 3 | engine proposal cannot establish | "does not let an engine proposal establish an owner on first contact" |
| 4 | proposal cannot claim by supplying `deskId` | "does not let a proposal claim a desk merely by naming one" |
| 5 | existing owner not overwritten by engine | "is never overwritten by an engine request" + exhaustive case |
| 6 | mismatched owner and desk id refused | "refuses a session whose owner is not the desk it names" + the stored-owner variant |
| 7 | unowned desk cannot open an eligibility-dependent entry | "cannot open an eligibility-dependent entry" + the proposal variant |
| 8 | established owner supports normal proposal admission | "admits an engine proposal normally" |
| 9 | engine check-ins keep working | "keeps serving the engine on a desk that is already set up" + "still records an engine check-in" |
| — | a status read leaves an unowned desk unowned | "stays unowned after a status read" (added by 04D.1.1) |
| — | exactly one route establishes ownership | "establishes ownership from exactly one route" (added by 04D.1.1) |
| 10 | evidence attribution remains session-based | "still refuses to store evidence for an unattributed command" |

---

## 7. Test limitations — stated plainly

- **This is not Durable Object integration coverage, and must not be described
  as such.** The project has no `@cloudflare/vitest-pool-workers`, so no test
  here executes `DeskBot.fetch`, `ctx.storage`, or a real stub call. What is
  tested is the decision function the handler calls, plus the route wiring
  verified by reading the route sources.
- **The route-wiring tests are source assertions, not executions.** They read
  the four route files and assert that the desk route sets the header, that
  poll and proposal are engine-token routes which do not, and that the
  session-authenticated status route is a read that does not either — plus
  that exactly one route in the set references the header at all. That is a
  genuine regression guard: adding the header to any other route fails the
  suite. It is not proof that the deployed Worker behaves this way.
- **No browser verification and no deployed verification.** Every result in §6
  is local.

---

## 8. Correction to the Master 04D report

The Master 04D report's file-change statistics were written from memory and
several were wrong. They have been corrected from
`git diff --numstat cf37ab2 e7d1543`, and a note recording the correction was
added to that report:

| File | Reported | Actual |
|---|---|---|
| `src/lib/sim/admission-enforcement.test.ts` | +488 | **+647** |
| `src/lib/sim/admit.ts` | +159 −6 | +153 −6 |
| `src/lib/sim/admission-fixtures.ts` | +128 | +133 |
| `src/lib/desk/routing.test.ts` | +32 −3 | +30 −2 |
| `src/lib/sim/signals.test.ts` | +31 −7 | +26 −5 |
| `src/lib/desk/engine.ts` | +30 | +29 −1 |
| `src/lib/desk/engine.test.ts` | +24 −3 | +22 −2 |
| `src/lib/desk/reduce.test.ts` | +14 −2 | +12 −2 |
| `src/lib/desk/bot.ts` | +9 −1 | +8 −1 |

Unchanged and correct: `signals.ts` +16, `reduce.ts` +16, `engine/types.ts`
+15, and the test counts (777 → 814, 37 added).

A second note was added to the 04D report marking its §4 as **superseded in
part**: its description of the stored owner as trusted was accurate, but at
the time of writing any first contact could establish that owner. The note
points here.

---

## 9. Confirmations

- **Master 04D's admission enforcement remains intact.** No change to
  `admit.ts`, `signals.ts`, `engine.ts`, `reduce.ts`, the eligibility model,
  provider policies, risk limits or admission selection. The full A2 suite
  (37 cases) still passes unmodified, as part of the 835.
- **No deployment and no production modification.** Nothing was deployed, no
  acceptance test was run against the production desk, and no production
  Durable Object state, eligibility record, credential, session or risk limit
  was touched.
- **No new trust mechanism was invented.** The boundary was expressible with a
  server-created internal header on a request the authenticated route already
  constructs itself. No blocker was hit.
- **No scope creep.** No A3 or later work. No migrations, no evidence-storage
  redesign, no broker execution, no MT5 terminal integration, no change to
  Exness REST, no change to the trading loop architecture.

---

## 10. Remaining notes

1. **Desks whose owner was established before this change** keep whatever
   owner is in storage. For the one real desk in use that value was written by
   the authenticated route and is correct; this change prevents the wrong
   provenance in future, and does not re-derive existing owners. No migration
   was added, as the brief requires.
2. **The evidence store is still mutable**, still held for architectural
   review, and untouched here.
3. **Every existing account remains ineligible for new automated entries**
   until its operator enters genuine eligibility information — the Master 04D
   effect, unchanged.

---

Stopping after Master 04D.1. A3 not begun. Awaiting review.
