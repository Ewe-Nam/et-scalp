"""python research/adaptive-exit/report.py     Reads data/research-16/*.pkl and prints every table."""
import os, sys
import numpy as np, pandas as pd
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import portfolio
OUT = os.path.join(HERE, "..", "..", "data", "research-16"); SHOW = ["F5", "F10", "F15", "F30", "F60", "F120", "F300", "T1", "T2", "M1", "M5", "AD", "AT"]
rng = np.random.default_rng(16)


def load(src):
    E, W = [], []
    for r in pd.read_pickle(os.path.join(OUT, src + ".pkl")):
        E.append(r["entries"]); W.append(r["rows"])
    E, W = pd.concat(E, ignore_index=True), pd.concat(W, ignore_index=True)
    E = E.sort_values("t", kind="stable").reset_index(drop=True); E["id"] = E.index
    E["day"] = E.t // 86_400_000; E["year"] = pd.to_datetime(E.t, unit="ms").dt.year
    return E, W.merge(E[["key", "n", "id", "day", "year", "t", "R"]], on=["key", "n"]).sort_values(["m", "id"])


def boot(x, day, conf=95, reps=4000):
    """Whole days resampled. x may be a paired difference."""
    g = pd.DataFrame(dict(x=x, d=day)).groupby("d").x.agg(["sum", "size"]).values
    w = rng.integers(0, len(g), (reps, len(g))); s = g[w].sum(1); m = s[:, 0] / s[:, 1]
    return np.percentile(m, [(100 - conf) / 2, 50 + conf / 2])


def fall(c):
    """Largest drop of an equity line from its own peak, starting at zero."""
    c = np.r_[0, c]; return (np.maximum.accumulate(c) - c).max()


def dd(x):
    return fall(np.cumsum(x))


def summary(w):
    n, win = w.net, w.net > 0; hit = w.reached
    order = np.argsort((w.t + w.hold * 1000).values, kind="stable")
    return dict(n=len(w), win=100 * win.mean(), avg=n.mean(), usd=w.usd.mean(), total=n.sum(), avgW=n[win].mean(), avgL=n[~win].mean(), mae=w.mae.mean(), mfe=w.mfe.mean(), give=w.give.mean(),
                dd=dd(n.values[order]), hold=w.hold.mean(), med=w.hold.median(), mx=w.hold.max(), early=100 * w.early[win].mean(), rev=100 * (~win)[hit].mean() if hit.any() else np.nan,
                cost=100 * w.cost.sum() / w["mid"].clip(lower=0).sum(), gross=(w["mid"] / w.R).mean())


def tables(src):
    E, W = load(src); by = {m: g.reset_index(drop=True) for m, g in W.groupby("m")}
    assert all(len(g) == len(E) and (g.id.values == E.id.values).all() for g in by.values()), "every exit must use the same entries"
    pd.set_option("display.width", 250, "display.max_columns", 40, "display.float_format", "{:.3f}".format)
    assert 40 < 100 * (E.side == 1).mean() < 60
    print(f"\n######## {src}: {len(E)} entries, {E.day.nunique()} days, long {100*(E.side==1).mean():.1f}%, R median by year", E.groupby("year").R.median().round(2).to_dict(), "ATR", E.groupby("year").atr.median().round(2).to_dict(), "spread", E.assign(s=E.ask-E.bid).groupby("year").s.mean().round(3).to_dict(), "cost R", {y: round(float(((g.ask-g.bid+.1)/g.R).mean()),3) for y,g in E.groupby("year")})
    print("entries by year", E.groupby("year").size().to_dict(), "| spread within 55 points %", E.assign(s=(E.ask-E.bid)<=.55+1e-9).groupby("year").s.mean().mul(100).round(1).to_dict())
    print(pd.DataFrame({m: summary(by[m]) for m in SHOW}).T.to_string())
    print("\nby year: average net R [95%], before-cost midpoint R")
    for m in SHOW:
        o = []
        for y, g in by[m].groupby("year"): a = boot(g.net, g.day); o.append(f"{y} {g.net.mean():+.3f} [{a[0]:+.3f},{a[1]:+.3f}] mid {(g['mid']/g.R).mean():+.3f}")
        a = boot(by[m]["mid"] / by[m].R, by[m].day); print(f"{m:5s}", " | ".join(o), f"| all mid {(by[m]['mid']/by[m].R).mean():+.3f} [{a[0]:+.3f},{a[1]:+.3f}]")
    print("\npaired improvement over F300 [98.75%], and over its shuffled control")
    for m in ("T1", "T2", "M1", "M5", "AD", "AT"):
        o = []
        for lab, q in (("2023-24", E.year < 2025), ("2025", E.year == 2025)):
            x = (by[m].net - by["F300"].net)[q]; a = boot(x, E.day[q], 98.75); s = f"{lab} {x.mean():+.3f} [{a[0]:+.3f},{a[1]:+.3f}]"
            if m in ("M1", "M5", "AD"):
                c = np.mean([by[f"{m}?{r}"].net.values for r in range(5)], 0); x = (by[m].net - c)[q]; a = boot(x, E.day[q], 98.75); s += f" ctrl {x.mean():+.3f} [{a[0]:+.3f},{a[1]:+.3f}]"
            if m == "AT": x = (by[m].net - by["AD"].net)[q]; a = boot(x, E.day[q], 98.75); s += f" vs AD {x.mean():+.3f} [{a[0]:+.3f},{a[1]:+.3f}]"
            o.append(s)
        print(f"{m:4s}", " | ".join(o))
    print("\nmaximum time: net R (before-cost R) hold")
    for m in ("T1", "T2", "M1", "M5", "AD", "AT"):
        print(m, " ".join(f"| {c}: {by[k].net.mean():+.3f} ({(by[k]['mid']/by[k].R).mean():+.3f}) {by[k].hold.mean()/60:.1f}m" for c in (5, 15, 30, 60) for k in [m if c == 30 else f"{m}@{c}"] if k in by))
    if "AD~3s" in by:
        print("\ndesk speed: net R at every tick / 3 s / 8 s"); print(" ".join(f"{m} {by[m].net.mean():+.3f}/{by[m+'~3s'].net.mean():+.3f}/{by[m+'~8s'].net.mean():+.3f};" for m in SHOW))
    print("\nwhy closed %", {m: (100 * by[m].why.value_counts(normalize=True)).round(1).to_dict() for m in ("F300", "T1", "M1", "M5", "AD", "AT")})
    return E, by


def marks():
    """Midpoint-free marks: each minute's last bid and ask."""
    d = os.path.join(OUT, "..", "research-10r", "min"); f = [x for x in sorted(os.listdir(d)) if x[:4] in ("2023", "2024", "2025")]
    m = pd.concat([pd.read_pickle(os.path.join(d, x))[["bid_close", "ask_close"]] for x in f]); return pd.DatetimeIndex(m.index).as_unit("ms").asi8 + 60_000, m.bid_close.values, m.ask_close.values


def book(E, x, taken, M):
    """Equity marked each minute: closed results plus open positions at the price that would close them."""
    T, bid, ask = M; e, r = E[taken], x[taken]; end = (e.t + r.hold * 1000).values; eq = np.zeros(len(T)); cnt = np.zeros(len(T), int)
    a, z = np.searchsorted(T, e.t.values, "left"), np.searchsorted(T, end, "left")
    for i, (s, p, R, net) in enumerate(zip(e.side.values, e.price.values, e.R.values, r.net.values)):
        q = slice(a[i], z[i]); eq[q] += s * ((bid if s == 1 else ask)[q] - p) / R; cnt[q] += 1
    done = np.zeros(len(T) + 1); np.add.at(done, z, r.net.values); eq += np.cumsum(done[:-1]); assert cnt.max() <= 6
    assert abs(eq[-1] - r.net.sum()) < 1e-6; return fall(eq), cnt


def folio(E, by, M):
    print("\nportfolio (Exness). cap plus no averaging down / cap only")
    active = None
    for m in SHOW:
        x = by[m]; o = []
        for na in (True, False):
            k, why, most = portfolio.admit(E, x, na); depth, cnt = book(E, x, k, M); q = x[k]
            tod = (M[0] % 86_400_000) // 3_600_000; act = (tod >= 7) & (tod < 20); y = q.groupby("year").net.sum().round(0).astype(int).to_dict()
            # exposure
            e = E[k]; end = (e.t + q.hold * 1000).values; ev = np.r_[np.c_[e.t.values, np.ones(k.sum()), e.side.values], np.c_[end, -np.ones(k.sum()), e.side.values]]; ev = ev[np.lexsort((ev[:, 1], ev[:, 0]))]
            n = np.cumsum(ev[:, 1]); assert n.max() <= 6; dur = np.diff(ev[:, 0], append=ev[-1, 0]); net = np.abs(np.cumsum(ev[:, 1] * ev[:, 2]))
            full6 = 100 * dur[n == 6].sum() / (act.sum() * 60_000); two = n >= 2
            o.append(f"taken {k.sum()} full {(why=='full').sum()} avgdown {(why=='averaging').sum()} most {most} six {full6:.2f}% open2+ {100*dur[two].sum()/max(1,dur[n>=1].sum()):.0f}% sameSide {100*dur[two&(net==n)].sum()/max(1,dur[two].sum()):.0f}% net {q.net.sum():+.0f}R avg {q.net.mean():+.3f} {y} usd/oz {q.usd.sum():+.0f} dd {depth:.0f}R mean-open {dur@n/max(1,dur[n>=1].sum()):.2f}")
        k3, w3, _ = portfolio.admit(E, x, True, cap=3); o.append(f"desk default of two positions a signal (three signals fill it): full {(w3 == 'full').sum()}")
        print(f"{m:5s} " + "\n      ".join(o))
    g = np.diff(E.t.values) / 60_000; same = E.side.values[1:] == E.side.values[:-1]
    print("signals within 5 min of the previous %", 100 * (g <= 5).mean(), "of those same side %", 100 * same[g <= 5].mean(), "within 30 min in same direction as earlier %", 100 * ((g <= 30) & same).mean(), "per day", len(E) / E.day.nunique())
    # do overlapping trades win and lose together?
    x = by["AD"].net.values; i = np.flatnonzero((g <= 5) & same); print("AD: correlation of neighbouring same-side results", np.corrcoef(x[i], x[i + 1])[0, 1], "vs trades 20 apart", np.corrcoef(x[:-20], x[20:])[0, 1])


if __name__ == "__main__":
    for s in sys.argv[1:] or ["exness", "oanda"]:
        E, by = tables(s)
        if s == "exness": folio(E, by, marks())
        else:
            print("\nportfolio (OANDA)")
            for m in SHOW:
                k, why, most = portfolio.admit(E, by[m]); q = by[m][k]; k2, w2, m2 = portfolio.admit(E, by[m], False); q2 = by[m][k2]
                print(m, "taken", k.sum(), "full", (why == "full").sum(), "avgdown", (why == "averaging").sum(), "most", most, f"net {q.net.sum():+.0f}R closed-trade dd {dd(q.net.values):.0f} | cap only: taken {k2.sum()} full {(w2=='full').sum()} most {m2} net {q2.net.sum():+.0f}R")
