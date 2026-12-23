# ET Scalp

**EwenamTech Scalp** — a multi-broker **paper-trading** control center for a scalping bot.

> **Interface first, paper trading only.** Every number in this application is simulated. There is
> no order execution path, no broker connection, and **no broker credential is collected or stored
> anywhere in the codebase**. The desk has its own operator sign-in, and that password — hashed,
> never stored in the clear — is the only credential in the system. The product makes no claim
> about profitability, win rates or expected returns.

> **Not compliance advice.** ET Scalp does not provide legal, regulatory, broker or
> prop-firm compliance advice. The compliance layer records settings **you** enter and confirm, and
> evaluates your own configuration against your own rule rows. Program rules differ by provider,
> program, country, account size, platform and enabled add-ons, and they change.
> **Policies must be verified with the provider before use.**

---

## Contents

- [What this is](#what-this-is)
- [Running it locally](#running-it-locally)
- [Architecture](#architecture)
- [Data model](#data-model)
- [Rule resolution and validation](#rule-resolution-and-validation)
- [Compliance architecture](#compliance-architecture)
- [Authentication](#authentication)
- [Deploying to Cloudflare](#deploying-to-cloudflare)
- [Market prices](#market-prices)
- [Safety model](#safety-model)
- [Integration boundaries](#integration-boundaries)
- [Project layout](#project-layout)

---

## What this is

ET Scalp lets an operator:

- register several simulated accounts — standard broker **or** prop firm — on MT4, MT5, cTrader or
  Match-Trader, with symbol mapping,
- maintain a per-account compliance profile and a data-driven rule set, and see what blocks a
  simulated start and why,
- configure strategy profiles (signal engine, scope, session windows, filters),
- set every position and risk limit at four levels of precedence,
- run a simulated bot loop behind a mandatory pre-flight checklist,
- watch simulated positions, the chart, journal events and closed-trade history.

### Screens

| Route | Purpose |
| --- | --- |
| `/bot` | Three workspaces: **Strategy**, **Position Control**, **Live Overview** |
| `/trades` | Open and pending simulated orders — table and card views, filters, manual close/modify |
| `/accounts` | Accounts as editable cards or rows; add / edit / remove / enable / disable, badges, details drawer |
| `/journal` | Append-only event timeline with expandable technical details |
| `/history` | Closed simulated trades, daily summary, equity and drawdown charts, CSV export |

---

## Running it locally

Requires Node 20 or newer. The desk runs on Cloudflare Workers, and the development server runs the
same `workerd` runtime locally, with a local D1 database — no Cloudflare account is needed to work
on it.

```powershell
npm install
```

Create a local secrets file. It is gitignored and never leaves your machine:

```powershell
Copy-Item .dev.vars.example .dev.vars
```

Put a fresh random value in it for `BETTER_AUTH_SECRET`:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Create the auth tables in the local database, then start the server:

```powershell
npm run dev
```

With the server running, in a second terminal apply the schema and create your operator account:

```powershell
npm run db:migrate:local
```

```powershell
npm run operator:create -- --email you@example.com
```

Then open <http://localhost:3001> and sign in. Other scripts:

```powershell
npm run build
```

```powershell
npm run typecheck
```

`npm run dev` runs Vite with the Cloudflare plugin, so `npm run build` and `npm start` exercise the
same Worker that gets deployed. There is no separate `next dev` path: the app imports
`cloudflare:workers`, which only resolves inside the Workers runtime.

### Resetting the prototype

UI state (theme, selections, accounts, risk overrides, simulated trades) is persisted to
`localStorage` under the key `et-scalp`. **Reset demo data** at the bottom of the left
navigation restores the seeded state. Bumping `version` in `src/lib/store/useDesk.ts` discards
stale persisted state after a data-model change.

---

## Architecture

```
Next.js App Router on Cloudflare Workers (vinext)
  (desk) route group   server-rendered guard; every page inside is a client component
        │
        ├── AppShell ─ top bar · left nav · right risk panel · bottom nav (mobile)
        │
        ├── useDesk (zustand + persist)      ← single source of truth, localStorage
        │     accounts · strategies · defaults · overrides
        │     positions · closedTrades · journal · alerts · UI state
        │
        ├── selectors.ts (derived hooks)
        │     useEffectiveRules · useValidation · usePreflight
        │     useAccountMetrics · useAccountAlerts
        │
        ├── risk/
        │     resolve.ts   → scope precedence + provenance
        │     validate.ts  → blocking errors and advisory warnings
        │     preflight.ts → the 7 checks that gate "Start bot"
        │
        └── chart/adapter.ts → ChartDataAdapter boundary (simulated today)
```

Design decisions worth knowing:

- **No backend.** Everything runs in the browser. This is deliberate for Phase 1 — there is nothing
  that *could* reach a broker.
- **Deterministic seed data.** `src/lib/mock/seed.ts` generates from a fixed PRNG seed and a fixed
  clock anchor (`SEED_NOW`), so the server render and the first client render agree. On mount,
  `rebaseTimestamps` shifts the whole dataset forward so the demo always reads as recent.
- **Hydration.** `persist` runs with `skipHydration: true` and is rehydrated in an effect, so
  persisted state never causes a hydration mismatch.
- **Theming.** CSS custom properties on `:root` / `[data-theme="dark"]`, exposed to Tailwind v4 via
  `@theme inline`. An inline script in `layout.tsx` applies the stored theme before first paint.
- **Charts are hand-built SVG.** No charting dependency — the components measure their container
  and draw in real pixels, which keeps strokes crisp and the bundle small.

---

## Data model

All types live in [`src/lib/types.ts`](src/lib/types.ts).

### `BrokerAccount`

```
id, kind (broker|prop-firm), providerId, broker,
platform (MT4|MT5|cTrader|Match-Trader), label, mode (Paper|Live),
status (Connected|Delayed|Disconnected), server, accountId (masked by default),
currency, balance, equity, freeMargin, leverage,
symbolMap: SymbolMapping[]   // XAUUSD → XAUUSDm
enabled, lastUpdate, notes,
automationEnabled,           // operator opt-in to the simulated bot controls
compliance?: ComplianceProfile
```

There is **no password, investor password, API key or token field** — by design.

### `StrategyProfile`

Signal engine (`momentum-pullback | mean-reversion | breakout`), the accounts and symbols it may
trade, direction, timeframe, sessions plus an optional custom window, trend/volatility filters,
spread limit, cooldown, news blackout and entry sensitivity. Profiles can be saved, duplicated,
renamed and deleted, and carry a preset marker (`Conservative | Balanced | Custom`).

### `RiskRuleSet`

The complete position-control surface: sizing mode, risk per trade, base lot, positions per setup,
max open setups, max open tickets, max account exposure, stop loss, take profit, up to five
`PartialTakeProfit` rows, break-even, trailing stop, lock-in-profit, max holding time, daily loss
limit, max drawdown, max consecutive losses, max spread, max slippage — plus the four **compliance
limits**: minimum holding time, trades per hour, orders per minute and concurrent exposure cap.
The compliance limits inherit the same four-scope precedence as every other field.

### `SimulatedPosition` / `ClosedTrade`

Ticket, account, symbol, direction, lots, entry, current/exit price, stop, take-profit ladder,
timestamps, status and the strategy that opened it. `pipValue` is derived from the symbol's
`contractSize × pipSize` (JPY-quoted pairs are converted at the current rate).

### `JournalEvent`

Timestamp, account, symbol, typed event (`bot.*`, `signal.*`, `order.*`, `stop.*`,
`risk.circuit-breaker`, `connection.error`, `config.changed`, `compliance.*`), severity, a
plain-language message, an expandable `details` payload and an optional `compliance` context
(provider, phase, status, rule key) that the journal CSV export carries.

### `DeskAlert`

Always carries an `accountId`. Risk state is never global: an alert raised on one account does not
block or clear another.

---

## Rule resolution and validation

### Precedence

```
symbol  >  strategy  >  account  >  global default
```

`resolveRules()` walks that chain per field and returns both the resolved `RiskRuleSet` and a
`provenance` map saying which scope supplied each value. The **Effective rule** panel in Position
Control renders that provenance directly, so the operator can always see *why* a value applies and
which scope to edit to change it.

Fields not overridden at a scope fall through, and the editor labels each field `Override · reset`
or `Inherited` accordingly.

### Validation

`validateRules()` separates **errors** (block the bot) from **warnings** (advisory). Errors include:

- risk per trade at or below zero, or above 100% in percentage mode,
- **no stop loss configured** — not permitted even in paper mode,
- partials closing more than 100% of the position, or levels not strictly increasing,
- max open tickets below positions per setup,
- missing daily loss limit, drawdown limit, exposure cap or spread limit,
- break-even or trailing enabled without a distance.

---

## Compliance architecture

The compliance layer is **data-driven**: the rules live in state, not in branches spread across the
UI. Three files hold the whole mechanism.

```
src/lib/compliance/
  providers.ts   prop-firm registry: programs, phases, sizes, regions,
                 per-platform automation policy, the required disclaimer strings
  rules.ts       the default ComplianceRule rows + scope filtering
  activity.ts    computeActivity() — observed simulated behaviour per account
  engine.ts      evaluateCompliance(ctx) → per-rule outcome + overall status
```

### Providers

A `ProviderPolicy` describes one prop firm. FundedNext ships as the first entry; adding another
means appending one object — the account editor, the rule engine and every status surface read the
registry. Each provider carries a `PlatformPolicy` per platform:

| Platform | Shipped default |
| --- | --- |
| MT4, MT5 | Potentially automation-capable, subject to account and program eligibility |
| cTrader, Match-Trader | **Manual only** for the FundedNext profile |

A manual-only platform disables the simulated bot controls and says so. The operator can change the
policy (`setPlatformPolicy`), which marks it `userOverridden` — but only after verifying the
provider's current policy independently. Nothing in this app verifies it for them.

### Rules

A `ComplianceRule` is a row: `key`, name, description, `enabled`, `severity` (warning | blocking),
`scope` (**global · provider · account · strategy · symbol**), `source`, `lastVerified`, an editable
`value`, and an optional `locked` flag. Sixteen rows ship by default, covering account eligibility
review, platform permission, EA add-on confirmation, minimum holding time, trades per hour, orders
per minute, tick-scalping behaviour, copy trading, cross-account hedging, third-party messaging,
strategy identity, daily loss and drawdown caps, account exposure and VPS/agent health.

**Every rule is editable by the account owner except one.** `paper-trading-only` is `locked: true`:
it cannot be edited, re-scoped or turned off: `toggleRule` and `setRuleValue` refuse to touch a
locked row, and no command removes a rule. It is a property of this build, not a setting.

### Evaluation

`evaluateCompliance()` takes the account, the provider registry, the rule rows, the resolved
`RiskRuleSet`, the selected strategy and symbol, the age of the account's simulated data, and an
`ActivityStats` summary of what the account actually did. It returns a `RuleResult` per rule
(`pass | warn | block | unknown | not-applicable`) with a plain explanation, a remedy and — for the
behaviour rules — an `evidence` line, plus an overall `ComplianceStatus`:

| Status | Means |
| --- | --- |
| **Eligible** | No blocking rule fails *against your own settings*. Not a provider decision. |
| **Review Required** | The profile is incomplete, unconfirmed, or still marked for review. |
| **Restricted** | The platform is configured as manual-only, or you marked the account Restricted. |
| **Rule Breach** | A configured limit fails a rule you recorded. |

### Unified readiness

A simulated start requires **all three**: the operational pre-flight checks, zero blocking
compliance rules, and `account.automationEnabled` — an explicit per-account opt-in behind a
confirmation dialog. Those used to be scored separately, which let the desk report "7 / 7 passed"
while a start was in fact blocked.

`buildReadiness()` (`src/lib/risk/readiness.ts`) merges them into one list and one score:

| Row kind | Rows |
| --- | --- |
| Safety | the seven operational pre-flight checks |
| Compliance | one row per outstanding blocking rule, or a single row standing for a clear rule set |
| Authorisation | the per-account opt-in for the simulated bot controls |

The headline reads `7 / 12 passed · 5 actions required`, every failing row is red and carries its
remedy, and the status panel shows the calm green **Ready** only when the whole list passes and the
bot is not in an error state. Nothing in the readiness list is advisory — each row gates a start.

### Bot control follows the state

The control card renders the actions that apply to the bot's actual state rather than a fixed grid
of mostly disabled buttons:

| State | Primary | Secondary |
| --- | --- | --- |
| Blocked | Complete compliance review | View blocked requirements |
| Ready | Start simulated bot | View checklist |
| Running | Pause new entries | Emergency stop |
| Paused | Resume bot | Stop bot |
| Error | Review error | Emergency stop |

"Close all simulated positions" appears only while simulated positions exist, in any state. Every
destructive action keeps its confirmation dialog, and the paper-trading label is present in all
five states.

### Behaviour rules measure behaviour

Five rules — minimum holding time, trades per hour, orders per minute, tick-scalping and account
exposure — are not satisfied by a configured limit alone. `computeActivity()` summarises the
account's own simulated record (entries in the rolling hour, orders in the rolling minute, holding
times of trades closed in the last 24h, committed margin as a percentage of equity) and the engine
measures each rule against **the stricter of the recorded rule threshold and the configured cap**.

So a desk whose settings look correct but which opened 14 simulated trades in an hour against a
12/hour cap reports a **Rule Breach**, not a pass, and an observed breach outranks an incomplete
review in the status. Every such result carries the numbers it was judged on, shown as an
`Observed` line on the rule and summarised in the *Observed simulated activity* block on the Live
Overview compliance card. Passing rules show their evidence too, so a pass is visibly a
measurement rather than an assumption.

The seeded FundedNext account ships with a deliberate burst of fast simulated trades so this is
visible out of the box. All of it is simulated paper activity — no order in this build reaches a
broker, so these counts describe the simulation and nothing else.

### Breaches reach the journal

When a behaviour rule starts failing, a `compliance.rule-breach` entry is written to the journal
carrying the rule, the observed evidence, whether it was blocking, and the provider / phase /
status context at the time. The write happens in `ComplianceBreachLogger` — an effect mounted in
the app shell, never during render, since the evaluation itself is a pure selector.

`syncComplianceBreaches` dedupes against `loggedBreaches` (`accountId:ruleKey`), which persists, so
a re-render, a tab change or a page reload never writes the same breach twice. A key drops out when
its breach clears, so a breach that goes away and returns is recorded again. Only the selected
account is watched: risk and compliance state are account-scoped throughout the desk.

One caveat inherited from the demo time model: `rebaseTimestamps()` shifts *every* journal
timestamp forward on hydration so seeded data always reads as recent, and that includes entries
logged during a session. Timestamps in this prototype indicate order, not wall-clock truth.

### No pre-approval

Prop-firm accounts are created with `reviewState: "review-required"`, `automationEnabled: false`,
`rulesConfirmed: false` and no verification date. The seeded FundedNext account ships that way on
purpose. Editing the substance of a reviewed profile — program, phase, size, platform, region or an
add-on — sends it back to review automatically.

### Language

The UI never says an account is approved, safe, compliant or allowed. It says *"Configured as
eligible — verify current provider rules"*, *"Recorded as enabled"*, *"Manual only"*,
*"Review required"*. Confirmation dialogs guard changing compliance limits by phase
(evaluation → funded) and enabling the simulated bot controls.

### What is deliberately absent

No copy trading, no trade mirroring, no signal following, no Telegram/WhatsApp or other third-party
messaging, and nothing that acts across accounts automatically. These are recorded as global
compliance rules so their absence is visible and reviewable, and they will not be added.

---

## Authentication

The desk sits behind a single operator account: email and password, no sign-up, no social login.

Everything runs on Cloudflare. [Better Auth](https://www.better-auth.com) handles the credential
and session work, and the account and session rows live in a **Cloudflare D1** database bound to
the Worker as `DB`. No third-party identity service is involved and no user data leaves Cloudflare.

### How access is enforced

Every route under `src/app/(desk)/` is covered by one server-side guard in
`src/app/(desk)/layout.tsx`:

```tsx
const session = await getAuth().api.getSession({ headers: await headers() });
if (!session) redirect("/login");
```

That layout is `force-dynamic`, so it runs on the server for every request and nothing in the group
renders until the session has been validated **against the database** — a forged or expired cookie
gets nothing. The sign-out control in the top bar is presentation; hiding a button is not access
control, and the guard does not depend on it.

The sign-in page is deliberately outside the group, so it can render without desk chrome that leads
to a desk you cannot reach.

### What is enforced

| Property | How |
| --- | --- |
| Session cookie | `HttpOnly`, `SameSite=Lax`, and `Secure` whenever `BETTER_AUTH_URL` is `https://` |
| Session lifetime | 8-hour idle timeout, slid forward at most twice an hour by active use |
| Sign-out | Deletes the session row server-side — a captured cookie cannot be replayed afterwards |
| Sign-up | Disabled at the endpoint (`disableSignUp`); `POST /api/auth/sign-up/email` returns 400 |
| Failed sign-in | One message — "Invalid email or password" — whether or not the address exists |
| Rate limit | 5 attempts per 5 minutes per IP on `/sign-in/email`, counted in D1 |
| Client IP | Read from `cf-connecting-ip`, which Cloudflare sets itself and clients cannot forge |
| CSRF | Origin and Fetch-Metadata checks, on by default |
| Passwords | Hashed with scrypt by Better Auth; the desk never sees or stores a plaintext password |

Rate-limit state is kept in D1 rather than in memory on purpose: Cloudflare runs many isolates, so
an in-memory counter would reset constantly and barely limit anything.

### Creating the operator

There is no way to create an account through the interface. It is done from the command line by
someone with database access:

```powershell
npm run operator:create -- --email you@example.com
```

The password is prompted for without echoing, or read from `OPERATOR_PASSWORD` when there is no
terminal. It is hashed before it reaches the database and is never printed or written to disk.
Running the command again for an address that already exists **replaces the password and revokes
every existing session**, so it doubles as a password reset.

For the deployed database, pass the UUID that `npx cf d1 list` prints:

```powershell
npm run operator:create -- --email you@example.com --remote --database-id <uuid>
```

### Changing the auth configuration

The options live in `src/lib/auth/options.ts`, apart from the database so the schema generator can
import them without a Worker runtime. After changing anything that affects storage, regenerate and
re-apply:

```powershell
npm run auth:schema
```

```powershell
npm run db:generate
```

```powershell
npm run db:migrate:local
```

### What authentication does not change

The desk is still paper-trading only. Signing in reaches a simulation; it does not connect to a
broker, and **no broker credential is collected or stored anywhere** — the operator password is the
only credential in the system, and it belongs to this desk alone. The simulated trading data still
lives in `localStorage` in the browser, not in D1; the database holds nothing but the operator
account, its sessions, and rate-limit counters.

---

## Deploying to Cloudflare

The app is a Next.js App Router project running on Cloudflare Workers through
[vinext](https://github.com/cloudflare/vinext), which reimplements the Next.js API surface on Vite.
`cloudflare.config.ts` is the deployment source of truth: Worker name, compatibility date and
bindings.

Authenticate once:

```powershell
npx cf auth login
```

Create the database. The name must match `bindings.d1({ name: ... })` in `cloudflare.config.ts`:

```powershell
npx cf d1 create et-scalp-auth
```

Apply the schema to it, using the UUID the previous command printed:

```powershell
npm run db:migrate:remote -- --database-id <uuid>
```

Set the signing secret on the Worker. Generate a fresh value — do not reuse the local one:

```powershell
npx cf secret put BETTER_AUTH_SECRET
```

Set the public URL of the Worker. This one matters: it decides whether session cookies are marked
`Secure`, and it is checked against the request origin for CSRF:

```powershell
npx cf secret put BETTER_AUTH_URL
```

Deploy:

```powershell
npm run deploy
```

Finally create the operator account against the deployed database, as above with `--remote`.

## Chart price data

The chart reads real OHLC bars when a price feed is configured, and the seeded simulated series
when it is not. Both states are labelled on the panel itself, so the chart always says which one
you are looking at.

This is price history only. It changes what the chart draws behind the desk and nothing else —
there is still no order path of any kind, and every position, fill and figure on the desk remains
simulated.

To turn it on, create an API key at [twelvedata.com](https://twelvedata.com) and set it:

```powershell
npx cf secret put TWELVEDATA_API_KEY
```

Locally, put the same key in `.dev.vars` instead. With no key set, nothing breaks — the chart
reports `no price feed configured` and carries on with the simulated series.

> `TWELVEDATA_API_KEY` must be **present** in `.dev.vars` even when you have no key, because
> `bindings.secret()` has no optional form and the dev server refuses to start without every
> declared secret. An empty value is what you want: the route treats empty and unset alike.
> `.dev.vars.example` already carries the empty line, so copying it is enough.

### Symbol coverage

| Desk symbol | Feed symbol | |
|---|---|---|
| `XAUUSD` | `XAU/USD` | live |
| `EURUSD` | `EUR/USD` | live |
| `GBPUSD` | `GBP/USD` | live |
| `USDJPY` | `USD/JPY` | live |
| `USOIL` | `WTI/USD` | live |
| `BTCUSD` | `BTC/USD` | live |
| `US30` | — | simulated |
| `NAS100` | — | simulated |

`US30` and `NAS100` have no confirmed feed symbol. The vendor returns a Frankfurt depositary
receipt for `NDX` and an ETF for `DJI`, neither of which is the index meant, and a near-miss is
worse than no data: it returns real bars for the wrong instrument under a label the chart has no
way to check. Both therefore stay on the simulated series. Add a mapping in
`src/lib/chart/providers/twelvedata.ts` only after confirming it against a real response.

### How it is wired

`/api/candles` is the only thing that talks to the vendor. It exists to hold the API key
server-side, to require a session before spending quota, and to cache. The free tier allows a few
requests a minute, so an open proxy is a quota anyone can drain.

Responses are cached in the Worker for roughly half a bar interval — 30s on 1m, 90s on 5m, 240s on
15m — and the panel polls on the same cadence. This cache is the Cache API called explicitly for
one endpoint that serves public market data, identical for every operator. It is not the CDN cache
in front of the authenticated pages, which stays off for the reason below.

Live bars carry **no** entry or exit markers. The simulated ones are decoration — random anchors
that make the placeholder look busy — and drawing them over real prices would put fabricated trades
on a chart a reader has every reason to read as a record. The operator's own paper positions still
render, through the overlay.

### The renderer

The chart is TradingView's [Lightweight Charts](https://github.com/tradingview/lightweight-charts),
which is plain Apache 2.0 — the `NOTICE` copyright line is the only obligation, and the on-chart
attribution logo is kept on by choice rather than requirement (`layout.attributionLogo`).

Not Advanced Charts: TradingView licenses that one to companies for public web projects and states
it is not provided for personal use, hobbies, studies or testing. A single-operator desk is
personal use, and that holds whether or not the desk sits behind a login, so removing the
authentication would not make it available — it would only expose the desk.

Not the hosted widget either: it is an iframe, so it cannot take this desk's data, and the position
lines, stops, take-profits and broker symbol mapping would all be lost.

Chart colours are read from the CSS custom properties in `globals.css` rather than written a second
time, so the palette has one definition. The canvas needs resolved values, so the component watches
`data-theme` on `<html>` with a `MutationObserver`. That is deliberate and not incidental:
subscribing to the store instead reads the *previous* theme's colours, because React runs a child's
effects before its parent's, and the attribute is set by a parent.

---

### Notes

- **Caching is off.** The Worker is configured with `--cdn-cache=none`, because a shared cache in
  front of an authenticated page can serve one visitor's rendered desk to another.
- **`BETTER_AUTH_URL` must match the host you actually browse to.** If it does not, the origin
  check rejects sign-in with `INVALID_ORIGIN`. That is the CSRF protection doing its job, not a bug.
- **Node.js compatibility is required.** Better Auth uses `node:crypto` and `AsyncLocalStorage`.
  The compatibility date already enables it, and `nodejs_compat` is listed explicitly so lowering
  that date later cannot silently break password hashing.
- `.dev.vars` holds local secrets only and is gitignored. Deployed secrets come from `cf secret put`
  and are never stored in the repository.

---

## Market prices

Every currency figure on the desk — open P&L, equity, whether a stop was hit — is computed from
the price each open position is marked against. Until a feed is configured that price is a model,
and the desk says so rather than implying otherwise.

### The three states

| State | What it means | What the desk does |
| --- | --- | --- |
| **Market prices** | A feed answered within the last 30 seconds | Positions marked at the side they would close on |
| **Prices stale** | A feed is configured but stopped answering | Prices **freeze** at their last known value |
| **Simulated prices** | No feed configured | Prices follow a modelled drift, labelled throughout |

The distinction between the last two is the point. A configured feed that breaks must not keep
producing convincing movement, so `tickPrices` refuses to act in any state but `simulated`. The
badge lives on the live-status panel and the same state drives the `data-current` pre-flight check.

> That check used to read `account.lastUpdate` — a field the price ticker set itself on every
> tick. It passed whenever the desk was running, whatever the prices were worth. It now asks the
> feed.

### Configuring OANDA

A **practice** account, deliberately: it quotes the same prices as the live environment and cannot
place a real order. This build has no order path either way, and the credentials it holds should
not have one.

1. Open a free practice account at <https://www.oanda.com>.
2. In the account management portal, under **Manage API Access**, generate a token.
3. Find the account id — OANDA scopes pricing to an account, so the token alone is not enough:

```powershell
curl -H "Authorization: Bearer $env:OANDA_API_TOKEN" https://api-fxpractice.oanda.com/v3/accounts
```

4. Put both in `.dev.vars` locally, and set them on the Worker for a deployment:

```powershell
npx cf workers secrets update OANDA_API_TOKEN --worker et-scalp --type secret_text
```

> **Both variables must exist even when empty.** `bindings.secret()` has no optional form, so a
> missing one stops `npm run dev` and `npm run deploy` alike. Empty is what the route reads as
> "no feed configured".

### Instrument names are discovered, not assumed

OANDA documents its `BASE_QUOTE` convention and its currency pairs, but it does not publish the
names of its metal, index and commodity CFDs, and it states that the tradeable list *"is dependent
on the regulatory division that the Account is located in"*. So `providers/oanda.ts` holds
**candidate** names and `resolveInstruments` keeps only those the account actually returns from
`/v3/accounts/{id}/instruments`.

A symbol the account cannot price is reported unsupported, left to the simulated path and named in
the pre-flight detail — rather than silently marked against a guess.

### Seeded positions are re-anchored once

The seeded positions are written against the static `basePrice` figures in `symbols.ts`, which
drift further from the market every day they are not edited. The first live quote for a symbol
shifts that symbol's positions onto current levels in one offset, so entry, stop and every target
keep the exact pip distances the simulation gave them.

This happens **once**, recorded per position in `markedToMarket` and persisted. A second rebase
would absorb real market movement into the entry price and quietly erase the position's P&L.

### Notes

- **The route takes no parameters.** The candle route learned that a caller-supplied window is a
  cache key a caller can walk; this one returns every symbol the account can price, so there is one
  cache entry and nothing to vary.
- **Polled, not streamed.** OANDA offers a price stream, but a Worker cannot hold one open on the
  desk's behalf and a browser holding it directly would need the credentials in the page.
- **A watchdog runs alongside the poll.** If a request hangs rather than fails, no response arrives
  to mark the feed stale — without it a dropped connection leaves the desk showing its last prices
  under a "live" badge indefinitely.
- **Positions are marked at the side they would close on** (Master 04H), so an untouched position
  shows the spread as a loss the moment it opens. How fills are priced is in
  [`docs/STRATEGY-RULES.md`](docs/STRATEGY-RULES.md#how-paper-orders-are-filled).
- **The feed state is never persisted.** A quote restored from an earlier session would come back
  wearing a "live" badge while being hours old.
- **Vendor error messages are logged, never returned.** They can name the account or the token.
- **This buys prices only.** Nothing in this path can place an order.

---

## Safety model

1. **Pre-flight checklist** (`src/lib/risk/preflight.ts`) — Start is disabled until all seven pass:
   account connected · paper mode confirmed · stop loss configured · daily loss limit configured ·
   maximum exposure configured · price data current (≤ 180 s) · no risk validation failures.
2. **Confirmation dialogs** on every state transition and on emergency stop, close-all, manual
   close and manual modify. Emergency actions spell out what is and is not affected.
3. **Account isolation** — metrics, limits, alerts and circuit breakers are computed per account.
4. **Simulated alerts** — daily loss limit, drawdown limit, stale data, disconnected account, risk
   validation error and reconciliation mismatch, each scoped to one account.
5. **Permanent paper labelling** — a fixed disclaimer bar, a Paper Trading badge in the chrome, a
   data-mode label on the chart, `SIMULATED` tags on every data surface and a `data_mode=SIMULATED`
   column in the CSV export.
6. **Live mode is not selectable.** The account editor exposes it only as a disabled option.
7. **Compliance gating** — a blocking compliance rule, a manual-only platform, or an account whose
   simulated bot controls have not been enabled all disable start, resume and restart, with the
   reason named in the UI.
8. **The paper-trading rule is locked.** It is the one compliance rule the operator cannot edit or
   disable.
9. **The desk is closed to anyone not signed in.** Every desk route is refused on the server before
   it renders, so none of the simulated data, account configuration or compliance state is reachable
   without a session. See [Authentication](#authentication).

---

## Integration boundaries

Everything that would touch the real world is isolated behind one of these seams.

### Broker / MT5 connectivity

*Not implemented.* The intended shape:

- a **secure local MT5 agent** running on the operator's own machine, exposing a localhost API that
  the dashboard talks to, or
- a **broker-hosted authorization flow** returning a revocable token.

Either way the dashboard holds a token, never a password. Where to add it:

| Concern | File | Change |
| --- | --- | --- |
| Account state | `src/lib/store/useDesk.ts` | Replace seeded `accounts` with an adapter that polls the agent |
| Positions | `tickPrices` action | Replace the random walk with ticks from the agent's stream |
| Order actions | `closePosition`, `closeAllPositions`, `modifyPosition` | Route through an `ExecutionAdapter` with the same signatures |
| Journal | `logEvent` | Mirror to an append-only local store (hash-chained for audit) |

### Chart / TradingView

`src/lib/chart/adapter.ts` defines `ChartDataAdapter`. Phase 1 ships `simulatedAdapter`;
`tradingViewAdapter` is a declared placeholder that reports unavailability rather than faking data.
To wire up TradingView Advanced Charts later:

1. Place the licensed library in `public/charting_library/`.
2. Implement a UDF or custom datafeed that maps desk symbols to broker symbols via
   `BrokerAccount.symbolMap`.
3. Return `source: "live"` from the adapter and render the widget in place of `PlaceholderChart`.

Nothing in the UI reads a feed directly, so no screen needs to change.

### Strategy execution

The Durable Object owns the loop, the risk checks and every position. An entry can be asked for in
two ways, and both pass the same admission checks in `src/lib/sim/admit.ts`:

- a built-in rule listed in `src/lib/strategy/entry-rules.ts`, or
- a proposal from the Python engine (`docs/ENGINE-PROTOCOL.md`).

There are no built-in rules at present, and `src/lib/strategy/approvals.ts` approves no strategy type,
so **the desk opens nothing on its own**. A new strategy needs an entry in both files.

---

## Project layout

```
cloudflare.config.ts    Worker name, compatibility date, D1 and secret bindings
vite.config.ts          vinext + Cloudflare Vite plugin
drizzle.config.ts       turns the auth schema into SQL under drizzle/
better-auth.cli.ts      schema-generation entry point; not used at runtime
scripts/
  create-operator.mjs   creates or re-passwords the single operator account
  migrate.mjs           applies drizzle/*.sql to local or deployed D1
  check-feed.ts         read-only check of the OANDA practice feed
  fetch-history.mjs     downloads candles for offline research
engine/                 the Python engine: polls outward, proposes, never trades
research/               finished studies. Not part of the app; findings are in docs/
src/
  app/
    layout.tsx            html shell, metadata, pre-paint theme script
    login/                sign-in page and its server action — outside the guard
    api/auth/[...all]/    Better Auth endpoints (sign-up disabled)
    (desk)/
      layout.tsx          THE GUARD — validates the session, then renders AppShell
      page.tsx            redirect → /bot
      bot/                Strategy · Position Control · Live Overview
      trades/  accounts/  journal/  history/
  components/
    auth/                 LoginForm · OperatorChip
    ui/                   Card · Button · Badge · Field · Modal · Stat · Misc · PageHeader
    shell/                AppShell · TopBar · SideNav · BottomNav · RightPanel · AccountSelector
    workspace/            StrategyWorkspace · PositionControlWorkspace · LiveOverviewWorkspace
    accounts/  trades/  journal/  history/  bot/  chart/
    compliance/           ComplianceProfileStep · ComplianceStatusCard ·
                          ComplianceDetails · AccountComplianceSummary · AccountBadges
  lib/
    auth/                 options.ts · index.ts (D1-bound instance) · schema.ts · actions.ts
    types.ts              the whole domain model
    metrics.ts            P&L, exposure, drawdown, daily rollups, CSV
    format.ts  cn.ts
    risk/                 resolve.ts · validate.ts · preflight.ts
    compliance/           providers.ts · rules.ts · activity.ts · engine.ts
    csv.ts                generic CSV builder (always emits data_mode)
    chart/adapter.ts      chart integration boundary
    mock/                 seed.ts · symbols.ts · candles.ts
    store/                useDesk.ts · selectors.ts · clock.ts
```

---

## Licence and scope note

This is a prototype interface. It is not financial advice, it is not legal, regulatory, broker or
prop-firm compliance advice, it does not execute orders, and the simulated results it displays are
generated locally from a fixed seed — they are not a backtest and carry no predictive value.

**Compliance settings in this application are maintained by you and have not been checked with any
provider. Verify current policies with your provider before relying on them.**
