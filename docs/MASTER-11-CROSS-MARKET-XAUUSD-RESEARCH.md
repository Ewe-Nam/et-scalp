# MASTER 11: Free cross-market XAUUSD research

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
