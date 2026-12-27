"""python research/dealer-gap/run.py     -> data/research-23/{events,controls,five}.pkl"""
import sys, zlib; from concurrent.futures import ProcessPoolExecutor
from lib import *


def path(m): return os.path.join(DATA, "research-10r", "ex", f"x_{m // 12}_{m % 12 + 1:02d}.zip")


def prepare():
    d = minutes(); u = pd.to_datetime(d["T"], unit="ms"); d["month"] = u.dt.year * 12 + u.dt.month - 1; d["day"] = day(d["T"].values); d["clock"] = u.dt.hour * 60 + u.dt.minute; good = (d.updates >= 30) & (d.session != "") & (d["T"] >= pd.Timestamp("2023-01-01").value // 10**6)
    i = events(d["T"].values, d.x.values, d.usual.values, good.values); e = d.loc[i].copy(); e["side"] = -np.sign(e.x).astype(int); calm = d[good & (d.x.abs() < d.usual) & d.vol.notna()]; object.__setattr__(d, "pool", {k: v for k, v in calm.groupby(["session", "month"])}); parts = []
    for r in e.itertuples():
        rng = np.random.default_rng(zlib.crc32(str(r.T).encode()))
        for key in ("k1", "k2"):
            if (r.session, r.month) in d.pool and np.isfinite(r.vol):
                q = matched(d, r.Index, rng, key); parts.append(pd.DataFrame(dict(event=r.T, key=key, T=d["T"].values[q], side=r.side)) if len(q) else None)
    c = pd.concat([p for p in parts if p is not None]); u = pd.to_datetime(c["T"], unit="ms"); c["month"] = u.dt.year * 12 + u.dt.month - 1; return e, c, five_events()


def grids():
    a, b = np.load(os.path.join(DATA, "research-15", "exness-s5.npz")), np.load(os.path.join(DATA, "research-15", "oanda-s5.npz"))
    for k in sorted(set(a.files) & set(b.files)):
        f = []
        for z in (a[k], b[k]): s = z[:, 0]; f.append(pd.DataFrame(z[:, 1:], (s / 1000 if s[0] > 1e11 else s).round().astype("int64")))
        ix = np.arange(max(x.index[0] for x in f), min(x.index[-1] for x in f) + 5, 5); yield k, ix, f[0].reindex(ix), f[1].reindex(ix)


def five_events():
    """Candle columns are bid open high low close, then ask. A missing candle means no new quote."""
    out = []
    for k, ix, x, y in grids():
        seen = (x[3].notna() & y[3].notna()).values; xc, yc = x[[3, 7]].ffill(), y[[3, 7]].ffill(); g, usual = gaps(xc.mean(axis=1).values, yc.mean(axis=1).values, 360, 240); T = (ix + 5) * 1000; s = session(T); i = events(T, g, usual, seen & (s != "")); prev = yc.shift(1)
        bo, ao = y[0].fillna(prev[3]).values, y[4].fillna(prev[7]).values                 # the price standing as each candle begins
        for q in i:
            side = int(np.sign(g[q])); r = dict(T=T[q], session=s[q], x=g[q], side=-side, spread=yc[7].values[q] - yc[3].values[q], day=k); a = q + 2
            for h in H:
                z = a + h // 5
                if z < len(ix): r[f"og{h}"] = side * (bo[z] + ao[z] - bo[a] - ao[a]) / 2; r[f"on{h}"] = bo[z] - ao[a] if side > 0 else bo[a] - ao[z]
            out.append(r)
    e = pd.DataFrame(out); u = pd.to_datetime(e["T"], unit="ms"); e["month"] = u.dt.year * 12 + u.dt.month - 1; return e


def month(job):
    m, e, c, f = job; t, b, a = ticks(path(m)); r = []
    for z in (e, c, f):
        if not len(z): r.append(z); continue
        z = z.reset_index(drop=True); o = outcome(t, b, a, z["T"].values, z.side.values); q = np.searchsorted(t, z["T"].values, "right") - 1; z["age"] = z["T"].values - t[q]; r.append(pd.concat([z, o], axis=1))
    return r


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True); e, c, f = prepare(); print("events", len(e), "controls", c.groupby("key").size().to_dict(), "five-second events", len(f)); ms = sorted(set(e.month) | set(c.month) | set(f.month))
    if "count" in sys.argv: print(pd.crosstab(e["T"].map(lambda v: pd.Timestamp(v, unit="ms").year), e.session)); print("matched share", {k: round(g.event.nunique() / len(e), 2) for k, g in c.groupby("key")}); print(f.session.value_counts().to_dict()); sys.exit()
    with ProcessPoolExecutor(6) as p: R = list(p.map(month, [(m, e[e.month == m], c[c.month == m], f[f.month == m]) for m in ms]))
    for k, name in enumerate(("events", "controls", "five")): z = pd.concat([r[k] for r in R]).sort_values("T"); z = z[z.age <= 5000] if name == "events" else z; z.to_pickle(os.path.join(OUT, name + ".pkl")); print(name, len(z))
