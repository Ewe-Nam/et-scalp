# Master 04A — Multi-provider MT5 account support

**Architecture audit and implementation plan. Not an implementation
authorisation.** Nothing in this report has been built. No broker was
connected, no credential was requested or handled, no order was placed, no
file under `src/` was changed, and nothing was deployed.

ET Scalp remains **paper-trading only**.

---

## 0. Git discipline

| | |
|---|---|
| Branch | `feature/python-engine-foundation` |
| Commit at start | `057a8f0` |
| Working tree at start | clean |
| Protected `main` baseline | **`9c10f72`** — untouched |

Only this document and its commit are added.

### How to read the evidence markers

| Marker | Meaning |
|---|---|
| **[CODE]** | Read directly from this repository at `057a8f0`. Verifiable. |
| **[OFFICIAL]** | From a provider's own document. |
| **[THIRD-PARTY]** | From commentary sites, not the provider. Indicative only. |
| **[ASSUMPTION]** | My inference. Stated so it can be challenged. |

The distinction is not decoration. §3 and §4 contain provider claims that
**contradict each other**, and acting on the wrong one has consequences for
a funded account.

---

## 1. Existing account architecture

### 1.1 The model already has most of the shape required

`BrokerAccount` **[CODE: `src/lib/types.ts`]** already carries:

| Field | Type | Master 04A §3 requirement |
|---|---|---|
| `kind` | `"broker" \| "prop-firm"` | account type |
| `providerId` | `string \| null` | **provider** |
| `broker` | `string` | provider name |
| `platform` | `"MT4" \| "MT5" \| "cTrader" \| "Match-Trader"` | **trading platform** |
| `label` | `string` | descriptive account name |
| `mode` | `"Paper" \| "Live"` | — |
| `status` | `"Connected" \| "Delayed" \| "Disconnected"` | connection status |
| `server` | `string` | **broker server** |
| `accountId` | `string` | account identifier |
| `currency` | `string` | account currency |
| `balance`, `equity`, `freeMargin` | `number` | balances |
| `leverage` | `number` | leverage |
| `symbolMap` | `SymbolMapping[]` | symbol mapping |
| `enabled` | `boolean` | enable/disable |
| `automationEnabled` | `boolean` | **automation eligibility** |
| `compliance?` | `ComplianceProfile` | permissions / eligibility |

**This is a much better starting point than the brief assumes.** The
provider-neutral account model §10 Phase A asks for largely exists. What is
missing is narrower and listed in §6.3.

Note the existing docstring on `accountId`: *"Displayed masked by default.
Mock data only — never a real credential."* **[CODE]** The masking
requirement of §9 is already honoured in intent.

Missing against §3: **margin** (only `freeMargin` exists, not used margin),
and any notion of a **credential reference**.

### 1.2 Provider policy registry

`src/lib/compliance/providers.ts` **[CODE]** holds `SEED_PROVIDERS`, a
`ProviderPolicy[]` with per-`Platform` automation posture
(`automation-capable` / `manual-only`), programs, phases, account sizes and
regions. Its header states the extension path explicitly:

> *"Adding another provider: append a `ProviderPolicy` to `SEED_PROVIDERS`.
> No other file needs to change — the editor, the rule engine and the status
> UI all read the registry."* **[CODE]**

Only **FundedNext** is seeded today. Exness and XM are not in the registry at
all, because both are brokers rather than prop firms and `providerId` is
documented as *"Null for broker accounts."* **[CODE]**

**This is the first real design tension.** Master 04A asks for a
*provider-independent* model covering Exness, XM **and** FundedNext. The
current model splits provider policy (prop-firm only) from broker identity (a
free-text `broker` string). Either brokers get policy entries too, or
provider-level automation policy stays unavailable for Exness and XM. See
§15, decision D2.

### 1.3 Compliance rule engine

`RuleKey` **[CODE]** already enumerates keys that map directly onto the
provider findings below:

`paper-trading-only`, `account-eligibility-review`, `platform-permitted`,
`ea-addon-confirmed`, `min-holding-time`, `max-trades-per-hour`,
`max-orders-per-minute`, `no-tick-scalping`, `no-copy-trading`,
`no-cross-account-hedging`, `no-third-party-messaging`,
`strategy-identity-required`, `daily-loss-cap`, `max-drawdown-cap`,
`account-exposure-cap`, `vps-agent-health`.

`ea-addon-confirmed` and `strategy-identity-required` anticipate precisely
the FundedNext constraints in §4. `no-cross-account-hedging` anticipates the
XM constraint in §3. **The compliance vocabulary needed for this master
already exists**; what is missing is binding it to real accounts.

### 1.4 Where state actually lives — and the central constraint

**[CODE: `src/lib/desk/bot.ts`]** The Durable Object stores the entire desk
as **one blob** under a single key:

```ts
this.cached = (await this.ctx.storage.get<DeskData>("state")) ?? seedDeskData();
await this.ctx.storage.put("state", data);
```

`DeskData` **[CODE]** holds `accounts[]`, `strategies[]`, `defaults`,
`overrides`, `positions[]`, `closedTrades[]`, `alerts[]`, `rules[]`,
`providers[]`, `botState`, `activeStrategyId`, **`selectedAccountId`**,
`simPrices`, `feed`.

Two consequences dominate everything that follows.

**(a) The trading loop is single-account.** There is exactly one
`selectedAccountId` and one `activeStrategyId`, and the admission gate reads
`accounts.find((a) => a.id === ctx.selectedAccountId && eligible(a))`
**[CODE: `src/lib/sim/admit.ts:164`]**. The desk does not iterate accounts.
It trades *the selected one*. Its own docstring says the selection *"outlives
every tab"* and that choosing an account on screen chooses the account the
bot trades **[CODE]**.

So the data model is multi-account; **the loop is not**. Supporting three
providers concurrently is not a matter of adding rows.

**(b) A proposal does not name an account.** `Proposal` **[CODE:
`src/lib/engine/types.ts`]** carries `deskId`, `symbol`, `direction`,
`entryType`, `entryPrice`, `stopLoss`, `takeProfits`, `strategyId`, `regime`,
`setupScore`, `createdAt`, `expiresAt` — and **no `accountId`**. The desk
applies it to whichever account is selected.

This is currently a security *feature*: the engine cannot choose which
account it trades, so a compromised engine cannot redirect orders. Adding
multi-account execution means either adding `accountId` to the proposal and
validating it against the desk's grants, or keeping the desk authoritative
and accepting that the engine cannot target an account. **This is the single
most consequential decision in this master.** See §15, decision D1.

### 1.5 Risk resolution

`SCOPE_PRECEDENCE = ["symbol", "strategy", "account", "global"]` **[CODE:
`src/lib/risk/resolve.ts`]**, with the account scope already present and
already resolved per account in `accountGate` **[CODE]**. Per-account limits
are therefore **already supported** for daily loss, drawdown, consecutive
losses, open positions, orders per minute and trades per hour.

Note the asymmetry: compliance rules have a `provider` scope
(`RuleScopeKind`) but risk rules do **not** (`RiskScopeKind`). A
provider-level risk default — "every FundedNext account gets this drawdown
cap" — has nowhere to live today. See §15, decision D5.

### 1.6 Persistence

Migrations `0000`–`0004` **[CODE: `drizzle/`]** cover Better Auth tables, the
desk journal, the engine protocol, engine authorisation and sign-in attempts.
**No migration creates an accounts table.** Accounts exist only inside the
Durable Object blob. Credentials have nowhere to go today, which is why §7
proposes new tables rather than extending existing ones.

---

## 2. Existing Exness integration status

### 2.1 What exists

`src/lib/exness/` **[CODE]** — `client.ts`, `sign.ts`, `sign.test.ts`,
`types.ts`; plus `src/app/api/exness/status`.

It is **deliberately read-only**, and structurally so. From `client.ts`:

> *"The one request function takes no method at all and hard-codes GET, the
> types in `types.ts` cover only read responses, and no order path is written
> down anywhere in this directory."* **[CODE]**

Covered responses: access point, account details, instrument name list,
limits, trading-state snapshot **[CODE]**.

### 2.2 The finding that reframes this whole master

`LIVE-EXECUTION-SCOPE.md` §2 **[CODE, sourced to the Exness API Developer
Portal, Trader API 1.0.2]** records:

> *"An earlier draft assumed Exness meant MT5, and MT5 means a Windows
> machine running the terminal with a bridge beside it and a tunnel back to
> the cloud. That is not necessary. This is a signed REST and WebSocket API
> that a Durable Object can talk to directly."*

Confirmed there **[OFFICIAL, via that document]**:

- **Orders**: place, modify, cancel, close via signed REST.
- **SL/TP is a server-side order object**, not a client-side rule — `sltp`
  is an order type, and placement rules treat SLTP specially under
  `close_only`.
- **Ed25519 signing**, fully documented.
- **Scoped keys**: Read-only covers 1–10 accounts; **Full access covers
  exactly one account**. Keys carry expiry and allowed-IP lists.
- **Idempotency** is specified, with retention described only as "limited".
- **Mutations are asynchronous** — ACK plus `operation_id`, with the real
  result arriving via Server Events.
- **Rate limits and hosts are discovered**, not hardcoded.

**Therefore Exness does not need MT5 at all.** The brief's framing — that all
three providers use MT5 — is true of the *accounts*, but for Exness the
better integration is the REST API the Durable Object can reach directly,
with no terminal, no laptop and no tunnel.

**This matters enormously for the architecture**: it means one provider can
be driven entirely from the cloud and two cannot. §5 is built around that
split.

### 2.3 What remains incomplete for Exness

**[CODE, from the same document]**:

- **Indices are not tradable** through the API — stocks and indices including
  suffix variants are unsupported. US30 and NAS100 in the desk's symbol table
  are permanently paper-only.
- **No demo environment is documented.** Example keys read
  `exnsk-live-example`. If access is live-only, the first order is real money.
  Recorded there as *"the single biggest open risk in the document."*
- **Which account types qualify is unknown** — MT4, MT5, Standard, Cent, Pro
  and Raw Spread are never named.
- **Full KYC is required** before API access is enabled.
- **SLTP trigger behaviour while disconnected is not stated** — everything
  points that way, nothing confirms it. Flagged for verification with a real
  order and a deliberately disconnected client.

That last one is the direct analogue of the G3 outage property this session
has been proving against the simulated desk. **The same question has to be
answered against each real provider separately**, and a pass on the Durable
Object says nothing about Exness, XM or FundedNext.

### 2.4 Coexistence

REST integration and an MT5 account can coexist without conflict, because
they are different transports to the same account. The risk is **double
execution**, not incompatibility: if both a REST path and a terminal path are
live for one account, two orders can result from one intent. §10 treats
"exactly one execution transport per account, enforced structurally" as a
hard requirement.

---

## 3. XM MT5 findings

### 3.1 The official position contradicts the popular one

**[OFFICIAL — XM Client Agreement]** The XMGlobal Client Agreement states
that clients may not use automated software, algorithms, trading signals or
trading strategies other than those XM makes available on its Electronic
Trading Platform, **without XM's prior written consent**.

**[THIRD-PARTY]** Most commentary sites say the opposite — that EAs are
freely permitted on XM MT4/MT5, with claims ranging from "no restrictions on
strategy type, trade frequency or holding period" to "hedging across multiple
accounts or brokers is prohibited" to a dated claim that EAs must open orders
without SL or TP. **These sources contradict each other and the agreement.**

### 3.2 What this means for ET Scalp

**The correct engineering posture is that XM automation is NOT permitted
until the operator holds written consent from XM for their specific entity
and account.** Reasons:

1. The agreement is the authoritative document; blog posts are not.
2. XM operates multiple regulated entities with different agreements. Which
   one applies depends on the operator's account.
3. The downside is asymmetric: being wrong means breaching a client
   agreement on a live account.

This maps onto an existing primitive. An XM account should default to the
`manual-only` posture already modelled in `PlatformPolicy` **[CODE]**, with
the existing `account-eligibility-review` rule unsatisfied until the operator
records their written consent — exactly as FundedNext accounts already
default to "Compliance review required" per the standing project constraint.

### 3.3 Unresolved for XM

- Which XM entity's agreement governs the operator's account. **[UNKNOWN]**
- Whether consent, once given, is per-account or per-client. **[UNKNOWN]**
- Whether XM offers any official API. **No evidence of one was found**; the
  assumption is that **XM is terminal-only** **[ASSUMPTION]**, i.e. execution
  requires a locally running MT5 terminal.
- XM symbol naming and contract specs were **not** verified. XM is widely
  described as using suffixed symbols on some account types, but I did not
  confirm this against XM's own contract specifications, and §7 must not be
  built on an unverified mapping.

---

## 4. FundedNext MT5 integration and compliance findings

### 4.1 Findings

All **[THIRD-PARTY]** unless marked otherwise. The policy most cited is
dated **8 September 2026**, and sources were checked between roughly
September and November 2026.

| Rule | Reported position |
|---|---|
| **Account size cap** | EAs permitted only on accounts **under $50,000**; $50,000 and above must be traded manually |
| **Platform** | EAs on **MT4/MT5 only**; prohibited on cTrader and Match-Trader regardless of size |
| **Paid add-on** | EA use requires a **separate, non-refundable paid add-on**, distinct from the challenge fee |
| **Strategy identity** | Each EA must reflect the trader's own customised settings; **identical configurations across your own accounts are not allowed** |
| **No stage switching** | Cannot switch between manual and automated across challenge and funded stages, in either direction |
| **Banned behaviours** | Grid trading banned; martingale not clearly addressed; **bots designed specifically to pass challenges prohibited** |

**Conflicting outlier**: at least two sources claim EAs are fully permitted
across all FundedNext models with no strategy restrictions. These may refer
to a different product line (futures) or be outdated. **The conflict is
unresolved and must not be resolved by picking the permissive reading.**

### 4.2 How this lands in the existing model

Remarkably well, because the primitives already exist **[CODE]**:

| Finding | Existing primitive |
|---|---|
| Platform restriction | `PlatformPolicy` per `Platform`, already `manual-only` for cTrader and Match-Trader in the seed |
| Paid add-on | `RuleKey` **`ea-addon-confirmed`** |
| Strategy identity | `RuleKey` **`strategy-identity-required`** |
| Eligibility unverified | `RuleKey` **`account-eligibility-review`** |
| Account size | `ProviderPolicy.accountSizes` |
| Program / phase | `ProviderPolicy.programs`, `.phases` |

**One concrete gap found by cross-referencing.** The seeded
`accountSizes: [6000, 15000, 25000, 50000, 100000, 200000]` **[CODE]**
includes three values at or above the reported $50,000 EA cap. Under the
reported rule, a 50k, 100k or 200k FundedNext account is **manual-only**, yet
the seed's MT5 policy is `automation-capable` for all sizes. The seed's own
header disclaims being a statement of fact, so this is not a defect — but a
size-aware eligibility check is required, and today nothing computes one.

### 4.3 The compliance posture this master must preserve

The standing project constraint — *"Do not pre-approve any account. Default
all FundedNext accounts to 'Compliance review required'"* — is already
honoured by `FUNDEDNEXT_DISCLAIMER` **[CODE]**, quoted verbatim wherever a
profile is created or edited.

**That posture must extend to every provider added in this master.** The
brief's own wording is the right rule: *"Do not enable automation merely
because the account uses MT5."* An account's automation eligibility must be
an independently recorded, operator-verified fact, never a derived default.

---

## 5. Recommended MT5 connection architecture

### 5.1 The split

| Provider | Recommended transport | Needs a local terminal? |
|---|---|---|
| **Exness** | Signed REST + WebSocket from the Durable Object | **No** |
| **XM** | MT5 terminal + Python adapter | **Yes** |
| **FundedNext** | MT5 terminal + Python adapter | **Yes** |

Treating all three as "MT5 accounts" and forcing Exness through a terminal
would discard a cloud-reachable, idempotent, IP-pinnable API in favour of a
Windows laptop. **Recommended: do not do that.**

### 5.2 The MT5 terminal constraint, and what it forces

**[THIRD-PARTY — MQL5 community; no official MetaQuotes statement found]**
The `MetaTrader5` Python package attaches **one terminal per process**. Every
call after `initialize()` goes to that terminal until `shutdown()`. Running
several accounts concurrently requires **separate terminal installations in
separate folders**, each with its own `initialize(path=...)`, driven by
**separate Python processes**. A terminal holds one active account; logging in
again from another script re-logs the shared terminal. Without an explicit
`path`, the package may attach to the **wrong terminal**, including the
Strategy Tester's copy.

Consequences for ET Scalp:

1. **One OS process per MT5 account.** Not threads. Not one agent polling
   several accounts.
2. **Each process must assert which terminal it is attached to** after
   `initialize()` — path, login and server — and refuse to trade if it does
   not match the account it was started for. This is the direct defence
   against cross-account position attribution (§11).
3. **Operational cost is linear in accounts** and is borne on a Windows
   machine that must stay awake.

### 5.3 Preserving single ownership of the trading loop

The brief's hardest requirement: the Python agent must execute without
becoming a second owner of the loop. The existing protocol already answers
this, and the answer should not be redesigned.

Today the engine **proposes** and the Durable Object **decides** **[CODE]**.
`runEngine` is called before any gate, and the desk admits or refuses on its
own. The standing rule is *"Python must not independently open, manage or
close positions."*

Extending that to execution means adding a second verb, not a second owner:

```
engine  --proposal---->  DO           (today: the engine asks)
DO      --decision---->  journal      (today: the desk decides)
engine  --poll-------->  DO           (new: "is there authorised work for account X?")
DO      --instruction->  engine       (new: a signed, account-scoped, expiring order to place)
engine  --receipt----->  DO           (new: what the broker actually did)
```

Properties this must have:

- **The engine polls; the Worker never initiates.** Preserves the Master 02
  constraint that the Worker must never connect to the laptop. No inbound
  port, no tunnel.
- **An instruction is issued by the desk**, after its gates, naming the
  account, the broker symbol, the volume and the idempotency key. The engine
  does not choose any of them.
- **Instructions expire**, like proposals do today (`expiresAt`).
- **The engine reports a receipt**; the desk reconciles. The broker is the
  source of truth, as `LIVE-EXECUTION-SCOPE.md` already states **[CODE]**.
- **Replay protection reuses the existing D1 ledger**
  (`0003_engine_authorization`), which already refuses a replayed proposal.
  An instruction needs the same treatment, keyed so that the same instruction
  executed twice is impossible.

**Laptop shutdown behaviour is the unavoidable weakness.** If the laptop
sleeps mid-instruction, the desk cannot know whether the order reached the
broker. The only safe design is: the desk marks the instruction
*unreconciled*, refuses to issue another for the same intent, and requires
reconciliation against the broker's own history on reconnect. **An
unreconciled instruction must block further automation on that account rather
than be retried.** This is the duplicate-order problem and it has no clever
solution — only a conservative one.

### 5.4 Options assessed

| | Exness REST | One terminal, switching accounts | One terminal per account | Third-party MT5 bridge |
|---|---|---|---|---|
| Authentication | Ed25519, scoped, IP-pinnable **[OFFICIAL]** | terminal login | terminal login per install | varies |
| Concurrent accounts | Yes (read 1–10; **write exactly one per key**) | **No** — one active account | Yes | varies |
| Account switching | N/A | re-login, **affects all scripts** | not needed | varies |
| Market data | API | terminal | terminal | varies |
| Order submission | REST, async ACK | Python API | Python API | varies |
| Execution confirmation | Server Events + operation status | synchronous result + reconcile | same | varies |
| Disconnection recovery | idempotency key, **"limited" retention** | reconcile against history | same | varies |
| Duplicate prevention | idempotency key | desk-side ledger only | desk-side ledger only | varies |
| Laptop shutdown | **unaffected** | trading stops | trading stops | trading stops |
| Latency | cloud-to-broker | laptop-to-broker | same | extra hop |
| Security | no credential on the laptop | MT5 password on the laptop | same | **third-party sees credentials** |
| Cost | none | one machine | one machine, N installs | licence |

**Recommendation.** Exness via REST; XM and FundedNext via one terminal per
account with one process each; **no third-party bridge** — it would put
broker credentials in someone else's software, which §8 forbids.

---

## 6. Multi-account data model

### 6.1 Keep

`BrokerAccount` as it stands. It is provider-neutral already.

### 6.2 Add

| Field | Why |
|---|---|
| `transport` | `"exness-rest" \| "mt5-terminal" \| "none"` — which execution path this account uses. **Exactly one.** Structural defence against double execution (§2.4). |
| `marginUsed` | §3 requires margin; only `freeMargin` exists **[CODE]**. |
| `automationEligibility` | A **record**, not a boolean: posture, who verified it, when, the evidence link, and an expiry. `automationEnabled` is the operator's switch; eligibility is the *permission* that switch requires. |
| `credentialRef` | An opaque id pointing at a credential record. **Never the credential.** |
| `contractSpecs` | Per-symbol specifications (§7). `SymbolMapping` today carries only `canonical` and `brokerSymbol` **[CODE]** — no contract size, tick value, digits, volume bounds or stop level. |

### 6.3 Explicitly do not add

- **Positions keyed by anything other than `accountId`.** They already carry
  it **[CODE]**; the isolation primitive exists and should be used, not
  replaced.
- **A second trading-loop owner.** See §5.3.

### 6.4 The hard part: from one selected account to several

Three candidate designs, in increasing order of change:

| | A. Selected-account only | B. Per-account loop state | C. Independent desks |
|---|---|---|---|
| Shape | keep `selectedAccountId`; the bot trades one account at a time | replace with a map of account → `{strategyId, botState}` | one Durable Object per account |
| Isolation | weakest — one loop, one set of alerts | strong — per-account state and halts | strongest — storage-level |
| Change size | small | **moderate, concentrated in `DeskData` and `reduce.ts`** | large; re-does ownership, journal, auth |
| Cross-account rules | easy | easy | hard — needs a coordinator |
| Risk | does not meet §6 of the brief | migration of the stored blob | contradicts §2 "preserve existing architecture" |

**Recommended: B.** It satisfies the brief's isolation requirements, keeps
one Durable Object as sole owner, and keeps global rules expressible. C is
cleaner in theory but is the architecture rewrite §2 forbids.

B requires migrating the stored `DeskData` blob, which has no schema version
today **[CODE]**. **Add a version field before anything else changes.** See
§12.

---

## 7. Database and migration proposal

Accounts live in the Durable Object, not D1 **[CODE: no accounts table in
`drizzle/0000`–`0004`]**. Credentials must not live in the blob.

**Proposed `0005_account_credentials.sql`** — D1, one row per account:

| Column | Notes |
|---|---|
| `account_id` | primary key, matches `BrokerAccount.id` |
| `desk_id` | the owning operator; every read scoped by it |
| `provider` | `exness` / `xm` / `fundednext` |
| `transport` | `exness-rest` / `mt5-terminal` |
| `secret_ciphertext` | **encrypted at rest**, never returned by any API |
| `secret_fingerprint` | a hash, for "is this the same key?" without revealing it |
| `created_at`, `rotated_at`, `revoked_at` | revocation is a first-class state |

**Proposed `0006_execution_instruction.sql`** — the reconciliation ledger
§5.3 needs: instruction id, account id, proposal id, idempotency key, issued
/ acknowledged / reconciled timestamps, broker reference, terminal state. The
existing `0003_engine_authorization` ledger is the model to copy; it already
refuses replays **[CODE]**.

**Proposed `0007_desk_data_version`** — not a table; a version field inside
the stored blob, with a documented upgrade path. Needed before §6.4 B.

**Blob migration is the under-appreciated risk.** A single
`storage.put("state", data)` **[CODE]** means a bad migration loses accounts,
positions, history and journal together. It needs a read-verify-write with a
backup copy under a second key.

---

## 8. Security design

Carried forward unchanged from Master 02/03 **[CODE]**: Worker never
initiates to the laptop; FastAPI binds `127.0.0.1`; the agent token is a
Worker secret and an `engine/.env` entry, never in Git, logs, React or
diagnostics; verification fails closed; replay protection is in D1, not an
in-memory Map.

Added for this master:

1. **Account authentication is separate from engine authentication.** The
   agent token says *which engine*. A credential says *which account*. They
   must never substitute for one another. An engine authorised for desk X
   must not be able to use account Y's credential.
2. **Prefer local credential handling.** For MT5, the terminal already holds
   the login; ET Scalp should not duplicate it. The ideal is that **no MT5
   password exists in ET Scalp at all** — the operator logs the terminal in
   themselves, and the agent attaches to an already-authenticated terminal.
   This also satisfies the brief's instruction not to request credentials.
3. **Encrypt what must be stored.** Exness needs a signing key the Worker can
   reach, so it cannot be laptop-local. Encrypt at rest; store a fingerprint
   for identity checks; never return it from any endpoint, including
   diagnostics.
4. **Scope keys as narrowly as the provider allows.** Exness full-access keys
   cover exactly one account **[OFFICIAL]** — this is a gift, not a
   limitation: one key cannot reach another account. Use the allowed-IP list.
5. **Revocation is a state, not a deletion.** Disconnecting an account must
   revoke, stop automation and keep the audit trail.
6. **Never log an authentication payload.** The existing rule — never print
   passwords, cookies, session tokens or engine tokens — extends to broker
   credentials and signed headers.
7. **Cross-account credential use must be structurally impossible**, not
   merely unintended: a credential record carries its `account_id`, and every
   use path asserts the match.

---

## 9. UI workflow proposal

Existing: `src/components/accounts/AccountEditor.tsx` and
`src/components/compliance/ComplianceProfileStep.tsx` **[CODE]** — a
compliance step already exists and already shows the FundedNext disclaimer.

**Add Account**, as a sequence that refuses to end early:

1. **Provider** — Exness, XM, FundedNext, Other.
2. **Platform** — from the provider's policy; options the provider's policy
   marks manual-only are shown with that posture, not hidden.
3. **Account identity** — identifier, server, currency, leverage, type.
   Masked by default, as `accountId` already documents **[CODE]**.
4. **Transport** — derived from provider, shown and confirmed.
5. **Compliance** — the existing step, extended. **Automation eligibility
   must be recorded here, with evidence, or the account is created
   manual-only.** For FundedNext this means the add-on and the size cap; for
   XM it means written consent.
6. **Risk limits** — per-account overrides, defaulting to global.
7. **Review** — explicitly states the automation posture in plain words.

Automation must be **off** on creation in every path.

**Account list**, per the brief: provider, nickname, masked identifier,
platform, account type, balance, equity, connection state, automation
eligibility and automation status as **two separate indicators**, and the
active risk profile.

No unrelated dashboard screens are touched.

---

## 10. Risk isolation design

The brief's requirement — a breach on one account must not halt another
unless a global rule says so.

**Already isolated [CODE]**: balance/equity per account; closed trades
filtered by `accountId` in `accountGate`; `computeMetrics` run per account;
per-account rule overrides through the `account` scope; halts returned with
`accountId` attached.

**Not isolated today**: `botState` is desk-wide; `selectedAccountId` is
singular; alerts are a flat list; the journal is desk-wide.

**Required**:

1. Per-account automation state, so halting one account does not stop the
   desk.
2. Alerts and journal entries carry `accountId` and the UI filters by it.
3. **A global rule must be explicit.** An account-scoped breach halts that
   account; only a rule declared global may halt others. Silent escalation is
   the failure mode to design against.
4. **Leakage tests, not leakage hopes** — §14.
5. **Exactly one execution transport per account**, so an intent cannot be
   executed twice by two paths.

---

## 11. Implementation phases

| Phase | Content | Depends on |
|---|---|---|
| **A** | Provider-neutral account model; blob versioning; `transport`, `marginUsed`, `automationEligibility`, `credentialRef`; provider registry extended to brokers | D2, D5 |
| **B** | MT5 connection and account discovery — read-only. One process per terminal; assert path/login/server; **no orders** | A |
| **C** | Provider adapters: Exness (REST, read first), XM, FundedNext | B; D1 |
| **D** | Symbol mapping and contract specifications per account | C |
| **E** | Account-scoped execution authorisation: instruction ledger, receipts, reconciliation, per-account loop state | A, C, D; **D1** |
| **F** | Paper/demo integration tests | E |
| **G** | Compliance verification and controlled demo execution | F; **D3, D4** |
| **H** | Production-readiness assessment | G |

**Do not jump to live execution.** Phase G is the first time a real order is
contemplated, and §2.3 records that Exness may have **no demo environment**
— which would make the first order real money. That must be resolved before
G, not during it.

---

## 12. Dependencies and blockers

**Blockers — work cannot responsibly start:**

| # | Blocker | Blocks |
|---|---|---|
| B1 | **XM automation permission is unverified and the official agreement reads restrictively** (§3.1) | all XM execution work |
| B2 | **FundedNext sources contradict each other** on the $50k cap and scope (§4.1) | FundedNext automation |
| B3 | **Exness demo environment unknown** (§2.3) | any first real order |
| B4 | **Exness account-type eligibility unknown** (§2.3) | Exness execution |
| B5 | **Decision D1 — may a proposal name an account?** (§1.4) | phases C and E |

**Dependencies:**

- Blob versioning precedes every model change (§7).
- Contract specs precede any volume calculation (§13 risk).
- The instruction ledger precedes any execution.
- One terminal per account precedes XM/FundedNext concurrency (§5.2).

**Carried over from earlier masters, still open**: the loss-limit policy
numbers (250 / 8% are shipped defaults, never approved); the 00:00 UTC daily
reset recorded in `docs/RISK-POLICY-DECISIONS.md` and **not yet
implemented**; no second factor on the operator account. The 00:00 reset
interacts directly with §10 — per-account daily limits should be built once,
against the agreed semantics, not migrated twice.

---

## 13. Estimated implementation complexity

Relative, not calendar estimates.

| Phase | Complexity | The real cost |
|---|---|---|
| A | **Moderate** | Blob migration safety, not the fields |
| B | **Moderate** | Process-per-terminal supervision on Windows |
| C | **High** | Three adapters with different failure semantics; Exness async ACK differs fundamentally from MT5's synchronous return |
| D | **Moderate** | Data gathering per provider; the code is simple, the correctness is not |
| E | **Highest** | Reconciliation and duplicate prevention across a machine that can sleep |
| F | **Moderate** | — |
| G | **High**, mostly non-engineering | Provider confirmations, which are correspondence, not code |
| H | **Moderate** | — |

**The largest single risk is not technical.** It is that automation gets
enabled on an account whose provider does not permit it. That is a compliance
failure with real consequences for a funded account, and no amount of test
coverage addresses it.

**The largest technical risk is volume calculation across providers.** A
strategy sizing a position with the wrong contract specification can place an
order far larger than intended. §7 of the brief is right to call this out,
and phase D must precede E for this reason alone.

---

## 14. Test strategy

Every test below is offline and deterministic unless marked.

**Registration and model**: register each provider; two accounts from one
provider; multiple accounts under one user; account created with automation
**off** in every path; a FundedNext account at or above the reported size cap
is manual-only; an XM account without recorded consent is manual-only.

**Isolation**: a halt on account A leaves B trading; positions never
attributed across accounts; closed trades filter by `accountId`; metrics
computed per account; alerts and journal filter by account; a global rule
halts both **only when declared global**.

**Credentials**: account A's credential cannot be used for B; a revoked
credential refuses; no endpoint returns a secret, diagnostics included; no
log line contains a credential or an authorisation header.

**Symbols and contracts**: the same canonical symbol maps to different broker
symbols per account; volume computed with account A's specs never applied to
B; an account without contract specs refuses to size an order rather than
guessing.

**Execution safety**: a duplicate instruction executes once; an instruction
replayed after reconnect is refused by the ledger; an unreconciled
instruction blocks further automation on that account; an expired instruction
is refused; a disconnected terminal yields a blocked instruction, never a
silent skip; a terminal whose `initialize()` attaches to the wrong
path/login/server refuses to trade **(this is the cross-account attribution
defence and deserves a dedicated test)**.

**Restart and recovery**: the desk restores per-account state after restart;
the agent restarts without re-executing instructions; a laptop shutdown
mid-instruction leaves a reconcilable, non-retryable record.

**Live, and only at phase G**: that a broker-side SL/TP fires while the
client is disconnected — the per-provider analogue of G3. The simulated desk
now demonstrates it; **that proves nothing about any real broker**, and the
qualification recorded in `MASTER-03.4.2` §10.4 applies to each provider
separately.

---

## 15. Decisions requiring user approval

| # | Decision | Why it cannot be defaulted | Recommendation |
|---|---|---|---|
| **D1** | **May a proposal name an account?** | Today the engine cannot choose the account, which is a security property (§1.4). Multi-account execution needs either a named account or desk-side selection. | **Desk-side**: the engine proposes for a desk; the desk decides which eligible account, if any. Preserves the property. |
| **D2** | **Do brokers get provider policy entries?** | `providerId` is documented as null for brokers (§1.2). Exness and XM need automation policy somewhere. | **Yes** — extend the registry to all providers; it is already the documented extension point. |
| **D3** | **XM: proceed at all before written consent?** | The agreement reads restrictively (§3.1). | **No XM automation** until consent is recorded. Read-only is acceptable meanwhile. |
| **D4** | **FundedNext: which reading of the EA rules?** | Sources contradict (§4.1). | **The restrictive one**, until confirmed with FundedNext in writing. |
| **D5** | **Add a `provider` scope to risk rules?** | Compliance rules have one; risk rules do not (§1.5). | **Yes**, in phase A — cheaper than retrofitting. |
| **D6** | **Loop shape — A, B or C?** (§6.4) | Determines the size of every later phase. | **B** — per-account loop state in one Durable Object. |
| **D7** | **Is Exness driven by REST rather than MT5?** | The brief frames all three as MT5 (§2.2). | **REST.** It removes the laptop from the critical path for one of three accounts. |
| **D8** | **Settle the 00:00 UTC daily reset before per-account limits?** | Otherwise per-account limits get built twice (§12). | **Yes** — implement it first. |
| **D9** | **Approve the risk numbers** (250, 8%) | Shipped defaults, never approved; carried from Master 03.4 §8.3. | Operator decision; no engineering recommendation. |

---

## Sources

Provider documents and commentary consulted for §3, §4 and §5.2. Commentary
sites are listed because they were consulted, **not** because they are
authoritative — §3.1 and §4.1 exist precisely because they disagree with the
official documents and with each other.

- [XM Client Agreement, Terms and Conditions of Business](https://www.xm.com/assets/pdf/new/terms/XM-Client-Agreement-Terms-and-Conditions-of-Business.pdf)
- [XMGlobal Client Agreement, Terms and Conditions of Business](https://www.xm.com/assets/pdf/new/terms/XMGlobal-Client-Agreement-Terms-and-Conditions-of-Business.pdf)
- [Does XM allow Scalping, Hedging and EA trading on MT4 and MT5?](https://hercules-finance.com/faq/does-xm-allow-scalping-hedging-and-ea-trading-on-mt4-and-mt5/)
- [XM: explanation of trading prohibitions and penalties](https://www.worldforexintroduction.com/en/xmprohibitedmatter/)
- [FundedNext EA Rules (2026): Are EAs Allowed? Caps & Fees](https://www.signalforge-ai.com/blog/fundednext-ea-rules/)
- [FundedNext EAs: permissions, fees and file checks](https://www.jptradingcapital.com/blog/en/fundednext-ea)
- [Prop Firm EA Rules: Which Firms Allow EAs (2026)](https://forexmt4indicators.com/prop-firm-ea-rules/)
- [Prop Firm EA Rules in 2026: What Changed at FTMO, FundedNext and Others](https://xaubot.com/prop-firm-ea-rules/)
- [FundedNext Futures Automation & Copy Trading Rules (2026)](https://blog.pickmytrade.trade/fundednext-futures-automation-copy-trading-rules-2026/) — the conflicting outlier
- [Python working with multiple MT5 terminals (MQL5 forum)](https://www.mql5.com/en/forum/478406)
- [MetaTrader 5 Python connecting to the last terminal only (MQL5 forum)](https://www.mql5.com/en/forum/393357/page51)
- [Can the MetaTrader5 Python SDK identify which terminal answered positions_get()?](https://www.mql5.com/en/forum/522530)
- [Expert Advisors and Custom Indicators — MetaTrader 5 Help](https://www.metatrader5.com/en/terminal/help/algotrading/trade_robots_indicators)

Exness API facts in §2 are sourced to `LIVE-EXECUTION-SCOPE.md` in this
repository, which cites the Exness API Developer Portal (Trader API 1.0.2).
I did not re-verify the portal for this report.

---

## Final position

This is an architecture and compliance assessment. **Phase A has not been
started**, no Master 04 implementation has begun, and no broker execution
work has been done.

The headline findings:

1. **The existing account model is closer to provider-neutral than the brief
   assumes**, and the compliance vocabulary for these exact provider rules
   already exists.
2. **Exness does not need MT5**, which splits the architecture in a way the
   brief did not anticipate and removes the laptop from the critical path for
   one provider.
3. **The trading loop is single-account**, and that — not the data model — is
   the real work.
4. **A proposal cannot name an account today**, and whether to change that is
   the most consequential decision here.
5. **XM's own agreement reads restrictively**, against most commentary. The
   conservative reading should govern.
6. **FundedNext's published rules are reported inconsistently**, including a
   $50,000 EA cap that the seeded account sizes already exceed.

Awaiting approval before Phase A.
