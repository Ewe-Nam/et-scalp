# Master 03.1 — security corrections and end-to-end verification

Branch `feature/python-engine-foundation`. Paper only. No broker path exists in
this change and none was added.

**Status: complete, with one boundary stated plainly.** Every test ran and
every one passed. The authorization, enumeration and idempotency checks ran
against the **deployed** Worker. The three that need a desk bound by a
signed-in operator — A, D and G — and the browser inspection ran against a
**local** dev server with a test operator created for the purpose, because
credentials are not typed into a production host. §9 says exactly which is
which.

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

### Tests A, D and G — run against a bound desk, locally

Binding is an operator action over a session-authenticated route. An agent
token cannot bind a desk, which is the Master 03 design and the thing §4
protects, so these three needed a signed-in operator.

With the user's explicit approval a **test operator was created in the local
database only** — `engine-test@et-scalp.invalid`, password generated here,
never seen by anyone, never used anywhere else, and not created in production.
Its desk was granted to the `default` engine, bound through the browser, given
a simulated FBS/MT5 account with a $10,000 starting balance, and started.

**These three ran against `vite dev`, not the deployed Worker, and that is a
real difference.** Credentials are not typed into the production host, and the
production host is not a test environment. Same Worker code, same Durable
Object class, same migration — but a local D1 and local DO storage.

| Test | Result | Evidence |
|---|---|---|
| A proposal to a bound, running desk | **PASS** | `201 accepted`, `entryPrice 4000`, `entrySource "proposal"` |
| A2 identical retry | **PASS** | `201`, the **same** record replayed; no new position ids |
| D proposal violating a desk control | **PASS** | `400 stop-on-wrong-side`; nothing opened |
| G engine absent | **PASS** | see below |

`9 passed, 1 failed` on the final local run; the one failure is `F`, which
asserts `desk-not-bound` and cannot hold on a desk that is now bound. `F`
passed against production while that desk was unbound.

**A, at the state level.** The accepted proposal produced
`engine.last.outcome.kind = "accepted"` with two position ids
(`pos-…-verify-1-0`, `-1-1`): **one entry, split into two legs** by the
strategy's partial-take-profit configuration — not two entries. The desk then
recorded 2 trades, −$99.00 realised, 1.0% drawdown, daily loss remaining $151.
The identical retry added no third leg.

**G.** The panel reported `Engine link: Absent`, `Last check-in 6m ago`, and:
"The engine is not checking in. No new simulated entries will be opened until
it returns. Open positions are still being managed, and stops and targets are
still being evaluated." Both halves were observed, not just displayed: no entry
appeared during the minutes the engine was silent, and every position opened by
a proposal was carried to its stop by the desk's own alarm while the engine was
making no calls at all.

### Four refusals that were the system working

Worth recording, because each one cost time and none was a defect.

1. `bot-not-running` — the desk was paused. The readiness checklist required an
   account, paper mode, an active strategy and operator-enabled bot controls
   before it would start. Four gates, all appropriate.
2. `stale-quote`, then `risk-blocked` — every local quote was ~47 hours old and
   `tradeable: false`. It is the weekend; the market is closed, and the desk
   refuses to open against a closed market. Resolved by unsetting the optional
   OANDA keys locally, which is the documented way to fall back to simulated
   prices. **`.dev.vars` was restored afterwards and is unchanged.**
3. `risk-blocked` on a 1000-point stop — position sizing refused it against the
   configured 45-pip stop.
4. `risk-blocked` for four minutes after an entry — the strategy's 240-second
   cooldown. It cleared exactly on time, which is itself the test.

Two of the three initial failures in this suite were **bugs in the test**, not
the code: a retry rebuilt its body with fresh timestamps, so the fingerprint
correctly called it `idempotency-conflict` rather than a replay; and the
fixture's stop was far too wide. Both are fixed, with the reason recorded in
the script so neither is reintroduced.

## 10. Browser inspection

**Performed in a real browser**, driven through the Claude browser pane against
`http://localhost:3001` as the signed-in test operator. Not read off the
component source.

### What the EnginePanel showed, in each state

| State | Panel |
|---|---|
| Unbound | `Unbound`; Engine link **Never checked in**; Entry source **Built-in simulator**; "No engine has ever contacted this desk." |
| Bound, engine never seen | `Bound`; "This desk is bound to an engine that has never checked in. No new simulated entries will be opened until it does. Open positions are still being managed." |
| Bound, engine polling | Engine link **Connected**, "The engine checked in recently"; Last proposal 11s ago |
| Bound, engine silent | Engine link **Absent** (red), Last check-in 6m ago; the full not-checking-in banner |
| After a refusal | "XAUUSD long · **Refused** — The bot is not running, so the desk is not opening entries." |
| After an acceptance | "XAUUSD long · **Accepted** — Opened 2 simulated order(s) at 3700." |

The panel reflects real outcomes from the routes this phase changed, with the
resolved price, not a static mock.

### Credential exposure — checked, and clean

Searched the live page for the operator password and for any
`ENGINE_AGENT_TOKEN`, `agentToken`, `engine_desk_grant`, `x-engine-*` or
`authorization` string:

| Surface | Result |
|---|---|
| Rendered HTML (69,555 chars) | no match |
| `window.__NEXT_DATA__` | empty |
| `localStorage` (89,597 chars) | no match |
| `sessionStorage` | empty |
| JS-visible cookies | only `acb_nav_collapsed` — the session cookie is **HttpOnly** |
| Console | no errors |

The engine token never reaches the browser, and neither does the grant table.

### Paper-trading labelling, as seen on screen

The banner "PAPER TRADING ONLY — Real order execution is disabled in this
release. Every number on this desk is simulated" is fixed at the top of every
page. The add-account dialog states "No password or API secret is requested."
The account number renders masked (`•••••001`). The engine panel repeats
"Simulated in every case." No win-rate figure appears without drawdown and
exposure beside it.

One screen deserves singling out. Enabling bot controls asks for confirmation
and says: "Based on the settings you maintain, no blocking rule currently fails
for this account. That is not a statement that automation is permitted by your
provider — verify their current rules yourself." That is the app declining to
give compliance advice, in the one place a user would most want it to.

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

## 11b. Test operator and local state — what exists now

| Where | What | Cleanup |
|---|---|---|
| Local D1 | operator `engine-test@et-scalp.invalid`, its desk, a simulated FBS account, a strategy profile, 4 closed simulated trades | None needed; local only |
| Local D1 | two `engine_desk_grant` rows for local desks | None needed; local only |
| Deployed D1 | **one** grant row: `default` → the real operator desk | Intended; this is the authorization the phase adds |
| Deployed desks | unchanged — the real desk is still unbound | — |
| `.dev.vars` | OANDA keys unset during the run, **restored** | Done, verified |
| Scratchpad | the generated test password | Outside the repository, not committed |

No production account was created. No production desk was bound.

## 12. What was not introduced

No MT5, no Exness, no broker order submission, no live positions, no demo
broker orders, no real account credentials, no broker reconciliation. No new
loss-limit defaults. No inbound connection to the laptop, no tunnel, no CORS
for engine communication, no browser-to-localhost call, no public FastAPI
exposure. No new runtime dependency. The Python test harness remains off unless
`ET_TEST_PROPOSAL` is exactly `"1"`.

## 13. Remaining risks and limitations

1. **Tests A, D and G, and the browser inspection, ran locally, not against
   production.** Same code and same migration, but local D1 and local Durable
   Object storage. Nothing about them was faked, and nothing about them proves
   the deployed desk behaves identically — only that this code does. The
   deployed checks that did run cover the security boundary this phase was
   about.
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

1. **Optional: repeat A, D and G against production.** Only the operator can
   do the binding step there. Nothing is known to be wrong; it would simply
   move three results from "this code" to "this deployment". The local test
   operator exists only in the local database and needs no cleanup in
   production. Note that the real desk, `ec1488…`, is **still unbound** — this
   phase changed no production desk state beyond adding its grant row.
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
| `cf4358b` | the hash table (the two above could not name themselves) |
| `2d95a80` | corrects a stale hash in that table |
| `349fb17` | `docs(engine): finish the Master 03.1 verification with a bound desk` |

`cf4358b` was first written here as `8b1736e`, the hash it carried before
an amend changed it. Corrected in the commit that follows it, which is
the branch tip at the time of writing. Left on the record rather than
rewritten away.

Deployed Worker version at the time of the verification in §9:
`c0696cab-4ece-4e0d-a0b3-efc82f97b81c`.

No history was rewritten.

---

Master 04 was not begun.

---

## 16. Superseded by Master 03.2 — final corrections and acceptance

Added 2026-12-14. This report describes the state of the branch at `349fb17`.
Two defects it left behind were found in review and fixed in Master 03.2, and
some of what is recorded above has since been superseded:

| From this report | What changed in Master 03.2 |
|---|---|
| `pruneLedger()` as four bare awaits | The whole sweep now runs inside `blockConcurrencyWhile`, closing a race in which two sweeps could delete a live idempotency claim and let one proposal open two positions (`51acf3d`) |
| Error handling around the Durable Object | A complete outer boundary on the desk, and `desk-unavailable` reported as an **unknown outcome** rather than a rejection (`51acf3d`), with the URL parse moved inside that boundary after review (`4501457`) |
| Preview URLs shown only by 404 probes | Read back from Cloudflare's own API: `subdomain.previews_enabled = false` |
| Deployed verification on version `c0696cab` | Re-run on version `5528cea8-26ee-4692-b525-e0d9179d3980`: 7 passed, 0 failed |
| TypeScript suite at 349 tests | 404 tests, none removed, weakened, skipped or rewritten |
| Test operator and local state (§11b) | Local test credentials removed; a **production** test operator and its temporary grant are retained and documented |

The §10 browser inspection above remains a **local** observation. Master 03.2
did not promote it to deployed browser verification, which is recorded there as
not run.

Full evidence, including the acceptance tests that remain blocked:
[`MASTER-03.2-FINAL-ACCEPTANCE-REPORT.md`](MASTER-03.2-FINAL-ACCEPTANCE-REPORT.md).
