"""Burst detection, entries, exits and controls exactly as PROTOCOL.md states them. Times are ms since 1970."""
import numpy as np
import pandas as pd

SEC, MIN, FRESH, SLIP, LAT = 1000, 60_000, 3000, 0.05, 1000
SHUT = int(20.5 * 60) * MIN
#            window s, step s for the path, least straightness
BURSTS = dict(S5=(5, 1, 0.7), S15=(15, 1, 0.5), S60=(60, 5, 0.6), S180=(180, 15, 0.6))
K, FLOOR, SPACE = 4.0, 0.25, 180


def grid(t, bid, ask):
    """Midpoint in force at each whole second, and whether that quote was at most 3 seconds old."""
    s0, s1 = t[0] // SEC + 1, t[-1] // SEC; s = np.arange(s0, s1 + 1); i = np.searchsorted(t, s * SEC, "right") - 1
    return s, (bid[i] + ask[i]) / 2, s * SEC - t[i] <= FRESH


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
