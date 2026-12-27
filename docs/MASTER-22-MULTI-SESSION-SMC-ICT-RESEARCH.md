# Master 22: liquidity raid, displacement and gap retracement in Tokyo, London and New York

27 December 2026. Branch `feature/python-engine-foundation`. Research only. Every trade here is **simulated** on historical prices.

## Decision: FAIL — NO RELIABLE EDGE

**The full sequence did not beat ordinary entries.** Over 2023 to 2025 it made 438 trades and lost an average of 0.077 R each after costs (R is the amount risked). It was already slightly negative before costs.

| Exness 2023-2025, 2R exit | Trades | Before costs, R | After costs, R | Range after costs | Verdict |
|---|---|---|---|---|---|
| Tokyo | 197 | -0.132 | **-0.195** | -0.388 to +0.003 | Fails |
| London | 103 | +0.170 | **+0.121** | -0.207 to +0.477 | Fails: not repeated elsewhere |
| London-New York overlap | 97 | +0.048 | **+0.019** | -0.238 to +0.284 | Fails: about zero |
| New York (after London closes) | 41 | -0.172 | **-0.233** | -0.482 to +0.040 | Fails, thin sample |
| **All** | **438** | **-0.025** | **-0.077** | **-0.184 to +0.032** | **Fails** |

- **London is the only tempting result, and it does not hold up.** It lost money in 2023, was flat in 2024 and made its gain in 2025. Before costs it was slightly negative in both separate checks: -0.056 R in 2018-2021 and -0.029 R in 2026.
- **No exit rescues it.** All four lose on the combined trades.
- **No period is untouched, so this study could not have proved out-of-sample robustness** even with a good result.
- **Limit of this finding:** it rules out a useful edge in the combined strategy. The samples per session are too small to rule out a modest edge in one session.

## 1. The strategy tested

The rules were committed in [`570c456`](../research/session-smc/PROTOCOL.md) **before any result was calculated**. Only setup counts had been seen. One set of thresholds was tested, and none was changed afterwards.

For a buy (a sell is the mirror image):

| Step | Rule |
|---|---|
| **Context** | M15 swings and session levels, M5 structure, M1 entry. Midpoint prices find setups |
| **Levels** | Previous day's high and low. Previous completed Tokyo, London and New York sessions' highs and lows. The current session's high or low once it has stood for more than an hour. M15 swings up to 24 hours old. Each is usable only once established and until first broken |
| **Raid** | An M5 candle trades below the level, and it or one of the next two closes back above. It is timestamped at that close. A break that has not closed back inside is not a raid |
| **Displacement** | Within 12 M5 candles: an up candle with a body of at least 1.0 ATR (the average true range of the previous 14 M5 candles) |
| **Structure break** | An M5 close above the latest confirmed swing high, within the same 12 candles. Timestamped separately |
| **Fair value gap** | The displacement candle is the middle of three. The first candle's high is below the third candle's low. Usable after the third closes |
| **Retracement** | Price returns to the top of the gap within 120 minutes |
| **M1 confirmation** | The first one-minute candle that closes up **and** above the previous one-minute high. This was the only version tested |
| **Cancelled if** | Price breaks the raid low, or a candle closes below the gap |
| **Entry** | Next minute's open, at the ask plus slippage. None from 15:45 to 18:00 New York |
| **Stop** | 0.1 ATR beyond the raid extreme. At least 1 ATR from entry. Rejected if more than 5 ATR |

| Exit | Rule |
|---|---|
| 1.5R | Fixed target |
| **2R (main, chosen in advance)** | Fixed target |
| Liquidity | Nearest unbroken opposite level at least 1 R away, or 2R if there is none |
| Structure | Leaves after an M5 close through the latest opposite swing |

Every exit keeps the stop, lasts at most 4 hours and is flat by 16:45 New York.

## 2. Sessions

| Category | A setup belongs here if its raid completed when |
|---|---|
| Tokyo | Tokyo (09:00-18:00 Asia/Tokyo) was open and London was not |
| London | London (08:00-17:00 Europe/London) was open and New York was not |
| London-New York | Both were open |
| New York | New York (08:00-17:00 America/New_York) was open and London was not |

- Each candle is converted with the real time-zone rules, so daylight saving is handled, including the weeks when London and New York change on different dates.
- **Each setup is counted once.** The first one or two hours of London, when Tokyo is still open, count as London.
- An unfinished session never supplies its final high or low. At the New York open, London's range so far is used, not its eventual one.

## 3. Data, and what had already been examined

| Data | Dates | Role | Already examined? |
|---|---|---|---|
| Exness, minutes built from ticks | 2023-2024 | Exploratory | **Heavily**, including SMC and ICT rules in Masters 13 and 14 |
| Exness | 2025 | Repeat check | Masters 05, 10R, 11, 16, 17, 18. Not for SMC or ICT rules |
| OANDA minutes | Feb 2018-2021 | Separate check | Master 20 used the minutes, and Master 07 used slower prices. Not for SMC or ICT rules |
| OANDA minutes | 2023-2025 | Second price source, **not independent** | As Exness for the same dates |
| OANDA minutes | 1 Jan-18 Dec 2026 | Separate check | Masters 04G, 04H, 05, 16, 17. Not for SMC or ICT rules |

- **None of these is an untouched holdout.** Minute prices for January to November 2022 are not on disk and were not downloaded.
- Exness and OANDA were never pooled.

## 4. Costs

| Cost | Treatment | Measured or assumed |
|---|---|---|
| Spread | As recorded, on both entry and exit | Recorded. **Exness's archive is indicative and nearly fixed at about $0.12**, so real costs may be higher |
| Slippage | $0.05 an ounce on entries, stops, timed and structure exits. None on targets | **Assumed** |
| 55-point limit | No entry if the spread is above $0.55 | Applied to every main result |

If a minute touched both the stop and the target, the stop counted. That happened to one trade in 1,682.

## 5. Results by session

2R exit, within the 55-point limit. `*` marks fewer than 100 trades. Ranges are 98.75% per session, so that four sessions share one 5% error rate, and 95% combined.

### Exness 2023-2025 (main result)

| | Tokyo | London | Overlap | New York | All |
|---|---|---|---|---|---|
| Valid setups | 203 | 106 | 101 | 63 | 473 |
| Simulated entries | 197 | 103 | 97* | 41* | 438 |
| Long / short | 107 / 90 | 54 / 49 | 51 / 46 | 22 / 19 | 234 / 204 |
| Win rate | 31% | 41% | 40% | 37% | 36% |
| Before costs, R | -0.132 | +0.170 | +0.048 | -0.172 | -0.025 |
| **After costs, R** | **-0.195** | **+0.121** | **+0.019** | **-0.233** | **-0.077** |
| Profit factor | 0.69 | 1.22 | 1.04 | 0.43 | 0.86 |
| Largest fall, R | 47 | 8 | 12 | 10 | 60 |
| Average time held, minutes | 123 | 112 | 154 | 124 | 127 |
| Average spread | $0.12 | $0.12 | $0.12 | $0.12 | $0.12 |
| Assumed slippage, each order | $0.05 | $0.05 | $0.05 | $0.05 | $0.05 |
| Average risk, an ounce | $5.03 | $5.98 | $10.06 | $5.54 | $6.42 |
| Refused by the 55-point limit | 0% | 0% | 0% | 0% | 0% |

Setups that were valid but not entered had a stop above 5 ATR (18) or came too late in the day (17).

### OANDA checks

| | Tokyo | London | Overlap | New York | All |
|---|---|---|---|---|---|
| **2018-2021** entries within the limit | 93* | 62* | 57* | 12* | 224 |
| Refused by the limit | 66% | 62% | 65% | 78% | 66% |
| After costs, R | -0.359 | -0.429 | -0.058 | -0.231 | **-0.295** |
| Limit lifted: trades | 274 | 162 | 164 | 54* | 654 |
| Limit lifted: before / after costs | -0.014 / -0.312 | -0.056 / -0.298 | +0.018 / -0.152 | -0.023 / -0.317 | **-0.017 / -0.269** |
| **2023-2025** entries within the limit | 37* | 19* | 16* | 8* | 80* |
| Refused by the limit | 82% | 82% | 84% | 80% | 82% |
| After costs, R | -0.319 | -0.317 | -0.345 | -0.548 | **-0.347** |
| Limit lifted: before / after costs | -0.048 / -0.249 | +0.166 / -0.003 | +0.027 / -0.077 | -0.262 / -0.457 | **-0.000 / -0.171** |
| **2026** entries within the limit | 5* | 2* | 3* | 1* | 11* |
| Refused by the limit | 91% | 95% | 89% | 94% | 92% |
| After costs, R | +0.440 | -0.619 | +0.283 | -1.004 | +0.073 |
| Limit lifted: before / after costs | +0.085 / +0.016 | -0.029 / -0.108 | +0.055 / +0.005 | -0.171 / -0.257 | **+0.013 / -0.058** |

- **On OANDA the limit refuses most setups:** 66% in 2018-2021, 82% in 2023-2025 and 92% in 2026. The results with the limit lifted are there only to show whether the signal predicts direction.
- The 11 trades within the limit in 2026 are far too few to mean anything.
- On the same 2023-2025 dates, London's +0.121 R on Exness becomes **-0.003 R** on OANDA with the limit lifted. Its gain depends on Exness's very low archived spread.

### By year, after costs, R (trades)

| Year | Tokyo | London | Overlap | New York | All |
|---|---|---|---|---|---|
| Exness 2023 | -0.03 (78) | -0.12 (32) | -0.17 (31) | -0.23 (14) | -0.09 (155) |
| Exness 2024 | -0.29 (59) | +0.01 (30) | -0.05 (37) | -0.17 (13) | -0.15 (139) |
| Exness 2025 | -0.32 (60) | +0.39 (41) | +0.31 (29) | -0.29 (14) | +0.01 (144) |

By month, 13 of 36 Exness months gained. No calendar month gained across all four datasets. OANDA years, calendar months, sides and level types are in [the full tables](../research/session-smc/TABLES.md). With roughly 12 trades a month across all sessions, monthly results per session are not meaningful and are not shown.

## 6. Exits

Same entries, Exness 2023-2025, after costs. Exploratory, except 2R.

| Exit | Tokyo | London | Overlap | New York | All | Combined range (99.7%) |
|---|---|---|---|---|---|---|
| 1.5R | -0.192 | +0.100 | +0.043 | -0.224 | -0.074 | -0.223 to +0.080 |
| **2R (main)** | -0.195 | +0.121 | +0.019 | -0.233 | -0.077 | -0.232 to +0.096 |
| Liquidity | -0.228 | +0.071 | +0.002 | -0.218 | -0.106 | -0.256 to +0.047 |
| Structure | -0.114 | +0.134 | +0.068 | -0.141 | -0.018 | -0.162 to +0.146 |

The structure exit loses least here. On OANDA with the limit lifted it lost 0.271, 0.152 and 0.087 R in the three periods, so this is not a finding. No session-and-exit combination has a range above zero.

## 7. Against the baselines

Setup minus baseline, 2R, after costs, Exness 2023-2025, with 95% ranges. All baselines use the same exits, costs and stop rules.

| | Ordinary entries: same side and time, other days | Raid only, no full sequence | Random entries: same session, side and stop |
|---|---|---|---|
| Tokyo | -0.140 (-0.293 to +0.022) | -0.036 (-0.197 to +0.133) | **-0.177 (-0.327 to -0.023)** |
| London | +0.169 (-0.093 to +0.449) | +0.253 (-0.006 to +0.540) | +0.144 (-0.123 to +0.431) |
| Overlap | +0.057 (-0.146 to +0.271) | +0.140 (-0.076 to +0.368) | +0.080 (-0.121 to +0.289) |
| New York | -0.138 (-0.333 to +0.068) | -0.156 (-0.368 to +0.071) | -0.195 (-0.407 to +0.031) |
| **All** | **-0.023 (-0.132 to +0.086)** | **+0.056 (-0.053 to +0.171)** | **-0.046 (-0.156 to +0.064)** |

- **The combined setup is no better than entering at the same time on another day, or at random.**
- **The largest check agrees.** On 654 OANDA trades from 2018-2021, before costs, the differences are -0.002, -0.005 and -0.012 R.
- **"Better than raids alone" on OANDA is a cost effect.** After costs the setup beats raids alone by 0.285 R in 2018-2021. Before costs that shrinks to -0.005 R. Raids alone simply use smaller stops, so costs take a bigger share.
- **Waiting for the retracement added nothing** on the combined trades: -0.015 R against entering as soon as the setup was ready (-0.100 to +0.070).

## 8. How certain is this?

| | Exness trades | Smallest true average this test would usually detect | Trades needed to confirm +0.12 R |
|---|---|---|---|
| Tokyo | 197 | 0.27 R | about 1,000 |
| London | 103 | 0.45 R | about 1,400 |
| Overlap | 97 | 0.36 R | about 900 |
| New York | 41 | 0.36 R | about 400 |
| All | 438 | 0.15 R | about 700 |

- "Usually" means four times in five. The figures use the observed spread of results. They are approximate.
- London produces about 34 trades a year, so confirming +0.12 R would take **about 40 years** of trades. Without its best five trades, London's average falls to +0.025 R.
- Ranges resample whole trading days, because trades on one day are related.

### Decision marks, fixed in advance

| Mark | Tokyo | London | Overlap | New York | All |
|---|---|---|---|---|---|
| 1. Above zero after costs, whole range | No | No | No | No | No |
| 2. Positive in 2023-24 and in 2025 | No | No (-0.055, +0.386) | No (-0.106, +0.310) | No | No |
| 3. Enough trades | Yes | Yes | No (97) | No | Yes |
| 4. Clearly better than all three baselines | No | No | No | No | No |
| 5. Positive before costs in 2018-2021 and 2026 | No | No | Yes | No | No |

**Why FAIL and not PARTIAL or INCONCLUSIVE:** no session passes the marks. The frozen FAIL rule was met in both of its ways. The combined range tops out at +0.032 R, below the +0.10 R I had set as the smallest useful average. The combined average is also negative after costs in both Exness 2023-2025 and OANDA 2018-2021.

### Supported findings and observations

| Supported | Exploratory only |
|---|---|
| The combined setup does not make a useful profit after costs | London and the overlap did well in 2025 |
| It does not beat ordinary or random entries | The structure exit lost least on Exness |
| OANDA's spreads put most setups outside the 55-point limit | Tokyo did worse than random entries. One comparison of many, and not seen in 2018-2021 or 2026 |

## 9. Limitations

- **One precise version was tested.** Another trader's definition of displacement or confirmation could differ. Trying more versions on these same years would produce a winner by chance.
- **No untouched data exists on disk.** Genuinely new evidence starts on 1 January 2027.
- **One-minute prices** cannot show the order of moves within a minute.
- **"Liquidity" here means a price level.** Nothing in this data shows resting orders, order-book depth or institutional activity.
- **Archived spreads are not broker fills.** News-time fills would probably be worse.
- **Six-position cap:** never reached. At most 3 setups were open at once.

## 10. Checks and reproducibility

| Check | Result |
|---|---|
| Second program written from the protocol | All 1,682 full-setup trades agree on entry, session, level, stop and all four exits |
| Look-ahead: cut the data at six random points | Earlier setups unchanged |
| Buy and sell rules mirror each other | Pass |
| Prices with direction removed (678 trades) | -0.043 R, within noise of zero |
| Artificial edge added on purpose | Detected |

**One error was found and fixed after the first run.** When a structure exit was due at a minute's open, my program counted a stop touched later in that same minute instead. It affected 34 trades in the structure exit only and moved the combined averages by less than 0.005 R. The 2R result and the decision did not change.

The baselines and ranges come from the main program only. The second program covers the full-setup trades.

```
python research/session-smc/count.py       # setup counts only
python -m pytest research/session-smc -q
python research/session-smc/run.py
python research/session-smc/check.py
python research/session-smc/report.py > research/session-smc/TABLES.md
```

Raw prices and trades stay in the ignored `data/` folder. The scripts are standalone research and nothing in the app or engine uses them.

## 11. Recommendation

**Retire this model. Do not implement or activate it**, and do not retune its thresholds or keep only London on these same years. London in 2025 is the kind of result that appears when several sessions and years are compared.

If you want to revisit London, the only honest test is these exact rules on prices from January 2027 onward. At its current pace that is unlikely to give a clear answer for many years, so I don't recommend waiting on it.

## Confirmations

No application code, engine code, risk control, retirement guard or six-position cap was changed. No strategy was implemented or activated. Nothing was deployed. No broker connection or order was made. No paid service was used and no historical data was downloaded.
