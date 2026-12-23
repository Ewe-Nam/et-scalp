# Phase 3 — UI de-duplication and polish

Focused clarity pass. No product redesign, no removed functionality, no new
pages, no change to the paper-trading safety model or the compliance layer.

## Removed or consolidated repeated elements

| Element | Was shown in | Now |
| --- | --- | --- |
| Paper-mode label | Persistent top banner, top bar badge, Bot page header badge, Live Overview status bar | Persistent top banner (unchanged) + **one** compact `PAPER` badge as the first element of the Live Overview status panel. The top-bar badge and the Bot page header badge were removed. |
| Bot state (Paused / Running / Error) | Top bar pill, mobile context bar pill, Live Overview status bar | **Only** the Live Overview status panel and its Start/Pause/Flatten controls. Both pills removed. |
| Selected account | Header selector, sidebar/drawer selector, mobile context bar selector, status bar chip | Interactive selector stays in the header, the sidebar and the drawer. In the status panel the account is now **plain text** in the account · symbol · strategy summary, not a second control. |
| Pre-flight count + alert count | Two separate badges in the Bot page header, repeated again in the status bar | **One** clickable indicator: `Attention required · Pre-flight 5/7 · 1 alert` (only the parts that actually apply), or a calm green `Ready` when nothing is outstanding. It opens a single modal holding blocking compliance rules, acknowledgeable alerts and the full pre-flight checklist. |
| Status panel bulk | Always-expanded strip of counters | Compact while idle: it expands only for open positions, a running or errored bot, warnings, blocking rules or alerts. |

Net effect: paper mode is stated twice by design (persistent banner + panel
badge), everything else is stated once.

## Other changes in this pass

- **Metric tiering** — all metrics preserved, now in three tiers: primary
  (Net P&L, Daily loss remaining, Open exposure) rendered large; secondary
  (Realized, Unrealized, Max drawdown, Open positions); analytical (Win rate,
  Profit factor, Average win/loss, Spread, Slippage) collapsed behind
  **More metrics** below `lg`. Win rate sits in the smallest tier, below the
  risk metrics, so risk stays at least as prominent.
- **Mobile drawer** — active item marked by background, weight *and* a left
  accent bar (not colour alone); nav rows ≥ 44 px; the risk-scope card and
  Reset action now sit directly under the nav behind a separator instead of
  floating at the bottom of empty space.
- **Bottom nav** — active item gains a top accent bar; rows ≥ 48 px; each link
  carries its description as a tooltip.
- **Tooltips** — added to the icon-only modal close button and the account
  selector trigger.
- **Colour discipline** — amber for warnings/paused, red for blocking and
  errors, green for ready/healthy, purple reserved for paper-mode labels.
  No new buttons were introduced; the attention indicator replaces two badges.

## Verification

`npx tsc --noEmit` and `npx next build` pass. Checked in the browser at
1440 px and at 375 px:

- Bot page header shows no paper or pre-flight badges; top bar shows only the
  account selector.
- Status panel on a clean broker account: `PAPER` → `Paused — no new entries`
  → `FBS Scalp Cent · XAUUSD · Gold Momentum — Balanced` → green `Ready`;
  modal reports 7 / 7 passed.
- Status panel on the FundedNext evaluation account: red
  `Attention required · 2 blocking rules · 1 alert`, expanded strip reading
  `Simulated start blocked — Account eligibility review required`; modal lists
  both blocking rules, the acknowledgeable alert and the checklist.
- Mobile: no horizontal overflow, **More metrics** reveals and hides the
  analytical tier, drawer active item unambiguous, footer card and reset
  action sit directly under the nav.
