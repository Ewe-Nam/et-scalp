# Master 22 protocol: raid, displacement, gap, retracement

Written on 27 December 2026 after counting setups, and **before any price move after a signal or any trade result was calculated**. No threshold was changed because of the counts. Research only.

## Data and what has been seen before

| Set | Dates | Role | Already examined? |
|---|---|---|---|
| **X1** Exness minutes, built from ticks | 2023 and 2024 | Exploratory | Heavily, including SMC and ICT rules in Masters 13 and 14 |
| **X2** Exness minutes | 2025 | Repeat check | Used in Masters 05, 10R, 11, 16, 17 and 18. **Never for SMC or ICT rules** |
| **O1** OANDA minutes | 8 Feb 2018 to Dec 2021 | Separate check | Minute prices used once, in Master 20 (stop orders). Fifteen-minute and daily prices used in Master 07 (multi-day trend). **Never for SMC or ICT rules** |
| **O2** OANDA minutes | 2023 to 2025 | Second price source for the same dates as X1 and X2, **not independent** | As X1 and X2 |
| **O3** OANDA minutes | 1 Jan to 18 Dec 2026 | Separate check | Used in Masters 04G, 04H, 05, 16 and 17, and for costs since. Never for SMC or ICT rules |

**No period is untouched, so nothing here can prove out-of-sample robustness.** 2022 has no minute prices on disk before December. Nothing is downloaded. Exness and OANDA are never pooled.

## Shared definitions

- **Midpoint** candles find setups. **Bid and ask** decide entries, stops, targets and exits.
- **M5 and M15 candles** are built from one-minute candles. A candle is used only after it closes.
- **ATR** is the average true range of the last 14 M5 candles, known before the candle being judged.
- **Swing:** a candle whose high (or low) is beyond the two candles either side. It is known when the second later candle closes.
- **Trading day:** 17:00 to 17:00 New York.

## Sessions

Local clocks, Monday to Friday, with daylight saving: Tokyo 09:00-18:00, London 08:00-17:00, New York 08:00-17:00.

**A setup belongs to the session in which its raid completed** (start time of the candle that closed back inside), and is counted once:

| Condition at that time | Category |
|---|---|
| London and New York both open | London-New York |
| London open, New York closed | London. This includes the hour or two when Tokyo is still open |
| New York open, London closed | New York |
| Only Tokyo open | Tokyo |
| None open | Not studied |

## A. Levels

A level is usable only after it is established, and only until the first M5 candle trades beyond it.

| Level | Established | Expires |
|---|---|---|
| Previous day high and low | At 17:00 New York | At the next 17:00 |
| Previous session high and low, for each of the three sessions | When that session has closed | When the same session next closes |
| Current session high and low so far | Once the extreme has stood for more than 12 M5 candles | When that session closes |
| M15 swing high and low | When confirmed | After 24 hours |

An unfinished session never supplies its eventual high or low.

## Rules for a buy (a sell is the exact mirror)

1. **Raid.** An M5 candle trades below a level. That candle, or one of the next two, closes back above it. The raid is complete at that close. The **raid low** is the lowest price from the first break to that close. Levels raided at the same close count as one raid, labelled by the first kind in the table above.
2. **Swing to break.** The latest confirmed M5 swing high that is above the closing price, at most 60 candles old.
3. **Displacement.** Within the 12 M5 candles after the raid: an up candle whose body is at least **1.0 ATR**.
4. **Gap.** That candle is the middle of a bullish gap: the high of the candle before is below the low of the candle after. The first candle that meets 3 and 4 is used. The three candles must be consecutive.
5. **Structure break.** The first M5 close above the swing high, within the same 12 candles. It is timestamped separately and may come before, on or after the displacement candle.
6. **Ready** when the gap's third candle has closed and structure has broken. The setup is dead if price trades below the raid low, or an M5 candle closes below the gap.
7. **Retracement.** In the next 120 minutes, price trades down to the top of the gap.
8. **Confirmation, the only version tested.** The first one-minute candle, from the touching one onward, that closes up **and** above the previous one-minute high.
9. **Cancelled** if price trades below the raid low, or a one-minute candle closes below the gap, before confirmation. No retracement means no trade.
10. **Entry** at the open of the next minute: ask plus slippage. No entry from 15:45 to 18:00 New York. One gap gives at most one trade.

## Stop

0.1 ATR below the raid low. If that is less than **1 ATR** from the entry midpoint, it is widened to 1 ATR. If it is more than **5 ATR**, the setup is rejected. A buy is stopped by the bid, a sell by the ask. **R** is the distance from the fill to the stop.

## Exits, on the same entries

| Exit | Rule |
|---|---|
| 1.5R | Fixed target |
| **2R, the main exit** | Fixed target. Chosen in advance because Master 13 judged on it |
| Liquidity | Nearest unbroken level on the other side that is at least 1 R away at entry. If there is none, 2R |
| Structure | No target. Leaves at the next minute after an M5 candle closes below the latest confirmed M5 swing low |

Every exit keeps the stop, lasts at most **4 hours**, and is flat by 16:45 New York. If a minute touches both stop and target, the stop counts. A gap past the stop fills at the gap.

## Costs

- **Spread:** as recorded. Exness's archive is indicative and almost fixed.
- **Slippage:** $0.05 an ounce on entries, stops and timed or structure exits. **Assumed.** None on targets.
- **55-point limit:** a setup is refused if the spread at entry is above $0.55. The main result applies it. Results without it are shown beside it, and refusals are counted.
- **Before costs** means midpoint to midpoint for the same trades. Stops still trigger on bid or ask.

## Baselines

Same stop size in ATR, same exits, same rules on hours, costs and the limit. For the liquidity exit, the same target in R.

| | Baseline | How |
|---|---|---|
| **K1** | Ordinary entries | Same side and New York clock time on the 40 nearest other weekdays within 60 days |
| **K2** | Raid only | Every raid in the same session, entered at the next minute. Its own stop, by the same stop rule |
| **K3** | Random | Same month, session category and side. 20 random minutes for each trade |
| K2b, description only | Everything except the retracement | Entered when the setup is ready |

K1 and K3 use days after the trade as well as before. They measure results and never affect a decision.

## Statistics

- Ranges resample whole New York trading days, 10,000 times.
- **Main family:** four session categories at the 2R exit, 98.75% ranges, so they share one 5% error rate. The combined result uses 95%.
- The other exits, years, months, sides and level kinds are **exploratory**. All 16 session-and-exit cells are also shown with 99.7% ranges.
- Fewer than 100 trades is marked as thin.

## Decision, in this order

**A session shows promise** only if all hold at 2R, after costs, within the limit:

1. Exness 2023-2025: average above zero, with its 98.75% range above zero.
2. Positive in X1 and in X2.
3. At least 100 trades and at least 20 a year.
4. Better than K1, K2 and K3, each with a 95% range above zero.
5. Positive before costs in O1 and O3.

| Decision | When |
|---|---|
| **PASS** | The combined result meets 1 to 5 (with its 95% range) and no session is negative |
| **PARTIAL** | At least one session shows promise |
| **FAIL** | Neither, and the combined Exness 95% range tops out below +0.10 R, **or** the combined average after costs is zero or less on Exness and also in O1 |
| **INCONCLUSIVE** | Anything else |

0.10 R is the smallest average I treat as useful, since it is roughly the size of one round trip's cost uncertainty.
