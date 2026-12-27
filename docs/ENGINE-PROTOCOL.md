# ET Scalp — engine protocol

The communication contract between the Python engine on the operator's laptop
and the Cloudflare Worker.

Written so that either side could be reimplemented from this document alone.
Where it disagrees with `src/lib/engine/types.ts`, the code is right and this
document is the bug.

Status: **Master 02.** Both sides are built. Proposals are defined, validated
and refused. Nothing trades.

---

## 1. Shape

```
  Laptop (intermittent)                    Cloudflare Worker (always)
  ┌───────────────────┐                    ┌────────────────────────┐
  │  et_engine agent  │ ──── HTTPS ───────▶│  /api/engine/poll      │
  │                   │ ◀─── response ─────│  /api/engine/proposal  │
  └───────────────────┘                    └────────────────────────┘
                                                      ▲
  ┌───────────────────┐                                │ operator session
  │ FastAPI 127.0.0.1 │  (operator's own tools only)   │
  └───────────────────┘                     /api/engine/status
```

**Every exchange is initiated by the laptop.** The Worker never dials out to
it, and nothing in this protocol assumes it could. That is not a preference:
a laptop behind NAT has no inbound address, and a design that pretends
otherwise ends up depending on a tunnel.

The consequences are worth stating because they are the reason several
problems are absent rather than solved. There is **no CORS configuration** for
engine traffic, because no browser is involved. There is **no Private Network
Access** question, because nothing calls localhost from a hosted page. There
is **no inbound port** to firewall.

### Base URL

The deployed Worker, e.g. `https://et-scalp.stowentechnologies.workers.dev`.
Configured on the laptop as `ET_WORKER_BASE_URL`. HTTPS is required; the agent
refuses plain HTTP to any host but loopback, because the bearer token would
otherwise travel in clear text.

### Endpoints

| Path | Method | Caller | Auth | Purpose |
|---|---|---|---|---|
| `/api/engine/poll` | POST | agent | agent token | Ask for work |
| `/api/engine/proposal` | POST | agent | agent token | Submit a proposal (refused in this phase) |
| `/api/engine/status` | GET | browser | operator session | Is an engine attached? |

**Two authentication systems, deliberately, and they do not overlap.** The
agent proves it is the agent; the operator proves they are the operator.
Accepting the agent token on `/status` would let anything holding it read the
desk; accepting a session on `/poll` would let a browser impersonate the
engine. Those are the same mistake pointing in opposite directions.

Content type is `application/json; charset=utf-8` in both directions. Every
response carries `cache-control: no-store`.

---

## 2. Authentication

### The credential

One shared secret, `ENGINE_AGENT_TOKEN`. At least 32 characters; 64 URL-safe
characters from a CSPRNG is what the setup instructions generate. Held in
exactly two places: a Cloudflare Worker secret, and `engine/.env` on the
laptop.

It is never committed, never sent to React, never returned by any endpoint
including the diagnostic one, and never logged — the agent installs a logging
filter that redacts it from any record, so a careless `logger.info(headers)`
is still safe rather than relying on every call site to remember.

### The header

```
Authorization: Bearer <token>
```

The scheme is matched case-insensitively, per RFC 7235. Exactly one
whitespace-separated value follows it; anything else is `malformed-authorization`.

### Comparison

`timingSafeEqual` in `src/lib/engine/verify.ts`. Both values are HMAC-SHA256'd
under a random per-isolate key, and the two 32-byte digests are compared with a
fixed 32-iteration XOR accumulation.

**The honest limits of that claim.** The loop is genuinely independent of its
inputs, and because the digests are fixed-length it leaks nothing about the
token's *length* either — which a `a.length === b.length` guard would hand over
immediately. What is **not** claimed is that WebCrypto's HMAC is itself
formally constant-time; it is not specified to be, in workerd or in Node. What
the construction guarantees is that any remaining timing variation is over data
the attacker cannot predict or control, which is what makes the leak
unexploitable rather than merely small.

`crypto.subtle.timingSafeEqual` exists in workerd and would be the obvious
choice. It does not exist in Node, where the tests run, and a security
primitive exercised only in production is not an improvement.

### What is refused

| Reason | Status |
|---|---|
| `no-token-configured` | 503 |
| `missing-authorization` | 401 |
| `malformed-authorization` | 401 |
| `invalid-token` | 401 |
| `missing-metadata` | 400 |
| `malformed-timestamp` | 400 |
| `timestamp-outside-window` | 401 |
| `malformed-nonce` | 400 |
| `malformed-request-id` | 400 |
| `replayed-nonce` | 409 |
| `nonce-store-unavailable` | 503 |

A wrong token and a token of the wrong length both return `invalid-token`. A
distinct code for each would be a length oracle.

`no-token-configured` is a 503 rather than a 401 because the fault is ours: the
agent did nothing wrong, and an operator reading the log should be pointed at
the Worker's configuration, not at the laptop's.

---

## 3. The envelope

Four headers travel with every authenticated request.

| Header | Format | Example |
|---|---|---|
| `authorization` | `Bearer <token>` | `Bearer xK3…` |
| `x-engine-timestamp` | decimal epoch **milliseconds**, digits only | `1765000000000` |
| `x-engine-nonce` | 32 lowercase hex characters (128 bits) | `9f2c…` |
| `x-engine-request-id` | 8–64 of `[A-Za-z0-9_-]` | `req-Zm9vYmFy` |

Headers rather than body fields, so the envelope is identical whether a request
has a body or not, and so the request id appears in a proxy log without
anything having to parse JSON.

**Digits only** for the timestamp. `Number()` would accept `1e15`, `0x10`,
`Infinity` and `NaN`, every one of which is a timestamp whose parser an
attacker chose. The value must also be a safe integer.

Two cases turned out to be unreachable and are documented rather than defended
twice over in silence: `Headers` strips surrounding whitespace to spec, so a
padded timestamp arrives already trimmed, and it rejects a value containing a
newline outright, so header injection never reaches the verifier. The strict
patterns stay anyway — they are the layer that holds if this code is ever
called with headers that did not come from a parsed HTTP request.

---

## 4. Replay protection

### The window

- **Permitted clock skew: ±120 seconds.** Both directions. A request from the
  future is as suspect as a stale one — allowing it would let an attacker park
  a captured request for later.
- **Nonce retention: 300 seconds.**

Retention must exceed the *full* acceptance window, which is twice the skew, not
half of it: a request stamped two minutes in the future is accepted now, and its
nonce has to still be on file two minutes from now, when a replay of it would
also fall inside the window. Four minutes is the floor. Five is used.

Expiry is measured from the **Worker's** clock, never the request's. Otherwise
a request stamped in the past would buy itself a shorter retention, and with it
a second life the moment that retention lapsed.

### The store

**D1**, table `engine_nonce` (migration `drizzle/0002_engine_protocol.sql`),
`nonce` as the primary key.

The claim *is* the insert:

```sql
INSERT OR IGNORE INTO engine_nonce (nonce, expires_at) VALUES (?, ?)
```

`changes = 1` means the nonce was claimed; `changes = 0` means it had been seen
and the request is a replay.

**Why not a Map.** A Worker runs many isolates and each would hold its own, so
a module-scope `Map` is not merely non-durable — it is wrong: the same nonce
replayed against a different isolate would be accepted. It is also the wrong
*shape*. Any "check whether it exists, then store it" implementation has a
window between the two halves for a concurrent duplicate to slip through.
Pushing the whole claim into one statement removes the window rather than
narrowing it, and SQLite's atomicity does the work.

**Concurrency.** Twelve simultaneous claims of one nonce produce exactly one
winner. That is asserted in `verify.test.ts` against a fake that models
SQLite's behaviour. What the test proves is that the store reads the guarantee
correctly; it cannot prove SQLite keeps its own promise, and it does not claim
to.

**Expiry sweep.** A `DELETE ... WHERE expires_at < ?` rides in the same batch
as the insert. D1 runs a batch as one transaction in order, so the sweep cannot
land between the two halves of another claim. The table holds roughly one row
per request inside a five-minute window — single digits at the agent's polling
rate.

**Failure is a refusal.** If D1 is unreachable or answers in a shape the store
does not understand, the claim throws and the request is refused with
`nonce-store-unavailable` (503). An unavailable replay store must never read as
a fresh nonce.

### Ordering

The checks do not run in the order the fields appear:

1. Is a token configured?
2. Authorization header → format → token.
3. Metadata presence → format.
4. **The nonce claim, last.**

Step 4 being last is the point. Claiming before authenticating would let anyone
who can reach the route fill our D1 with rows at one request each — a write
amplifier pointed at our own database. Authenticate first, then spend. There is
a test that asserts an unauthenticated request leaves the store untouched.

### Nonces and retries

A nonce is **per attempt**, never reused. A retry carrying its predecessor's
nonce is refused as a replay, so the agent builds a fresh envelope for every
attempt. Deduplication of anything meaningful is the payload's job — a
proposal id, in a later phase — not the envelope's.

---

## 5. Polling

### Intervals

| | Value |
|---|---|
| Normal interval | 30 s, set by the Worker in `nextPollSeconds` |
| Agent floor | `ET_POLL_INTERVAL_SECONDS`, default 30 s |
| Backoff base | 5 s |
| Backoff factor | ×2 per consecutive failure |
| Ceiling | `ET_MAX_POLL_INTERVAL_SECONDS`, default 300 s |
| Jitter | up to 20 %, subtractive only |

The Worker returns the interval rather than the agent fixing it, so the rate
can change without shipping a new laptop build, and so a Worker under load can
ask every agent to slow down without depending on any of them to interpret a
429 correctly. The agent never polls faster than its own floor, whatever the
Worker asks for — a confused Worker returning `nextPollSeconds: 1` must not be
able to turn the loop into a flood.

Jitter is subtractive so a jittered delay can never exceed the ceiling. It
matters even with a single agent: without it, an agent that fails during a
Worker restart retries on an exact cadence and keeps striking the same moment
in every subsequent restart.

### Responses

| Condition | Agent behaviour |
|---|---|
| 200 | Reset failures, wait `max(nextPollSeconds, floor)` |
| 401 / 403 / 409 | Wait the **ceiling**. Log loudly, naming both likely causes |
| 429 | Obey `Retry-After` where present, else backoff |
| 5xx | Backoff |
| Timeout | Backoff |
| Unreachable | Backoff |
| Unparseable body | Backoff, logged as a version mismatch |

An auth failure is never retried quickly. A wrong token does not become right
by being sent again, and a fast loop against one is indistinguishable from a
brute-force attempt against our own rate limiter.

### Clock drift

Every successful poll returns `serverTime`. The agent compares it with its own
clock and warns at **60 seconds** — half the permitted skew. A clock drifting
toward the limit produces intermittent 401s that look exactly like a token
problem and send the operator hunting in entirely the wrong place.

### Detecting an engine that has stopped

The Worker records `last_seen_at` on every accepted poll (`engine_heartbeat`,
one row). `/api/engine/status` classifies it:

| State | Meaning |
|---|---|
| `unconfigured` | No token on the Worker. The protocol is off |
| `never-seen` | Configured; nothing has ever checked in |
| `connected` | Last poll within 120 s |
| `stale` | Within 240 s |
| `absent` | Longer ago than that |

Five states rather than a boolean because "connected" and "useful" are
different questions, and an operator who cannot tell which one is false ends up
believing a quiet desk is a working one. `signals.ts` learned that the
expensive way: a desk ran for 27 hours reporting Running and generating
nothing.

A heartbeat write that fails is logged and swallowed — the opposite of the
nonce store's posture, and the difference is deliberate. A replay check that
cannot answer must refuse the request; a heartbeat that cannot be written is a
cosmetic loss on a status page, and failing a correctly authenticated poll over
it would turn a display outage into a trading one.

---

## 6. The poll exchange

**Request** — `POST /api/engine/poll`

```json
{ "agentVersion": "0.2.0", "state": "idle", "startedAt": 1765000000000 }
```

All three are agent-reported and therefore untrusted. They are length-capped,
stored for display, and read by no decision anywhere.

**Response** — 200

```json
{
  "work": "none",
  "serverTime": 1765000000000,
  "nextPollSeconds": 30,
  "requestId": "req-Zm9vYmFy",
  "ingestionEnabled": false
}
```

`work` is a discriminant with one value in this phase. It is a union anyway,
because the second arm is the entire reason the endpoint exists and a response
shape that has to change from an object to a union later is a breaking change
to a protocol two codebases have been written against.

---

## 7. Proposals

Defined, validated, and — since Master 03 — **acted on**, by a desk the
operator has bound. The schema below is unchanged from Master 02; what changed
is the answer a valid proposal gets.

### Envelope

`POST /api/engine/proposal`, body `{ "proposal": { … } }`.

### Fields

| Field | Type | Rules |
|---|---|---|
| `proposalId` | string | 8–64 of `[A-Za-z0-9_-]`. The dedupe key |
| `deskId` | string | 1–64 chars. The operator's user id |
| `symbol` | string | Must exist in the desk's canonical table |
| `direction` | `long` \| `short` | |
| `entryType` | `market` \| `limit` \| `stop` | |
| `entryPrice` | number \| null | Required present. `null` **only** for market |
| `stopLoss` | number | Required, always, in every phase |
| `takeProfits` | number[] | May be empty, may not be absent. Max 8 |
| `strategyId` | string | 1–64. Opaque to the desk |
| `regime` | string | 1–64. Opaque, display only |
| `setupScore` | number | 0 ≤ x ≤ 1 |
| `createdAt` | number | Epoch ms, safe integer, > 0 |
| `expiresAt` | number | After `createdAt`, at most 10 minutes later |

Every numeric field must be **finite**. `NaN`, `Infinity` and `-Infinity` all
survive `typeof x === "number"` and each does something quietly wrong
downstream: a NaN stop never triggers, an Infinity price passes every
comparison. Prices must be positive and below 1,000,000.

Only the listed fields are read. An unexpected field is dropped rather than
carried, so nothing can ride along into a later phase.

### The stop side

A long's stop must sit **below** its entry; a short's **above**; equal is
refused. This is the one trading rule in the validator and it earns its place:
a long whose stop sits above its entry is not a conservative order, it is an
instruction to close at a profit and let the loss run unbounded — and it is
exactly what a sign error in a strategy produces, arriving with valid
credentials.

### What an entry fills at

The desk prices every entry from its own quote (Master 04H). It holds no
resting orders, so a proposal fills when it is decided or not at all.

| `entryType` | Fills | Otherwise |
|---|---|---|
| `market` | A long at the ask, a short at the bid, 5 points worse | |
| `limit` | When the quote is at the named price or better: at the quote with the same 5 points, never worse than the named price | `price-not-reached` |
| `stop` | When the quote has reached the named price: as `market` | `price-not-reached` |

Before 04H a limit or stop filled at the price it named, wherever the market
was. With no usable quote every type is refused, and `outcome.control` says what
was wrong with it.

A market entry has no price to compare against at the edge. The desk re-checks
the stop against the price it actually resolved, which is a different number;
the edge check can only ever test a proposal against itself. A stop inside the
spread is refused too, because it is already hit.

**Size comes from the proposal's stop.** In the percent and fixed-cash modes the
account's risk setting covers the whole setup and is shared equally by the orders
it opens (`docs/RISK-POLICY-DECISIONS.md`, D2). The desk divides each order's
share by the distance from the resolved entry to `stopLoss`, and rounds down to
0.01 lots. If 0.01 lots would already risk more than the share, the answer is
`risk-blocked` (`size-below-minimum` on the desk's record). The account's
configured stop distance plays no part. Slippage and gaps can still take a loss
past the setting.

**The stop is used as sent.** One with more decimals than the symbol's price is
refused (`risk-blocked`, `stop-precision`), not rounded.

### Rejections

`not-an-object`, `missing-field`, `wrong-type`, `not-finite`, `out-of-range`,
`malformed-id`, `unknown-symbol`, `stop-on-wrong-side`, `expired`,
`expiry-too-distant`, `too-many-take-profits` — all 400, with the offending
field named. The detail never echoes the submitted value.

Past the edge, the desk decides, and its refusals are 422 with a `reason` from
its own list: `desk-not-bound`, `engine-not-connected`, `wrong-desk`,
`expired`, `bot-not-running`, `no-strategy`, `symbol-not-in-strategy`,
`no-eligible-account`, `account-not-connected`, `strategy-config-blocked`
(Master 04G: the account's direction, sessions or custom window;
which one is on the desk's record as `outcome.control`), `no-quote`, `stale-quote`,
`untradeable-quote`, `price-not-reached`, `stop-on-wrong-side`, `invalid-take-profit`,
`risk-blocked`, `limit-halt`. A repeated id is `duplicate` (200, replaying the
original decision) or `idempotency-conflict` (422).

> **Master 03.3.3, 2026-12-14.** The desk's `expired` is unreachable from
> outside. `admitProposal` checks it ahead of the bot-state and connectivity
> gates, but the edge rejects a past `expiresAt` with 400 first, so the 422
> can only arise from a proposal that expires *in flight* — between the edge
> accepting it and the Durable Object deciding it. It is listed above because
> the desk really does answer it, not because a caller can provoke it.

`risk-blocked` is a family, not a limit: the desk answers it for the position
ceiling, open-setup and frequency limits, an exposure cap and a spread cap
alike. **Which** limit fired is recorded on the desk's own stored record, as
`outcome.control`, and is deliberately not returned on the wire. An operator
may know which of their limits bound; an engine has no use for it, and telling
it would describe the desk's contents to the least trusted component in the
system. Added in Master 03.3 so that an acceptance test can assert the control
it aimed at rather than the family it belongs to.

> **Master 03.3.1.** The same control is written to the operator's journal
> entry for the refusal (`details.control`, beside `details.reason`), for the
> same reason and with the same limit: the journal is the operator's own
> record, read back through their authenticated session. It is still not on
> the wire.

### Connectivity — `engine-not-connected`

**Added in Master 03.3.** A bound desk refuses a proposal unless it has
recorded an authenticated check-in from its engine inside the connected window
(120 s — the same thresholds as the table in §5, from the same function).

Three things make this a gate rather than a hint:

- It is checked **inside the Durable Object**, in `admitProposal`, which is
  the only code path that can open a position. Not in the route: a route check
  holds until somebody adds a second caller.
- It reads only `lastSeenAt`, which the desk writes when an authenticated
  *poll* arrives and at no other time. **A proposal is not evidence that its
  sender is connected.** Nothing in the request body — a timestamp, a claimed
  state, an extra field — is consulted, and deciding a proposal never updates
  the heartbeat it was judged against.
- It **fails closed**. Absent, null, `NaN`, infinite, a string left by a bad
  migration, or a value more than one window in the future: all of them are
  "not connected". A desk that cannot tell when it last heard from its engine
  has not heard from it.

Admission resumes only after the desk itself records a fresh check-in. The
refusal is journalled once per outage rather than once per proposal, while
every individual decision is still recorded in full on the ledger and in
`engine.last`.

**This does not stop the desk.** The tick that marks, trails and closes open
positions does not go through admission, and an engine going quiet must never
strand an open book. Existing positions keep their normal paper lifecycle
throughout; what stops is the opening of new ones.

**Updated 2026-12-14 (Master 03.3.1).** The gate and the connectivity state
shown on the operator's panel are now one classification rather than two
readings of it. An unreadable heartbeat — missing, `null`, `NaN`, an infinity,
a string from a bad migration — reads as `never-seen` everywhere, and one more
than a window in the future reads as `absent`. Previously the panel could
have called an infinite timestamp *connected* while the gate refused it. The
thresholds themselves are unchanged. See
[`MASTER-03.3.1-CONCURRENCY-AND-ACCEPTANCE-REPORT.md`](MASTER-03.3.1-CONCURRENCY-AND-ACCEPTANCE-REPORT.md).

### Authorization — who may reach which desk

**Added in Master 03.1, and it is the half Master 03 was missing.**

A token proves the request came from our engine. It says nothing about which
desk that engine may touch. Master 03 took the `deskId` in the request body as
the answer to both questions, so a valid token plus an edited string reached
any desk on the account: it could mark another operator's desk connected, and
submit proposals to it.

Authorization is now server-side state, in D1:

```sql
engine_desk_grant (engine_id, desk_id, created_at, note)
```

- Granted out of band by the operator. Nothing in a request can create a grant.
- Consulted on **both** routes, with the same rule, before anything is written.
- **Fails closed.** No row, no grants at all, a malformed id, or a lookup that
  errors — all four are "no".
- Checked **before** the Durable Object namespace is touched, because
  `idFromName` is total and fetching a stub creates storage.

Engine identity is resolved from the credential that authenticated, never from
the body. With one shared token there is exactly one identity, `default`, and
it is named rather than derived — a hash of the token would look like
per-engine identity while providing none, and would tie rotation to a database
row. When per-engine tokens arrive, each resolves to its own id and the table
needs no change.

Both an unauthorized desk and an unknown one are answered identically:

```
403 {"error": "desk-not-authorized", "detail": "This engine is not authorized for that desk."}
```

Not 404 for one and 403 for the other. The difference between those two answers
is a way to enumerate the account's operators one id at a time.

### Four authorities, and what each one settles

A proposal passes four separate checks, and no one of them stands in for
another. Collapsing any two is how an authenticated service ends up trading an
account nobody pointed it at.

| Authority | Settles | Where |
|---|---|---|
| The agent token | *Is this our engine?* | Edge |
| The schema | *Is this a well-formed proposal?* | Edge |
| The desk id | *Which operator's desk?* | Edge (existence) and the desk itself (match) |
| The desk's own rules | *Should this happen?* | The Durable Object |

Authentication says who sent it and nothing about whether it should happen. The
desk refuses a proposal from a perfectly authenticated engine whenever it is
unbound, paused, out of eligible accounts, or against any risk limit — and the
refusal is recorded, not swallowed.

### Statuses

| Status | Meaning |
|---|---|
| `201` | Accepted. One or more simulated positions opened |
| `422` | The desk refused it. `reason` names which rule |
| `200` | Duplicate. Already decided; nothing happened |
| `404` | No such desk |
| `400` | Schema invalid; the offending field is named |
| `503` | The desk could not be reached |

The accepted response reports a **count** of positions, not their ids. The
engine has no business addressing a position it cannot manage.

### Which account

The proposal **does not name an account**, and this is deliberate.

A desk holds several, and the built-in signal generator falls back to the first
eligible one. The proposal path does not: it uses the account the operator
selected, or it refuses with `no-eligible-account`. Letting a proposal name an
account would let an external service pick which of the operator's accounts to
trade — including one they were not looking at, under limits that are not the
ones on screen. The desk's `selectedAccountId` is explicit operator
configuration and stays the only answer.

### Binding

A desk acts on proposals only while **bound**, and only the signed-in operator
can bind it. A successful poll does not bind anything. The agent token cannot
bind anything. There is no request an engine can make that changes a desk's
binding — the command travels over the session-authenticated desk route, from
a control that requires explicit confirmation and states the consequences both
ways.

A bound desk stops using the built-in signal generator entirely. It does not
call it and discard the answer: that would still consume the cooldowns and
frequency counters, so a proposal arriving a moment later would be refused by a
limit a signal nobody used had just spent.

### Idempotency

**Rewritten in Master 03.1.** The Master 03 mechanism was a 200-entry array
inside the desk's state blob. It recorded that an id had been seen — not what
was decided, and not what was proposed — and the check and the write were
separated by a D1 call, which is an await that Durable Object input gates do
not close around. Two concurrent copies of one proposal could both pass.

Now: one durable record per decided proposal, in Durable Object storage under
a `proposal:` prefix, holding the decision and a SHA-256 fingerprint of the
proposal's contents. The claim, the decision and the state write happen inside
`blockConcurrencyWhile` and land in a **single** `put`, so a position cannot
exist without the claim that authorised it.

| Case | Answer |
|---|---|
| Same id, same contents | The **original decision**, replayed verbatim |
| Same id, different contents | `422 idempotency-conflict`. Nothing opened |
| Concurrent identical submissions | Exactly one is decided |
| After a restart or eviction | Still a duplicate |

Replaying the original decision matters more than it sounds: an agent whose
first response was lost cannot learn from the word "duplicate" whether a
position exists.

The fingerprint covers every field except `proposalId` — including `createdAt`
and `expiresAt`, because a proposal with new timestamps is a new proposal,
admitted against different freshness and prices. The practical consequence is
deliberate: re-running the fixed Python test fixture, which keeps a constant id
and refreshes its timestamps, is answered `idempotency-conflict` rather than
`duplicate`. That is the correct answer and a useful one.

#### Retention — the exact guarantee

**24 hours, and it is bounded. It is not "forever".**

A proposal id decided within the last 24 hours cannot be decided twice. Past
that the record may be pruned and the id could be used again — but only by a
proposal that is itself fresh, since `expiresAt` is capped at **10 minutes**
from creation. The window exceeds the maximum proposal lifetime by 144×.

Pruning is lazy: at most once an hour, on a proposal, outside the gate, and
failures are swallowed. A sweep that does not happen costs storage; a sweep
that throws would fail a proposal already decided.

This is a different mechanism from the request nonce, which protects the
transport and lives in D1. Confusing the two was called out in the Master 03
brief and is still avoided.

### Expiry

`expiresAt` is absolute, in epoch ms, capped at ten minutes from creation. A
proposal that has expired is never fresh — not "probably still fine", never.
The six states the desk distinguishes:

| | |
|---|---|
| Engine absent | No poll inside the window |
| Engine connected | Polling |
| Engine stale | Polled, but not recently enough to rely on |
| Proposal absent | Connected, nothing proposed |
| Proposal expired | Proposed, past `expiresAt` |

Of these, four are *degraded reasons* a bound desk reports: engine never seen,
engine stale, engine absent, and no proposal. "Proposal expired" is not among
them — an expired proposal is a rejection with its own journal row, and a desk
whose last proposal expired is, a moment later, simply a desk with no proposal.
| Proposal rejected | Failed validation or a desk rule |

---

## 8. Degraded mode

The contract the laptop's absence is governed by. Settled in
`docs/MASTER-01-AUDIT.md` §10.3; none of it is implemented yet — binding is
Master 03.

1. **An unbound desk is unchanged.** It runs the existing paper signal
   generator exactly as it does today. That is the current product and nothing
   in this protocol may regress it.
2. **A bound desk with no fresh proposal opens nothing**, and says so in the
   journal — once, not once per 2.5-second tick.
3. **Open positions stay under Durable Object management regardless.** Stops,
   targets, trailing and holding time all continue to be evaluated with no
   engine attached. The laptop being shut is a degraded mode, not an outage.
4. **A disconnection must never disable a broker-side protection** in any later
   execution phase. When orders become real, the stop rests at the broker from
   the moment the position opens, and the desk's own stop logic becomes a
   monitor of it rather than the thing enforcing it
   (`LIVE-EXECUTION-SCOPE.md` §4).

---

## 9. The local FastAPI service

`http://127.0.0.1:8787`, loopback only, refused by configuration and checked
again at the moment of binding.

It is for the operator's own tooling and for the backtest interface a later
master needs. **It is not how the desk talks to the engine** — the desk never
calls it, the Worker never calls it, no browser calls it.

That is why there is no CORS middleware. CORS exists so a page from one origin
can call another; nothing is meant to, so there is nothing to permit. A
permissive policy added "just in case" would hand every page the operator
visits an unauthenticated API on their own machine.

`GET /health` reports service health and deliberately nothing else: no token,
no Worker URL, no configuration. A health endpoint that leaks which Worker it
talks to tells anything on that machine where to point a stolen credential.
