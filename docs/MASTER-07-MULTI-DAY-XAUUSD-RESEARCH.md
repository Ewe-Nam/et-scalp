# Master 07: multi-day XAUUSD trend research

Historical research only. Nothing here is approved for trading, and nothing was
deployed or started.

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
