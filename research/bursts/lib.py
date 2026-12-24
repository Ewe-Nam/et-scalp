"""Burst detection, entries, exits and controls exactly as PROTOCOL.md states them. Times are ms since 1970."""
import numpy as np
import pandas as pd

SEC, MIN, FRESH, SLIP, LAT = 1000, 60_000, 3000, 0.05, 1000
SHUT = int(20.5 * 60) * MIN
#            window s, step s for the path, least straightness
BURSTS = dict(S5=(5, 1, 0.7), S15=(15, 1, 0.5), S60=(60, 5, 0.6), S180=(180, 15, 0.6))
K, FLOOR, SPACE = 4.0, 0.25, 180


def grid(t, bid, ask, fresh=FRESH):
    """Midpoint in force at each whole second, and whether that quote was at most 3 seconds old."""
    s0, s1 = t[0] // SEC + 1, t[-1] // SEC; s = np.arange(s0, s1 + 1); i = np.searchsorted(t, s * SEC, "right") - 1
    return s, (bid[i] + ask[i]) / 2, s * SEC - t[i] <= fresh


def usual(x, ok, w):
    """Standard deviation of 15-second changes over the 30 minutes that ended w seconds ago. nan if under 80% of it is good."""
    d = np.full(len(x), np.nan); d[15:] = x[15:] - x[:-15]; good = np.zeros(len(x), bool); good[15:] = ok[15:] & ok[:-15]
    d = np.where(good, d, 0.0); c, c1, c2 = [np.r_[0, np.cumsum(v)] for v in (good.astype(float), d, d * d)]
    n = np.full(len(x), np.nan); e = np.arange(len(x)) - w + 1; k = np.flatnonzero(e >= 1815)
    a, b = e[k] - 1800, e[k]; m = c[b] - c[a]
    with np.errstate(all="ignore"):
        v = (c2[b] - c2[a]) / m - ((c1[b] - c1[a]) / m) ** 2
        n[k] = np.where(m >= 1440, np.sqrt(np.maximum(v, 0)), np.nan)
    return n


def detect(s, x, ok, kind, k=K, floor=FLOOR, lo=None, hi=None):
    """First second at which each burst could be known. lo, hi: instead find ordinary moves between lo and hi usual sizes."""
    w, step, straight = BURSTS[kind]; n = len(x); U = usual(x, ok, w) * np.sqrt(w / 15); d = np.zeros(n); d[w:] = x[w:] - x[:-w]
    path = np.zeros(n)
    for j in range(0, w, step): path[w:] += np.abs(x[w - j:n - j] - x[w - j - step:n - j - step])
    bad = np.r_[0, np.cumsum(~ok)]; whole = np.zeros(n, bool); whole[w:] = bad[w + 1:] - bad[:n - w] == 0
    with np.errstate(all="ignore"):
        size = np.abs(d) / U
        q = whole & (s % 86400 * SEC < SHUT) & np.isfinite(size)
        q &= ((size >= k) & (np.abs(d) >= floor) & (np.abs(d) >= straight * path)) if lo is None else ((size >= lo) & (size <= hi))
    keep, last = [], -10**12
    for i in np.flatnonzero(q):
        if s[i] - last >= SPACE: keep.append(i); last = s[i]
    i = np.array(keep, int)
    return pd.DataFrame(dict(T=s[i] * SEC, i=i, side=np.sign(d[i]).astype(int), D=np.abs(d[i]), size=size[i], U=U[i] / np.sqrt(w / 15)))


FIXED = (15, 30, 60, 120, 180, 300)
MOVES = (5, 15, 30, 60, 120, 180, 300, 900)
ENTRIES = ("NOW", "CONFIRM", "DIP", "PAUSE", "MORE")
EXITS = [f"F{h}" for h in FIXED] + ["WEAK", "INVALID", "TRAIL", "FLEX"]
MAIN = "F120"


def flipped(x, ok, rng):
    """The same one-second changes with their directions drawn again."""
    d = np.diff(x); return x[0] + np.r_[0, np.cumsum(d * rng.choice([-1.0, 1.0], len(d)))]


def life(x, q, most=900):
    """What each burst did next, from the once-a-second midpoint. Uses the future: measurement only."""
    extra, when, end = [], [], []
    for r in q.itertuples():
        g = r.side * (x[r.i:r.i + most + 1] - x[r.i]); best = np.maximum.accumulate(g)
        over = np.flatnonzero(best - g >= 0.5 * (r.D + best)); z = over[0] if len(over) else len(g) - 1
        k = int(np.argmax(g[:z + 1])); extra.append(g[k] / r.D); when.append(k); end.append(z)
    return q.assign(extra=extra, peak=when, end=end)


def decide(x, ok, q, how):
    """Turn bursts into entry decisions. Returns the rows kept, with T moved to the decision second."""
    if how == "NOW": return q
    keep, at = [], []
    for n, r in enumerate(q.itertuples()):
        g = r.side * (x[r.i:r.i + 61] - x[r.i]); j = None
        if len(g) < 61 or not ok[r.i:r.i + 61].all(): continue
        if how == "CONFIRM": j = 5 if g[5] >= 0 else None
        else:
            best = np.maximum.accumulate(g); back = best - g
            if how == "DIP":
                a = np.flatnonzero(back >= 0.25 * r.D); j = a[0] if len(a) and back[a[0]] < 0.5 * r.D else None
            else:
                lost = np.flatnonzero(back >= 0.5 * r.D) if how == "PAUSE" else np.flatnonzero(g <= -0.5 * r.D); stop = lost[0] if len(lost) else 61
                if how == "MORE": a = np.flatnonzero(g >= 0.5 * r.D)
                else:
                    new = np.r_[True, g[1:] > best[:-1]]; k = np.flatnonzero(new); a = k[1:][np.diff(k) > 10]
                j = a[0] if len(a) and a[0] < stop else None
        if j is not None: keep.append(n); at.append(j)
    z = q.iloc[keep]; return z.assign(T=z["T"].values + np.array(at, "int64") * SEC, wait=at)


def quote(t, when):
    """Quote in force, or the next one if that is too old."""
    i = np.searchsorted(t, when, "right") - 1; return np.where(when - t[i] <= FRESH, i, np.minimum(i + 1, len(t) - 1))


def trades(t, bid, ask, s0, x, q, delay=LAT, full=True):
    """Fill and follow each decision. q: T, side, x0 price at the burst's T, D. x is the midpoint at second s0, s0+1, ..."""
    out, refused = [], dict(stale=0, no_15_minutes=0); mid = (bid + ask) / 2; last = t[-1]
    for r in q.itertuples():
        when = r.T + delay; i = int(np.searchsorted(t, when, "right") - 1)
        if i < 0 or when - t[i] > FRESH: refused["stale"] += 1; continue
        if last < when + 901_000: refused["no_15_minutes"] += 1; continue
        s, D = r.side, r.D; out_side = bid if s == 1 else ask; price = (ask[i] if s == 1 else bid[i]) + s * SLIP
        room = max(s * (out_side[i] - r.x0) + D, 0.5, 0.5 * D); R = room + s * (price - out_side[i])
        cap = 900 if full else 120; z = int(np.searchsorted(t, when + (cap + 5) * SEC, "right")); z = min(max(z, i + 2), len(t))
        g = s * (out_side[i:z] - price); m = s * (mid[i:z] - mid[i]); tt = t[i:z]
        hit = np.flatnonzero(g[1:] <= -R + 1e-9); h = hit[0] + 1 if len(hit) else len(g)
        d = dict(T=int(r.T), at=int(when), side=int(s), D=D, R=R, U=r.U, band=r.band, spread=ask[i] - bid[i], late=s * (mid[i] - r.x0) / D)
        def leave(name, plan, level=None, lh=None):
            """plan: index of the timed exit. level, lh: a trailing stop's price and where it was hit."""
            stop, lv = (h, -R) if lh is None or h <= lh else (lh, level)
            if stop <= plan: k = stop; got = min(lv, g[k]); mm = m[k] + got - g[k]
            else: k = plan; got, mm = g[k], m[k]
            d[name], d[name + "g"] = (got - SLIP) / R, mm / R
            if full: d[name + "h"], d[name + "s"] = min(tt[k] - when, cap * SEC + LAT) / 1000 if k else 0.0, stop <= plan
            return k
        idx = lambda sec: int(np.clip(quote(t, when + sec * SEC + LAT) - i, 0, len(g) - 1))
        k = leave(MAIN, idx(120)); w = slice(0, k + 1)
        d["mfe"], d["mae"] = max(g[w].max(), 0) / R, max(min(g[w].min(), 0) / R, -1.0) if h > k else -1.0
        for sec in (MOVES if full else (5, 15, 30, 60, 120)): d[f"m{sec}"] = m[min(np.searchsorted(tt, when + sec * SEC, "right") - 1, len(m) - 1)]
        look = np.searchsorted(tt, when + np.arange(3, 121, 3) * SEC, "right") - 1; bad = np.flatnonzero(g[look] <= -R)
        d["slow"] = ((g[look[bad[0]]] if len(bad) else g[idx(120)]) - SLIP) / R
        if full:
            for sec in FIXED:
                if sec != 120: leave(f"F{sec}", idx(sec))
            a = when // SEC - s0; v = s * (x[a:a + 901] - x[a]); best = np.maximum.accumulate(v); j = np.arange(len(v))
            new = np.r_[True, v[1:] > best[:-1]]; since = j - np.maximum.accumulate(np.where(new, j, 0))
            def first(bad, cap):
                b = np.flatnonzero(bad[:cap + 1]); return idx(b[0]) if len(b) else idx(cap)
            back = lambda n: v < np.r_[np.full(n, -np.inf), v[:-n]]
            leave("WEAK", first((j >= 15) & (since >= 15) & back(15), 300)); leave("FLEX", first((since >= 60) & back(30), 900))
            leave("INVALID", first(s * (x[a:a + 901] - r.x0) <= -0.5 * D, 300))
            seen = np.r_[0, np.maximum.accumulate(g)[:-1]]; lv = np.where(seen >= 0.5 * R, seen - 0.5 * R, -np.inf); b = np.flatnonzero(g <= lv)
            leave("TRAIL", idx(300), lv[b[0]] if len(b) else None, b[0] if len(b) else None)
            up, dn = np.flatnonzero(m >= 0.5 * D), np.flatnonzero(m <= -0.5 * D); u, n = up[0] if len(up) else 10**9, dn[0] if len(dn) else 10**9
            d["race"] = np.nan if u == n else float(u < n)
            ok = np.flatnonzero(g >= SLIP); d["useful"] = float((ok[0] if len(ok) else 10**9) < n)
            d["best5"] = m[:np.searchsorted(tt, when + 300 * SEC, "right")].max()
        out.append(d)
    return pd.DataFrame(out) if out else pd.DataFrame(dict(T=np.array([], "int64"))), refused


def controls(s, x, ok, kind, q, band, rng, times=2):
    w = BURSTS[kind][0]; U = usual(x, ok, w); hour = (s // 3600 % 24).astype(np.int8); free = np.isfinite(U) & ok & (U > 0) & (s % 86400 * SEC < SHUT)
    ordinary = detect(s, x, ok, kind, lo=1, hi=2); oi = ordinary.i.values; pools = {}; got = {k: [] for k in ("K1", "K2", "K3")}
    for r in q.itertuples():
        key = (hour[r.i], r.band)
        if key not in pools:
            pools[key] = np.flatnonzero(free & (hour == key[0]) & (band == key[1])), np.flatnonzero((hour[oi] == key[0]) & (band[oi] == key[1]))
        a, b = pools[key]
        for i in rng.choice(a, times): got["K1"].append((i, rng.choice([-1, 1]), r.size))
        for i in rng.choice(a, times): got["K2"].append((i, r.side, r.size))
        if len(b):
            for i in rng.choice(b, times): got["K3"].append((oi[i], ordinary.side.values[i], r.size))
    f = {}
    for k, v in got.items():
        i, side, size = np.array(v, float).reshape(-1, 3).T; i = i.astype(int); f[k] = pd.DataFrame(dict(T=s[i] * SEC, i=i, side=side.astype(int), D=np.maximum(size * U[i] * np.sqrt(w / 15), FLOOR), size=size, U=U[i], x0=x[i], band=band[i]))
    f["K4"] = q.assign(T=q["T"] + 60 * SEC); return f


def study(t, bid, ask, vol, seed, delays=(1, 3, 5), fresh=FRESH):
    """One month (or quarter). vol: Series of volatility against normal, by minute opening time."""
    s, x, ok = grid(t, bid, ask, fresh); rng = np.random.default_rng(seed); R, L, N = {}, {}, {}
    def bands(w):
        v = vol.reindex((s - w) // 60 * MIN - MIN).values; return np.where(np.isnan(v), -1, np.where(v < 0.8, 0, np.where(v <= 1.25, 1, 2))).astype(np.int8)
    z = flipped(x, ok, rng); first = delays[0] * SEC
    N["active_hours"] = float((ok & (s % 86400 * SEC < SHUT)).sum() / 3600)
    for kind, (w, _, _) in BURSTS.items():
        q = detect(s, x, ok, kind); fq = detect(s, z, ok, kind); L[kind], L[kind + "~"] = life(x, q), life(z, fq)
        band = bands(w); q = q.assign(x0=x[q.i.values], band=band[q.i.values]); q = q[q.band >= 0]
        for how in ENTRIES:
            e = decide(x, ok, q, how); R[kind, how], n = trades(t, bid, ask, s[0], x, e, first); N[kind, how] = dict(bursts=len(q), decided=len(e), **n, filled=len(R[kind, how]))
            for w2 in delays[1:]: R[kind, f"{how}+{w2}"] = trades(t, bid, ask, s[0], x, e, w2 * SEC, full=False)[0]
        for k, c in controls(s, x, ok, kind, q, band, rng).items(): R[kind, k] = trades(t, bid, ask, s[0], x, c, first)[0]
    return R, L, N


def boot(sets, n=4000, seed=1, level=95):
    """Mean of each (T, x) set, resampling whole days together, and the signed sum of the means."""
    rng = np.random.default_rng(seed); parts = []
    for T, v, sign in sets:
        T, v = np.asarray(T), np.asarray(v, float); good = np.isfinite(v)
        parts.append((pd.DataFrame(dict(x=v[good], d=T[good] // (1440 * MIN))).groupby("d").x.agg(["sum", "size"]), sign))
    days = sorted(set().union(*[p.index for p, _ in parts])); w = rng.multinomial(len(days), np.full(len(days), 1 / len(days)), n); est, sim = 0, 0
    with np.errstate(all="ignore"):
        for p, sign in parts:
            a = p.reindex(days, fill_value=0).values.astype(float); est += sign * a[:, 0].sum() / a[:, 1].sum(); sim = sim + sign * (w @ a[:, 0]) / (w @ a[:, 1])
    return est, *np.nanpercentile(sim, [(100 - level) / 2, 100 - (100 - level) / 2])
