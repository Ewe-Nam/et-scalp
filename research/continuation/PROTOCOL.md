# M5/M1 directional continuation: rules fixed before any result

Written 23 December 2026 and committed before any signal was counted or scored.
Rules are for a buy. Sells are the exact mirror. Paper research only, with nothing implemented in the app.

## What is already known

The adaptive-exit study tested a close relative of this entry on 23,600 trades (same trend rule, a looser pullback, no loss-of-momentum test). It averaged about zero before costs. This study adds a clearer M5 bias, a bounded pullback, an explicit loss-of-momentum test and three baselines. **It starts from a sceptical position, and 2023 to 2025 are not unseen.**

## Data

| Set | Use | Already examined? |
|---|---|---|
| Exness ticks, 2023 and 2024 | Development | Yes, many times |
| Exness ticks, 2025 | Repeat check | Yes: Masters 05 (as OANDA), 10R, 11, movement sizes, adaptive exits |
| OANDA practice minutes, 2023 to 2025 | Separate second source | Yes, same reports and more |
| OANDA practice minutes, 1 January to 18 December 2026 | **One run of the frozen rules, after everything above is finished** | Partly. Masters 04G, 04H and 05 ran the three retired strategies on it and published results. One was an M5 "momentum pullback". This entry has never been run on it |
| Exness ticks, January to October 2022 | Final test | No intraday test has used it. **Not downloaded. Needs the operator's approval, and is only requested if the gate below is met** |

Exness and OANDA are never mixed. December 2022 is warm-up only. No setting changes after the first result.

## Signal

Bars are midpoints. A decision at T, the close of a one-minute bar, uses only bars complete at or before T. ATR is the 14-bar mean true range, of M1 bars unless stated.

| Part | Definition |
|---|---|
| **M5 bias up** | On the last completed M5 bar: close above its 20-bar average; that average higher than one bar earlier; and efficiency at least 0.30. Efficiency is the net change over 12 M5 bars divided by the sum of the absolute bar-to-bar changes, and must point up |
| **No bias** | Neither up nor down holds. No trade |
| **M1 pullback** | H is the highest high of the 15 bars before the trigger bar (the latest, if tied). The pullback is the bars after H and before the trigger bar: 2 to 8 of them. Its depth, from H to its lowest low, is 0.5 to 3.0 ATR |
| **Pullback completed** | It has lost momentum: the last pullback bar's fall (close to close) is no more than half of the largest one-minute fall in the pullback |
| **Renewed momentum** | The trigger bar closes up, above the previous bar's high, with a body of at least 0.25 ATR |
| **Tick confirmation** | Within 30 seconds after T the midpoint trades above the trigger bar's high. Exness only |
| **Entry** | The quote in force 1 second after confirmation. Buy at the ask plus slippage |

**Rejected or invalid,** counted by reason: no M5 bias; bias opposite to the M1 setup; no confirmation in 30 seconds; the fill quote is over 3 seconds old; the fill midpoint is more than 1 ATR beyond the trigger high (chased); the 21 bars up to T are not consecutive minutes; T is outside 07:00 to 19:30 UTC. Only the first signal from each H and direction is used.

**OANDA has no ticks on disk for the full period,** so its version skips confirmation and enters at the first quote of the next minute bar. The same version is run on Exness, to link the two.

## Variations: five, each changing one thing

| Code | Change |
|---|---|
| P | The primary rules above |
| V1 | No efficiency test on M5 |
| V2 | Efficiency at least 0.50 |
| V3 | Pullback at least 1.0 ATR deep |
| V4 | No loss-of-momentum test |
| V5 | No tick confirmation: enter 1 second after T |

P stays the primary whatever the others show. No other variation will be run.

## Baselines

| Code | Entry |
|---|---|
| B1 random | For each P entry, 5 random minute closes in the same month and UTC hour, same direction |
| B2 M5 only | Every completed M5 bar with bias, in its direction, no M1 condition |
| B3 M1 only | The same M1 pullback, completion, momentum and confirmation, where M5 has no bias or the opposite one |

B1 and B2 enter 1 second after T. All use the same fill rules.

## Scoring

- **Primary measure:** midpoint movement in the signal's direction from the entry quote to 5 minutes later, in M1 ATR units and in dollars an ounce. Also 1, 2, 10, 15 and 30 minutes.
- **Directional accuracy:** share of non-zero moves in the signal's direction.
- **Favourable and adverse movement:** the best and worst midpoint within the 5 and 30 minutes.
- **After costs:** ask in and bid out (reversed for sells), less $0.05 assumed slippage each way. Slippage of $0 and $0.10 is also shown. No stop, target or other exit is used.
- **Delay:** the same signals filled 3 and 5 seconds after confirmation.
- **Missed signals:** what unconfirmed setups did next, measured from the end of the 30 seconds.
- **Intervals:** 95%, resampling whole days 4,000 times. For six versions side by side, 99.2%.
- **Sessions (UTC):** London 07:00 to 12:00, overlap 12:00 to 16:00, New York afternoon 16:00 to 19:30.
- **Volatility:** M1 ATR divided by its own median over the previous 28,000 minute bars, known at entry. Low is below 0.8, high above 1.25.
- **Entries whose exit falls in a gap** (no quote within 60 seconds of the exit time) are dropped and counted.

## Six-position portfolio, secondary

P only, one ounce each, held 5 and 30 minutes, at most six open at once. Signals beyond six are refused and counted.

## Decision

**GO** needs all of:

1. P's 5-minute movement beats B1, B2 and B3, intervals above zero, in development and in 2025.
2. P is above zero after costs, interval above zero, in development and in 2025.
3. OANDA is above zero after costs in 2023 to 2025 and in 2026.
4. The untouched 2022 period is above zero after costs.

**CONDITIONAL** needs the baseline test in item 1 in development, the same sign in 2025, and an average above zero after costs on Exness in both. Only then will approval be requested to open 2022.

**NO-GO** is anything else.
