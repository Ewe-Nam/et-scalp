"""Exness tick archive -> one row per minute. These are quote updates, not trades.

    python research/master10r/exness.py        reads data/research-10r/ex/x_YYYY_MM.zip
"""
import glob, hashlib, os, sys, zipfile
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import pandas as pd

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "research-10r")


def clean(d):
    """d: Timestamp, Bid, Ask as published. Returns kept quotes and counts of what was removed."""
    t = pd.to_datetime(d.Timestamp, utc=True, format="ISO8601")
    c = dict(ticks=len(d), out_of_order=int((t.diff() < pd.Timedelta(0)).sum()))
    bad = d.Bid.isna() | d.Ask.isna() | (d.Bid <= 0) | (d.Ask < d.Bid)
    k = pd.DataFrame(dict(t=t, bid=d.Bid, ask=d.Ask))
    dup = k.duplicated()
    c.update(invalid=int(bad.sum()), duplicates=int(dup.sum()))
    k = k[~bad & ~dup].sort_values("t", kind="stable")
    c["unchanged"] = float(((k.bid.diff() == 0) & (k.ask.diff() == 0)).mean())
    gap = k.t.diff().dt.total_seconds()
    c.update(first=str(k.t.iloc[0])[:19], last=str(k.t.iloc[-1])[:19], gap_median=float(gap.median()), gaps_10_min=int(((gap > 600) & (gap < 3000)).sum()))
    return k, c


def minutes(k):
    s = k.ask - k.bid
    g = k.assign(s=s).groupby(k.t.dt.floor("min"))
    o = dict(n=g.size(), spread=g.s.mean(), spread_max=g.s.max())
    for side in ("bid", "ask"):
        o.update({side + "_open": g[side].first(), side + "_high": g[side].max(), side + "_low": g[side].min(), side + "_close": g[side].last()})
    m = pd.DataFrame(o)
    m.index.name = "t"
    return m


def one(path):
    z = zipfile.ZipFile(path)
    d = pd.read_csv(z.open(z.namelist()[0]), usecols=["Timestamp", "Bid", "Ask"])
    k, c = clean(d)
    m = minutes(k)
    c.update(month=os.path.basename(path)[2:9], minutes=len(m), ticks_per_minute=float(m.n.median()), spread_median=float((k.ask - k.bid).median()),
             spread_95=float((k.ask - k.bid).quantile(.95)), sha256=hashlib.sha256(open(path, "rb").read()).hexdigest())
    m.to_pickle(os.path.join(HERE, "min", c["month"] + ".pkl"))
    return c


if __name__ == "__main__":
    os.makedirs(os.path.join(HERE, "min"), exist_ok=True)
    files = sorted(glob.glob(os.path.join(HERE, "ex", "x_*.zip")), key=os.path.getsize, reverse=True)
    with ProcessPoolExecutor(6) as p:
        q = pd.DataFrame(p.map(one, files)).set_index("month").sort_index()
    q.to_csv(os.path.join(HERE, "exness-quality.csv"))
    print(q.drop(columns="sha256").to_string())
