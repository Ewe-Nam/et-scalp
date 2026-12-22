# Master 06: new XAUUSD strategy research

Historical research only. Nothing here is approved for trading.

## Protocol, fixed before any test

Written and committed before any rule below was run on any data.

### Data

XAUUSD one-minute and 15-minute bid and ask, OANDA practice.

| Period | Use |
|---|---|
| 2023 and 2024 | Exploration and selection |
| 2025 | One look, only at rules that passed 2023 and 2024 unchanged |
| 2026 | Not loaded. The research files are cut at 1 January 2026 |

Known beforehand: gold rose strongly in all three years, and the retired
strategies were already measured on 2025. A rule that is mostly long would look
good for that reason alone, so every rule is compared with a control.

### What every rule shares

- Decisions use completed 15-minute mid bars. Times are New York time. A day runs
  from 17:00 to 17:00.
- **D** is the average range of the last 14 completed days. Distances scale to it.
- Entry is the first one-minute open after the decision: ask for a long, bid for a
  short. Exits use the other side. Spread is paid as recorded, plus the assumed
  5 points of slippage on entries, stops and time exits. A gap through a stop
  fills at the gap. The adverse extreme of a minute comes first.
- One position at a time, at most one trade a day, nothing held past 16:45, so no
  overnight financing arises.
- Rules are written for a long. A short is the mirror image.

### Hypotheses

| | Behaviour | Why it might exist | Rule for a long | Stop | Time exit |
|---|---|---|---|---|---|
| H1 | Liquidity sweep and rejection | Stops rest beyond obvious extremes. Once they are filled, the pressure is gone | 03:00 to 12:00. A bar trades at least 0.02 D below the previous day's low or the overnight (18:00 to 03:00) low, on its first or second bar beyond it, and closes back above | 0.05 D beyond the sweep's extreme, at least 0.15 D | 16:45 |
| H2 | Failed breakout and reclaim | Traders who sold an accepted break are trapped and must buy back | 03:00 to 13:00. At least 4 closes in a row below the previous day's low, then a close back above it within 24 bars of the first | 0.05 D beyond the extreme, from 0.15 D to 0.5 D | 16:45 |
| H3 | Compression, then expansion | A quiet market holds back orders that arrive together | The previous day's range is the smallest of 7, or the overnight range is under 0.25 D. First close above the overnight high, 03:00 to 12:00 | 0.35 D | 16:45 |
| H4 | Session transition | Information traded in London is not fully priced when New York opens | At 08:30, the price is at least 0.25 D above the 03:00 price | 0.35 D | 16:45 |
| H5 | Regional flow by time of day | Physical buying in Asian hours, producer and fixing-related selling in London hours. Reported in published studies of gold | Long at 20:00 until 03:00. Short at 03:00 until 10:00. No price condition | 0.35 D | 03:00 or 10:00 |
| H6 | Higher-timeframe position, lower-timeframe confirmation | Slow investors adjust over weeks | Daily close above its 20-day average and that average is rising. At 03:00 the price is above the day's open | 0.5 D | 16:45 |
| H7 | Follow-through after a shock | A large surprise is absorbed over hours, not minutes | 08:30 to 11:00. A 15-minute bar with a range of at least 0.3 D closes in its top quarter | 0.35 D | 16:45 |

H5 counts as two rules, one for each side, and each may trade daily.

**How they differ from the retired strategies.** Those acted on 5-minute patterns,
with a 45-pip stop and a 45-minute limit. These act on daily structure or time of
day and aim for a share of the day's range. H1 and H2 trade against a break, which
no retired rule does. H4 to H6 use no short-term pattern. **H3 is the closest to a
retired strategy**: it counts as new only if compression itself adds something, so
it is also run on days without compression.

### What is run

For each rule, three exits: **A** the stop and the time exit only, **B** the same
with a target of twice the stop, **C** the stop 1.5 times as wide. That is 24
configurations and no others. A is the main one.

The opposite side of each rule is measured as a diagnosis. If it wins, that is a
question for new data, not a candidate.

**Control.** Each trade is compared with the same side, clock time, stop in D and
exit on 40 other days within 60 days of it. The difference is what the rule
itself adds, apart from gold's trend and the time of day.

H5 has no condition except the time, so that control would compare it with itself.
Its control is the same side for the same length of time, starting at a random
time of day. (Corrected before any test was run.)

Days with fewer than 60 of the usual 92 bars, such as holidays, are not used to
measure D, averages or the previous day.

### Passing 2023 and 2024

All of these, for exit A:

1. Net expectancy above zero in 2023 and in 2024.
2. Profit factor above 1.
3. At least 40 trades in each year.
4. Better than its control.
5. Average result before costs at least twice the cost.
6. Still above zero without its best month.
7. Exits B and C also above zero overall.

### Passing 2025

The same seven, on 2025 alone. A rule is **credible** only if the 95% interval of
its net result over all three years, resampled by day, is also above zero. At most
one is recommended. If none passes, none is.

With 24 configurations, about one in twenty would pass a 95% test by luck alone,
and that is stated beside any result.

### The 55-point limit

It is not changed. It would leave almost no trades after 2023, so results are
shown with it lifted in the replay, and separately within it.
