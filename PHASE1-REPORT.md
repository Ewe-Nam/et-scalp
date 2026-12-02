# Sentinel Trade Desk — Phase 1 report

**Status:** complete and running. `npm run build` and `npm run typecheck` both pass.
**Scope:** interface-first, paper-trading only. No execution path, no credentials, no profitability claims.

---

## 1. What was built

### Shell

- Left navigation with the active-account selector, live equity/margin summary and an account-scope
  reminder; collapses to a drawer below `lg`.
- Top bar: brand, account selector, bot-state pill, data heartbeat, Paper Trading badge, theme
  toggle, risk-panel toggle.
- Right panel (risk state, alerts, active positions), toggleable on desktop, a drawer below `xl`.
- Bottom tab bar on mobile for Bot / Trades / Accounts / Journal / History.
- A permanent disclaimer bar: *real order execution is disabled in this release*.
- Light and dark themes, applied before first paint, persisted locally.

### `/bot` — three workspaces

**Strategy.** Profile selector with save / duplicate / rename / delete and Conservative / Balanced /
Custom presets. Three strategy cards (Momentum Pullback, Mean Reversion, Breakout). Scope: account
multi-select and an editable watchlist with add/remove rows. Entry conditions: direction, timeframe,
spread limit, cooldown, entry-sensitivity slider, trend filter, volatility filter, news blackout.
Sessions: Sydney / Tokyo / London / New York plus an optional custom time window.

**Position Control.** Every count and limit is editable, at four scopes — global default, per
account, per symbol, per strategy — with per-field `Override · reset` / `Inherited` badges, an
override counter and a clear-overrides action. Sizing mode, risk per trade, base lot, positions per
setup, max open setups, max open tickets, max account exposure, stop loss, final take profit, TP1–TP5
partial rows with add/remove and a running total, break-even, trailing stop, lock-in-profit, max
holding time, daily loss limit, max drawdown, max consecutive losses, max spread, max slippage.
A sticky **Effective rule** panel lists every resolved value with a badge naming the scope that
supplied it.

**Live Overview.** Status bar (Paper badge, bot state, heartbeat with age, account, symbol,
strategy, pre-flight count, alert count). Controls — start, pause, resume, restart, emergency stop,
close all — each behind a confirmation dialog that states exactly what is and is not affected.
Twelve metric cards: realized / unrealized / net P&L, trades and W/L, win rate, average win and
loss, profit factor, max drawdown, daily loss remaining, open exposure, positions vs limit, spread
and slippage status. Win rate is never shown large or alone — drawdown, profit factor and the daily
loss meter sit in the same block.

**Chart.** Symbol and timeframe controls, a `PAPER DATA` mode label naming the adapter, candles,
simulated entry/exit/stop/take-profit markers, average-entry and stop/TP price lines for the open
position, a crosshair OHLC readout and a full legend.

### `/trades`

Table and card views of open and pending simulated orders. Columns: account, symbol, direction,
size, entry, current, stop loss, take profits, unrealized P&L, age, status. Filters for account,
symbol, direction and status. Manual close and modify, both with a review-then-confirm step; the
close dialog shows the simulated result before you commit.

### `/accounts`

Card and row views. Per account: broker, MT4/MT5, label, Paper/Live mode, connection status, server,
masked account number with a reveal toggle, balance, equity, free margin, leverage, margin-in-use
meter, symbol mapping chips, notes and an enable/disable toggle. Add / edit / remove with validation
and a removal confirmation. Mock providers: FBS, IC Markets, Pepperstone and a generic custom broker.
A prominent note explains that no credentials are collected and how live connectivity would work.

### `/journal`

Append-only timeline with filters for event group, severity and account. Covers bot start / pause /
resume / stop / restart / emergency stop, strategy signal, signal rejection with reason, order
submitted, fill, partial take profit, stop moved, stop loss, risk circuit-breaker halt, connection
error and configuration change. Each entry shows timestamp, account, symbol, type, a plain-language
description and expandable technical details.

### `/history`

Closed-trade table with account, symbol, strategy, result and date-range filters, plus pagination.
Six summary stats, a cumulative P&L curve, a drawdown chart, a daily P&L bar chart, a daily
performance table and CSV export carrying a `data_mode=SIMULATED` column. Clear empty states
throughout.

### Safety

- Seven-check pre-flight gate; **Start is disabled until all seven pass**, with the failing checks
  named on the button and in an inline note.
- Confirmation dialogs on every emergency and destructive action.
- Account-isolated risk: metrics, limits and alerts are computed per account, verified by selecting
  a disconnected account and watching only that account's checks and alerts change.
- Simulated alerts for daily loss limit, drawdown limit, stale data, disconnected account, risk
  validation error and reconciliation mismatch.
- Validation blocks impossible configurations, including negative risk and a missing stop loss.

---

## 2. Acceptance criteria

| Criterion | Status |
| --- | --- |
| Add, edit, enable, disable, remove mock broker accounts | Met |
| Edit all important position/risk counts and limits | Met |
| Different limits per account, symbol and strategy | Met — with a provenance-aware effective-rule summary |
| Chart, simulated markers, current risk, trades, journal, history | Met |
| Start blocked until the pre-flight checklist passes | Met — verified in the browser |
| Emergency actions require confirmation | Met |
| Visibly and consistently paper-trading only | Met — disclaimer bar, badges, data-mode label, CSV column |
| Feels like a real product | Met — custom shell, typography scale, hand-built SVG charts, no admin template |

---

## 3. Known limitations

1. **No signal engine.** Strategy profiles are configuration only. The bot state machine changes
   state and writes journal entries; it does not generate new signals or open new positions.
2. **Price movement is a random walk.** `tickPrices` nudges open positions every 2.5 s. Stops,
   targets, break-even and trailing rules are rendered and validated but are not executed against
   that movement — a position will not close itself when it touches its stop.
3. **TradingView is not embedded.** The Advanced Charts library is licensed and not bundled.
   `tradingViewAdapter` declares itself unavailable rather than faking a live feed; the placeholder
   chart implements the same `ChartDataAdapter` contract.
4. **Browser-only persistence.** Everything lives in `localStorage`. No multi-device sync, no
   server-side audit trail, and clearing site data resets the prototype.
5. **Journal immutability is visual.** Entries are append-only in practice, but nothing yet prevents
   a determined user from editing `localStorage`. The hash-chained store is Phase 2 work.
6. **Single-currency assumption.** Metrics assume the account currency equals the P&L currency; USD
   is used for formatting throughout.
7. **No automated tests.** Verification so far is a passing type check, a passing production build
   and manual browser passes at 375 px, 1024 px, 1440 px and 1600 px in both themes.
8. **Reconciliation is seeded, not computed.** The mismatch alert is mock data, not the result of a
   real ledger comparison.

---

## 4. Suggested Phase 2 work

**Correctness and trust first**

1. **Simulation engine.** Move the tick loop into a worker that applies the resolved rule set:
   stop-loss and take-profit hits, partial closes, break-even, trailing, time stops, cooldowns and
   circuit breakers — so the limits configured in Position Control actually bind.
2. **Hash-chained journal.** Append-only local store with a per-entry hash of the previous entry,
   plus an integrity check surfaced in the UI.
3. **Reconciliation.** Compare the simulated ledger against the adapter's snapshot on a schedule and
   raise the mismatch alert from real differences.
4. **Test suite.** Unit tests for `resolveRules`, `validateRules`, `computeMetrics` and
   `runPreflight`; component tests for the pre-flight gate and the confirmation flows.

**Connectivity**

5. **Local MT5 agent.** A small signed binary on the operator's machine exposing a localhost API,
   paired with a one-time code. The dashboard holds a revocable token; the password never leaves
   the terminal. Define the `ExecutionAdapter` interface first and keep the simulated adapter as the
   reference implementation.
6. **TradingView Advanced Charts.** Licensed library plus a custom datafeed honouring
   `BrokerAccount.symbolMap`.
7. **Real-time account state.** Replace polled mock balances with a stream; make the stale-data
   threshold configurable per account.

**Operations**

8. **Backtest and forward-test runs** as first-class objects, so a strategy profile can be compared
   across periods instead of against a single rolling window.
9. **Server-side persistence** with per-user accounts, so configuration survives a browser reset and
   can be reviewed from more than one device.
10. **Alert delivery** (desktop notification, email, webhook) for circuit-breaker and disconnect
    events, with per-account routing.
11. **Audit export** — a signed PDF/CSV pack of journal, trades and configuration at a point in time.
12. **Accessibility pass** — keyboard traps in dialogs, focus restoration, and a contrast audit of
    the long/short palette in both themes.

**Before any live mode ships**

13. A separate, explicit live-enablement flow: a second confirmation surface, a hard per-account
    daily loss cap enforced server-side, a kill switch independent of the UI, and a staged rollout
    that starts with a broker demo account.
