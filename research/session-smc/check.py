"""Second implementation, written from PROTOCOL.md. It walks forward one candle at a time and shares only the file loader with lib.py.
   python research/session-smc/check.py"""
import os, sys; from concurrent.futures import ProcessPoolExecutor; from datetime import datetime, timezone; from zoneinfo import ZoneInfo
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from lib import load, DATA
from count import START
ZONES = {"Tokyo": ("Asia/Tokyo", 9, 18), "London": ("Europe/London", 8, 17), "New York": ("America/New_York", 8, 17)}


def candles(m, n):
    g = m.groupby(m.time // (n * 60000), sort=True); c = pd.DataFrame(dict(o=g.o.first(), h=g.h.max(), l=g.l.min(), c=g.c.last(), end=g.i.last() + 1)); c["t"] = c.index * n * 60000; return c.reset_index(drop=True)


def local(times, zone):
    hours = np.unique(times // 3600000); z = ZoneInfo(zone); off = {h: int(datetime.fromtimestamp(h * 3600, timezone.utc).astimezone(z).utcoffset().total_seconds() * 1000) for h in hours.tolist()}
    s = times + np.array([off[h] for h in (times // 3600000).tolist()]); return s // 86400000, s % 86400000 / 3600000, (s // 86400000 + 3) % 7


def walk(src):
    d = load(src); d["i"] = range(len(d))
    for k, w in zip("ohlc", ("open", "high", "low", "close")): d[k] = ((d["bid_" + w] + d["ask_" + w]) / 2).round(6)
    five, quarter = candles(d, 5), candles(d, 15); t = five.t.values; O, H, L, C, end = (five[k].tolist() for k in ("o", "h", "l", "c", "end")); n = len(t)
    tr = [H[0] - L[0]] + [max(H[j], C[j - 1]) - min(L[j], C[j - 1]) for j in range(1, n)]; atr = [np.nan] * n
    for j in range(13, n): atr[j] = sum(tr[j - 13:j + 1]) / 14
    nd, nh, _ = local(t, "America/New_York"); day = (nd + (nh >= 17)).tolist(); inside = {}; date = {}
    for s, (z, a, b) in ZONES.items(): x, y, w = local(t, z); inside[s] = ((w < 5) & (y >= a) & (y < b)).tolist(); date[s] = x.tolist()
    swings = {1: [], -1: []}                                                             # M5: (bar when known, price, bar)
    fr = lambda x, k, s: all(s * x[k] > s * x[q] for q in (k - 2, k - 1, k + 1, k + 2))
    for k in range(2, n - 2):
        if fr(H, k, 1): swings[1].append((k + 2, H[k], k))
        if fr(L, k, -1): swings[-1].append((k + 2, L[k], k))
    qh, ql, qt = quarter.h.tolist(), quarter.l.tolist(), quarter.t.tolist(); births = []
    for k in range(2, len(qt) - 2):
        for x, s in ((qh, 1), (ql, -1)):
            if fr(x, k, s): births.append((qt[k + 2] + 900000, x[k], s))
    births.sort(); nb = 0; live = []; waiting = []; events = {}; snap = {}; dstart = 0; run = {}; T = t.tolist()
    for j in range(n):
        if j and day[j] != day[j - 1]:
            live = [v for v in live if v[2] != 0]
            if j - dstart >= 100: live += [[max(H[dstart:j]), 1, 0, None], [min(L[dstart:j]), -1, 0, None]]
            dstart = j
        for s in ZONES:
            if s in run and (not inside[s][j] or date[s][j] != run[s]["date"]):
                r = run.pop(s); live = [v for v in live if not (v[2] == 1 and v[3] == s)]
                if j - r["a"] >= 60: live += [[r[1][0], 1, 1, s], [r[-1][0], -1, 1, s]]
        while nb < len(births) and births[nb][0] <= T[j]: live.append([births[nb][1], births[nb][2], 3, births[nb][0] + 86400000]); nb += 1
        live = [v for v in live if v[2] != 3 or v[3] > T[j]]
        now = [(v[0], v[1]) for v in live]
        for r in run.values(): now += [(r[s][0], s) for s in (1, -1) if j - r[s][1] > 12]
        snap[j] = now; keep = []
        for v in live:
            if v[1] * ((H[j] if v[1] == 1 else L[j]) - v[0]) > 0: waiting.append((v[0], v[1], v[2], j))
            else: keep.append(v)
        live = keep
        for r in run.values():
            for s, x in ((1, H[j]), (-1, L[j])):
                if s * (x - r[s][0]) > 0:
                    if j - r[s][1] > 12: waiting.append((r[s][0], s, 2, j))
                    r[s] = (x, j)
        for s in ZONES:
            if inside[s][j] and s not in run: run[s] = {"a": j, "date": date[s][j], 1: (H[j], j), -1: (L[j], j)}
        still = []
        for p, s, kind, h in waiting:
            if s * (C[j] - p) < 0:
                far = max(H[h:j + 1]) if s == 1 else min(L[h:j + 1]); e = events.setdefault((j, -s), [far, kind]); e[0] = max(e[0], far) if s == 1 else min(e[0], far); e[1] = min(e[1], kind)
            elif j - h < 2: still.append((p, s, kind, h))
        waiting = still
    arr = {f"{a}_{k}": d[f"{a}_{k}"].values for a in ("bid", "ask") for k in ("open", "high", "low", "close")}; mid = {k: d[k].values for k in "ohlc"}; time = d.time.values; _, mh, _ = local(time, "America/New_York")
    start = pd.Timestamp(START[src]).value // 10**6; used = set(); out = []; known = {s: [q[0] for q in swings[s]] for s in swings}
    from bisect import bisect_right
    for (r, s), (far, kind) in sorted(events.items()):
        lo, ny = inside["London"][r], inside["New York"][r]; ses = "London-New York" if lo and ny else "London" if lo else "New York" if ny else "Tokyo" if inside["Tokyo"][r] else None
        if ses is None or T[r] < start: continue
        q = bisect_right(known[s], r) - 1; level = None
        while q >= 0 and swings[s][q][2] >= r - 60:
            if s * (swings[s][q][1] - C[r]) > 0: level = swings[s][q][1]; break
            q -= 1
        if level is None: continue
        good = lambda x: s * (x - far) >= 0; low = L if s == 1 else H; gap = broke = None; ready = None
        for j in range(r + 1, min(r + 13, n - 1) + 1):
            if not good(low[j]): break
            if gap is not None and s * (C[j] - gap[1]) < 0: gap = "dead"; break
            if j <= r + 12 and broke is None and s * (C[j] - level) > 0: broke = j
            m = j - 1
            if gap is None and r < m <= r + 12 and s * (C[m] - O[m]) >= atr[m - 1] and T[j] - T[m - 1] == 600000:
                near, edge = (L[j], H[m - 1]) if s == 1 else (H[j], L[m - 1])
                if s * (near - edge) > 0: gap = (near, edge, m)
            if gap is not None and broke is not None: ready = j; break
        if ready is None or gap == "dead" or (gap[2], s) in used: continue
        used.add((gap[2], s)); near, edge, _ = gap; i = end[ready]; stop_at = T[ready] + 125 * 60000; touched = False; entry = None
        while i < len(time) and time[i] < stop_at:
            low1, high1 = mid["l"][i], mid["h"][i]; reach = low1 if s == 1 else high1; o, c = mid["o"][i], mid["c"][i]
            if s * (reach - far) < 0 or s * (c - edge) < 0: break
            touched = touched or s * (reach - near) <= 0
            if touched and s * (c - o) > 0 and s * (c - (mid["h"][i - 1] if s == 1 else mid["l"][i - 1])) > 0: entry = i + 1; break
            i += 1
        if entry is None or entry >= len(time) or time[entry] - time[entry - 1] > 180000 or 15.75 <= mh[entry] < 18: continue
        b = bisect_right(T, time[entry]) - 1; a = atr[b - 1]; u = s * (mid["o"][entry] - far) / a + .1
        if u > 5 or u <= .1: continue
        u = max(u, 1.0); buy, sell = ("ask", "bid") if s == 1 else ("bid", "ask"); fill = arr[buy + "_open"][entry] + s * .05; stop = mid["o"][entry] - s * u * a; R = s * (fill - stop); h = mh[entry]; left = (16.75 - h) if h < 16.75 else 40.75 - h; finish = time[entry] + min(240, round(left * 60)) * 60000
        x = [p for p, z in snap[b] if z == s and s * (p - fill) >= R]; goal = s * ((min(x) if s == 1 else max(x)) - fill) / R if x else 2.0; res = {}; both = 0
        for name, mult in (("1.5R", 1.5), ("2R", 2.0), ("liquidity", goal), ("structure", None)):
            j = entry; leave = False; bb = b
            while True:
                if j >= len(time) - 1 or time[j] >= finish:
                    if time[j] - finish > 600000 and j - 1 > entry: j -= 1
                    px = arr[sell + "_open"][j]; res[name] = (s * (px - fill) - .05) / R; break
                if leave: res[name] = (s * (arr[sell + "_open"][j] - fill) - .05) / R; break
                bad = arr[sell + ("_low" if s == 1 else "_high")][j]; best = arr[sell + ("_high" if s == 1 else "_low")][j]; first = arr[sell + "_open"][j]
                if s * (bad - stop) <= 0:
                    both += name == "2R" and s * (best - fill) >= 2 * R; px = first if j > entry and s * (first - stop) <= 0 else stop; res[name] = (s * (px - fill) - .05) / R; break
                if mult is not None and s * (best - fill) >= mult * R - 1e-12: res[name] = mult; break
                j += 1
                if mult is None and j == end[bb]:
                    q = bisect_right(known[-s], bb - 1) - 1; leave = q >= 0 and s * (C[bb] - swings[-s][q][1]) < 0; bb += 1
        out.append(dict(time=int(time[entry]), side=s, session=ses, units=u, kind=kind, both=both, **res))
    return src, pd.DataFrame(out)


if __name__ == "__main__":
    kinds = ("previous day", "previous session", "current session", "M15 swing")
    with ProcessPoolExecutor(3) as p:
        for src, c in p.map(walk, START):
            a = pd.read_pickle(os.path.join(DATA, "research-22", src + ".pkl")); a = a[a.what == "full"]; m = a.merge(c, on=["time", "side"], how="outer", indicator=True, suffixes=("", " b")); w = m[m._merge == "both"]
            print(f"{src}: first {len(a)}, second {len(c)}, matched {len(w)}; session differs {(w.session != w['session b']).sum()}, level kind differs {(w.kind != w['kind b'].map(lambda v: kinds[int(v)])).sum()}, stop size differs {(abs(w.units - w['units b']) > 1e-6).sum()}; " + ", ".join(f"{e} differs {(abs(w['n ' + e] - w[e]) > 1e-6).sum()} (means {w['n ' + e].mean():+.4f} {w[e].mean():+.4f})" for e in ("1.5R", "2R", "liquidity", "structure")) + f"; stop and 2R target in one minute: {int(w.both.sum())}")
