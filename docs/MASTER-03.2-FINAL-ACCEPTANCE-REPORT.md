# Master 03.2 — Final reliability corrections and production acceptance

**Branch:** `feature/python-engine-foundation`
**Worker:** https://et-scalp.stowentechnologies.workers.dev
**Deployment under test:** version `5528cea8-26ee-4692-b525-e0d9179d3980`
(deployed 2026-12-13T22:38:55Z, 100% of traffic)
**Date:** 2026-12-14 (UTC)
**Execution mode:** PAPER ONLY. No broker order was placed. No live credential was used.

> **Status: FINAL, with acceptance incomplete.** The implementation work of this
> phase is done, tested and deployed. Three deployed acceptance tests (A, D, G)
> and the deployed browser verification were **not run**, because they need an
> operator sign-in that the user has decided not to perform with their ordinary
> account. Those items are recorded as blockers in §7, §8 and §11. Nothing
> unverified has been written up as a pass.
>
> **Master 03.2 is therefore BLOCKED on acceptance**, not on implementation.
> Master 04 has not been started.

---

## 1. What this phase was for

Master 03.1 left two defects that only show under concurrency or failure, which
is to say the two conditions under which a trading desk's guarantees actually
matter:

1. The ledger's own housekeeping could delete a live idempotency claim.
2. Failures inside the Durable Object, and failures reaching it, were partly
   uncaught — and where they were caught, they were reported as a *rejection*
   rather than as an unknown outcome.

Both are fixed. The evidence is below, separated by the kind of verification
that produced it, because a unit test and a production probe are not the same
claim and this report does not blur them.

---

## 2. How to read the evidence classes

| Class | What it means here |
|---|---|
| **Automated unit test** | `vitest` or `pytest`, run locally, no network |
| **Local integration** | Against `npm run dev` on `127.0.0.1`, real D1 (local), real DO |
| **Deployed integration** | Against the live Worker over HTTPS, real remote D1 |
| **Browser verification** | A real browser driving the deployed UI, with screenshots |
| **Configuration readback** | Read from Cloudflare's own API, not from our repo files |
| **Not verified** | Said plainly, and never converted into a pass |

---

## 3. The ledger pruning race

### 3.1 What was wrong

`pruneLedger()` ran as four bare awaits: read the last-sweep timestamp, list the
proposal keys, delete the expired ones, write the new timestamp. A Durable
Object's input gate closes only around a storage operation *in flight*. Between
two awaits it is open and other events are delivered.

Working out whether the brief's race was actually reachable changed the fix, so
it is worth stating precisely.

**A single sweep cannot do the damage.** Its `delete(keys)` is one batched
operation. By the time a reused proposal id could be decided as *fresh*, the
delete has already happened and there is nothing left to destroy. If the record
is still present, the reused id is classified against it and refused — which is
unhelpful, but safe.

**Two sweeps can, and the old code allowed two**, because the rate-limit read
was also outside any gate, so both passed it:

| Step | Sweep A | Sweep B | Desk |
|---|---|---|---|
| 1 | lists, sees `proposal:X` expired | | |
| 2 | | lists, sees `proposal:X` expired | |
| 3 | deletes `proposal:X` | | |
| 4 | | | id `X` reused → correctly fresh → **opens a position**, writes its claim |
| 5 | | deletes `proposal:X` — **the live claim** | |
| 6 | | | retry of `X` → no record → fresh → **opens a second position** |

One proposal, two positions. That is the exact guarantee the ledger exists to
provide, undone by its own housekeeping.

### 3.2 The fix

The whole sweep now runs inside `blockConcurrencyWhile` — the rate-limit read,
the listing, the expiry decision and the delete. Two sweeps serialise, and the
second reads the timestamp the first wrote and lists nothing. Keeping the
rate-limit read *inside* the gate is what makes that true, and there is a test
asserting it.

The sweep moved out of `bot.ts` into `src/lib/desk/ledger.ts` as `sweepLedger`
(the unsafe ordering, exposed only so a test can exercise it) and
`pruneLedgerSafely(gate, store, now)` (the safe one, with the gate passed in
rather than reached for). The correction therefore lives inside the function
under test, instead of resting on `bot.ts` remembering to wrap the call.

**Retention is unchanged at 24 hours and pruning is still enabled.** Nothing was
widened, lengthened or disabled.

### 3.3 Tests — automated unit tests, `src/lib/desk/prune.test.ts`

14 tests. The fake storage yields before every operation, which is what gives
another task the chance to run between two awaits; the fake gate is a real
serialising queue and reports whether two holders ever overlapped.

| Test | Asserts |
|---|---|
| UNGATED: stale listing deletes a live claim | **Reproduces the race**: 2 positions for 1 proposal |
| GATED: the same sequence | fresh claim intact, retry is a duplicate, **1 position** |
| the full sequence from the brief (A–E) | expired → reused → accepted → swept → retry opens nothing |
| pruning alongside a *different* new proposal | expired one gone, new claim kept |
| GATED: two simultaneous sweeps | exactly one lists; `overlapped()` false |
| storage failure during pruning (`list`) | contained, claim untouched, retry still a duplicate |
| `get` / `delete` / `put` failure | each contained, caller never fails |
| expired records eventually removed | both swept |
| fresh records never removed prematurely | one second inside the window survives |
| the sweep touches only the proposal prefix | `state` and `deskId` untouched |
| survives a restart | a claim written before a sweep still refuses a retry after it |
| rate limit read inside the gate | asserts the ordering the fix depends on |

Both ledger contents **and** paper-position counts are asserted, as required.

**Result: 14 passed, 0 failed.**

---

## 4. Error boundaries

### 4.1 What was wrong

- `bot.ts` caught failures in the proposal branch only. Parsing the URL, reading
  the owner out of storage and recording it on first contact all sat outside,
  and each is a real failure mode. The GET and command-POST branches had none.
- The proposal route did not wrap the stub call at all. **A Durable Object that
  throws does not answer with a status** — the exception crosses the stub and is
  re-thrown in the Worker, so `response.ok` was never consulted.
- The poll route swallowed check-in failures into an unconditional 200.

### 4.2 The fix

`src/lib/desk/boundary.ts` — `deskBoundary` wraps the whole handler. `fetch()`
is now a thin boundary over a private `handle()`. It returns a stable
`{"error":"desk-error"}` with no message, no stack and nothing about the
request. It deliberately cannot tell one internal failure from another, and that
is documented rather than disguised.

`src/lib/engine/deskCall.ts` — `decisionFromDesk` tells three failures apart:
the stub rejecting (`threw`), a non-success response (`status`), and a 200 that
is not a decision (`unreadable`).

**All three answer the same way, and the wording is the point.**
`desk-unavailable` is **not** a rejection:

> The desk could not be reached, so this proposal's outcome is unknown.
> Retrying with the same proposalId is safe and will not open a second position.

The desk may have decided and may have opened a position. Telling an agent
"rejected" is a lie it could act on by resubmitting the trade under a fresh id —
the duplicate the ledger exists to prevent, let in through the front door.
**Nothing retries automatically.** The answer tells the agent that a retry under
the same id is safe, and idempotency then makes that true.

The poll route's check-in stays non-fatal but stops hiding: `PollResponse` now
carries `deskCheckIn: "recorded" | "unavailable" | "not-requested"`, so a desk
that silently stopped recording check-ins no longer looks like a healthy poll.
The Python agent reads the poll body with `.get()` on specific keys, so the new
field cannot break it.

### 4.3 Why the logic lives outside the route and the class

`vitest.config.ts` runs plain Node deliberately and
`@cloudflare/vitest-pool-workers` is not installed. `bot.ts` and both routes
import `cloudflare:workers`, so none of them can be loaded in a test run.
Adding the pool would mean a new dependency, which this phase forbids.

So the three mechanisms were extracted into modules production actually calls.
The tests drive the real code, not a copy of it. A boundary nobody can test is a
boundary nobody should trust.

### 4.4 Tests — automated unit tests

`src/lib/desk/boundary.test.ts` (18 tests):

| Test | Asserts |
|---|---|
| throw during init / owner lookup / storage read / storage write / decision | each → controlled 500, identical body |
| body contents | no message, no stack, no proposal data, no account number |
| log contents | method, path and error class for an operator; no `proposalId` |
| success passes through | same `Response` object, untouched, nothing logged |
| ordinary 400 / 404 / 405 / 422 | left alone — expected refusals keep their meaning |
| non-Error thrown | handled |
| synchronous throw | handled |
| an unparseable request URL | still the controlled 500, and logged as `path: "<unparseable>"` |
| building the request context | cannot throw: it carries the raw url, unparsed |
| the log line | carries no desk id, which travels as a query parameter |

`src/lib/engine/deskCall.test.ts` (21 tests):

| Test | Asserts |
|---|---|
| desk decides | record returned |
| stub rejects | `unavailable / threw` |
| 400, 404, 409, 422, 500, 502, 503 | `unavailable / status` |
| desk's own boundary 500 | `unavailable / status` |
| 200 that will not parse / no record / record without outcome | `unavailable / unreadable` |
| never throws | for both sync and async failures |
| the wording | says "unknown", never "rejected" or "accepted" |
| the advice | names the same `proposalId`, promises no second position |
| the body | request id only; no desk id, price, balance or position ids |
| `checkInWithDesk` | recorded / unavailable (threw) / unavailable (status) / never throws |
| **retry after an uncertain outcome** | first response lost after the desk decided → retry under the same id → **still 1 position** |
| **retry after an unreadable 200** | same, **still 1 position** |

**Result: 39 passed, 0 failed.**

### 4.5 The URL-parsing refinement (commit `4501457`)

Code review caught one thing in `51acf3d`, and it was the worst possible place
for it. `fetch()` passed `new URL(request.url).pathname` as an *argument* to
`deskBoundary`. Arguments are evaluated before the call they belong to, so a
request whose URL would not parse threw on the way in, outside the boundary
written to catch exactly that — the boundary failed at the one job it had.

`DeskRequestContext` now carries the raw `url`, and the parse happens inside,
in a `pathFor()` helper with a `try` of its own. The helper needs that guard
because it runs inside the catch block, where a throw would escape just as
surely and produce the opaque platform 500 this module exists to prevent.
Building the context is now two property reads and cannot throw.

Four tests were added for it, including one that builds the context the way
`fetch()` does and asserts the construction itself cannot throw.

---

## 5. Regression suite — actual totals

| Suite | Command | Result |
|---|---|---|
| TypeScript unit tests | `npx vitest run` | **404 passed, 0 failed** (13 files) |
| Python unit tests | `.venv/Scripts/python -m pytest -q` (engine) | **123 passed, 0 failed** |
| Type check | `npx tsc --noEmit` | **clean** |
| Production build | `npm run build` | **Build complete** |
| Deployed integration | `engine/scripts/verify_deployed.py` | **7 passed, 0 failed** |

All five were re-run against the final commit on 2026-12-14 (UTC); the figures
above are that run, not an earlier one.

Before this phase the TypeScript suite was 349. It is now 404: **55 new tests,
no test removed, weakened, skipped or rewritten.** The 349 all still run.

One note on method, because it nearly produced a false failure. Running the
Python suite with the machine's system interpreter reports *34 failed*; that
interpreter has no `pytest-asyncio`, so every async test errors at collection.
Run inside `engine/.venv`, which is the project's environment, the same suite is
**123 passed**. The failing figure is an artefact of the wrong interpreter and
is recorded here so nobody rediscovers it as a regression.

The deployed run was made against the **dedicated test desk**, not the
operator's desk:

| Id | Check | Result |
|---|---|---|
| E1 | unauthorized engine → desk | 403 `desk-not-authorized` |
| E2 | unauthorized engine, second desk | 403 `desk-not-authorized` |
| E3 | unknown desk gets the identical answer | 403 `desk-not-authorized` |
| A0 | authorized poll | 200, `work=none` |
| F | proposal to an unbound authorized desk | 422 `desk-not-bound` |
| B | identical proposal replays | 422 `desk-not-bound` |
| C | same id, different trade | 422 `idempotency-conflict` |

E3 returning a byte-identical answer to E1/E2 is what closes the enumeration
oracle: an unauthorized desk and a non-existent one are indistinguishable.

---

## 6. Preview URLs — configuration readback

Master 03.1 set `previewUrls: false` in `cloudflare.config.ts` but could only
show that preview hostnames 404. That is weaker than it sounds: a 404 is also
what an unconfigured hostname returns.

This phase read the **deployed** setting from Cloudflare's own API — the same
API the dashboard renders:

```
cf workers get --worker et-scalp
  subdomain.enabled            = true
  subdomain.previews_enabled   = false          <-- authoritative
  subdomain.preview_url_suffix = "-et-scalp.stowentechnologies.workers.dev"
```

This is stronger evidence than a dashboard screenshot, not a substitute for one:
it is the stored account-level setting, read back from source.

Probes against the **correct** preview hostname for the live version
(`5528cea8-et-scalp.stowentechnologies.workers.dev`, suffix confirmed above),
re-run 2026-12-14 (UTC):

| Host | Path | Status |
|---|---|---|
| preview | `/` | 404 (Cloudflare error page) |
| preview | `/api/engine/poll` | 404 |
| preview | `/bot` | 404 |
| production | `/api/engine/poll` | 405 (our Worker) |
| production | `/bot` | 307 → `/login` (our Worker) |

**A statement worth making plainly:** a Cloudflare preview URL serves the *same*
Worker with the *same* bindings. If previews were enabled they **would** reach
the production token, D1 and Durable Objects. Disabling them is the mitigation;
there is no isolation to rely on. That is why the setting is the control, and
why it is now read back from Cloudflare rather than asserted from a repo file.

**Also found:** `observability.enabled` is `false` on this Worker, which
explains why `cf observability tail` captured no events during the Master 03.1
500 investigation. Not changed in this phase — changing production observability
settings is outside this brief — but recorded, because it is the reason that
investigation had to proceed by deploying a temporary diagnostic instead.

---

## 7. Deployed production tests A, D and G

### 7.1 Status: NOT RUN — blocked

**Tests A, D and G were not executed. No substitute result is offered for
them.** Local runs of the equivalent checks exist from Master 03.1 and are
*not* reproduced here as production evidence, because they are not.

### 7.2 Why

A desk in this system is identified by its owner: the desk id *is* the operator's
user id, and a desk can only be bound by the authenticated operator — which is
the control Master 03 requires and this brief forbids weakening:

> An engine must never bind itself to a desk. Only the authenticated operator
> can change the desk's binding configuration.

A, D and G all need a **bound** desk. Binding one needs an operator session in
a browser. The only session that existed on the deployed Worker during this
phase belonged to `charles020600@gmail.com` — the user's **ordinary operator
account** — and using it would have meant binding, trading on and journalling
against the user's real desk, which this brief forbids:

> Use a dedicated, authorized test desk. Do not modify or risk the user's
> ordinary trading desk.

The user confirmed this decision explicitly: *do not sign in using the ordinary
operator account or bind the ordinary desk for acceptance testing; keep A, D and
G marked NOT RUN.*

There is no administrative path around it, and this was checked rather than
assumed: the repository's scripts are `create-operator.mjs` and `migrate.mjs`
only, and nothing in the codebase writes a desk binding outside the
session-authenticated route. Writing one directly into Durable Object storage
would bypass precisely the authorization control under test.

### 7.3 What the same deployed run *did* verify

`engine/scripts/verify_deployed.py`, re-run against version
`5528cea8-26ee-4692-b525-e0d9179d3980` on **2026-12-14, 06:28:29Z → 06:28:36Z**,
using the **dedicated test desk** (id redacted; first six characters `d809bf…`)
and never the operator's desk:

| Id | Check | Observed |
|---|---|---|
| E1 | proposal from an engine with no grant | HTTP 403 `desk-not-authorized` |
| E2 | same, a second unauthorized desk | HTTP 403 `desk-not-authorized` |
| E3 | a desk that does not exist at all | HTTP 403 `desk-not-authorized`, byte-identical |
| A0 | poll against the authorized test desk | HTTP 200, `work=none` |
| F | proposal to the authorized but **unbound** desk | HTTP 422 `desk-not-bound` |
| B | the identical proposal replayed | HTTP 422 `desk-not-bound` (same decision) |
| C | the same proposal id with a different trade | HTTP 422 `idempotency-conflict` |

**7 passed, 0 failed.** The script itself prints A, D and G as *skipped,
need a desk bound by the operator in the browser* — the tool reports them as not
run, and so does this report.

What this does and does not establish: authorization, the enumeration oracle
being closed, the unbound-desk refusal and idempotency conflict detection are
verified **on the deployed Worker**. Position opening, risk refusal and
engine-absence behaviour are verified **only by unit test and by the Master 03.1
local run**, and remain unverified in production.

### 7.4 To complete A, D and G later

1. Sign in to the deployed app as the dedicated test operator
   (`engine-test@et-scalp.invalid`; the password is in the file described in §9,
   not in this report).
2. On `/bot`, bind the desk, create a simulated paper account, enable bot
   controls, add a strategy profile and resume the bot.
3. Run `engine/scripts/verify_deployed.py --desk <test desk id> --bound
   --session-file <cookie file>`, and `--g` for Test G.

> **Updated 2026-12-14 (Master 03.3.1).** The deployment under test is now
> version `72e468b8-e283-4448-83ba-d1a114de6448`, which serialises the desk's
> state transitions, makes the heartbeat classification consistent, and adds
> deployed journal assertions to D3. A, D and G are unchanged in status —
> still NOT RUN, same blocker.
>
> **Updated 2026-12-14 (Master 03.3).** The deployment under test has moved on
> to version `92fc89fe-7d10-44b7-b33e-ae45c92ae311`, which adds a server-side
> engine-connectivity gate on proposal admission and a named risk control on
> the desk's stored record. A, D and G are unchanged in status — still NOT RUN,
> same blocker. See
> [`MASTER-03.3-CONNECTIVITY-AND-RISK-ENFORCEMENT-REPORT.md`](MASTER-03.3-CONNECTIVITY-AND-RISK-ENFORCEMENT-REPORT.md).
>
> **Updated 2026-12-14.** The harness these steps run was corrected in Master
> 03.2.1: the A2 assertion compared a response with itself and could not fail,
> Test D accepted any 400 or 422, and Test G did not exist. See
> [`MASTER-03.2.1-HARNESS-CORRECTION.md`](MASTER-03.2.1-HARNESS-CORRECTION.md).
> The bound tests now require `--session-file` and refuse to run without it.
4. Test G additionally: stop the Python agent, confirm no new entries are
   accepted while existing positions keep being managed, then restart it and
   confirm recovery.
5. Record the Worker version, UTC timestamps, HTTP statuses, position counts
   before and after, and journal entries.

A caution for whoever runs it: the deployed feed is live, so outside market
hours Test A is likely to be refused with `stale-quote` or `spread-too-wide`
rather than accepted. That is the admission gate working. It must be reported as
observed — **the test desk's spread limit must not be widened to force a pass.**

---

## 8. Browser verification of EnginePanel

### 8.1 Status: NOT RUN — blocked

The deployed `EnginePanel` was **not** inspected in a browser during this phase.
No claim about bound/unbound, connected/stale/absent, recovery, or accepted and
rejected proposal outcomes on the deployed UI is made here.

The blocker is the same one as §7: the panel's states are only observable on a
signed-in operator's desk, and the only available session was the user's
ordinary account.

### 8.2 What exists instead, and what it is worth

Master 03.1 ran a credential-exposure sweep against the **local** app with a
bound desk: rendered HTML (69,555 chars) contained no match for the operator
password or for `ENGINE_AGENT_TOKEN|agentToken|engine_desk_grant|x-engine-|
authorization`; `window.__NEXT_DATA__` was empty; `localStorage` (89,597 chars)
contained no match; `sessionStorage` was empty; the only JS-visible cookie was
`acb_nav_collapsed`, the session cookie being `HttpOnly`; the console carried no
errors.

**That is a local observation, not deployed browser verification**, and it is
not promoted to one here. It is reassuring about the component's source
behaviour and nothing more. The brief's requirement — *confirm that engine
credentials and authorization data are not exposed to the browser* on the
deployed app — is unverified.

One fact does carry over without a browser, because it is server-side and was
read from the deployment: `ENGINE_AGENT_TOKEN` exists only as a Worker secret
(§10). No code path returns it to a client, and no diagnostic endpoint exposes
it. That is design evidence, not observation.

---

## 9. Test operator, grants and cleanup

### 9.1 What this phase created in production

| Thing | Where | Status |
|---|---|---|
| Test operator `engine-test@et-scalp.invalid` | deployed D1 `et-scalp-auth` | **retained** |
| Its desk (`d809bf…`) | implied by the user id | **retained**, never bound |
| Grant `default → d809bf…` | `engine_desk_grant` | **retained** |
| Generated password | scratchpad file outside the repository | **retained** |

### 9.2 What remains, and exactly why

All four are deliberately retained, under the brief's allowance: *if anything
must remain, document exactly what remains and why.*

They are the only means by which the blocked acceptance tests of §7 and §8 can
be completed without touching the user's ordinary desk. Deleting them now would
destroy the dedicated test identity the brief asks for and force it to be
rebuilt, with a new password, before acceptance can be finished.

Three things bound the risk:

- The account is an operator of an empty, unbound desk with no accounts, no
  strategies and no positions. It has no privilege over the user's desk; the
  authorization model is per-desk and was verified deployed (E1–E3).
- `.invalid` is a reserved TLD (RFC 2606). The address can never receive mail,
  so the account cannot be recovered or reset by anyone through email.
- Revoking it is one statement and one command, and needs no code change:

```sql
DELETE FROM engine_desk_grant WHERE desk_id = '<test desk id>';
DELETE FROM user WHERE email = 'engine-test@et-scalp.invalid';
```

### 9.3 What was removed

- `test-operator.txt` and `test-desk-id.txt` — the **local** Master 03.1 test
  credentials. Deleted; the local dev database is disposable and they had no
  further use.
- `dev.vars.backup` — a stale copy of `.dev.vars`. Deleted; the live file
  exists and is git-ignored.

### 9.4 The production grant was *not* touched

Read back from the deployed database after cleanup:

| `engine_id` | desk (first 6) | note |
|---|---|---|
| `default` | `ec1488…` | Master 03.1 initial grant |
| `default` | `d809bf…` | Master 03.2 temporary production test desk |

**Exactly two rows. The intended production authorization grant (`ec1488…`)
survives.** This was verified by query, not by assumption.

---

## 10. Security and secret hygiene

| Item | Evidence | Result |
|---|---|---|
| No secret value in this report | written without one | ✅ |
| No password printed in chat or any report | — | ✅ |
| Deployed secrets exist as Worker secrets | `cf workers secrets list --worker et-scalp` | `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `ENGINE_AGENT_TOKEN`, `OANDA_ACCOUNT_ID`, `OANDA_API_TOKEN` — **names only, no values returned** |
| `.dev.vars` and `engine/.env` untracked | `git ls-files` lists only the `.example` files | ✅ |
| `.gitignore` covers them | lines 11–12, 26 | ✅ |
| Desk ids redacted here | first six characters only | ✅ |
| Error bodies leak nothing | `boundary.test.ts`, `deskCall.test.ts` | no message, stack, desk id, price, balance or position ids |
| Log lines leak nothing | `boundary.test.ts` | method, path and error class only — no desk id, no `proposalId` |

The test operator's **email** appears in the Master 03.1 report. That is an
identifier at a reserved TLD, not a credential, and it is deliberate: the
account has to be nameable for §9's revocation to be actionable.

**Still outstanding from an earlier audit, unchanged by this phase:** the
operator password that was echoed into a terminal scrollback in an earlier
session is still burned and still needs rotating (audit item W4). It is not used
anywhere in this phase's work.

---

## 11. Known limitations and open blockers

| # | Item | Class | State |
|---|---|---|---|
| 1 | Deployed Test A (one entry, idempotent retry) | Deployed integration | **NOT RUN** — needs the test-operator sign-in (§7) |
| 2 | Deployed Test D (risk-invalid refusal) | Deployed integration | **NOT RUN** — same |
| 3 | Deployed Test G (agent stopped, then recovery) | Deployed integration | **NOT RUN** — same |
| 4 | Deployed EnginePanel states and credential sweep | Browser verification | **NOT RUN** — same (§8) |
| 5 | Cloudflare **dashboard** view of preview URLs | Manual confirmation | **PENDING MANUAL CONFIRMATION** — see below |
| 6 | Worker `observability.enabled` is `false` | Configuration readback | Observed, not changed — outside this brief |
| 7 | Test operator and temporary grant retained | Cleanup | Deliberate, documented, revocable (§9) |

**On item 5.** The preview-URL setting was read back from Cloudflare's own API —
`subdomain.previews_enabled = false`, the stored account-level value, from the
same API the dashboard renders (§6). That is **verified API evidence** and it is
recorded as such. It is *not* recorded as the dashboard confirmation the brief
asks for: the dashboard requires a Cloudflare sign-in, which was not performed,
so the visual confirmation remains an **unresolved manual blocker**. The two are
kept apart deliberately rather than one standing in for the other.

**None of items 1–4 is a known defect.** They are unobserved behaviours. The
difference matters and is the reason this report marks the phase blocked rather
than complete.

---

## 12. Commits

All on `feature/python-engine-foundation`. `main` is untouched at `9c10f72`.

| Hash | Subject |
|---|---|
| `51acf3d` | fix(desk): close the ledger-pruning race and complete the error boundaries |
| `4501457` | fix(desk): parse the request URL inside the error boundary, not beside it |
| *(this report)* | docs(engine): record the Master 03.2 acceptance evidence and blockers |

The final hash is omitted above for the obvious reason that writing a commit's
own hash into the commit is impossible; it is given in the closing summary and
in the branch log.

**Deployed version:** `5528cea8-26ee-4692-b525-e0d9179d3980`, deployed
2026-12-13T22:38:55Z, serving 100% of traffic, built from `4501457`.

---

## 13. Verdict

**Master 03.2: BLOCKED on acceptance.**

Implementation, testing and deployment are complete:

- The ledger pruning race is closed inside the function under test, with the
  race reproduced by a failing-without-the-fix test and 14 tests around it.
- The error boundaries are complete, including the refinement from code review,
  and an unreachable desk is now reported as an **unknown outcome** rather than
  a rejection — with a safe-retry instruction that idempotency makes true.
- 404 TypeScript tests, 123 Python tests, a clean typecheck and a clean
  production build, all re-run against the final commit. 55 tests added, none
  removed, weakened, skipped or rewritten.
- 7 deployed checks pass against the live Worker on the dedicated test desk.
- Preview URLs are disabled, read back from Cloudflare's API.

Acceptance is incomplete: deployed tests A, D and G and the deployed browser
verification were not run, and the Cloudflare dashboard confirmation was not
obtained. Each is blocked on a sign-in that was deliberately not performed, and
each is recorded above as not run rather than inferred from a local equivalent.

**Master 04 has not been started and requires separate approval.** No MT5,
Exness, broker integration, strategy development or live execution work was
begun. Execution remains PAPER ONLY.
