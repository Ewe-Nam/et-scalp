# Master 25 protocol: three strategies from one video

Written on 27 December 2026 after counting setups, and **before any price move after a signal or any trade result was calculated**. Research only.

Video: "3 Best NAKED PRICE ACTION Trading Strategies (That Actually Work)", Smart Risk, `I5wKnlz1jJY`. The transcript and chart frames were read.

**One threshold was changed because of counts, before results.** A key level first needed three daily swings. That gave 65 Strategy C trades on Exness, so it became two ("multiple times" in the video), with a stop limit of 8 ATR instead of 5 for all C versions. That gives 75.

## Data and what has been seen before

| Set | Dates | Role | Already examined? |
|---|---|---|---|
| **X1** Exness minutes, from ticks | 2023-2024 | Development | Heavily, in many studies |
| **X2** Exness minutes | 2025 | Validation | Masters 05, 10R, 11, 16-18, 22, 23. Never for these rules |
| **O1** OANDA minutes | 8 Feb 2018 - Dec 2021 | Separate check | Masters 20, 22. Never for these rules |
| **O2** OANDA minutes | 2023-2025 | Second source, same dates, **not independent** | As X1, X2 |
| **O3** OANDA minutes | 1 Jan - 18 Dec 2026 | Separate check | Masters 04G, 04H, 05, 16, 17, 22. Never for these rules |

**No untouched holdout exists on disk.** Exness and OANDA are never pooled. Nothing is downloaded.

## Shared definitions

- **Midpoint** candles find setups. **Bid and ask** decide fills, stops and targets. A candle is used only once closed. Trading day: 17:00 to 17:00 New York.
- **Swing:** a candle whose high (or low) is beyond the two either side. Known when the second later candle closes.
- **ATR:** average true range of 14 candles on the setup's timeframe.
- Rules are for a buy; a sell is the exact mirror.
- **Double top (bottom):** two swing highs (lows) 5 to 60 candles apart, within **0.5 ATR** of each other, nothing beyond them in between, and at least **1 ATR** of movement away between them. Known when the second swing is.
- **Entries** none from 15:45 to 18:00 New York or outside all sessions. One trade per minute and side.

## A. Double top, breakout, retest, engulfing. Primary: M5, trend on M15

1. **Trend:** the last two known M15 swing highs rise and the last two swing lows rise, at the breakout close.
2. **Structure:** a double top. Price may fall below its trough before breaking out, as on the video's chart.
3. **Breakout:** first M5 close above the higher top, within 36 candles of the structure being known.
4. **Breakout move:** candles from there while each close is higher than the last. It ends at the first that is not. It must finish with at least two up candles in a row and hold a **strong candle**: up body of at least 1 ATR, closing above the tops.
5. **Strongest candle:** the largest up body among the strong ones. **Its close is the retest level.** It is chosen only after the move has ended.
6. **Retest and engulfing:** within 36 candles, an up candle whose body engulfs the previous down candle's body (0.05 ATR allowance at the open), with either candle's low within 0.25 ATR above the level or below it.
7. **Dead** if a candle first closes more than 1 ATR below the tops.
8. **Entry:** next minute's open. **Stop:** 0.1 ATR below the engulfing candle's low, at least 1 ATR from entry, refused above 5 ATR.

*The video's words and drawing differ.* It says to draw the line at the close of the highest candle in the breakout move, but draws it at the double top's own closes. The brief's wording is primary. **A chart line** tests the drawing: the highest close at the two tops.

## B. Fibonacci 0.786. Primary: M15

1. **Impulse:** ends at swing high B. It starts at A, the lowest low since the latest earlier swing high that was followed by a pullback of at least 1 ATR.
2. **Trend:** B is above that earlier swing high, and A is above the low before it, found the same way.
3. **Impulsive:** at least **3 ATR**, at most 30 candles, and net close-to-close progress at least half the distance travelled.
4. **Order:** a buy limit at B - 0.786 (B - A), live once B is known, for 24 candles. Not placed if the level was already touched. Cancelled if price passes B first or at 15:45 New York.
5. **Fill:** when the ask reaches the level, at the level. No candle confirmation, as in the video. A minute that also reaches the stop is a loss. No target can be hit in the fill minute.
6. **Stop:** 0.1 ATR below A, never widened. **Target:** B.

## C. Key level reversal. Primary: M5

1. **Levels, set once a day at 17:00 New York:** daily swing highs and lows of the last 250 days, plus weekly swings. A level needs at least two daily swings within a quarter of the daily ATR, at least one high and one low (support **and** resistance), the latest within 60 days. Most-touched first, and never overlapping.
2. **Refined:** centre moved to the median H4 swing inside it over 90 days, if any. Half-width: one H1 ATR, or the quarter daily ATR if smaller.
3. **Arrival:** an M5 candle reaches the zone after two hours clear of it, without closing beyond it.
4. **Pattern:** within 4 hours, a double bottom whose first low is in the zone. The second may undershoot the zone by half its half-width. Dead if a candle closes beyond the zone.
5. **Confirmation:** within four candles of the second low being known, an up candle closing above that low candle's high, with neither low broken.
6. **Entry:** next minute's open. **Stop:** 0.1 ATR beyond the lower low, at least 1 ATR, refused above 8 ATR.

Levels need 60 days of history from the same source, so C starts later than A and B.

## Exits, same entries

| Exit | Rule |
|---|---|
| 1.5R, 2R | Fixed |
| level | A, C: nearest unbroken opposing level at least 1 R away (Master 22's levels), else 2R. B: the previous swing, B |
| trail | No target. Leaves after a candle closes beyond the latest opposite swing |

**Main exit, chosen now: 2R for A and C. The previous swing for B, as the video says.** Every exit keeps the stop and is flat by 16:45 New York. There is no other time limit. Stop and target in one minute counts as the stop. A gap fills at the gap.

## Versions

Primary: **A, B, C**. Alternatives, descriptive only: A chart line, A M15, B M5, C neckline (enter on the close beyond the middle swing), C M15. No others will be run.

## Controls, with the same stop rule and exits

| | A | B | C |
|---|---|---|---|
| Simpler version | **Ordinary retest:** one swing high, no engulfing | **Ordinary pullback:** first up close above the previous high, same impulse and stop | **Level only:** enter on arrival, stop beyond the zone |
| One part removed | No engulfing; single top | Other depths on the same impulse: 0.5, 0.7, 0.87 | **Single top** in the zone |
| **False levels** | - | - | Every zone moved half to one daily ATR, 20 draws |
| **Ordinary** | Same side and clock time, the 40 nearest other weekdays within 60 days, same stop in ATR and target in R | same | same |
| **Random** | 20 random minutes, same month, sessions and side | same | same |

## Costs

- Spread as recorded. Commission: none on the archived account type. **R** is the distance from the entry quote to the stop.
- **Slippage, assumed:** none; **$0.05 an order (main)**; $0.25 an order (severe). Charged on every entry, including B's limit, because the desk cannot rest an order at a broker. Not charged on targets.
- **55-point limit:** the main result refuses entries with a spread above $0.55. OANDA checks are shown before costs, without it, because it refuses most of them.
- **Before costs:** midpoint to midpoint for the same trades.

## Statistics

Ranges resample whole New York trading days 10,000 times. **Main family: A, B and C at their main exits, 98.33% ranges.** Differences use 95%. Sessions, years, other exits and versions are exploratory. Sessions are the brief's full windows, so London and New York both contain the overlap.

## Verdict, in this order

**PASS** needs all of:

1. Exness 2023-2025 average above zero after costs, with its 98.33% range above zero.
2. Positive in X1 and in X2.
3. At least 100 trades and 20 a year.
4. Better than ordinary, random, and the simpler version, each with a 95% range above zero.
5. Positive before costs in O1 and O3.

| Otherwise | When |
|---|---|
| **NOT TESTABLE** | Fewer than 30 Exness trades |
| **FAIL** | The Exness 95% range tops out below +0.10 R, **or** the average after costs is zero or less on Exness and also in O1 |
| **INCONCLUSIVE** | Anything else |
