"""Second check: re-derives random P trades from the raw files with plain loops that share nothing with lib.py. Exits 1 on any difference."""
import csv, datetime as dt, io, os, random, sys, zipfile
from bisect import bisect_right
from concurrent.futures import ProcessPoolExecutor
import pandas as pd
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data"); M = 60_000


def signal(B, T, s):
    """B: {open time: (o,h,l,c)} midpoints. True if every written rule holds at T. Returns trigger level too."""
    t = lambda k: T - k * M                                           # k=1 is the trigger bar
    up = lambda k: (B[t(k)] if s == 1 else (-B[t(k)][0], -B[t(k)][2], -B[t(k)][1], -B[t(k)][3]))
    if any(t(k) not in B for k in range(1, 22)): return None
    keys = sorted(x for x in B if x < T)[-15:]; tr = []
    for a, b in zip(keys, keys[1:]): tr.append(max(B[b][1], B[a][3]) - min(B[b][2], B[a][3]))
    atr = sum(tr) / 14; o, h, l, c = up(1)
    if not (c > up(2)[1] and c - o >= .25 * atr): return None
    j = 2
    for k in range(2, 17):
        if up(k)[1] > up(j)[1]: j = k
    pull = range(j - 1, 1, -1)
    if not 2 <= len(pull) <= 8: return None
    depth = (up(j)[1] - min(up(k)[2] for k in pull)) / atr; falls = [up(k + 1)[3] - up(k)[3] for k in pull]
    if not (.5 <= depth <= 3 and max(falls) > 0 and falls[-1] <= .5 * max(falls)): return None
    five = {}
    for x in sorted(x for x in B if x < T // (5 * M) * 5 * M): five[x // (5 * M)] = B[x][3]
    f = [five[x] for x in sorted(five)][-21:]; now, was = sum(f[1:]) / 20, sum(f[:-1]) / 20
    eff = (f[-1] - f[-13]) / sum(abs(f[-i] - f[-i - 1]) for i in range(1, 13))
    if not (s * (f[-1] - now) > 0 and s * (now - was) > 0 and s * eff >= .3): return None
    return s * h, atr


def exness(month):
    z = zipfile.ZipFile(os.path.join(D, "research-10r", "ex", f"x_{month}.zip")); E = dt.datetime(1970, 1, 1); Q = []
    for r in csv.DictReader(io.TextIOWrapper(z.open(z.namelist()[0]))):
        try: b, a = float(r["Bid"]), float(r["Ask"])
        except ValueError: continue
        if b > 0 and a >= b: Q.append(((dt.datetime.fromisoformat(r["Timestamp"].replace("Z", "")).replace(tzinfo=None) - E) // dt.timedelta(milliseconds=1), b, a))
    Q.sort(key=lambda q: q[0]); t = [q[0] for q in Q]; B = {}
    hi = {}
    for x, b, a in Q:                                                  # bars as the stored minutes make them: bid and ask separately
        k = x // M * M; v = hi.get(k)
        if v is None: hi[k] = [b, b, b, b, a, a, a, a]
        else: v[1] = max(v[1], b); v[2] = min(v[2], b); v[3] = b; v[5] = max(v[5], a); v[6] = min(v[6], a); v[7] = a
    B = {k: tuple((v[i] + v[i + 4]) / 2 for i in range(4)) for k, v in hi.items()}
    R, _ = pd.read_pickle(os.path.join(D, "research-17", "exness.pkl")); P = R["P"]
    lo = int(pd.Timestamp(month.replace("_", "-") + "-03").value // 10**6); P = P[(P["T"] >= lo) & (P["T"] <= t[-1])]
    rows = P.iloc[random.Random(4).sample(range(len(P)), 60)]; bad = 0
    for r in rows.itertuples():
        got = signal({k: B[k] for k in range(r.T - 4 * 1440 * M, r.T, M) if k in B}, r.T, r.side)
        if not got: bad += 1; print(month, "signal differs", r.T); continue
        i = bisect_right(t, r.T)
        while r.side * ((Q[i][1] + Q[i][2]) / 2 - got[0]) <= 0: i += 1
        assert t[i] <= r.T + 30_000
        at = t[i] + 1000; i = bisect_right(t, at) - 1; j = bisect_right(t, at + 5 * M) - 1; s = r.side
        mids = [s * ((q[1] + q[2]) - (Q[i][1] + Q[i][2])) / 2 for q in Q[i:j + 1]]
        g = Q[j][1] - Q[i][2] if s == 1 else Q[i][1] - Q[j][2]
        bad += at != r.at or max(abs(mids[-1] - r.m5), abs(g - r.g5), abs(max(mids) - r.up5), abs(min(mids) - r.dn5), abs(got[1] - r.atr)) > 1e-6
    return month, len(rows), bad


def oanda(year):
    A = {}
    with open(os.path.join(D, "history", "XAUUSD-1m.csv")) as f:
        for r in csv.DictReader(f):
            x = int(r["time"])
            if x >= 1767225600000: break                               # 2026 stays closed here
            if x >= 1767225600000 - (2026 - int(year)) * 366 * 1440 * M - 9 * 1440 * M: A[x] = [float(r[f"{a}_{k}"]) for a in ("bid", "ask") for k in ("open", "high", "low", "close")]
    R, _ = pd.read_pickle(os.path.join(D, "research-17", "oanda.pkl")); P = R["P"]; P = P[(pd.to_datetime(P["T"], unit="ms").dt.year == int(year)) & P.m5.notna()]
    bad, rows = 0, P.iloc[random.Random(5).sample(range(len(P)), 60)]
    for r in rows.itertuples():
        B = {k: tuple((A[k][i] + A[k][i + 4]) / 2 for i in range(4)) for k in range(r.T - 5 * 1440 * M, r.T, M) if k in A}
        got = signal(B, r.T, r.side); a, z, s = A[r.T], A[r.T + 4 * M], r.side
        m = s * (z[3] + z[7] - a[0] - a[4]) / 2; g = z[3] - a[4] if s == 1 else a[0] - z[7]
        bad += not got or max(abs(m - r.m5), abs(g - r.g5), abs(got[1] - r.atr)) > 1e-6
    return "oanda " + year, len(rows), bad


if __name__ == "__main__":
    with ProcessPoolExecutor(4) as p:
        got = [f.result() for f in [p.submit(exness, "2023_06"), p.submit(exness, "2025_08"), p.submit(oanda, "2024"), p.submit(oanda, "2025")]]
    print(got); sys.exit(any(b for *_, b in got))
