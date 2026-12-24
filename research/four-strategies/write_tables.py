"""Prints the per-strategy tables used in docs/MASTER-17. python write_tables.py > file"""
import numpy as np, pandas as pd, os
import report as rp
from report import ci, mean, gap, year, fall, factor, DECIDE
G = {n: pd.read_pickle(os.path.join(rp.OUT, n + ".pkl"))[0] for n in ("exness", "oanda", "oanda2026")}
P = [("Exness 2023-24", "exness", [2023, 2024]), ("Exness 2025", "exness", [2025]), ("OANDA 2023-24", "oanda", [2023, 2024]), ("OANDA 2025", "oanda", [2025]), ("OANDA 2026", "oanda2026", [2026])]
cut = lambda k, src, ys: (lambda d: d[year(d).isin(ys)])(G[src][k]) if k in G[src] else None
star = lambda d: f"{d.F300.mean():+.3f} ({len(d)}{'*' if len(d) < 100 else ''})"
hour = lambda d: d["T"] % 86_400_000 / 3_600_000
for k in "ABCD":
    print(f"\n@@{k}1")
    rp.table(["", "Trades", "Win rate", "Gross R", "Net R (98.75% range)", "Profit factor", "Largest fall, R"], [[n, f"{len(d):,}", *rp.line(d, 98.75)[1:]] for n, s, y in P for d in [cut(k, s, y)]])
    print(f"\n@@{k}2")
    rp.table(["Net R, strategy minus", "Matched random (K1)", "Same time and side (K2)", f"Deciding comparison ({DECIDE[k]})"], [[n, *[ci(gap(cut(k, s, y), cut(c, s, y), "F300")) for c in (k + "K1", k + "K2", DECIDE[k])]] for n, s, y in P if n not in ("OANDA 2023-24", "OANDA 2025")])
    print(f"\n@@{k}3")
    g = {"Buys": lambda d: d.side == 1, "Sells": lambda d: d.side == -1, "Asia": lambda d: hour(d) < 7, "London": lambda d: (hour(d) >= 7) & (hour(d) < 12), "Overlap": lambda d: (hour(d) >= 12) & (hour(d) < 16), "New York pm": lambda d: hour(d) >= 16}
    Q = [P[0], P[1], P[4]]; rows = [["All", *[star(cut(k, s, y)) for _, s, y in Q]]] + [[w, *[star(d[f(d)]) for _, s, y in Q for d in [cut(k, s, y)]]] for w, f in g.items()]
    rp.table(["Net R (trades)", *[n for n, *_ in Q]], rows)
    e = G["exness"][k]; print("\nBy year on Exness: " + ", ".join(f"{y} {star(e[year(e) == y])}" for y in (2023, 2024, 2025)) + ".")
    print(f"\n@@{k}4")
    rp.table(["Version", "Trades 2023-24", "Gross R 2023-24", "Net R 2023-24", "Gross R 2025", "Net R 2025", "Net R 2026, OANDA"],
             [[v, f"{len(a):,}", ci(mean(a, "F300g")), f"{a.F300.mean():+.3f}", ci(mean(b, "F300g")), f"{b.F300.mean():+.3f}", f"{c.F300.mean():+.3f}" if c is not None else "needs ticks"] for v in (k, k + "1", k + "2", k + "3") for a, b, c in [[cut(v, s, y) for _, s, y in Q]]])
