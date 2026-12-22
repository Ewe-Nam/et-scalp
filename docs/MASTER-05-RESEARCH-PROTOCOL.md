# Master 05: research protocol

Written after the baseline was measured and **before any candidate was run**.
Paper trading and historical research only.

## Data

XAUUSD one-minute bid and ask, OANDA practice. Signals on 5m or 15m bars.

| Period | Dates | Use |
|---|---|---|
| Development | 2023 and 2024 | Any amount of research and parameter choice |
| Validation | 2025 | One look at one frozen candidate per strategy |
| Holdout | 1 January to 18 December 2026 | Opened once, only for candidates that pass validation |

The original strategies' results on all three periods were already published in
04G.1, 04G.2 and 04H. So the holdout is unseen **for candidates**, but the broad
behaviour of gold in 2025 and 2026 was known when this was written.

## Costs

Measured bid and ask on every fill, plus the assumed 5 points of slippage on
entries, stops and time exits. Positions are closed before 17:00 New York, so no
overnight financing arises. Commission is not modelled.

The desk's 55-point spread limit would leave almost no trades in 2025, so
candidates are measured with it lifted, in the replay only. The spread is still
paid in full. Results under the limit are reported beside them.

## Selection on development data

A configuration qualifies only if all of these hold:

1. Net expectancy is above zero in 2023 and in 2024 separately.
2. Profit factor is above 1 over the two years.
3. At least 100 trades in each year.
4. Configurations one grid step away are, on average, above zero too.

Of those that qualify, take the one with the highest worse-year expectancy. One
per strategy. If none qualifies, that strategy has no candidate and its later
periods are not opened for it.

## Validation and holdout

A candidate passes a period with net expectancy above zero, profit factor above
1, at least 100 trades, and a result that stays above zero without its best
month. The holdout also asks that the 95% interval, resampled by day, over
validation and holdout together lies above zero. Failing that, the result is
"not established", whatever its sign.

The number of configurations tried is reported, because the best of many is
flattered by chance.
