# Master 03.2 — Final reliability corrections and production acceptance

**Branch:** `feature/python-engine-foundation`
**Worker:** https://et-scalp.stowentechnologies.workers.dev
**Deployment under test:** version `88a7ff4f-e3fd-46e0-9ce4-83075b2943ae`
**Date:** 2026-12-13 (UTC)
**Execution mode:** PAPER ONLY. No broker order was placed. No live credential was used.

> **Status: DRAFT — deployed tests A, D and G, the browser verification and the
> cleanup are not yet filled in.** Every section below marked *pending* is
> exactly that; nothing unverified has been written up as a pass.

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

`src/lib/desk/boundary.test.ts` (11 tests):

| Test | Asserts |
|---|---|
| throw during init / owner lookup / storage read / storage write / decision | each → controlled 500, identical body |
| body contents | no message, no stack, no proposal data, no account number |
| log contents | method, path and error class for an operator; no `proposalId` |
| success passes through | same `Response` object, untouched, nothing logged |
| ordinary 400 / 404 / 405 / 422 | left alone — expected refusals keep their meaning |
| non-Error thrown | handled |
| synchronous throw | handled |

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

**Result: 32 passed, 0 failed.**

---

## 5. Regression suite — actual totals

| Suite | Command | Result |
|---|---|---|
| TypeScript unit tests | `npx vitest run` | **400 passed, 0 failed** (13 files) |
| Python unit tests | `pytest -q` (engine) | **123 passed, 0 failed** |
| Type check | `npx tsc --noEmit` | **clean** |
| Production build | `npm run build` | **Build complete** |
| Deployed integration | `engine/scripts/verify_deployed.py` | **7 passed, 0 failed** |

Before this phase the TypeScript suite was 349. It is now 400: **51 new tests,
no test removed, weakened, skipped or rewritten.** The 349 all still run.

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
(`88a7ff4f-et-scalp.stowentechnologies.workers.dev`, suffix confirmed above):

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

*Pending.*

---

## 8. Browser verification of EnginePanel

*Pending.*

---

## 9. Test operator and cleanup

*Pending.*

---

## 10. Security and secret hygiene

*Pending — to be re-confirmed after cleanup.*

---

## 11. Known limitations

*Pending.*

---

## 12. Commit hashes

*Pending.*

---

## 13. Verdict

*Pending.*
