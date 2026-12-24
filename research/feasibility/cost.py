"""Master 19.1. Break-even, detectable effect, and the 55-point limit. Uses the recorded spreads, and the spread of outcomes already calculated in Master 20.   python cost.py"""
import glob, json, os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "stop-orders")); import lib
D = os.path.join(lib.DATA, ".."); h = pd.read_csv(os.path.join(D, "history", "XAUUSD-1m.csv"), usecols=["time", "bid_open", "ask_open", "bid_high", "ask_high", "bid_low", "ask_low", "bid_close", "ask_close"]).drop_duplicates("time").set_index("time")
o = pd.concat([pd.read_csv(f, usecols=["time", "bid_open", "ask_open"]) for f in glob.glob(os.path.join(lib.DATA, "m1_*.csv"))]).drop_duplicates("time").set_index("time"); a = pd.concat([o, h[["bid_open", "ask_open"]]]); s = a.ask_open - a.bid_open; ny = pd.DatetimeIndex(pd.to_datetime(a.index, unit="ms", utc=True)); c = np.asarray(ny.tz_convert("America/New_York").hour); a["s"], a["p"], a["y"] = s, a.bid_open, ny.year; a["ses"] = np.where((c >= 19) | (c < 3), "Asia", np.where(c < 8, "London", np.where(c < 16, "New York", "late")))
print("All minutes: median spread $, bp, round trip bp with $0.05 a side, share at or under 55 points ($0.55)")
for y, g in a[a.y != 2022].groupby("y"): print(y, len(g), round(g.s.median(), 2), round((g.s / g.p).median() * 1e4, 2), round(((g.s + .1) / g.p).median() * 1e4, 2), f"{(g.s <= .55 + 1e-9).mean() * 100:.1f}%", {k: f"{(q.s <= .55 + 1e-9).mean() * 100:.0f}%" for k, q in g.groupby("ses")})
d = pd.read_pickle(os.path.join(lib.DATA, "dev.pkl")); K = {k: g.sort_values("T") for k, g in d.groupby("kind")}; m = lib.spaced(K["cluster"]); sp = m.spread * m.p0 / 1e4
print("\nCluster entries within the limit by year", {y: f"{(sp[m.year == y] <= .55 + 1e-9).mean() * 100:.0f}%" for y in range(2018, 2022)}, "all", f"{(sp <= .55 + 1e-9).mean() * 100:.0f}%")
plain, old = lib.fresh(K["plain"], K["cluster"]), lib.fresh(K["old"], K["cluster"]); Z = 1.96 + .84
def se(e): return (e[2] - e[1]) / 3.92
r = np.random.default_rng(5); print("\nDetectable average effect, bp, 80% chance at 95%. Whole days resampled")
A = {"alone": se(lib.boot([(m.entry, m.g60, 1)])), "against ordinary": se(lib.against(m, plain)[0]), "against week-old book": se(lib.against(m, old)[0]), "after costs": se(lib.boot([(m.entry, m.n60, 1)]))}
print("sample", len(m), "days", (m.entry // 86_400_000).nunique(), "sd of one trade", round(m.g60.std(), 1), {k: round(v * Z, 2) for k, v in A.items()}, "| if every trade were independent, alone:", round(m.g60.std() / len(m) ** .5 * Z, 2))
q = K["ordinary"] if "ordinary" in K else plain; q = lib.spaced(q); q = q.iloc[np.sort(r.choice(len(q), len(m), replace=False))]; print("same number of ordinary touches instead, alone:", round(se(lib.boot([(q.entry, q.g60, 1)])) * Z, 2))
print("needed to break even, bp: spread + slippage", round(float((m.spread + .1 / m.p0 * 1e4).mean()), 2), {y: round(float((g.spread + .1 / g.p0 * 1e4).mean()), 2) for y, g in m.groupby("year")})
for n, w in (("one year at 640", 640), ("two years", 1280), ("8+ units, four years", 1410)): print(n, {k: round(v * Z * (len(m) / w) ** .5, 2) for k, v in A.items()})
B = json.load(open(os.path.join(D, "research-09", "orderBook.json"))); h["mo"] = (h.bid_open + h.ask_open) / 2; hi, lo = (h.bid_high + h.ask_high) / 2, (h.bid_low + h.ask_low) / 2
print("\nSampled weeks of 2023 and 2024 only: spaced cluster touches in five weekdays")
f = pd.DataFrame(dict(open=h.mo, high=hi, low=lo)); bk = [[int(pd.Timestamp(x["t"]).value // 10**6), x["p"], .5, 0, x["b"]] for x in B if x.get("b") and x["p"] and x["t"] >= "2023"]; 
for b in bk: b[2] = float(np.median(np.diff(sorted(z[0] for z in b[4]))))
lib.KINDS = ("cluster",); lib.books = lambda _: bk
for least in (0, 5, 8):
    lib.LEAST = least; e = lib.spaced(lib.events("x", f)); t = pd.to_datetime(e["T"], unit="ms"); x = h.reindex(e["T"] + lib.MIN); ss = (x.ask_open - x.bid_open).values; print("units", least, e.groupby(t.dt.strftime("%Y-%m")).size().to_dict(), "entries within 55 points", {k: f"{np.mean(ss[(t.dt.strftime('%Y-%m') == k).values] <= .55 + 1e-9) * 100:.0f}%" for k in sorted(set(t.dt.strftime("%Y-%m")))})
