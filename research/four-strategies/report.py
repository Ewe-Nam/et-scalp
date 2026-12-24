"""python research/four-strategies/report.py exness|oanda|oanda2026      prints every table"""
import os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib
from lib import boot, MIN, SLIP
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "research-18")
DECIDE = dict(A="A2", B="B1", C="C1", D="D2")
ci = lambda r, k=3: f"{r[0]:+.{k}f} ({r[1]:+.{k}f} to {r[2]:+.{k}f})"
mean = lambda d, k, level=95: boot([(d["T"], d[k], 1)], level=level)
gap = lambda a, c, k: boot([(a["T"], a[k], 1), (c["T"], c[k], -1)])
year = lambda d: pd.to_datetime(d["T"], unit="ms").dt.year


def fall(x):
    e = np.r_[0, np.cumsum(x)]; return (np.maximum.accumulate(e) - e).max()


def factor(x):
    return x[x > 0].sum() / -x[x < 0].sum()


def slipped(d, s):
    """F300 net R if slippage were s a side instead of 0.05."""
    return (d.F300 * d.R - 2 * (s - SLIP)) / (d.R + s - SLIP)


def table(head, rows):
    print("\n| " + " | ".join(head) + " |\n|" + "---|" * len(head)); [print("| " + " | ".join(str(c) for c in r) + " |") for r in rows]


def line(d, level=95):
    x = d.sort_values("T").F300.values
    return [len(d), f"{100 * (x > 0).mean():.0f}%", ci(mean(d, "F300g")), ci(mean(d, "F300", level)), f"{factor(x):.2f}", f"{fall(x):.0f}"]


def show(R, N, periods):
    n = {k: pd.DataFrame([x[k] for x in N.values() if k in x]).sum().astype(int).to_dict() for k in "ABCD"}
    for k in n: print(k, n[k])
    for p, ys in periods.items():
        r = {k: v[year(v).isin(ys)] for k, v in R.items()}; L = [k for k in "ABCD"]; print("\n#", p)
        table(["Strategy", "Trades", "Win", "Gross R", "Net R (98.75%)", "PF", "Fall R"], [[k, *line(r[k], 98.75)] for k in L])
        table(["", "minus K1 net", "minus K2 net", "minus deciding net", "minus K1 gross", "minus K2 gross", "minus deciding gross", "K1 net", "K2 net"],
              [[k, *[ci(gap(r[k], r[c], x)) for x in ("F300", "F300g") for c in (k + "K1", k + "K2", DECIDE[k])], f"{r[k + 'K1'].F300.mean():+.3f}", f"{r[k + 'K2'].F300.mean():+.3f}"] for k in L])
        table(["Version", "Trades", "Win", "Gross R", "Net R", "PF", "Fall R"], [[k, *line(r[k])] for k in sorted(r) if len(k) == 2])
        table(["Move, U", *[f"{h} min" for h in lib.LOOK], "right 5 min"], [[k, *[ci(mean(r[k], f"m{h}"), 2) for h in lib.LOOK], f"{100 * (r[k].m5[r[k].m5 != 0] > 0).mean():.1f}%"] for k in [*L, "A2", "B1", "C1", "D2"]])
        table(["Range over K1", "5", "15", "30"], [[k, *[f"{r[k][f'rng{h}'].mean() / r[k + 'K1'][f'rng{h}'].mean():.2f}" for h in (5, 15, 30)]] for k in L])
        E = [e for e in [*[f"F{h}" for h in lib.FIXED], "INV", "MOM", "TRAIL"] if e in r["A"]]
        table(["Exit net R", *E], [[k, *[f"{r[k][e].mean():+.3f}" for e in E]] for k in [*L, *[x + "K1" for x in L]]])
        table(["Exit gross R", *E], [[k, *[f"{r[k][e + 'g'].mean():+.3f}" for e in E]] for k in L])
        table(["Exit minus F300", *E], [[k, *[ci(mean(r[k].assign(z=r[k][e] - r[k].F300), "z")) for e in E]] for k in L])
        table(["held, min", *E], [[k, *[f"{r[k][e + 'h'].mean() / 60:.1f}" for e in E]] for k in L])
        h = lambda d: d["T"] % (1440 * MIN) / (60 * MIN); g = {"Buys": lambda d: d.side == 1, "Sells": lambda d: d.side == -1, "Asia": lambda d: h(d) < 7, "London": lambda d: (h(d) >= 7) & (h(d) < 12),
             "Overlap": lambda d: (h(d) >= 12) & (h(d) < 16), "New York pm": lambda d: h(d) >= 16, **{str(y): (lambda d, y=y: year(d) == y) for y in ys}}
        table(["Group", *[f"{k} {w}" for k in L for w in ("n", "gross", "net")]], [[w, *[c for k in L for d in [r[k][q(r[k])]] for c in (len(d), f"{d.F300g.mean():+.3f}", ci(mean(d, "F300")) if len(d) > 5 else "")]] for w, q in g.items()])
        table(["", "Risk $", "Spread $", "Over 0.55", "Cost R", "MFE", "MAE", "Stopped", "0 slip", "0.10", "0.20", "+3 s", "+5 s", "slow stop"],
              [[k, f"{d.R.median():.2f}", f"{d.spread.mean():.3f}", f"{100 * (d.spread > .55).mean():.0f}%", f"{(d.F300g - d.F300).mean():.3f}", f"{d.mfe.mean():.2f}", f"{d.mae.mean():.2f}", f"{100 * d.F300s.mean():.0f}%",
                *[f"{slipped(d, s).mean():+.3f}" for s in (0, .1, .2)], *[f"{r[f'{k}+{w}s'].F300.mean():+.3f}" if f"{k}+{w}s" in r else "n/a" for w in (3, 5)], f"{d.slow_stop.mean():+.3f}" if "slow_stop" in d else "n/a"] for k in L for d in [r[k]]])


if __name__ == "__main__":
    R, N = pd.read_pickle(os.path.join(OUT, sys.argv[1] + ".pkl"))
    show(R, N, {"2026 to 18 December": [2026]} if sys.argv[1] == "oanda2026" else {"Development, 2023 and 2024": [2023, 2024], "Repeat check, 2025": [2025]})
