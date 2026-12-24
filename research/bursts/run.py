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


if __name__ == "__main__":
    t0 = time.time()
    if sys.argv[1] == "count":
        with ProcessPoolExecutor(6) as p: print(pd.DataFrame(dict(p.map(count, ["2023_02", "2023_09", "2024_04", "2024_11", "2025_04", "2025_08"]))).to_string())
        print(round(time.time() - t0), "s")
