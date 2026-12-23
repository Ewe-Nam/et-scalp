"""python research/master10r/run.py        writes data/research-10r/results.pkl and prints every test"""
import os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
import pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib.util
_s = importlib.util.spec_from_file_location("study10r", os.path.join(os.path.dirname(os.path.abspath(__file__)), "study.py"))
S = importlib.util.module_from_spec(_s); sys.modules["study10r"] = S; _s.loader.exec_module(S)
base = S.base
SPLIT = pd.Timestamp("2025-01-01")
SIZE_CONTROL = lambda h: [f"usual_size{h}", "log30", "log240", "busy"]
COST_CONTROL = ["cost_now", "cost_usual", "log30", "log240"]


def split(x):
    return x[x.day < SPLIT], x[x.day >= SPLIT]


def line(z, y, level):
    e = lambda p: 100 * (1 - ((z[y] - p) ** 2).sum() / z.base.sum())
    by = lambda k: (100 * z.gain.groupby(k).sum() / z.base.groupby(k).sum()).round(3).to_dict()
    lo, hi = 100 * base.ratio_ci(z.day, z.gain, z.base, level)
    return dict(n=len(z), days=z.day.nunique(), r2A=e(z.pA), r2B=e(z.pB), gain=100 * base.r2(z), lo=lo, hi=hi, year=by(z.day.dt.year), session=by(z.session) if "session" in z else None)


def money(z, d, h, m, limit):
    t = base.trades(z, d, h, m, .2, limit)
    if len(t) < 2:
        return dict(n=len(t))
    c = np.append(0, np.cumsum(t.r))
    lo, hi = base.mean_ci(t, 95)
    return dict(n=len(t), r=t.r.mean(), lo=lo, hi=hi, gross=t.gross.mean(), pf=t.r[t.r > 0].sum() / -t.r[t.r < 0].sum(), dd=(np.maximum.accumulate(c) - c).max(),
                win=(t.r > 0).mean(), year=t.groupby(t.day.dt.year).r.mean().round(3).to_dict(), session=t.groupby("session").r.mean().round(3).to_dict())


def direction(a):
    name, h, times, fake = a
    e, o, cot = S.exness(), S.oanda(), S.positioning()
    y, cols = f"y{h}", S.SETS[name]
    alter = (lambda x: x) if fake is None else (lambda x: x.assign(act=lambda q: np.random.default_rng(int(fake * 1000)).permutation(q.act) + fake * np.sign(q.r30) * q.y60.fillna(0) * 10))
    dev, new = split(alter(S.table(e, o, cot)))
    z, w = S.compare(dev, y, cols), S.compare(dev, y, cols, later=new)
    late, other = split(alter(S.table(e, o, cot, 5)))[0], split(alter(S.table(o, e, cot)))[0]
    r = dict(test=name, h=h, dev=line(z, y, 100 - 5 / 9), new=line(w, y, 95), null99=100 * np.percentile(S.shuffled(dev, y, cols, times), 99))
    r["late"], r["oanda"] = 100 * base.r2(S.compare(late, y, cols)), 100 * base.r2(S.compare(other, y, cols))
    for k, q, m, d, lim in (("trB", z, "B", e, .55), ("trA", z, "A", e, .55), ("trB25", w, "B", e, .55), ("trA25", w, "A", e, .55), ("trB_oanda", z, "B", o, None), ("trB_limit", z, "B", o, .55)):
        r[k] = money(q, d, h, m, lim)
    t, n = r["trB"], r["new"]
    r["marks"] = {"1 beats price-only (interval allows for nine tests)": r["dev"]["lo"] > 0, "2 beats 99% of shuffled runs": r["dev"]["gain"] > r["null99"], "3 both years": min(r["dev"]["year"].values()) > 0,
                  "4 every session": min(r["dev"]["session"].values()) > 0, "5 five more minutes of delay": r["late"] > 0, "6 repeats on OANDA": r["oanda"] > 0,
                  "7 300 trades, profit after costs (95%)": t["n"] >= 300 and t["lo"] > 0, "8 better trades than price-only": t.get("r", -9) > r["trA"].get("r", -9), "9 holds in 2025: forecast (95%) and profit": n["lo"] > 0 and r["trB25"].get("r", -9) > 0}
    return r


def size(h):
    x = S.table(S.exness(), S.oanda(), S.positioning())
    dev, new = split(x)
    y = f"size{h}"
    x_ok = lambda q: q[q[f"usual_size{h}"].notna()]
    k = dict(cols=["act", "act240"], control=SIZE_CONTROL(h))
    return dict(test="size", h=h, dev=line(S.compare(x_ok(dev), y, **k), y, 100 - 5 / 3), new=line(S.compare(x_ok(dev), y, later=x_ok(new), **k), y, 95))


def cost(_):
    x = S.table(S.exness(), S.oanda(), S.positioning())
    dev, new = split(x[x.cost_next.notna()])
    k = dict(cols=["act"], control=COST_CONTROL)
    return dict(test="cost", h=30, dev=line(S.compare(dev, "cost_next", **k), "cost_next", 95), new=line(S.compare(dev, "cost_next", later=new, **k), "cost_next", 95))


def week(a):
    name, h = a
    x = S.weekly(S.daily(), S.positioning())
    dev, new = x[x.day < "2023-01-01"], x[x.day >= "2023-01-01"]
    y = f"y{h}"
    def show(z, level):
        q = z.assign(day=z.day.dt.to_period("Q").dt.start_time)                 # intervals drawn from whole quarters
        r = line(q, y, level); r["year"] = (100 * z.gain.groupby(z.day.dt.year).sum() / z.base.groupby(z.day.dt.year).sum()).round(1).to_dict()
        return r
    c = S.W_SETS[name]
    return dict(test="week " + name, h=h, dev=show(S.w_compare(dev, y, c), 100 - 5 / 6), new=show(S.w_compare(dev, y, c, later=new), 95))


if __name__ == "__main__":
    fake = float(sys.argv[2]) if sys.argv[1:2] == ["--fake"] else None
    times = 40 if fake is not None else 200
    with ProcessPoolExecutor(10) as p:
        jobs = [p.submit(direction, (n, h, times, fake)) for n in S.SETS for h in S.HOURS if fake is None or n == "activity"]
        if fake is None:
            jobs += [p.submit(size, h) for h in S.HOURS] + [p.submit(cost, 0)] + [p.submit(week, (n, h)) for n in S.W_SETS for h in (5, 20)]
        out = [j.result() for j in jobs]
    if fake is None:
        pd.to_pickle(out, os.path.join(S.DATA, "research-10r", "results.pkl"))
    f = lambda r: {k: (round(float(v), 3) if isinstance(v, (float, np.floating)) else v) for k, v in r.items()}
    for r in out:
        print("\n==", r["test"], r["h"])
        for k, v in r.items():
            if isinstance(v, dict):
                print("  ", k, f(v) if k != "marks" else "FAILED: " + "; ".join(m for m, ok in v.items() if not ok))
            elif k not in ("test", "h"):
                print("  ", k, round(v, 3))
