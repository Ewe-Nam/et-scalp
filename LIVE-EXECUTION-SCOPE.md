# Live execution — scope

What it would actually take for ET Scalp to place real orders, written
before any of it is built so the size of the thing is visible up front.

Nothing here is implemented. The desk remains paper-trading only until a
decision is made against this document.

**Target broker: Exness.** That was an open question in the first draft
of this file and it has been answered, which changed the recommendation
substantially — see section 2.

---

## 1. The short version

Going live is not "add an order-send function to the engine". Three
assumptions are baked into the current build, and real money breaks all
three:

| Today | Why it fails live |
|---|---|
| The bot runs in a browser tab — `AppShell.tsx:64`, a 2.5s `setInterval` | Close the tab and the bot stops. A position can be left open with a stop nothing is watching. |
| Trading state lives in `localStorage` — zustand `persist` under `et-scalp` | With a broker involved, the broker is the source of truth. Two records that disagree is the bug that costs money. |
| The desk is a stateless Cloudflare Worker | Nothing runs between requests, so there is nowhere for a trading loop to live. |

So the first piece of work is not about orders at all. It is moving the
bot out of the browser and giving it somewhere durable to keep its
state. Everything else depends on that.

---

## 2. Exness has a real API, and that is the good news

The first draft of this document assumed Exness meant MT5, and MT5 means
a Windows machine running the terminal with a local bridge beside it,
reachable from the cloud through a tunnel. That would have roughly
doubled the work.

It appears not to be necessary. Exness publishes a REST and WebSocket
trading API with its own key management, and it is cloud-native: there
is no terminal to sit next to and no tunnel to maintain. A Cloudflare
Durable Object can talk to it directly.

### How this was established, and how far to trust it

Exness's own API documentation sits behind the Personal Area sign-in,
so it has **not** been read. What is below comes from two public,
unofficial SDKs — a TypeScript client and a Python one — both of which
appeared within the last few weeks and are generated against what one of
them calls a public OpenAPI specification at `www.exness-api.com`.

Treat this section as a strong indication of shape, not as a contract.
Everything in it needs confirming against the real documentation before
a line is written, and the Python SDK says plainly that its "live
interoperability remains unverified."

### What the API appears to offer

- **Order placement, modification and cancellation**, plus opening and
  closing positions:
  `POST /v1/trading/accounts/{id}/orders`,
  `PATCH .../orders/{orderId}`, `DELETE .../orders/{orderId}`,
  `POST .../positions`, `DELETE .../positions/{positionId}`.
- **Broker-side stop loss and take profit.** Both SDKs model SL/TP as
  fields on the order, with explicit semantics for changing them —
  omitting a level leaves it alone, passing null clears it. This matters
  more than anything else here; see section 4.
- **A full account snapshot** — `GET .../snapshot` — which is what
  reconciliation reads.
- **WebSocket streams** for ticks and for trading events, including
  transaction events and a periodic account-state event carrying equity.
- **Ed25519 request signing** with scoped keys created in Exness Key
  Management, where a key can be issued with trading *read* access
  separately from trading *write*. No password, no bearer token that
  does everything.
- **Idempotency as a first-class header** — `EXN-IDEMPOTENCY-KEY`, also
  covered by the signature. One of the hard problems in section 4 is
  solved by the API itself rather than by us.

### What this does not tell us

- **Which account types qualify.** Neither SDK mentions MT4, MT5,
  Exness Terminal, or standard/pro/cent accounts. This is the gating
  question: if API access does not cover the account type you hold, the
  whole plan reverts to a local MT5 agent.
- **Rate limits.** There is an error code for exceeding them and a
  `limits` endpoint to query them, but no published numbers. A
  tick-driven scalper is exactly the workload that finds them.
- **Whether a Cloudflare Worker can sign the requests.** WebCrypto in
  workerd needs to support Ed25519, which is likely but unverified.

### Jurisdiction — check this before anything else

The Exness sign-in page carries this notice:

> Exness does not offer services to residents of certain jurisdictions
> including the USA, Iran, North Korea, the European Union, the United
> Kingdom and others.

The OANDA practice account this desk is configured against
(`101-004-…`) is on OANDA's UK division. If that reflects where you
actually are, Exness cannot onboard you and the broker question is open
again. It may be that the UK account is incidental. Worth settling
before any of the rest of this matters.

---

## 3. The work, in order

**Phase A — move the bot.**
Lift the loop out of `AppShell` into a Durable Object with an alarm. A
Durable Object is also where the Exness WebSocket connection would live,
which is the thing a Worker cannot do. State moves from `localStorage`
to DO storage, with D1 for the journal. The browser becomes a view of
that state rather than the owner of it.

This phase changes no trading behaviour and ships against the simulator,
with the existing 59 tests still passing. It is worth doing on its own
merits even if live execution never happens — a bot that stops when you
close a tab is a limitation of the current design, not a feature of it.

**Phase B — read-only connection.**
Issue an Exness key with trading *read* access only, which the key
system appears to support directly. Pull the account snapshot, the
instrument list and the tick stream. Display live balance, equity and
positions beside the simulated ones. Place nothing.

This is where reconciliation gets written and tested while the cost of
being wrong is zero, and where the symbol mapping finally earns its
keep — Exness suffixes instrument names by account type (`XAUUSDm` on
Standard, `XAUUSDc` on Cent, bare on Pro), which the broker presets in
`AccountEditor.tsx` already know about.

**Phase C — one order, by hand.**
A key with write access. A single manual order with a broker-side stop
attached, placed from the UI, confirmed through the operation status,
reconciled against the snapshot, closed. No bot. Everything in section 4
has to work before anything is automated.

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
and closes the position when it crosses. That is correct for a
simulation and dangerous live. The stop has to be an order sitting at
Exness, so it still protects the account when the bot is down, the
Worker is redeploying, or the connection is gone. The engine's stop
logic becomes a *monitor* that checks the broker's stop is still where
it should be, not the thing enforcing it.

The API supports this directly, so this is a design decision rather than
a constraint — which means it is also a decision that could be got
wrong quietly. It should be written down as a rule: **every position
carries its stop at the broker from the moment it opens.**

**Order placement is not request/response.**
Mutations return an acknowledgement with an `operation_id`; the actual
outcome arrives later on the events stream, or by polling the operation
status. So there is a window where an order has been accepted but not
filled, rejected or confirmed. The desk needs a state for that, and the
engine needs to not place a second order while the first is in it.

**The streams are not durable.**
Both SDKs say there is no resume token, no replay and no exactly-once
guarantee. A dropped WebSocket means missed events, and a missed
transaction event means the desk's view silently diverges. This makes
periodic reconciliation against the snapshot endpoint mandatory rather
than a nicety — the stream is an optimisation, the snapshot is the
truth.

**Reconciliation, and who wins.**
There has to be one rule, written down and enforced: *the broker is
right.* The desk reconciles to the snapshot and logs the difference. Any
design where local state can quietly win is a design that will
eventually report a position that does not exist.

**Fills are not the price you asked for.**
`SimulatedPosition.entryPrice` is currently the price the signal fired
at. Live, that is the requested price; the fill is whatever came back,
and the difference is real slippage rather than the modelled
`slippagePoints`. Partial fills mean `lots` is not what was requested
either.

**The kill switch has to work when nothing is watching.**
Today emergency stop halts a loop in a browser tab. Live, it has to
flatten at the broker and keep retrying until it has confirmation,
independently of whether any UI is open.

**Risk limits move server-side.**
Every limit in the risk rule set is currently enforced in the browser,
against state in `localStorage`, both of which can be edited with
devtools. Fine when the stake is imaginary. Live, the limits have to be
checked where the order is sent.

**Rate limits versus a scalper.**
This bot ticks every 2.5 seconds today and would want tick-driven
entries live. That is the workload most likely to hit an undocumented
quota, and hitting it mid-position is worse than hitting it at entry.
The `limits` endpoint should be read at startup and respected, not
discovered through 429s.

**The signing key is the account.**
An Ed25519 private key with trading write permission is the ability to
move real money. On a Worker it is a secret, which means anyone who can
deploy can trade. Scoped keys help — read-only for phases A and B — but
the write key needs a decision about where it lives and who can reach
it, made before it exists rather than after.

---

## 5. Out of scope for a first live build

- Prop-firm accounts. Different platform, different rules, and the
  compliance layer would have to be trusted rather than advisory. One
  retail Exness account first.
- More than one account trading at once.
- More than one strategy running at once.
- Anything that copies, mirrors or forwards trades between accounts.

---

## 6. Before phase A

1. **Confirm jurisdiction.** Section 2. If Exness cannot onboard you,
   nothing else here applies.
2. **Confirm your account type is API-eligible**, in the Personal Area
   under Key Management. If there is no API page, that is the answer.
3. **Read the real documentation** at the developer portal and check
   this file against it. Everything in section 2 came from unofficial
   libraries written by strangers in the last month.
4. **Decide the loss limit.** What is the largest loss, in money, that
   this is allowed to produce before it stops on its own? That number
   belongs in the design, not in a settings page added afterwards.

A sensible first move that costs nothing: issue a **read-only** key and
let phase B run against the live account for a while with the bot still
simulated. It proves the integration, proves the symbol mapping, and
shows the real spreads and real costs beside the simulated ones — which
is the comparison that tells you whether any of this is worth doing.

---

*Written while the desk is paper-trading only. No part of this document
describes behaviour the build currently has.*
