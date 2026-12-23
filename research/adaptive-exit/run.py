"""python research/adaptive-exit/run.py exness|oanda [YYYY_MM]

Reads  data/research-10r/ex/x_YYYY_MM.zip and data/research-10r/min (Exness), or
       data/history/XAUUSD-1m.csv and data/research-15/oanda-s5.npz (OANDA). Writes data/research-16/.
Refuses 2022 and 2026: the protocol keeps them closed.
"""
import glob, os, sys, time, zipfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "..", "master10r")]
import lib
import exness as ex
D = os.path.join(HERE, "..", "..", "data"); OUT = os.path.join(D, "research-16")


def ms(i):
    return pd.DatetimeIndex(i).as_unit("ms").asi8


def table(m):
    b = lib.bars(m)
    return b, {k: b[k].values for k in ("T", "trend", "trend_prev", "five", "weak1", "weak-1")}


def ex_minutes(month):
    y = pd.Period(month.replace("_", "-"), "M")
    f = [os.path.join(D, "research-10r", "min", f"{p.year}_{p.month:02d}.pkl") for p in (y - 1, y)]
    m = pd.concat([pd.read_pickle(x) for x in f if os.path.exists(x)])
    m.index = ms(m.index)
    return m


def exness(month):
    assert month[:4] in ("2023", "2024", "2025")
    z = zipfile.ZipFile(os.path.join(D, "research-10r", "ex", f"x_{month}.zip"))
    k, _ = ex.clean(pd.read_csv(z.open(z.namelist()[0]), usecols=["Timestamp", "Bid", "Ask"]))
    t, bid, ask = ms(k.t), k.bid.values, k.ask.values
    b, B = table(ex_minutes(month))
    s = lib.setups(b); s = s[s["T"] >= t[0]]
    e = [x for x in (lib.fill_entry(t, bid, ask, r) for r in s.itertuples()) if x]
    P = [lib.Path(x, t, bid, ask, B) for x in e]
    return pack("exness", month, len(s), e, lib.trade_all(P, int(month.replace("_", ""))))


def pack(src, key, seen, e, r):
    E = pd.DataFrame(e).drop(columns="i"); E["n"] = range(len(E)); E["key"] = key
    r["key"] = key
    return dict(src=src, key=key, setups=seen, entries=E, rows=r)


_O = {}
def oanda(year):
    if not _O:
        h = pd.read_csv(os.path.join(D, "history", "XAUUSD-1m.csv"), usecols=["time", *[f"{a}_{b}" for a in ("bid", "ask") for b in ("open", "high", "low", "close")]])
        h = h[h.time < pd.Timestamp("2026-01-01").value // 10**6].set_index("time")
        _O["t"] = table(h)
    b, B = _O["t"]
    Z = np.load(os.path.join(D, "research-15", "oanda-s5.npz")); s = lib.setups(b); e, P, seen = [], [], 0
    for d in Z.files:
        if d[:4] != year: continue
        x = Z[d]; T0 = np.round(x[:, 0]).astype("int64") * 1000; bo, bh, bl, bc, ao, ah, al, ac = x[:, 1:].T
        q = s[(s["T"] >= T0[0]) & (s["T"] <= T0[-1])]; seen += len(q)
        for r in q.itertuples():
            a, z = np.searchsorted(T0, [r.T, r.T + 30_000], "left")
            hit = np.flatnonzero((bh[a:z] + ah[a:z]) / 2 > r.trigger if r.side == 1 else (bl[a:z] + al[a:z]) / 2 < r.trigger)
            if not len(hit): continue
            j = a + hit[0]; f = lib.finish(r, T0[j] + 5000, j * 4 + 3, bc[j], ac[j])
            if not f: continue
            # each bar as open, worst, best, close for this side
            lo, hi = ((bl, al), (bh, ah)) if r.side == 1 else ((bh, ah), (bl, al))
            t4 = (T0[:, None] + [1, 2, 3, 5000]).ravel()
            bb, aa = np.c_[bo, lo[0], hi[0], bc].ravel(), np.c_[ao, lo[1], hi[1], ac].ravel()
            f["day"] = d; e.append(f); P.append(lib.Path(f, t4, bb, aa, B, cap_min=30, kind=np.tile([0, 1, 2, 3], len(T0))))
    return pack("oanda", year, seen, e, lib.trade_all(P, int(year), cap_list=(5, 15, 30), delays=()))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True); src = sys.argv[1]; t0 = time.time()
    if src == "exness":
        keys = sys.argv[2:] or [f"{y}_{m:02d}" for y in (2023, 2024, 2025) for m in range(1, 13)]
        keys.sort(key=lambda k: -os.path.getsize(os.path.join(D, "research-10r", "ex", f"x_{k}.zip"))); fn, w = exness, 8
    else:
        keys, fn, w = sys.argv[2:] or ["2023", "2024", "2025"], oanda, 3
    with ProcessPoolExecutor(w) as p:
        R = sorted(p.map(fn, keys), key=lambda r: r["key"])
    name = src if len(sys.argv) == 2 else src + "-part"
    pd.to_pickle(R, os.path.join(OUT, name + ".pkl"))
    print(src, {r["key"]: (r["setups"], len(r["entries"])) for r in R}, round(time.time() - t0), "s")
