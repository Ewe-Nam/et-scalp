"""Second implementation from PROTOCOL.md: plain loops over raw prices, sharing no code with lib.py.   python check.py 2024_03"""
import os, sys, zipfile
import numpy as np, pandas as pd
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data"); month = sys.argv[1]; M = 60_000
y = pd.Period(month.replace("_", "-"), "M")
def raw(p):
    z = zipfile.ZipFile(os.path.join(D, "research-10r", "ex", f"x_{p.year}_{p.month:02d}.zip")); d = pd.read_csv(z.open(z.namelist()[0]), usecols=["Timestamp", "Bid", "Ask"])
    t = pd.to_datetime(d.Timestamp.str.replace("Z", ""), format="ISO8601"); d = d.assign(t=t.values.astype("datetime64[ms]").astype("int64")).drop(columns="Timestamp")
    return d.drop_duplicates(["t", "Bid", "Ask"])
q = pd.concat([raw(y - 1), raw(y)]); t, bid, ask = q.t.values, q.Bid.values, q.Ask.values; mid = (bid + ask) / 2
g = pd.DataFrame(dict(k=t // M, b=bid, a=ask)).groupby("k"); x = g.agg(["first", "max", "min", "last"]); n = g.size().values.astype(float)
O, H, L, C = [((x["b"][k] + x["a"][k]) / 2).values for k in ("first", "max", "min", "last")]; I = x.index.values
at = {k: i for i, k in enumerate(I)}; TR = np.r_[np.nan, [max(H[i], C[i - 1]) - min(L[i], C[i - 1]) for i in range(1, len(I))]]
blocks = {}
for i, k in enumerate(I): blocks.setdefault(k // 5, []).append(i)
F5 = sorted(blocks); f_at = {k: i for i, k in enumerate(F5)}
fo, fh, fl, fc = [np.array([fn(blocks[k]) for k in F5]) for fn in (lambda b: O[b[0]], lambda b: max(H[b]), lambda b: min(L[b]), lambda b: C[b[-1]])]
ftr = np.r_[np.nan, [max(fh[i], fc[i - 1]) - min(fl[i], fc[i - 1]) for i in range(1, len(F5))]]
first = y.start_time.value // 10**6 // M; lo_i = np.searchsorted(I, first)


def base_ok(i):
    return i >= 70 and I[i] - I[i - 30] == 30 and I[i] - I[i - 70] <= 75 and (I[i] + 1) % 1440 < 1170


def usual(i): return TR[i - 69:i - 9].mean()
def newest5(minute):                                                   # newest five-minute bar finished by the start of this minute
    k = minute // 5 - 1
    while k not in f_at: k -= 1
    return f_at[k]


def A(i, s):
    U = usual(i); c = s * C; b3, b2, b1 = c[i] - c[i - 3], c[i - 3] - c[i - 6], c[i - 6] - c[i - 9]
    if not (b3 >= 1.5 * U and b3 > b2 > b1 and b2 > 0 and b3 - b1 >= U): return
    st = [c[j] - c[j - 1] for j in range(i - 5, i + 1)]; old = [c[j] - c[j - 1] for j in range(i - 11, i - 5)]
    e, e0 = sum(st) / sum(map(abs, st)), sum(old) / sum(map(abs, old))
    if e < .6 or e <= e0 or max(st) > .5 * sum(st) or n[i - 2:i + 1].mean() < 1.25 * n[i - 69:i - 9].mean(): return
    k = newest5(I[i] + 1 - 9)
    if F5[k] - F5[k - 12] != 12 or s * (fc[k] - fc[k - 11:k + 1].mean()) > ftr[k - 11:k + 1].mean(): return
    return (s * min(L[i - 5:i + 1])) if s == 1 else -max(H[i - 5:i + 1])


def box(k): return max(fh[k - 5:k + 1]) - min(fl[k - 5:k + 1])
def B(i, s):
    k = newest5(I[i])
    if I[i] - (F5[k] + 1) * 5 >= 5 or F5[k] - F5[k - 5] != 5: return
    past, z = [], F5[k] - 288
    while len(past) < 20 and z >= F5[0]:                               # the last 20 rows at this clock time, blank where the six bars had a hole
        if z in f_at: past.append(box(f_at[z]) if f_at[z] >= 5 and F5[f_at[z]] - F5[f_at[z] - 5] == 5 else np.nan)
        z -= 288
    past = [p for p in past if p == p]
    if len(past) < 10 or box(k) > .6 * np.median(past): return
    r = at[blocks[F5[k]][-1] * 0 + I[blocks[F5[k]][-1]]]; edge = max(fh[k - 5:k + 1]) if s == 1 else -min(fl[k - 5:k + 1])
    if s * C[i] <= edge or TR[i] < 2 * TR[r - 29:r + 1].mean() or s * (C[i] - O[i]) < .6 * (H[i] - L[i]): return
    return L[i] if s == 1 else -H[i]


def c_all():
    out = []; S = pd.Series(C); q15, q85 = S.rolling(240).quantile(.15).values, S.rolling(240).quantile(.85).values
    for s in (1, -1):
        hi, lo, c, o = (H, L, C, O) if s == 1 else (-L, -H, -C, -O); i = max(lo_i - 2000, 260)
        while i < len(I):
            e = q15[i - 1] if s == 1 else -q85[i - 1]
            def inside(j): return c[j] > (q15[j - 1] if s == 1 else -q85[j - 1])
            if base_ok(i) and I[i] - I[i - 240] <= 250 and lo[i] <= e - usual(i) and all(inside(j) for j in range(i - 10, i)):
                U, under, low, j = usual(i), 0, 1e9, i
                while j < len(I) and j - i <= 10 and I[j] - I[i] == j - i:
                    low = min(low, lo[j]); under += c[j] < e
                    if under == 5: break
                    if c[j] >= e + .25 * U and c[j] > o[j]:
                        if base_ok(j): out.append((j, s, low - .25 * U))
                        break
                    j += 1
                i = min(j, i + 10, len(I) - 1)
            i += 1
    return out


def d_all():
    out = []
    for s in (1, -1):
        hi, lo, c = (H, L, C) if s == 1 else (-L, -H, -C); used = set()
        for k in range(20, len(F5)):
            if F5[k] - F5[k - 3] != 3: continue
            m = ftr[k - 14:k - 2].mean(); top5, bot5 = (max(fh[k - 2:k + 1]), min(fl[k - 2:k + 1])); gain = s * (fc[k] - fc[k - 3])
            if not (gain >= 2.5 * m and gain >= .7 * (top5 - bot5)): continue
            a, z = blocks[F5[k - 2]][0], blocks[F5[k]][-1]; low0 = min(lo[a:z + 1])
            for j in range(z + 1, min(z + 31, len(I))):
                if (I[j] + 1) - (F5[k] + 1) * 5 != j - z: break
                w = hi[a:j + 1]; x = a + max(p for p in range(len(w)) if w[p] == w.max())
                if j - x > 20 or x in used: break
                if j - x < 6 or not base_ok(j): continue
                U = usual(j); low = min(lo[x + 1:j + 1]); back = (hi[x] - low) / (hi[x] - low0)
                if back < .25 or back > .62: continue
                e3 = min(lo[x + 1:j - 2]); e6 = min([hi[x], *lo[x + 1:j - 5]]); l3, h3 = min(lo[j - 2:j + 1]), max(hi[j - 2:j + 1])
                if e6 - e3 < .5 * U or e3 - l3 > .25 * U or c[j] < (h3 + l3) / 2 or n[j - 2:j + 1].mean() < n[x + 1:j - 2].mean(): continue
                used.add(x); out.append((j, s, low - .25 * U)); break
    return out


def trade(i, s, base):
    T, U = (I[i] + 1) * M, usual(i); w = np.searchsorted(t, T, "right") - 1; z = np.searchsorted(t, T + 1000, "right") - 1
    if T + 1000 - t[z] > 3000 or s * (mid[z] - mid[w]) > 2 * U: return
    out = bid if s == 1 else ask; pay = (ask if s == 1 else bid)[z] + s * .05; room = max(s * out[z] - base, 2 * U)
    if room > 6 * U: return
    R = room + s * (pay - out[z]); stop = s * out[z] - room; end = T + 1000 + 300_000 + 1000; j = z + 1; last = out[z]
    while j < len(t) and t[j] <= end:
        last = out[j]
        if s * last <= stop + 1e-9: break
        j += 1
    else:
        if end - t[j - 1] > 3000 and j < len(t): last = out[j]
    return (s * (last - pay) - .05) / R


R, _ = pd.read_pickle(os.path.join(D, "research-18", "exness.pkl"))
cand = dict(C=c_all(), D=d_all()); rng = range(max(lo_i - 30, 100), len(I))
for name, f in (("A", A), ("B", B)): cand[name] = [(i, s, b) for i in rng if base_ok(i) for s in (1, -1) for b in [f(i, s)] if b is not None]
bad = 0
for k in "ABCD":
    last, mine = -10**9, {}
    for i, s, b in sorted(cand[k], key=lambda r: (I[r[0]], r[1])):
        if I[i] - last < 6: continue
        last = I[i]
        if (I[i] + 1) * M <= first * M: continue
        r = trade(i, s, b)
        if r is not None: mine[((I[i] + 1) * M, s)] = r
    d = R[k]; d = d[(d["T"] > first * M) & (d["T"] <= y.end_time.value // 10**6)]; theirs = dict(zip(zip(d["T"], d.side), d.F300))
    both = set(mine) & set(theirs); off = sum(abs(mine[x] - theirs[x]) > 1e-6 for x in both); bad += off + len(set(mine) ^ set(theirs))
    print(month, k, "study", len(theirs), "recheck", len(mine), "same signal", len(both), "different result", off, "only one side:", sorted(set(mine) ^ set(theirs))[:4])
