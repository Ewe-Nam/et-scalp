# Stop-order clusters: full output

Produced by the scripts here. bp = hundredths of a percent of price. Ranges are 95% unless stated.

## Development, rules fixed beforehand (`report.py dev`)
```
spaced clusters 2478 all 3440 | buys 1152 | pools {'plain': 22423, 'round': 4938, 'heavy': 3241, 'old': 2224}
medians: orders 7, distance 0.11%, wait 11 min, spread 3.98 bp, stop 19.8 bp, entry past level 0.02 bp

MAIN 60 min, bp. gross +0.60 (-0.39 to +1.59) | net -4.79 (-5.61 to -3.94) | net R -0.217 | stopped 37%
minus ordinary     gross +1.39 (+0.10 to +2.69)  net +2.08 (+0.88 to +3.23)  matched 2478/2478  control gross -0.79
   balance (cluster / control): d 0.001123/0.0009638, wait 11/10, vol 2.151/2.145, speed 3.266/2.84, ran 7.821/6.002, spread 3.984/3.986
minus old_book     gross +2.16 (+0.50 to +3.91)  net +1.79 (+0.44 to +3.19)  matched 2453/2478  control gross -1.57
minus round        gross +0.99 (-0.42 to +2.37)  net +1.63 (+0.40 to +2.82)  matched 2478/2478  control gross -0.39
minus limit_heavy  gross +1.41 (-0.37 to +3.22)  net +1.10 (-0.39 to +2.52)  matched 2447/2478  control gross -0.84

year  n  gross  net  minus ordinary (gross)
2018 327 +1.92 -4.05 +1.70 (-0.67 to +4.09)
2019 521 +0.26 -4.36 +1.42 (-1.24 to +4.15)
2020 703 +0.80 -6.63 +2.00 (-0.66 to +4.58)
2021 927 +0.18 -3.90 +0.80 (-1.50 to +3.10)

SECONDARY, 99% ranges, cannot decide
hold 15: gross +0.21 net -4.89 minus ordinary +0.89 (-0.08 to +1.85)
hold 60: gross +0.60 net -4.79 minus ordinary +1.39 (-0.38 to +3.09)
hold 240: gross +0.48 net -4.56 minus ordinary +0.42 (-3.35 to +4.04)
8 or more orders: n 1253 gross +1.58 net -3.77 minus ordinary +2.79 (+0.50 to +5.03)
buys: n 1152 gross +0.62 net -5.05 minus ordinary +1.30 (-1.04 to +3.47)
sells: n 1326 gross +0.58 net -4.56 minus ordinary +1.47 (-1.01 to +3.98)
Asia: n 634 gross +0.31 net -4.89 minus ordinary +0.99 (-1.27 to +3.35)
London: n 635 gross +0.33 net -4.92 minus ordinary +1.20 (-1.34 to +4.04)
New York: n 1209 gross +0.90 net -4.67 minus ordinary +1.71 (-1.68 to +4.80)
all touches, not spaced: n 3440 gross +0.32 net -5.04 minus ordinary +1.17 (-0.50 to +2.89)
slippage a side -> net bp: {0: -4.17, 0.05: -4.79, 0.1: -5.41, 0.2: -6.65}
best and worst inside the hour, bp: 17.1 -15.5
net without the best 5% of trades: -8.03

VERDICT dev
   yes beats ordinary levels
   yes beats week-old books
   yes ahead of round numbers
   yes ahead of limit-heavy levels
   yes ahead of ordinary levels in enough years
   NO  above zero after costs
FAIL
```

## Written after the result (`after.py`), cannot change the verdict
```
clusters also marked by the week-old book, same minute: 4.0%
minus week-old books, overlaps kept +1.11 (-0.36 to +2.60) 2453
minus ordinary, no controls dropped +0.56 (-0.56 to +1.76) 2478
ordinary touches from a book that also had a cluster touch: 3% of controls
minus ordinary, remaining differences in the five features removed +0.89 (-0.26 to +2.06)
controls per cluster 1 +0.64 (-1.20 to +2.39)
controls per cluster 5 +1.60 (+0.40 to +2.82)
controls per cluster 10 +1.31 (+0.21 to +2.45)
round trip cost, bp by year: {2018: 5.74, 2019: 5.13, 2020: 6.11, 2021: 4.08} all 5.1
net without the stop -4.50
8 or more orders, gross +1.58 (+0.17 to +3.04)
clusters a week 12.1 | net wins 33%
```

## Independent recheck (`check.py dev 2018-02 2021-12`)
```
cluster study 3440 recheck 3452 same 3440 different result 0 one side only 12
heavy study 4547 recheck 4557 same 4547 different result 0 one side only 10
plain study 27198 recheck 27273 same 27197 different result 0 one side only 77
round study 6155 recheck 6169 same 6155 different result 0 one side only 14
old study 3416 recheck 3425 same 3416 different result 0 one side only 9
spaced 2486 gross +0.5953 net -4.7947
minus plain +1.3434 matched 2486
minus old +2.1295 matched 2461
minus round +0.9743 matched 2486
minus heavy +1.3690 matched 2455
```
