# MASTER 11: Free cross-market XAUUSD research

## Result

**No hypothesis passed. Recommendation: stop this line of research.**

Gold, the dollar and Treasury yields clearly move together, but they do so **within the same minute**. By the time a dollar or yield move is visible, gold has already responded. Knowing about it did not help forecast gold's next move.

| Hypothesis | Tests passed | Finding |
|---|---|---|
| **H1** Dollar confirmation makes gold more predictable | 0 of 3 | No. Large gold moves continued 47% of the time when the dollar confirmed them and 48% when it did not |
| **H2** Yield changes give useful confirmation | 0 of 5 | No, neither within the day nor over 1 to 5 days |
| **H3** Divergence identifies meaningful conditions | 0 of 6 | No. It forecast neither the direction nor the size of the next move |
| **H4** Confirmation helps in New York | 0 of 3 | No. Forecasts were worse than price alone |
| **H5** Relationships differ by session | 0 of 3 | The same-time link does differ by session. That gave no better forecast |

Money spent: **$0**. This is research on historical data, not a claim about any strategy's profitability.

## 1. Sources accessed for free

| Source | What it gives | Coverage found | Detail | Used for |
|---|---|---|---|---|
| **OANDA currency pairs** | Six dollar pairs, combined into a dollar index | From January 2005 | One minute, bid and ask | Main dollar measure |
| **OANDA US 2-year and 10-year notes** | Treasury prices, a live stand-in for yields | From January 2005 | One minute, bid and ask | Main yield measure |
| **Exness DXY ticks** | Exness's own dollar index | 2021 onward | Every quote | Second dollar measure |
| **FRED, from the Federal Reserve** | 2-year, 10-year and inflation-adjusted 10-year yields, and a broad dollar index | From 1976, 1962, 2003 and 2006 | **Daily** | Daily test and accuracy checks |
| **US Treasury** | Official daily yields | 2022 to 2025 checked | **Daily** | Confirmed FRED's figures |
| **OANDA and Exness gold** | Bid and ask | December 2022 to 2025 used | One minute and ticks | Entries, exits and costs |

OANDA uses the existing practice account. The others need no account. All can be downloaded again without payment while they stay available.

**Usage terms**

- **FRED:** free for personal, non-commercial use, with extra conditions for other uses. The series used are tagged "Public Domain: Citation Requested". Commercial use inside ET Scalp would need a check of the full terms.
- **OANDA:** private use. Rates must not be shared.
- **Exness:** offered publicly as "indicative" prices. I found no licence text.

**Not used**

- **CME Treasury futures:** I did not look for a new source. Master 10R found that CME's free pages show only a few days and its archive asks for a login. OANDA's note prices cover the same market.
- **Other OANDA markets,** such as silver, the S&P 500 and oil: free and available, but left out to keep the number of hypotheses small.

## 2. Data quality and timing

| | Dollar pairs | 2-year note | 10-year note | Exness DXY |
|---|---|---|---|---|
| Minutes, December 2022 to 2025 | About 1.13 million each | 576,861 | 555,616 | 1,144,332 |
| Duplicates or out of order | 0 | 0 | 0 | Collapsed to one price a minute |
| Match with official daily moves, by year | 0.84 to 0.93 | 0.96 to 0.99 | 0.97 to 0.99 | 0.999 with the rebuilt index |

- **Yields are inferred from note prices.** They are not quoted yields, but the daily match is close. The dollar match is looser because the official index covers many more currencies.
- **Treasury quotes are thin in Asian hours.** Decisions without a recent quote were dropped. That removed 28%, 38% and 50% of Tokyo decisions in 2023, 2024 and 2025, 15% to 25% in London, and 3% to 10% in New York.
- **Rollover:** no contract-change jumps were visible. The largest one-minute jumps fell at scheduled US data and Fed release times, or at a Sunday reopening.
- **Time zones:** all minute data is in UTC. Sessions follow local clocks in Tokyo, London and New York, tested on dates when US and UK clock changes disagree.
- **Daily figures arrive late.** Treasury aims to publish by 6:00 PM New York time. The Federal Reserve's yield release is posted at 4:15 PM on weekdays, and its dollar index only on Mondays for the week before. The daily test waited until the second trading day.
- **Daily data cannot support scalping.** It is background context only.

## 3. How the markets move together

Correlation between gold and each market **over the same half hour**, 2023 and 2024. Minus one would be a perfect opposite move.

| Session | Dollar | 2-year yield | 10-year yield |
|---|---|---|---|
| Tokyo | -0.49 | -0.25 | -0.25 |
| Tokyo-London overlap | -0.42 | -0.27 | -0.29 |
| London | -0.35 | -0.34 | -0.36 |
| London-New York overlap | -0.57 | -0.48 | -0.50 |
| New York | -0.54 | -0.44 | -0.45 |

**The link is not stable.** By quarter, the dollar correlation ranged from -0.65 in mid-2023 to -0.21 in early 2025. The 10-year link went from -0.59 to -0.06 over the same period. Assuming that gold always moves against the dollar or yields would have been wrong for much of 2025.

**Neither market leads.** One-minute gold changes against the dollar:

| Dollar move compared with gold | Correlation |
|---|---|
| Same minute | **-0.46** |
| One minute earlier | -0.01 |
| Two or three minutes earlier | 0.00 |

Yields show the same pattern: 0.34 to 0.35 with note prices in the same minute, and about 0.01 a minute earlier.

**How often a large gold move continued in the same direction,** 2023 and 2024:

| Next | Dollar confirmed | Dollar did not | Yield confirmed | Yield did not |
|---|---|---|---|---|
| 30 min | 47.4% | 48.5% | 47.9% | 47.2% |
| 60 min | 47.7% | 50.8% | 48.9% | 47.2% |
| 240 min | 49.9% | 49.4% | 50.0% | 49.4% |

## 4. Forecast tests against price alone: 0 of 15 passed

"Gain" is the extra share of movement explained by adding the data, in percentage points. Zero or below means no help. H5 is compared with a model that already includes one shared dollar and yield effect.

| Test | Horizon | Decisions | Gain 2023-2024 (99.7% interval) | Decisions 2025 | Gain 2025 (95%) | Marks passed |
|---|---|---|---|---|---|---|
| H1 | 30 min | 16,046 | -0.05 (-0.19 to 0.10) | 7,429 | -0.07 (-0.23 to 0.10) | 1 of 9 |
| H1 | 60 min | 15,578 | -0.01 (-0.25 to 0.23) | 7,193 | -0.19 (-0.47 to 0.08) | 1 of 9 |
| H1 | 240 min | 12,704 | 0.02 (-0.32 to 0.38) | 5,719 | -0.18 (-0.65 to 0.23) | 3 of 9 |
| H2 | 30 min | 16,046 | -0.15 (-0.33 to 0.04) | 7,429 | -0.21 (-0.41 to 0.00) | 0 of 9 |
| H2 | 60 min | 15,578 | -0.11 (-0.36 to 0.16) | 7,193 | -0.34 (-0.60 to -0.08) | 0 of 9 |
| H2 | 240 min | 12,704 | -0.22 (-0.50 to 0.01) | 5,719 | -0.14 (-0.44 to 0.13) | 0 of 9 |
| H3 | 30 min | 16,046 | -0.04 (-0.15 to 0.09) | 7,429 | -0.05 (-0.12 to 0.02) | 0 of 9 |
| H3 | 60 min | 15,578 | 0.01 (-0.18 to 0.22) | 7,193 | -0.14 (-0.27 to -0.01) | 3 of 9 |
| H3 | 240 min | 12,704 | 0.05 (-0.32 to 0.44) | 5,719 | -0.17 (-0.53 to 0.17) | 4 of 9 |
| H4 | 30 min | 8,107 | -0.31 (-0.66 to 0.04) | 4,101 | -0.35 (-0.77 to 0.08) | 0 of 9 |
| H4 | 60 min | 7,640 | -0.16 (-0.69 to 0.39) | 3,865 | -0.99 (-1.57 to -0.44) | 1 of 9 |
| H4 | 240 min | 4,766 | -0.47 (-1.30 to 0.28) | 2,390 | -1.34 (-2.19 to -0.49) | 0 of 9 |
| H5 | 30 min | 16,046 | -0.14 (-0.25 to -0.05) | 7,429 | -0.03 (-0.12 to 0.06) | 0 of 9 |
| H5 | 60 min | 15,578 | -0.04 (-0.18 to 0.09) | 7,193 | -0.21 (-0.35 to -0.08) | 1 of 9 |
| H5 | 240 min | 12,704 | -0.09 (-0.27 to 0.07) | 5,719 | -0.34 (-0.52 to -0.15) | 0 of 9 |

- No test beat 99% of the runs with shuffled dollar and yield days.
- **Every test had a negative gain in 2025.**
- Strong or weak gold-dollar link, calm or busy market: only one group was positive in both periods, H3 at 30 minutes in busy markets, and its 2025 gain was 0.003 points. That is too small to matter.

**Size of the next move (H3): 0 of 3**

| Horizon | Gain 2023-2024 (98.3%) | Gain 2025 (95%) |
|---|---|---|
| 30 min | 0.02 (-0.03 to 0.07) | 0.05 (-0.02 to 0.12) |
| 60 min | -0.01 (-0.06 to 0.04) | 0.08 (0.01 to 0.14) |
| 240 min | -0.05 (-0.09 to -0.01) | 0.01 (-0.02 to 0.05) |

The 60-minute result is just above zero in 2025, but had no gain in development, so it fails.

**Official daily yields (H2): 0 of 2**

| Horizon | Gain 2008-2024 (97.5%) | Gain 2025 (95%) |
|---|---|---|
| Next trading day | -0.17 (-0.57 to 0.19) | -0.16 (-0.71 to 0.72) |
| Next 5 trading days | -0.05 (-0.74 to 0.60) | -0.09 (-1.50 to 1.38) |

These used 4,403 development days and 257 in 2025.

## 5. Results after realistic costs

Exness bid and ask, 5 points of slippage, the 55-point limit and the 04H execution rules. R is the amount risked to the stop. "Control" is the comparison model's trades.

| Test | Horizon | Trades | Average R (95%) | Control R | Before costs | Profit factor | Drawdown | 2025 average R (95%) |
|---|---|---|---|---|---|---|---|---|
| H1 | 30 min | 2,372 | -0.037 (-0.053 to -0.021) | -0.024 | -0.008 | 0.78 | 98 R | -0.025 (-0.048 to -0.002) |
| H1 | 60 min | 1,968 | -0.020 (-0.047 to 0.005) | -0.018 | 0.009 | 0.91 | 63 R | -0.013 (-0.045 to 0.021) |
| H1 | 240 min | 741 | -0.010 (-0.080 to 0.061) | -0.038 | 0.019 | 0.97 | 38 R | 0.033 (-0.060 to 0.127) |
| H2 | 30 min | 2,360 | -0.031 (-0.048 to -0.014) | -0.024 | -0.002 | 0.81 | 81 R | -0.021 (-0.044 to 0.003) |
| H2 | 60 min | 1,998 | -0.030 (-0.055 to -0.004) | -0.018 | -0.001 | 0.87 | 68 R | -0.032 (-0.067 to 0.005) |
| H2 | 240 min | 850 | -0.050 (-0.119 to 0.018) | -0.038 | -0.021 | 0.88 | 65 R | 0.033 (-0.051 to 0.122) |
| H3 | 30 min | 2,297 | -0.044 (-0.062 to -0.025) | -0.024 | -0.014 | 0.75 | 114 R | -0.023 (-0.047 to 0.001) |
| H3 | 60 min | 1,925 | -0.014 (-0.041 to 0.013) | -0.018 | 0.016 | 0.93 | 42 R | -0.006 (-0.045 to 0.035) |
| H3 | 240 min | 740 | -0.028 (-0.103 to 0.044) | -0.038 | 0.001 | 0.93 | 52 R | 0.006 (-0.083 to 0.104) |
| H4 | 30 min | 1,160 | -0.039 (-0.065 to -0.011) | -0.021 | -0.009 | 0.81 | 57 R | -0.033 (-0.069 to 0.002) |
| H4 | 60 min | 961 | -0.019 (-0.061 to 0.027) | -0.021 | 0.011 | 0.93 | 38 R | -0.050 (-0.098 to -0.003) |
| H4 | 240 min | 383 | 0.005 (-0.099 to 0.122) | 0.021 | 0.036 | 1.01 | 25 R | 0.071 (-0.066 to 0.210) |
| H5 | 30 min | 2,398 | -0.038 (-0.055 to -0.022) | -0.036 | -0.009 | 0.78 | 100 R | -0.022 (-0.043 to -0.002) |
| H5 | 60 min | 2,007 | -0.029 (-0.055 to -0.003) | -0.010 | 0.000 | 0.87 | 79 R | -0.022 (-0.054 to 0.010) |
| H5 | 240 min | 915 | -0.037 (-0.100 to 0.029) | -0.032 | -0.007 | 0.91 | 54 R | 0.062 (-0.020 to 0.147) |

- **There was almost nothing before costs either:** -0.021 to 0.036 R.
- The only positive development average, H4 at 240 minutes, is 0.005 R. Its interval runs well either side of zero, and price alone did better.
- Some 240-minute averages are positive in 2025. All their intervals include zero, and those models forecast worse than price alone.
- **With OANDA's quotes every test lost:** -0.109 to -0.063 R without the spread limit. With it, only 107 to 593 trades were allowed, averaging -0.150 to -0.071 R.

Average R by year and session, 2023 and 2024:

| Test | Horizon | 2023 | 2024 | Tokyo | Tokyo-London | London | London-New York | New York |
|---|---|---|---|---|---|---|---|---|
| H1 | 30 min | -0.039 | -0.036 | -0.016 | -0.067 | -0.023 | -0.048 | -0.029 |
| H1 | 60 min | -0.045 | 0.001 | 0.006 | -0.052 | -0.029 | -0.008 | -0.038 |
| H1 | 240 min | -0.043 | 0.014 | 0.005 | 0.036 | 0.023 | -0.036 | -0.016 |
| H2 | 30 min | -0.035 | -0.028 | -0.060 | -0.080 | -0.005 | -0.026 | -0.032 |
| H2 | 60 min | -0.035 | -0.026 | -0.023 | -0.072 | -0.051 | -0.014 | -0.033 |
| H2 | 240 min | -0.088 | -0.019 | -0.081 | 0.043 | -0.136 | -0.055 | 0.071 |
| H3 | 30 min | -0.054 | -0.034 | -0.057 | -0.067 | 0.000 | -0.059 | -0.036 |
| H3 | 60 min | -0.035 | 0.006 | -0.030 | -0.042 | -0.015 | 0.006 | -0.029 |
| H3 | 240 min | -0.088 | 0.020 | -0.056 | -0.035 | -0.057 | -0.008 | -0.031 |
| H4 | 30 min | -0.037 | -0.040 |  |  |  | -0.041 | -0.034 |
| H4 | 60 min | -0.024 | -0.014 |  |  |  | -0.013 | -0.027 |
| H4 | 240 min | -0.011 | 0.019 |  |  |  | 0.006 | -0.003 |
| H5 | 30 min | -0.029 | -0.044 | -0.052 | -0.076 | -0.040 | -0.031 | -0.029 |
| H5 | 60 min | -0.011 | -0.044 | -0.026 | -0.041 | -0.032 | -0.025 | -0.034 |
| H5 | 240 min | -0.056 | -0.021 | -0.111 | 0.058 | -0.090 | -0.033 | 0.063 |

A few cells are positive, as expected among this many. None was a registered test, so none should be treated as a finding.

## 6. Does anything add value or survive 2025?

| | Moves with gold | Forecasts gold beyond price | Survives costs | Holds in 2025 |
|---|---|---|---|---|
| Dollar | **Yes**, strongly | No | No | No |
| 2-year and 10-year yields | **Yes**, less in 2025 | No | No | No |
| Divergence | Not applicable | No | No | No |
| Session differences | **Yes** | No | No | No |

## 7. Checks

- **Tests:** 14 new research tests passed. They cover the index formula, stale prices, clock changes, late publication of daily yields, and proof that later data cannot change a feature.
- **Second implementation:** separately written code with simpler models found no gain in any of 18 comparisons.
- **Missing Tokyo quotes:** that second version kept decisions without a Treasury quote when testing the dollar. The answer was the same: -0.03, -0.02 and -0.02 in development, and negative in 2025.
- **Second dollar measure:** Exness's own index gave almost identical results for H1 and H4.
- **Not re-run:** the app and engine test suites, because none of their code changed.

## 8. Limitations

- H3 and H5 have less proof that they can detect a real effect. The dry run did not plant a signal of their kind.
- The models are simple and linear. A more complex relationship could be missed.
- Decisions are made every 30 minutes from one-minute prices. A lead lasting only seconds would not be seen, and the one-minute entry delay could not have used it.
- Results within the minutes around major news were not tested separately.
- Yields are represented by OANDA's note prices, which are thin in Asian hours.
- Exness's archive spread is indicative and almost fixed, as Master 10R found. Real costs around news could be higher.
- FRED shows today's version of its figures. Later corrections cannot be ruled out.
- The 2025 period has now been used for these hypotheses. 2026 remains unopened for them.

## 9. Recommendation: stop

The dollar and yields help explain why gold **has moved**. They do not indicate where it goes next at a horizon ET Scalp could trade. I do not recommend building a strategy, filter or confirmation rule from this data.

## 10. Files and final status

| File | Purpose |
|---|---|
| `docs/MASTER-11-CROSS-MARKET-XAUUSD-RESEARCH.md` | This report |
| `research/master11/prep.py` | Builds the dollar and Treasury minute table |
| `research/master11/study.py` | Features, models, shuffled control, daily test |
| `research/master11/run.py` | Runs the 20 tests and marks them |
| `research/master11/check.py` | Second implementation |
| `research/master11/second_dollar.py` | Repeats H1 and H4 with Exness's dollar index |
| `research/master11/test_master11.py` | Tests |

`check.py` and `second_dollar.py` were written after the rules were fixed and affect no pass mark. Raw data and download scripts stay in the ignored `data/research-11` folder.

| Item | Status |
|---|---|
| Money spent | **None** |
| Subscriptions, trials or accounts created | None |
| Application, Worker, Durable Object or engine code changed | None |
| Risk settings, spread limit or execution assumptions changed | None |
| Strategies approved or reactivated | **None** |
| Bot started, trades placed or broker connected for orders | None |
| Deployed | Nothing |
| Branch | `feature/python-engine-foundation`; `main` untouched |

## Rules, fixed before any real result was seen

**Periods.** Develop on 2023 and 2024. Confirm once on 2025 with a frozen model. 2026 stays unopened.

**Prices.** Gold uses Exness quotes, repeated on OANDA quotes. The dollar is an index rebuilt from OANDA's six currency pairs with the published ICE weights. Yields use OANDA's 2-year and 10-year Treasury note prices, turned upside down, since a falling note price means a rising yield. If its download completes, Exness's own dollar index is a second dollar measure. It is for information and carries no pass mark.

**Timing.** One decision every 30 minutes in the Tokyo, London and New York sessions, with each session on its own local clock. A decision uses only one-minute candles that had already closed. Entry is one minute later. A cross-market price older than 15 minutes is treated as missing, and that decision is dropped from both models. Everything is flat by 16:45 New York.

**Method.** Two models forecast gold's next move: price alone, and price plus the added data. Each quarter of 2023 and 2024 is forecast from the other quarters. "Gain" is the extra share of movement explained.

**Price-only model.** Gold's last 30, 60 and 240 minutes, the day so far, position in the day's range, recent range, daily trend, and the last 30 minutes split by session and by how busy the market was.

| Test | Added to price | Compared with |
|---|---|---|
| **H1** dollar confirmation | Dollar moves over 30, 60 and 240 minutes, and gold's own move only when the dollar confirms it | Price alone |
| **H2** yield confirmation | The same for 2-year and 10-year yields | Price alone |
| **H3** divergence | The part of gold's move that the dollar and 10-year yield do not explain, over 30 and 240 minutes, and a flag for the largest 10% | Price alone |
| **H4** New York | Everything in H1 and H2, New York decisions only | Price alone, New York only |
| **H5** session differences | Separate dollar and yield effects for each session | Price plus one shared effect for all sessions |

"Confirms" means the dollar or yield moved the opposite way to gold. The models learn the direction and strength of each effect from the data. No inverse relationship is assumed. The usual response used in H3 comes from the previous 20 trading days only.

Each is tested over the next 30, 60 and 240 minutes: **15 direction tests**. There are 5 more:

- **H3, size of move** (3 tests): whether divergence forecasts how far gold moves. The control is the tougher price-only model from Master 10R.
- **H2, daily** (2 tests): whether changes in official 2-year, 10-year and inflation-adjusted 10-year yields forecast gold over the next 1 and 5 trading days. Develop on 2008 to 2024, confirm on 2025. A yield dated Monday is first used at Wednesday's open, which allows for next-day publication. This is background context, not a scalping signal.

**Trades.** The strongest 20% of forecasts become trades with the 04H execution rules, 5 points of slippage and the 55-point spread limit. OANDA fills are reported with and without the limit.

**A direction test passes only if all nine hold:**

1. The gain is above zero with a 99.7% interval, which allows for 15 tests.
2. It beats 99% of 200 runs with the dollar and yield days shuffled.
3. It is positive in 2023 and in 2024.
4. It is positive in every session. For H4, both during and after the London overlap.
5. It is still positive with cross-market data five minutes older.
6. It is positive on OANDA gold.
7. At least 300 trades (150 for H4), with average profit after costs above zero at 95%.
8. Its trades beat the control's trades.
9. In 2025 the gain is above zero at 95%, and trades are profitable after costs.

**Size-of-move tests** pass if the gain is above zero at 98.3% in development and at 95% in 2025, and positive in 2023 and 2024.

**Daily tests** pass if the gain is above zero at 97.5% in development and at 95% in 2025.

Results by session, overlap, year, calm or busy market, and strength of the gold-dollar link are reported for every test. They are descriptions, not extra chances to pass.

**Dry run.** Made-up data with no information failed all 15 direction tests, passing at most 2 of 9 marks. A signal planted in the dollar and yield moves passed all nine marks in H1, H2 and H4 at every horizon. It did not pass H3 or H5, which look for a divergence or a session difference that was not planted, so those two have less proof that they can find a real effect.
