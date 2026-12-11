# Master 03 — proposal ingestion, desk binding and paper execution

Branch `feature/python-engine-foundation`. Execution mode: **paper only**. Nothing
in this phase places, routes, or reconciles a real order, and nothing in it can.

---

## 1. Scope

A desk can now be **bound** to the Python engine. A bound desk stops generating
its own signals and opens simulated positions only from proposals the engine
sends and the desk accepts. An unbound desk is unchanged in every respect.

Four things were built: desk-side engine state and binding; proposal admission
with deduplication; the bound/unbound split in the advance loop; and the three
Worker routes that carry it. Plus the operator UI, a Python test fixture, and
58 new tests.

## 2. What a proposal is, and what it is not

A proposal is a **suggestion**. The engine proposes; the desk decides. Python
never opens, manages or closes a position, and the client has no method that
could — `submit_proposal` posts to a route that hands the payload to a desk
which is free to refuse it, and routinely does.

This is not a formality. Of the sixteen rejection reasons the desk can return,
fourteen are reachable by a proposal that is perfectly well-formed and
perfectly authenticated.

## 3. Four authorities

| Authority | Settles | Where |
|---|---|---|
| Agent token | *Is this our engine?* | Edge |
| Schema | *Is this well-formed?* | Edge |
| Desk id | *Which operator's desk?* | Edge (existence), desk (match) |
| The desk's own rules | *Should this happen?* | Durable Object |

Authentication says who sent it and nothing about whether it should happen. The
central instruction of this phase — *do not trust a proposal because it came
from the authenticated Python engine* — is implemented as the fourth row, and
it is the row that does the work.

## 4. Binding is the operator's, and only the operator's

- A successful poll does **not** bind a desk.
- The agent token cannot bind a desk.
- There is no request an engine can make that changes a binding.

`setEngineBinding` travels over the session-authenticated desk route, from a UI
control that requires a second, explicit confirmation and states the
consequences in both directions before the operator commits.

An agent *can* write exactly one thing: `recordEngineSeen`, a timestamp, via
the poll route. It is deliberately the only write, and it binds nothing.

## 5. Which account — the decision, and why

**The proposal does not name an account.** This was the one genuinely open
design question in the phase, and it was settled against the obvious answer.

A desk holds several accounts. The built-in generator falls back to the first
eligible one. Adding `accountId` to the proposal contract would have been
easy and would have let an external service choose which of the operator's
accounts to trade — including one they were not looking at, under limits that
are not the ones on screen.

So: the desk uses `selectedAccountId`, which is explicit operator
configuration, or it refuses. The generator's silent fallback is removed for
the proposal path (`allowAnyEligibleAccount: false`), which means an ineligible
selected account produces an explicit `no-eligible-account` rejection rather
than a quiet trade somewhere else. Pinned by a test.

## 6. The bound/unbound split

`advance()` **branches** rather than filters:

```ts
if (botState === "Running" && engine.bound) {   // degraded-state bookkeeping
} else if (botState === "Running") {            // generateSignals, unchanged
}
```

A bound desk calling `generateSignals` and discarding the result would still
consume the cooldowns, the per-hour counters and the per-minute counters — so a
proposal arriving a moment later would be refused by a limit a coin flip had
just spent. There is a test for exactly this.

The generator path itself is **untouched**. The shared gates were extracted
verbatim into `src/lib/sim/admit.ts` and the extraction was proved behaviour-
preserving, including the order of random calls, by the existing 66 sim tests
passing unchanged before anything else was built on top.

## 7. Entry prices, and saying where they came from

A market proposal carries no price. The desk resolves one and **records which
kind it is**:

| Source | Meaning |
|---|---|
| `quote-ask` / `quote-bid` | A live feed quote, correct side |
| `proposal` | A limit or stop price the engine named |
| `sim-mid` | A price the desk modelled. No feed configured |

A stale quote (> 20 s) or one the venue marks untradeable is refused rather
than used. `sim-mid` is never relabelled as anything else — an early draft of
this code did exactly that, mapping `sim-mid` to `proposal` so the enum stayed
narrow, and it was caught and fixed before anything ran. A modelled price
presented as the engine's would be a fabrication travelling under an
authenticated token.

The stop side is **re-checked against the resolved entry**, not the proposal's
own. For a market order those are different numbers and the edge check can only
ever test the proposal against itself.

## 8. Deduplication

`proposalId` is the key. The last 200 decided ids — accepted *and* rejected —
are stored as **desk state**, so an evicted and rebuilt Durable Object still
refuses a duplicate. Tested by round-tripping the desk through
`JSON.parse(JSON.stringify(...))`, which is what an eviction actually does to
anything held in memory.

A duplicate returns the desk **unchanged by identity**, not merely equal: it
does not even rewrite state.

This is a different mechanism from the request nonce, which protects the
transport and lives in D1. Confusing the two was called out in the brief and is
avoided: a resent proposal after a timeout is answered `duplicate`, which is
why the agent does not retry on its own.

## 9. Degraded mode, and the journal

A bound desk with no usable proposal is **degraded**, not stopped. It keeps
managing open positions: stops, targets, trailing and time limits all continue
to be evaluated. Only new entries stop. Tested directly (regression G).

Four degraded reasons: engine never seen, engine stale, engine absent, no
proposal. "Proposal expired" was deliberately **removed** from this set — an
expired proposal is a rejection with its own journal row, and a desk whose last
proposal expired is, a moment later, simply a desk with no proposal.

The journal writes **one row per episode**, not one per tick. At 2.5 s a tick,
the naive version buries a day's journal by mid-afternoon. The episode marker
is desk state, so it survives a restart — an in-memory flag would start the
episode again on every eviction, which is the failure the brief named. Three
tests cover this: 40 ticks produce 1 row; a materially different reason starts
a new episode; a restart does not.

## 10. The Worker routes

| Route | Change |
|---|---|
| `POST /api/engine/proposal` | Ingestion enabled. 201 / 422 / 200 / 404 / 400 / 503 |
| `POST /api/engine/poll` | Optional `deskId`; records the check-in |
| `GET /api/engine/status` | Session-gated; now also returns the desk's engine state |

Both agent routes call `deskExists` **before** touching the Durable Object
namespace. `idFromName` is total — it mints an id for any string, and fetching
the stub creates real storage. Without the lookup, an agent could mint storage
by varying the id it claims. Empty and oversized ids are refused without even
asking the database; there is a test that counts the queries to prove it.

The accepted response returns a **count** of positions, not their ids. The
engine has no business addressing a position it cannot manage.

## 11. The operator interface

`EnginePanel`, directly under the run controls on the live overview — because
it answers the question those controls raise: the bot is running, running on
what?

It keeps four things visibly separate, since conflating any two of them
misleads at the worst moment: whether the desk is **bound** (configuration),
whether the engine is **connected** (a fact about a laptop), whether a
**proposal** is available (neither), and whether the bot is **running** (its
own state). A connected engine does not mean a trade is coming.

Bind and unbind require a second confirmation that states, before the operator
commits:

- binding — the built-in simulated generator stops; new entries require a valid
  proposal; if the engine disconnects, open positions keep being managed;
- unbinding — the built-in generator becomes active again.

Paper Trading / Simulated labelling is unchanged and the panel repeats it.

## 12. The Python test fixture

`engine/src/et_engine/harness.py`. One constant proposal, for proving the path
and nothing else. No price model, no indicator, no randomness, no strategy — a
fixture that generated its own levels would be a trading signal with a
disclaimer on it.

- **Off by default.** `ET_TEST_PROPOSAL` must be exactly `"1"`. Not `true`, not
  `yes`, not `on`, not `01`. Eleven such values are tested and every one leaves
  it off. A fixture that could be enabled by a plausible typo eventually is.
- **Refused at startup** if switched on without `ET_DESK_ID`, rather than
  silently sending nothing.
- **Constant id** `test-fixture-0001`, so submitting it twice exercises the
  desk's deduplication. Only the timestamps move, because a proposal carries
  its own expiry.
- **Labelled**: `strategyId: "test-harness"`, `regime: "test-fixture"`, and
  logged at WARNING as "not a trading signal" both on send and on the answer.
- **Once per run**, not once per poll: a refusal every thirty seconds is noise
  an operator would learn to ignore.
- **Never retried** with a different payload. A desk that refused has answered.
- A rejection does **not** degrade the agent — the channel is healthy; the desk
  said no.

## 13. Tests actually run

Every number below was produced by running the command, not by reading the
code.

| Suite | Before | After |
|---|---|---|
| `npx vitest run` | 241 in 7 files | **299 in 8 files** |
| `pytest -q` | 95 | **123** |
| `npx tsc --noEmit` | clean | **clean** |

58 new TypeScript tests in `src/lib/desk/engine.test.ts`: 5 acceptance, 17
refusal, 4 duplicate, 6 market-entry resolution, 5 binding, 3 connectivity, 15
advance-loop (regressions A–G), 3 desk lookup.

28 new Python tests in `engine/tests/test_harness.py`.

### Failures found by these tests, and what they were

Six of the 58 failed on first run. **All six were bugs in the tests, not in the
code**, and are recorded here rather than quietly corrected:

1. Four market-entry cases used a fixture spread of 2.0 price units — ten times
   XAUUSD's typical 20 points. The desk refused them on a spread cap, which was
   correct behaviour for a wrong fixture.
2. Two risk cases asserted an empty book when the scenario required an existing
   position to trigger the limit. The assertion now checks that no *new*
   position was opened.
3. The circuit-breaker case drove `maxDrawdownPct` from account equity, which
   is not where the desk reads drawdown from. Rewritten to use consecutive
   simulated losses, which is a halt the desk actually recognises.

### One Master 02 test was deliberately changed

`test_the_client_exposes_no_way_to_submit_anything` asserted the client's
public surface was exactly `{poll, aclose}`. It is now
`{poll, submit_proposal, aclose}`, renamed to match. This is a real contract
change, made on purpose, and it is flagged rather than buried: proposal
submission was out of scope in Master 02 and is the subject of Master 03. The
invariant that matters — that nothing in the package can reach a broker — is
unchanged and still tested.

### One naming bug

`harness.test_mode_enabled` was collected by pytest as a test case, because
pytest collects any imported callable whose name begins with `test_`. The suite
failed at collection with a missing-fixture error that had nothing to do with
its subject. Renamed `fixture_enabled`, with the reason recorded in the
docstring so it is not renamed back.

## 14. What was NOT introduced

Confirmed absent: MT5 orders, Exness REST execution, broker order submission,
live positions, demo broker orders, real account credentials, broker position
reconciliation. No new loss-limit defaults. No inbound connection to the
laptop, no tunnel, no CORS for engine communication, no browser-to-localhost
call, no public FastAPI exposure. The Master 02 outbound-only protocol is
retained unchanged.

## 15. Security finding — a live credential in git history

**Found during this phase, unrelated to its work. Now rotated.**

`engine/.env.example` — a committed file — had two lines appended to it
containing the **live** `ENGINE_AGENT_TOKEN`, identical to the value in
`engine/.env` and to the Cloudflare Worker secret. It was committed in
`63071e6` and pushed to `origin/feature/python-engine-foundation`.

The repository is private, which limits but does not eliminate the exposure.

- The lines have been **removed from the working tree**.
- The token remains in **git history** at `63071e6`, which removal does not
  change. That is why rotation, not deletion, is the fix.
- **The token was rotated on the operator's instruction**, and the rotation was
  verified against the deployed Worker rather than assumed:

| Token | Expected | Observed |
|---|---|---|
| Rotated | `200` | `200` accepted |
| Burned — git history | `401` | `401 invalid-token` |
| Burned — see below | `401` | `401 invalid-token` |

### A second exposure, during the rotation itself

The first rotation attempt ran `cf` through `npx`, and npm's own run-notice
echoed the full command line — including the new token — into the session
transcript. So that token was burned the moment it was set.

It was rotated **again** immediately, calling `node_modules/.bin/cf` directly
so npm printed nothing. The table above shows both burned values being refused
by the live Worker.

The lesson is recorded rather than tidied away: a secret passed as a CLI
argument is exposed by anything that logs command lines, and `npx` is one of
those things. Prefer the direct binary, or stdin, for any future secret.

`engine/.env` and `.dev.vars` were both confirmed gitignored. The leak was
confined to `.env.example`.

Also noted: `engine/.env` currently points `ET_WORKER_BASE_URL` at
`http://127.0.0.1:3001`, not the deployed Worker. Left as found.

## 16. Carried forward, still open

From earlier audits, unchanged by this phase:

- **W2 — `previewUrls` not disabled.** Promoted in priority: preview hostnames
  also serve the token-authenticated `/api/engine/*` routes.
- **W1** — no per-email rate limit.
- **W3** — security headers.
- **W4** — rotate the operator password burned into PowerShell scrollback.
- The loss-limit decision (audit 10.4).
- Exness phase B's four unanswered questions.
- And now **§15 above**, which outranks all of them.

## 17. Limitations of this report

- The Worker routes were **not** exercised against a running server in this
  phase. Their logic is covered by unit tests and by the Master 02 live
  verification of the same transport; the 201/422/200/404 paths through a real
  Durable Object have not been observed end to end since ingestion was enabled.
- The `EnginePanel` was **not** rendered in a browser. It typechecks and the
  state it reads is tested; its appearance is unverified.
- The Python fixture was tested against a mock transport, **not** against the
  deployed Worker.

These are stated rather than papered over. None of them is a claim that
something passed.

---

Master 03 ends here. Master 04 was not begun.
