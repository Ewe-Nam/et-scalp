# MASTER 10R: Zero-cost XAUUSD market data research

## Result

**No free source gave ET Scalp a usable advantage beyond price. Recommendation: stop this line of research.**

| Question | Answer |
|---|---|
| 1. Does rising activity with a price move signal a sustained move? | No. The next move went the same way 48% to 50% of the time, busy or not |
| 2. Does high activity with little progress signal exhaustion? | No. About a coin toss, and it made the 2025 forecast worse |
| 3. Do spread and activity warn of poor conditions? | No. Exness's published spread hardly moves. OANDA's is already forecast by its own recent level |
| 4. Do sessions behave differently? | Activity levels do. None gave a usable direction signal |
| 5. Does COMEX open interest help? | No |
| 6. Does CFTC positioning help? | No |
| 7. Does combining sources help? | No. The combined model was worse than price alone |

One test passed: activity helped forecast **how far** gold would move, not which way. A tougher check removed most of that gain, and all of it in 2025 (section 4).

Money spent: **$0**. This is research on historical data, not a claim about any strategy's profitability.

## 1. Sources

### Used, without payment

| Source | Access | Coverage used |
|---|---|---|
| **Exness XAUUSD ticks** | Public zip files, no account | December 2022 to 2025, 37 months, 144 million quotes. Older and newer months exist |
| **OANDA XAU_USD candles** | Existing practice account, verified | One-minute for 2023 to 2025, daily from March 2006. Bid, ask and midpoint |
| **CFTC gold positioning** | The CFTC's official public data service, no account | 1,072 weekly reports from June 2006. Futures only, disaggregated |

### Unavailable or unsuitable

| Source | Reason |
|---|---|
| **CME daily gold volume and open interest** | The free page shows only the **last five trading days**. The older report archive asks for a CME login, which I did not create. CME offers daily history through its DataMine service |
| **Exness history inside MT5** | Your open MT5 terminal is logged in to a **FundedNext** account, not Exness. I read its server name and symbol list, saw this, and stopped. I did not switch accounts or read prices through it |

- **Open interest:** the CFTC report includes COMEX gold open interest weekly, so question 5 was tested with that.
- **MT5:** Exness demo history is cached on this computer in yearly files for 2018 to 2026. Their sizes suggest full one-minute data only from part-way through 2021. I could not check its tick volume or compare it with the archive. The archive is the same broker's own data, so this leaves little gap.

## 2. Data quality

| | Exness ticks | OANDA one-minute | CFTC |
|---|---|---|---|
| Time zone | UTC, milliseconds | UTC, start of minute | Report date, usually Tuesday |
| Bid and ask | Yes | Yes | Not applicable |
| Volume | None. Quote updates only | Count of price updates | Contracts held |
| Invalid or out of order | 0 | None found | None |
| Duplicates | 92,989 removed (0.06%) | 0 | 0 |
| Missing | Five gaps of 10 to 50 minutes. 4,490 minutes absent that OANDA has | 2,042 minutes absent that Exness has | None in 2023 to 2025 |
| Revisions | No statement found | No statement found | Figures may have been revised since first release |
| Terms | Offered publicly, described as "indicative". No licence text found | Private use. Rates must not be shared | US government publication |
| Free again later | Yes | While the practice account exists | Yes |

**Exness and OANDA agree on price.** One-minute changes correlate 0.990 to 0.994 with no time offset, and the typical gap is 0.02 to 0.06 USD. They also agree on when the market is busy (0.67 to 0.88 by year).

**CFTC reports are not always on time.** Of the 208 reports dated 2023 to 2025, 20 were late, some by about seven weeks. Assuming the normal Friday release would have used figures nobody had yet.

## 3. What the data shows

**The archive's Exness spread is almost fixed.** It is 0.112 to 0.125 USD nearly all the time, and only 1.1% of minutes show any change. In the October 2024 file it differs only by account type:

| Account type | Spread, USD |
|---|---|
| Raw Spread | 0.037 |
| No suffix (`XAUUSD`, used here) | 0.112 |
| Standard (`XAUUSDm`) | 0.160 |
| Standard Plus | 0.225 |

It looks like a price with a fixed markup, not a record of live dealing conditions. Real spreads around news could be wider.

**OANDA's spread is now far above the 55-point limit.**

| Year | Typical OANDA spread, USD | Minutes over the limit |
|---|---|---|
| 2023 | 0.55 | 50% |
| 2024 | 0.66 | 98% |
| 2025 | 0.91 | 99.7% |

ET Scalp's paper prices come from OANDA, so at that limit the desk would have refused almost every entry in those two years. I have not changed the limit.

**Activity mostly repeats price.** Quote activity and the size of the same minute's move have a rank correlation of 0.89. Typical Exness updates a minute rose from about 60 in 2023 to over 200 by late 2025, so raw counts from different years cannot be compared.

## 4. Test results

The rules were committed in `c145ad1` before these tests ran, and are unchanged below. "Gain" is the extra share of movement explained by adding the data, in percentage points. Zero or below means no help.

### Direction: 0 of 9 passed

Trades use Exness quotes, 2023 and 2024. R is the amount risked to the stop.

| Test | Horizon | Gain (99.4% interval) | Trades | Average R (95%) | Profit factor | Drawdown | 2025 gain | 2025 average R | Marks passed |
|---|---|---|---|---|---|---|---|---|---|
| Activity | 30 min | -0.04 (-0.12 to 0.04) | 2,870 | -0.032 (-0.047 to -0.017) | 0.81 | 95 R | 0.00 | -0.017 | 0 of 9 |
| | 60 min | -0.05 (-0.12 to 0.02) | 2,339 | -0.029 (-0.050 to -0.009) | 0.86 | 74 R | 0.02 | -0.007 | 0 |
| | 240 min | 0.01 (-0.12 to 0.14) | 1,052 | -0.061 (-0.116 to -0.001) | 0.85 | 69 R | -0.16 | 0.011 | 2 |
| Absorption | 30 min | 0.02 (-0.07 to 0.10) | 2,845 | -0.023 (-0.037 to -0.009) | 0.85 | 72 R | -0.13 | -0.031 | 1 |
| | 60 min | -0.01 (-0.05 to 0.04) | 2,346 | -0.022 (-0.043 to -0.002) | 0.89 | 65 R | -0.01 | -0.018 | 1 |
| | 240 min | -0.03 (-0.05 to 0.00) | 908 | -0.027 (-0.085 to 0.034) | 0.93 | 48 R | -0.03 | 0.009 | 1 |
| Combined | 30 min | -0.09 (-0.23 to 0.04) | 2,957 | -0.034 (-0.049 to -0.020) | 0.78 | 105 R | -0.14 | -0.025 | 0 |
| | 60 min | -0.17 (-0.35 to 0.00) | 2,292 | -0.034 (-0.055 to -0.012) | 0.84 | 87 R | -0.03 | -0.008 | 0 |
| | 240 min | -0.36 (-1.00 to 0.21) | 920 | -0.043 (-0.098 to 0.012) | 0.89 | 56 R | -0.45 | 0.022 | 0 |

- **There was nothing before costs either.** Average results before spread and slippage ran from -0.032 to +0.007 R.
- The small 2025 profits at 240 minutes had intervals that include zero. Price alone did better in that year, at 0.026 R.
- The price-only control lost too: -0.025, -0.026 and -0.028 R.

Average R by year and session:

| Test | Horizon | 2023 | 2024 | 2025 | Tokyo | London | New York |
|---|---|---|---|---|---|---|---|
| Activity | 30 | -0.031 | -0.032 | -0.017 | -0.045 | -0.032 | -0.028 |
| | 60 | -0.031 | -0.028 | -0.007 | -0.050 | -0.037 | -0.016 |
| | 240 | -0.056 | -0.065 | 0.011 | -0.068 | -0.022 | -0.090 |
| Absorption | 30 | -0.030 | -0.016 | -0.031 | -0.036 | -0.023 | -0.017 |
| | 60 | -0.031 | -0.013 | -0.018 | -0.030 | -0.051 | -0.006 |
| | 240 | -0.042 | -0.013 | 0.009 | -0.101 | -0.056 | 0.029 |
| Combined | 30 | -0.049 | -0.020 | -0.025 | -0.041 | -0.028 | -0.035 |
| | 60 | -0.044 | -0.022 | -0.008 | -0.041 | -0.037 | -0.028 |
| | 240 | -0.043 | -0.043 | 0.022 | -0.046 | -0.022 | -0.061 |

Session columns cover 2023 and 2024.

### Movement size: 2 of 3 passed, then failed a tougher check

| Horizon | Gain, 2023-2024 (98.3% interval) | Gain, 2025 (95%) | Result |
|---|---|---|---|
| 30 min | 1.50 (0.86 to 2.10) | 2.53 (1.70 to 3.34) | Passed |
| 60 min | 1.48 (0.72 to 2.17) | 2.61 (1.62 to 3.61) | Passed |
| 240 min | 0.74 (-0.02 to 1.52) | 3.21 (1.80 to 4.51) | Failed |

After seeing this, I asked whether activity knew something price did not, or whether my price-only model was too simple. This check was **not** in the original rules. I gave the price-only model four finer price measures: one-minute volatility, distance travelled, the last five minutes' range and the sum of one-minute ranges.

| Gain from activity | 30 min | 60 min | 240 min |
|---|---|---|---|
| Basic price model, 2023-2024 / 2025 | 2.46 / 1.14 | 2.51 / 0.94 | 1.39 / 0.77 |
| **Better price model, 2023-2024 / 2025** | **0.25 / 0.00** | **0.28 / -0.04** | **0.21 / 0.05** |
| Better price model, OANDA activity | 0.04 / -0.01 | 0.03 / -0.02 | 0.03 / -0.08 |

Activity was standing in for price detail. The movement forecast is real, but price supplies it for nothing.

### Execution cost: failed

Activity added -0.02 (-0.09 to 0.03) to the forecast of OANDA's next half-hour spread, and 0.02 (0.00 to 0.04) in 2025. The current spread, time of day and recent range already explain 92% to 95% of it.

### Weekly data: 0 of 6 passed

| Test | Horizon | Gain, 2008-2022 (99.2% interval) | Gain, 2023-2025 (95%) |
|---|---|---|---|
| Open interest | 5 days | -0.41 (-0.93 to 0.03) | -0.01 (-0.80 to 0.97) |
| | 20 days | -0.22 (-0.85 to 0.42) | -0.89 (-1.97 to 0.64) |
| Positioning | 5 days | -0.16 (-1.33 to 1.00) | 0.18 (-1.52 to 1.87) |
| | 20 days | -1.07 (-3.74 to 0.87) | 0.27 (-2.09 to 3.48) |
| Both | 5 days | -0.63 (-1.84 to 0.48) | 0.20 (-1.62 to 1.97) |
| | 20 days | -1.37 (-4.11 to 0.68) | -0.43 (-2.96 to 3.44) |

- 737 weeks for development and 155 for confirmation.
- Commercial positions largely mirror managed money (-0.82), so they were not tested separately.
- Extreme positioning did not predict reversals. After the highest 10%, gold rose about as much over the next 20 days as it normally did.

## 5. Does anything survive?

| | Association | Adds to price | Tradable after costs |
|---|---|---|---|
| Activity and direction | No | No | No |
| Activity and movement size | Yes | Not beyond a better price model | Not tested; it gives no direction |
| Activity and spread | Not measured separately | No | No |
| Open interest | No | No | Not tested, as the forecast failed |
| CFTC positioning | No | No | Not tested, as the forecast failed |

With OANDA's quotes every direction test was worse, at -0.085 to -0.118 R without the spread limit.

## 6. Checks

- **Tests:** 5 new tests passed. The 22 Master 10 tests, whose trade simulator is reused here, passed again. They cover data cleaning, report publication dates, and proof that later data cannot change a feature.
- **Dry run:** useless signals failed every mark and planted ones passed every mark.
- **Second implementation:** separately written code, with a simpler model, also found no direction gain at any horizon on Exness. On OANDA the largest was 0.02. It confirmed the movement-size gain against the basic price model.
- **Not re-run:** the app and engine test suites, because none of their code changed.

## 7. Limitations

- **Wording correction:** the rules say weekly development ran from 2009. The three-year ranking had enough history from June 2008, so it began there. The code was not changed.
- Quote counts are not trades. Genuine buying and selling volume was not tested, because no free source here provides it.
- The models are simple and linear. A complex relationship could be missed, though searching for one would raise the risk of a false find.
- The direction tests could detect a gain of roughly 0.1 points. Anything smaller would be unlikely to cover costs.
- 155 weeks is a small confirmation sample. A modest weekly effect cannot be ruled out.
- 2025 has now been used. 2026 remains unopened for these tests.
- Exness costs here are the archive's indicative figures, not measured fills on your account.

**Not covered by this brief:** Master 09 found that OANDA also serves its clients' order and position books free. They remain untested. I am recording that, not proposing it as a rescue for this result.

## 8. Recommendation: stop

None of these free sources justifies a new hypothesis or strategy. Quote activity repeats what price shows, and the weekly reports did not improve a price-only forecast.

I do not recommend returning to paid data on the strength of this result. It says nothing for or against genuine futures volume.

## 9. Files and final status

| File | Purpose |
|---|---|
| `docs/MASTER-10R-ZERO-COST-XAUUSD-DATA-RESEARCH.md` | This report |
| `research/master10r/exness.py` | Turns ticks into minutes and reports quality |
| `research/master10r/study.py` | Data joining, features, models, shuffled control |
| `research/master10r/run.py` | Runs the 19 tests and marks them |
| `research/master10r/check.py` | Second implementation and the tougher movement-size check |
| `research/master10r/test_master10r.py` | Tests |

Raw data, download scripts and checksums stay in the ignored `data/research-10r` folder.

| Item | Status |
|---|---|
| Money spent | **None** |
| Subscriptions, trials or accounts created | None |
| Trading systems, settings, limits or strategies changed | None |
| Bot started, trades placed or broker connected for orders | None |
| Deployed | Nothing |
| Approved strategies | **None.** All three originals remain retired |
| Branch | `feature/python-engine-foundation`; `main` untouched |

## Rules, fixed before any real result was seen

Committed before the tests were run on real activity or positioning data. Only data-quality checks and dry runs with made-up signals came first. The code is in [`research/master10r`](../research/master10r).

### What is compared

Every test asks the same thing: does a forecast that knows price **and** the added data beat the same forecast that knows only price? Both are one simple linear model with a fixed penalty. Nothing is tuned.

| Test | Question in the brief | Added data | Forecast | Count |
|---|---|---|---|---|
| Activity | 1, 4 | 30-minute quote activity against usual, times the price move, separately for Tokyo, London and New York | Direction and size of the next 30, 60 and 240 minutes | 3 |
| Absorption | 2 | A flag for busiest 20% of activity with the smallest 40% of movement, signed by the last 30 minutes and by the last four hours | Same | 3 |
| Combined | 7 | Both of the above, OANDA's own activity, and the CFTC figures | Same | 3 |
| Movement size | 1 | Activity over 30 minutes and four hours | High-low range of the next 30, 60 and 240 minutes, either direction | 3 |
| Execution cost | 3 | Activity | OANDA's average spread over the next 30 minutes | 1 |
| Open interest | 5 | Weekly change in COMEX gold open interest, alone and times the week's price move | Next 5 and 20 trading days | 2 |
| Positioning | 6 | Managed-money net position: three-year rank, weekly change, extreme 10% flag | Same | 2 |
| Both weekly sources | 7 | The two above | Same | 2 |

That is 19 tests. No others will be added.

### Why each is worth one test

- **Activity:** a move on heavy quoting may reflect wider participation than one on light quoting.
- **Absorption:** heavy quoting with no progress may mean one side is being met.
- **Movement size and cost:** knowing when the market will be fast or expensive is useful even without direction.
- **Weekly data:** the only free, official figures on who holds gold futures.

### Price-only control

- **Direction:** the last 30, 60 and 240 minutes and the day, position in the day's range, 30-minute range, daily trend, separate session effects, and the 30-minute move weighted by how unusual its range is. The last item matters because activity mostly mirrors range.
- **Movement size:** the usual size at that clock time, recent 30-minute and four-hour range, and unusual range.
- **Execution cost:** the current spread, the usual spread at that time, and recent range.
- **Weekly:** the last 5, 20, 60 and 250 trading days.

### Data and timing

- Prices and activity come from Exness ticks. OANDA is an independent repeat and supplies the spread test.
- Intraday: 2023 and 2024 for development, each quarter predicted from the others. 2025 is predicted once by the frozen model, for every test.
- Weekly: 2009 to 2022 for development, each year predicted from the others. 2023 to 2025 is predicted once. Three years alone hold too few weeks.
- 2026 stays closed.
- Intraday entry is one full minute after the decision. Everything is flat by 16:45 New York time.
- A CFTC report counts from the trading day after publication, normally the following Tuesday. The late reports of 2023 and 2025 use the CFTC's own dates. Reports from the 2013 and 2018-2019 shutdowns are left out.

### Simulated trades

Direction tests only. The Master 04H fills with 5 points of slippage and the 55-point limit, one position at a time, stop at 0.3 of the average daily range, on the strongest 20% of forecasts. Fills use Exness quotes, because OANDA's spread is over the limit in nearly all of 2024 and 2025. OANDA fills are reported with and without the limit.

### Pass marks

**Direction.** All nine are needed:

1. Beats price-only, with an interval that allows for nine tests (99.4%)
2. Beats 99% of 200 runs with whole days of the added data shuffled
3. Improves in both 2023 and 2024
4. Improves in every session
5. Still improves with five more minutes of delay
6. Improves when repeated on OANDA
7. At least 300 trades, and profit after costs with the 95% interval above zero
8. A better average trade than price-only
9. In 2025, beats price-only with the 95% interval above zero, and profits

**Movement size and execution cost.** Development interval above zero (98.3% for size, 95% for cost), improvement in both years and every session, and the 2025 interval above zero. A pass means the data is informative, not that it can be traded.

**Weekly.** Development interval above zero (99.2%), improvement in at least two thirds of years, and the 2023 to 2025 interval above zero. A pass would then need its own cost test.

**If no direction or weekly test passes, the recommendation is to stop.**

### Dry run with made-up activity on real prices

| Made-up activity | Result |
|---|---|
| Shuffled, no information (3 horizons) | Failed all nine marks each time |
| Planted information (3 horizons) | Passed all nine each time |
