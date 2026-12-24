"""Master 19.1. Which way round are the order labels? Only changes within the same 20 minutes, on the weeks Master 09 sampled.   python side.py"""
import json, os
import numpy as np, pandas as pd
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "research-09"); rng = np.random.default_rng(1)


def load(n): return {r["t"]: (r["p"], np.array(r["b"], float)) for r in json.load(open(os.path.join(D, n + ".json"))) if r.get("b") and r["p"]}


O, P = load("orderBook"), load("positionBook"); ts = sorted(set(O) & set(P)); A, B = [], []
for a, b in zip(ts, ts[1:]):
    if pd.Timestamp(b) - pd.Timestamp(a) != pd.Timedelta("20min"): continue
    p, q = O[a][0], O[b][0]
    if abs(q / p - 1) < .0005: continue
    uo = O[a][1][:, 1:]; uo = uo[uo > 0].min(); X, Y = P[a][1], P[b][1]; ux, uy = X[:, 1:][X[:, 1:] > 0].min(), Y[:, 1:][Y[:, 1:] > 0].min(); x, y = {round(z[0], 2): np.round(z[1:] / ux) for z in X}, {round(z[0], 2): np.round(z[1:] / uy) for z in Y}; lo, hi = min(p, q), max(p, q); up = q > p; swept = np.zeros(2)
    for z in O[a][1]:
        if lo * 1.0001 < z[0] < hi * .9999:
            o = np.round(z[1:] / uo); swept += o; k = round(z[0], 2)
            if k in x and k in y: A.append((a[:7], a[:10], up, *o, *(y[k] - x[k])))
    B.append((a[:7], a[:10], up, abs(q / p - 1) * 1e4, *swept, sum(v[0] for v in y.values()) - sum(v[0] for v in x.values()), sum(v[1] for v in y.values()) - sum(v[1] for v in x.values()), len(x)))
A = pd.DataFrame(A, columns="week day up ol os dL dS".split()); B = pd.DataFrame(B, columns="week day up move ol os dL dS n".split())


def fit(d, y, x):
    Z = np.c_[np.ones(len(d)), d[x].values]; return np.linalg.lstsq(Z, d[y].values, rcond=None)[0][1:3]


def line(d, y, x, n=1000):
    b = fit(d, y, x); days = [g for _, g in d.groupby("day")]; s = []
    for _ in range(n): s.append(fit(pd.concat([days[i] for i in rng.integers(0, len(days), len(days))]), y, x))
    s = np.array(s); r = lambda v, w: f"{v:+.3f} ({np.percentile(w, 2.5):+.3f} to {np.percentile(w, 97.5):+.3f})"; return f"per long order {r(b[0], s[:, 0])}  per short order {r(b[1], s[:, 1])}  difference {r(b[0] - b[1], s[:, 0] - s[:, 1])}"


print("1. New positions opened at the crossed level. Levels", len(A), "days", A.day.nunique())
for up in (True, False):
    for y, w in (("dL", "longs"), ("dS", "shorts")): print("  price", "rose" if up else "fell", "| new", w, line(A[A.up == up], y, ["ol", "os"]))
print("\n   by week, difference (own side minus other side), all four cases expected positive")
print(pd.DataFrame({w: {("rose " if u else "fell ") + n: round((lambda b: (b[0] - b[1]) * (1 if y == "dL" else -1))(fit(g[g.up == u], y, ["ol", "os"])), 3) for u in (True, False) for y, n in (("dL", "longs"), ("dS", "shorts"))} | {"levels": len(g)} for w, g in A.groupby("week")}).T.to_string())
print("\n2. Change in all open positions while orders were crossed, with the size of the move held fixed. Intervals", len(B))
for up in (True, False):
    for y, w in (("dL", "all longs"), ("dS", "all shorts")): print("  price", "rose" if up else "fell", "|", w, line(B[B.up == up], y, ["ol", "os", "move"]))
print("\n3. The two readings compared: do crossed stop-side orders close the opposite positions (buy and sell labels) or their own side (labels by trade direction)? Positive favours buy and sell")
for up, k, f in ((True, "ol", lambda d: d.dL - d.dS), (False, "os", lambda d: d.dS - d.dL)):
    d = B[B.up == up].assign(z=f); x = ["ol", "os", "move"]; i = ["ol", "os"].index(k); g = [q for _, q in d.groupby("day")]; s = [fit(pd.concat([g[j] for j in rng.integers(0, len(g), len(g))]), "z", x)[i] for _ in range(1000)]
    print("  price", "rose" if up else "fell", f"{fit(d, 'z', x)[i]:+.3f} ({np.percentile(s, 2.5):+.3f} to {np.percentile(s, 97.5):+.3f})", "by week", {w: round(fit(q, "z", x)[i], 2) for w, q in d.groupby("week")}, "days", len(g), "intervals", len(d))
