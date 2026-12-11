# ET Scalp — Master 01

Repository audit, architecture verification and implementation
preparation, ahead of a locally operated Python trading engine.

Branch: `feature/python-engine-foundation`
Audited at: commit `9c10f72`, 102 TypeScript files, 18,766 lines.

Nothing in this document changes behaviour. No engine code is written,
no broker is connected, and no order path exists anywhere in the
repository before or after it.

---

## 0. Read this first

The brief asks for an audit "not assuming existing features work as
documented". Three of its own premises did not survive that test, and
they change the plan rather than decorate it.

**1. The trading loop is already off the operator's machine, on
purpose.** The brief proposes a Python engine on a Windows 11 laptop
that runs "only when using their Windows 11 laptop". That is the exact
condition phase A was built to end. `src/lib/desk/bot.ts` is a Durable
Object with a 2.5-second alarm, and the file says why in its own words:
a bot that stops when you close the tab "is a limitation of the old
design, not a feature of it". Putting the loop back on a machine that
is off most of the day reverses that, and it does so for a system whose
whole job is to watch open positions.

**2. The MT5-on-Windows route was already considered and rejected — on
a premise the brief quietly fixes.** `LIVE-EXECUTION-SCOPE.md` records:
"an earlier draft assumed Exness meant MT5, and MT5 means a Windows
machine running the terminal with a bridge beside it and a tunnel back
to the cloud. That is not necessary." That rejection was correct for
*order execution*. But the same document names the single biggest open
risk in the whole project: the Exness Trader API has **no documented
demo environment**, so the first live order is real money on the first
attempt. MT5 demo accounts are free, instant, and behave like the real
thing. The brief's architecture solves the project's worst risk. That
is a genuinely good reason to build it — just not a reason to move the
live loop onto a laptop.

**3. The conflict is narrower than it looks, and the brief half-resolves
it already.** The brief scopes the first MT5 connector release to
"read-only market-data access" and says "keep execution disabled". A
Python service doing strategy research, regime detection, backtesting
and market intelligence is doing work the Worker genuinely cannot do —
there is no Python in workerd, no MT5, no room for a multi-year bar
history or a CPU-bound optimisation. None of that requires owning the
trading loop.

**Settled.** The Durable Object keeps the trading loop and stays the
owner of desk state. The Python engine is a **research and signal
service**: it proposes, the desk disposes. Sections 5 and 8 are written
against that shape, and section 10.1 records the decision.

The consequence to hold on to, because every later master inherits it:
**the laptop being off is a degraded mode, not an outage.** The desk
keeps running, keeps managing open positions, and keeps evaluating
stops with no engine attached. Everything built from here has to work
when the engine is absent, and has to say on screen that it is.

**It opens nothing while it is absent.** See 10.3 — a desk bound to the
engine declines new entries rather than falling back to the coin flip.

---

## 1. Deliverable 1 — Repository audit

### 1.1 What is actually there

| Layer | Implementation | Verified by |
|---|---|---|
| Framework | vinext 1.4.7 on Vite 8, React 19.3, Next.js 15.5 App Router surface | `package.json`, `vite.config.ts` |
| Hosting | One Cloudflare Worker, `et-scalp`, entry `src/worker.ts` | `cloudflare.config.ts` |
| Trading loop | Durable Object `DeskBot`, SQLite-backed, alarm every 2,500 ms | `src/lib/desk/bot.ts` |
| Desk state | DO storage, single `state` key, one bounded blob | `src/lib/desk/bot.ts:load/save` |
| Journal | D1 (`et-scalp-auth`), table `desk_journal`, append-only | `drizzle/0001_desk_journal.sql` |
| Auth | Better Auth 1.7.29, email + password, Drizzle on D1 | `src/lib/auth/` |
| Market data | OANDA practice, quotes and candles, one vendor for both | `src/lib/quotes/providers/oanda.ts` |
| Client state | Zustand, server snapshot mirrored; view prefs persisted locally | `src/lib/store/useDesk.ts` |
| Broker groundwork | Exness read-only client, Ed25519 signing, inert | `src/lib/exness/` |

The architecture is further along than the brief assumes. Durable
Objects, D1 and migrations all exist and are in use.

### 1.2 Feature status

**Fully implemented and exercised**

- Operator authentication: sign-up disabled at the route, 12-character
  minimum, 8-hour idle session, D1-backed rate limiting, per-IP keyed on
  `cf-connecting-ip`, generic failure message, sign-in deliberately
  routed through Better Auth's HTTP handler so the limiter and the CSRF
  checks actually run (`src/app/login/actions.ts`).
- Desk state ownership: one Durable Object per operator, addressed by
  `idFromName(userId)`, so one operator can never be handed another's
  positions (`src/app/api/desk/route.ts`).
- Command reduction: a single `DeskCommand` union applied by the same
  `applyCommand` on both sides, client-optimistic, server-authoritative.
  425 lines of tests over the reducers.
- Order lifecycle simulation: `src/lib/sim/engine.ts`, pure, 333 lines
  of tests. Stops, take-profit ladders, trailing stops, break-even,
  maximum holding time.
- Risk rule resolution: a scope chain (default → strategy → account →
  symbol) resolved in `src/lib/risk/resolve.ts` and read at the moment a
  limit applies.
- Compliance evaluation: data-driven rules, editable by the owner,
  advisory by construction. The engine never asserts an account *is*
  compliant, and its own header states the wording policy: no bare
  "approved", "safe", "compliant" or "allowed".
- Journal: persisted in D1, read back per desk, capped on read.
- Alarm lifecycle: the desk stops waking when it is neither running nor
  holding positions, which is a cost control as much as a correctness
  one.

**Partial**

- Exness connection. Signing, client, types and a diagnostic route are
  written and tested (13 tests, including verification against an
  independent Ed25519 implementation). It is inert: no credentials are
  declared in `cloudflare.config.ts`, and `/api/exness/status` truthfully
  reports "not connected". Reconciliation, the WebSocket and the live-
  beside-simulated panel are not built.
- Market data. Live where OANDA credentials are set, simulated otherwise,
  and the feed state is first-class so the desk can say which it is.
  Candles and quotes come from one vendor deliberately — the file records
  that two vendors drifted the moment one went live.

**Simulated — and labelled as such**

- Entry signals. `src/lib/sim/signals.ts` describes its own decision as
  "a sensitivity-weighted coin flip on a priced symbol. It is NOT a
  strategy, carries no edge, and must never be described as one." This
  is the module the Python engine is for.
- Fills. `engine.ts` lists its omissions in its header: fills land
  exactly at the trigger, no slippage, no gapping, no partial fill, no
  requote, no commission, no swap, and exits trigger on the mark rather
  than the bid or ask. It then says the part that matters: "Every one of
  those omissions flatters the result."
- Prices, when no feed is configured: a bounded random walk per symbol.

**Must remain for paper trading** — `engine.ts`, `signals.ts`,
`reduce.ts`, the simulated price walk, and every "Simulated" and "Paper
trading" label in the UI. The paper mode is a mandatory safety
restriction in this build, not a development convenience.

**Eventually replaced or adapted** — `signals.ts` (by the Python
strategy engine), and `engine.ts`'s stop enforcement (which must become
a *monitor* of a broker-resting stop rather than the thing enforcing it;
`LIVE-EXECUTION-SCOPE.md` §4 already states this rule).

### 1.3 Unused or redundant modules

A reference scan over `src/lib` and `src/components` found **no dead
modules**. `src/types/` is an empty directory and can go. The seed file
(`src/lib/mock/seed.ts`) ships zero accounts and zero strategies by
design and is not redundant: it still carries the default rule set and
one symbol-tier override.

### 1.4 Existing integration boundaries

These are the seams the Python engine can attach to without a refactor.
Each is already a narrow, typed interface.

1. **`DeskCommand`** (`src/lib/desk/types.ts`) — every change an operator
   can make, as one union. A signal arriving from outside is a new
   command, not a new subsystem.
2. **`SignalResult`** (`src/lib/sim/signals.ts`) — `{ opened, events,
   halt }`. The contract an external strategy service must satisfy.
3. **`PriceMap` / `QuoteSnapshot`** — how prices enter the loop.
4. **`loadQuotes()`** (`src/lib/quotes/server.ts`) — one function, one
   cache, called by both the route and the Durable Object. A second feed
   source would be added here, not alongside.
5. **`/api/desk`** — the only state surface, session-gated.

### 1.5 Security assessment of what exists

**Sound**

- No secret is committed. `.dev.vars` is gitignored and untracked; only
  `.dev.vars.example` is in the tree.
- No broker password is collected anywhere, consistent with the standing
  constraint.
- Credentials never reach React. Every secret is read through
  `cloudflare:workers` inside the Worker, and `/api/exness/status`
  deliberately withholds the key, the signature and the access-point
  host from its own diagnostic output.
- Session cookies: `Secure` derived from the scheme rather than from
  `NODE_ENV`.
- `x-forwarded-for` is deliberately *not* forwarded into the auth
  handler, with a comment explaining that relaxing `ipAddressHeaders`
  later would otherwise turn it into a rate-limit bypass.
- The Exness client has no order path, and the file argues that this is
  structural rather than intentional: one request function, GET
  hard-coded, no method argument, read-only response types.
- No CORS anywhere in the repository. The attack surface is one origin.

**Weaknesses, carried into section 6**

- **W1. No per-email rate limit.** `/sign-in/email` is limited to five
  attempts per five minutes *per IP*. A distributed attempt against the
  single known operator address is not slowed.
- **W2. Preview URLs are not disabled.** `cloudflare.config.ts` has no
  `previewUrls: false`, so the Worker is reachable at alternate
  hostnames that the operator is not watching.
- **W3. No security headers.** No CSP, no `X-Frame-Options`, no HSTS
  anywhere in the Worker or the app.
- **W4. The operator password needs rotating.** It was echoed into a
  terminal during development. The value is not recorded here or
  anywhere in the repository.
- **W5. `src/types/` is empty** — trivial, listed for completeness.

---

## 2. Deliverable 2 — Current architecture

```mermaid
flowchart TB
    subgraph Browser["Operator's browser"]
        UI["React desk<br/>Zustand mirror"]
        VS["localStorage<br/>view prefs only"]
    end

    subgraph CF["Cloudflare Worker — et-scalp"]
        W["src/worker.ts"]
        AU["/api/auth/*<br/>Better Auth"]
        DK["/api/desk<br/>session gate + routing"]
        QT["/api/quotes, /api/candles"]
        EX["/api/exness/status<br/>inert"]
        subgraph DO["Durable Object — DeskBot (one per operator)"]
            ST["DO storage<br/>accounts, strategies, rules,<br/>positions, bot state"]
            TK["tick() every 2500 ms<br/>alarm-driven"]
            EN["engine.ts — order lifecycle"]
            SG["signals.ts — coin-flip entries"]
        end
    end

    D1[("D1 — et-scalp-auth<br/>users, sessions, desk_journal")]
    OA["OANDA practice<br/>quotes + candles"]
    EXN["Exness Trader API<br/>NOT CONNECTED"]

    UI -->|"poll 2.5s + commands"| DK
    UI --> AU
    UI --> QT
    DK --> DO
    TK --> EN --> SG
    TK -->|"loadQuotes()"| OA
    DO --> ST
    DO -->|"journal rows"| D1
    AU --> D1
    EX -.->|"no credentials"| EXN
    VS -.- UI
```

Everything inside the Worker boundary is one deployment. There is no
second process anywhere in the system today.

## 3. Deliverable 3 — Proposed architecture

The engine is a **research and signal service**. The Durable Object
stays the loop and stays the owner of state.

```mermaid
flowchart TB
    subgraph Laptop["Operator's Windows 11 laptop — intermittent"]
        subgraph PY["Python 3.11+ / FastAPI — localhost only"]
            SE["Strategy engine<br/>modular"]
            RG["Regime detection"]
            MI["Market intelligence"]
            BT["Backtester"]
            RK["Risk pre-check"]
            LS[("Local store<br/>bars, studies, runs")]
            AG["Agent loop<br/>outbound only"]
        end
        MT5["MetaTrader 5 terminal<br/>Exness DEMO"]
        CONN["MetaTrader5 Python pkg<br/>READ-ONLY release 1"]
    end

    subgraph CF["Cloudflare Worker — unchanged ownership"]
        IN["/api/engine/*<br/>session or agent token"]
        subgraph DO["DeskBot Durable Object"]
            TK["tick() 2500 ms"]
            PR["Proposal inbox<br/>TTL-bounded"]
            EN["engine.ts<br/>order lifecycle"]
            SG["signals.ts<br/>fallback, still paper"]
        end
    end

    D1[("D1 — journal, auth")]
    UI["React desk"]

    MT5 --> CONN --> MI
    CONN --> BT
    MI --> RG --> SE --> RK --> AG
    BT --> LS
    AG -->|"HTTPS out: poll for work,<br/>POST signed proposals"| IN
    IN --> PR
    PR --> TK
    TK --> EN
    TK -.->|"only while unbound —<br/>a bound desk opens nothing"| SG
    DO --> D1
    UI --> IN
    UI --> DO
```

**Why the laptop talks outward and never listens.** The brief specifies
a localhost API with a strict CORS allowlist. Outbound-only is strictly
safer and strictly simpler, and it removes four problems at once: no
inbound port, no CORS policy to get wrong, no Private Network Access
preflight to fight (see R3), and it works unchanged behind NAT, on
hotel wifi, and through a VPN. The Worker cannot dial a laptop in any
case — there is no inbound path to it — so a pull model is not a
preference, it is the only shape that functions.

The local FastAPI service still exists and still binds to `127.0.0.1`
for the operator's own tools and for the backtester UI. It is simply
not the integration channel.

**What happens when the laptop is closed.** The desk keeps running on
its own loop and keeps managing every open position — stops, targets,
trailing, holding time, all unchanged. Proposals carry a TTL, and when
none is fresh the desk **opens nothing** and journals why.

The operator must be able to read "no engine" on screen. A quiet desk
and a working desk look identical from outside, and `signals.ts`
already learned that the expensive way: "A desk with no strategy ran
for 27 hours reporting Running and generating nothing." A desk that is
deliberately declining entries must never be mistakable for one that is
hunting them and finding none.

**The binding is per desk, not global.** A desk with no engine
configured keeps today's behaviour exactly — the paper signal generator
runs, which is the whole of the current paper-trading product and must
not regress. "Engine required" applies once a desk is bound to an
engine. One flag, two states, both visible.

---

## 4. Deliverable 4 — Preservation plan

Nothing in this list is to be removed, rewritten or refactored by
Master 02 onward.

| Preserve | Why | Protection |
|---|---|---|
| `src/lib/auth/**`, `src/app/login/**` | Working, hardened, non-obvious. The handler indirection in `actions.ts` exists for a reason that is easy to undo by accident. | No change permitted except W1 (per-email limit) |
| `src/app/api/desk/route.ts` | The one state surface and the one session gate | Additive only |
| `src/lib/desk/reduce.ts` | 753 lines, 425 lines of tests, both sides depend on it | New command variants only |
| `src/lib/desk/bot.ts` | The loop | Additive: a proposal inbox, nothing removed |
| `src/lib/risk/**`, `src/lib/compliance/**` | Operator-owned rules; compliance wording policy is a standing constraint | Unchanged |
| `src/lib/sim/engine.ts` | Paper-trading lifecycle; mandatory in this build | Unchanged in Master 02–04 |
| `src/lib/sim/signals.ts` | Still the entry generator for an unbound desk — the current paper product | Kept, not deleted, when the engine lands |
| Journal and history pages | Audit trail | Unchanged |
| `cloudflare.config.ts` | Deployment source of truth | One careful addition, see 5.2 |
| Every "Simulated" / "Paper trading" label | Standing constraint | Must survive every later phase |

**Minimum change to support the engine:** one new route group, one new
command variant, one new field on the desk state, one secret. That is
the whole of it. Details in section 5.

---

## 5. Deliverable 5 — Required file and folder changes

### 5.1 New

```
engine/                          # Python, its own venv, not in the Worker build
  pyproject.toml
  README.md
  src/et_engine/
    __init__.py
    config.py                    # reads .env, never committed
    agent.py                     # outbound loop: poll, propose, back off
    api.py                       # FastAPI, binds 127.0.0.1 only
    connectors/
      mt5.py                     # READ-ONLY in release 1
      contracts.py               # symbol mapping to the desk's canonical names
    strategy/
      base.py                    # Strategy protocol
      registry.py
    intelligence/
      regime.py
      features.py
    risk/
      precheck.py                # mirrors src/lib/risk, advisory only
    backtest/
      runner.py
      report.py
    store/
      bars.py                    # local persistence (SQLite or Parquet)
  tests/
docs/
  MASTER-01-AUDIT.md             # this file
  ENGINE-PROTOCOL.md             # the wire contract, written in Master 02
src/app/api/engine/
  poll/route.ts                  # engine asks: anything to do?
  proposal/route.ts              # engine posts a signal proposal
  status/route.ts                # desk asks: is an engine attached?
src/lib/engine/
  types.ts                       # Proposal, EngineStatus — shared shapes
  verify.ts                      # agent token check, replay window
```

### 5.2 Modified — additively

- `src/lib/desk/types.ts` — add `{ type: "ingestProposal"; proposal: Proposal }`
  to `DeskCommand`; add `engine: EngineState` to `DeskData`.
- `src/lib/desk/reduce.ts` — handle the new command; in `advance()`,
  take entries from a fresh proposal when the desk is bound to an
  engine, and open nothing when it is bound but no proposal is fresh.
  An unbound desk still calls `generateSignals()` as it does today.
- `src/lib/desk/bot.ts` — no structural change; the tick reads the inbox
  the reducer already filled.
- `cloudflare.config.ts` — add **one** secret, `ENGINE_AGENT_TOKEN`.
  **Warning carried from experience:** `bindings.secret()` declares a
  *required* secret, and `cf deploy` refuses while any declared secret is
  unset. Add the line and set the value in the same sitting, or every
  unrelated deploy is blocked until you do. This is exactly why the four
  Exness secrets are still undeclared.
- `.gitignore` — add `engine/.venv/`, `engine/.env`, `engine/**/__pycache__/`.
- UI — one engine status indicator. Attached / stale / absent, with the
  last proposal time. Not a new page.

### 5.3 Deleted

- `src/types/` (empty).

Nothing else.

---

## 6. Deliverable 6 — Security and integration risk assessment

### Integration risks

**R1 — Two writers to desk state.** *High.* If the Python engine keeps
authoritative positions and the Durable Object also keeps them, they
will disagree, and the disagreement will be discovered during a
position. The existing document already settled the analogous question
for a broker: "the broker is right". Settle this one the same way now:
**the Durable Object owns desk state; the engine owns research state and
proposes.** The engine stores bars, features and backtest runs. It
stores no position it believes in.

**R2 — The laptop is off.** *High, and inherent.* Any design where the
engine owns the loop means the bot stops when the lid closes. The
proposed shape makes this a degraded mode rather than an outage, but the
degradation must be visible on screen and in the journal.

**R3 — Browser-to-localhost, if the brief's inbound model is kept.**
*Medium, and must be verified rather than assumed.* A page served from
`https://et-scalp…workers.dev` calling `http://127.0.0.1:8000` runs into
Private Network Access: Chrome issues a preflight carrying
`Access-Control-Request-Private-Network`, and the local server must
answer with `Access-Control-Allow-Private-Network: true`. Behaviour
differs across Chrome, Firefox and Safari and has changed more than once.
`http://localhost` is generally treated as a potentially trustworthy
origin and so is not blocked as mixed content in Chrome, but that is not
uniform either. **Do not design against my summary of this — verify it
in the three browsers the operator actually uses, in Master 02, before
anything depends on it.** The outbound model in section 3 avoids the
question entirely, which is the main reason it is recommended.

**R4 — The session cookie does not authenticate the engine.** The Better
Auth cookie is `HttpOnly` and scoped to the Worker's origin. It will not
authenticate a request to localhost, and it must never be copied into
one. The engine needs its own credential: a long random
`ENGINE_AGENT_TOKEN`, set on the Worker with `cf workers secrets update`
   and placed
in `engine/.env` on the laptop, sent as a bearer token, compared in
constant time, with a timestamp and a short replay window.

**R5 — MT5 is Windows-only and synchronous.** The `MetaTrader5` package
requires a running terminal on the same machine and blocks. It must sit
behind its own thread or process in the FastAPI service, and every call
must have a timeout. A hung terminal must not hang the agent loop.

**R6 — Symbol mapping.** Exness suffixes instrument names by account
type. The desk's canonical names (`XAUUSD`, `US30`) are not MT5's. One
mapping table, one place, tested — `connectors/contracts.py`. Note the
upside the brief unlocks: `LIVE-EXECUTION-SCOPE.md` records that indices
are **not tradable through the Exness REST API at all**, which made US30
and NAS100 permanently paper-only. Through MT5 they are ordinary
instruments. The MT5 route widens what can eventually be traded.

**R7 — Clock skew.** A signed proposal with a timestamp window will fail
intermittently if the laptop's clock drifts. Check it at agent startup
and log it.

### Security risks

**S1 — Never expose the local API.** Bind `127.0.0.1` explicitly, never
`0.0.0.0`. No port forwarding, no tunnel, no `--host`. If the brief's
inbound model is kept, the CORS allowlist is **exactly** the Worker
origin as a literal string — never a wildcard, never a regex, never
`null`, never reflected from the `Origin` header.

**S2 — MT5 credentials stay on the laptop.** The terminal holds the
demo login. The Worker must never receive it, store it, or display it.
This is the existing "do not collect broker passwords" constraint
applied to the new component.

**S3 — Execution stays disabled, structurally.** Copy the pattern that
already works in `src/lib/exness/client.ts`: the MT5 connector's request
surface should make execution *impossible to add by accident*. Release 1
exposes read functions only — no `order_send` import, no method
parameter, no write types. Adding execution must require editing the
connector on purpose.

**S4 — Keep paper, demo and live separate and visible.** Three distinct
modes, named in the desk state, never inferred, never defaulting
upward. A demo MT5 connection must not make the desk's labels say
anything other than what it is.

**S5 — The engine must not be a confused deputy.** A proposal is a
suggestion. The desk re-checks every risk and compliance rule on the
server before acting on it. The engine's own `risk/precheck.py` is an
optimisation that saves a round trip; it is never the enforcement point.

**S6 — Carried from 1.5:** W1 per-email rate limit, W2 `previewUrls:
false`, W3 security headers, W4 rotate the operator password.

---

## 7. Deliverable 7 — Testing plan

**Preserve.** 113 tests pass today, in five files: `reduce.test.ts`,
`engine.test.ts`, `signals.test.ts`, `sign.test.ts`,
`Field.test.ts`. Every one must still pass at every step. Any phase that
needs an existing test changed needs a written reason.

**TypeScript side, added per phase**

| Phase | Tests |
|---|---|
| 02 | `verify.ts`: valid token, wrong token, absent token, expired timestamp, replayed nonce. Constant-time comparison asserted. |
| 02 | Proposal schema: malformed, unknown symbol, absent fields, hostile values (NaN, Infinity, negative lots, 1e308). |
| 03 | `reduce.ts`: `ingestProposal` accepted; expired proposal ignored; proposal that violates a risk rule rejected *with a journal row*; proposal for an unassigned account rejected. |
| 03 | `advance()`: bound desk takes a fresh proposal; bound desk with a stale proposal opens nothing and journals it; **unbound desk still runs `generateSignals()` unchanged** — this is the regression test that protects the existing paper product. |
| 04 | Degradation: engine goes absent mid-position; positions still managed; stops still evaluated; no new entry opened; one journal row, not one per tick. |

**Python side**

- Unit: strategy protocol conformance, regime classification on fixed
  fixtures, risk pre-check parity against the TypeScript rules (same
  inputs, same verdicts — a table-driven test shared between both).
- Connector: MT5 mocked at the package boundary; **no test may require a
  live terminal**. One manual smoke script, clearly marked, for the
  operator to run against demo.
- Backtester: determinism (same seed, same result), and a deliberate
  no-edge control — a random strategy must not report a profit the
  harness treats as signal.
- Agent: offline, 500, 429, timeout, clock skew, token rejected.
  Exponential back-off asserted.

**End-to-end, by hand, in order**

1. Engine attached, desk shows attached, no proposals: desk behaves
   exactly as today.
2. One proposal accepted: position opens in paper mode, journal row
   names the engine as source.
3. One proposal that breaks a risk rule: rejected, journal row,
   no position.
4. Laptop closed mid-position: desk continues, status reads stale,
   stop still evaluated, position still managed.
5. Laptop reopened: engine reattaches, no duplicate position, no
   replayed proposal.
6. Token rotated on the Worker only: engine is refused, desk says so.

**The closed-tab test still applies** and is still outstanding from
phase A: start the bot, close every tab, come back later, confirm it
ran. That one is the operator's to run, and it should be done before
Master 02 rather than after.

---

## 8. Deliverable 8 — Implementation plan, Master 02 onward

Each master is a branch, tests green before commit, and nothing in the
preservation list is touched.

**Master 02 — Protocol and scaffold. No trading logic.**
Write `docs/ENGINE-PROTOCOL.md`: the proposal shape, the token scheme,
the timestamp window, the TTL, the degraded-mode contract. Add
`src/lib/engine/types.ts` and `verify.ts` with tests. Scaffold `engine/`
with FastAPI bound to loopback, a health endpoint, and an agent loop
that polls and proposes nothing. Verify R3 in the operator's browsers
and record the result. Deliverable: the two halves can talk, and
exchange nothing.

**Master 03 — Proposal ingestion, paper only.**
`ingestProposal` in `reduce.ts`, `engine` state on `DeskData`, the
`/api/engine/*` routes, the bound/unbound flag, and the desk status
indicator. The engine still proposes nothing real — a fixed test
proposal behind a flag is enough. Deliverable: a proposal can open a
simulated position, a bad one cannot, and a bound desk with no fresh
proposal opens nothing and says so.

**Master 04 — MT5 read-only connector.**
`connectors/mt5.py`, the symbol mapping, bar ingestion to local storage.
Read-only, structurally. Deliverable: real demo-account market data in
the engine, compared against OANDA's for the same instrument — a
disagreement here is a finding, not a nuisance.

**Master 05 — Strategy engine and backtester.**
The strategy protocol, the registry, the backtest runner, the no-edge
control. Still nothing proposed live. Deliverable: a strategy can be
written, run over history, and reported on honestly.

**Master 06 — Regime detection and market intelligence.**
Features and classification, feeding the strategy engine.

**Master 07 — Live proposals, paper execution.**
The engine proposes from a real strategy; the desk opens simulated
positions. This is the first point at which the whole system does
something end to end. Run it for a sustained period and compare its
paper results against the coin-flip baseline — if a real strategy
cannot beat a coin flip in paper, nothing after this matters.

**Master 08 — Security hardening.**
W1 through W4, token rotation procedure, and a review of everything
added since Master 02.

**Not scheduled, and deliberately:** demo order execution, live order
execution. Those belong to the Exness phase C/D ladder in
`LIVE-EXECUTION-SCOPE.md` and need a decision from the operator that
this audit does not pre-empt. The paper-trading restriction stands
throughout Masters 02 to 08.

---

## 9. What this audit did not do

- Did not run the app signed in. There is no operator session available
  to this audit, so the desk pages were read, not exercised.
- Did not contact Exness, OANDA or MT5.
- Did not benchmark the backtester or size the local storage, because
  neither exists.
- Did not verify R3 (Private Network Access) in a browser. It is written
  as a question for Master 02 for exactly that reason.

---

## 10. Decisions needed before Master 02

1. ~~**Who owns the trading loop?**~~ **Decided: the Durable Object.**
   The engine proposes and never holds a position it believes in. R1 is
   closed by this: there is one writer to desk state, and it is the
   desk. R2 becomes a degraded mode to design for rather than a risk to
   mitigate.
2. ~~**Inbound or outbound?**~~ **Decided: outbound only.** The laptop
   polls and posts; it never listens. R3 is closed — there is no
   Private Network Access question left to verify, and no CORS policy
   to get wrong. The local FastAPI service still binds `127.0.0.1` for
   the operator's own tooling and the backtest UI; it is simply not the
   integration channel. S1 narrows to one rule: never bind `0.0.0.0`.
3. ~~**Engine-required, or fallback?**~~ **Decided: engine-required.**
   A bound desk with no fresh proposal opens nothing and journals why.
   This is the safer of the two and it was chosen over the
   recommendation, which is worth recording: the cost is that the
   degraded path is exercised only when it happens for real, so its
   tests carry more weight than they otherwise would. See the Master 03
   and 04 rows in section 7.

   One reading was supplied rather than stated, and it should be
   challenged if it is wrong: this applies to a desk **bound to an
   engine**. An unbound desk keeps today's paper behaviour, because
   otherwise the current product stops opening positions the moment
   this lands and stays that way until Master 07.
4. **The loss limit** — still open, from `LIVE-EXECUTION-SCOPE.md` §6.4:
   the largest loss in money this is allowed to produce before it stops
   on its own. **Not blocking Master 02.** Nothing executes before
   Master 07 at the earliest, and no real money before the Exness
   phase C/D ladder. It belongs in the design before either, not in a
   settings page added afterwards.
5. ~~**MT5 instead of Exness REST, or beside it?**~~ **Decided: beside
   it.** MT5 demo for safe testing, market data and indices; the Exness
   REST plan stays the eventual live path, because it is the one that
   survives a closed laptop — which is the same reasoning as 10.1.
   The cost is accepted: two broker surfaces to keep working. R6's
   symbol mapping now has to be right for both.

**Master 02 is unblocked.**
