"""python research/bursts/run.py count|exness|oanda"""
import os, sys, time, zipfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "..", "master10r")]
import lib
import exness as ex
D = os.path.join(HERE, "..", "..", "data"); OUT = os.path.join(D, "research-19")
ms = lambda i: pd.DatetimeIndex(i).as_unit("ms").asi8
YEARS = [f"{y}_{m:02d}" for y in (2023, 2024, 2025) for m in range(1, 13)]


def ticks(month):
    assert month[:4] in ("2023", "2024", "2025")
    z = zipfile.ZipFile(os.path.join(D, "research-10r", "ex", f"x_{month}.zip"))
    k, _ = ex.clean(pd.read_csv(z.open(z.namelist()[0]), usecols=["Timestamp", "Bid", "Ask"]))
    return ms(k.t), k.bid.values, k.ask.values


def count(month):
    t, b, a = ticks(month); s, x, ok = lib.grid(t, b, a); out = {}
    for k in lib.BURSTS:
        for m in (3, 4, 5):
            q = lib.detect(s, x, ok, k, k=m); out[f"{k}x{m}"] = len(q); out[f"{k}x{m} D$"] = round(q.D.median(), 2)
    return month, out


def volatility(minutes):
    pc = None; b = pd.DataFrame({k: (minutes["bid_" + k] + minutes["ask_" + k]) / 2 for k in ("high", "low", "close")}); pc = b.close.shift()
    atr = (np.maximum(b.high, pc) - np.minimum(b.low, pc)).rolling(14).mean(); return atr / atr.rolling(28_000, min_periods=5_000).median().shift()


def exness(a):
    month, vol = a; return month, *lib.study(*ticks(month), vol, int(month.replace("_", "")))


def oanda(a):
    """Five-second candles as one quote each, at the candle's close. Nothing inside a candle is used."""
    name, days, vol = a; Z = np.load(os.path.join(D, "research-15", "oanda-s5.npz")); q = [Z[d] for d in days]; v = np.concatenate(q)
    t = np.round(v[:, 0]).astype("int64") * 1000 + 5000
    return name, *lib.study(t, v[:, 4], v[:, 8], vol, int(name.replace("q", "")), delays=(5,), fresh=4999)


def main(what):
    t0 = time.time(); os.makedirs(OUT, exist_ok=True)
    if what == "exness":
        m = pd.concat([pd.read_pickle(os.path.join(D, "research-10r", "min", k + ".pkl")) for k in ["2022_12"] + YEARS]); m.index = ms(m.index); vol = volatility(m[~m.index.duplicated()])
        jobs = [(k, vol[(vol.index >= a) & (vol.index < a + 32 * 86_400_000)]) for k in YEARS for a in [pd.Timestamp(k.replace("_", "-") + "-01").value // 10**6 - 86_400_000]]
        jobs.sort(key=lambda j: -os.path.getsize(os.path.join(D, "research-10r", "ex", f"x_{j[0]}.zip"))); fn = exness
    else:
        m = pd.read_csv(os.path.join(D, "history", "XAUUSD-1m.csv"), usecols=["time", *[f"{a}_{b}" for a in ("bid", "ask") for b in ("high", "low", "close")]]).set_index("time")
        vol = volatility(m[m.index < pd.Timestamp("2026-01-01").value // 10**6]); days = np.load(os.path.join(D, "research-15", "oanda-s5.npz")).files; g = {}
        for d in days: g.setdefault(f"{d[:4]}q{(int(d[5:7]) + 2) // 3}", []).append(d)
        jobs = [(k, v, vol) for k, v in g.items()]; fn = oanda
    with ProcessPoolExecutor(8) as p: got = sorted(p.map(fn, jobs), key=lambda r: r[0])
    R = {k: pd.concat([g[1][k] for g in got], ignore_index=True) for k in got[0][1]}; L = {k: pd.concat([g[2][k] for g in got], ignore_index=True) for k in got[0][2]}
    pd.to_pickle((R, L, {g[0]: g[3] for g in got}), os.path.join(OUT, what + ".pkl")); print(what, "done", round(time.time() - t0), "s")


if __name__ == "__main__":
    if sys.argv[1] == "count":
        with ProcessPoolExecutor(6) as p: print(pd.DataFrame(dict(p.map(count, ["2023_02", "2023_09", "2024_04", "2024_11", "2025_04", "2025_08"]))).to_string())
    else: main(sys.argv[1])
