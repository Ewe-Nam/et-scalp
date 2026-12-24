"""Second implementation from PROTOCOL.md: raw files, plain loops, no code from lib.py.   python check.py dev 2018-02 2021-12"""
import csv, gzip, json, math, os, statistics as st, sys
from concurrent.futures import ProcessPoolExecutor
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "research-21"); NY = ZoneInfo("America/New_York"); M = 60_000
def shift(m, k): y, n = map(int, m.split("-")); q = y * 12 + n - 1 + k; return f"{q // 12}-{q % 12 + 1:02d}"
def ny(t): z = datetime.fromtimestamp(t / 1000, timezone.utc).astimezone(NY); return z.hour * 60 + z.minute
def load(months):
    q = {}
    for m in months:
        f = os.path.join(D, f"m1_{m.replace('-', '_')}.csv")
        if os.path.exists(f):
            for r in csv.reader(open(f)):
                if r[0] != "time": q[int(r[0])] = tuple(map(float, r[1:]))                       # bid o h l c, ask o h l c
    return q
def mid(b, k): return (b[k] + b[k + 4]) / 2
def book(m): return json.loads(gzip.open(os.path.join(D, "books", m.replace("-", "_") + ".json.gz")).read())
def classify(prices, width, buys, sells, p0):
    near = [i for i, p in enumerate(prices) if abs(p / p0 - 1) <= .01]
    if len(prices) < 50 or len(near) < 10: return []
    S = [b if p > p0 else s for p, b, s in zip(prices, buys, sells)]; L = [s if p > p0 else b for p, b, s in zip(prices, buys, sells)]
    ms, ml = max(1, st.median(S[i] for i in near)), max(1, st.median(L[i] for i in near)); kind = ["cluster" if s >= 5 and s >= 3 * ms else "heavy" if l >= 5 and l >= 3 * ml else "" for s, l in zip(S, L)]; out = []
    for i, p in enumerate(prices):
        side = 1 if p > p0 else -1; at = p if side == 1 else p + width; d = side * (at / p0 - 1)
        if not .0005 <= d <= .005: continue
        k = [kind[i]] if kind[i] else []
        if not kind[i] and not (i and kind[i - 1]) and not (i + 1 < len(kind) and kind[i + 1]) and S[i] < 2 * ms: k = ["plain"] + (["round"] if min(p % 5, 5 - p % 5) < width / 2 + 1e-9 else [])
        out.append((d, side, at, k))
    return sorted(out)
def touches(q, use, lv, p0):
    """First bar reaching each level, in time order then distance."""
    bars = [(n, q[use + n * M]) for n in range(20) if use + n * M in q]; seen, busy = {}, set(); hits = []
    for d, side, at, kinds in lv:
        for n, b in bars:
            if side * ((mid(b, 1) if side == 1 else mid(b, 2)) - at) >= 0: hits.append((n, d, side, at, kinds)); break
    for want in ("cluster", "heavy", "plain", "round"):
        c = sorted((h for h in hits if want in h[4]), key=lambda h: h[:2])
        if not c: continue
        n, d, side, at, _ = c[0]
        if want in ("plain", "round") and (n, side) in busy: continue
        if want in ("cluster", "heavy"): busy.add((n, side))
        seen[want] = (use + n * M, side, at, d)
    return seen
def trade(q, T, side, at, p0, use):
    e = T + M
    if e not in q or not (ny(e) + 60 < (17 * 60 if ny(e) < 17 * 60 else 41 * 60)): return
    b = q[e]; pay = (b[4] if side == 1 else b[0]) ; room = max(abs(at - p0), .0015 * pay); price = pay + .05 * side; quit_ = b[0] if side == 1 else b[4]; stop = quit_ - side * room
    x = next((e + k * M for k in range(60, 66) if e + k * M in q), None)
    if x is None: return
    fill = None
    for t in range(e, x, M):
        if t in q:
            w = q[t][2] if side == 1 else q[t][5]
            if side * (w - stop) <= 0: o = q[t][0] if side == 1 else q[t][4]; fill = stop if t == e or side * (o - stop) > 0 else o; break
    if fill is None: fill = q[x][0] if side == 1 else q[x][4]
    back = [use - k * M for k in range(1, 400) if use - k * M in q][:61]
    if len(back) < 61 or back[59] < use - 71 * M: return
    c = [mid(q[t], 3) for t in reversed(back)]; vol = st.stdev(math.log(c[i] / c[i - 1]) for i in range(1, 61)) * 1e4
    if vol <= 0: return
    h = q[T]; return dict(entry=e, g=side * (mid(q[x], 0) / mid(b, 0) - 1) * 1e4, n=(side * (fill - price) - .05) / price * 1e4, vol=vol, ran=side * (mid(q[use], 0) / mid(q[back[59]], 0) - 1) * 1e4, speed=(mid(h, 1) - mid(h, 2)) / mid(h, 0) * 1e4 / vol)
def month(m):
    q = load([shift(m, -1), m] + ([shift(m, 1)] if m != sys.argv[3] else [])); prev = {}
    for k in (shift(m, -1), m):
        if os.path.exists(os.path.join(D, "books", k.replace("-", "_") + ".json.gz")): prev.update({b[0]: b for b in book(k)})
    out = []
    edge = max(t for t in load([m]))
    for t, p, width, _, lv in book(m):
        use = t + 2 * M
        if use not in q or sum(use + n * M in q and use + n * M <= edge for n in range(20)) < 15 or 930 <= ny(use) < 1140: continue
        p0 = mid(q[use], 0); jobs = [("", lv, width, 1)]; o = prev.get(t - 7 * 1440 * M)
        if o: jobs.append(("old", o[4], o[2], p0 / o[1]))
        for tag, rows, wd, f in jobs:
            unit = min(v for r in rows for v in r[1:] if v > 0); got = touches(q, use, classify([r[0] * f for r in rows], wd * f, [round(r[1] / unit) for r in rows], [round(r[2] / unit) for r in rows], p0), p0)
            for kind, (T, side, at, d) in got.items():
                if tag and kind != "cluster": continue
                r = trade(q, T, side, at, p0, use)
                if r: out.append(dict(r, kind=tag or kind, T=T, side=side, d=d, wait=(T - use) // M + 1))
    return out
def group(r):
    z = datetime.fromtimestamp(r["entry"] / 1000, timezone.utc); h = ny(r["entry"]) // 60; return z.year, (z.month - 1) // 3, r["side"], 0 if h >= 19 or h < 3 else 1 if h < 8 else 2
def feature(r): return [math.log(r["d"]), math.log(r["wait"]), math.log(r["vol"]), math.log(max(r["speed"], .1)), max(-3, min(3, r["ran"] / r["vol"] / 8))]
if __name__ == "__main__":
    import pandas as pd
    ms = [sys.argv[2]]
    while ms[-1] < sys.argv[3]: ms.append(shift(ms[-1], 1))
    with ProcessPoolExecutor(10) as p: mine = [r for x in p.map(month, ms) for r in x]
    study = pd.read_pickle(os.path.join(D, sys.argv[1] + ".pkl")).to_dict("records")
    for kind in ("cluster", "heavy", "plain", "round", "old"):
        a = {(r["T"], r["side"]): r for r in mine if r["kind"] == kind}; b = {(r["T"], r["side"]): r for r in study if r["kind"] == kind}; both = a.keys() & b.keys()
        print(kind, "study", len(b), "recheck", len(a), "same", len(both), "different result", sum(abs(a[k]["g"] - b[k]["g60"]) > 1e-6 or abs(a[k]["n"] - b[k]["n60"]) > 1e-6 for k in both), "one side only", len(a.keys() ^ b.keys()))
    allc = sorted((r for r in mine if r["kind"] == "cluster"), key=lambda r: r["T"]); main, last = [], -1e18
    for r in allc:
        if r["T"] - last >= 60 * M: main.append(r); last = r["T"]
    print("spaced", len(main), "gross %+.4f net %+.4f" % (st.mean(r["g"] for r in main), st.mean(r["n"] for r in main)))
    times = [r["T"] for r in allc]
    for kind in ("plain", "old", "round", "heavy"):
        pool = [r for r in sorted(mine, key=lambda r: r["T"]) if r["kind"] == kind and not any(0 <= r["T"] - t < 60 * M for t in times)]; F = [feature(r) for r in pool]; mu = [st.mean(c) for c in zip(*F)]; sd = [st.pstdev(c) for c in zip(*F)]; by = {}
        for r, x in zip(pool, F): by.setdefault(group(r), []).append(([(v - a) / s for v, a, s in zip(x, mu, sd)], r["g"]))
        us, them = [], []
        for r in main:
            g = by.get(group(r), [])
            if len(g) < 3: continue
            x = [(v - a) / s for v, a, s in zip(feature(r), mu, sd)]; us.append(r["g"]); them += [z[1] for z in sorted(g, key=lambda z: sum((i - j) ** 2 for i, j in zip(z[0], x)))[:3]]
        print("minus", kind, "%+.4f" % (st.mean(us) - st.mean(them)), "matched", len(us))
