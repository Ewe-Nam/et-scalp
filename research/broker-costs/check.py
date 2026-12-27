"""Second count of selected months, by a different route: pandas resampling and between_time on each city's clock. Shares no code with run.py."""
import os, pickle, sys, zipfile
from multiprocessing import Pool
import numpy as np, pandas as pd
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data")
CITY = {"Tokyo": ("Asia/Tokyo", "09:00", "17:59:59.999"), "London": ("Europe/London", "08:00", "16:59:59.999"), "NewYork": ("America/New_York", "08:00", "16:59:59.999")}


def cut(x, n):
    if n == "Overlap": return cut(cut(x, "London"), "NewYork")
    z, a, b = CITY[n]; y = x.tz_convert(z); y = y[y.index.dayofweek < 5]; return y.between_time(a, b)


def one(m):
    z = zipfile.ZipFile(f"{D}/research-10r/ex/x_{m}.zip"); d = pd.read_csv(z.open(z.namelist()[0]), usecols=[2, 3, 4], parse_dates=["Timestamp"], index_col="Timestamp").sort_index(kind="stable"); d["s"] = ((d.Ask - d.Bid) * 1000).round().astype(int); d["mid"] = (d.Ask + d.Bid) / 2; d["at"] = d.index
    sec = d.resample("1s", label="right", closed="right").last().ffill(); sec = sec[(sec.index - sec["at"]) <= pd.Timedelta(seconds=20)]; out = {}
    fut = sec.mid.reindex(sec.index + pd.Timedelta(seconds=60)); mv = pd.Series(abs(fut.values - sec.mid.values), sec.index); mv = mv[mv.index.second % 5 == 0].dropna()
    for n in ("Tokyo", "London", "NewYork", "Overlap"): t, s, v = cut(d, n).s, cut(sec, n).s, cut(mv, n); out[n] = (t.size, int(t.sum()), int(t.max()), int((t > 550).sum()), s.size, int(s.sum()), int((s > 550).sum()), v.size, float((v + 1e-9 >= .21).mean()))
    return m, out


if __name__ == "__main__":
    X = {m["month"]: m for m in pickle.load(open(f"{D}/research-24/results.pkl", "rb"))["ex"]}; bad = 0; k = np.arange(200_001)
    with Pool(4) as p: r = p.map(one, ["2023_03", "2023_09", "2024_11", "2025_12"], chunksize=1)
    for m, o in r:
        for n, c in o.items():
            q, s, v = X[m]["quotes"][n], X[m]["seconds"][n], X[m]["move"][n, 60]
            a = (int(q.sum()), int((q * k).sum()), X[m]["max"][n][0], int(q[551:].sum()), int(s.sum()), int((s * k).sum()), int(s[551:].sum()), int(v.sum()), float(v[21:].sum() / v.sum()))
            ok = a[:8] == c[:8] and abs(a[8] - c[8]) < 1e-4; bad += not ok; print(m, n, "match" if ok else f"DIFFERENT\n  {a}\n  {c}")
    print("differences:", bad)
