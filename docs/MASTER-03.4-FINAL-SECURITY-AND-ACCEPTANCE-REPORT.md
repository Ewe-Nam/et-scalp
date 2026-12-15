# Master 03.4 — Final security and deployed acceptance

**Branch:** `feature/python-engine-foundation`
**Starting commit:** `e747d46` (clean tree, in sync with origin)
**`main`:** untouched at `9c10f72`
**Deployed version at start:** `72e468b8-e283-4448-83ba-d1a114de6448`
**Deployed version now:** `a109b570-7824-42b1-afd5-837eb95b98df`
**Execution mode:** PAPER ONLY. No broker order, no MT5, no Exness.

---

## 1. Executive summary and final verdict

### CONDITIONALLY ACCEPTED

The implementation work of this master is done and deployed. Two gaps that
earlier phases recorded as open — authentication rate limiting and security
headers — were real, are now closed, and were verified against the live
Worker rather than the source. Two more items recorded as open turned out to
be **already resolved**, which is why the brief was right to say previous
findings must be re-verified rather than assumed.

What stops this being ACCEPTED is one mandatory deployed test and two
operator decisions, listed in §13 and §11. In particular:

**The G3 deployed test was attempted and could not complete.** The operator
supplied the session it needed; the desk then refused every proposal with
`limit-halt`, because the Master 03.3.3 run had already lost it 488.62
against a 250 daily limit. The halt is the control working. No limit was
raised to get past it. The desk clears itself at 2026-12-15 15:00:08Z. See
§11. Its implementation is complete and its
judgements are unit-tested, but the deployed sequence needs an authenticated
operator session and **there is no session on the desk** — all were revoked
earlier today. That is an operator action, and per §10 of the brief the work
stops here and asks for it rather than routing around it.

Per §12 of the brief: full Master 03 acceptance is **not** claimed, because a
mandatory deployed acceptance test remains outstanding.

Two findings from this phase are worth stating at the top:

- **W4 is done.** The operator rotated the burned credential at
  **16:05:57Z today**, between the Master 03.3.4 report and this brief. §11.
- **An automated review found a real defect in work committed during this
  phase**, and a second found another. Both are fixed, both fixes are
  described where they were made, and the first of them changed a security
  decision rather than a line of code. §4.

---

## 2. Starting repository state

All five mandatory checks were run before anything was changed.

| Check | Result |
|---|---|
| Current branch | `feature/python-engine-foundation` |
| Working tree | clean (`git status --porcelain` empty) |
| HEAD at start | `e747d46fc4de57469f79520e44ca1950b6e81ec7` |
| `main` | `9c10f729666a0f50688585b1b0dafae23582196d` — matches the required baseline |
| Reports reviewed | 03.3.1, 03.3.2, 03.3.3, 03.3.4, `ENGINE-PROTOCOL.md` |

Re-verifying rather than trusting those reports changed two conclusions —
see §7 and §11. Both had been recorded as outstanding and both were already
resolved. Neither was discoverable without looking.

---

## 3. G3 — existing-position management during an engine outage

**Status: implementation PASS, deployed test BLOCKED.**

### 3.1 What was missing

Master 03.3.3 proved a bound desk keeps *holding* its book through an
outage. It never proved the other half — that a position can still reach its
close, land in history under the right ticket, and be journalled once —
because nothing closed inside the window. That report said so rather than
claiming otherwise, and recorded the ticket matching as proved by unit test
and not demonstrated in production.

### 3.2 The ownership property, confirmed in source

`advance()` in `src/lib/desk/reduce.ts:780` calls
`runEngine({ positions, prices, rulesFor, now })` **before** it reaches any
gate, any halt, or any signal generation, and it calls it unconditionally.
Marking and closing are therefore not downstream of connectivity, of bot
state, or of a risk halt: the only thing those gate is whether anything new
*opens*. That is the structural reason an outage cannot strand a position,
and it is why the Durable Object remains the sole owner of the lifecycle
with the engine absent.

### 3.3 What was built

The harness could not previously produce a close to inspect. The entries the
main phase opens carry a take-profit 1.5% out, and gold does not travel that
far in four minutes. The outage phase now opens one position deliberately
with its target a few tenths above the mark (`--g-tp`, default 0.40).

Nothing about it is special pleading: an ordinary proposal through the
ordinary route, admitted by the ordinary gates, with the only chosen thing
being where the take-profit sits — which is the proposing engine's to choose.
The desk closes it, or does not, on its own. No Durable Object state is
edited, no trade is manufactured, no position is marked closed by hand.

Four new judgements in `engine/src/et_engine/acceptance.py`:

| Check | What it asserts |
|---|---|
| **G3a** `judge_closed_through_lifecycle` | A position held before the outage reached a close during it. Distinguishes a close, a position that vanished with no trade to account for it, and a window the market did not move in. Only the second is a defect; the third is a **blocker**, not a pass. |
| **G3b** `judge_closure_history` | The closed trade is in history exactly once under its own ticket, with exit price, close time, P&L and reason — and not written with its ticket as its id. |
| **G3c** `judge_closure_journalled` | The journal records the closure once, counted **within the episode**, not across the desk's whole day. |
| **G3d** `judge_no_duplicate_book` | No ticket open twice, none closed twice, none open and closed at once, and nothing opened while the engine was absent. |

Eighteen unit tests cover these, including the three outcomes G3a must tell
apart, each kind the desk writes on a close (`stop.loss-hit`,
`order.partial-tp`, `order.closed`), and the recurrence of the journal
counting defect that 03.3.3 corrected elsewhere.

### 3.4 Why the deployed test has not run

The sequence needs an authenticated operator session to read the desk, and
**`SELECT COUNT(*) FROM session` returns 0**. The ordinary operator's six
sessions were revoked by the W4 rotation at 16:05:57Z; the test operator's
single session is also gone.

The brief forbids using the ordinary operator's desk and forbids working
around an operator action. So this stops here and asks, in §11.

**It is not claimed as passing, and no part of it is simulated.**

---

## 4. W1 — authentication rate limiting

**Status: PASS, with one live-evidence limit stated in §4.5.**

### 4.1 What the audit found

| Threat | Before | Verdict |
|---|---|---|
| Repeated guessing from one address | Better Auth, 5 per 300s per IP, D1-backed | Already protected |
| Repeated attempts against one account | — | **Gap** |
| Distributed attempts across many addresses | — | **Gap** |
| Account enumeration by message | Same `INVALID_EMAIL_OR_PASSWORD` for unknown user and wrong password (`sign-in.mjs:325,332,339`) | Already protected |
| Account enumeration by timing | `await ctx.context.password.hash(password)` runs even when no user is found (`sign-in.mjs:323`) | Already protected |
| Password-reset abuse | No sender configured; `/forget-password` answers 400 `RESET_PASSWORD_DISABLED` | Not applicable |

The gap is precise and it is in the key. `createRateLimitKey` in
`@better-auth/core/utils/ip` is `` `${ip}|${path}` `` — so the budget belongs
to a source address. The cheap attack it cannot see is the same password list
against the one operator account from a thousand addresses, five tries each,
no limit anywhere exceeded.

### 4.2 What was implemented

A per-account budget, in `src/lib/auth/account-limit.ts` with the D1 glue in
`src/lib/auth/index.ts`, as Better Auth `before`/`after` hooks on
`/sign-in/email`. Better Auth's own rule is untouched and still runs first.

- **Server-side.** A hook in the Worker, not anything the client can skip.
- **Across isolates.** The row is in D1. Cloudflare runs many isolates and an
  in-memory counter in one is a counter the next request never sees.
- **Atomic.** One `INSERT … ON CONFLICT … RETURNING`, so read, decide and
  write cannot interleave. Its `CASE` arms are exactly the two branches of
  `stepAttempt`, and tests hold the two to each other.
- **No permanent lockout.** The window is fixed, not sliding: the stored
  timestamp is the first attempt in the window and no later attempt moves it.
- **No enumeration.** The budget is spent before the credential is checked
  and for every address alike, so the 429 arrives at the same attempt whether
  or not an account exists, and names a wait rather than a reason.
- **Nothing sensitive logged or stored.** The key is a SHA-256 salted with
  the Worker's signing secret. A read of the table shows how often some
  address was tried, never which — including addresses never registered.
- **Legitimate use preserved.** A successful sign-in clears the buckets, so
  only failures accumulate.

### 4.3 A real defect found in this phase's own work

The first version keyed on the account alone. An automated review flagged it
as a denial of service and was right: anyone who knows the operator's address
could spend the ten attempts, wait out the window and spend them again —
locking the desk's own operator out indefinitely without ever knowing the
password. A bounded window is no help when the attacker can re-open it.

The fix is a two-bucket design, `4fe7533` and `335f7ad`'s predecessor:

| Bucket | Scope | Limit | What it is for |
|---|---|---|---|
| Primary | account **and** source /24 (IPv4) or /48 (IPv6) | 10 / 15 min | The one that fires. An attacker's attempts exhaust the attacker's own bucket; the operator, signing in from elsewhere, has their own. |
| Backstop | account, all networks | 100 / 15 min | Subnet scoping alone has no ceiling — enough networks means unlimited guessing. |

A second review then asked for the backstop to go back near its old value.
It is **deliberately left at a hundred**: lowering it reinstates exactly the
lockout the first review found. The two reviews want opposite things, the
trade between them is a judgement, and it is written where it is made.

**The residual risk, stated rather than designed away:** an attacker who can
sustain more than a hundred attempts a quarter-hour from many networks can
hold the operator out in fifteen-minute stretches. That is a real attack in
progress, the lockout is bounded and self-clearing, and the alternative is no
ceiling at all. A second factor is the honest answer and is not in this build.

### 4.4 A third defect, which only the live probe could have found

The counters were put in Better Auth's `rate_limit` table, to avoid a schema
change. That was wrong, and the deployed probe is what proved it: ten attempts
on one address across two batches five and a half minutes apart left a counter
reading **five**, when it should have read ten.

Better Auth prunes that table itself. `deleteExpiredRows` in its rate limiter
runs `DELETE … WHERE last_request < now - longestObservedWindow`, where the
longest window is the longest *it* knows about — its own five minutes. Rows
belonging to a fifteen-minute rule were collateral. The window silently reset
every five minutes, so an attacker pacing slower than that would have
accumulated nothing at all.

The limit was therefore weaker than the code said, **in a way no unit test
could have caught**, because what broke it was another component's
housekeeping rather than anything in the logic under test. It is the clearest
argument in this phase for testing against the deployed system.

The counters now live in their own `sign_in_attempt` table, created by
migration `0004_sign_in_attempt.sql` and applied to the deployed database.
Owning the table means owning its housekeeping, so expired rows are cleared
on each attempt — sign-ins on a one-operator desk are rare enough that this
costs nothing and needs no scheduler.

A related hardening went in with it: the client address is now read from
either place the middleware can carry headers. Getting `null` there is not
harmless — the per-subnet bucket would collapse to one bucket per account,
which is exactly the design that let a stranger lock the operator out. It
would not open a hole, since the key stays salted and scoped per account, but
the lockout would have returned unnoticed.

### 4.5 A second bypass, also found and fixed

The same review caught a bypass in the subnet key. The prefix was taken from
a raw `split(":")`, but `::` stands for a run of zero groups whose length
depends on the rest of the address — so `2001::1` and `2001:0:0:1::5`, the
same /48, keyed differently, and an attacker could step between buckets by
rewriting their own address in another form. Addresses are now expanded to
eight groups before the prefix is taken, malformed ones fall to a shared
bucket rather than escaping one, IPv4-mapped addresses resolve to the IPv4
block they really are, and IPv4 octets are range-checked.

### 4.6 Test results

**Local — 41 unit tests**, covering normal sign-in, repeated failures, limit
enforcement, the wait it reports, expiry and recovery, a 500-attempt flood
that must not extend a lockout, interleaved attempts from several addresses,
concurrency (the verdict is a function of the row the write produced, never
of one read earlier), four written forms of one /48, two /48s that compress
alike, five malformed addresses, and what the stored key gives away.

**Deployed, against `a109b570`:**

| Evidence | Result |
|---|---|
| Non-existent address vs the dedicated test operator, both wrong password | **Identical** 401 `{"message":"Invalid email or password","code":"INVALID_EMAIL_OR_PASSWORD"}` — no enumeration |
| Counter rows after three attempts | **6 rows** — both buckets per attempt, all hashed, no address or network readable |
| Counter durability across Better Auth's prune horizon | **Confirmed** — §9 |
| Refusal branch | **Not demonstrated live** — §9 |

**The limit of the live evidence, stated plainly.** From a single address the
refusal branch cannot be reached: Better Auth's own per-IP rule (5 per 300s)
answers first and absorbs the attempts, which is not a flaw in either rule —
a budget belonging to an address will always bite first when every attempt
comes from one address. The per-account rule exists for the distributed case,
and that case cannot be staged from one machine. Three probes were run
against the deployed Worker; §9 records exactly what they did and did not
establish. The line that returns 429 has not executed against production.

---

## 5. W3 — security headers

**Status: PASS, with one documented gap.**

### 5.1 What the audit found

The deployed Worker sent **none** of them. Confirmed by reading live response
headers at 16:10:13Z, not by inspecting source: no CSP, no HSTS, no
`X-Content-Type-Options`, no `Referrer-Policy`, no `Permissions-Policy`, and
nothing preventing framing. `grep` over `src/` found no header code anywhere.

### 5.2 What was implemented

`src/lib/http/security-headers.ts`, applied in `src/worker.ts` — the only
point every response passes through: pages, API routes, Better Auth's own
endpoints alike. A policy applied anywhere narrower is a policy with a gap.

The policy was written against what the deployed page actually loads. It
references **no external origin at all** — every script is same-origin under
`/_next/static/` — so every fetch directive is `'self'` and a test refuses
any value containing a scheme or a wildcard.

| Header | Value |
|---|---|
| `Content-Security-Policy` | `default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; frame-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self' blob:; upgrade-insecure-requests` |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `same-origin` |
| `Permissions-Policy` | camera, microphone, geolocation, payment, USB and five more set to `()` |
| `X-Frame-Options` | `DENY` |
| `Cross-Origin-Opener-Policy` | `same-origin` |

### 5.3 The two unsafe exceptions, with justification

`script-src 'unsafe-inline'`: the framework inlines six `<script>` blocks per
page — React Server Components flight data and the hydration bootstrap,
counted in the deployed HTML. The clean answer is a per-response nonce and
this build cannot produce one: vinext exposes no hook for injecting a nonce
into the tags it writes, and the Worker sees the response only after it is
built. Rewriting rendered HTML in the Worker to insert nonces would mean
parsing every page on every request to win a directive `'strict-dynamic'`
would then undo for the loader.

`style-src 'unsafe-inline'`: fourteen components set `style={{…}}`, including
`global-error.tsx`, which must render when no stylesheet has loaded.

What the exception does **not** weaken: `default-src`, `connect-src`,
`img-src`, `font-src`, `form-action` and `base-uri` are all `'self'`,
`object-src` and `frame-src` are `'none'`, `frame-ancestors` is `'none'`. An
injected inline script still cannot reach another origin, retarget a form,
move the document base, or frame the desk. A test pins the exception to
exactly those two directives so a third cannot be added quietly.

### 5.4 Deliberately omitted

- **HSTS `preload`** — the desk is on a shared `workers.dev` apex. Preloading
  it is not ours to do and would bind every other Worker there.
- **`Cross-Origin-Embedder-Policy`** — buys cross-origin isolation this app
  has no use for, and breaks any later embed for nothing.
- **`X-XSS-Protection`** — retired in current browsers and once a
  vulnerability itself. The CSP replaces it.

### 5.5 Deployed evidence, against `55e6fd24`

| Response | Headers present |
|---|---|
| `GET /login` (HTML page, 200) | **All seven**, confirmed in the live header dump |
| `GET /api/desk` (401) | CSP, HSTS, `X-Frame-Options` confirmed |
| `GET /_next/static/chunks/*.js` (200) | **None** |

**The policy was tested against the deployed application in a real browser**,
not inferred from the header values. Loading
`https://et-scalp.stowentechnologies.workers.dev/login` under the live policy:

| Observation | Result |
|---|---|
| Console messages | **none** — no CSP violation reported |
| Static resources loaded | **17**, with **0** failing |
| Stylesheets applied | yes (computed body background `rgb(8, 10, 13)`) |
| React hydrated | yes — React fiber keys present on the form and the root |
| Form controls | email, password and submit all present and interactive |

A CSP that blocked the hydration bootstrap would leave no React keys on any
node and would log a violation; neither happened.

**The gap, recorded rather than omitted.** Static assets under
`/_next/static/` bypass the Worker by design —
`runWorkerFirst: ["/*", "!/_next/static/*", …]` in `cloudflare.config.ts` —
and so carry no headers. They are same-origin, immutable, served with correct
content types by Cloudflare's asset server, and a CSP on a JavaScript file
governs little; routing them through the Worker to gain `nosniff` would put
every asset request through a Worker invocation. It is a deliberate omission,
not an oversight, and it is the one place the policy is not uniform.

---

## 6. Cloudflare preview deployment confirmation

**Status: PASS by configuration and behaviour; visual dashboard
confirmation still outstanding.**

The brief asks to distinguish API readback from visual confirmation, so:

| Form of evidence | Result |
|---|---|
| **Configuration** | `previewUrls: false` in `cloudflare.config.ts`, stated explicitly with a comment explaining that Cloudflare's server-side default follows the `workers.dev` setting, which is enabled, so leaving it unset would mean previews **on**. Applied on every deploy, including today's two. |
| **Behaviour** (2026-12-14, ~16:32Z) | Version URLs for three real versions — `55e6fd24`, `41e468f6`, `72e468b8` — in Cloudflare's documented `<PREVIEW>-<WORKER_NAME>.<SUBDOMAIN>.workers.dev` form each return **404**, while production returns **200**. No version of this Worker is serving the app at a second hostname. |
| **API readback** | **Not available.** Neither the `cf` CLI (no `subdomain` command under `workers` or `workers scripts`) nor the Cloudflare MCP server (`workers_get_worker` returns name and id only) exposes the script subdomain setting. The REST endpoint exists but no API token is present in this environment. |
| **Visual dashboard** | **Outstanding.** An operator action — §11. |
| Production functional | Yes, 200 on `/login` and the acceptance route reachable |

Preview deployments were **not** enabled to test this.

---

## 7. Python engine Worker URL

**Status: PASS. The previously reported finding was already stale.**

Master 03.3.3 recorded `ET_WORKER_BASE_URL=http://127.0.0.1:3001` as
outstanding. It is not:

```
ET_WORKER_BASE_URL=https://et-scalp.stowentechnologies.workers.dev
```

read from the actual `engine/.env`, matching the deployed Worker exactly. It
was not invented: it is the host this phase deployed to and read headers from.

| Requirement | State |
|---|---|
| Correct deployed HTTPS base URL | Yes |
| Localhost not the production default | Yes |
| Local and production configuration separate | `engine/.env` is the live one; `engine/.env.example` holds placeholders only, including a token of the right shape so a mistyped length fails loudly |
| `.env` committed | No — `.gitignore:26` ignores `engine/.env`, confirmed with `git check-ignore` |
| Startup validation | `config.py:115–132` requires the variable, rejects plain HTTP for any non-loopback host, rejects a non-http(s) scheme, and rejects a URL with no host. `ET_LOCAL_HOST` is separately required to be loopback (`config.py:160`) |
| Tokens printed during validation | No. Only key names were read here, with values masked |

No change was needed and none was made.

---

## 8. Loss-limit policy assessment

**Status: assessed. The policy decision REQUIRES OPERATOR APPROVAL.**

No threshold was invented or changed.

### 8.1 Current implementation

| Question | Answer |
|---|---|
| Daily loss limit | `dailyLossLimit`, shipped default **250** (account currency) |
| Maximum drawdown | `maxDrawdownPct`, shipped default **8%** |
| Also present | `maxConsecutiveLosses`, default **4** |
| Scope | Global defaults, overridable per account and per strategy through `resolveRules` and its scope chain; the effective set is resolved per account **and** strategy, then evaluated per account |
| Enforced by the Durable Object | **Yes** — `accountGate` in `src/lib/sim/admit.ts:184–209`, reached from `admitProposal` (engine proposals) and `generateSignals` (the desk's own tick) |
| What happens at a limit | The gate returns `kind: "halt"`. The engine is answered `limit-halt`; the operator's journal carries the reason and a message naming the limit |
| Open positions during a halt | **Still managed.** `runEngine()` marks and closes before any gate is consulted — §3.2. A halt stops entries only |
| New proposals during a halt | Refused, `limit-halt` |
| Reset | **Automatic for two, never for the third** — below |

### 8.2 The gap worth a decision

The three limits do not decay alike, and only one of them is a surprise.

- **Daily loss** is computed over a **rolling 24 hours**
  (`metrics.ts:66`, `now - closedAt <= DAY_MS`), not a calendar day. It
  clears itself as trades age out. A halt at 15:00 lifts progressively from
  15:00 the next day, not at midnight.
- **Consecutive losses** is computed over the same rolling window and clears
  the same way.
- **Maximum drawdown** is computed over the account's **entire closed-trade
  history** (`metrics.ts:76–85`: peak-to-trough of the realized equity
  curve across all trades, not today's). It therefore **never decays**. Once
  an account's worst historical drawdown reaches the configured percentage,
  that account is halted for new entries permanently, and no passage of time
  clears it. The only paths back are raising the limit or clearing the
  account's trade history.

That is defensible for a prop-firm-style trailing rule and surprising for a
daily risk control, and the two readings imply different numbers. Nothing in
the repository records which was intended.

### 8.3 Recommendation, for approval — not applied

1. **Decide what `maxDrawdownPct` measures**: lifetime equity-curve drawdown
   (current behaviour, a permanent halt) or drawdown within a window
   (recovering like the other two). This is a policy question, not a coding
   one, and it is the only one of the three that can stop an account for good.
2. If lifetime is intended, **add an operator-visible reset**, so clearing it
   is a deliberate recorded act rather than deleting trade history.
3. **Record the approved numbers** — 250 and 8% are shipped defaults carried
   from `src/lib/mock/seed.ts`, not approved figures.
4. Leave the rolling 24-hour daily window as it is; it is the safer reading
   and it recovers on its own.

**No risk control was weakened, and no threshold was changed.**

---

## 9. Regression results

Local, after every change in this phase:

| Suite | Result |
|---|---|
| TypeScript (`npx vitest run`) | **527 passed, 16 files** (470 at start, +57) |
| Python (`pytest engine/`) | **397 passed** (379 at start, +18) |
| Typecheck (`tsc --noEmit`) | clean |
| Production build (`npm run build`) | Build complete |
| Deployed verification suite | **NOT RUN** — blocked on the operator session, §3.4 |

Python must be run as `engine/.venv/Scripts/python.exe`; the system
interpreter lacks `pytest-asyncio`.

No existing test was removed, weakened, skipped or rewritten. One test
expectation was corrected during this phase — an IPv6 bucket label written in
canonical compressed form where the key joins its three groups literally;
the code was right and the expectation was wrong.

### Properties re-verified

| Property | How |
|---|---|
| Unbound desks keep their paper behaviour | Existing suite, unchanged and passing |
| Bound desks reject entries with the engine absent or stale | Existing G4 judgement plus new G3d (`position-opened` blocker) |
| Proposal authentication and desk grants enforced | Existing suite; no auth or grant code touched outside the sign-in hook |
| Replay protection atomic | Existing ledger suite, unchanged |
| Duplicate proposals create no duplicate decision, position or journal entry | Existing C/D3 judgements plus new G3b, G3c, G3d |
| Existing positions managed during outages | §3.2 in source; deployed proof blocked |
| Risk controls enforced | §8.1; no threshold changed |
| No broker order execution introduced | No broker, MT5 or Exness code exists or was added |

### Live W1 probe

A non-existent address (`…@et-scalp.invalid`) was driven at the deployed
Worker in batches spaced past Better Auth's own per-IP window. No real
account was touched.

**What it proved — the pruning fix, in production.** The counter for that
address reads **5, with its window opened at 16:59:54Z**, and the fifth
attempt counted arrived at **17:05:19Z — 325 seconds later**, past the
300-second horizon at which Better Auth's limiter prunes. The window did not
reopen. Run against the old `rate_limit` table the same experiment reopened
it: ten attempts five and a half minutes apart left a counter reading five
with the window stamped at the *second* batch. The defect in §4.4 is fixed,
and it is fixed on the deployed Worker rather than in a test double.

**What it did not prove — the refusal branch.** My rule never saw an eleventh
attempt. Better Auth's per-IP rule (5 per 300s) answered first and absorbed
six of the eleven, which is not a flaw in either rule: a budget belonging to
an address will always bite first when every attempt comes from one address.
The per-account rule exists for the distributed case, and the distributed
case cannot be staged from one machine without a pool of networks.

So enforcement of the limit itself rests on the 41 unit tests, and on the
deployed evidence that both buckets are written, counted, scoped and now
durable. **This is stated as a limit of the evidence, not papered over**: the
line that returns 429 has not executed against production.

---

## 10. Deployment details

Two deployments, both after local checks passed, both justified: W1 and W3
cannot be verified against a Worker that is not running them.

| Version | Carried |
|---|---|
| `41e468f6-363d-4e1e-8ccf-01972d700207` | W1 first version, W3 |
| `55e6fd24-38d5-4d60-874b-deaa787f206b` | The per-account limit rescoped to account-plus-subnet |
| **`a109b570-7824-42b1-afd5-837eb95b98df`** | IPv6 expansion, the dedicated counter table, the header fallback. **Current.** |

One database change was made: migration `0004_sign_in_attempt.sql`, a single
`CREATE TABLE`, applied to the deployed D1 with the project's own
`db:migrate:remote`. Re-running it reports "skipped 12 (already present)", so
it is idempotent. No existing table, row or column was altered.

The G3 harness work (`335f7ad`) is engine-side and runs on the laptop; it
needs no deployment.

No desk limit was modified to make a test pass. The one such change in this
project's history — `maxOpenPositions` to 1 and back, in Master 03.3.3 — was
operator-approved and is recorded there. The ordinary operator's desk was not
used, touched or read in this phase beyond counting its sessions.

---

## 11. Security review and outstanding risks

### Resolved during this phase

**W4 — the burned operator credential has been rotated.** Evidence:
`charles020600@gmail.com`'s credential `updated_at` is now
**2026-12-14 16:05:57Z**, where Master 03.3.4 recorded it as still equal to
its `created_at` of 2026-12-02 18:02:46Z. The rotation happened between that
report and this brief. Its six sessions are gone, consistent with the
`DELETE FROM session WHERE user_id = ?` the procedure performs.

**The partially-exposed test-operator session is revoked.** `SELECT COUNT(*)
FROM session` returns **0** across the whole desk.

Both were the operator's actions, not this session's. Neither password was
handled, printed or known here.

### Outstanding

| Item | Nature |
|---|---|
| **G3 deployed test** | **Still NOT RUN.** The operator session was supplied; the desk is halted on its own daily-loss limit until 2026-12-15 15:00:08Z — see below |
| **The acceptance suite halts the desk it tests** | Operational finding, below |
| **Loss-limit policy decision** | Operator approval, §8.3 |
| **Cloudflare dashboard visual confirmation** of the preview setting | Operator action, §6 |
| Static assets carry no security headers | Documented deliberate gap, §5.5 |
| No second factor on the operator account | Residual, §4.3 |
| Exness phase B's four unanswered questions | Carried from an earlier phase |

### The operator action was performed, and the run was blocked anyway

The operator signed in as the dedicated test operator
`engine-test@et-scalp.invalid` and supplied the session. No credential passed
through chat and none was handled here. The desk answered: bound, `Running`,
feed live, one Paper account, 16 closed trades, nothing open.

**Every proposal in the run was refused `limit-halt`**, so nothing opened,
so G3 again had no position to close. Run `1797268325`, 17:12Z:
**9 passed, 11 failed, 4 not applicable.**

The halt is correct. The test desk's rolling 24-hour loss is **-488.62**
against a daily loss limit of **250**. The other two controls were nowhere
near binding — drawdown 5.17% against 8%, consecutive losses 2 against 4 — so
`daily-loss` is unambiguously the control that fired, and it fired because
the desk really had lost that much.

> **Correction (2026-12-15).** This paragraph first gave the drawdown as
> 4.92%. That was wrong: it divided the 496.10 peak-to-trough fall by the
> account's starting balance rather than by current equity, which is what
> `computeMetrics` uses (`maxDd / equityBase`, src/lib/metrics.ts:110).
> Against equity of 9,593.34 the figure is **5.17%**, which the desk's own
> risk panel shows as 5.2%. The error was in this prose only — the harness
> read the production value — so the `daily-loss` diagnosis above and every
> GO/STOP decision taken from it are unaffected.

**The losses are the acceptance suite's own.** All 16 closed trades were
closed between **13:01:30Z and 15:00:08Z today**, which is the Master 03.3.3
run. The suite opens positions through the ordinary route, the desk manages
and closes them, and on a scalping strategy most close at a small loss. Two
hours of that is enough to trip a 250 limit.

So the harness is **self-limiting on a bound desk**: running it produces
enough simulated loss to halt the desk, and the halt then blocks the next
run for a rolling 24 hours. The window clears at **2026-12-15 15:00:08Z**,
about 22 hours after this run, at which point the rolling loss falls to
-235.78 and entries resume by themselves.

**No limit was raised to get past this.** §10 of the brief forbids modifying
desk limits to force a test to pass, and §8.3 forbids silently changing a
risk threshold. Raising the test desk's daily loss limit would have produced
a green G3 that proved nothing about the desk and quietly disabled the
control that the same report is asserting works. The blocker is reported
instead, which is what the brief asks for when a legitimate close condition
cannot be produced.

**What the blocked run does establish**, on the deployed desk and not in a
test double:

- The daily-loss halt **works in production**. It refused eleven separate
  proposals, including the deliberate G0 entry, with the correct reason.
- The refusal is **recorded in the operator's journal** with reason
  `limit-halt`, so the operator can see why their desk stopped trading.
- Authorization is intact: E1, E2 and E3 pass, and an unknown desk gets the
  same answer as an unauthorized one, leaking nothing.
- Idempotency is intact: C returns `idempotency-conflict`, and A2a confirms
  the retry opened no position.
- Connectivity reporting is intact: G1 and G5 pass — the desk saw the engine
  connected, and saw it reconnect.
- G3's own assertion passed in the degenerate case: with nothing held, the
  desk opened nothing and closed nothing during the outage.

**What it still does not establish** is the one thing G3 exists for: that a
position the desk was already holding reaches its close while the engine is
absent. G3a, G3b, G3c and G3d remain **NOT RUN**. That property is covered by
18 unit tests and by the ownership argument in §7 — `runEngine` is called
unconditionally in `reduce.ts`, ahead of every gate — but it has **not** been
demonstrated against production, in this master or in 03.3.3.

### What the next run needs

Nothing from the operator but time. After **2026-12-15 15:00:08Z** the desk
un-halts on its own, and the same command reproduces the run:

```
engine/.venv/Scripts/python.exe engine/scripts/verify_deployed.py \
  --desk d809bf82-02df-49ff-8db4-31d605f28ae1 --bound \
  --session-file <path> --g
```

A session is needed again, since the one used here will have idled out. The
D3 ceiling phase still needs its own run against a tightened desk
(`--only d3`), as it did in 03.3.3.

---

## 12. Git history and branch state

| | |
|---|---|
| Starting commit | `e747d46` |
| Final commit | `da6db09` |
| `main` | `9c10f72` — untouched, unmerged, unmodified |
| Branch pushed | Yes |
| Working tree | Clean |

| Commit | Scope |
|---|---|
| `747b3fd` | W1 — per-account sign-in limit, first version |
| `6c74c6b` | W3 — security headers on every response |
| `4fe7533` | W1 — compressed IPv6 expanded before taking the /48 |
| `335f7ad` | G3 — judging a position closing while the engine is away |
| `da6db09` | This report |

Files changed: `src/lib/auth/account-limit.ts` (new),
`src/lib/auth/account-limit.test.ts` (new), `src/lib/auth/index.ts`,
`src/lib/http/security-headers.ts` (new),
`src/lib/http/security-headers.test.ts` (new), `src/worker.ts`,
`engine/src/et_engine/acceptance.py`, `engine/scripts/verify_deployed.py`,
`engine/tests/test_acceptance.py`, `docs/`.

No previously pushed commit was amended or rewritten.

---

## 13. Acceptance matrix

| Workstream | Local | Deployed | Verdict |
|---|---|---|---|
| **G3** — position management and closure during an outage | 18 unit tests pass; ownership confirmed in source | **attempted, 17:12Z, run `1797268325`** — 9 passed, 11 refused `limit-halt`, G3a–G3d **NOT RUN** | **BLOCKED** — the test desk is halted on its own daily-loss limit (-488.62 against 250) until 2026-12-15 15:00:08Z (§11) |
| **W1** — authentication rate limiting | 41 unit tests pass | Deployed `a109b570`; enumeration parity, both buckets counting, and counter durability past the prune horizon all confirmed live; refusal branch not demonstrable from one address (§9) | **PASS** |
| **W3** — security headers | 20 unit tests pass | Confirmed live on pages and API routes | **PASS** (static assets a documented gap, §5.5) |
| **Preview deployments** | Config explicit | Three version URLs 404, production 200 | **PASS** — API readback unavailable, dashboard confirmation outstanding (§6) |
| **Engine Worker URL** | Startup validation present | Points at the deployed Worker | **PASS** — no change needed |
| **Loss-limit policy** | Implementation assessed and documented | — | **BLOCKED** — operator approval required (§8.3) |
| **W4 credential rotation** | — | Rotated 16:05:57Z, sessions revoked | **PASS** — operator's action, verified here |
| Regression | 523 TS, 397 Python, typecheck, build | deployed suite not run | **PASS locally** |
| Master 04 | — | — | **NOT APPLICABLE** — not authorized, not started |

**Final recommendation: CONDITIONALLY ACCEPTED.** The implementation is
sound and deployed. Full Master 03 acceptance is not claimed, because the G3
deployed acceptance test remains outstanding and two operator decisions are
unmade. None of it is concealed behind a passing build or a test count.
