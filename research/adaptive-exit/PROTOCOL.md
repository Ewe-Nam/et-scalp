# Adaptive exits: rules fixed before any result

Written 23 December 2026, before any trade was simulated. Committed first so that git shows the order.
Rules are for a buy. Sells are the exact mirror. Paper research only.

**Amended before any result:** the stop was first measured from the fill. With a wide spread it could then sit above the bid and be hit at once, so it is now measured from the bid.

## Data

| Set | Use | Status |
|---|---|---|
| Exness ticks 2023 and 2024 | Development | Already used many times |
| Exness ticks 2025 | Repeat check | Already examined. **Not unseen** |
| OANDA practice, 153 sampled days 2023 to 2025, five-second bid and ask | Separate second source | Already examined |
| Exness ticks January to October 2022 | One final test | Untouched. Opened only if the gate below is met |
| 2026 | Not used | Seen by earlier work |

Exness and OANDA are never mixed. December 2022 is warm-up only.

## Entry, one sample shared by every exit

Bars are built from midpoints. A decision at time T uses only bars that closed at or before T.

1. T is the close of a one-minute bar, from 07:00 up to 19:30 UTC.
2. **M5 direction is up:** the desk's own `trendOf` rule. The last completed five-minute close is above the 20-bar average, and that average is rising.
3. **Pullback:** the bar before the last one closed down, and price had dropped at least 0.5 ATR from the high of the previous 10 bars to the lowest low of the last 6. ATR is 14 one-minute bars.
4. **Resumption:** the last bar closed up, and above the high of the bar before it.
5. **Tick confirmation:** within 30 seconds, the midpoint trades above the last bar's high.
6. **Fill:** the ask in force 1 second after confirmation, plus $0.05 assumed slippage. No trade if that quote is over 3 seconds old.
7. **Stop:** the lower of the pullback low and 1 ATR below the **bid** at the fill. No trade if it is over 4 ATR below that bid. The distance from the fill to the stop is 1 R.

On OANDA, step 5 uses five-second bars and the fill is the close of the confirming bar.

## Terms

| Term | Definition |
|---|---|
| Direction valid | M5 rule still says up |
| Direction weak | M5 rule says neither, or momentum has deteriorated. **Weak alone never closes an adaptive trade** |
| Confirmed invalidation | M5 rule is not up on two completed five-minute bars in a row |
| Confirmed reversal | M5 rule says down on a completed five-minute bar |
| Momentum deterioration | The last two one-minute bars both closed down, and the last close is below the close five bars earlier |
| Meaningful progress | The best executable gain is at least 0.25 R above what it was five minutes ago. Not judged in the first five minutes |
| Trailing stop | Starts once the best gain reaches 1 R. Sits 1 R behind the best price. Only ever tightens |
| Maximum holding time | 30 minutes. 5, 15 and 60 minutes are also reported (60 on Exness only) |

## Exits compared

All keep the same protective stop from entry to exit.

| Code | Exit |
|---|---|
| F5 to F300 | Fixed 5, 10, 15, 30, 60, 120 and 300 seconds |
| T1, T2 | Target at 1 R or 2 R, or the maximum time |
| M1 | First momentum deterioration, or the maximum time |
| M5 | First completed five-minute bar where direction is not up, or the maximum time |
| AD | Adaptive: confirmed invalidation, confirmed reversal, or deterioration without meaningful progress, or the maximum time |
| AT | AD plus the trailing stop |

**Control:** each of M1, M5 and AD is repeated with its holding times shuffled between trades in the same month. If the shuffled version does as well, the gain comes from holding longer, not from reading the market.

## Fills

- Market exits use the quote in force 1 second after the decision, or the next quote if that one is over 3 seconds old, less $0.05.
- Stops trigger on the bid and fill at the worse of the stop and that quote, less $0.05. Targets fill at the target with no slippage.
- OANDA bars assume the bad extreme came before the good one.
- **Slippage is assumed.** Spread is recorded: indicative for Exness, practice for OANDA.
- **Desk-speed check:** the same exits with price seen only every 3 and every 8 seconds.

## Scoring

- Primary: average net R per trade. Intervals resample whole days.
- Improvement is the paired difference from F300 on the same entries. Four exits are compared (M1, M5, AD, AT), so intervals are 98.75%.
- **Closed too early:** a net winner where price, within 10 minutes of the exit and before returning to the entry fill, went at least 0.5 R further. This looks ahead for scoring only.
- **Reversed into a loss:** a trade whose open gain reached 0.5 R but closed at a net loss, as a share of trades that reached it.
- **Giveback:** best open gain minus the gain at exit.
- **Cost share:** spread and slippage divided by the total of winning midpoint moves.

## Six-position portfolio

Signals are taken in time order. At most six positions are open across the whole desk. Each risks 1 R. A new trade is refused if six are open, or if any open position in the same direction is losing, which enforces no averaging down. Results with only the cap are shown beside it. Equity is marked every minute.

## Gate for opening 2022

All must hold for one exit at the 30-minute maximum:

1. Average net R above zero in 2023 and in 2024 on Exness.
2. Improvement over F300 with an interval above zero.
3. Better than its shuffled control, with an interval above zero. For AT, the AD control applies.
4. Average net R above zero in 2025.

If none passes, 2022 stays closed. A GO also needs a pass on 2022 and a result above zero on OANDA.
