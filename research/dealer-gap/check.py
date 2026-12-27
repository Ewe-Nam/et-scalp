"""Second implementation from PROTOCOL.md: raw ticks and plain loops, sharing no code with lib.py.   python research/dealer-gap/check.py"""
import csv, io, os, tempfile, zipfile; from bisect import bisect_right; from concurrent.futures import ProcessPoolExecutor; from datetime import datetime, timezone; from statistics import median; from zoneinfo import ZoneInfo
import numpy as np, pandas as pd
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data"); TMP = os.path.join(tempfile.gettempdir(), "gap-check"); MONTHS = [(2022, 12)] + [(y, m) for y in (2023, 2024, 2025) for m in range(1, 13)]


def read(ym):
    z = zipfile.ZipFile(os.path.join(D, "research-10r", "ex", "x_%d_%02d.zip" % ym)); f = pd.read_csv(z.open(z.namelist()[0]), usecols=["Timestamp", "Bid", "Ask"], dtype={"Timestamp": str}); s = f.Timestamp.str
    t = ((pd.to_datetime(s.slice(0, 19)) - pd.Timestamp("1970-01-01")).dt.total_seconds().values.astype("int64") * 1000 + s.slice(20, 23).astype(int).values); o = np.argsort(t, kind="stable"); t, b, a = t[o], f.Bid.values[o], f.Ask.values[o]
    np.savez(os.path.join(TMP, "%d_%02d.npz" % ym), t=t, b=b, a=a); e = np.flatnonzero(np.r_[t[1:] // 60000 != t[:-1] // 60000, True]); return dict(zip((t[e] // 60000).tolist(), zip(((b[e] + a[e]) / 2).tolist(), t[e].tolist())))


def where(ms):
    u = datetime.fromtimestamp(ms / 1000, timezone.utc); on = lambda z, x, y: (lambda v: v.weekday() < 5 and x <= v.hour < y)(u.astimezone(ZoneInfo(z))); l, n = on("Europe/London", 8, 17), on("America/New_York", 8, 17)
    return "Overlap" if l and n else "London" if l else "New York" if n else "Tokyo" if on("Asia/Tokyo", 9, 18) else ""


def price(job):
    ym, ev = job; z = np.load(os.path.join(TMP, "%d_%02d.npz" % ym)); t, b, a = z["t"].tolist(), z["b"], z["a"]; out = []
    for T, side in ev:
        q = lambda w: (lambda i: (b[i], a[i], w - t[i]))(bisect_right(t, w) - 1); r = dict(T=T, s2=side)
        for d in (0, 3, 5, 10):
            x = q(T + d * 1000)
            for h in (5, 15, 30, 60, 120, 300):
                y = q(T + d * 1000 + h * 1000); ok = x[2] <= 20000 and y[2] <= 20000; r[f"G{h}d{d}"] = side * ((y[0] + y[1]) - (x[0] + x[1])) / 2 if ok else np.nan; r[f"N{h}d{d}"] = (y[0] - x[1] if side > 0 else x[0] - y[1]) if ok else np.nan
        out.append(r)
    return out


if __name__ == "__main__":
    os.makedirs(TMP, exist_ok=True); last = {}
    with ProcessPoolExecutor(6) as p:
        for r in p.map(read, MONTHS): last.update(r)
        g, dev, ev, prev = [], [], [], -10**18
        with open(os.path.join(D, "history", "XAUUSD-1m.csv")) as f:
            for r in csv.DictReader(f):
                k = int(r["time"]) // 60000
                if k >= 29454240: break                                              # 1 January 2026
                if k not in last: continue
                x = last[k][0] - (float(r["bid_close"]) + float(r["ask_close"])) / 2; T = (k + 1) * 60000
                if len(g) >= 20:
                    m = median(g[-30:]); dev.append(abs(g[-1] - m)); e = x - m
                    if len(dev) >= 20 and abs(e) >= .22 and abs(e) >= 4 * median(dev[-30:]) and int(r["volume"]) >= 30 and T >= 1672531200000 and T - prev >= 300000 and where(T): prev = T; ev.append((T, -1 if e > 0 else 1, where(T), T - last[k][1]))
                g.append(x)
        ev = [e for e in ev if e[3] <= 5000]; jobs = {}
        for e in ev: u = datetime.fromtimestamp(e[0] / 1000, timezone.utc); jobs.setdefault((u.year, u.month), []).append(e[:2])
        z = pd.DataFrame(sum(p.map(price, jobs.items()), []))
    for f in os.listdir(TMP): os.remove(os.path.join(TMP, f))
    z["ses2"] = [e[2] for e in ev]; a = pd.read_pickle(os.path.join(D, "research-23", "events.pkl")); m = a.merge(z, on="T", how="outer", indicator=True); w = m[m._merge == "both"]; bad = 0
    for c in [c for c in z if c[0] in "GN" and "d" in c]: bad = max(bad, int((~np.isclose(w[c[0].lower() + c[1:]], w[c], atol=1e-9, equal_nan=True)).sum()))
    print("first", len(a), "second", len(z), "matched", len(w), "| side differs", int((w.side != w.s2).sum()), "| session differs", int((w.session != w.ses2).sum()), "| most differences in any of 48 price columns:", bad); print("gross and net at 60 s, second program: %+.4f %+.4f" % (z.G60d3.mean(), z.N60d3.mean() - .1))
