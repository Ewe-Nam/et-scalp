# MASTER 13: XAUUSD price action, SMC and ICT research

## Rules, fixed before any real result was seen

Written after counting events and testing the bench on made-up markets, and before any price move or trade result on real data was calculated. Two definitions were loosened on **counts alone**: base zones, and the waiting time in X2 and X7. X6 was redefined for the same reason.

### Data and periods

- **Development:** 2023 and 2024. These years were already used in Masters 05, 06, 08, 10R and 11, so they are **not untouched evidence**.
- **Validation:** 2025, opened only for tests that pass development. Masters 10R and 11 used 2025 for other questions.
- **2026:** not opened.
- **Prices:** Exness bid and ask are the main source, because its spread is inside the 55-point limit. OANDA repeats every test, with and without the limit.

### Shared definitions

- **Trading day:** 17:00 to 17:00 New York. **D:** average range of the last 14 completed days.
- **Average bar:** mean range of the last 20 bars of that timeframe.
- **Swing:** a bar higher (or lower) than the 3 bars either side on H1, or 2 on H4, M15 and M5. It is **known only when the last of those bars closes**.
- **Trend:** the direction of the last close beyond a confirmed swing.
- **Touch:** price first leaves a level or zone by half an average bar, then comes back to its near edge. H1 zones last 14 days, M15 zones one day.
- **Every event is stamped with the minute at which it could first be known.** Entry is the open of that minute.

### Single concepts

Longs are described. Shorts mirror them.

| | Concept | Entry | Stop beyond |
|---|---|---|---|
| **A1** | Swing support and resistance | First touch of an H1 swing low | Quarter of an average bar past the level |
| **A2** | Previous day high and low | First touch in the day, faded | Same |
| **A3** | Previous week high and low | First touch in the week, faded | Same |
| **A4** | Breakout and retest | H1 close 0.1 bar beyond a swing, then a touch from the other side within a day | Same |
| **A5** | Rejection | After an A1 touch, one of the next two M15 bars pierces the level, closes back above it, and has a wick of at least half its range | The wick |
| **A6** | Multiple-touch level | Touch of a level with two or more H1 swings within 0.05 D over 10 days | As A1 |
| **B1** | Continuation base | First touch of a rally-base-rally zone (short: drop-base-drop) | Far edge |
| **B2** | Reversal base | First touch of a drop-base-rally zone (short: rally-base-drop) | Far edge |
| **B3** | Tested zone | Second visit to any base zone | Far edge |
| **C1** | Break of structure, external | H1 close beyond the last swing high in an uptrend | Start of the leg |
| **C2** | Change of character | H1 close beyond the last swing high in a downtrend | Start of the leg |
| **C3** | Internal structure | M15 break of structure in the H1 trend's direction | Start of the leg |
| **C4** | Order block | First touch of the last down candle before an H1 break whose leg is at least 1.5 bars | Far edge |
| **C5** | Breaker block | At a change of character after price had taken out the earlier swing: retest of the last opposite candle at the broken swing | Far edge |
| **C6** | Mitigation block | The same, where the earlier swing had **not** been taken out | Far edge |
| **C7** | Premium and discount | First H1 close in the bottom quarter of the last swing range, at least 0.5 D wide | Range end |
| **C8** | Higher-timeframe bias | H4 trend at 09:00 Tokyo, 08:00 London and 08:30 New York | 0.25 D |
| **D1** | Fair value gap | First touch of an M15 three-candle gap of at least a quarter bar | Far edge |
| **D2** | Inversion gap | First retest, from the other side, of a gap that a candle closed through | Far edge |
| **D3** | Equal highs and lows | Price trades 0.02 D past an A6 level, then an M5 close back inside within 2 hours | The extreme |
| **D4** | Previous week liquidity | The same at the previous week's high or low | The extreme |
| **D5** | Judas swing | Within 90 minutes of 08:00 London or 08:30 New York, price moves 0.15 D one way, then an M5 close crosses back over the opening price within 3 hours | The extreme |
| **D6** | Optimal trade entry | After an H1 break, a 70.5% retracement of the leg | Start of the leg |
| **D7** | Displacement and retracement | Three M15 bars move at least 2.5 bars and close near their extreme, then price retraces half within 8 hours | Start of the move |
| **D8** | 10:00 New York setup | First M5 gap formed from 10:00 to 11:00, touched by 12:00 | Far edge |

A base is 1 to 3 H1 bars with bodies no more than half their range and a total height up to 1.5 bars, followed within 3 bars by a close at least one bar away. "Rally" or "drop" before it means a move of at least half a bar over 3 bars.

### Combinations

The seven suggested in the brief, and no others.

| | Combination | Rule | Main component |
|---|---|---|---|
| **X1** | Zone + change of character | H1 base zone touched, then an M5 change of character within 2 hours | Base zones |
| **X2** | Zone + break of structure | The same with an M15 break of structure within 8 hours | Base zones |
| **X3** | Order block + gap | C4 where an unfilled M15 gap overlaps the block | C4 |
| **X4** | Break, retest, confirmation | A4, then an M5 change of character within 2 hours | A4 |
| **X5** | Zone + sweep + displacement | Base zone touched, the last M15 swing taken out, then an M5 surge away, all within 2 hours | Base zones |
| **X6** | Discount + structure | M15 break in the H1 trend's direction, in the favourable half of the H1 range | M15 breaks with the trend |
| **X7** | Previous day level + confirmation | A2 in London or New York, then an M5 change of character within 4 hours | A2 |

A close beyond the zone's far edge before confirmation cancels the setup.

### Execution

Master 04H conventions: buy at the ask and sell at the bid; 5 points of slippage on entries, stops and time exits, which is an **assumption, not a measurement**; if one minute touches both stop and target, the stop counts; a gap fills at the gap. The **55-point limit is unchanged**. Every stop is held between 0.15 D and 0.5 D.

- **Exit A, judged:** target 2 R, longest hold 4 hours, flat by 16:45 New York. B is a 1 R target. C has no target.
- Entries only in the Tokyo, London and New York sessions, none after 14:45 New York. One position at a time per test.

### Controls

- **C1, ordinary entries:** same side, clock time, stop and exit on up to 40 other days within 60 days.
- **C2, false levels:** the same rule with every level moved by 0.2 or 0.35 D either way. Where moving a level makes no sense: D5 and D8 use other start times, D6 uses other retracement depths, X6 uses the wrong half of the range, and C8 has none.
- **Direction-free markets:** real minutes with each move randomly mirrored, which keeps volatility and removes direction.

### What counts as what

1. **Interesting location:** price reaches 0.15 D in the expected direction before 0.15 D against, more often than at false levels.
2. **Predictive:** the average move over 4 hours beats ordinary entries, with an interval that allows for 32 tests (99.8%). A plain 95% result is reported as a hint only.
3. **Tradable:** passes every mark below.

### Pass marks, 2023 and 2024

1. Profit after costs in each year, and profit factor above 1.
2. At least 100 trades. Fewer means "not enough evidence".
3. Better than ordinary entries (C1), 95% interval.
4. Better than false levels (C2), 95% interval, where they exist.
5. Profit in New York.
6. Still profitable without its best month, and without its best 10 trades.
7. Exits B and C also profitable.
8. Positive before costs on OANDA prices.
9. Combinations: better than the main component, 95% interval.

**2025** opens once, only for tests that pass all of these. There: profit after costs, better than C1, and an interval above zero, shared across the tests opened. At most two candidates are recommended. If none passes, 2025 stays closed.

**For description only, and unable to pass or rescue anything:** first, second and third visits; the four base patterns; zone strength and age; the same zones on H4 and M15; results by session, year, side and H4 trend.

### Checks already done on the bench

| Check | Result |
|---|---|
| Look-ahead: data cut at 24 random moments | About 31,000 events rebuilt, all identical |
| 96 direction-free markets, no costs | All 32 tests average between -0.006 and +0.019 R, each within about two standard errors of zero |
| Can it see an effect? A drift of 0.05, 0.1 and 0.2 D planted after events, 7 tests | Found in 20 of 21 cases. B1 missed the smallest |

### Script fingerprints

The brief keeps the scripts in `data/research-13/`, which Git ignores. SHA-256 at the time of this commit:

| Script | SHA-256 |
|---|---|
| `lib.py` | `0d5d8fb371598c1f7f0e0c843c67d0d788ed628d800773bb8b41d2ce76932b9a` |
| `tests.py` | `0b23b9140f91a390243cb7205a4047e34dd68eaca823f323b49153b668cd5e94` |
| `study.py` | `5543b89d22a46f012eee57d4113555b9e260a204271e0ce7f495768d6adb65bb` |
