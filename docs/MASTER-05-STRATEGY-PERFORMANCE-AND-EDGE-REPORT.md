# Master 05: strategy performance and edge

Paper trading and historical simulation only. Every result here is simulated.
Nothing was deployed, no desk was started, and no strategy was activated.

## Result

**No strategy has a tradable edge, and no improvement was found that holds up.**

- All three strategies lose because their entries predict almost nothing. Before
  costs, momentum pullback and mean reversion average zero. Breakout has a small
  positive result, about 0.9 pips a trade. A round trip costs about 6.5 to 9.
- 3,384 alternative configurations were searched on 2023 and 2024. Two met the
  selection rule. **Both lost money in 2025**, the first unseen year.
- The 2026 holdout was therefore not opened for any candidate.
- No strategy rule or parameter was changed. All three should stay disabled.
- The replay was checked trade by trade and has no defect that explains the
  losses. One reporting defect in the paper desk was found and fixed.

## 1. Baseline

XAUUSD, 5-minute signals, January 2023 to 18 December 2026. Tokyo, London and New
York sessions, 55-point spread limit, measured bid and ask, 5 points of assumed
slippage. Fixed 10,000 USD, about 99 USD at risk per setup, with the limits that
stop the day switched off so that the rules can be measured throughout. That is
why a drawdown can exceed the account.

**How to read the tables**

- R is the result divided by the amount risked. Its interval resamples whole
  days, because trades on one day are not independent.
- `*` marks fewer than 100 trades.
- Sessions overlap, so they do not add up to the total. A group can have a longer
  losing run than the total, because winners outside it do not interrupt it.
- Trending or ranging, and high or low volatility, split at the 2023-2024 median
  of the 60 bars before entry.
- The spread limit left few trades after 2024. The second table for each strategy
  lifts it, in the replay only, to show the rules in every year.

### Momentum pullback, within the spread limit

| Group | Trades | Win % | Gross profit | Gross loss | Spread | Slippage | Net USD | PF | USD / trade | R / trade [95%] | Avg win / loss | Max DD | Losing run | Hold min | Per day |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| all | 2668 | 40.4 | 38608 | 78482 | 32772 | 5567 | -39874 | 0.49 | -14.95 | -0.151 [-0.175, -0.127] | 36 / -49 | 39874 | 25 | 48 | 2.61 |
| development | 2368 | 38.4 | 31542 | 65710 | 28892 | 4978 | -34167 | 0.48 | -14.43 | -0.146 [-0.170, -0.122] | 35 / -45 | 34201 | 25 | 51 | 4.59 |
| validation | 30 * | 60.0 | 763 | 934 | 465 | 59 | -172 | 0.82 | -5.72 | -0.058 [-0.269, 0.152] | 42 / -78 | 351 | 2 | 30 | 0.12 |
| holdout | 270 | 55.2 | 6303 | 11838 | 3415 | 530 | -5535 | 0.53 | -20.50 | -0.207 [-0.309, -0.104] | 42 / -98 | 5675 | 6 | 20 | 1.08 |
| Tokyo | 1115 | 36.7 | 13022 | 31774 | 13579 | 2361 | -18752 | 0.41 | -16.82 | -0.170 [-0.204, -0.139] | 32 / -45 | 18869 | 16 | 38 | 1.09 |
| London | 1247 | 46.7 | 22555 | 39490 | 15201 | 2561 | -16935 | 0.57 | -13.58 | -0.137 [-0.176, -0.097] | 39 / -59 | 16942 | 14 | 32 | 1.22 |
| New York | 1128 | 42.5 | 18663 | 35270 | 13996 | 2321 | -16607 | 0.53 | -14.72 | -0.149 [-0.191, -0.105] | 39 / -54 | 16870 | 44 | 62 | 1.10 |
| London/New York overlap | 571 | 51.8 | 12546 | 20337 | 6958 | 1146 | -7791 | 0.62 | -13.64 | -0.138 [-0.206, -0.074] | 42 / -74 | 8249 | 17 | 26 | 0.56 |
| trending | 1862 | 39.9 | 26686 | 56478 | 22948 | 3882 | -29792 | 0.47 | -16.00 | -0.162 [-0.191, -0.130] | 36 / -50 | 29792 | 16 | 47 | 1.82 |
| ranging | 806 | 41.4 | 11922 | 22004 | 9825 | 1686 | -10082 | 0.54 | -12.51 | -0.126 [-0.165, -0.085] | 36 / -47 | 10218 | 14 | 51 | 0.79 |
| high volatility | 1354 | 47.3 | 25289 | 45268 | 16588 | 2756 | -19978 | 0.56 | -14.76 | -0.149 [-0.193, -0.107] | 40 / -63 | 19978 | 24 | 32 | 1.32 |
| low volatility | 1314 | 33.3 | 13318 | 33214 | 16184 | 2811 | -19896 | 0.40 | -15.14 | -0.153 [-0.181, -0.123] | 30 / -38 | 20011 | 18 | 65 | 1.28 |
| long | 1320 | 40.8 | 19799 | 37538 | 16261 | 2751 | -17739 | 0.53 | -13.44 | -0.136 [-0.169, -0.100] | 37 / -48 | 18104 | 17 | 44 | 1.29 |
| short | 1348 | 39.9 | 18809 | 40944 | 16512 | 2817 | -22135 | 0.46 | -16.42 | -0.166 [-0.202, -0.134] | 35 / -51 | 22141 | 19 | 52 | 1.32 |

Spread limit lifted:

| Group | Trades | Win % | Net USD | PF | R / trade [95%] | Max DD | Per day |
|---|---|---|---|---|---|---|---|
| all | 11574 | 45.5 | -222989 | 0.49 | -0.195 [-0.209, -0.180] | 222989 | 11.30 |
| development | 5980 | 40.7 | -96258 | 0.47 | -0.163 [-0.180, -0.145] | 96258 | 11.59 |
| validation | 2834 | 49.8 | -60257 | 0.50 | -0.215 [-0.244, -0.186] | 60405 | 10.98 |
| holdout | 2760 | 51.4 | -66474 | 0.50 | -0.243 [-0.276, -0.210] | 66552 | 11.04 |
| Tokyo | 5062 | 44.4 | -95326 | 0.48 | -0.190 [-0.209, -0.170] | 95478 | 4.94 |
| London | 5061 | 49.1 | -93035 | 0.53 | -0.186 [-0.207, -0.163] | 93042 | 4.94 |
| New York | 4788 | 47.1 | -92017 | 0.51 | -0.194 [-0.217, -0.172] | 92100 | 4.68 |
| London/New York overlap | 2375 | 52.8 | -41681 | 0.57 | -0.177 [-0.209, -0.145] | 41913 | 2.32 |
| trending | 8134 | 46.0 | -159580 | 0.49 | -0.198 [-0.215, -0.182] | 159580 | 7.94 |
| ranging | 3440 | 44.4 | -63409 | 0.50 | -0.186 [-0.210, -0.161] | 63534 | 3.36 |
| high volatility | 7970 | 49.8 | -160640 | 0.52 | -0.204 [-0.222, -0.184] | 160640 | 7.78 |
| low volatility | 3604 | 36.0 | -62349 | 0.40 | -0.175 [-0.194, -0.155] | 62558 | 3.52 |
| long | 6123 | 45.1 | -117093 | 0.49 | -0.193 [-0.213, -0.174] | 117503 | 5.98 |
| short | 5451 | 45.9 | -105896 | 0.49 | -0.196 [-0.217, -0.176] | 105903 | 5.32 |

### Mean reversion, within the spread limit

| Group | Trades | Win % | Gross profit | Gross loss | Spread | Slippage | Net USD | PF | USD / trade | R / trade [95%] | Avg win / loss | Max DD | Losing run | Hold min | Per day |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| all | 809 | 39.9 | 11435 | 25904 | 9916 | 1699 | -14469 | 0.44 | -17.88 | -0.181 [-0.230, -0.132] | 35 / -53 | 14689 | 13 | 43 | 0.79 |
| development | 724 | 38.8 | 9578 | 21367 | 8848 | 1530 | -11789 | 0.45 | -16.28 | -0.164 [-0.211, -0.114] | 34 / -48 | 11934 | 13 | 43 | 1.40 |
| validation | 15 * | 40.0 | 345 | 744 | 221 | 30 | -398 | 0.46 | -26.55 | -0.268 [-0.635, 0.115] | 58 / -83 | 398 | 3 | 26 | 0.06 |
| holdout | 70 * | 51.4 | 1513 | 3793 | 847 | 139 | -2281 | 0.40 | -32.58 | -0.329 [-0.639, -0.094] | 42 / -112 | 2357 | 6 | 51 | 0.28 |
| Tokyo | 378 | 37.6 | 4340 | 11013 | 4576 | 806 | -6673 | 0.39 | -17.65 | -0.178 [-0.240, -0.119] | 31 / -47 | 6847 | 9 | 39 | 0.37 |
| London | 338 | 44.7 | 6227 | 11637 | 4191 | 692 | -5411 | 0.54 | -16.01 | -0.162 [-0.241, -0.085] | 41 / -62 | 5498 | 12 | 31 | 0.33 |
| New York | 305 | 43.6 | 5361 | 11116 | 3821 | 628 | -5755 | 0.48 | -18.87 | -0.191 [-0.282, -0.098] | 40 / -65 | 5831 | 9 | 51 | 0.30 |
| London/New York overlap | 159 | 49.7 | 3708 | 6604 | 2034 | 316 | -2896 | 0.56 | -18.22 | -0.184 [-0.321, -0.042] | 47 / -83 | 2900 | 8 | 24 | 0.16 |
| trending | 296 | 39.5 | 4626 | 9740 | 3631 | 621 | -5115 | 0.47 | -17.28 | -0.175 [-0.260, -0.088] | 40 / -55 | 5263 | 13 | 57 | 0.29 |
| ranging | 513 | 40.2 | 6810 | 16164 | 6285 | 1078 | -9354 | 0.42 | -18.23 | -0.184 [-0.239, -0.132] | 33 / -53 | 9430 | 14 | 35 | 0.50 |
| high volatility | 403 | 44.7 | 7195 | 14276 | 4937 | 829 | -7081 | 0.50 | -17.57 | -0.177 [-0.259, -0.106] | 40 / -64 | 7251 | 8 | 45 | 0.39 |
| low volatility | 406 | 35.2 | 4240 | 11628 | 4979 | 869 | -7388 | 0.36 | -18.20 | -0.184 [-0.241, -0.125] | 30 / -44 | 7513 | 9 | 41 | 0.40 |
| long | 409 | 40.8 | 6234 | 13210 | 5050 | 856 | -6976 | 0.47 | -17.06 | -0.172 [-0.249, -0.097] | 37 / -55 | 7409 | 8 | 50 | 0.40 |
| short | 400 | 39.0 | 5201 | 12694 | 4866 | 843 | -7493 | 0.41 | -18.73 | -0.189 [-0.249, -0.131] | 33 / -52 | 7496 | 9 | 36 | 0.39 |

Spread limit lifted:

| Group | Trades | Win % | Net USD | PF | R / trade [95%] | Max DD | Per day |
|---|---|---|---|---|---|---|---|
| all | 3544 | 45.9 | -70573 | 0.48 | -0.201 [-0.227, -0.176] | 70793 | 3.46 |
| development | 1823 | 41.4 | -30471 | 0.46 | -0.169 [-0.201, -0.137] | 30716 | 3.53 |
| validation | 917 | 47.5 | -24288 | 0.43 | -0.268 [-0.320, -0.210] | 24423 | 3.55 |
| holdout | 804 | 54.1 | -15814 | 0.56 | -0.199 [-0.252, -0.143] | 15893 | 3.22 |
| Tokyo | 1623 | 44.9 | -30788 | 0.48 | -0.192 [-0.227, -0.155] | 31013 | 1.58 |
| London | 1460 | 47.7 | -30098 | 0.49 | -0.208 [-0.247, -0.166] | 30294 | 1.43 |
| New York | 1370 | 48.5 | -25845 | 0.52 | -0.191 [-0.230, -0.150] | 25921 | 1.34 |
| London/New York overlap | 671 | 51.7 | -12977 | 0.55 | -0.195 [-0.260, -0.132] | 13240 | 0.66 |
| trending | 1304 | 45.0 | -26068 | 0.49 | -0.202 [-0.243, -0.162] | 26216 | 1.27 |
| ranging | 2240 | 46.4 | -44505 | 0.48 | -0.201 [-0.230, -0.170] | 44581 | 2.19 |
| high volatility | 2428 | 49.8 | -49374 | 0.51 | -0.205 [-0.235, -0.174] | 49545 | 2.37 |
| low volatility | 1116 | 37.4 | -21198 | 0.39 | -0.192 [-0.230, -0.153] | 21312 | 1.09 |
| long | 1954 | 47.7 | -35192 | 0.52 | -0.182 [-0.215, -0.150] | 35625 | 1.91 |
| short | 1590 | 43.6 | -35381 | 0.43 | -0.225 [-0.262, -0.189] | 35384 | 1.55 |

### Breakout, within the spread limit

| Group | Trades | Win % | Gross profit | Gross loss | Spread | Slippage | Net USD | PF | USD / trade | R / trade [95%] | Avg win / loss | Max DD | Losing run | Hold min | Per day |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| all | 1802 | 46.7 | 32298 | 55641 | 22214 | 3694 | -23343 | 0.58 | -12.95 | -0.131 [-0.163, -0.100] | 38 / -58 | 24463 | 12 | 31 | 1.76 |
| development | 1602 | 45.8 | 27826 | 46790 | 19578 | 3297 | -18964 | 0.59 | -11.84 | -0.120 [-0.153, -0.085] | 38 / -54 | 20050 | 12 | 34 | 3.10 |
| validation | 32 * | 59.4 | 750 | 943 | 495 | 64 | -193 | 0.80 | -6.04 | -0.061 [-0.313, 0.195] | 39 / -73 | 427 | 3 | 24 | 0.12 |
| holdout | 168 | 53.0 | 3722 | 7909 | 2141 | 333 | -4186 | 0.47 | -24.92 | -0.252 [-0.390, -0.125] | 42 / -100 | 4250 | 7 | 6 | 0.67 |
| Tokyo | 921 | 42.9 | 13453 | 25746 | 11223 | 1927 | -12293 | 0.52 | -13.35 | -0.135 [-0.174, -0.097] | 34 / -49 | 12994 | 18 | 36 | 0.90 |
| London | 843 | 50.3 | 18345 | 29079 | 10470 | 1689 | -10734 | 0.63 | -12.73 | -0.129 [-0.182, -0.074] | 43 / -70 | 11564 | 11 | 26 | 0.82 |
| New York | 641 | 53.7 | 14651 | 22531 | 8009 | 1274 | -7880 | 0.65 | -12.29 | -0.124 [-0.189, -0.061] | 43 / -76 | 8690 | 12 | 23 | 0.63 |
| London/New York overlap | 461 | 57.0 | 12037 | 17035 | 5778 | 899 | -4998 | 0.71 | -10.84 | -0.110 [-0.186, -0.033] | 46 / -86 | 5970 | 8 | 19 | 0.45 |
| trending | 1363 | 47.7 | 25723 | 42563 | 16798 | 2782 | -16840 | 0.60 | -12.36 | -0.125 [-0.163, -0.085] | 40 / -60 | 17669 | 11 | 31 | 1.33 |
| ranging | 439 | 43.5 | 6575 | 13078 | 5416 | 913 | -6503 | 0.50 | -14.81 | -0.150 [-0.206, -0.098] | 34 / -53 | 7254 | 9 | 33 | 0.43 |
| high volatility | 788 | 55.2 | 18902 | 27849 | 9859 | 1554 | -8947 | 0.68 | -11.35 | -0.115 [-0.174, -0.060] | 43 / -79 | 9448 | 12 | 21 | 0.77 |
| low volatility | 1014 | 40.0 | 13395 | 27792 | 12355 | 2140 | -14396 | 0.48 | -14.20 | -0.143 [-0.178, -0.110] | 33 / -46 | 15122 | 18 | 39 | 0.99 |
| long | 905 | 46.7 | 16533 | 27878 | 11174 | 1855 | -11345 | 0.59 | -12.54 | -0.127 [-0.173, -0.081] | 39 / -58 | 12570 | 15 | 32 | 0.88 |
| short | 897 | 46.6 | 15765 | 27763 | 11040 | 1839 | -11999 | 0.57 | -13.38 | -0.135 [-0.181, -0.087] | 38 / -58 | 12376 | 9 | 30 | 0.88 |

Spread limit lifted:

| Group | Trades | Win % | Net USD | PF | R / trade [95%] | Max DD | Per day |
|---|---|---|---|---|---|---|---|
| all | 8178 | 48.5 | -144489 | 0.54 | -0.178 [-0.196, -0.161] | 145470 | 7.99 |
| development | 4210 | 45.2 | -61102 | 0.55 | -0.147 [-0.167, -0.125] | 62014 | 8.16 |
| validation | 1930 | 51.8 | -37741 | 0.54 | -0.198 [-0.230, -0.165] | 37990 | 7.48 |
| holdout | 2038 | 52.3 | -45646 | 0.53 | -0.226 [-0.266, -0.186] | 45715 | 8.15 |
| Tokyo | 4104 | 47.2 | -68575 | 0.54 | -0.169 [-0.192, -0.146] | 69244 | 4.01 |
| London | 3630 | 50.9 | -64732 | 0.56 | -0.180 [-0.207, -0.153] | 65627 | 3.54 |
| New York | 2995 | 51.0 | -55779 | 0.55 | -0.188 [-0.218, -0.159] | 56535 | 2.92 |
| London/New York overlap | 1979 | 54.1 | -33316 | 0.60 | -0.170 [-0.208, -0.134] | 34338 | 1.93 |
| trending | 6187 | 48.8 | -107268 | 0.55 | -0.175 [-0.195, -0.154] | 108252 | 6.04 |
| ranging | 1991 | 47.6 | -37221 | 0.51 | -0.189 [-0.222, -0.157] | 38000 | 1.94 |
| high volatility | 5270 | 52.5 | -98743 | 0.56 | -0.189 [-0.211, -0.168] | 99049 | 5.15 |
| low volatility | 2908 | 41.4 | -45746 | 0.48 | -0.159 [-0.181, -0.134] | 46428 | 2.84 |
| long | 4062 | 50.1 | -58469 | 0.60 | -0.145 [-0.169, -0.122] | 59665 | 3.97 |
| short | 4116 | 47.0 | -86020 | 0.49 | -0.211 [-0.237, -0.187] | 86293 | 4.02 |

No session, regime, side or period is profitable for any strategy.

## 2. Backtest audit

| Check | How | Result |
|---|---|---|
| Look-ahead | Asked each rule again, for all 28,575 trades recorded with and without the spread limit, using only bars closed by the entry | Every signal reproduced |
| Exits, spread, slippage, stops, targets, profit and loss | Wrote the exits a second time, separately from the desk's code, and re-priced every trade | All 28,575 match to the cent and to the closing time |
| Spread charged twice | Same re-pricing: one crossing, through bid and ask | Charged once |
| Slippage consistency | Same: entries, stops and time exits, never targets | Consistent |
| Duplicate entries | Looked for two setups at one moment | None |
| Incomplete or misordered candles | The loader rejects them; existing tests cover it | None used |
| Position size and currency | 0.22 lots, 45-pip stop, 10 USD a pip = 99 USD, under the 100 USD target | Correct for a USD account |
| Sessions and time zones | Read from the time-zone database, so daylight saving is handled; existing tests | No defect found |
| Replay against the paper desk | Same signal and exit code; an existing test compares the two | Same |

### Defects corrected

1. **The paper desk reported the wrong R.** It divided a closed trade's result by
   the distance to the *current* stop. Once break-even or trailing had moved the
   stop, that is not what was risked: a trade that risked 35 pips and closed on
   a trailed stop at +20 showed 1.00 R instead of 0.57. It now uses the opening
   stop. Money results were always right, and the replay computes its own R, so
   no earlier replay figure changes. Trades already closed keep their old R.
2. **The replay's R interval was too narrow** in earlier reports, because it
   treated trades as independent. This report resamples by day. The older column
   in `scripts/backtest.ts report` is unchanged.

### Behaviour to know about

- Inside a one-minute bar the replay assumes the worst price came first. That is
  a choice, not a measurement.
- 81 of the 5,279 trades within the spread limit were held more than 5 minutes
  past the 45-minute limit. The time limit acts on the next price, which came
  later: after a market close or a gap in the data.

## 3. Why they lose

| Strategy, limit lifted | Before costs, R [95%] | Cost, R | Cost, pips |
|---|---|---|---|
| Momentum pullback | -0.001 [-0.016, 0.013] | 0.194 | 8.7 |
| Mean reversion | -0.006 [-0.031, 0.020] | 0.196 | 8.8 |
| Breakout | +0.021 [0.004, 0.037] | 0.199 | 9.0 |

"Before costs" adds the spread and slippage back to the same trades. On the
development data (2023 and 2024), three more measurements separate the entries
from the exits:

| Strategy | Average move in the trade's favour after 15 / 30 / 60 minutes, pips | Actual result | Opposite side, same moment | Same side and time, another week |
|---|---|---|---|---|
| Momentum pullback | 0.1 / 0.1 / 0.0 | -0.163 R | -0.158 R | -0.155 R |
| Mean reversion | -0.4 / 0.1 / 0.5 | -0.169 R | -0.141 R | -0.133 R |
| Breakout | 1.1 / 1.6 / 0.6 | -0.147 R | -0.176 R | -0.156 R |

**Momentum pullback: the entry has no information.** Taking the opposite side, or
entering in a different week, gives the same loss. It also trades most, so it
pays most: half its entries come within 45 minutes of one on the same side.

**Mean reversion: the entry has no information either.** Opposite and random
entries did slightly better. The trend filter works against its own idea, but
removing it only multiplied the trades by six, at the same loss each.

**Breakout: a real but very small move, too small for the cost.** Price goes 1 to
1.6 pips its way within 30 minutes and gives that back within the hour. The cost
is several times larger. The first entry of a run earned 0.027 R before costs,
repeat entries -0.002 R.

**Exits are a smaller matter.** Without break-even and trailing, breakout lost
about 0.01 R less a trade, which is within the noise. The others did not change. No exit rule can turn an
entry that predicts nothing into a gain larger than its cost.

**Spread is the largest cost.** The median rose from about 54 points in 2023 to
89 in 2025 and 2026, while the stop stayed at 45 pips.

## 4. Improvements implemented

**None to the strategies.** The evidence does not support one.

Two changes make later evaluation trustworthy:

- Each position and closed trade opened by a built-in strategy now records the
  strategy rules, the parameter version and the assignment's configuration
  fingerprint. The history export has the three columns. Before, only the journal
  entry held them. Engine proposals keep their existing origin record on the
  position; it is not copied to the closed trade.
- R is measured from the opening stop (section 2).

Rules, parameters (`approved-paper-1`), the 55-point limit, the 5-point slippage
assumption, risk limits, admission and Durable Object ownership are unchanged.

## 5. Original against changed

### One change at a time

The desk's own replay, 2023 and 2024, spread limit lifted.

| Strategy | Change | Trades | Win % | PF | Net USD | Costs | Before costs | R / trade [95%] | Max DD |
|---|---|---|---|---|---|---|---|---|---|
| Momentum pullback | original | 5980 | 40.7 | 0.47 | -96258 | 94175 | -2083 | -0.163 [-0.180, -0.145] | 96258 |
| Momentum pullback | 15m bars | 1875 | 40.3 | 0.48 | -29943 | 29780 | -163 | -0.161 [-0.189, -0.135] | 30151 |
| Momentum pullback | strictest entries | 3292 | 41.5 | 0.50 | -50190 | 51881 | 1690 | -0.154 [-0.178, -0.131] | 50193 |
| Momentum pullback | New York only | 2517 | 43.7 | 0.50 | -42021 | 40135 | -1886 | -0.169 [-0.198, -0.139] | 42039 |
| Momentum pullback | 45 minutes between entries | 3513 | 40.1 | 0.47 | -56286 | 55441 | -845 | -0.162 [-0.179, -0.144] | 56286 |
| Momentum pullback | no trend filter | 8279 | 39.2 | 0.45 | -137616 | 130475 | -7141 | -0.168 [-0.182, -0.153] | 137669 |
| Momentum pullback | no break-even or trailing | 5916 | 35.9 | 0.51 | -94114 | 93002 | -1112 | -0.161 [-0.178, -0.142] | 94114 |
| Momentum pullback | distances doubled, 3 hour limit | 5086 | 47.3 | 0.67 | -47721 | 44470 | -3251 | -0.087 [-0.108, -0.065] | 47909 |
| Mean reversion | original | 1823 | 41.4 | 0.46 | -30471 | 28785 | -1685 | -0.169 [-0.201, -0.137] | 30716 |
| Mean reversion | 15m bars | 1075 | 45.9 | 0.49 | -17198 | 17230 | 32 | -0.162 [-0.199, -0.124] | 17566 |
| Mean reversion | strictest entries | 679 | 42.4 | 0.48 | -11887 | 10714 | -1174 | -0.177 [-0.229, -0.128] | 12092 |
| Mean reversion | New York only | 707 | 47.0 | 0.56 | -10202 | 11376 | 1174 | -0.146 [-0.201, -0.092] | 10339 |
| Mean reversion | 45 minutes between entries | 1216 | 41.4 | 0.46 | -20577 | 19291 | -1286 | -0.171 [-0.202, -0.140] | 20671 |
| Mean reversion | no trend filter | 11859 | 44.3 | 0.50 | -188371 | 187360 | -1011 | -0.160 [-0.174, -0.148] | 188371 |
| Mean reversion | no break-even or trailing | 1817 | 37.0 | 0.49 | -30829 | 28647 | -2182 | -0.171 [-0.205, -0.138] | 30994 |
| Mean reversion | distances doubled, 3 hour limit | 1817 | 47.6 | 0.62 | -20119 | 15844 | -4275 | -0.103 [-0.137, -0.070] | 20536 |
| Breakout | original | 4210 | 45.2 | 0.55 | -61102 | 66671 | 5569 | -0.147 [-0.167, -0.125] | 62014 |
| Breakout | 15m bars | 1595 | 49.5 | 0.60 | -22143 | 25483 | 3340 | -0.140 [-0.173, -0.108] | 22649 |
| Breakout | strictest entries | 2635 | 46.6 | 0.56 | -37685 | 41934 | 4249 | -0.144 [-0.171, -0.118] | 38241 |
| Breakout | New York only | 1467 | 50.0 | 0.58 | -22660 | 23688 | 1028 | -0.156 [-0.197, -0.117] | 23273 |
| Breakout | 45 minutes between entries | 2388 | 45.6 | 0.57 | -32276 | 37909 | 5632 | -0.137 [-0.161, -0.113] | 32913 |
| Breakout | no trend filter | 5808 | 44.6 | 0.53 | -86957 | 92039 | 5082 | -0.151 [-0.168, -0.134] | 87626 |
| Breakout | no break-even or trailing | 4095 | 39.4 | 0.60 | -55698 | 64626 | 8929 | -0.137 [-0.160, -0.113] | 56810 |
| Breakout | distances doubled, 3 hour limit | 3862 | 50.8 | 0.69 | -35726 | 33777 | -1950 | -0.086 [-0.109, -0.061] | 36059 |

Doubling every distance nearly halves the loss in R, mostly because the same
spread is a smaller share of a larger stop. The result before costs does not
improve, so it loses more slowly and is not an edge.

### New rule designs

Each strategy kept its identity but was rebuilt on 15-minute bars, with stops
scaled to volatility, an optional 1-hour or 4-hour trend, and one exit. All
positions closed by 16:45 New York.

| Strategy | Tried | With 100+ trades a year | Above zero after costs | Met the rule |
|---|---|---|---|---|
| Momentum pullback | 576 | 561 | 12 | 0 |
| Mean reversion | 1,944 | 1,282 | 30 | 1 |
| Breakout | 864 | 641 | 31 | 1 |

About 3% of the 2,484 usable configurations were above zero. The median lost 0.10
to 0.13 R.

| Candidate | Period | Trades | Net R / trade [95%] | Before costs | PF | Win % | Max DD | Losing run |
|---|---|---|---|---|---|---|---|---|
| Breakout | Development | 387 | +0.041 [-0.125, 0.214] | +0.198 | 1.07 | 38.0 | 38.6 R | 9 |
| Breakout | **Validation 2025** | 180 | **-0.066** [-0.273, 0.162] | +0.059 | **0.89** | 33.3 | 29.8 R | 10 |
| Mean reversion | Development | 272 | +0.083 [-0.090, 0.279] | +0.172 | 1.17 | 42.3 | 16.6 R | 7 |
| Mean reversion | **Validation 2025** | 114 | **-0.074** [-0.269, 0.137] | -0.024 | **0.84** | 42.1 | 15.9 R | 11 |

- **Breakout candidate:** 24-hour range, 1-hour trend, stop 1.5 ATR, New York
  only. Its whole development gain came from March 2023; without that month it
  lost 14 R.
- **Mean-reversion candidate:** 3 deviations with a reversal bar in a ranging
  market, stop 4 ATR, all sessions.

Both are rejected. Within the 55-point limit there is too little to judge: in 2025
the breakout candidate had 3 trades and the mean-reversion one had none. In
development they had 124 (+0.030 R) and 82 (+0.196 R).

## 6. Method

The [protocol](MASTER-05-RESEARCH-PROTOCOL.md) was written before any candidate
ran. The two candidates were committed in `5dfa131` before 2025 was opened.

| Period | Dates | Use |
|---|---|---|
| Development | 2023 and 2024 | Diagnosis, search and selection |
| Validation | 2025 | One look at two frozen candidates. Both failed |
| Holdout | 2026 to 18 December | Not opened for any candidate |

**Walk-forward inside development.** Choose on twelve months by the same kind of
rule, then trade the next six:

| Strategy | First half of 2024 | Second half of 2024 |
|---|---|---|
| Momentum pullback | -0.071 R (110) | +0.060 R (104) |
| Mean reversion | -0.225 R (109) | -0.134 R (81) |
| Breakout | -0.196 R (91) | -0.026 R (60) |

Five of six lost, although every choice had been positive on the data it was
chosen from.

**Limits of the method**

- The original strategies had already been measured on 2025 and 2026, so the
  general behaviour of gold in those years was known when the protocol was
  written. 2025 is unseen for the candidates, not for the author.
- 2025 has now been used. It cannot validate these designs again.
- Candidates ran on a faster research bench with one order and one exit, not the
  desk's replay. Its fills are tested by hand-worked cases. Since both failed,
  they were not rebuilt in the desk's engine.

## 7. By session and regime

The originals are in section 1. For the rejected candidates, net R a trade:

| Candidate | Period | Tokyo | London | New York | Overlap |
|---|---|---|---|---|---|
| Breakout | Development | not traded | +0.005 (308) | +0.041 (387) | +0.005 (308) |
| Breakout | Validation | not traded | +0.039 (136) | -0.066 (180) | +0.039 (136) |
| Mean reversion | Development | +0.207 (144) | -0.121 (148) | -0.033 (115) | -0.037 (108) |
| Mean reversion | Validation | +0.174 (47) | -0.161 (64) | -0.257 (61) | -0.286 (50) |

Breakout enters only in New York hours, so its London figures are the overlap.

Mean reversion in Tokyo was positive in both periods. **This is not a finding.**
It was noticed after looking, on 47 trades in 2025, with intervals that include
zero ([-0.103, 0.538] and [-0.226, 0.653]). It is a question for new data.

Across the search, New York lost least and Tokyo most:

| Average net R of usable configurations | Tokyo | London | New York |
|---|---|---|---|
| Momentum pullback | -0.154 | -0.118 | -0.062 |
| Mean reversion | -0.163 | -0.140 | -0.097 |
| Breakout | -0.199 | -0.133 | -0.040 |

## 8. Costs and limits

| Cost | Status |
|---|---|
| Spread | Measured: OANDA practice bid and ask, each minute |
| Slippage | **Assumed**: 5 points on entries, stops and time exits. Not broker data |
| Commission | Not modelled |
| Swap or financing | Not modelled. Matters for the few trades held over a close |
| Latency, rejections, partial fills | Not modelled |
| Spread within the minute | Only its open, high, low and close on each side are seen |
| News | No historical calendar, so blackout is off and news periods are included |

These are not complete real-world costs, and most missing items would make the
results worse. Practice-account spreads may differ from any live broker's.

## 9. What should stay disabled

| Strategy | Recommendation |
|---|---|
| Momentum pullback | Keep disabled. **Retire** unless new evidence appears: no information in the entry, no design met the rule |
| Mean reversion | Keep disabled. The present rules have no edge. The Tokyo question may be tested on new data |
| Breakout | Keep disabled. The only one with a measurable move, about a tenth of its cost |

All three remain in the code for comparison. Retiring one is your decision; none
was removed.

## 10. Commits and checks

| | Commit |
|---|---|
| Start | `77165f98a00c9ea09de0a8efb0741eb4a6a3866a` |
| Audit, protocol and frozen candidates, before validation | `5dfa131d4a62fac03eb3ade13d951ad77446e239` |
| Trade record and R correction | `a3b9dec4ecd9c7ca32ee2b021795509c1b6381e2` |
| Final | the commit that adds this report |

| Check | Result |
|---|---|
| Web tests | 1,662 of 1,662, in 56 files. 12 are new |
| Engine tests | 528 passed |
| Type check | No errors |
| Production build | Complete. Not deployed |
| Replays of all three strategies | Byte-identical to the 04H results |
| Deliberate faults in the new code | 6 of 6 caught by tests |

The desk tests run the real reducer with candles handed in. They are not Durable
Object integration tests. The new export columns were type-checked and built, not
opened in a browser.

To reproduce, with the history in `data/history/`:

```
npx tsx scripts/backtest.ts run <strategy> desk
npx tsx scripts/backtest.ts run <strategy> desk-no-cap
npx tsx scripts/edge-baseline.ts audit | tables | diagnose
npx tsx scripts/edge-variants.ts <strategy> <variant>
npx tsx scripts/edge-search.ts <strategy>
npx tsx scripts/edge-validate.ts development | validation
```

## 11. Blockers to a credible paper evaluation

1. **There is no strategy worth evaluating.** Running the present three on paper
   would be expected to lose about 0.13 to 0.20 R a trade.
2. **Cost against holding time.** A round trip costs 6.5 to 9 pips. A strategy
   needs an average move well above that, which points away from very short holds
   or towards a venue with a much smaller spread.
3. **Unseen data is running out.** 2026 is still closed to candidates. OANDA
   history from before December 2022 has never been downloaded and could serve
   as a new test.
4. **Slippage and commission are not measured** for any broker you would use.
5. **The 55-point limit refuses most gold entries at 2025 and 2026 spreads.** It
   was not changed, and lifting it would not help: every strategy also loses
   without it.
6. **Stop-loss validation** is still outstanding: clearing the stop box can
   remove a position's stop. It is recorded for the next position-management
   change.
