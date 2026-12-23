"""Information only: repeats H1 and H4 with Exness's own dollar index in place of the rebuilt one.

    python research/master11/prep.py --index     first, once every index month is downloaded
    python research/master11/second_dollar.py
"""
import importlib.util, os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
_s = importlib.util.spec_from_file_location("run11", os.path.join(HERE, "run.py"))
R = importlib.util.module_from_spec(_s)
sys.modules["run11"] = R
_s.loader.exec_module(R)
S = R.S


def one(a):
    x, name, h = a
    cols, control, only = S.TESTS[name]
    x = x if only is None else x[x.session == only]
    dev, new = x[x.day < R.SPLIT], x[x.day >= R.SPLIT]
    y = f"y{h}"
    d, n = (R.line(z, y, 95) for z in (S.compare(dev, y, cols, control), S.compare(dev, y, cols, control, later=new)))
    return f"{name} {h:3d} min  2023-24 n={d['n']} {d['gain']:+.3f} [{d['lo']:+.3f},{d['hi']:+.3f}]   2025 n={n['n']} {n['gain']:+.3f} [{n['lo']:+.3f},{n['hi']:+.3f}]"


if __name__ == "__main__":
    c = pd.read_pickle(os.path.join(R.CACHE, "cross.pkl"))
    m = np.log(c[["usd", "dxy"]]).diff(30).dropna()
    print("30-minute moves, rebuilt index against Exness index:", {int(y): round(g.usd.corr(g.dxy), 3) for y, g in m.iloc[::30].groupby(m.iloc[::30].index.year)})
    print("minutes with an Exness index price:", c.dxy.notna().groupby(c.index.year).sum().to_dict())
    x = S.table(S.free.exness(), c.reindex(pd.date_range(c.index[0], c.index[-1], freq="min")), usd="dxy")
    with ProcessPoolExecutor(6) as p:
        for s in p.map(one, [(x, n, h) for n in ("H1", "H4") for h in S.HOURS]):
            print(s)
