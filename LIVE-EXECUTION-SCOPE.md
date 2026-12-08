# Live execution — scope

What it would actually take for ET Scalp to place real orders, written
before any of it is built so the size of the thing is visible up front.

Nothing here is implemented. The desk remains paper-trading only until a
decision is made against this document.

**Target broker: Exness.** Jurisdiction is settled — the operator is
outside the UK and EU, so Exness can onboard. Section 2 is now written
from the official developer portal rather than from guesswork.

---

## 1. The short version

Going live is not "add an order-send function to the engine". Three
assumptions are baked into the current build, and real money breaks all
three:

| Was | Why it would have failed live | Now |
|---|---|---|
| The bot ran in a browser tab — a 2.5s `setInterval` in `AppShell` | Close the tab and the bot stops. A position can be left open with a stop nothing is watching. | **Fixed in phase A.** A Durable Object with an alarm, `src/lib/desk/bot.ts`. |
| Trading state lived in `localStorage` — zustand `persist` under `et-scalp` | With a broker involved, the broker is the source of truth. Two records that disagree is the bug that costs money. | **Fixed in phase A.** Durable Object storage, with the journal in D1. |
| The desk was a stateless Cloudflare Worker | Nothing runs between requests, so there is nowhere for a trading loop to live. | **Fixed in phase A.** The Durable Object is also where an Exness WebSocket would live. |

The first piece of work was not about orders at all, and it is done. The
bot now runs on the server whether or not anyone is looking at it, which
is what everything below depends on.

---

## 2. What the Exness API actually gives us

Source: the Exness API Developer Portal at `www.exness-api.com`, which
is public and needs no login — the help-centre article does, which is
what sent an earlier draft of this file down the wrong path. Trader API
version 1.0.2. Everything in this section is quoted or paraphrased from
that portal.

An earlier draft assumed Exness meant MT5, and MT5 means a Windows
machine running the terminal with a bridge beside it and a tunnel back
to the cloud. That is not necessary. This is a signed REST and WebSocket
API that a Durable Object can talk to directly.

### Confirmed

**Orders.** "Place, modify, cancel, or close trading exposure through
signed REST operations." Pending orders, positions, a trading snapshot,
and deals/orders history are all exposed.

**Stop loss and take profit — an order object, not a client-side rule.**
SLTP is one of the order types the API accepts: "Order type may be:
limit, stop, sltp." It is created by `place-pending-order` — "Creates a
new pending order or sets SL/TP for a position with a new SLTP order" —
and there is a separate endpoint to cancel a pending *or SLTP* order.
Most tellingly, the runtime restrictions say placement is "unavailable
if `account_status` is `close_only`, **except for SLTP orders**", which
only makes sense if an SLTP order is something the server holds and acts
on.

So it is an object living at Exness, and that is most of what section 4
needs. What the portal never states outright is the trigger behaviour —
that an SLTP order fires while the client is disconnected and never
comes back. Everything points that way; nothing says it. **Verify it in
phase C with a real order and a deliberately disconnected client before
anything automated depends on it.**

**Authentication.** Ed25519 signing, fully documented. `EXN-API-KEY`,
`EXN-IDEMPOTENCY-KEY`, `EXN-TIMESTAMP`, `EXN-SIGN-VERSION`, `EXN-DATA`
(base64url JSON), `EXN-SIGN` (Ed25519 over the decoded `EXN-DATA`). The
signed payload covers the api key, idempotency key, timestamp, method,
path including query, and a SHA-256 body hash.

**Scoped keys, which is better than expected.**

| Scope | What it can do | Accounts |
|---|---|---|
| Trading — Read-only | "View account, position, and trading data." | 1 to 10 |
| Trading — Full access | "Place orders and manage positions." | Exactly one |

Keys are created in the client UI only — "Do not create API keys through
the Exness API" — up to 30 per user, and they can carry an **expiry and
an allowed-IP list**. That last one is the answer to "the signing key is
the account": the write key can be pinned to the egress the orders
actually come from.

**Idempotency, properly specified.** Same key with the same payload
returns the original `operation_id` without re-executing. Same key with
a different payload is rejected as a conflict. Retention is described
only as "limited", with no duration — so the desk cannot rely on it
across a long outage.

**Mutations are asynchronous.** They "return ACK with `operation_id`",
and the "final execution result is delivered through Server Events and
can be read from operation status". Failures *after* the ACK —
trading-rule rejections, execution failures — arrive as `error_code` and
`error_message` on the transaction event or operation status, not as an
HTTP error.

**Rate limits are discovered, not published.** "Do not hardcode limits.
API conditions may vary by account, API key, endpoint group, and current
API configuration." Read them from
`GET /v1/configuration/accounts/{id}/limits`, which returns a global
account rate, per-operation `{limit, window_seconds}`, and WebSocket
limits. REST limits "apply to the complete AP cluster"; WebSocket limits
are "enforced per server node". On a 429: "Do not retry immediately in a
loop."

**Hosts are discovered too.** `api.exness.com` and `api.exness-api.com`
are labelled "Review/prototype example only". The real path is the DNS
widget in Key Management for the gateway, then a per-account access
point (the portal's example looks like
`https://ap-4decef67.exness.com`), which serves all REST and WebSocket
traffic for that account.

### Two findings that change the plan

**Indices are not tradable through this API.** "Stocks and indices,
including symbol suffix variants, are not supported by the current
Trading API for trading or market data."

The desk's symbol table carries US30 and NAS100, and the preset spread
floor has a worked example for them. Those are paper-only instruments
permanently, not just for now. Gold, FX and the other metals are fine —
which covers what the bot actually trades, but the UI should stop
offering indices on a live account rather than letting a strategy be
built around one that can never fire.

**No demo or practice environment is documented.** The portal does not
mention one. Example keys read `exnsk-live-example`. If API access is
live-only, then phase C — the first manual order — is real money on the
first attempt, and there is no safe place to test an order path.

This is the single biggest open risk in the document and it has a cheap
check: see section 6.

### Still unanswered by the portal

- **Which account types qualify.** The prerequisite is only "You need an
  Exness platform-based account", and "The scopes available to you
  depend on your account." MT4, MT5, Standard, Cent, Pro and Raw Spread
  are never named. Whether the MT5 account you hold is eligible is not
  knowable from the docs.
- **Full KYC is required** before API access is enabled — proof of
  identity and address.
- Nothing further on the streams — that question is now answered, and
  the answer is in section 4.

---

## 3. The work, in order

**Phase A — move the bot. Done.**
The loop is out of `AppShell` and inside a Durable Object with an alarm
(`src/lib/desk/bot.ts`), one per operator. A Durable Object is also
where the Exness WebSocket connection would live, which is the thing a
plain Worker cannot do. State moved from `localStorage` to DO storage,
with the journal in D1 because it is append-only and the rest is one
bounded blob rewritten every tick. The browser is a view of that state
now rather than the owner of it: it polls `/api/desk` and sends
commands, and both sides run the same reducers in `src/lib/desk/reduce.ts`.

Two things fell out of the move that are worth recording. The signal
generator read "the strategy on screen" and "the account on screen",
which worked only because the loop and the screen were the same thing —
with nobody watching that means a bot that never trades, so what the bot
trades is now the desk's own state. And the price feed moved server-side
with the loop, because the bot has to mark its own positions with no tab
open; `/api/quotes` is still there for the chart, now a thin wrapper
around the same loader.

The trading behaviour is unchanged — same engine, same signal generator,
same risk resolution, moved rather than rewritten — and the 59 existing
tests still pass, with 22 more over the new reducers.

**Phase B — read-only connection. Started.**
A key with the Trading read-only scope, which is a documented product
feature rather than a discipline we have to impose on ourselves. Pull
the account snapshot, instruments and tick stream. Show live balance,
equity and positions beside the simulated ones. Place nothing.

Built so far, in `src/lib/exness/`, and all of it verifiable without a
key: Ed25519 request signing (`sign.ts`), the read-only client with
access-point discovery and caching (`client.ts`), the response types
transcribed from the OpenAPI document (`types.ts`), and a diagnostic
route at `/api/exness/status`. Thirteen tests cover the signing,
including verification against an independent Ed25519 implementation
over the decoded payload bytes, and the portal's published empty-body
hash.

Two things are deliberately structural rather than intentional. The one
request function hard-codes GET and takes no method argument, and no
order path exists anywhere in the directory — so live execution has to be
added on purpose, not left in by accident. One workaround is worth
knowing about: Workers' WebCrypto will not import a raw Ed25519 private
key, and the key Exness generates is raw, so `importSigningKey` wraps the
32-byte seed in the fixed 16-byte PKCS#8 header. A self-generated PEM
imports directly and is the better option, because the private half is
then never transmitted to anyone.

Still to build: reconciliation, the WebSocket, and the panel that puts
live figures beside simulated ones. Those want real response shapes to
build against, so they wait for a key.

Reconciliation gets written and tested here, while the cost of being
wrong is zero. So does Ed25519 signing in workerd, host discovery, and
the limits endpoint. The symbol mapping finally earns its keep too —
Exness suffixes instrument names by account type, which the broker
presets in `AccountEditor.tsx` already know about.

**Phase C — one order, by hand.**
A second key, Trading full access, IP-restricted, one account. A single
manual order with a stop attached, placed from the UI, tracked through
the ACK to the transaction event, reconciled against the snapshot,
closed. No bot.

If there is no demo environment this is real money, so it should be the
smallest size the account permits, on gold or a major, with the loss
budget from section 6 already enforced in code.

One deliberate test belongs here while a human is watching: place the
order with a stop, kill the client, and confirm from the Exness app that
the stop is still there and still fires. That is the assumption every
later phase rests on, and this is the only cheap moment to check it.

**Phase D — the bot places orders.**
Only now. Behind a per-account switch that defaults off, with a hard cap
on size and count that the server enforces.

**Phase E — costs and reporting.**
Spread on exit, commission, swap. The simulator gets corrected at the
same time, so paper and live results can be compared honestly rather
than the paper side always looking better.

---

## 4. The things that will bite

**Broker-side stops, not app-side ones.**
`engine.ts` currently implements the stop loss itself: it watches price
and closes the position when it crosses. Correct for a simulation,
dangerous live. The stop has to rest at Exness, so it still protects the
account when the bot is down, the Worker is redeploying, or the
connection is gone. The engine's stop logic becomes a *monitor* that
checks the broker's stop is where it should be, not the thing enforcing
it.

Write it down as a rule: **every position carries its stop at the broker
from the moment it opens.** And confirm the resting behaviour first —
section 2 says the portal implies it without stating it.

**There is a gap between sent and filled, and the docs are blunt about it.**
"The ACK means the request was accepted for processing, not that the
final trading result is already available." The outcome arrives as a
`transaction_event` with status success, rejected or failed — so a
rejection lands *after* a successful HTTP response. The getting-started
guide puts the rule plainly: "Update local state only after final
result."

Poll `GET .../operations/{operation_id}` "when the corresponding
transaction_event is not received within the expected time window" — the
portal gives no number for that window, so we pick one and write down
why. Operations are retained for 24 hours.

The desk needs a pending state, and the engine must not place a second
order while the first is in it. The case the portal does not cover is an
ACK whose outcome never resolves at all, in either the stream or the
operation status. That is the one the reconciliation pass has to catch.

**The streams are documented as lossy, in those words.**
From the runtime-semantics guide: "If the client reconnects, it must
resubscribe and rebuild local state from snapshots. WebSocket streams do
not provide durable replay, resume tokens, or gap-fill." Transaction
events "contain changed entities and must not be treated as a full
account snapshot."

The portal's own recovery procedure, triggered by a dropped connection,
a missing `operation_id` or an unknown one: restart the subscription,
take a fresh `trading_state_snapshot`, reconcile against open positions
and pending orders, then resume processing events.

So **the stream is an optimisation and the snapshot is the truth** is
not our opinion, it is the documented contract.

One thing we should do that the docs do *not* ask for: reconcile on a
timer as well as on reconnect. The portal ties trading-state
reconciliation to reconnects and to operation ids that do not line up —
the only periodic reconciliation it suggests is equity against
`account_state_event`, which arrives every two seconds. A socket that
stays open while silently missing an event would not trip any of the
documented triggers. The cost of a periodic snapshot is one request;
the cost of not noticing is a position the desk does not know about.

**Reconciliation, and who wins.**
One rule, enforced: *the broker is right.* The desk reconciles to the
snapshot and logs the difference. Any design where local state can
quietly win will eventually report a position that does not exist.

**Fills are not the price you asked for.**
`SimulatedPosition.entryPrice` is the price the signal fired at. Live,
that is the requested price; the fill is whatever came back, and the
difference is real slippage rather than the modelled `slippagePoints`.
Partial fills mean `lots` is not what was requested either.

**The kill switch has to work when nothing is watching.**
Today emergency stop halts a loop in a browser tab. Live, it has to
flatten at the broker and keep retrying until confirmed, whether or not
any UI is open.

**Risk limits move server-side.**
Every limit in the risk rule set is enforced in the browser today,
against state in `localStorage`, both editable with devtools. Fine when
the stake is imaginary. Live, limits are checked where the order is
sent.

**Rate limits versus a scalper.**
This bot ticks every 2.5 seconds and would want tick-driven entries
live. That is the workload most likely to find an undocumented quota,
and finding it mid-position is worse than finding it at entry. Read the
limits endpoint at startup and respect it; do not discover limits
through 429s.

**Idempotency keys expire, and the docs disagree with themselves.**
Retention is described only as "limited". A retry after a long outage
may not be deduplicated, so the reconciliation pass — not the
idempotency key — has to be what stops a duplicate position.

The two pages also do not match: the runtime-semantics guide says
mutating methods "may accept Idempotency-Key", while the
getting-started page says "Use a non-empty idempotency key for mutating
requests." Send one always and treat the permissive wording as the
error.

---

## 5. Out of scope for a first live build

- **Indices.** Not supported by the API at all (section 2). US30 and
  NAS100 stay paper-only.
- Prop-firm accounts. Different platform, different rules, and the
  compliance layer would have to be trusted rather than advisory.
- More than one account trading at once. The full-access scope is one
  account per key anyway, which makes this the natural shape.
- More than one strategy running at once.
- Anything that copies, mirrors or forwards trades between accounts.

---

## 6. Before phase B

Phase A is done, so what is left here is the four items that gate the
broker work. Three are things only you can check, and all three are
quick.

The public docs have been read as far as they go. Two of the four gaps
in section 2 are closed; these are the ones only your account can
answer.

1. **Is there an API page in your Personal Area?** Key Management is
   where keys are created. If there is no such page for your account,
   that is the eligibility answer the docs would not give.
2. **Can a key be scoped to a demo account?** This is the important
   one. If demo accounts can hold an API key, the whole plan gets safer
   and phase C stops being real money. If they cannot, we design
   knowing the first order is live.
3. **Is KYC complete?** API access is not enabled without it.
4. **Decide the loss limit.** What is the largest loss, in money, that
   this is allowed to produce before it stops on its own? That number
   belongs in the design, not in a settings page added afterwards.

Then the first move, which costs nothing and risks nothing: issue a
**read-only** key and let phase B run against the live account with the
bot still simulated. The code to use it is written and waiting on four
secrets — `EXNESS_API_KEY`, `EXNESS_PRIVATE_KEY`, `EXNESS_GATEWAY_HOST`
and `EXNESS_ACCOUNT_ID`, each set with `cf secret put` by the person who
holds the key. `/api/exness/status` reports whether it works. It proves signing, host discovery, reconciliation
and symbol mapping, and it puts real Exness spreads and real costs
beside the simulated ones — which is the comparison that tells you
whether any of this is worth building.

---

*Written while the desk is paper-trading only. No part of this document
describes behaviour the build currently has.*
