"""Second implementation, sharing no code with study.py: plain loops over arrays, ordinary least squares.
Also a stronger price-only model for movement size, added AFTER the results as a robustness check."""
import glob, os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np, pandas as pd
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data")

def grid(src):
    if src == "exness":
        e = pd.concat([pd.read_pickle(f) for f in sorted(glob.glob(D + "/research-10r/min/*.pkl"))]); n = e.n
    else:
        e = pd.concat([pd.read_csv(f"{D}/research-06/{f}.csv") for f in ("dev-1m", "y25-1m")]); e.index = pd.to_datetime(e.time, unit="ms", utc=True); n = e.volume
    e = e[~e.index.duplicated()]; n = n[~n.index.duplicated()]
    g = pd.date_range("2022-12-01", "2026-01-01", freq="min", tz="UTC", inclusive="left")
    m = lambda k: ((e["bid_" + k] + e["ask_" + k]) / 2).reindex(g).to_numpy()
    return g, m("open"), m("high"), m("low"), m("close"), n.reindex(g).fillna(0).to_numpy()

def rows(src):
    g, O, H, L, C, N = grid(src)
    ny = g.tz_convert("America/New_York"); nm = np.asarray(ny.hour * 60 + ny.minute)
    ld, jp = (np.asarray(z.hour * 60 + z.minute) for z in (g.tz_convert("Europe/London"), g.tz_convert("Asia/Tokyo")))
    hist, out, rng = {}, [], {}
    for i in range(300, len(g) - 300, 30):
        t = nm[i]
        s = "N" if 480 <= t < 1020 else "L" if 480 <= ld[i] < 1020 else "T" if 540 <= jp[i] < 1080 else None
        if s is None or np.isnan(C[i - 1]) or np.isnan(C[i - 31]) or np.isnan(O[i + 1]): continue
        n30 = N[i - 30:i].sum(); r30 = np.nanmax(H[i - 30:i]) - np.nanmin(L[i - 30:i])
        c = C[i - 31:i]; c = c[~np.isnan(c)]; rv = np.sqrt((np.diff(c) ** 2).sum()); path = np.abs(np.diff(c)).sum()
        r5 = np.nanmax(H[i - 5:i]) - np.nanmin(L[i - 5:i]) if not np.isnan(H[i - 5:i]).all() else np.nan
        bars = np.nansum(H[i - 30:i] - L[i - 30:i]); z = dict(i=i, t=t, s=s, day=(g[i].tz_convert("America/New_York").tz_localize(None) + pd.Timedelta(hours=7)).normalize(), n=n30, rng=r30, rv=rv, path=path, r5=r5, bars=bars, mv=C[i - 1] - C[i - 31])
        k = C[i - 241:i]; z["r240"] = np.nanmax(H[i - 240:i]) - np.nanmin(L[i - 240:i])
        for h in (30, 60, 240):
            ok = (t >= 1020 or t + 1 + h <= 1005) and not np.isnan(O[i + 1 + h])
            z[f"nx{h}"] = np.nanmax(H[i + 1:i + 1 + h]) - np.nanmin(L[i + 1:i + 1 + h]) if ok else np.nan
            z[f"y{h}"] = O[i + 1 + h] - O[i + 1] if ok else np.nan
        p = hist.setdefault(t, [])
        if len(p) >= 20:
            q = p[-20:]
            z["un"] = np.mean([a["n"] for a in q]); z["ur"] = np.mean([a["rng"] for a in q])
            for h in (30, 60, 240):
                w = [a[f"nx{h}"] for a in q if a[f"nx{h}"] > 0]; z[f"u{h}"] = np.mean(w) if w else np.nan
        p.append(z); out.append(z)
    return pd.DataFrame(out)

def gain(x, y, A, B):
    x = x[np.isfinite(x[[y] + A + B]).all(axis=1)]
    q = x.day.dt.to_period("Q").astype(str).to_numpy(); yr = x.day.dt.year.to_numpy(); Y = x[y].to_numpy()
    X = {k: np.c_[np.ones(len(x)), x[c].to_numpy()] for k, c in (("A", A), ("B", A + B))}
    def e(tr, te): return [((Y[te] - X[k][te] @ np.linalg.lstsq(X[k][tr], Y[tr], rcond=None)[0]) ** 2).sum() for k in "AB"] + [((Y[te] - Y[tr].mean()) ** 2).sum()]
    d = np.sum([e((q != k) & (yr < 2025), q == k) for k in np.unique(q[yr < 2025])], axis=0); n = e(yr < 2025, yr == 2025)
    return [round(100 * (d[0] - d[1]) / d[2], 3), round(100 * (n[0] - n[1]) / n[2], 3), round(100 * (1 - d[0] / d[2]), 1)]

def job(src):
    x = rows(src); l = np.log; x = x[(x.day >= "2023-01-01") & (x.n > 0) & (x.rng > 0)].copy(); o = [f"{src}: decisions {len(x)}"]
    x["act"] = l(x.n / x.un); x["busy"] = l(x.rng / x.ur); x["m"] = x.mv / x.ur; x["bm"] = x.busy * x.m
    for s in "TLN": x["am" + s] = x.act * x.m * (x.s == s)
    x["lr"], x["l240"], x["lrv"], x["lp"], x["l5"], x["lb"] = l(x.rng), l(x.r240), l(x.rv.clip(1e-3)), l(x.path.clip(1e-3)), l(x.r5.clip(1e-2)), l(x.bars)
    for h in (30, 60, 240):
        x["Y"] = x[f"y{h}"] / x[f"u{h}"]; x["S"] = l(x[f"nx{h}"].where(x[f"nx{h}"] > 0)); x["us"] = l(x[f"u{h}"])
        weak = ["us", "lr", "l240", "busy"]; strong = weak + ["lrv", "lp", "l5", "lb"]
        o.append(f"{src} {h}: direction gain dev/2025 {gain(x,'Y',['m','bm'],['amT','amL','amN'])[:2]} | size {gain(x,'S',weak,['act'])} | size, stronger price-only {gain(x,'S',strong,['act'])}")
        z = x[x.Y.notna() & (x.day < '2025-01-01')]; cut = z.act.quantile([.2, .8]).tolist(); big = z.m.abs() >= z.m.abs().quantile(.6); still = z.m.abs() <= z.m.abs().quantile(.4)
        same = lambda k: (len(z[k]), round(100 * (np.sign(z.m[k]) == np.sign(z.Y[k])).mean(), 1), round((np.sign(z.m[k]) * z.Y[k]).mean(), 4))
        o.append(f"   after a large move: quiet {same(big & (z.act <= cut[0]))} middle {same(big & (z.act > cut[0]) & (z.act < cut[1]))} busy {same(big & (z.act >= cut[1]))} | busy but still {same(still & (z.act >= cut[1]))}")
        q = pd.qcut(z.act, 5, labels=False); o.append("   next range vs usual by activity fifth " + str((z[f'nx{h}'] / z[f'u{h}']).groupby(q).median().round(2).tolist()))
    return "\n".join(o)

if __name__ == "__main__":
    with ProcessPoolExecutor(2) as p:
        for r in p.map(job, ["exness", "oanda"]): print(r)
