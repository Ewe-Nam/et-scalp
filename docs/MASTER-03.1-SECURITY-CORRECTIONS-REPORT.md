# Master 03.1 — security corrections and end-to-end verification

Branch `feature/python-engine-foundation`. Paper only. No broker path exists in
this change and none was added.

**Status: INCOMPLETE — three deployed tests and the browser inspection are
blocked on an operator sign-in.** Everything else is done and verified. The
blocker is stated in full in §13 and §14; it is not a code problem.

---

## 1. Executive summary

Three findings were corrected.

**Engine-to-desk authorization (critical).** A valid agent token was treated as
permission for every desk. The `deskId` in a request body — a claim — was taken
as the answer. Any holder of the shared token could mark another operator's
desk connected, and submit proposals to any bound desk, by editing one string.
Authorization is now explicit server-side state in D1, consulted on both
routes, failing closed. Verified against the deployed Worker.

**Preview deployment exposure (high).** Preview URLs serve a Worker version
with production secrets and bindings. The setting was unconfigured, and
Cloudflare's server-side default follows workers.dev, which is enabled — so
preview URLs were on by default while the authenticated engine routes were
live. Now pinned off explicitly.

**Proposal idempotency (critical reliability).** Deduplication was a 200-entry
array inside the desk state blob. It recorded that an id had been seen, not
what was decided or what was proposed, and the check and the write were
separated by an await wide enough for a concurrent duplicate to pass. Replaced
with a durable per-proposal ledger and an atomic claim.

One further defect was found during deployed verification and fixed: a Durable
Object that throws propagates the exception across the stub rather than
returning a response, so the route's own failure branch never ran and the
operator got an opaque 500. See §9.

## 2. Original findings and root causes

| # | Finding | Root cause |
|---|---|---|
| 1 | Any token holder reaches any desk | Authentication answered *is this our engine?* and that answer was allowed to stand in for *may this engine reach that desk?* Two questions, one credential |
| 2 | `404` for unknown desk vs `2xx` for known | The existence check was written to prevent Durable Object minting, and its answer leaked the thing it was protecting |
| 3 | Preview URLs expose authenticated routes | Setting never configured; two defaults disagree (Cloudflare's follows workers.dev = on, the config library's = off) and neither was written down |
| 4 | Bounded, lossy deduplication | The ledger was a side-effect of desk state rather than a record in its own right |
| 5 | Concurrent duplicates both admitted | DO input gates close around *storage* operations; the D1 journal write is not one, so the gate opened mid-decision |
| 6 | Same id, different payload swallowed | No fingerprint, so "already seen" and "already decided this trade" were indistinguishable |
| 7 | Opaque 500 on any desk failure | A throwing DO surfaces as a thrown exception, not a 500 response, so `!response.ok` never ran |

Finding 7 was found by verification, not by review. It is recorded because it
is exactly the class of defect unit tests do not catch.

## 3. Files changed

| File | Change |
|---|---|
| `drizzle/0003_engine_authorization.sql` | **new** — the grant table |
| `src/lib/engine/authorization.ts` | **new** — identity, grants, the generic refusal |
| `src/lib/engine/authorization.test.ts` | **new** — 17 tests |
| `src/lib/desk/ledger.ts` | **new** — fingerprint, claim classification, retention |
| `src/lib/desk/ledger.test.ts` | **new** — 33 tests |
| `src/lib/engine/verify.ts` | resolves and returns the engine identity |
| `src/lib/engine/types.ts` | `engineId` on the verification; `idempotency-conflict`; in-state dedup removed |
| `src/app/api/engine/poll/route.ts` | authorization before any write |
| `src/app/api/engine/proposal/route.ts` | authorization; one refusal for unknown and unauthorized |
| `src/lib/desk/bot.ts` | atomic claim, ledger write, lazy sweep, error boundary |
| `src/lib/desk/engine.ts` | dedup removed from the gate; conflict wording |
| `src/lib/desk/reduce.ts` | duplicate branch removed |
| `src/lib/desk/engine.test.ts` | dedup cases moved to `ledger.test.ts` |
| `cloudflare.config.ts` | `previewUrls: false` |
| `engine/scripts/verify_deployed.py` | **new** — the deployed suite |
| `engine/src/et_engine/harness.py` | documents conflict-on-rerun |
| `docs/ENGINE-PROTOCOL.md` | authorization and idempotency sections |

## 4. Authorization design

```
authenticate  ->  resolve identity  ->  check the grant  ->  act
```

Every step server-side. Nothing in the request body influences steps two or
three.

**Identity** is resolved by the verifier, from the credential that passed, and
returned as `verification.engineId`. One shared token means one identity,
`default` — named rather than derived, because a hash of the token would look
like per-engine identity while providing none and would tie rotation to a
database row. Per-engine tokens later change one function and no route.

**Grants** live in `engine_desk_grant (engine_id, desk_id, created_at, note)`,
primary key on the pair. In D1 rather than Worker config because the Worker
must answer "may this engine reach that desk?" *before* touching the Durable
Object — asking the object would mean creating it to find out. Not a config
var because desk ids are operator user ids and would be committed to git; not
a secret because a newly declared secret blocks every unrelated deploy until
set.

**Fail closed** on all four paths: no row, no grants at all, malformed id,
lookup error.

**Order**: authorization, then existence, then the same refusal for both —
`403 desk-not-authorized`. A 404 beside a 403 is an enumeration oracle.

**Multi-desk** is a row per desk. Supported and tested.

## 5. Preview deployment isolation

Verified rather than assumed.

A Workers *preview URL* serves a version of the same Worker with the **same
bindings and secrets as production** — same D1, same Durable Object namespace,
same `ENGINE_AGENT_TOKEN`. (This is distinct from Cloudflare's newer *Previews*
product, which does isolate; this project does not use it.)

The setting was never configured. Cloudflare's server-side default follows the
workers.dev setting, which is enabled here, so preview URLs were **on**. The
config library's own default is the opposite — two defaults disagreeing, which
is precisely the situation to settle in writing. `previewUrls: false` is now
explicit, with the reasoning in the config file.

**Evidence.** Probing a version-prefixed hostname:

| Host | Result |
|---|---|
| `<version>-et-scalp.…workers.dev/` | `404`, Cloudflare error page — not our Worker |
| `<version>-et-scalp.…workers.dev/api/engine/poll` | `404`, Cloudflare error page |
| `et-scalp.…workers.dev/api/engine/poll` | `401 {"error":"missing-authorization"}` — our Worker |

Checked against three version prefixes (`85144963`, `3415f0cb`, `c0696cab`);
all three returned the Cloudflare page, while production returned the Worker's
own refusal. The post-change deploys printed **no preview URL**.

**Limitation, stated plainly.** This shows those hostnames do not serve the
Worker. It does not prove the account-level setting is off, because the `cf`
CLI exposes no command to read it and the probe used constructed hostnames. The
repository-level setting is now explicit and survives every deploy; confirming
the dashboard toggle is listed in §14 as a manual step.

No secret values were printed at any point.

## 6. Idempotency design

One durable record per decided proposal, in Durable Object storage, keyed
`proposal:<id>`, holding the decision and a SHA-256 fingerprint of the
proposal's contents.

The claim, the decision and the state write happen inside
`blockConcurrencyWhile`, and the state and the ledger entry land in a **single**
`put`. A position therefore cannot exist without the claim that authorised it,
and no other event is delivered to the object in between.

| Case | Answer |
|---|---|
| Same id, same contents | The original decision, replayed verbatim |
| Same id, different contents | `422 idempotency-conflict`, nothing opened |
| Concurrent identical | Exactly one decided |
| Restart / eviction | Still a duplicate |

Replaying the original decision is the point: an agent whose first response was
lost cannot learn from the word "duplicate" whether a position exists.

The fingerprint covers every field except `proposalId`, timestamps included,
because a proposal with new timestamps is admitted against different freshness
and prices. Consequence, deliberate and documented in the harness: re-running
the fixed fixture is answered `idempotency-conflict`, not `duplicate`.

**The journal is outside the gate** and is a different store (D1), so it cannot
join the atomic write. The ordering chosen is the safe one: a journal row may
in principle be lost if D1 fails, but a position can never be opened twice.
Stated rather than glossed.

### Retention — the exact guarantee

**24 hours. Bounded. Not "forever".**

An id decided in the last 24 hours cannot be decided twice. Past that the
record may be pruned and the id reused — but only by a proposal that is itself
fresh, since `expiresAt` is capped at **10 minutes** from creation. The window
exceeds the maximum proposal lifetime by 144×, and a test asserts that ratio so
the two constants cannot drift apart unnoticed.

Pruning is lazy: at most hourly, outside the gate, failures swallowed.

## 7. Storage and migration

`drizzle/0003_engine_authorization.sql`, additive, `CREATE TABLE IF NOT
EXISTS`. Applied to the deployed database:

```
0003_engine_authorization.sql: 2 statement(s)
Applied 7, skipped 11 (already present) against the deployed D1 database.
```

One grant was then inserted for the single existing operator:

```
engine_id  desk      note
default    ec1488…   Master 03.1 initial grant
```

No existing table was altered and no data migrated. The removed in-state
`processed` array is simply ignored where it still exists in stored blobs.

## 8. Tests added, and actual results

Every figure below came from running the command.

| Suite | Before | After |
|---|---|---|
| `npx vitest run` | 299 in 8 files | **349 in 10 files** |
| `pytest -q` | 123 | **123** |
| `npx tsc --noEmit` | clean | **clean** |
| `npm run build` | — | **Build complete** |

New: 17 authorization tests, 33 idempotency tests.

Authorization covers an authorized desk, a multi-desk allowlist, another
engine's desk, an ungranted desk, an engine with no grants, tampered ids,
absurd engine ids, a failing lookup, and that the refusal text names nothing
about existence. The tampering cases assert the database is **not asked**.

Idempotency covers the fingerprint (stability, id-independence, field
sensitivity across twelve fields, insertion-order independence), the three-way
claim, retention boundaries, and a simulated Durable Object for first
proposal, repeat, conflict, concurrency, eviction-and-rebuild, and retry after
a lost response.

One of those deserves singling out: a test asserts that **without** the
concurrency gate, four concurrent submissions open four positions. It is a test
of the bug, kept so nobody deletes `blockConcurrencyWhile` believing it was
decorative.

### Tests changed, and why

The Master 03 duplicate-handling block in `engine.test.ts` was moved to
`ledger.test.ts` rather than deleted: deduplication no longer lives in that
layer, and tests that assert against a mechanism the code no longer uses are
worse than no tests. Two restart cases were narrowed to what that layer still
owns. No test was weakened to make anything pass, and the suite grew by 50.

## 9. Deployed end-to-end verification

Run with `engine/scripts/verify_deployed.py` against
`https://et-scalp.stowentechnologies.workers.dev`, version
`c0696cab-4ece-4e0d-a0b3-efc82f97b81c`. Desk ids abbreviated.

| Test | Result | Evidence |
|---|---|---|
| E1 poll, unauthorized desk | **PASS** | `403 desk-not-authorized` |
| E2 proposal, unauthorized desk | **PASS** | `403 desk-not-authorized` |
| E3 unknown desk answers identically | **PASS** | `403 desk-not-authorized` |
| A0 poll, authorized desk | **PASS** | `200`, `work=none`, desk echoed |
| F proposal to an unbound authorized desk | **PASS** | `422 desk-not-bound` |
| B identical resend | **PASS** | `422`, original decision replayed |
| C same id, different trade | **PASS** | `422 idempotency-conflict` |

`7 passed, 0 failed`.

E1 and E2 are the vulnerability, tested directly against production: the
request is perfectly authenticated and names a well-formed desk id, and is
refused. E3 confirms an unknown desk is indistinguishable from an unauthorized
one.

### The 500s, and what they actually were

The first run against version `4a42c6b5` returned **HTTP 500** for F, B and C,
while E1–E3 and A0 passed. Recorded rather than quietly re-run.

Investigation: reproduced locally against `vite dev` with a seeded test desk
and grant — it returned the correct `422 desk-not-bound`. `cf observability
tail` captured no events. A diagnostic build was deployed to surface the desk's
own error text; **the fault did not reproduce**, and the same requests have
passed on every run since, across two further deploys.

**Honest conclusion: the 500s were transient around the first deployment** —
most plausibly the Durable Object was still live under the previous class while
the new version took over. No code change fixed them, and I will not claim one
did. The original error was never captured.

What the investigation did produce is finding 7: a throwing Durable Object
propagates its exception across the stub instead of returning a response, so
the route's `!response.ok` branch could never run. That boundary now exists,
the diagnostic echo was removed before the final deploy, and the route can
answer its intended `503 desk-unavailable`.

### Not run

| Test | Why |
|---|---|
| A — accepted proposal opens exactly one position | Needs a **bound** desk |
| D — risk rejection on a bound desk | Needs a bound desk |
| G — engine absent; open positions still managed | Needs a bound desk |

Binding is an operator action over a session-authenticated route. An agent
token cannot bind a desk — which is the Master 03 design and the thing §4
protects. Binding therefore requires a signed-in operator, and I have no
operator session. See §13.

## 10. Browser inspection

**Not performed.** Same blocker: the EnginePanel is behind the operator login.

This section will not be filled in from component source. The brief says not to
claim browser verification without a browser, and the source has already been
read — reading it again proves nothing.

## 11. Security checks

| Check | Result |
|---|---|
| Active `ENGINE_AGENT_TOKEN` committed? | **No** — `git grep` for the live value across tracked files: no match |
| `.env` files ignored? | **Yes** — `engine/.env`, `.dev.vars` both confirmed by `git check-ignore` |
| Secrets in test fixtures? | **No** — the only token-shaped literal is `replace-me-…`, which the config rejects by design |
| Secrets in logs or this report? | **No** — desk ids abbreviated, no token printed |
| Secrets as CLI arguments? | **No new ones.** The Master 03 rotation exposed one through `npx`'s run-notice; this phase passed none, and the lesson is recorded in the Master 03 report |
| Burned token from `63071e6` still invalid? | **Yes** — verified against production earlier this session: `401 invalid-token` |
| History rewritten to hide anything? | **No.** `63071e6` is untouched |
| Production and preview separated? | Partly — see §5 and §14 |

## 12. What was not introduced

No MT5, no Exness, no broker order submission, no live positions, no demo
broker orders, no real account credentials, no broker reconciliation. No new
loss-limit defaults. No inbound connection to the laptop, no tunnel, no CORS
for engine communication, no browser-to-localhost call, no public FastAPI
exposure. No new runtime dependency. The Python test harness remains off unless
`ET_TEST_PROPOSAL` is exactly `"1"`.

## 13. Remaining risks and limitations

1. **Tests A, D and G, and the browser inspection, are not done.** They need a
   bound desk, which needs an operator sign-in. The operator password was
   burned earlier in this project and must not be reused, and I will not ask
   for a password. Resolution in §14.
2. **One identity.** With a single shared token there is one engine identity.
   Anyone holding the token is `default` and reaches `default`'s desks. This
   contains the blast radius to granted desks — the vulnerability — but does
   not separate two engines. Per-engine tokens are a design the code is shaped
   for and a change this phase did not make.
3. **Retention is bounded at 24 hours**, by design and documented. Beyond it
   the guarantee lapses, though an expired proposal would be refused anyway.
4. **The journal is not inside the atomic write.** Two stores; D1 cannot join a
   Durable Object transaction. A journal row could be lost where a position
   cannot be duplicated.
5. **The preview URL setting is verified by probe, not by reading the account
   setting.** The CLI exposes no command for it.
6. **The 500s were never explained.** They have not recurred across three
   deploys and many requests, but "it stopped happening" is not a root cause.
7. **A stale grant** naming a deleted operator would pass authorization and
   fail the existence check — refused, but the row would linger. There is no
   grant-management UI; grants are inserted by hand.

## 14. Manual steps still required

1. **Sign in to the deployed app as the operator**, so the desk can be bound
   and tests A, D, G and the browser inspection can run. Either:
   - the operator signs in themselves in the browser pane; or
   - a dedicated test operator is created — which the brief's "controlled test
     desk" anticipates — needing explicit approval, since creating an account
     is not something to do unasked.
2. **Confirm the preview URL toggle** in the Cloudflare dashboard under the
   Worker's Settings → Domains & Routes. The repository setting is explicit and
   applies on every deploy; this confirms the account-level state.
3. **Consider Cloudflare Access** on the workers.dev hostname, which would put
   the whole surface behind sign-in rather than relying on route-level checks.
4. **Rotate the operator password** (carried from the Master 01 audit as W4).
5. **Grant any future desk** explicitly — a new operator reaches no engine
   until a row exists.

## 15. Commit hashes

Branch `feature/python-engine-foundation`, pushed. `main` untouched.

| Commit | What |
|---|---|
| `89a1e91` | `fix(engine): authorize engines per desk and make proposals idempotent` |
| `8542d5e` | `docs(engine): report the Master 03.1 security corrections` |
| `cf4358b` | this hash table (the two above could not name themselves) |

`cf4358b` was first written here as `8b1736e`, the hash it carried before
an amend changed it. Corrected in the commit that follows it, which is
the branch tip at the time of writing. Left on the record rather than
rewritten away.

Deployed Worker version at the time of the verification in §9:
`c0696cab-4ece-4e0d-a0b3-efc82f97b81c`.

No history was rewritten.

---

Master 04 was not begun.
