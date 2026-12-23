"""python research/continuation/report.py exness|oanda|oanda2026      prints every table"""
import os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib
from lib import HORIZONS, MIN, boot
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "research-17")
SLIP = 0.05
NAMES = dict(P="Full setup", B1="Random, matched", B2="M5 direction only", B3="M1 only, M5 not aligned", V1="V1 no efficiency test", V2="V2 stricter M5", V3="V3 deeper pullback",
             V4="V4 no slowing test", V5="V5 no tick confirmation", D3="Filled 3 s after", D5="Filled 5 s after", MISS="Never confirmed")
move = lambda h: lambda d: (d[f"m{h}"] / d.atr).values
usd = lambda h: lambda d: d[f"m{h}"].values
net = lambda h, slip=SLIP: lambda d: d[f"g{h}"].values - 2 * slip
ci = lambda r, k=3: f"{r[0]:+.{k}f} ({r[1]:+.{k}f} to {r[2]:+.{k}f})"


def right(d, h):
    x = d[f"m{h}"]; x = x[x.notna() & (x != 0)]; return 100 * (x > 0).mean()


def needed(d, h):
    """Accuracy needed to break even at this sample's own move sizes and costs."""
    x = d[d[f"m{h}"].notna()]; m = x[f"m{h}"]; cost = (m - x[f"g{h}"]).mean() + 2 * SLIP
    a, b = m[m > 0].mean(), -m[m < 0].mean(); return 100 * (b + cost) / (a + b)


def table(head, rows):
    print("\n| " + " | ".join(head) + " |\n|" + "---|" * len(head)); [print("| " + " | ".join(str(c) for c in r) + " |") for r in rows]


def portfolio(d, hold, cap=6):
    d = d[d[f"g{hold}"].notna()].sort_values("at"); live, took, refused = [], [], 0
    for r in d.itertuples():
        live = [x for x in live if x > r.at]
        if len(live) >= cap: refused += 1; continue
        live.append(r.at + hold * MIN); took.append((r.at + hold * MIN, getattr(r, f"g{hold}") - 2 * SLIP, len(live)))
    x = pd.DataFrame(took, columns=["end", "net", "open"]).sort_values("end"); e = np.r_[0, x.net.cumsum()]
    return len(x), refused, int(x.open.max()), round(x.net.sum()), round((np.maximum.accumulate(e) - e).max())


def show(R, N, periods, title):
    year = lambda d: pd.to_datetime(d["T"], unit="ms").dt.year
    cut = {p: {k: v[year(v).isin(y)] for k, v in R.items()} for p, y in periods.items()}
    print("\n##", title)
    n = pd.DataFrame(N["P"], index=[0]).iloc[0] if "P" in N else sum(pd.Series(x["P"]) for x in N.values()); print("\nP counts:", n.astype(int).to_dict())
    for p, c in cut.items():
        P = c["P"]; keys = [k for k in NAMES if k in c]
        print("\n#", p)
        table(["Entry", "Signals", "Right at 5 min", "Needed to break even", "Move, ATR", "Move, $", "Net $ after costs", "Up / down in 5 min, $"],
              [[NAMES[k], len(c[k]), f"{right(c[k], 5):.1f}%", f"{needed(c[k], 5):.1f}%", ci(boot([(c[k], 1)], move(5))), ci(boot([(c[k], 1)], usd(5))), ci(boot([(c[k], 1)], net(5))), f"{c[k].up5.mean():.2f} / {c[k].dn5.mean():.2f}"] for k in keys])
        table(["Full setup minus", *[f"{h} min" for h in HORIZONS]], [[NAMES[k], *[ci(boot([(P, 1), (c[k], -1)], move(h))) for h in HORIZONS]] for k in ("B1", "B2", "B3")])
        table(["Minutes", "Right", "Needed", "Move, ATR", "Move, $", "Net $"], [[h, f"{right(P, h):.1f}%", f"{needed(P, h):.1f}%", ci(boot([(P, 1)], move(h))), ci(boot([(P, 1)], usd(h))), ci(boot([(P, 1)], net(h)))] for h in HORIZONS])
        table(["Version, 99.2%", *[f"{h} min" for h in HORIZONS]], [[NAMES[k], *[ci(boot([(c[k], 1)], move(h), level=99.17)) for h in HORIZONS]] for k in keys if k[0] in "PV"])
        hr = (P["T"] % (1440 * MIN)) / (60 * MIN); g = {"Buys": P.side == 1, "Sells": P.side == -1, "London 07-12": hr < 12, "Overlap 12-16": (hr >= 12) & (hr < 16), "New York 16-19:30": hr >= 16,
             "Low volatility": P.vol < .8, "Normal": (P.vol >= .8) & (P.vol <= 1.25), "High volatility": P.vol > 1.25}
        table(["Group", "Signals", "Right at 5 min", "Move, ATR", "Net $", "Up / down $"], [[k, int(q.sum()), f"{right(P[q], 5):.1f}%", ci(boot([(P[q], 1)], move(5))), ci(boot([(P[q], 1)], net(5))), f"{P[q].up5.mean():.2f} / {P[q].dn5.mean():.2f}"] for k, q in g.items()])
        print(f"\nspread mean {P.spread.mean():.3f} median {P.spread.median():.3f}; over 0.55: {100 * (P.spread > .55).mean():.1f}%; ATR median {P.atr.median():.2f}; up/dn 30 min {P.up30.mean():.2f}/{P.dn30.mean():.2f}")
        print("slippage 0 / 0.05 / 0.10, net $ at 5 and 30:", [[round(np.nanmean(net(h, s)(P)), 3) for s in (0, .05, .1)] for h in (5, 30)])
        print("portfolio (taken, refused, most open, net $, worst fall $):", {h: portfolio(P, h) for h in (5, 30)})


if __name__ == "__main__":
    R, N = pd.read_pickle(os.path.join(OUT, sys.argv[1] + ".pkl"))
    show(R, N, {"2026 to 18 December": [2026]} if sys.argv[1] == "oanda2026" else {"Development, 2023 and 2024": [2023, 2024], "Repeat check, 2025": [2025]}, sys.argv[1])
