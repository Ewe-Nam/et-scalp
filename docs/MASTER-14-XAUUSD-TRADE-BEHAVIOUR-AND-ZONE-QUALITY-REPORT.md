# MASTER 14: XAUUSD trade behaviour and zone quality

## Plan, fixed before any new outcome was looked at

This is **exploratory**. 2023 and 2024 have been used in Masters 05, 06, 08, 10R, 11 and 13, and we already know how X4 and the zones performed overall. Nothing found here counts as validated. 2025 and 2026 stay closed.

### Records

Master 13 saved its trades in `data/research-13/dev.pkl`, but not the zones behind them. The zones are rebuilt with the original scripts, whose fingerprints match the Master 13 report. All 16,674 trades reproduce exactly. No definition, entry, stop or target is changed.

### Measures

- **R:** the trade's own stop distance. **D:** average daily range of the last 14 days.
- **Reaction:** measured on mid prices, so before costs, over the trade's window of up to 4 hours.
- **Meaningful reaction:** 0.5 R in favour before the stop. **Invalidation:** the stop is hit first.
- **Right:** 1 R in favour before the stop counts 1, the stop first counts 0, neither counts 0.5.
- **Outcomes compared with features:** result before costs with the original exit, and "right".

### Features, all known before entry

**Zones (22):** departure strength, length and candle size; base length; height; visit number; age; whether the departure broke the last H1 swing; whether the zone formed within 0.1 D of a daily or weekly extreme; and the 13 context features.

**X4 (23):** level within 0.02 D of a daily, weekly or H4 extreme; level age; break size; break candle body; time to retest; furthest move before the retest; overshoot before the change of character; wait for it; its candle size; the move off the extreme; and the context features.

**Context (13):** Tokyo, London, overlap and later New York; H4 trend; 20-day trend; trending or ranging over 48 hours; daily volatility; last-hour volatility against normal for that clock time; distance from daily and from weekly extremes; the last 24 hours' move; and the last hour's move into the zone.

### Judging a feature

- Rank relationship, with each **day** counted once.
- One adjustment for all features and outcomes in the family, by flipping day signs at random.
- The features are also tried **together**: fitted on one year, scored on the other, both ways.

A feature is called **well supported**, and may become a hypothesis, only if all of these hold:

1. Adjusted p below 0.05 in its family.
2. The same direction in 2023 and 2024.
3. For zones, the same direction on H4 and M15 zones. For X4, the same direction in plain retests where the feature exists.
4. Not equally present at false levels, moved 0.2 or 0.35 D away.
5. The same direction on OANDA prices.

At most three hypotheses, and none if none qualifies. No filter is added to turn a losing set into a winning one.

### Other questions

- **X4:** every trade listed; how much rests on the largest winners; whether the change of character selects better retests or only delays entry. That is checked by entering the same retests 53 minutes later, X4's median wait, without any confirmation.
- **Reactions:** all 32 tests, compared with ordinary entries (same side, clock time and stop on other days) and with false levels. One adjustment covers all 32 tests and four distances.
- **Failures:** each loser gets the first label that fits. **Cost only:** ahead before costs. **Noise stop:** stopped, then reached 1 R before falling a second R. **No reaction:** never 0.25 R ahead. **Weak reaction:** never 1 R ahead. **Reaction, then full reversal:** at least 1 R ahead first. The mix is compared with the losers among ordinary entries. These labels use the path after entry, so they are **hindsight** and cannot be used to trade.

### Checks already done, without looking at outcomes

| Check | Result |
|---|---|
| Rebuilt zones and X4 events match Master 13 | Yes, all |
| Look-ahead: data cut at 16 random moments | 999 events rebuilt, no feature changed |
| False alarms on 64 direction-free markets | A family raised one in 9% (zones) and 3% (X4) of markets. The target is 5% |
| Can it see a real difference? | A planted gap of 0.4 R between strong and weak zones was found 72% of the time. Smaller gaps can be missed |

### Script fingerprints

| Script | SHA-256 |
|---|---|
| `diag.py` | `96f0d9ffd74f5ca54591a3617e43a54d9445758d37e93bbb6d98eeec9ebc4ab9` |
| `bench.py` | `7f13e4a89af15795246043625abd390ede09b3914e36ba8a2b52515394250010` |
| `run.py` | `2d3e1218d6f88031710dbf6dcbb4f0012076fa8976e2be87cc5deece7e5ffdd2` |
