# ET Scalp — Master 02 completion report

Engine protocol, authentication and Python agent foundation.

| | |
|---|---|
| Branch | `feature/python-engine-foundation` |
| Implementation commit | `a6e27f399a839352a1c0343090d6fc8017a439f9` (`a6e27f3`) |
| `main` | Untouched, still `9c10f72` |
| Base audit | `docs/MASTER-01-AUDIT.md` |

---

## 1. Executive summary

The Worker and a Python engine on the operator's laptop can now authenticate
to each other and exchange a request. They exchange nothing else. The agent
asks whether there is work; the Worker answers that there is none. That is the
deliverable in full, and it is deliberately the whole of it.

No proposal is generated, submitted or accepted. No broker library is
installed, imported or referenced. No order path exists on either side, and
the absence is asserted by tests rather than promised in prose.

Three decisions are worth reading before the detail, because each went against
the shorter version of itself:

**Replay protection is D1, not a Map.** A Worker runs many isolates, so a
module-scope `Map` is not merely non-durable — it is wrong, because the same
nonce replayed against a different isolate would be accepted. It is also the
wrong shape: any "check if it exists, then store it" has a window for a
concurrent duplicate. The claim is one `INSERT OR IGNORE` against a primary
key, which removes the window instead of narrowing it.

**The nonce is claimed last, after the token is verified.** Claiming first
would let anyone who can reach the route fill our D1 with rows at one request
each. There is a test asserting an unauthenticated request leaves the store
untouched.

**The proposal route validates before it refuses.** Refusing first is one line
shorter and makes the endpoint useless: a well-formed proposal and a malformed
one would get the same answer, and an engine author would learn nothing until
the phase that accepts them.

---

## 2. Files created

25 files.

**Contract and verification (TypeScript)**

| File | Lines | Purpose |
|---|---|---|
| `src/lib/engine/types.ts` | 313 | The wire contract, free of React and desk state |
| `src/lib/engine/verify.ts` | 263 | Token, envelope, clock and replay verification |
| `src/lib/engine/proposal.ts` | 230 | Strict proposal validation |
| `src/lib/engine/heartbeat.ts` | 143 | Last-seen record and the five connectivity states |
| `src/lib/engine/verify.test.ts` | 63 tests | |
| `src/lib/engine/proposal.test.ts` | 65 tests | |

**Worker routes**

| File | Purpose |
|---|---|
| `src/app/api/engine/poll/route.ts` | Agent polls; answers "no work" |
| `src/app/api/engine/proposal/route.ts` | Validates, then refuses with 501 |
| `src/app/api/engine/status/route.ts` | Operator-session status |

**Database**

`drizzle/0002_engine_protocol.sql` — `engine_nonce` and `engine_heartbeat`.

**Python engine**

`engine/pyproject.toml`, `engine/README.md`, `engine/.env.example`,
`engine/src/et_engine/{__init__,__main__,config,protocol,client,agent,api,logging_config}.py`,
`engine/tests/{test_config,test_protocol,test_agent}.py`.

`__main__.py` is one file beyond the brief's structure: without it the package
is a library nobody can start. It is wiring only.

**Documents**

`docs/ENGINE-PROTOCOL.md` (471 lines), this report.

## 3. Files modified

One: `.gitignore`, eleven lines added for the Python environment, its secrets
and its caches.

**Nothing else in the repository was touched.** No existing module, route,
reducer, test or configuration file was edited — verified by `git diff --stat`
against the commit, which reports exactly `1 file changed, 11 insertions(+)`
alongside 25 additions.

---

## 4. Final protocol design

Full contract in `docs/ENGINE-PROTOCOL.md`. The shape:

- **Outbound only.** The laptop initiates every exchange; the Worker never
  dials it. No inbound port, no tunnel, no CORS for engine traffic, no Private
  Network Access dependency. Those problems are absent rather than solved.
- **Three endpoints.** `/api/engine/poll` and `/api/engine/proposal` take the
  agent token; `/api/engine/status` takes the existing operator session. Two
  authentication systems that deliberately do not overlap — accepting the agent
  token on `/status` would let anything holding it read the desk, and accepting
  a session on `/poll` would let a browser impersonate the engine.
- **Envelope in headers**: `authorization`, `x-engine-timestamp` (digits-only
  epoch ms), `x-engine-nonce` (32 lowercase hex), `x-engine-request-id`.
- **Polling**: 30 s normal, server-directed; 5 s backoff base doubling to a
  300 s ceiling with up to 20 % subtractive jitter. The agent never polls
  faster than its own floor whatever the Worker asks for.
- **Proposals**: defined and validated, refused with 501.

## 5. Authentication implementation

`ENGINE_AGENT_TOKEN`, minimum 32 characters, bearer over HTTPS, held in exactly
two places: a Worker secret and `engine/.env`.

Comparison is `timingSafeEqual` in `verify.ts`: both values HMAC-SHA256'd under
a random per-isolate key, digests compared with a fixed 32-iteration XOR
accumulation.

**Stated honestly, as the brief asked.** The loop is genuinely independent of
its inputs, and because the digests are fixed-length it leaks nothing about the
token's *length* either — which an `a.length === b.length` guard hands over
immediately. What is **not** claimed is that WebCrypto's HMAC is formally
constant-time; it is not specified to be, in workerd or in Node. What the
construction guarantees is that any remaining variation is over data the
attacker cannot predict or control.

`crypto.subtle.timingSafeEqual` exists in workerd and would be the obvious
choice. It does not exist in Node, where the tests run, and a security
primitive exercised only in production is not an improvement.

**Evidence.** Thirteen comparison tests cover identical strings, differences in
the first, middle and last character, shorter, longer, empty and 10,000-character
inputs, and non-ASCII. A wrong token and a wrong-length token both return
`invalid-token`, asserted, so the reason code cannot become a length oracle.
There is no wall-clock timing assertion, and the test file says why: it would
pass on a quiet laptop, fail in CI under load, and be deleted within a month.

## 6. Replay protection: storage and concurrency

**Storage:** D1, `engine_nonce`, `nonce TEXT PRIMARY KEY`.

**The claim is the insert.** `INSERT OR IGNORE` reports `changes = 1` for the
request that won and `0` for one that lost. There is no read-then-write window.

**Concurrency evidence:** `verify.test.ts` fires twelve simultaneous claims of
one nonce through `d1NonceStore` and asserts exactly one winner and eleven
losers, and separately that eight concurrent distinct nonces all succeed. The
fake models SQLite's atomicity. What that proves is that the store reads the
guarantee correctly; it cannot prove SQLite keeps its own promise, and does not
claim to.

**Window arithmetic:** ±120 s skew, 300 s retention. Retention must exceed
*twice* the skew, not half of it — a request stamped two minutes in the future
is accepted now, so its nonce must still be on file two minutes from now when a
replay would also be inside the window. Four minutes is the floor.

**Expiry is measured from the Worker's clock,** never the request's, so a
request stamped in the past cannot buy itself a shorter retention and a second
life. Asserted.

**Sweep:** `DELETE ... WHERE expires_at < ?` rides in the same batch as the
insert, so it cannot land between the halves of another claim. One batch per
claim, asserted.

**Fails closed:** an unreachable or unintelligible store throws, and the
request is refused with `nonce-store-unavailable` (503). Two tests, one at the
store and one end to end through the verifier.

## 7. Python architecture

| Module | Role |
|---|---|
| `config.py` | Validated at startup. No third-party dependency |
| `protocol.py` | Envelope and response parsing. No HTTP, so it tests without a socket |
| `client.py` | httpx, outbound. Six-way failure taxonomy |
| `agent.py` | The loop: poll, classify, back off, recover, stop |
| `api.py` | FastAPI health on loopback. No CORS, no docs endpoints |
| `logging_config.py` | Redaction filter at the handler |

Dependencies: `httpx`, `fastapi`, `uvicorn`; dev `pytest`, `pytest-asyncio`.
Mocking uses `httpx.MockTransport` rather than a library, so there is one less
package on the operator's machine.

**Redaction is central, not per call site.** A rule every log line must
remember is one that the exception handler added at 2 a.m. will forget. Two
tests cover the token arriving through the format string and through `args`.

**Loopback is enforced twice:** `config.py` refuses any other host, and
`api.py` checks again at the moment of binding. Four routable addresses are
tested as refusals.

**No strategy, not even a placeholder** — a stub is a thing that gets switched
on by accident.

## 8. Worker route behaviour

**`POST /api/engine/poll`** — verify, record heartbeat, return
`{work: "none", serverTime, nextPollSeconds, requestId, ingestionEnabled: false}`.
Creates no task, generates no signal, touches no desk.

**`POST /api/engine/proposal`** — verify envelope, validate proposal, then
refuse. A malformed proposal gets 400 naming the field; a valid one gets **501
`ingestion-disabled`**. 501 rather than 403 because the request was correct and
the caller is permitted to make it — that tells an engine author to keep the
payload and wait rather than go hunting for a permission to fix. No code path
from this file reaches a Durable Object.

**`GET /api/engine/status`** — operator session required; 401 otherwise.
Returns the five-state connectivity, last-seen, agent-reported version and
state (length-capped, display only), poll count, and two literal `false`
flags. Never returns the token, its length, or any part of it.

## 9. Security decisions

| Decision | Reasoning |
|---|---|
| Nonce claimed after token verification | Otherwise an unauthenticated caller is a write amplifier against our D1 |
| `invalid-token` for wrong *and* wrong-length | A separate code would be a length oracle |
| `no-token-configured` is 503 | The fault is ours; point the operator at the Worker, not the laptop |
| Redirects not followed | Following one re-sends the bearer token to wherever it points |
| HTTPS enforced except loopback | The token travels in clear text otherwise |
| Agent-reported strings capped, never read by a decision | They are untrusted input wearing valid credentials |
| Heartbeat failure swallowed, nonce failure refused | A display outage must not become a trading one; a replay check that cannot answer must not guess |
| `ENGINE_AGENT_TOKEN` not declared in `cloudflare.config.ts` | A declared secret is a *required* one and blocks every unrelated deploy until set |
| No CORS anywhere | Nothing is meant to call across origins, so there is nothing to permit |
| No OpenAPI/docs endpoints on the local service | They are a map of the service for anything on that machine |

## 10. Test results

Exact counts, from runs made for this report.

| Suite | Result |
|---|---|
| Original TypeScript (5 files) | **113 passed** |
| `src/lib/engine/verify.test.ts` | **63 passed** |
| `src/lib/engine/proposal.test.ts` | **65 passed** |
| **TypeScript total (7 files)** | **241 passed, 0 failed** |
| **Python (3 files)** | **95 passed, 0 failed** |

The 113 original tests were not edited, weakened or removed. They were run in
isolation (`vitest run src/lib/sim src/lib/desk src/lib/exness src/components`)
and reported 5 files, 113 passed, which is the same count as before this work.

Two tests written against the brief's list **failed on first run** and were
changed rather than forced to pass, because they were testing something
unreachable: `Headers` strips surrounding whitespace to spec, so a padded
timestamp arrives already trimmed, and it rejects a value containing a newline
outright. Both findings are now documented — in a test that asserts the
platform behaviour, in the protocol document, and here. The verifier's strict
patterns were kept regardless, as the layer that holds if it is ever called
with headers that did not come from a parsed HTTP request.

## 11. Type-check and build

| Check | Command | Result |
|---|---|---|
| Types | `npx tsc --noEmit` | Clean, no output |
| Build | `npm run build` | `Build complete.` |

The project has no lint script (`package.json` defines `dev`, `build`, `start`,
`deploy`, `test`, `test:watch`, `typecheck`, and the db/auth helpers). No
linter was invented for this phase. No Python linter is configured either;
`.gitignore` anticipates `ruff` for whenever one is added.

## 12. Git

Branch `feature/python-engine-foundation`. Implementation commit
`a6e27f399a839352a1c0343090d6fc8017a439f9`. This report lands in the commit
immediately after it, which is why its own SHA is not quoted here — a document
cannot contain the hash of the commit that contains it.

## 13. `main` untouched

`main` is still at `9c10f72` ("Open trades in the view the screen can actually
show"), unchanged since before Master 01. Nothing was committed to it, nothing
was rebased onto it, and nothing was force-pushed anywhere.

## 14. No trading execution introduced

Asserted by tests, not by assurance:

- `TestNothingTrades::test_no_module_in_the_package_imports_a_broker_library`
  parses every module in `et_engine` with `ast` and asserts none imports
  `MetaTrader5`, `mt5`, `exness`, `ccxt` or `ib_insync`. Parsed rather than
  grepped, so a comment cannot cry wolf.
- `test_the_client_exposes_no_way_to_submit_anything` asserts `WorkerClient`'s
  public surface is exactly `{poll, aclose}`.
- `test_five_polls_reach_only_the_poll_endpoint` asserts the set of URLs the
  agent touched over five cycles is exactly the poll endpoint.
- `test_the_package_exposes_no_order_function` asserts no module exposes
  `place_order`, `send_order`, `submit_proposal`, `execute` or
  `close_position`.

On the Worker side: `EngineStatus.ingestionEnabled` and `wouldOpenPositions`
are typed as the literal `false`, so turning either on is a type error until
the phase that is allowed to.

The paper signal generator, the trading loop, the reducers, the risk rules and
the desk state are untouched. No `ingestProposal` command exists. No engine
binding flag exists. Both belong to Master 03.

## 15. Known limitations

1. ~~Nothing has been exercised against a deployed Worker.~~ **Closed on
   2026-12-11** — see §19. The channel has now run against both the local dev
   server and the deployed Worker, with a real nonce, a real replay refusal
   and a real heartbeat row in each database.
2. ~~The migration has not been applied.~~ **Closed.** `0002` is applied to
   the local D1 and to `et-scalp-auth`
   (`35678b18-55a4-406e-99e1-697dc4009cc3`).
3. ~~`ENGINE_AGENT_TOKEN` is not declared.~~ **Closed.** The secret was set on
   the Worker first, then declared, in that order. Declaring it is also what
   lets the local loader read it from `.dev.vars`, which is what made the
   local end-to-end test possible: undeclared keys are deliberately ignored.
4. **One heartbeat row, keyed `default`.** The agent has no identity of its own;
   the token is the authority and there is one token. Per-agent identity is
   Master 03's problem if a second agent ever exists.
5. **`readStatus` casts past `D1Like`** to reach `.first()`. The structural
   interface covers `prepare`/`batch` and not the read path. Contained to one
   line and commented, but it is a cast.
6. ~~No deploy.~~ **Closed.** Deployed as version
   `85144963-5a1d-4389-b864-829302bebd63`.
7. ~~The agent has not run for a sustained period.~~ **Closed on 2026-12-11**
   — see §20. 131 consecutive polls over roughly 68 minutes, no backoff, and
   a nonce table that did not grow. Recovery after an outage is still proven
   only by unit tests: nothing failed during the run, so nothing recovered.
8. **`__main__.py` has no test.** It is wiring, and it has now been executed,
   but nothing asserts its behaviour.

## 16. Outstanding risks

| | Risk | Standing |
|---|---|---|
| R1 | Two writers to desk state | **Closed** by Master 01 §10.1. The engine proposes and holds no position |
| R2 | The laptop is off | Open by design. Degraded mode is specified; enforcement is Master 03 |
| R3 | Browser-to-localhost / PNA | **Closed** by the outbound-only decision. Nothing calls localhost from a page |
| R4 | Session cookie cannot authenticate the engine | **Closed.** Separate credential, separate routes, no overlap |
| R5 | MT5 is Windows-only and synchronous | Not yet relevant. Master 04 |
| R6 | Symbol mapping across two brokers | Not yet relevant. Proposals are validated against the desk's canonical table today |
| R7 | Clock skew | **Mitigated.** ±120 s window, drift measured every poll and warned at half the limit |
| W1 | No per-email rate limit on sign-in | Still open. Master 08 |
| W2 | `previewUrls` not disabled | Still open, and now matters more: preview hostnames would also serve `/api/engine/*` |
| W3 | No security headers | Still open. Master 08 |
| W4 | Operator password needs rotating | Still open, and the operator's to do |

**W2 is worth promoting.** It was a minor finding when the Worker served only a
session-gated desk. It is less minor now that the same Worker carries two
token-authenticated routes: a preview hostname nobody is watching serves them
too. It should move up rather than wait for Master 08.

## 17. The components communicate and exchange no proposals

Both halves of that sentence are evidenced.

**They can communicate.** The agent builds an envelope the Worker's own
patterns accept — `test_protocol.py` asserts the nonce and request id against
regexes restated from `types.ts`, so a change on either side fails on one of
the two copies. The client sends all four headers, asserted from the
transport's view of the request. The Worker's verifier accepts a well-formed
request and returns typed metadata, asserted across 63 tests.

**They exchange nothing.** The poll response is `work: "none"` with
`ingestionEnabled: false`, typed as literal `false`. The agent's successful
path logs and waits. The proposal route answers 501 to every valid proposal.
Five polls in sequence touch exactly one URL and submit nothing, asserted.

That gap is now closed: §19 records the same assertions made against the
deployed Worker and its own D1.

## 18. Recommendation for Master 03

**The channel has run for real** (§19) **and has now run for an hour** (§20),
so both preconditions this section originally set are met. Nothing is
outstanding before Master 03.

**Master 03 should be ingestion and binding, and nothing else**: the
`ingestProposal` command, the `engine` field on `DeskData`, the per-desk
binding flag, and the status indicator on the desk. The engine should still
propose nothing real — a fixed test proposal behind a flag is enough to prove
the path. Keep strategy out of it; that is Master 05.

Two things to carry into it specifically:

- **The unbound-desk regression test is the important one.** A bound desk
  opening nothing is the new behaviour; an unbound desk continuing to run the
  paper generator is the existing product, and it is the one that breaks
  quietly.
- **One journal row, not one per tick.** A bound desk with no fresh proposal
  journals its refusal once. At 2.5 seconds, the naive version buries the
  journal inside an afternoon.

Awaiting architectural review. Master 03 is not started.

---

## 19. Live verification (2026-12-11)

Added after the report was first written. Every row below was run, not
reasoned about.

**Deployed version** `85144963-5a1d-4389-b864-829302bebd63`.
**Migration** `0002` applied to the local D1 and to `et-scalp-auth`
(`35678b18-55a4-406e-99e1-697dc4009cc3`).
**Secret** `ENGINE_AGENT_TOKEN` set with `cf workers secrets update
--type secret_text`, then declared.

### Against the local dev server

The real agent, not a test harness: two polls, thirty seconds apart, 200
each time. The heartbeat row read back `default / 0.2.0 / idle /
poll_count 2` — which also proves the agent-reported version and state
survive the round trip and are stored capped.

| Case | Result |
|---|---|
| No token | 401 `missing-authorization` |
| Wrong token | 401 `invalid-token` |
| Same nonce twice | 200, then 409 `replayed-nonce` |
| Timestamp 5 minutes old | 401 `timestamp-outside-window` |
| `/status` without a session | 401 `unauthenticated` |
| Well-formed proposal | **501 `ingestion-disabled`** |
| Stop on the wrong side | 400, naming `stopLoss` |
| Already expired | 400, naming `expiresAt` |
| Unknown symbol | 400 `unknown-symbol` |

### Against the deployed Worker

| Case | Result |
|---|---|
| No token | 401 `missing-authorization` |
| `/status` without a session | 401 `unauthenticated` |
| `/preview/*` | 404 — the throwaway harness is not in the build |
| Valid poll | 200, `work: "none"`, `ingestionEnabled: false` |
| Same nonce replayed | **409 `replayed-nonce`** |

The replay refusal is the important one. Before this it rested on a fake D1
modelling SQLite; it now rests on SQLite.

### Two corrections this exposed

**The documented command for setting the secret was wrong.** `cf secret put`
is not a command in this CLI version — it fails with "Unknown commands" and
sets nothing, so the token appeared to be set and was not. Corrected in
`engine/README.md`, `docs/MASTER-01-AUDIT.md` and `cloudflare.config.ts`,
where the same wrong spelling was already standing against the Exness
secrets and would have failed the same way later.

**The dev server binds IPv6 only.** `localhost:3001` and `[::1]:3001` answer;
`127.0.0.1:3001` does not. This affects local testing only — the deployed
Worker is reached by name — but it is why `engine/.env` should use
`localhost`, not `127.0.0.1`, when pointed at `vite dev`. It does not change
the rule that the engine's own FastAPI service binds `127.0.0.1`.

---

## 20. Sustained run (2026-12-11)

The hour-long run §18 asked for, against the deployed Worker. Figures read
from production D1.

| | |
|---|---|
| Polls | **132** recorded, **131** from the agent (one was a manual check) |
| Duration | ~68 minutes of continuous polling |
| Cadence | 31.0 s measured between consecutive polls; 30.9 s mean over a 17-poll stretch |
| Backoff | None. 131 polls at 31 s accounts for the whole elapsed time |
| Agent state | `0.2.0`, `idle` throughout |
| Nonce rows | **10**, start to finish, no growth |

### The nonce table is the result that matters

Ten rows is not approximately right — it is the only arithmetically correct
answer. A 300-second TTL divided by a 30-second cadence is ten live claims
at any instant, and that is what the table held after an hour, exactly as it
held after five minutes. The sweep rides inside each claim's batch and is
doing its job.

This was the failure most likely to go unnoticed. A sweep that silently did
nothing would look identical over a five-minute test and would show up weeks
later as a table nobody was watching.

### A property the run exposed

The sweep is claim-driven, so **it does not run while the engine is idle**.
Five minutes after the agent stopped, all ten rows had expired and all ten
were still present; they are removed by the next claim, not by a timer.

This is not a bug — an expired row still correctly blocks reuse of its
nonce, so the behaviour is conservative in the safe direction — but it means
the table is bounded *while traffic flows*, not absolutely. The bound is one
TTL's worth of rows, left behind until the engine next polls. Worth knowing
before anyone reads a non-empty table at rest as a leak.

### Connectivity states

| Age of last heartbeat | State |
|---|---|
| During the run | `connected` |
| 125 s after the last poll | **`stale`** |
| 321 s after the last poll | **`absent`** |

Both transitions landed where `ENGINE_STALE_SECONDS = 120` says they should:
`connected` to 120 s, `stale` to 240 s, `absent` beyond.

**Stated precisely:** these are computed from the stored `last_seen_at` using
the same thresholds `classify()` uses, not read back through
`/api/engine/status`, which requires an operator session this check did not
hold. `classify()` itself is covered by unit tests. So the live evidence is
that the *data* the classifier reads crosses the boundaries correctly; the
classifier's own arithmetic is proven separately rather than end to end.

### What this run did not prove

Nothing failed, so nothing recovered. Backoff, the auth-failure ceiling and
reconnection after an outage remain proven by unit tests only — a clean run
cannot exercise them by definition. Inducing a failure deliberately would be
the way to close that, and it is not required before Master 03.

A first attempt at watching the transitions used a shell script whose
`last_seen_at` parse returned empty, so it reported `absent` for every
sample regardless of age. The figures above come from the re-measurement
after that was caught, not from that script.
