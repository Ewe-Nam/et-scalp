# Master 20: do stop-order clusters push XAUUSD further?

24 December 2026. Branch `feature/python-engine-foundation`. Paper research only: every trade here is **simulated**.
Rules were committed in `c357630` before any outcome was calculated. No application code, setting or risk control was changed. Nothing was deployed, started, approved or traded.

## Decision: FAIL

**Any push from a stop cluster is far smaller than the cost of trading it.** Price moved on by an average of 0.60 bp in the next hour. A round trip cost about 5.1 bp. (1 bp is 0.01% of price.)

Development failed one of its five conditions, so the study stopped as agreed. **2022 to 2026 was not downloaded or tested.** No strategy is proposed.

| Condition, fixed beforehand | Result over 60 minutes (95% range) | Met? |
|---|---|---|
| Beats ordinary levels, before costs | +1.39 bp (+0.10 to +2.69) | Yes, but fragile |
| Beats week-old books, before costs | +2.16 bp (+0.50 to +3.91) | Yes, but fragile |
| Ahead of round numbers and limit-heavy levels | +0.99 and +1.41 bp. Both ranges include zero | Yes |
| Ahead of ordinary levels in at least 3 of 4 years | 4 of 4. Every single-year range includes zero | Yes |
| **Above zero after costs** | **-4.79 bp (-5.61 to -3.94)** | **No** |

## What was tested

- 71,504 OANDA order books, every 20 minutes, February 2018 to December 2021, with one-minute bid and ask prices. Of the books requested, 2,074 (2.8%) were missing or empty.
- **Cluster:** at least 5 stop orders and at least 3 times the usual number, 0.05% to 0.5% from price.
- **Trade:** follow the move from the next minute, with a protective stop, for 60 minutes. One position at a time.
- **2,478 trades**, about 12 a week. Each was compared with the three most similar ordinary levels.

## Results after costs

| | Trades | Before costs, bp | After costs, bp |
|---|---|---|---|
| All | 2,478 | +0.60 | -4.79 |
| 2018 | 327 | +1.92 | -4.05 |
| 2019 | 521 | +0.26 | -4.36 |
| 2020 | 703 | +0.80 | -6.63 |
| 2021 | 927 | +0.18 | -3.90 |

The average trade lost 0.22 of the amount risked. 33% finished ahead and 37% were stopped out. The deepest adverse move inside the hour averaged 15.5 bp, against 17.1 bp in favour.

Every other version also lost after costs: 15 minutes (-4.89), 240 minutes (-4.56), 8 or more orders (-3.77), buys, sells, and each session. With **no slippage at all** the main result was still -4.17.

**Would today's lower costs rescue it?** Unlikely. OANDA's round trip was about 2.3 bp in 2026, the cheapest year measured. The main move of 0.60 bp, and even the top of its range at 1.59, is below that. Clusters of 8 or more orders moved 1.58 bp, also below it, though their range reaches 3.04. That version could not decide the result.

## How solid is the small advantage?

Not very. These checks were written **after** seeing the result and cannot change the verdict.

| Change | Minus ordinary levels, bp (95% range) |
|---|---|
| As fixed beforehand | +1.39 (+0.10 to +2.69) |
| Keep ordinary levels touched just after a cluster | +0.56 (-0.56 to +1.76) |
| Adjust for remaining differences in speed, distance and so on | +0.89 (-0.26 to +2.06) |
| 1 similar level instead of 3 | +0.64 (-1.20 to +2.39) |
| 5 similar levels | +1.60 (+0.40 to +2.82) |
| 10 similar levels | +1.31 (+0.21 to +2.45) |

The week-old book comparison weakens the same way, to +1.11 (-0.36 to +2.60). Part of the advantage also comes from comparison levels falling back slightly, not from clusters pushing on.
So the direction matches the theory, but this does not prove that stop orders move gold.

## Checks

- **Independent recheck** from the raw files, sharing no code: every trade found by both programs matched exactly, 44,755 in all. Rechecked averages: +0.60 before costs and -4.79 after.
- The recheck found 122 extra events, 12 of them clusters. The clusters all followed a short gap in quotes, where the written rule did not say how long a gap to allow. The others were not traced one by one. One ordinary level appeared only in the main study, and its cause was not confirmed.
- Tests for look-ahead, the 2-minute delay, fills, stops, mirrored trades and planted advantages: 8 passed.

## Limits

- The book shows OANDA clients only, a small part of the gold market. It is not market depth.
- Slippage of $0.05 a side is **assumed**. Spreads are recorded practice-account quotes, not fills.
- One-minute bars cannot show the first seconds after a touch. A push that lasts only seconds would be missed, though it would face the same costs.
- Five orders is a small cluster. **Master 19 overstated how common large ones are:** it counted levels at three times a usual level of only one or two orders.

## Recommendation

**Retire this idea.** Do not open 2022 to 2026 for it, and do not retune the cluster size. The eight-order result is the tempting one, but choosing it now would be picking a winner after the fact.

It was the only candidate that qualified in Master 19, so no tested mechanism is currently waiting for approval.

Full tables: [`research/stop-orders/TABLES.md`](../research/stop-orders/TABLES.md). Rules: [`PROTOCOL.md`](../research/stop-orders/PROTOCOL.md).
