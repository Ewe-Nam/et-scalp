"""Master 19.1. Counts only, from the 2018-2021 books already on disk. No price after an event's touch is read.   python funnel.py"""
import glob, os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np, pandas as pd
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "stop-orders")); import lib
RULES = {"3x, any size (Master 19)": 0, "3x and 3+ units": 3, "3x and 5+ units (used)": 5, "3x and 8+ units": 8, "3x and 12+ units": 12}


def one(month):
    lib.KINDS = ("cluster",); a = pd.Period(month.replace("_", "-"), "M"); f = [os.path.join(lib.DATA, f"m1_{(a + k).strftime('%Y_%m')}.csv") for k in (-1, 0)]
    m = lib.prices([x for x in f if os.path.exists(x)]); T = m.index.values; bk = lib.books(month); F = dict(month=month, saved=len(bk), usable=0, levels=0, moved=0); ev = []; lv = {r: 0 for r in RULES}; has = {r: 0 for r in RULES}
    for b in bk:
        use = b[0] + 2 * lib.MIN; i, j = np.searchsorted(T, [use, use + 20 * lib.MIN])
        if j - i < 15 or T[i] != use: continue
        ny = pd.Timestamp(use, unit="ms", tz="UTC").tz_convert("America/New_York")
        if 930 <= ny.hour * 60 + ny.minute < 1140: continue
        F["usable"] += 1; p0 = m.open.values[i]
        for r, least in RULES.items():
            lib.LEAST = least; x = lib.levels(b, p0)
            if x is None: continue
            n = int((x.cluster & (x.stop > 0)).sum()); lv[r] += n; has[r] += n > 0
            if least == 5: F["levels"] += len(x); q = x[x.cluster]; F["moved"] += int((((q["at"] > p0) != (q["at"] > b[1]))).sum())
    for r, least in RULES.items():
        lib.LEAST = least; e = lib.events(month, m); e["rule"] = r; ev.append(e)
    return F, lv, has, pd.concat(ev)


if __name__ == "__main__":
    ms = [os.path.basename(f)[:7] for f in sorted(glob.glob(os.path.join(lib.DATA, "books", "*.gz")))]
    with ProcessPoolExecutor(10) as p: R = list(p.map(one, ms))
    F = pd.DataFrame([r[0] for r in R]); F["year"] = F.month.str[:4]; print(F.groupby("year")[["saved", "usable", "levels", "moved"]].sum().T.assign(all=lambda d: d.sum(axis=1)).to_string()); E = pd.concat([r[3] for r in R], ignore_index=True)
    ny = pd.DatetimeIndex(pd.to_datetime(E["T"], unit="ms", utc=True)); E["year"], E["mon"] = ny.year, ny.month; h = np.asarray(ny.tz_convert("America/New_York").hour); E["session"] = np.where((h >= 19) | (h < 3), "Asia", np.where(h < 8, "London", "New York")); E["dir"] = np.where(E.side > 0, "up", "down"); rows = []; keep = {}
    for r in RULES:
        g = E[E.rule == r].sort_values("T"); s = keep[r] = lib.spaced(g); y = s.groupby("year").size(); wk = s.groupby(s["T"] // (7 * 1440 * lib.MIN)).size(); rows.append(dict(rule=r, levels=sum(x[1][r] for x in R), books_with=sum(x[2][r] for x in R), touches=len(g), spaced=len(s), **{str(k): v for k, v in y.items()}, week_median=wk.median(), week_low=wk.quantile(.1), week_high=wk.quantile(.9), median_units=s.stops.median()))
    print(pd.DataFrame(rows).to_string(index=False)); s = keep["3x and 5+ units (used)"]
    print("\nMonth by year, 5+ units, spaced"); print(s.groupby(["year", "mon"]).size().unstack(fill_value=0).to_string())
    for c in ("session", "dir"): print(pd.DataFrame({r: k.groupby(c).size() for r, k in keep.items()}).T.to_string())
