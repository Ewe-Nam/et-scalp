"""python research/master11/run.py            development and 2025, every registered test
   python research/master11/run.py --fake 0   made-up dollar and yield data with no information
   python research/master11/run.py --fake 0.3 made-up data with a planted forecast"""
import importlib.util, os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
_s = importlib.util.spec_from_file_location("study11", os.path.join(HERE, "study.py"))
S = importlib.util.module_from_spec(_s)
sys.modules["study11"] = S
_s.loader.exec_module(S)
base = S.base
SPLIT = pd.Timestamp("2025-01-01")
CACHE = os.path.join(S.DATA, "research-11")


def tables():
    e, o = S.free.exness(), S.free.oanda()
    c = pd.read_pickle(os.path.join(CACHE, "cross.pkl"))
    c = c.dropna(subset=["usd", "y2", "y10"], how="all")
    c = c.reindex(pd.date_range(c.index[0], c.index[-1], freq="min"))
    pd.to_pickle(dict(main=S.table(e, c), late=S.table(e, c, 5), oanda=S.table(o, c)), os.path.join(CACHE, "tables.pkl"))
    if "dxy" in c and c.dxy.notna().sum() > 9e5:
        pd.to_pickle(S.table(e, c, usd="dxy"), os.path.join(CACHE, "dxy_table.pkl"))


def line(z, y, level):
    by = lambda k: (100 * z.gain.groupby(k).sum() / z.base.groupby(k).sum()).round(3).to_dict()
    lo, hi = 100 * base.ratio_ci(z.day, z.gain, z.base, level)
    e = lambda p: 100 * (1 - ((z[y] - p) ** 2).sum() / z.base.sum())
    r = dict(n=len(z), days=z.day.nunique(), r2A=e(z.pA), gain=100 * base.r2(z), lo=lo, hi=hi, year=by(z.day.dt.year))
    if "segment" in z:
        r.update(session=by(z.session), segment=by(z.segment), regime=by(np.where(z.calm, "calm", "busy")), link=by(np.where(z.c_usd < -.3, "usual inverse dollar link", "weak link")))
    return r


def money(z, d, h, m, limit):
    t = base.trades(z, d, h, m, .2, limit)
    if len(t) < 2:
        return dict(n=len(t))
    c = np.append(0, np.cumsum(t.r))
    lo, hi = base.mean_ci(t, 95)
    t["segment"] = S.segment(pd.DatetimeIndex(t["T"]))
    by = lambda k: t.groupby(k).r.mean().round(3).to_dict()
    return dict(n=len(t), r=t.r.mean(), lo=lo, hi=hi, gross=t.gross.mean(), pf=t.r[t.r > 0].sum() / -t.r[t.r < 0].sum(), dd=(np.maximum.accumulate(c) - c).max(), year=by(t.day.dt.year), segment=by("segment"))


def direction(a):
    name, h, times, fake = a
    cols, control, only = S.TESTS[name]
    y = f"y{h}"
    q = pd.read_pickle(os.path.join(CACHE, "tables.pkl"))

    def pick(x):
        if fake is not None:                                          # swap whole days, then optionally plant a forecast
            r = np.random.default_rng(int(1000 * fake) + h)
            for c in S.RAW:
                x[c] = r.permutation(x[c].to_numpy())
            for c in ("usd30", "y10_30"):
                x[c] = x[c] - fake * x.y60.fillna(0) * 3
            x = S.betas(x.drop(columns=["b_usd", "b_y", "c_usd", "c_y"]))
        return x if only is None else x[x.session == only]

    x, late, other = (pick(q[k]) for k in ("main", "late", "oanda"))
    dev, new = x[x.day < SPLIT], x[x.day >= SPLIT]
    go = lambda z, **k: S.compare(z, y, cols, control, **k)
    z, w = go(dev), go(dev, later=new)
    e, o = S.free.exness(), S.free.oanda()
    r = dict(test=name, h=h, dev=line(z, y, 100 - 5 / 15), new=line(w, y, 95), null99=100 * np.percentile(S.shuffled(dev, y, cols, control, times), 99))
    before = lambda t: t[t.day < SPLIT]
    r["late"], r["oanda"] = 100 * base.r2(go(before(late))), 100 * base.r2(go(before(other)))
    f = os.path.join(CACHE, "dxy_table.pkl")
    if fake is None and os.path.exists(f):
        r["dxy"] = 100 * base.r2(go(before(pick(pd.read_pickle(f)))))
    for k, t, m, d, lim in (("trB", z, "B", e, .55), ("trA", z, "A", e, .55), ("trB25", w, "B", e, .55), ("trA25", w, "A", e, .55), ("trB_oanda", z, "B", o, None), ("trB_limit", z, "B", o, .55)):
        r[k] = money(t, d, h, m, lim)
    t, n, part = r["trB"], r["new"], r["dev"]["session" if only is None else "segment"]
    r["marks"] = {"1 beats control (99.7%)": r["dev"]["lo"] > 0, "2 beats 99% of shuffled runs": r["dev"]["gain"] > r["null99"], "3 both years": min(r["dev"]["year"].values()) > 0,
                  "4 every session": min(part.values()) > 0, "5 five more minutes of delay": r["late"] > 0, "6 repeats on OANDA gold": r["oanda"] > 0,
                  "7 enough trades, profit after costs (95%)": t["n"] >= (300 if only is None else 150) and t["lo"] > 0, "8 better trades than control": t.get("r", -9) > r["trA"].get("r", -9),
                  "9 holds in 2025: forecast (95%) and profit": n["lo"] > 0 and r["trB25"].get("r", -9) > 0}
    return r


def size(h):
    x = pd.read_pickle(os.path.join(CACHE, "tables.pkl"))["main"]
    x = x.assign(usual_size=x[f"usual_size{h}"]).dropna(subset=["usual_size"])
    dev, new = x[x.day < SPLIT], x[x.day >= SPLIT]
    y, k = f"size{h}", (["gap_size", "cross_size"], S.SIZE)
    return dict(test="H3 size", h=h, dev=line(S.compare(dev, y, *k), y, 100 - 5 / 3), new=line(S.compare(dev, y, *k, later=new), y, 95))


def rates():
    f = lambda s: pd.read_csv(os.path.join(CACHE, f"fred_{s}.csv"), index_col=0, parse_dates=True, na_values=".").iloc[:, 0]
    r = pd.DataFrame({s: f(s) for s in ("DGS2", "DGS10", "DFII10")})
    return r[r.index < "2026-01-01"]


def day(h):
    x = S.daily(S.free.daily(), rates())
    x = x[x.day >= "2008-01-01"]
    dev, new = x[x.day < SPLIT], x[x.day >= SPLIT]
    y = f"y{h}"
    show = lambda z, level: line(z.drop(columns=["day"]).assign(day=z.day.dt.to_period("M").dt.start_time), y, level)
    return dict(test="H2 daily", h=h, dev=show(S.d_compare(dev, y), 97.5), new=show(S.d_compare(dev, y, later=new), 95))


if __name__ == "__main__":
    fake = float(sys.argv[2]) if sys.argv[1:2] == ["--fake"] else None
    if fake is None or not os.path.exists(os.path.join(CACHE, "tables.pkl")):
        tables()
    times = 30 if fake is not None else 200
    with ProcessPoolExecutor(8) as p:
        jobs = [p.submit(direction, (n, h, times, fake)) for h in S.HOURS for n in S.TESTS]
        if fake is None:
            jobs += [p.submit(size, h) for h in S.HOURS] + [p.submit(day, h) for h in (1, 5)]
        out = [j.result() for j in jobs]
    if fake is None:
        pd.to_pickle(out, os.path.join(CACHE, "results.pkl"))
    f = lambda r: {k: (round(float(v), 3) if isinstance(v, (float, np.floating)) else v) for k, v in r.items()}
    for r in sorted(out, key=lambda r: r["test"]):
        print("\n==", r["test"], r["h"])
        for k, v in r.items():
            if isinstance(v, dict):
                print("  ", k, f(v) if k != "marks" else f"PASSED {sum(v.values())} of 9. FAILED: " + "; ".join(m for m, ok in v.items() if not ok))
            elif k not in ("test", "h"):
                print("  ", k, round(v, 3))
