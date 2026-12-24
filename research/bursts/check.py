"""Second implementation from PROTOCOL.md: raw file, plain loops, no code from lib.py.   python check.py 2024_03 [first day] [days]"""
import bisect, os, sys, zipfile
import numpy as np, pandas as pd
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data"); month = sys.argv[1]; d0, nd = int(sys.argv[2]), int(sys.argv[3])
z = zipfile.ZipFile(os.path.join(D, "research-10r", "ex", f"x_{month}.zip")); f = pd.read_csv(z.open(z.namelist()[0]), usecols=["Timestamp", "Bid", "Ask"]).drop_duplicates()
f["t"] = pd.to_datetime(f.Timestamp.str.replace("Z", ""), format="ISO8601").values.astype("datetime64[ms]").astype("int64")
a = pd.Timestamp(month.replace("_", "-") + f"-{d0:02d}").value // 10**6; f = f[(f.t >= a - 7_200_000) & (f.t < a + nd * 86_400_000)]
t, b, k = f.t.tolist(), f.Bid.tolist(), f.Ask.tolist(); START = t[0] // 1000 + 1; X, OK = [], []; j = 0
for s in range(START, t[-1] // 1000 + 1):
    while j + 1 < len(t) and t[j + 1] <= s * 1000: j += 1
    X.append((b[j] + k[j]) / 2); OK.append(s * 1000 - t[j] <= 3000)
def spread15(e):
    v = [X[i] - X[i - 15] for i in range(e - 1799, e + 1) if OK[i] and OK[i - 15]]; return np.std(v) if len(v) >= 1440 else None
def find(w, step, straight):
    out, i = [], 1815 + w
    while i < len(X):
        s = START + i; d = X[i] - X[i - w]; jump = 1
        if abs(d) >= .25 and s % 86400 < 73800 and all(OK[i - w:i + 1]) and abs(d) >= straight * sum(abs(X[i - n] - X[i - n - step]) for n in range(0, w, step)):
            u = spread15(i - w)
            if u and abs(d) >= 4 * u * (w / 15) ** .5: out.append((i, 1 if d > 0 else -1, abs(d))); jump = 180
        i += jump
    return out
def at(when): return bisect.bisect_right(t, when) - 1
def follow(T, s, x0, size):
    w = T + 1000; i = at(w)
    if w - t[i] > 3000 or t[-1] < w + 901_000: return
    out = b if s == 1 else k; pay = (k[i] if s == 1 else b[i]) + .05 * s; room = max(s * (out[i] - x0) + size, .5, .5 * size); stop = out[i] - s * room; R = abs(pay - stop); res = {}
    def done(p): return (s * (p - pay) - .05) / R
    def timed(sec):
        e = w + sec * 1000 + 1000; n = i + 1
        while n < len(t) and t[n] <= e:
            if s * (out[n] - stop) <= 1e-9: return done(out[n])
            n += 1
        if e - t[n - 1] > 3000:
            if s * (out[n] - stop) <= 1e-9: return done(out[n])
            return done(out[n])
        return done(out[n - 1])
    for h in (15, 60, 120, 300): res[f"F{h}"] = timed(h)
    c = w // 1000 - START; best, when, sec = 0, 0, 300
    for n in range(0, 301):
        v = s * (X[c + n] - X[c])
        if v > best: best, when = v, n
        if n >= 15 and n - when >= 15 and v < s * (X[c + n - 15] - X[c]): sec = n; break
    res["WEAK"] = timed(sec); sec = next((n for n in range(301) if s * (X[c + n] - x0) <= -.5 * size), 300); res["INVALID"] = timed(sec); return res
R, _, _ = pd.read_pickle(os.path.join(D, "research-19", "exness.pkl")); lo, hi = a, a + nd * 86_400_000 - 3_600_000
for code, w in dict(S5=(5, 1, .7), S15=(15, 1, .5), S60=(60, 5, .6), S180=(180, 15, .6)).items():
    mine = {}
    for i, s, size in find(*w):
        r = follow((START + i) * 1000, s, X[i], size)
        if r: mine[(START + i) * 1000, s] = r
    d = R[code, "NOW"]; first = lo + 3 * 3_600_000; d = d[(d["T"] >= first) & (d["T"] < hi)]; theirs = {(r["T"], r["side"]): r for r in d.to_dict("records")}; mine = {q: v for q, v in mine.items() if first <= q[0] < hi}
    both = set(mine) & set(theirs); off = sum(any(abs(mine[q][e] - theirs[q][e]) > 1e-6 for e in mine[q]) for q in both)
    print(month, code, "study", len(theirs), "recheck", len(mine), "same", len(both), "different result", off, "one side only", len(set(mine) ^ set(theirs)))
