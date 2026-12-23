# Master 07: multi-day XAUUSD trend research

Historical research only. Nothing here is approved for trading, and nothing was
deployed or started.

## 1. Result

**Recommendation 3: reject the approach.** No multi-day rule showed an edge that
lasted outside the years it was developed on.

- Four fixed rules were tested on 2006 to 2015. Two passed every development mark:
  the slow trend (M1) and the pullback in a six-month trend (M3).
- **Both failed on 2016 to 2021**, losing 0.010 R and 0.043 R a trade after
  conservative financing. Neither beat simply holding the same side.
- **Holding longer did fix the spread problem.** Spread and slippage fell to about
  0.02 R a trade, from 0.06 to 0.17 R in Master 06. Financing takes some of it
  back, and what is left is not reliably positive.
- **Exness financing history could not be obtained**, so no verified net result
  exists for an Exness account. A reported Exness overnight fee would make every
  tested version lose in 2016 to 2021.
- **2022 to 2026 was not tested**, because no rule earned it.

This is not proof that gold has no trend effect. The sample could have missed a
small one (section 7). It does mean there is nothing here worth building.

The three retired strategies stay retired.

## 2. Price data

OANDA practice XAU_USD, 15-minute, separate bid and ask: 496,648 candles from
19 March 2006 to 18 December 2026. This is the earliest OANDA offers. Daily and weekly
bars were built from these.

| Check | Result |
|---|---|
| Duplicate, incomplete or out-of-order candles | None |
| Ask at or below bid, or impossible high and low | None |
| Missing weekdays, apart from Christmas and New Year's Day | 17, all on or next to public holidays |
| Longest gap | 76.5 hours, over two Christmas weekends |
| Weak spot | Thinner, wider quoting in the early years, with small stray weekend sessions |

**Market types covered**, by calendar year:

| Type | Years in the two opened periods |
|---|---|
| Rising (above +10%) | 2006*, 2007, 2009, 2010, 2011, 2017, 2019, 2020 |
| Falling (below -10%) | 2013 (-28%), 2015 (-10.3%) |
| Sideways | 2008, 2012, 2014, 2016, 2018, 2021 |

*2006 is from March. Falling years are few, and none is in the validation period.

A longer daily history with bid and ask was not found. The London benchmark price
site refused automated access. Only monthly averages go back further, used for the
side check in section 6.

## 3. Financing evidence

**Historical Exness swap rates were not found.** Exness's public pages show today's
figure only, its help centre led to a sign-in page, and no third-party page gave
dated gold values. The gaps below are real and were not filled with guesses.

| Item | What was found | Strength |
|---|---|---|
| Exness Standard, long | -2.37 USD an ounce, read on 22 and 23 December 2026 | Official [1], but **it does not say how many nights this covers** |
| Exness Standard, short | 0. Shorts earn nothing | Official [1] |
| Spread and commission | 0.20 USD an ounce average, no commission | Official [1] |
| Changes over time | Rates can change daily. A broker commission is included and can also change | Official [2] |
| Triple-swap day | Once a week. Wednesday for gold | Weekly: official [2]. Wednesday: other sites only [3] |
| Weekend and holidays | Charged Monday to Friday; the triple night covers the weekend; holidays can move it | Official [2] |
| Swap-free status | On by default, but can be withdrawn from people who regularly hold large positions overnight | Official [2] |
| Overnight administration fee | 250 USD a lot on gold, on top of or instead of swap. One site says 200 | **Other sites only** [3][4][5], not confirmed with Exness |
| Exness rates before December 2026 | Not found | |

At a price near 3,598 USD, the -2.37 figure means:

| If it covers | Yearly cost of a long |
|---|---|
| 5 nights, as OANDA charged that day for the holidays | 4.8% |
| 3 nights | 8.0% |
| 1 night | 24% |

**The best dated evidence is OANDA's own feed** [6], which goes back one year. In 46
readings, longs paid the Fed funds rate [7] plus 1.75% on average and shorts
received it less 0.74%. That is another broker and one year, so it is a model for
2006 to 2021, not a record.

The deciding case, F2, charges longs the Fed funds rate plus 4% (about 8.1% a year
today) and pays shorts nothing.

## 4. Development, 2006 to 2015

Holding limit A. R is the result divided by the amount risked.

| | M1 Slow trend | M2 Weekly continuation | M3 Pullback in trend | M4 Exhaustion |
|---|---|---|---|---|
| Trades (long / short) | 97 (64 / 33) | 120 (59 / 61) | 93 (67 / 26) | 21 (8 / 13) |
| **Net R, F2 [95%]** | **+0.035** [-0.119, 0.196] | **-0.045** [-0.136, 0.054] | **+0.172** [-0.052, 0.384] | **-0.145** [-0.476, 0.276] |
| Before financing, F0 | +0.071 | -0.033 | +0.206 | -0.126 |
| OANDA-fitted, F1 | +0.050 | -0.038 | +0.187 | -0.132 |
| Reported fee, F3 | -0.116 | -0.113 | +0.052 | -0.283 |
| Profit factor, F2 | 1.12 | 0.82 | 1.56 | 0.67 |
| Win rate, with max drawdown | 41%, 5.3 R | 53%, 8.4 R | 59%, 7.6 R | 38%, 6.2 R |
| Trading days held | 12.5 | 4.6 | 8.6 | 8.0 |
| Same side on every day, C1 | -0.028 | -0.035 | -0.033 | -0.059 |
| Always long, C2 | -0.105 | -0.038 | +0.125 | +0.145 |
| Limit B, longer hold | +0.056 | -0.011 | +0.046 | -0.303 |
| **Passed** | **Yes** | **No** | **Yes** | **No** |

- **M2:** a strong week did not lead to more of the same.
- **M4:** fading a stretched move lost, on too few trades to judge well. It failed
  the minimum of 30.

## 5. Validation, 2016 to 2021

Run once, for M1 and M3 only.

| | M1 Slow trend | M3 Pullback in trend |
|---|---|---|
| Trades (long / short) | 59 (43 / 16) | 63 (46 / 17) |
| **Net R, F2 [95%]** | **-0.010** [-0.170, 0.158] | **-0.043** [-0.245, 0.163] |
| Before financing, F0 | +0.040 | +0.002 |
| OANDA-fitted, F1 | +0.015 | -0.022 |
| Reported fee, F3 | -0.212 | -0.210 |
| Profit factor, F2 | 0.96 | 0.88 |
| Win rate, with max drawdown | 41%, 5.5 R | 51%, 10.8 R |
| Trading days held | 13.1 | 8.8 |
| Same side on every day, C1 | -0.007 | -0.005 |
| Always long, C2 | +0.180 | +0.008 |
| Limit B, longer hold | -0.070 | +0.081 |
| **Passed** | **No** | **No** |

- **The result does not rest on the financing assumption.** With no financing at
  all, M3 made nothing. M1 kept +0.040 R but still did worse than holding the same
  side on any day, which made +0.066 R.
- **M3's longer version was positive** (+0.081 R [-0.260, 0.409]). It was fixed in
  advance as a check, not the version judged. Its interval is wide and it made only
  +0.046 R in development, so choosing it now would be picking a result.

## 6. Both periods together

These pooled figures **flatter the rules**, because the first period is the one that
selected them.

| | M1 | M3 |
|---|---|---|
| Trades, and trades a year | 156, 10.6 | 156, 10.8 |
| Net R, F2 [95%] | +0.018 [-0.096, 0.138] | +0.085 [-0.075, 0.246] |
| Profit factor, F2 | 1.06 | 1.26 |
| Without the best three trades | -0.045 | +0.016 |
| Rising years | +0.065 (80) | +0.153 (96) |
| Falling years | +0.253 (22) | +0.191 (18) |
| **Sideways years** | **-0.148 (54)** | **-0.116 (42)** |
| Longs / shorts | +0.008 / +0.040 | +0.110 / +0.018 |

Both lose in sideways years, and those cannot be recognised until afterwards.

**Net R by year, F2 (trades)**

| Year | M1 | M3 | Year | M1 | M3 |
|---|---|---|---|---|---|
| 2006 | none | -0.73 (2) | 2014 | -0.08 (10) | +0.75 (4) |
| 2007 | +0.13 (12) | +0.33 (12) | 2015 | +0.07 (10) | +0.14 (4) |
| 2008 | -0.30 (10) | -0.30 (10) | 2016 | -0.01 (9) | -0.11 (10) |
| 2009 | -0.03 (12) | +0.43 (11) | 2017 | -0.23 (12) | -0.38 (9) |
| 2010 | +0.07 (13) | +0.37 (16) | 2018 | -0.03 (7) | -0.13 (10) |
| 2011 | +0.21 (10) | +0.12 (15) | 2019 | +0.21 (9) | -0.02 (18) |
| 2012 | -0.33 (8) | -0.50 (5) | 2020 | +0.15 (12) | +0.26 (13) |
| 2013 | +0.40 (12) | +0.20 (14) | 2021 | -0.12 (10) | +0.02 (3) |

**Did holding longer help?** Costs per trade in R, holding limit A, both periods in
order:

| | M1 | M3 |
|---|---|---|
| Spread and slippage | 0.018, 0.014 | 0.018, 0.019 |
| Financing, F2 | 0.037, 0.051 | 0.034, 0.046 |
| Financing, reported fee F3 | 0.187, 0.252 | 0.154, 0.213 |

Yes for the spread. But financing grows with every night, so it becomes the larger
cost, and the F3 fee alone is bigger than any validation result before costs.

**The 55-point limit** would have allowed 18 of M1's 156 trades and 18 of M3's.
It is unchanged. A multi-day strategy would hardly trade under it on OANDA's
spreads. Exness's quoted average of 0.20 USD would fit.

**Sizing:** risking 1% of an account needed a position worth about a quarter of it.

**Side check, 1975 to 2005.** Following the 12-month trend on monthly average prices
[8] made +0.56% a month before broker costs (t = 2.1), and +0.34% from 1981 to 2005
(t = 1.5), when always holding gold lost 0.46%. That fits published research finding
trend effects across many markets [9], although later work disputes how strong they
are [10]. It assumes shorts earn full interest, which Exness does not pay, and it
cannot promote a rule.

## 7. Limits of this research

- **Too few trades to detect a small edge.** At about 11 trades a year, this sample
  would reliably find an edge of about 0.17 R (M1) or 0.23 R (M3). Proving 0.10 R
  would take roughly 430 to 800 trades, which is **40 to 74 years** of gold alone.
  More testing on this market cannot settle it.
- **Financing is modelled**, not Exness history (section 3).
- **Few falling years**, and none in validation.
- **Not fully blind:** the broad path of gold was already known.
- Prices are OANDA's. Exness fills, spreads and stops would differ. The 5-point
  slippage is an assumption.
- The protocol did not name the case of passing development and then failing
  validation. It is treated as a rejection, because a required mark was missed.

## 8. Decision against the brief

| Requirement | M1 | M3 |
|---|---|---|
| Positive net expectancy after costs | Not in validation | Not in validation |
| Profit factor above 1 | Not in validation | Not in validation |
| Consistent across market types | No, loses in sideways years | No, loses in sideways years |
| Better than controls | Not in validation | Not in validation |
| Holds outside development | No | No |
| Large enough sample | No | No |

**Reject.** "More research" was considered. It would fit if a rule had passed and
only lacked proof. Here the rules failed, and no realistic amount of extra gold data
could settle a small edge.

If trend following is ever revisited, the published case for it rests on **many
markets traded together**, which also gives far more trades. That is a different
product from this one and is not proposed here.

**Worth confirming whatever happens next:** ask Exness support whether the overnight
administration fee applies to your account, and what one night costs on XAUUSD. It
affects any gold position held past the daily rollover.

## 9. Checks performed

| Check | Result |
|---|---|
| Rules and pass marks fixed before testing | Commit `0e905ac`, pushed before the first run |
| Second implementation, written separately from the raw files | All 805 trades match on dates, side and R |
| Signals recomputed with later bars removed | 1,975 compared, none changed |
| Random prices with no costs, 120 paths | All four rules average zero within error |
| Artificial trends planted in random prices | Trend rules turn positive, and the fading rule negative, as they should |
| Later periods opened early | No. Final period never analysed beyond data quality |
| Application test suites | Not run. No application code changed |

An earlier 12-path random test gave M1 -0.071 R, which looked like a possible fault.
The 120-path repeat gave +0.008 R, so it was chance.

The research scripts and OANDA data are in `data/research-07/`, which Git ignores.
Only this report was committed.

## 10. Sources

1. Exness, [XAUUSD page and trading calculator](https://www.exness.com/commodities/xauusd/)
2. Exness, [How swaps and overnight fees work](https://www.exness.com/blog/product/swaps-overnight-fees/), 16 December 2026
3. Rebate One, [Exness swap rates](https://rebt-one.com/broker/exness/swap/)
4. FastBull, [Exness review](https://www.fastbull.com/en/broker-reviews/exness-review), seen as a search summary only
5. Vestnorth, [Exness review](https://vestnorth.com/reviews/exness/), source of the 200 USD figure, seen as a search summary only
6. OANDA, [financing costs](https://oanda.com/uk-en/trading/financing-costs) and its public rate feed
7. Federal Reserve Bank of St. Louis, [DFF](https://fred.stlouisfed.org/series/DFF)
8. DataHub, [monthly gold prices](https://datahub.io/core/gold-prices)
9. Moskowitz, Ooi and Pedersen, [Time Series Momentum](https://papers.ssrn.com/abstract=2089463), 2012
10. Huang and others, 2020, seen as a search summary only

---

The section below is the protocol exactly as committed before testing.

## Protocol

Written and committed before any rule was run or any return was calculated. Only
candle quality, spreads and financing rates had been looked at.

### Data and splits

OANDA practice XAU_USD, 15-minute bid and ask, 19 March 2006 to 18 December 2026.
The trading day ends at 17:00 New York. Weekend bars are added to Monday.

| Split | Period | Opened |
|---|---|---|
| Development | 2006 to 2015 | First |
| Validation | 2016 to 2021 | Only for a rule that passes development, once |
| Final | 2022 to December 2026 | Only for a rule that passes validation, once |

Earlier bars may be used as history for an indicator. A trade whose maximum holding
period would cross the end of its split is not taken.

Not fully blind: the broad path of gold in these years is public knowledge, and
2023 and 2024 were used in Master 06.

### Rules

Daily bars use mid prices. C is the close, ATR the 20-day average true range, s the
standard deviation of the last 60 daily log returns, and Rn the log return over n
days. "Short" conditions mirror "long" ones. Every rule has two holding limits; **A
is the one that is judged**, B is a robustness check. Nothing else is varied.

| | M1 Slow trend | M2 Weekly continuation | M3 Pullback in a trend | M4 Trend exhaustion |
|---|---|---|---|---|
| Market condition | R252 and R63 agree in sign | Weekly return at least 1 x s x sqrt(5) | R126 at least 0.75 x s x sqrt(126) | R20 reached 2 x s x sqrt(20) in the last 5 days |
| Entry | Last trading day of the week | Last trading day of the week | Lowest close of the last 5 days is 1.5 ATR or more below the highest close of the last 20 | The market has stretched as above |
| Direction and confirmation | The shared sign | The week's direction | With the trend, once a close is above the previous day's high | Against the move, once a close is below the previous day's low |
| Stop | 3 ATR | 2.5 ATR | 2.5 ATR | 0.5 ATR beyond the 10-day extreme, held between 1.5 and 4 ATR |
| Invalidation (exit next day) | R63 changes sign | A close beyond the week's starting close | R126 changes sign | A close beyond the 10-day extreme |
| Longest hold, A / B | 20 / 60 days | 5 / 10 days | 10 / 20 days | 10 / 20 days |

**No trade** when: the rule already holds a position; there is not enough history;
the entry-day price is missing; or the spread at entry is above 5% of the stop
distance.

**Sizing:** each trade risks the same amount, 1 R, so the position shrinks as ATR
grows. R is measured from the fill to the stop.

None of these is the retired momentum-pullback, mean-reversion or breakout rule.
Those used 15-minute bars and held for hours. M3 shares the everyday word "pullback"
only: its trend is six months long and its pullback is measured in daily ATR.

### Execution

- A signal at the daily close is filled at the first bar from 02:00 New York on the
  next trading day (up to 05:00), avoiding the wide spreads just after 17:00.
- Buy at the ask, sell at the bid, plus the existing 5-point (0.05 USD) slippage
  assumption on every fill.
- Stops are checked on every 15-minute bar on the correct side of the spread. A gap
  through the stop fills at the worse opening price. Within a bar the stop comes
  first.
- The 55-point limit is not applied to the main result, in the replay only, and the
  result within it is shown separately. The limit itself does not change.

### Financing

Charged at 17:00 New York for every calendar day held (Wednesday counts three), on
the day's price. No verified Exness history exists, so four cases are used. DFF is
the published daily effective Fed funds rate.

| Case | Long pays, a year | Short receives, a year | Basis |
|---|---|---|---|
| F0 | 0 | 0 | Before financing |
| F1 | DFF + 1.75% | DFF - 0.74% | Fitted to 46 dated OANDA rates, December 2025 to December 2026 |
| **F2, decides** | DFF + 4% | 0, and pays 1% - DFF when DFF is below 1% | Conservative: Exness shows no credit to shorts |
| F3, stress | 0.07% of price each weekday night | Pays the same | A reported Exness fee of 250 USD a lot for overnight positions |

### Controls

- **C1:** same side, stop and holding limit, entered on every day of the split. It
  shows what the side alone earned.
- **C2:** always long, on the rule's own entry days. It shows whether choosing a
  direction helped.

### Pass marks (holding limit A, case F2)

1. **Development:** mean above 0 R; profit factor at least 1.1; at least 30 trades;
   better than C1 and C2; above zero in at least two of rising, falling and sideways
   years (10 or more trades each); and limit B also above 0 R.
2. **Validation,** then **final:** mean above 0 R, profit factor above 1, better than
   both controls.
3. **Proceed** needs all of that, plus at least 100 trades in validation and final
   together with a 98.75% interval above zero (95% shared over four rules).

A year is rising above +10%, falling below -10%, otherwise sideways. Intervals
resample whole calendar quarters 10,000 times.

- All passed: recommend a later implementation phase.
- Passed development and validation without the proof in 3: more research.
- None passed development: reject these rules, and state how small an edge the
  sample could have missed.

**Side check, cannot promote a rule:** monthly average gold prices for 1975 to 2005,
with a 12-month trend, one month skipped, before broker costs. It covers the long
fall after 1980 that OANDA's data does not.
