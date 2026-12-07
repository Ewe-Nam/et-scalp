# Live execution — scope

What it would actually take for ET Scalp to place real orders, written
before any of it is built so the size of the thing is visible up front.

Nothing here is implemented. The desk remains paper-trading only until a
decision is made against this document.

---

## 1. The short version

Going live is not "add an order-send function to the engine". Three
assumptions are baked into the current build, and real money breaks all
three:

| Today | Why it fails live |
|---|---|
| The bot runs in a browser tab — `AppShell.tsx:64`, a 2.5s `setInterval` | Close the tab and the bot stops. A position can be left open with a stop nothing is watching. |
| Trading state lives in `localStorage` — zustand `persist` under `et-scalp` | With a broker involved, the broker is the source of truth. Two records that disagree is the bug that costs money. |
| The desk is a stateless Cloudflare Worker | A Worker cannot hold a session to an MT5 terminal, and cannot run a loop between requests. |

So the first piece of work is not about orders at all. It is moving the
bot out of the browser and giving it somewhere durable to keep its
state. Everything else depends on that.

---

## 2. Where the bot has to live

This is the decision that shapes the rest. Three honest options.

### (a) OANDA REST — cheapest path by a distance

The desk already makes authenticated OANDA calls for prices and candles
(`src/lib/quotes/providers/oanda.ts`). The live host is the same v3 API
as the practice one already in use, with order endpoints alongside the
pricing endpoints we already call. The token swaps, the shape does not.

- No local agent, no Windows machine, no bridge.
- A Cloudflare Durable Object with an alarm can run the loop and hold
  state, which is roughly what a Durable Object is for.
- Works with the account already configured.

Against it: OANDA only. No MT4/MT5, so no FundedNext or any other
prop-firm account — those are the whole reason the compliance layer
exists.

### (b) A local agent beside MT5

MT5 has no public REST API. Integration means a program running on the
same Windows machine as the terminal, usually the `MetaTrader5` Python
package, exposing a small local HTTP API the desk talks to.

- Works with any MT5 broker, prop firms included.
- Credentials never leave the machine, which is what the README has
  always promised.

Against it: the machine has to stay awake, or it becomes a VPS to rent
and maintain. It is a second deployable with its own update path. And
the desk in the cloud now needs a way to reach an agent behind a home
router — a reverse tunnel or an outbound-polling design, neither free.

### (c) cTrader Open API

OAuth, protobuf over websocket, cloud-friendly, and supported by a
number of prop firms. Middle ground: no local agent, broader broker
coverage than OANDA, more integration work than either.

### Recommendation

**Start with (a).** Not because it is the end state, but because it
isolates the hard parts. Every problem in section 4 — reconciliation,
idempotency, broker-side stops, costs, the kill switch — is a problem
whatever the broker is, and (a) lets us solve them without also building
a Windows agent and a tunnel at the same time. If prop-firm accounts are
the real goal, (b) follows once the execution layer is proven, and it
inherits a working design rather than inventing one.

---

## 3. The work, in order

**Phase A — move the bot.**
Lift the loop out of `AppShell` into a Durable Object with an alarm.
State moves from `localStorage` to DO storage, with D1 for the journal.
The browser becomes a view of that state rather than the owner of it.
This phase changes no trading behaviour and should be shipped against
the simulator first, with the same 59 tests passing.

**Phase B — read-only broker connection.**
Authenticate against the live account. Pull balance, equity, margin and
open positions. Display them beside the simulated ones. Place nothing.
This is where reconciliation gets written and tested while the cost of
being wrong is zero.

**Phase C — one order, by hand.**
A single manual order with a broker-side stop attached, placed from the
UI, confirmed, reconciled, closed. No bot. Everything in section 4 has
to work before anything is automated.

**Phase D — the bot places orders.**
Only now. Behind a per-account switch that defaults off, with a hard
cap on size and count that the server enforces.

**Phase E — costs and reporting.**
Spread on exit, commission, swap. The simulator should be corrected at
the same time so paper and live results can be compared honestly.

---

## 4. The things that will bite

**Broker-side stops, not app-side ones.**
`engine.ts` currently implements the stop loss itself: it watches price
and closes the position when it crosses. That is correct for a
simulation and dangerous live. The stop has to be an order sitting at
the broker, so it still protects the account when the bot is down, the
Worker is redeploying, or the network is gone. The engine's stop logic
becomes a *monitor* that checks the broker's stop is still where it
should be, not the thing enforcing it.

**Idempotency.**
A request that times out may or may not have placed an order. Retrying
blindly double-fills. Every order needs a client-generated id the broker
will reject as a duplicate, and the send path needs to be safe to
repeat.

**Reconciliation, and who wins.**
The desk's view and the broker's view will diverge — on partial fills,
on rejections, on anything placed from the broker's own app. There has
to be one rule, written down and enforced: *the broker is right.* The
desk reconciles to it and logs the difference. Any design where local
state can quietly win is a design that will eventually report a position
that does not exist.

**Fills are not the price you asked for.**
`SimulatedPosition.entryPrice` is currently the price the signal fired
at. Live, that is the requested price; the fill is whatever came back,
and the difference is real slippage rather than the modelled
`slippagePoints`. Partial fills mean `lots` is not what was requested
either.

**The kill switch has to work when nothing is watching.**
Today emergency stop halts a loop in a browser tab. Live, it has to
flatten at the broker and keep trying until it has confirmation,
independently of whether any UI is open.

**Risk limits move server-side.**
Every limit in the risk rule set is currently enforced in the browser,
against state in `localStorage`, both of which the operator can edit
with devtools. That is fine when the stake is imaginary. Live, the
limits have to be checked where the order is sent.

**Credentials change character.**
A practice token leaking is an inconvenience. A live trading token is
bearer access to real money. On path (a) it is a Worker secret, which
means anyone who can deploy can trade. On path (b) it never leaves the
operator's machine, which is the stronger story and part of why (b)
exists.

---

## 5. Out of scope for a first live build

- Prop-firm accounts. They add MT5, the compliance burden, and rules
  that differ by program and change without notice. One retail account
  first.
- More than one account trading at once.
- More than one strategy running at once.
- Anything that copies, mirrors or forwards trades between accounts.

---

## 6. Open questions

1. Which broker is the real target — OANDA, or an MT5 prop firm? The
   answer decides section 2 and roughly doubles the work if it is the
   second.
2. Is there a machine that can stay on, if it is MT5?
3. What is the largest loss, in money, that this is allowed to produce
   before it stops on its own? That number belongs in the design, not
   in a settings page added afterwards.

---

*Written while the desk is paper-trading only. No part of this document
describes behaviour the build currently has.*
