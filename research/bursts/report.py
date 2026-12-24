"""python research/bursts/report.py exness|oanda     prints every table"""
import os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib
from lib import boot, SLIP
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "research-19")
KINDS = list(lib.BURSTS); NAMES = dict(S5="5 s", S15="15 s", S60="60 s", S180="180 s")
ci = lambda r, k=3: f"{r[0]:+.{k}f} ({r[1]:+.{k}f} to {r[2]:+.{k}f})"
mean = lambda d, v, level=95: boot([(d["T"], d[v] if isinstance(v, str) else v, 1)], level=level)
gap = lambda a, b, v, level=95: boot([(a["T"], a[v], 1), (b["T"], b[v], -1)], level=level)
year = lambda d: pd.to_datetime(d["T"], unit="ms").dt.year
fall = lambda x: (lambda e: (np.maximum.accumulate(e) - e).max())(np.r_[0, np.cumsum(x)])
factor = lambda x: x[x > 0].sum() / -x[x < 0].sum()
slipped = lambda d, s: (d[lib.MAIN] * d.R - 2 * (s - SLIP)) / (d.R + s - SLIP)
sem2 = lambda d, v: f"{d[v].mean():+.3f}"


def table(head, rows):
    print("\n| " + " | ".join(head) + " |\n|" + "---|" * len(head)); [print("| " + " | ".join(str(c) for c in r) + " |") for r in rows]


def sessions(d):
    t = pd.to_datetime(d["T"], unit="ms", utc=True); h = lambda z: t.dt.tz_convert(z).dt.hour
    l, n = h("Europe/London").between(8, 16), h("America/New_York").between(8, 16)
    return {"Tokyo": h("Asia/Tokyo").between(9, 17), "London": l, "New York": n, "London and New York overlap": l & n}


def show(R, L, N, periods):
    for p, ys in periods.items():
        r = {k: v[year(v).isin(ys)] for k, v in R.items()}; l = {k: v[year(v).isin(ys)] for k, v in L.items()}; print("\n#", p); q = lambda k: r[k, "NOW"]
        days = len(set(l["S5"]["T"] // 86_400_000)); hrs = sum(n["active_hours"] for m, n in N.items() if int(m[:4]) in ys); print("days", days, "active hours", round(hrs))
        table(["Bursts", "Found", "a day", "Flipped", "Ratio", "Size $ med / 90%", "Extra after T, D: med / mean / 75% / 90%", "Extra flipped mean", "s to peak med / 75% / 90%", "s to end med", "Under 0.1 D more", "flipped", "used share at T"],
              [[k, len(a), f"{len(a) / days:.1f}", len(f), f"{len(a) / len(f):.2f}", f"{a.D.median():.2f} / {a.D.quantile(.9):.2f}", " / ".join(f"{v:.2f}" for v in (a.extra.median(), a.extra.mean(), a.extra.quantile(.75), a.extra.quantile(.9))), f"{f.extra.mean():.2f}",
                " / ".join(f"{a.peak.quantile(v):.0f}" for v in (.5, .75, .9)), f"{a.end.median():.0f}", f"{100 * (a.extra < .1).mean():.0f}%", f"{100 * (f.extra < .1).mean():.0f}%", f"{100 * (1 / (1 + a.extra)).mean():.0f}%"] for k in KINDS for a, f in [(l[k], l[k + "~"])]])
        table(["NOW", "Trades", "Race %", "minus K2, points", "Win", "Gross R", "Net R 98.75%", "PF", "Fall R", "Hold s", "Stopped", "MFE", "MAE", "Risk $", "Spread $"],
              [[k, len(d), ci(mean(d, d.race * 100), 1), ci(boot([(d["T"], d.race * 100, 1), (r[k, "K2"]["T"], r[k, "K2"].race * 100, -1)]), 1), f"{100 * (d.F120 > 0).mean():.0f}%", ci(mean(d, "F120g")), ci(mean(d, "F120", 98.75)), f"{factor(d.F120):.2f}", f"{fall(d.sort_values('T').F120.values):.0f}",
                f"{d.F120h.mean():.0f}", f"{100 * d.F120s.mean():.0f}%", f"{d.mfe.mean():.2f}", f"{d.mae.mean():.2f}", f"{d.R.median():.2f}", f"{d.spread.mean():.3f}"] for k in KINDS for d in [q(k)]])
        table(["Move $ after fill", *[f"{h} s" for h in lib.MOVES]], [[k, *[ci(mean(q(k), f"m{h}")) for h in lib.MOVES]] for k in KINDS])
        table(["Move, share of D", *[f"{h} s" for h in lib.MOVES]], [[k, *[ci(mean(q(k), q(k)[f"m{h}"] / q(k).D)) for h in lib.MOVES]] for k in KINDS])
        table(["NOW minus", *[f"{c} {w}" for w in ("gross", "net") for c in ("K1", "K2", "K3", "K4")]], [[k, *[ci(gap(q(k), r[k, c], v)) for v in ("F120g", "F120") for c in ("K1", "K2", "K3", "K4")]] for k in KINDS])
        table(["Entry", "Trades", "of bursts", "Late, D", "Late > .25 D", "Race %", "Useful", "Left $ in 5 min", "Gross R 99.75%", "Net R", "Gross - K2", "Spread only R", "Move 120 s $", "3 s net", "5 s net", "Win", "PF", "MFE", "MAE"],
              [[f"{k} {e}", len(d), f"{100 * len(d) / max(len(q(k)), 1):.0f}%", f"{d.late.mean():+.2f}", f"{100 * (d.late > .25).mean():.0f}%", f"{100 * d.race.mean():.1f}", f"{100 * d.useful.mean():.0f}%", f"{d.best5.mean():.2f}", ci(mean(d, "F120g", 99.75)), ci(mean(d, "F120")), ci(gap(d, r[k, "K2"], "F120g")), f"{slipped(d, 0).mean():+.3f}", ci(mean(d, "m120")),
                *[f"{r[k, f'{e}+{w}'].F120.mean():+.3f}" if (k, f"{e}+{w}") in r else "n/a" for w in (3, 5)], f"{100 * (d.F120 > 0).mean():.0f}%", f"{factor(d.F120):.2f}", f"{d.mfe.mean():.2f}", f"{d.mae.mean():.2f}"] for k in KINDS for e in lib.ENTRIES for d in [r[k, e]] if len(d) > 1])
        table(["Delay, gross / net", "1 s", "3 s", "5 s"], [[k, *[f"{a.F120g.mean():+.3f} / {a.F120.mean():+.3f}" for w in ("", "+3", "+5") if (k, "NOW" + w) in r for a in [r[k, "NOW" + w]]]] for k in KINDS])
        for lab, v in (("Exit net R", ""), ("Exit gross R", "g"), ("held s", "h")): table([lab, *lib.EXITS], [[k, *[f"{q(k)[e + v].mean():+.3f}" if v != "h" else f"{q(k)[e + v].mean():.0f}" for e in lib.EXITS]] for k in KINDS])
        table(["Stopped %", *lib.EXITS], [[k, *[f"{100 * q(k)[e + 's'].mean():.0f}" for e in lib.EXITS]] for k in KINDS])
        table(["Exit net, K2", *lib.EXITS], [[k, *[f"{r[k, 'K2'][e].mean():+.3f}" for e in lib.EXITS]] for k in KINDS])
        table(["Exit minus F120", *lib.EXITS], [[k, *[ci(mean(q(k), q(k)[e] - q(k).F120)) for e in lib.EXITS]] for k in KINDS])
        table(["Slippage a side, net R", "0", "0.05", "0.10", "0.20", "slow stop", "Break-even move $ at 0 / .05 / .10 / .20", "Average move $"], [[k, *[f"{slipped(d, s).mean():+.3f}" for s in (0, .05, .1, .2)], f"{d.slow.mean():+.3f}", " / ".join(f"{d.spread.mean() + 2 * s:.2f}" for s in (0, .05, .1, .2)), f"{d.m120.mean():+.3f}"] for k in KINDS for d in [q(k)]])
        G = lambda d: {**{str(y): year(d) == y for y in ys}, "Buys": d.side == 1, "Sells": d.side == -1, **sessions(d), "Low volatility": d.band == 0, "Medium": d.band == 1, "High": d.band == 2, **{w: pd.to_datetime(d["T"], unit="ms").dt.dayofweek == n for n, w in enumerate(("Monday", "Tuesday", "Wednesday", "Thursday", "Friday"))}}
        table(["Group", *[f"{k} {w}" for k in KINDS for w in ("n", "gross", "net")]], [[g, *[c for k in KINDS for d in [q(k)[G(q(k))[g]]] for c in (len(d), f"{d.F120g.mean():+.3f}", ci(mean(d, "F120")) if len(d) > 10 else "-")]] for g in G(q("S5"))])
        out = []
        for k in KINDS:
            d = q(k); v = np.sort(d.F120.values)[::-1]; n1 = max(1, len(v) // 100); day = d.groupby(d["T"] // 86_400_000).F120.sum(); w = v[v > 0]
            out.append([k, f"{v.sum():.0f}", f"{v[10:].mean():+.3f}", f"{v[n1:].mean():+.3f}", f"{100 * w[:max(1, len(w) // 10)].sum() / w.sum():.0f}%", f"{100 * (day > 0).mean():.0f}%", f"{d.D.quantile(.9):.2f}", ci(mean(d[d.D >= d.D.quantile(.9)], "F120g")), f"{d[d.D >= d.D.quantile(.9)].F120.mean():+.3f}"])
        table(["", "Total R", "less best 10", "less best 1%", "best 10% of winners' share of gains", "days up", "largest tenth, D from", "their gross", "their net"], out)


if __name__ == "__main__":
    R, L, N = pd.read_pickle(os.path.join(OUT, sys.argv[1] + ".pkl")); show(R, L, N, {"Development, 2023 and 2024": [2023, 2024], "Validation, 2025": [2025]})
