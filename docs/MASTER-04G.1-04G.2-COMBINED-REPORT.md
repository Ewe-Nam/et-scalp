# MASTER 04G.1 and 04G.2: combined report

Paper parameters, historical evaluation, Tokyo default and news calendar.
22 December 2026. Paper trading only. All results below are simulated.

## Conclusion

- **Over four years of gold prices, all three strategies lost money after the
  bid-ask spread**, at every sensitivity, in both sessions tested. The average
  loss was 0.09 to 0.20 of the amount risked per trade.
- **Before the spread they were close to break-even.** Breakout in Tokyo hours
  did best, at 0.029 of the amount risked at sensitivity 5. The spread cost
  about six times that.
- **The desk's 55-point spread limit now refuses most gold entries.** The
  median spread in Tokyo hours this quarter is 74 points.
- **Tokyo is the default session** for new strategy profiles. Saved profiles
  and assignments keep their sessions.
- **News protection is enforced on both entry paths, but has no live
  calendar.** FXStreet access needs keys from its sales team, which this project does
  not have. Until then an account with news blackout on takes no new entries.
- **This does not support live trading.** Nothing was deployed and no desk was
  started.

## Decisions for you

1. **FXStreet access.** Do you want to buy it? FXStreet's sales team issues the
   keys. Its public documentation gives no price or licence terms.
2. **News policy.** Do you approve the proposed windows and events, or want
   others? See "News policy" below. Nobody has validated them.
3. **Strategies.** I recommend not running these for results as they stand.
   A paper run would still test the plumbing.

## Commits

| | SHA |
|---|---|
| Start of 04G.1 | `b694a57efffa6b4d22c2679842c116b6722f8ce9` |
| 04G.1 code, and start of 04G.2 | `a2567ad39240dbdcb3d894dd4a4ff551bc2c6835` |
| 04G.2 code | `59619d8ce8e76ee8a671d2a873faebd166655dd0` |
| This report | the commit after it, on `feature/python-engine-foundation` |
| `main`, unchanged | `9c10f729666a0f50688585b1b0dafae23582196d` |

# Part 1: 04G.1

## Active parameters

`approved-paper-1` is active, for paper evaluation only. Every decision and
journal record carries that name.

| Rule | Values (sensitivity 1 to 10) |
|---|---|
| Momentum pullback | 20-bar leg of 4 to 2 ATR; retracement from 20% to at most 38.2% to 61.8% |
| Mean reversion | 2.5 to 1.5 standard deviations from a 20-bar average |
| Breakout | 20-bar range; break of 2.0 to 1.2 ATR; retest within 5 bars and 0.25 ATR |
| Shared | 14-bar ATR; volatility ratio 0.5 to 2.0; trend average of 20 bars |

The exact rules are in [STRATEGY-RULES.md](STRATEGY-RULES.md). No value was
changed because of a result.

## Data

| | |
|---|---|
| Source | OANDA v20 API, practice environment, XAU_USD, bid, mid and ask |
| Signals | 5-minute bars, 287,322 rows, from 1 December 2022 to 18 December 2026 |
| Fills | 1-minute bars, 1,431,763 rows, same dates |
| Evaluated | 1 January 2023 to 18 December 2026, 1,024 trading days |

The files are not in the repository. `scripts/fetch-history.mjs` downloads
them again. SHA-256: 5m `d2519593686675d1e54d1d9bdb56b2b2e2ee8b04384d06b20a309a35fe26cb16`,
1m `4ba67613b66fca3fb9fed1e4507b4d01ff50eca651164d0adfb1f238dbcf9d99`.

Quality checks:

- All 287,322 five-minute bars rebuilt from the one-minute bars were identical.
- No bar was incomplete, and no bar was excluded.
- There are 1,055 gaps in the 5-minute file; 1,044 are long closures such as
  weekends. Gaps were not filled. A signal across a fresh gap is refused.
- No price jumped more than 0.5% from one minute to the next in session.
- One provider, one instrument. Another broker's prices would differ.

## Method

The replay runs the desk's own entry and position code. It has no second copy
of the strategies.

- **Entry:** at the open of the first 1-minute bar after the signal bar closes.
  Never at the signal bar's close.
- **Prices:** buys at the ask, sells at the bid. A price that gaps through a
  stop fills at the gap.
- **Within a minute:** the worse extreme is assumed to come first.
- **Configuration:** both directions, 5-minute bars, trend and volatility
  filters on, 240-second cooldown, news blackout **off**.
- **Account:** simulated 10,000 USD, shipped risk rules, 45-pip stop on gold,
  two orders per setup, 45-minute holding limit.
- **Equity:** held at 10,000 USD for each trade's sizing, with the daily-loss,
  drawdown and losing-run stops off, so that every period is measured in full.
  "The desk as shipped" below turns them on.

**Costs.** The recorded spread is included. Commission, overnight financing and
slippage are not, so real costs would be higher. "Before costs" means the paper
desk's own convention: mid prices, and stops filled exactly at their level.
**The running paper desk therefore flatters its results by about the
difference between those two columns.**

**Periods**, fixed before the first run:

| Period | Dates |
|---|---|
| Development | 2023 and 2024 |
| Validation | 2025 |
| Holdout | 1 January to 18 December 2026 |

Nothing was fitted on any of them. The Tokyo runs came after the London/New
York results were seen, but changed only the session. The holdout has now been
viewed and cannot serve as an unseen test again.

### How to read the tables

- **Trade:** one setup, with both its orders and all partial closes.
- **R:** result divided by the amount the first stop put at risk.
- **[95%]:** range for the average R. It treats trades as independent, so the
  true range is wider.
- **Profit factor:** winning USD divided by losing USD. Below 1 is a loss.
- **Max drawdown:** largest fall in the running total, USD. With sizing fixed,
  it can exceed the account; read it as scale, not as a possible outcome.
- **\***: fewer than 100 trades, too few to conclude from.

## The spread limit

Gold more than doubled in price and its spread widened with it. The limit of 55
points did not move.

| Quarter | Mean price | Median spread, London and New York | Minutes within limit | Median spread, Tokyo | Minutes within limit |
|---|---|---|---|---|---|
| 2023 Q1 | 1890 | 53 | 93.1% | 53 | 87.3% |
| 2023 Q4 | 1976 | 59 | 7.0% | 59 | 4.4% |
| 2024 Q4 | 2663 | 69 | 1.0% | 70 | 1.5% |
| 2025 Q4 | 4152 | 101 | 0.0% | 107 | 0.0% |
| 2026 Q1 | 4882 | 115 | 0.2% | 122 | 0.2% |
| 2026 Q3 | 4263 | 82 | 1.3% | 85 | 1.4% |
| 2026 Q4 | 3912 | 71 | 20.4% | 74 | 18.5% |

Mean price is for Tokyo hours. With the limit on, about 80% of trades fall in 2023. So
each session has two sets of results: **limit on**, as the desk runs, and
**limit lifted**, in the replay only, to measure the rules across all four
years.

A 74-point spread is 7.4 pips against a 45-pip stop: about 0.16 R paid on every
trade. That is most of the loss in the tables.

## Results: Tokyo, the new default

Sensitivity 5. **Limit lifted:**

| Strategy | Period | Trades | Win rate | Profit factor | Net USD | USD per trade | R per trade [95%] | Avg win / loss | Max drawdown | Losing run | Trades per day |
|---|---|---|---|---|---|---|---|---|---|---|---|
| momentum-pullback | development | 2547 | 39.1% | 0.47 | -35898 | -14.09 | -0.142 [-0.161, -0.124] | 32.4 / -44.0 | 36107 | 17 | 4.94 |
| momentum-pullback | validation | 1230 | 52.8% | 0.58 | -19958 | -16.23 | -0.164 [-0.203, -0.124] | 42.9 / -82.4 | 20112 | 11 | 4.77 |
| momentum-pullback | holdout | 1287 | 52.8% | 0.53 | -28299 | -21.99 | -0.222 [-0.264, -0.180] | 46.6 / -98.6 | 28641 | 10 | 5.15 |
| momentum-pullback | all | 5064 | 45.9% | 0.52 | -84154 | -16.62 | -0.168 [-0.185, -0.151] | 39.5 / -64.2 | 84497 | 17 | 4.95 |
| mean-reversion | development | 839 | 39.3% | 0.43 | -13429 | -16.01 | -0.162 [-0.196, -0.128] | 30.6 / -46.2 | 13749 | 16 | 1.63 |
| mean-reversion | validation | 418 | 50.7% | 0.49 | -9297 | -22.24 | -0.225 [-0.294, -0.155] | 42.5 / -88.9 | 9644 | 7 | 1.62 |
| mean-reversion | holdout | 363 | 57.9% | 0.69 | -4654 | -12.82 | -0.129 [-0.210, -0.049] | 48.6 / -97.8 | 4714 | 4 | 1.45 |
| mean-reversion | all | 1620 | 46.4% | 0.52 | -27380 | -16.90 | -0.171 [-0.202, -0.140] | 39.0 / -65.4 | 27617 | 16 | 1.58 |
| breakout | development | 2216 | 44.2% | 0.57 | -26987 | -12.18 | -0.123 [-0.146, -0.100] | 36.1 / -50.5 | 27723 | 19 | 4.29 |
| breakout | validation | 953 | 53.6% | 0.58 | -15563 | -16.33 | -0.165 [-0.210, -0.120] | 42.5 / -84.6 | 16361 | 16 | 3.69 |
| breakout | holdout | 936 | 54.3% | 0.60 | -16940 | -18.10 | -0.183 [-0.234, -0.132] | 50.1 / -99.0 | 17263 | 15 | 3.74 |
| breakout | all | 4105 | 48.7% | 0.58 | -59490 | -14.49 | -0.146 [-0.166, -0.126] | 41.3 / -67.5 | 60526 | 19 | 4.01 |

**Limit on, as the desk runs:**

| Strategy | Period | Trades | Win rate | Profit factor | Net USD | USD per trade | R per trade [95%] | Avg win / loss | Max drawdown | Losing run | Trades per day |
|---|---|---|---|---|---|---|---|---|---|---|---|
| momentum-pullback | development | 982 | 35.8% | 0.43 | -14064 | -14.32 | -0.145 [-0.172, -0.117] | 29.6 / -38.9 | 14185 | 16 | 1.90 |
| momentum-pullback | validation | 12 * | 66.7% | 1.33 | 108 | 9.00 | 0.091 [-0.333, 0.515] | 54.7 / -82.3 | 153 | 2 | 0.05 |
| momentum-pullback | holdout | 125 | 56.0% | 0.55 | -2442 | -19.54 | -0.197 [-0.330, -0.065] | 42.9 / -99.0 | 2676 | 4 | 0.50 |
| momentum-pullback | all | 1119 | 38.4% | 0.46 | -16398 | -14.65 | -0.148 [-0.177, -0.119] | 32.2 / -44.0 | 16700 | 16 | 1.09 |
| mean-reversion | development | 342 | 38.6% | 0.44 | -4902 | -14.33 | -0.145 [-0.194, -0.096] | 29.3 / -41.8 | 5083 | 9 | 0.66 |
| mean-reversion | validation | 6 * | 50.0% | 0.73 | -59 | -9.82 | -0.099 [-0.738, 0.540] | 52.7 / -72.3 | 141 | 1 | 0.02 |
| mean-reversion | holdout | 31 * | 48.4% | 0.34 | -1041 | -33.59 | -0.339 [-0.597, -0.082] | 36.2 / -99.0 | 1046 | 7 | 0.12 |
| mean-reversion | all | 379 | 39.6% | 0.43 | -6003 | -15.84 | -0.160 [-0.210, -0.110] | 30.5 / -46.2 | 6187 | 9 | 0.37 |
| breakout | development | 841 | 43.9% | 0.58 | -8756 | -10.41 | -0.105 [-0.139, -0.072] | 33.3 / -44.9 | 9567 | 17 | 1.63 |
| breakout | validation | 14 * | 42.9% | 0.58 | -201 | -14.33 | -0.145 [-0.502, 0.212] | 45.8 / -59.5 | 342 | 6 | 0.05 |
| breakout | holdout | 69 * | 62.3% | 0.70 | -775 | -11.23 | -0.113 [-0.288, 0.061] | 41.8 / -99.0 | 1079 | 4 | 0.28 |
| breakout | all | 924 | 45.2% | 0.60 | -9732 | -10.53 | -0.106 [-0.140, -0.073] | 34.4 / -47.9 | 10847 | 17 | 0.90 |

**By sensitivity**, whole period, limit lifted:

| Strategy | Sensitivity | Trades | R per trade, after costs [95%] | Max drawdown USD | R per trade, before costs [95%] |
|---|---|---|---|---|---|
| momentum-pullback | 1 | 2750 | -0.168 [-0.191, -0.144] | 45992 | 0.010 [-0.013, 0.033] |
| momentum-pullback | 3 | 3972 | -0.163 [-0.182, -0.144] | 64130 | 0.016 [-0.003, 0.035] |
| momentum-pullback | 5 | 5064 | -0.168 [-0.185, -0.151] | 84497 | 0.009 [-0.008, 0.025] |
| momentum-pullback | 7 | 6004 | -0.170 [-0.186, -0.154] | 101451 | 0.007 [-0.008, 0.022] |
| momentum-pullback | 10 | 7204 | -0.169 [-0.184, -0.155] | 121417 | 0.008 [-0.006, 0.022] |
| mean-reversion | 1 | 608 | -0.170 [-0.222, -0.118] | 10464 | -0.017 [-0.067, 0.033] |
| mean-reversion | 3 | 1030 | -0.169 [-0.208, -0.130] | 17525 | -0.027 [-0.065, 0.012] |
| mean-reversion | 5 | 1620 | -0.171 [-0.202, -0.140] | 27617 | -0.013 [-0.043, 0.017] |
| mean-reversion | 7 | 2343 | -0.165 [-0.190, -0.139] | 38436 | -0.006 [-0.030, 0.019] |
| mean-reversion | 10 | 3783 | -0.170 [-0.190, -0.150] | 64290 | -0.002 [-0.021, 0.018] |
| breakout | 1 | 2532 | -0.141 [-0.166, -0.115] | 36013 | 0.036 [0.012, 0.061] |
| breakout | 3 | 3226 | -0.144 [-0.167, -0.121] | 47147 | 0.033 [0.012, 0.055] |
| breakout | 5 | 4105 | -0.146 [-0.166, -0.126] | 60526 | 0.029 [0.010, 0.048] |
| breakout | 7 | 5198 | -0.154 [-0.172, -0.137] | 80729 | 0.027 [0.010, 0.044] |
| breakout | 10 | 6928 | -0.162 [-0.177, -0.147] | 111429 | 0.017 [0.002, 0.031] |

**Before costs, by period**, limit lifted:

| Strategy | Period | Trades | Win rate | Profit factor | Net USD | USD per trade | R per trade [95%] | Avg win / loss | Max drawdown | Losing run | Trades per day |
|---|---|---|---|---|---|---|---|---|---|---|---|
| momentum-pullback | development | 2559 | 52.9% | 0.98 | -805 | -0.31 | -0.003 [-0.022, 0.015] | 34.4 / -39.4 | 4950 | 13 | 4.96 |
| momentum-pullback | validation | 1249 | 66.1% | 1.14 | 4534 | 3.63 | 0.037 [-0.001, 0.074] | 45.0 / -76.9 | 2019 | 7 | 4.84 |
| momentum-pullback | holdout | 1295 | 68.2% | 1.02 | 669 | 0.52 | 0.005 [-0.035, 0.046] | 46.8 / -98.6 | 2215 | 8 | 5.18 |
| momentum-pullback | all | 5103 | 60.0% | 1.04 | 4399 | 0.86 | 0.009 [-0.008, 0.025] | 40.8 / -59.2 | 4950 | 13 | 4.98 |
| mean-reversion | development | 838 | 56.1% | 0.83 | -2901 | -3.46 | -0.035 [-0.069, -0.001] | 30.3 / -46.8 | 3886 | 8 | 1.62 |
| mean-reversion | validation | 422 | 65.6% | 0.98 | -205 | -0.49 | -0.005 [-0.071, 0.061] | 43.9 / -85.8 | 1794 | 6 | 1.64 |
| mean-reversion | holdout | 364 | 67.9% | 1.09 | 999 | 2.74 | 0.028 [-0.051, 0.107] | 50.9 / -99.0 | 968 | 4 | 1.46 |
| mean-reversion | all | 1624 | 61.2% | 0.95 | -2107 | -1.30 | -0.013 [-0.043, 0.017] | 39.2 / -65.5 | 4438 | 8 | 1.59 |
| breakout | development | 2214 | 56.0% | 1.05 | 2243 | 1.01 | 0.010 [-0.012, 0.032] | 37.5 / -45.5 | 4003 | 15 | 4.29 |
| breakout | validation | 961 | 68.8% | 1.22 | 5517 | 5.74 | 0.058 [0.015, 0.101] | 45.6 / -82.1 | 1240 | 5 | 3.72 |
| breakout | holdout | 929 | 68.7% | 1.14 | 3985 | 4.29 | 0.043 [-0.006, 0.093] | 51.2 / -98.6 | 1771 | 4 | 3.72 |
| breakout | all | 4104 | 61.8% | 1.12 | 11745 | 2.86 | 0.029 [0.010, 0.048] | 43.0 / -62.4 | 4003 | 15 | 4.01 |

Before costs, breakout is above zero at every sensitivity and in each period,
though at sensitivity 5 its range includes zero in development and holdout. It was one of many
combinations examined, so some of that may be chance. After costs it loses at
every sensitivity.

**By regime**, sensitivity 5, limit lifted. Range and direction describe the
five hours before entry; the cut-offs come from the development period.

| Strategy | Group | Trades | Win rate | Profit factor | R per trade [95%] | Max drawdown USD |
|---|---|---|---|---|---|---|
| momentum-pullback | Tokyo and London overlap | 962 | 49.7% | 0.59 | -0.144 [-0.185, -0.103] | 14199 |
| momentum-pullback | Tokyo without London | 4102 | 45.0% | 0.51 | -0.173 [-0.192, -0.154] | 70596 |
| mean-reversion | Tokyo and London overlap | 238 | 50.0% | 0.64 | -0.110 [-0.187, -0.032] | 2988 |
| mean-reversion | Tokyo without London | 1382 | 45.8% | 0.50 | -0.181 [-0.215, -0.148] | 25035 |
| breakout | Tokyo and London overlap | 571 | 49.2% | 0.55 | -0.172 [-0.227, -0.116] | 10059 |
| breakout | Tokyo without London | 3534 | 48.6% | 0.59 | -0.142 [-0.164, -0.121] | 51013 |
| momentum-pullback | high | 3079 | 51.7% | 0.56 | -0.179 [-0.204, -0.154] | 54873 |
| momentum-pullback | low | 955 | 32.8% | 0.38 | -0.147 [-0.172, -0.122] | 14026 |
| momentum-pullback | middle | 1030 | 40.7% | 0.48 | -0.153 [-0.185, -0.121] | 15892 |
| mean-reversion | high | 980 | 52.1% | 0.55 | -0.183 [-0.227, -0.138] | 17981 |
| mean-reversion | low | 308 | 36.7% | 0.38 | -0.151 [-0.199, -0.103] | 4655 |
| mean-reversion | middle | 332 | 38.6% | 0.49 | -0.154 [-0.212, -0.096] | 5457 |
| breakout | high | 2330 | 54.2% | 0.62 | -0.155 [-0.185, -0.125] | 36751 |
| breakout | low | 894 | 37.0% | 0.46 | -0.139 [-0.169, -0.109] | 12764 |
| breakout | middle | 881 | 45.9% | 0.56 | -0.132 [-0.169, -0.095] | 11919 |
| momentum-pullback | directional | 3613 | 46.1% | 0.52 | -0.172 [-0.192, -0.151] | 61881 |
| momentum-pullback | ranging | 1451 | 45.4% | 0.54 | -0.158 [-0.190, -0.126] | 23396 |
| mean-reversion | directional | 566 | 44.7% | 0.49 | -0.196 [-0.250, -0.142] | 11213 |
| mean-reversion | ranging | 1054 | 47.3% | 0.54 | -0.157 [-0.195, -0.119] | 16467 |
| breakout | directional | 3091 | 48.9% | 0.58 | -0.148 [-0.171, -0.125] | 46421 |
| breakout | ranging | 1014 | 48.0% | 0.58 | -0.141 [-0.180, -0.102] | 14735 |
| momentum-pullback | 2023 | 1289 | 34.2% | 0.37 | -0.161 [-0.184, -0.138] | 20640 |
| momentum-pullback | 2024 | 1258 | 44.0% | 0.57 | -0.123 [-0.154, -0.093] | 15679 |
| momentum-pullback | 2025 | 1230 | 52.8% | 0.58 | -0.164 [-0.203, -0.124] | 20112 |
| momentum-pullback | 2026 | 1287 | 52.8% | 0.53 | -0.222 [-0.264, -0.180] | 28641 |
| mean-reversion | 2023 | 427 | 37.7% | 0.46 | -0.123 [-0.163, -0.083] | 5375 |
| mean-reversion | 2024 | 412 | 41.0% | 0.40 | -0.202 [-0.257, -0.147] | 8381 |
| mean-reversion | 2025 | 418 | 50.7% | 0.49 | -0.225 [-0.294, -0.155] | 9644 |
| mean-reversion | 2026 | 363 | 57.9% | 0.69 | -0.129 [-0.210, -0.049] | 4714 |
| breakout | 2023 | 1106 | 39.9% | 0.54 | -0.117 [-0.145, -0.088] | 13533 |
| breakout | 2024 | 1110 | 48.6% | 0.59 | -0.129 [-0.165, -0.094] | 14250 |
| breakout | 2025 | 953 | 53.6% | 0.58 | -0.165 [-0.210, -0.120] | 16361 |
| breakout | 2026 | 936 | 54.3% | 0.60 | -0.183 [-0.234, -0.132] | 17263 |

## Results: London and New York, the previous default

Sensitivity 5. **Limit lifted:**

| Strategy | Period | Trades | Win rate | Profit factor | Net USD | USD per trade | R per trade [95%] | Avg win / loss | Max drawdown | Losing run | Trades per day |
|---|---|---|---|---|---|---|---|---|---|---|---|
| momentum-pullback | development | 3938 | 44.6% | 0.55 | -53827 | -13.67 | -0.138 [-0.156, -0.120] | 37.7 / -55.1 | 53836 | 18 | 7.63 |
| momentum-pullback | validation | 1824 | 49.6% | 0.50 | -39437 | -21.62 | -0.218 [-0.252, -0.185] | 43.4 / -85.6 | 39437 | 9 | 7.07 |
| momentum-pullback | holdout | 1729 | 52.7% | 0.55 | -36639 | -21.19 | -0.214 [-0.252, -0.176] | 48.3 / -98.8 | 36883 | 11 | 6.92 |
| momentum-pullback | all | 7491 | 47.7% | 0.54 | -129904 | -17.34 | -0.175 [-0.190, -0.160] | 41.9 / -71.4 | 130047 | 18 | 7.32 |
| mean-reversion | development | 1107 | 46.3% | 0.57 | -14519 | -13.12 | -0.132 [-0.168, -0.097] | 37.8 / -57.1 | 14762 | 10 | 2.15 |
| mean-reversion | validation | 552 | 48.6% | 0.44 | -13788 | -24.98 | -0.252 [-0.311, -0.194] | 39.7 / -86.0 | 13788 | 12 | 2.14 |
| mean-reversion | holdout | 497 | 54.1% | 0.55 | -9876 | -19.87 | -0.201 [-0.269, -0.133] | 45.6 / -97.2 | 9954 | 10 | 1.99 |
| mean-reversion | all | 2156 | 48.7% | 0.53 | -38182 | -17.71 | -0.179 [-0.207, -0.151] | 40.3 / -72.8 | 38261 | 12 | 2.11 |
| breakout | development | 2306 | 49.2% | 0.63 | -28326 | -12.28 | -0.124 [-0.150, -0.098] | 42.2 / -65.2 | 29069 | 19 | 4.47 |
| breakout | validation | 1124 | 52.4% | 0.58 | -20489 | -18.23 | -0.184 [-0.228, -0.140] | 47.1 / -90.3 | 20489 | 7 | 4.36 |
| breakout | holdout | 1227 | 51.8% | 0.52 | -28562 | -23.28 | -0.235 [-0.282, -0.188] | 49.1 / -101.2 | 28844 | 20 | 4.91 |
| breakout | all | 4657 | 50.7% | 0.58 | -77377 | -16.62 | -0.168 [-0.189, -0.147] | 45.3 / -80.3 | 78399 | 20 | 4.55 |

**Limit on:**

| Strategy | Period | Trades | Win rate | Profit factor | Net USD | USD per trade | R per trade [95%] | Avg win / loss | Max drawdown | Losing run | Trades per day |
|---|---|---|---|---|---|---|---|---|---|---|---|
| momentum-pullback | development | 1620 | 42.5% | 0.58 | -18518 | -11.43 | -0.115 [-0.142, -0.089] | 37.3 / -47.6 | 18562 | 22 | 3.14 |
| momentum-pullback | validation | 19 * | 57.9% | 0.61 | -230 | -12.08 | -0.122 [-0.406, 0.162] | 32.5 / -73.4 | 332 | 2 | 0.07 |
| momentum-pullback | holdout | 170 | 55.3% | 0.56 | -3193 | -18.78 | -0.190 [-0.303, -0.077] | 43.1 / -95.3 | 3715 | 4 | 0.68 |
| momentum-pullback | all | 1809 | 43.9% | 0.58 | -21940 | -12.13 | -0.123 [-0.148, -0.097] | 37.9 / -51.3 | 22083 | 22 | 1.77 |
| mean-reversion | development | 432 | 43.5% | 0.53 | -5934 | -13.74 | -0.139 [-0.193, -0.085] | 36.2 / -52.2 | 6105 | 13 | 0.84 |
| mean-reversion | validation | 10 * | 30.0% | 0.32 | -420 | -42.01 | -0.424 [-0.910, 0.061] | 64.5 / -87.7 | 420 | 3 | 0.04 |
| mean-reversion | holdout | 44 * | 56.8% | 0.50 | -1142 | -25.97 | -0.262 [-0.642, 0.117] | 45.0 / -119.3 | 1267 | 4 | 0.18 |
| mean-reversion | all | 486 | 44.4% | 0.52 | -7496 | -15.42 | -0.156 [-0.215, -0.096] | 37.6 / -57.8 | 7621 | 13 | 0.47 |
| breakout | development | 899 | 50.6% | 0.71 | -7864 | -8.75 | -0.088 [-0.129, -0.047] | 42.6 / -61.5 | 8764 | 9 | 1.74 |
| breakout | validation | 19 * | 68.4% | 1.00 | -2 | -0.12 | -0.001 [-0.322, 0.319] | 41.9 / -91.1 | 198 | 2 | 0.07 |
| breakout | holdout | 111 | 52.3% | 0.48 | -2715 | -24.46 | -0.247 [-0.391, -0.103] | 43.7 / -99.0 | 2994 | 8 | 0.44 |
| breakout | all | 1029 | 51.1% | 0.68 | -10581 | -10.28 | -0.104 [-0.143, -0.064] | 42.7 / -65.8 | 11645 | 9 | 1.00 |

**By sensitivity**, whole period, limit lifted:

| Strategy | Sensitivity | Trades | R per trade, after costs [95%] | Max drawdown USD | R per trade, before costs [95%] |
|---|---|---|---|---|---|
| momentum-pullback | 1 | 4233 | -0.179 [-0.199, -0.158] | 75031 | -0.009 [-0.028, 0.010] |
| momentum-pullback | 3 | 5900 | -0.172 [-0.189, -0.155] | 100684 | -0.005 [-0.021, 0.011] |
| momentum-pullback | 5 | 7491 | -0.175 [-0.190, -0.160] | 130047 | -0.007 [-0.021, 0.008] |
| momentum-pullback | 7 | 8891 | -0.180 [-0.194, -0.166] | 158719 | -0.010 [-0.024, 0.003] |
| momentum-pullback | 10 | 10639 | -0.184 [-0.197, -0.172] | 194300 | -0.013 [-0.025, -0.000] |
| mean-reversion | 1 | 806 | -0.200 [-0.248, -0.152] | 16242 | -0.015 [-0.062, 0.032] |
| mean-reversion | 3 | 1364 | -0.185 [-0.221, -0.149] | 25169 | -0.014 [-0.050, 0.022] |
| mean-reversion | 5 | 2156 | -0.179 [-0.207, -0.151] | 38261 | -0.000 [-0.028, 0.027] |
| mean-reversion | 7 | 3290 | -0.175 [-0.198, -0.152] | 56919 | -0.005 [-0.027, 0.017] |
| mean-reversion | 10 | 5612 | -0.171 [-0.188, -0.153] | 94939 | 0.001 [-0.015, 0.018] |
| breakout | 1 | 2759 | -0.162 [-0.189, -0.135] | 44825 | 0.029 [0.003, 0.055] |
| breakout | 3 | 3560 | -0.160 [-0.184, -0.136] | 57533 | 0.025 [0.002, 0.048] |
| breakout | 5 | 4657 | -0.168 [-0.189, -0.147] | 78399 | 0.016 [-0.004, 0.036] |
| breakout | 7 | 6057 | -0.162 [-0.180, -0.144] | 98195 | 0.017 [0.000, 0.034] |
| breakout | 10 | 8657 | -0.173 [-0.188, -0.158] | 148465 | 0.003 [-0.011, 0.018] |

**By regime**, sensitivity 5, limit lifted:

| Strategy | Group | Trades | Win rate | Profit factor | R per trade [95%] | Max drawdown USD |
|---|---|---|---|---|---|---|
| momentum-pullback | London only | 2707 | 46.9% | 0.52 | -0.176 [-0.200, -0.151] | 47408 |
| momentum-pullback | London/New York overlap | 2371 | 53.8% | 0.61 | -0.157 [-0.186, -0.128] | 37230 |
| momentum-pullback | New York only | 2413 | 42.7% | 0.47 | -0.193 [-0.218, -0.167] | 46260 |
| mean-reversion | London only | 788 | 46.2% | 0.48 | -0.192 [-0.237, -0.148] | 15272 |
| mean-reversion | London/New York overlap | 670 | 52.7% | 0.58 | -0.177 [-0.233, -0.121] | 12090 |
| mean-reversion | New York only | 698 | 47.7% | 0.52 | -0.165 [-0.212, -0.119] | 11497 |
| breakout | London only | 1665 | 48.2% | 0.55 | -0.170 [-0.202, -0.137] | 28582 |
| breakout | London/New York overlap | 1978 | 55.1% | 0.65 | -0.145 [-0.179, -0.112] | 29599 |
| breakout | New York only | 1014 | 46.1% | 0.49 | -0.209 [-0.255, -0.163] | 21137 |
| momentum-pullback | high | 4148 | 51.4% | 0.55 | -0.190 [-0.212, -0.167] | 78619 |
| momentum-pullback | low | 1529 | 38.3% | 0.46 | -0.153 [-0.179, -0.127] | 23695 |
| momentum-pullback | middle | 1814 | 47.1% | 0.54 | -0.161 [-0.191, -0.131] | 28876 |
| mean-reversion | high | 1099 | 52.3% | 0.55 | -0.191 [-0.234, -0.147] | 20877 |
| mean-reversion | low | 419 | 39.6% | 0.43 | -0.170 [-0.220, -0.119] | 7053 |
| mean-reversion | middle | 638 | 48.4% | 0.53 | -0.165 [-0.215, -0.115] | 10410 |
| breakout | high | 2380 | 52.9% | 0.58 | -0.189 [-0.220, -0.157] | 45040 |
| breakout | low | 986 | 43.8% | 0.56 | -0.137 [-0.173, -0.101] | 13919 |
| breakout | middle | 1291 | 51.7% | 0.60 | -0.152 [-0.192, -0.113] | 19657 |
| momentum-pullback | directional | 5247 | 48.4% | 0.54 | -0.176 [-0.194, -0.157] | 91392 |
| momentum-pullback | ranging | 2244 | 46.2% | 0.53 | -0.174 [-0.201, -0.146] | 38722 |
| mean-reversion | directional | 808 | 48.9% | 0.55 | -0.170 [-0.216, -0.123] | 13904 |
| mean-reversion | ranging | 1348 | 48.6% | 0.51 | -0.184 [-0.220, -0.149] | 24697 |
| breakout | directional | 3561 | 51.2% | 0.60 | -0.160 [-0.184, -0.136] | 57421 |
| breakout | ranging | 1096 | 49.1% | 0.52 | -0.192 [-0.235, -0.149] | 21468 |
| momentum-pullback | 2023 | 1976 | 42.5% | 0.58 | -0.116 [-0.139, -0.093] | 23127 |
| momentum-pullback | 2024 | 1962 | 46.8% | 0.53 | -0.160 [-0.188, -0.133] | 31418 |
| momentum-pullback | 2025 | 1824 | 49.6% | 0.50 | -0.218 [-0.252, -0.185] | 39437 |
| momentum-pullback | 2026 | 1729 | 52.7% | 0.55 | -0.214 [-0.252, -0.176] | 36883 |
| mean-reversion | 2023 | 558 | 42.7% | 0.51 | -0.146 [-0.192, -0.100] | 8097 |
| mean-reversion | 2024 | 549 | 50.1% | 0.63 | -0.119 [-0.172, -0.066] | 7288 |
| mean-reversion | 2025 | 552 | 48.6% | 0.44 | -0.252 [-0.311, -0.194] | 13788 |
| mean-reversion | 2026 | 497 | 54.1% | 0.55 | -0.201 [-0.269, -0.133] | 9954 |
| breakout | 2023 | 1142 | 46.8% | 0.62 | -0.121 [-0.157, -0.086] | 14449 |
| breakout | 2024 | 1164 | 51.6% | 0.64 | -0.127 [-0.165, -0.088] | 14620 |
| breakout | 2025 | 1124 | 52.4% | 0.58 | -0.184 [-0.228, -0.140] | 20489 |
| breakout | 2026 | 1227 | 51.8% | 0.52 | -0.235 [-0.282, -0.188] | 28844 |

**Under different fill assumptions**, limit lifted, whole period:

| Strategy | Assumption | Trades | Win rate | R per trade [95%] | Max drawdown USD |
|---|---|---|---|---|---|
| momentum-pullback | Base case | 7491 | 47.7% | -0.175 [-0.190, -0.160] | 130047 |
| momentum-pullback | Better extreme of each minute first | 7565 | 48.1% | -0.208 [-0.222, -0.194] | 155938 |
| momentum-pullback | Fill one minute later | 7460 | 47.2% | -0.178 [-0.193, -0.162] | 131607 |
| momentum-pullback | One extra pip of slippage | 7490 | 45.7% | -0.214 [-0.230, -0.199] | 158972 |
| mean-reversion | Base case | 2156 | 48.7% | -0.179 [-0.207, -0.151] | 38261 |
| mean-reversion | Better extreme of each minute first | 2161 | 49.5% | -0.205 [-0.231, -0.178] | 43855 |
| mean-reversion | Fill one minute later | 2146 | 48.6% | -0.177 [-0.206, -0.148] | 37681 |
| mean-reversion | One extra pip of slippage | 2161 | 45.6% | -0.220 [-0.248, -0.191] | 47122 |
| breakout | Base case | 4657 | 50.7% | -0.168 [-0.189, -0.147] | 78399 |
| breakout | Better extreme of each minute first | 4729 | 52.3% | -0.193 [-0.212, -0.174] | 91121 |
| breakout | Fill one minute later | 4664 | 50.4% | -0.174 [-0.195, -0.153] | 80974 |
| breakout | One extra pip of slippage | 4656 | 48.6% | -0.208 [-0.229, -0.187] | 96582 |

Taking the better extreme first is worse because it moves the trailing stop up
before the pullback reaches it.

## The desk as shipped

All limits on, equity running, sensitivity 5. Each row ends at the first
risk halt, because a halted desk waits for its operator.

Tokyo:

| Strategy | Period | Trades | Net USD | Halted (UTC) | Limit |
|---|---|---|---|---|---|
| momentum-pullback | development | 2 | -149 | 2023-01-03T01:28 | consecutive-losses |
| momentum-pullback | validation | 12 | 108 | never | none |
| momentum-pullback | holdout | 2 | -198 | 2026-03-23T05:49 | consecutive-losses |
| mean-reversion | development | 7 | 127 | 2023-01-05T06:50 | consecutive-losses |
| mean-reversion | validation | 6 | -59 | never | none |
| mean-reversion | holdout | 17 | -534 | 2026-12-09T00:26 | consecutive-losses |
| breakout | development | 25 | 700 | 2023-01-09T08:30 | consecutive-losses |
| breakout | validation | 3 | -8 | 2025-01-24T01:34 | consecutive-losses |
| breakout | holdout | 21 | -739 | 2026-07-03T01:38 | consecutive-losses |

London and New York:

| Strategy | Period | Trades | Net USD | Halted (UTC) | Limit |
|---|---|---|---|---|---|
| momentum-pullback | development | 4 | -150 | 2023-01-03T12:29 | consecutive-losses |
| momentum-pullback | validation | 2 | -138 | 2025-01-15T10:25 | consecutive-losses |
| momentum-pullback | holdout | 9 | 82 | 2026-05-20T16:18 | consecutive-losses |
| mean-reversion | development | 2 | -160 | 2023-01-03T13:50 | consecutive-losses |
| mean-reversion | validation | 10 | -420 | never | none |
| mean-reversion | holdout | 1 | -704 | 2026-05-10T22:04 | daily-loss |
| breakout | development | 18 | 399 | 2023-01-11T09:35 | consecutive-losses |
| breakout | validation | 19 | -2 | never | none |
| breakout | holdout | 7 | -500 | 2026-03-19T19:25 | consecutive-losses |

The losing-run limit is four closed **orders**, and each setup opens two, so
two losing setups in a row halt the desk.

## Built-in filters and engine proposals

Behaviour unchanged, as instructed. A proposal from the Python engine passes
the same account, eligibility, risk, symbol, direction, session and news checks
as a built-in entry. It does not pass:

- the trend and volatility filters;
- the candle freshness checks and the once-per-bar guard.

It also brings its own stop and targets. An operator who sees "trend filter on"
could assume it covers proposals. **Recommendation only:** say so beside the
switch, or apply the filters to proposals as a separately approved change.

# Part 2: 04G.2

## Tokyo default

| | Before | After |
|---|---|---|
| Registered, with correct hours | Yes | Yes |
| Selectable on the strategy page | Yes | Yes, with hours shown |
| Default for a new profile | **No.** London and New York | **Yes.** Tokyo only |
| New assignments | Copy their strategy | Copy their strategy |
| Enforced at admission | Yes, both paths | Yes, both paths |

Tokyo is 09:00 to 18:00 `Asia/Tokyo`, Monday to Friday, start included and end
excluded: 00:00 to 09:00 UTC all year. The other sessions and the custom window
are unchanged. Saved selections, including "none", are preserved and tested.
Sessions limit new entries only; open positions are managed at any hour.

## FXStreet access

**Not connected. Blocked by credentials and licensing.** No scraping or
substitute data was used.

| Checked | Result |
|---|---|
| Public API description | Read, version 1.0.0 |
| Calendar request without credentials | Refused with 401, as documented |
| Calendar request with credentials | **Not tested** |

What the public documentation confirms:

- `GET /eventDates/{from}/{to}` on `calendar-api.fxstreet.com`.
- OAuth 2 client credentials, scope `calendar`, and a token that lasts 24 hours.
  FXStreet's sales department provides the keys.
- Impact is `NONE`, `LOW`, `MEDIUM`, `HIGH` or absent.

What I did not find there: price, rate limits, licence and storage terms, how a
cancelled event appears, what each impact level means, and how webhooks are
authenticated. I did not read the separate terms page. Webhooks are not used,
because an unauthenticated route is not allowed.

## Calendar design

The code is in `src/lib/news/`. The rest of the desk sees one event format, so
another provider could replace FXStreet.

| Field | Source |
|---|---|
| Event and occurrence id, title, scheduled UTC, country, currency, impact, forecast, previous, actual, last update | FXStreet |
| Timing: exact, tentative or all day | FXStreet flags |
| Status: scheduled or released | Released once an actual value exists |
| Category and link | Not in FXStreet's listing, so empty |
| Cancelled | Supported, but FXStreet documents no such status |

An unknown impact becomes "unrated", never "low". One unreadable event rejects
the whole answer, and so does an empty list.

| Freshness | Value |
|---|---|
| Refresh | Every 5 minutes, only while a running account has blackout on |
| Range | Yesterday to three days ahead |
| Retry after a failure | 60 seconds, or as long as the provider asks, up to 15 minutes |
| Too old to use | 20 minutes |
| Time limit | 3 seconds, outside the desk's critical section |
| Size limits | 4 MB and 5,000 events |

During a provider outage, a tick can wait up to 3 seconds about once a minute.
Position management runs in that same tick, so it can be late by that much.

Each good answer replaces the last one whole. A moved event takes its new time
and a withdrawn event stops applying.

## News policy

`proposed-news-1` is a **proposal, not validated**. It is one policy for the
whole desk, editable on the strategy page and labelled there as proposed.

| Setting | Proposed |
|---|---|
| Impact | High. Unrated events also count |
| Window | 30 minutes before to 30 minutes after |
| Gold | USD, JPY and CNY. An event with no currency also counts |
| Other symbols | Every currency |
| No confirmed time | The whole UTC day |

Thirty minutes before does not fully cover the 45-minute holding limit: a trade
opened 40 minutes ahead can still be open at the release.

## Failure behaviour

| Situation | New entries | Reason recorded |
|---|---|---|
| Relevant event in its window | Refused | `news-event-blackout` |
| No keys, refused, limited, timed out, unreachable | Refused | `news-feed-unavailable` |
| Calendar older than 20 minutes | Refused | `news-feed-stale` |
| Unusable answer or policy | Refused | `news-data-invalid` |
| Calendar too short for the window | Refused | `news-coverage-missing` (my addition) |
| Blackout switched off | Allowed | `newsProtection: none` |

Open positions are managed in every case. Blackout is never switched off
automatically.

## What the operator can see

- **Journal:** each news refusal records account, assignment, strategy, event
  and provider ids, title, currency, scheduled time, window, calendar age,
  decision time and reason. A repeated refusal is written once.
- **Strategy page:** says whether protection is off, working, or refusing
  entries, and why. I checked these states in a local browser on a temporary
  page, since removed. The signed-in page itself was not opened.
- **Switching blackout on or off** is journalled as an operator action. In
  04G.1 the stored setting could not show who chose it.
- **Keys** stay on the server. Their names and the token address do not appear
  in the browser files. Failures log only their kind.

## News and the historical results

| Case | Evidence |
|---|---|
| Without news protection | All results in Part 1 |
| With news protection | **Not tested.** No licensed event history |
| Calendar unavailable, blackout on | Every entry refused, so no trades |

## Breaking news

Not built. FXStreet has a separate News API that needs its own access. Headlines
would be a future requirement, and nothing here trades on sentiment.

# Verification

Run on the final code:

| Command | Result |
|---|---|
| `npx vitest run` | 1,305 passed, 44 files |
| `python -m pytest -q` in `engine` | 527 passed |
| `npx tsc --noEmit` | No errors |
| `npm run build` | Completed |
| Two replays repeated | Byte-identical (mean reversion, London/New York; breakout, Tokyo as shipped) |

I also broke nine safeguards on purpose. Tests caught seven. The other two, an
early missing-calendar check and an early feed check, each sit in front of a
second check that still refuses.

**Existing tests changed.** The reason `news-data-unavailable` is now
`news-feed-unavailable`, as the brief names it, in three test files. One of
those cases now calls the new news check, because that logic moved. None was
removed or loosened.

**Not a real Cloudflare test.** Durable Object behaviour was tested with
stand-ins, not in a Workers runtime.

## Safety boundaries

- No live execution, order endpoint, MT5 or Exness trading was added.
- Risk rules, account eligibility, routing, loop ownership, the database, the
  Python engine, dependencies and Cloudflare configuration are unchanged since
  `b694a57`. Assignment (A2/A3) and routing and loop (A4) tests pass.
- The Durable Object remains the only owner of the trading loop.
- No deployment, migration or production change.
- The staged code was scanned for the project's secrets and account ids: none
  found.

## Limitations

- One instrument, one provider, one timeframe, 5-minute bars only.
- Minute bars hide the order of prices within a minute.
- Stops stay at 45 pips while gold's price doubled, so the same rule meant
  something different in 2023 and 2026.
- Some trades opened late in a session were held over a break or weekend,
  because the holding limit can only act when prices exist.
- A stop filled at its level inside a minute is an assumption; real fills
  would slip.
- News effects are not separated out.
- The FXStreet adapter is tested only against invented events in the
  documented format. The real service may differ.
- `FXSTREET_PUBLIC_KEY` and `FXSTREET_PRIVATE_KEY` must be added to
  `cloudflare.config.ts` when they exist. Declaring them now would block every
  deployment. Steps are in [STRATEGY-RULES.md](STRATEGY-RULES.md).

## Before any live trading could be considered

1. A strategy that is positive after spread, commission and slippage, on data
   not used here.
2. A spread limit and stop distance reviewed against current gold prices.
3. A working, licensed calendar and an approved news policy.
4. Paper results on the running desk that agree with the replay after costs.
5. Durable Object tests in a real Workers runtime.
6. A separate, explicit approval for live execution, which does not exist in
   this build.

Past results would not establish future profitability even then.

## Reproducing the results

```
node scripts/fetch-history.mjs 5m 2022-12-01 2026-12-19
node scripts/fetch-history.mjs 1m 2022-12-01 2026-12-19
npx tsx scripts/backtest.ts quality [tokyo]
npx tsx scripts/backtest.ts run <strategy> <variant>
npx tsx scripts/backtest.ts report [tokyo]
```

Result hashes: London/New York
`dde6d82872add5e32fb32c7caa169ba8c9c0d677983b47d3cab105711e39de08`, Tokyo
`06ba5e28665f29b84bdac1f07226f595d5eddf135dbdce2a53f1214002467b86`.

## Files changed since `b694a57`

**New**

- `scripts/backtest.ts`
- `scripts/fetch-history.mjs`
- `src/components/workspace/NewsPolicyCard.tsx`
- `src/lib/backtest/backtest.test.ts`
- `src/lib/backtest/dataset.ts`
- `src/lib/backtest/replay.ts`
- `src/lib/backtest/stats.ts`
- `src/lib/desk/news-admission.test.ts`
- `src/lib/news/calendar.test.ts`
- `src/lib/news/calendar.ts`
- `src/lib/news/fixtures.ts`
- `src/lib/news/fxstreet.test.ts`
- `src/lib/news/fxstreet.ts`
- `src/lib/news/provider.ts`
- `src/lib/news/server.ts`
- `src/lib/strategy/defaults.ts`
- `src/lib/strategy/parameters.test.ts`
- `docs/MASTER-04G.1-04G.2-COMBINED-REPORT.md`

**Modified**

- `.dev.vars.example`
- `.gitignore`
- `docs/STRATEGY-RULES.md`
- `src/components/workspace/StrategyWorkspace.tsx`
- `src/lib/desk/bot-candles.test.ts`
- `src/lib/desk/bot.ts`
- `src/lib/desk/engine.ts`
- `src/lib/desk/reduce.ts`
- `src/lib/desk/strategy-execution.test.ts`
- `src/lib/desk/types.ts`
- `src/lib/engine/types.ts`
- `src/lib/sim/signals.ts`
- `src/lib/store/useDesk.ts`
- `src/lib/strategy/decision.ts`
- `src/lib/strategy/parameters.ts`
- `src/lib/strategy/sessions.test.ts`
- `src/lib/strategy/sessions.ts`
