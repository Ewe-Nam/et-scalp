# MASTER 10R: Zero-cost XAUUSD market data research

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
