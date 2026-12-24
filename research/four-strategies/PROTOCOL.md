# Four independent strategies: rules fixed before any result

Written 24 December 2026 and committed before any price move after a signal was calculated. Only the **number** of signals had been looked at, and no threshold was changed because of it.
Paper research only. Nothing is implemented, approved or connected to the app.

## 1. What earlier research already covers

| Strategy | Closest earlier tests | New here | Verdict |
|---|---|---|---|
| **A** Momentum acceleration | Master 05 breakout; Master 06 H7 (large 15-minute bar); Master 08 H2 and Master 13 D7 (surges); Master 10R (activity with a move, 30 minutes and longer); Master 16 (steady M5 trend after a pullback) | Change in speed across three successive 3-minute blocks, with a spike test and an already-extended test. No earlier test measured acceleration, and none held for minutes | New enough to test |
| **B** Volatility expansion | Master 05 (quiet range, 15-minute break); Master 06 H3 (daily or overnight range, held for hours) | Quiet judged against the same clock time on the previous 20 days, one-minute expansion, held for minutes, size and direction kept apart | Partly new. The idea has failed twice at longer scales |
| **C** Failed auction | Master 06 H1, H2; Master 08 H1, H3; Master 13 A5, D3, D4, D5 | **The event is not new.** Going beyond a level, failing and reversing has been tested eight times. New: the level is the edge of where price spent its time, not a past high or low, and the holding time is minutes | Tested once, on the new level only. It must beat the same event at shifted, false edges |
| **D** Pullback exhaustion | Master 16 (slowing pullback in an M5 trend, entered on a renewed-momentum bar); Master 13 D6, D7; Master 10R (activity without progress, 30 minutes and longer) | A measured push instead of an M5 average trend; repeated failure to extend while quotes stay busy; entry on the stall itself, not on a strong bar | New enough to test |

Earlier results make every one of these unlikely. That is the starting position.

## 2. Data

| Set | Use | Already examined? |
|---|---|---|
| Exness ticks, 2023 and 2024 | Development | Yes, many times |
| Exness ticks, 2025 | Repeat check | Yes: Masters 05, 10R, 11, 16, movement sizes, adaptive exits. **Not a holdout** |
| OANDA practice minutes, 2023 to 2025 | Separate second source | Yes, same |
| OANDA practice minutes, 1 January to 18 December 2026 | One run of the frozen rules, last | Partly: Masters 04G, 04H, 05 (retired strategies) and 16. These four entries have never been run on it. **Not pristine** |
| Exness ticks, January to October 2022 | Nothing | Never used and not downloaded. It needs the operator's approval, requested only for a PASS or CONDITIONAL result |

No untouched period is available in this study. December 2022 is warm-up. The sources are never mixed.

## 3. Shared definitions

Rules are for a buy; a sell is the exact mirror. Bars are bid and ask midpoints. A decision at T, the close of a one-minute bar, uses only bars complete by T.

- **U**, the usual bar: mean true range of 60 one-minute bars ending 10 minutes before T, so a move cannot inflate its own yardstick.
- **Activity:** quote updates in a minute. It counts quotes, not trades, and gives no buying or selling volume.
- **Hours:** T from 00:00 to 19:30 UTC. Sessions: Asia 00:00 to 07:00, London 07:00 to 12:00, overlap 12:00 to 16:00, New York afternoon 16:00 to 19:30.
- **No entry** if the last 31 minutes are not consecutive, more than 5 of the last 75 are missing, the quote is over 3 seconds old, price has moved more than 2 U since T, or the stop would be more than 6 U away.
- **Spacing:** a strategy's signals are at least 6 minutes apart. With the main exit it holds one position at a time, so it can never add to a loser. With a 30-minute hold at most six can be open.

## 4. Strategies

### A. Momentum acceleration
Hypothesis: rising speed predicts continuation better than speed alone.
- **Setup:** over the last nine minutes in three blocks of three, each block moved further up than the one before; the last block moved at least 1.5 U and at least 1 U more than the first; the middle block was up.
- **Direction is efficient and improving:** net change over 6 minutes is at least 60% of the distance travelled, and higher than in the previous 6.
- **Not a spike:** no single minute made more than half of the 6-minute move.
- **Not already extended:** at the last M5 close before the nine minutes, price was no more than one M5 ATR (12 bars) above its 12-bar average.
- **Activity:** the last 3 minutes average at least 1.25 times usual.
- **Entry:** at T. **Stop:** lowest low of the last 6 minutes. **Invalid:** as in section 5.
- Versions: A1 no activity test. **A2 no acceleration test (speed only), the deciding comparison.** A3 wait one minute and require it to close further up.

### B. Volatility expansion
Hypothesis: movement released from an unusually quiet half hour carries direction.
- **Compression:** the range of the last six completed M5 bars is no more than 0.6 of the median for the same clock time over the previous 20 days that have one (at least 10).
- **Expansion:** a one-minute bar within 5 minutes of that window closes above it, with a true range at least twice the window's mean and a body of at least 60% of its range.
- **Entry:** at T. **Stop:** the expansion bar's low.
- Versions: **B1 not compressed (ratio above 0.6), the deciding comparison.** B2 pullback entry: within 5 minutes a third of the expansion bar is given back, no close falls below its low, then a minute closes up. B3 ratio at most 0.45.
- **Size is reported separately from direction:** range over the next 5, 15 and 30 minutes against the controls.

### C. Failed auction
Hypothesis: price refused beyond the area where it has been trading returns to it.
- **Reference:** the lower edge of the area holding the middle 70% of the last 240 one-minute closes, frozen when the attempt starts.
- **Attempted break:** after ten closes inside, price trades at least 1 U below the edge.
- **Acceptance:** five closes below within the first 11 minutes, counting the first. No trade.
- **Failure and confirmation:** before that, a minute closes up and at least 0.25 U back inside.
- **Entry:** at T. **Stop:** 0.25 U beyond the lowest price of the attempt.
- Versions: **C1 false edges, shifted 25% of the area's width either way, the deciding comparison.** C2 accepted first, then failed within 31 minutes. C3 wait one minute and require it to close further inside.

### D. Pullback exhaustion
Hypothesis: a counter-move that keeps trying and stops getting anywhere hands back to the original push.
- **Push:** three M5 bars gain at least 2.5 M5 ATR (measured before them) and at least 70% of their range. Valid for 30 minutes.
- **Counter-move:** 6 to 20 minutes from the push's highest price, giving back 25% to 62%.
- **Exhaustion:** it was still extending by at least 0.5 U in the three minutes before last, the last three extended it by no more than 0.25 U, and activity in those three is at least its earlier average.
- **Pressure returning:** the last close is in the upper half of those three minutes' range.
- **Entry:** at T. **Stop:** 0.25 U below the counter-move's low. One trade per push extreme.
- Versions: D1 wait up to 60 seconds for the midpoint to pass the last three minutes' high (Exness only). **D2 no exhaustion test, only the retracement, the deciding comparison.** D3 no activity test.

The unlettered version is the primary, whatever the others show. No other version will be run.

## 5. Execution and exits

| Item | Rule | Measured or assumed |
|---|---|---|
| Spread | Buy at the ask, sell at the bid, from each source | Recorded quotes. Exness's archive is indicative and nearly fixed; neither source is a record of fills |
| Entry delay | Quote in force 1 second after T | Assumed |
| Slippage | $0.05 an ounce on entry, stop and timed exit | Assumed |
| Stop | At least 2 U from the exit-side quote. Filled at the worse of the level and the quote that triggered it, plus slippage | Assumed |
| Requotes | Not in the data. Only stale quotes and chased prices are refused, and counted | Not measurable |
| OANDA minutes | Enter at the next minute's open; the worst price of a minute comes before the best | Assumed order |

Stress: delay 3 s and 5 s; slippage $0, $0.10 and $0.20; stops seen only every 3 seconds.

R is the distance from fill to stop. Exits, all with the stop and a 30-minute limit:

| Exit | Rule |
|---|---|
| **F300, main** | 5 minutes, as in Master 16 |
| F30, F60, F120 | Short holds (F30 on ticks only) |
| F600, F900, F1800 | Longer holds |
| INV | Directional invalidation: first minute close with the trade at -0.5 R or worse |
| MOM | Momentum deterioration: two minutes in a row close against the trade and the last 5 minutes are net against it |
| TRAIL | Once 1 R ahead, the stop follows 1 R behind the best price. It never loosens |

Flexible holding counts as an improvement only if it beats F300 on the same trades (95% interval above zero) in development **and** 2025, **and** by more than it does on the K1 controls. The main exit does not change.

## 6. Controls

- **K1 matched random:** 3 random minutes, same month, UTC hour, side and volatility band (14-minute range over U: below 0.8, 1.25, 1.8, above).
- **K2 same time, same direction:** 3 other days in the same month, same clock minute and side.
- **Deciding comparison:** A2, B1, C1, D2 as above. The strategy's own idea must add something.

K1 and K2 use a stop the same number of U away, and the same fills and exits. Both draw from the whole month, including days after the trade. They measure results and never feed a decision.

## 7. Measures

Net and gross R (gross is midpoint to midpoint), win rate, profit factor, largest fall in cumulative R, move in U at 1, 2, 5, 10, 15 and 30 minutes, by year, session and side. Intervals resample whole days 4,000 times: 95%, and **98.75% for the four main results**, sharing 5% between them. Sixteen versions and ten exits are shown, so some will look good by chance.

## 8. Decision, on the primary version and F300

- **PASS:** net R above zero with a 98.75% interval above zero in development; above zero with a 95% interval above zero in 2025 and in OANDA 2026; better than K1, K2 and the deciding comparison (95%) in development.
- **CONDITIONAL:** net R above zero in development and 2025 on Exness, and better than K1 and K2 (95%) in development with the same sign in 2025.
- **INCONCLUSIVE:** neither, and the data cannot rule out a useful edge: under 300 development trades, or the 95% interval of net R in development reaches above +0.10 R.
- **FAIL:** anything else.
