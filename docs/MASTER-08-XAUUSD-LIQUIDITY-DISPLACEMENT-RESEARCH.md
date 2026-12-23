# Master 08: XAUUSD liquidity sweep and displacement research

Historical research only. Nothing here is approved for trading, and nothing was
deployed or started.

## Protocol

Written and committed before any trade result or price move after a signal was
calculated. Only data quality and the **number** of signals had been looked at. Two
definitions were changed on counts alone: an excursion cap on H3 was dropped, and an
outward surge no longer blocks the later failure of the same sweep.

### Known beforehand

- **2023 and 2024 are not fresh.** Master 06 tested a 15-minute sweep-and-rejection
  rule (-0.173 R) and a failed-breakout rule (-0.179 R) on them. H1 and H3 here are
  relatives of those. What is new: 5-minute structure, all three sessions, session
  highs and lows, displacement, acceptance, and a test of whether the level matters.
- So a pass on these years is weak evidence, and 2025 matters more than usual.

### Data

OANDA practice XAUUSD, one-minute bid and ask. Signals use completed 5-minute mid bars
built from them.

| Period | Use |
|---|---|
| December 2022 | Warm-up only |
| 2023 and 2024 | Development |
| 2025 | One look, only for a rule that passes development unchanged |
| 2026 | Not loaded. The research files are cut before it |

### Definitions

- **Day:** 17:00 to 17:00 New York. **D:** average range of the last 14 completed days.
- **ATR:** average high-low range of the 36 five-minute bars before the sweep bar.
- **Session of a bar:** New York (08:00 to 17:00 local) if open, else London (08:00 to
  17:00 local), else Tokyo (09:00 to 18:00 JST). So overlaps count once, for the
  session that opened last.
- **Levels at a session's open:** the previous day's high and low; plus the previous
  New York session's for Tokyo; today's Tokyo range so far for London; today's Tokyo
  and London ranges so far for New York. A level counts only if price has not traded
  beyond it since it formed.
- **Sweep:** the first 5-minute bar in the session to trade at least 0.02 D beyond a
  level. If one bar sweeps several, the farthest is used. Each level is swept once.
- **Closes beyond (n):** consecutive closes beyond the level from the sweep bar until the
  first close back on the inside. **Quick reclaim** is n of 0 to 2. **Attempted
  acceptance** is n of 3 or more.
- **Displacement:** over three bars, price moves at least 2.5 ATR from first open to last
  close, and that close is in the outer quarter of the three-bar range.

### Rules

Each sweep is followed for 30 bars.

| | H1 Sweep and rejection | H2 Sweep and displacement | H3 Failed sweep |
|---|---|---|---|
| Condition | Quick reclaim | A displacement ends within 6 bars of the sweep, counting the sweep bar | n of 3 to 24, so 15 minutes to 2 hours beyond, then a reclaim |
| Confirmation | A close at least 0.5 ATR inside, on the reclaim bar or the next two, with no new extreme | Its close is at least 0.5 ATR past the level, on the side it is moving to | As H1 |
| Direction | Against the sweep | With the displacement, whichever way it goes | Against the sweep |
| Stop | 0.5 ATR beyond the sweep's extreme | 0.5 ATR beyond the far end of the three bars | As H1 |

- Every stop is held between 0.15 D and 0.5 D.
- **No double counting.** H1 and H3 cannot come from the same sweep. A displacement back
  inside belongs to H2 or to H1/H3, whichever came first. An outward H2 and a later
  H1 or H3 are opposite trades, so both count.
- Last decision in New York is 14:45. One trade per rule per session, the first.

### Execution

Master 04H conventions, on one-minute bid and ask: entry at the first open after the
decision (at most 2 minutes later); buy at the ask, sell at the bid; 5 points of assumed
slippage on entries, stops and time exits; a gap fills at the gap; when a minute touches
both stop and target, the stop counts. A target fills at its price, never better.
Everything closes by 16:45 New York.

| Exit | Target | Longest hold |
|---|---|---|
| **A, judged** | 2 R | 4 hours |
| B | None | 4 hours |
| C | 1 R | 4 hours |
| D | 2 R | 2 hours |

That is 12 configurations and no others. The 55-point limit does not change. It would
leave almost no trades in 2024, so the main result lifts it in the replay only, and the
result within it is shown separately.

### Controls

- **C1, ordinary direction:** same side, clock time, stop in D and exit, on 40 other
  days within 60 days.
- **C2, does the level matter:** the same rules on false levels, moved 0.15 D and 0.30 D
  further out, where nothing in particular should rest.
- **C3, for H2, does the sweep matter:** the first displacement in each session that has no
  sweep in the 6 bars up to it.

### Pass marks for 2023 and 2024 (exit A)

1. Net expectancy above zero in each year, and profit factor above 1.
2. At least 100 trades in each year.
3. Better than C1, with the 95% interval of the difference above zero.
4. Better than C2, and for H2 better than C3.
5. Above zero in New York, in at least one other session, and for both longs and shorts.
6. Still above zero without its best month, and without its best 10 trades.
7. Exits B, C and D also above zero.

**2025:** the same marks for that year alone, with mark 3 as better than C1. The three
years together must also have a 98.3% interval above zero (95% shared over three rules).

At most one candidate. If none passes development, 2025 stays closed and rejection is
recommended.

### Diagnosis only, cannot pass or rescue a rule

What price does after sweeps by type; results by session, side, year, volatility, trending
or ranging market; and **higher-timeframe context**: with or against the daily trend (the
previous close above a rising 20-day average, or the mirror). Context counts as a material
improvement only if the 95% interval of with-trend minus against-trend is above zero, and
would then need new data.

Intervals resample whole days 10,000 times.
