"""Master 24. Spread and movement by session from the local archives. Prices are dollars an ounce.

python run.py    reads every Exness month from raw ticks, then OANDA minutes; writes data/research-24/results.pkl
"""
import glob, os, pickle, zipfile
from multiprocessing import Pool
import numpy as np, pandas as pd

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data"); OUT = os.path.join(DATA, "research-24")
ZONES = dict(Tokyo=("Asia/Tokyo", 9, 18), London=("Europe/London", 8, 17), NewYork=("America/New_York", 8, 17))
SES = ("Tokyo", "London", "NewYork", "Overlap"); H = (5, 15, 30, 60, 120, 300)
BINS = 200_001          # spread in thousandths of a dollar; the last bin holds anything from $200 up
EDGE = np.arange(0, 60.001, .01)  # movement histogram


def masks(sec):
    """Weekday sessions on each city's own clock, so daylight saving is handled by the time zone data. London and New York include the overlap."""
    # work on whole minutes, then spread back out
    m, inv = np.unique(np.asarray(sec) // 60, return_inverse=True); u = pd.to_datetime(m * 60, unit="s", utc=True); r = {}
    for k, (z, a, b) in ZONES.items():
        x = u.tz_convert(z); r[k] = np.asarray((x.weekday < 5) & (x.hour >= a) & (x.hour < b))[inv]
    r["Overlap"] = r["London"] & r["NewYork"]; return r


def ny_minute(sec):
    m, inv = np.unique(np.asarray(sec) // 60, return_inverse=True); x = pd.to_datetime(m * 60, unit="s", utc=True).tz_convert("America/New_York"); return np.asarray(x.hour * 60 + x.minute)[inv]


def ticks(path):
    z = zipfile.ZipFile(path); d = pd.read_csv(z.open(z.namelist()[0]), usecols=["Timestamp", "Bid", "Ask"])
    t = pd.to_datetime(d.Timestamp, utc=True, format="ISO8601").dt.tz_localize(None).values.astype("datetime64[ms]").astype("int64"); o = np.argsort(t, kind="stable"); return t[o], d.Bid.values[o], d.Ask.values[o]


def month(path):
    ym = os.path.basename(path)[2:9]; t, b, a = ticks(path); s = np.clip(np.rint((a - b) * 1000).astype("int64"), 0, BINS - 1); sec = t // 1000; k = masks(sec); r = dict(year=int(ym[:4]), month=ym, bad=int((a < b).sum()))
    r["quotes"] = {n: np.bincount(s[k[n]], minlength=BINS) for n in SES}
    top = {n: (int(s[k[n]].max()), int(t[k[n]][s[k[n]].argmax()])) for n in SES if k[n].any()}; r["max"] = top
    # the quote standing at each whole second, if it is no more than 20 seconds old
    g = np.arange(sec[0] + 1, sec[-1] + 2); i = np.searchsorted(t, g * 1000, "right") - 1; ok = g * 1000 - t[i] <= 20_000; kg = masks(g)
    r["seconds"] = {n: np.bincount(s[i[ok & kg[n]]], minlength=BINS) for n in SES}
    # spread by New York clock minute, whole seconds, Monday to Friday trading days
    q = ny_minute(g[ok]); r["clock"] = pd.DataFrame(dict(m=q, s=s[i[ok]])).groupby("m").s.agg(["size", "sum", "max", lambda x: x.quantile(.95), lambda x: (x > 550).sum()]).set_axis(["n", "sum", "max", "p95", "over"], axis=1)
    # local clock minutes round each session's open and close
    r["edge"] = {}
    for n, (z, o, c) in ZONES.items():
        mm, inv = np.unique(g[ok] // 60, return_inverse=True); x = pd.to_datetime(mm * 60, unit="s", utc=True).tz_convert(z); w = np.asarray(x.weekday < 5)[inv]; lm = np.asarray(x.hour * 60 + x.minute)[inv]
        for tag, at in (("open", o * 60), ("close", c * 60)):
            for side, lo in (("before", at - 15), ("after", at)): v = s[i[ok]][w & (lm >= lo) & (lm < lo + 15)]; r["edge"][n, tag, side] = np.bincount(v, minlength=BINS)
    # movement and two-sided spread, one entry every 5 seconds
    e = np.flatnonzero(ok & (g % 5 == 0)); mid = (a + b) / 2; r["move"], r["pair"] = {}, {}
    for h in H:
        j = e + h; f = j < len(g); e2, j = e[f], j[f]; f = ok[j]; e2, j = e2[f], j[f]; mv = abs(mid[i[j]] - mid[i[e2]]); pr = (s[i[j]] + s[i[e2]]) // 2
        for n in SES: w = kg[n][e2]; r["move"][n, h] = np.histogram(np.minimum(mv[w], 59.999) + 1e-9, EDGE)[0]; r["pair"][n, h] = np.bincount(pr[w], minlength=BINS)
    r["price"] = float(np.median(mid)); return r


def oanda():
    d = pd.read_csv(os.path.join(DATA, "history", "XAUUSD-1m.csv"), usecols=["time", "bid_close", "ask_close"]).drop_duplicates("time"); sec = d.time.values // 1000 + 59; k = masks(sec); y = pd.to_datetime(d.time, unit="ms", utc=True); s = np.clip(np.rint((d.ask_close - d.bid_close).values * 1000).astype("int64"), 0, BINS - 1); r = {}
    for yr in (2023, 2024, 2025, 2026):
        for n in SES: r[yr, n] = np.bincount(s[k[n] & (y.dt.year.values == yr)], minlength=BINS)
    w = y.values >= np.datetime64("2026-12-07")
    for n in SES: r["Dec26", n] = np.bincount(s[k[n] & w], minlength=BINS)
    r["last"] = (str(y.iloc[-1]), float(d.bid_close.iloc[-1])); return r


if __name__ == "__main__":
    f = [p for p in sorted(glob.glob(os.path.join(DATA, "research-10r", "ex", "x_*.zip"))) if "2022" not in p]
    with Pool(9) as p: ex = p.map(month, f, chunksize=1)
    pickle.dump(dict(ex=ex, oanda=oanda()), open(os.path.join(OUT, "results.pkl"), "wb")); print(len(ex), "months")
