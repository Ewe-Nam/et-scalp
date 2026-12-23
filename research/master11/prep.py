"""Builds one minute-by-minute table of the dollar and Treasury proxies, and a quality report.

    python research/master11/prep.py        reads data/research-11, writes data/research-11/cross.pkl
    add --index                            once every Exness dollar index month has been downloaded
"""
import glob, os, sys, zipfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
D = os.path.join(HERE, "..", "..", "data", "research-11")
WEIGHTS = dict(EUR_USD=-.576, USD_JPY=.136, GBP_USD=-.119, USD_CAD=.091, USD_SEK=.042, USD_CHF=.036)      # ICE dollar index formula
BONDS = dict(y2="USB02Y_USD", y10="USB10Y_USD")
STALE = 15                                                                      # minutes a last price may be carried


def one(name):
    d = pd.read_csv(os.path.join(D, name + ".csv"))
    t = pd.to_datetime(d.time, unit="ms", utc=True)
    s = pd.Series(d.close.to_numpy(), index=t)
    y = t.dt.year
    q = dict(name=name, rows=len(d), duplicates=int(t.duplicated().sum()), out_of_order=int((t.diff() < pd.Timedelta(0)).sum()), first=str(t.iloc[0])[:16], last=str(t.iloc[-1])[:16],
             flat=float((d.high == d.low).mean()), spread=float(d.spread.median()), **{f"n{k}": int((y == k).sum()) for k in (2023, 2024, 2025)})
    s = s[~s.index.duplicated()].sort_index()
    return s, q


def tick_index(path):
    z = zipfile.ZipFile(path)
    d = pd.read_csv(z.open(z.namelist()[0]), usecols=["Timestamp", "Bid", "Ask"])
    t = pd.to_datetime(d.Timestamp, utc=True, format="ISO8601")
    return ((d.Bid + d.Ask) / 2).groupby(t.dt.floor("min")).last()


def basket(c):
    """Dollar index rebuilt from its six pairs."""
    return 50.14348112 * np.exp(sum(w * np.log(c[k]) for k, w in WEIGHTS.items()))


def carry(s, grid):
    """Last known price at the end of each minute, blank once it is older than STALE minutes."""
    return s.reindex(grid).ffill(limit=STALE)


if __name__ == "__main__":
    grid = pd.date_range("2022-12-01", "2026-01-01", freq="min", tz="UTC", inclusive="left")
    with ProcessPoolExecutor(5) as p:
        got = list(p.map(one, list(WEIGHTS) + list(BONDS.values())))
        files = sorted(glob.glob(os.path.join(D, "dxy", "x_*.zip"))) if "--index" in sys.argv else []
        dx = pd.concat([pd.Series(dtype=float, index=pd.DatetimeIndex([], tz="UTC"))] + list(p.map(tick_index, files)))
    q = pd.DataFrame([a[1] for a in got]).set_index("name")
    raw = {n: carry(a[0], grid) for n, a in zip(q.index, got)}
    x = pd.DataFrame({"usd": basket(raw), **{k: raw[v] for k, v in BONDS.items()}, "dxy": carry(dx[~dx.index.duplicated()], grid)})
    x.to_pickle(os.path.join(D, "cross.pkl"))
    q.to_csv(os.path.join(D, "quality.csv"))
    print(q.T.to_string())
    print("Exness dollar index minutes", len(dx))
    print("minutes with a usable price, by year\n", x.notna().groupby(x.index.year).sum().to_string())
