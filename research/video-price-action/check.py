"""Second implementation of A, B and C, written from PROTOCOL.md. Walks candle by candle and minute by minute; shares only the file loader.
   python research/video-price-action/check.py"""
import os, sys; from concurrent.futures import ProcessPoolExecutor; from statistics import median
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from video import S, DATA, START
Z = {1: ("Asia/Tokyo", 9, 18), 2: ("Europe/London", 8, 17), 4: ("America/New_York", 8, 17)}


class Bars:
    def __init__(b, d, key):
        g = d.groupby(key, sort=True); b.key = list(g.groups); b.o, b.h, b.l, b.c = g.o.first().tolist(), g.h.max().tolist(), g.l.min().tolist(), g.c.last().tolist(); b.end = (g.i.last() + 1).tolist(); b.n = len(b.o)
        tr = [b.h[0] - b.l[0]] + [max(b.h[j] - b.l[j], abs(b.h[j] - b.c[j - 1]), abs(b.l[j] - b.c[j - 1])) for j in range(1, b.n)]; b.atr = [sum(tr[j - 13:j + 1]) / 14 if j > 12 else float("nan") for j in range(b.n)]
        near = (-2, -1, 1, 2); b.top = [j for j in range(2, b.n - 2) if all(b.h[j] > b.h[j + q] for q in near)]; b.low = [j for j in range(2, b.n - 2) if all(b.l[j] < b.l[j + q] for q in near)]


def view(b, s):                                                       # a sell reads the chart upside down
    if s == 1: return b.o, b.h, b.l, b.c, b.top, b.low
    n = lambda x: [-v for v in x]; return n(b.o), n(b.l), n(b.h), n(b.c), b.low, b.top


def find_a(five, quarter):
    out = []
    for s in (1, -1):
        o, h, l, c, tops, _ = view(five, s); _, qh, ql, _, qt, qb = view(quarter, s); breaks = {}
        for n, y in enumerate(tops):
            if y < 20: continue
            atr = five.atr[y + 2]; x = None
            for w in reversed(tops[:n]):
                if y - w > 60 or max(h[w + 1:y]) > max(h[w], h[y]): break
                if y - w >= 5 and abs(h[w] - h[y]) <= .5 * atr and max(h[w], h[y]) - min(l[w:y + 1]) >= atr: x = w; break
            if x is None: continue
            t = max(h[x], h[y])
            for j in range(y + 3, min(y + 39, five.n)):
                if c[j] > t: breaks[j] = t; break
        qclose = [k * 900000 + 900000 for k in quarter.key]; q = 0; a = b = 0
        for j in sorted(breaks):
            t = breaks[j]; now = five.key[j] * 300000 + 300000
            while q < len(qclose) and qclose[q] <= now: q += 1
            while a < len(qt) and qt[a] + 2 < q: a += 1
            while b < len(qb) and qb[b] + 2 < q: b += 1
            if a < 2 or b < 2 or not (qh[qt[a - 1]] > qh[qt[a - 2]] and ql[qb[b - 1]] > ql[qb[b - 2]]): continue
            e = j + 1
            while e < five.n and c[e] > c[e - 1]: e += 1
            if e >= five.n or not (c[e - 1] > o[e - 1] and c[e - 2] > o[e - 2]): continue
            best = None
            for w in range(j, e):
                if c[w] - o[w] >= five.atr[w - 1] and (best is None or c[w] - o[w] > best[0]): best = (c[w] - o[w], c[w])
            if best is None: continue
            level, atr = best[1], five.atr[e]; zone = level + .25 * atr
            for w in range(e, min(e + 36, five.n)):
                if c[w] < t - atr: break
                if w > e and min(l[w], l[w - 1]) <= zone and c[w - 1] < o[w - 1] and c[w] > o[w - 1] and o[w] <= c[w - 1] + .05 * atr: out.append(dict(i=five.end[w], side=s, far=s * l[w], atr=five.atr[w], m=5)); break
    return out


def find_b(b, d, shut):
    out = []; T = d.time.values
    for s in (1, -1):
        o, h, l, c, tops, _ = view(b, s); ask = d.ask_low.values if s == 1 else -d.bid_high.values; first = d.ask_open.values if s == 1 else -d.bid_open.values; hi = d.h.values if s == 1 else -d.l.values
        def pull(end, atr):
            for x in reversed([t for t in tops[max(0, np.searchsorted(tops, end) - 120):np.searchsorted(tops, end)]]):
                if end - x > 200: return None
                low = min(l[x:end + 1])
                if h[x] - low >= atr: return x, l.index(low, x), low
        for e in tops:
            if e < 20: continue
            atr = b.atr[e + 2]; p = pull(e, atr); q = p and pull(p[0], atr)
            if not q or h[e] <= h[p[0]] or p[2] <= q[2]: continue
            z = p[1]; size = h[e] - p[2]; path = sum(abs(c[j] - c[j - 1]) for j in range(z + 1, e + 1))
            if size < 3 * atr or e - z > 30 or e == z or c[e] - c[z] < path / 2: continue
            level = h[e] - .786 * size
            if min(l[e:e + 3]) <= level: continue
            i = b.end[e + 2]; stop = b.key[e + 2] * 900000 + 25 * 900000
            while i < len(T) and T[i] < stop and not shut[i]:
                if ask[i] <= level: out.append(dict(i=i, side=s, far=s * p[2], atr=atr, m=15, price=s * min(first[i], level), goal=s * h[e])); break
                if hi[i] > h[e]: break
                i += 1
    return out


def find_c(d, five, hour, tradeday, nymin):
    keep = [k for k, n in zip(*np.unique(tradeday[five.starts], return_counts=True)) if n >= 100]; x = d[np.isin(tradeday, keep)].copy(); x["i"] = range(len(x)); td = tradeday[np.isin(tradeday, keep)]
    D = Bars(x, td); W = Bars(x, (td + 3) // 7); H = Bars(d, tradeday * 10 + (nymin - 1020) % 1440 // 240); hd = [k // 10 for k in H.key]; first = {}                             # first minute of each trading day
    t = d.time.values; start = {k: t[v] for k, v in zip(*np.unique(tradeday, return_index=True))}; hourend = [k * 3600000 + 3600000 for k in hour.key]; hstart = [t[0]] + [t[e] if e < len(t) else t[-1] + 60000 for e in H.end[:-1]]; Hend = [t[e - 1] // 300000 * 300000 + 300000 for e in H.end]; lastday = {}
    for k in D.key: lastday[(k + 3) // 7] = k
    five_t = [k * 300000 for k in five.key]; fd = tradeday[five.starts].tolist(); out = []; cut = {}
    for j, k in enumerate(fd): cut.setdefault(k, [j, j])[1] = j + 1
    for n, k in enumerate(D.key):
        if n < 60: continue
        now = five_t[cut[k][0]]; w = .25 * D.atr[n - 1]; piv = [(D.h[j], 1, j) for j in D.top if n - 250 <= j < n - 2] + [(D.l[j], -1, j) for j in D.low if n - 250 <= j < n - 2]
        done = [q for q in range(W.n) if lastday[W.key[q]] < k]; h4 = [(H.h[j]) for j in H.top if Hend[j + 2] <= now and hstart[j] // 300000 * 300000 >= now - 90 * 86400000] + [H.l[j] for j in H.low if Hend[j + 2] <= now and hstart[j] // 300000 * 300000 >= now - 90 * 86400000]
        q = max(j for j in range(max(0, np.searchsorted(hourend, now) - 3), min(hour.n, np.searchsorted(hourend, now) + 2)) if hourend[j] <= now); half = min(hour.atr[q], w); got = []
        for p, r, j in sorted(piv, key=lambda v: (-sum(abs(v[0] - u[0]) <= w for u in piv), -v[2])):
            m = [u for u in piv if abs(u[0] - p) <= w]
            if len(m) < 2 or len({u[1] for u in m}) < 2 or max(u[2] for u in m) < n - 60 or any(abs(p - g[1]) < 2 * w for g in got): continue
            v = [u for u in h4 if abs(u - p) <= w]; got.append((median(v) if v else p, p))
        for s in (1, -1):
            o, h, l, c, _, lows = five.views[s]
            for mid, _ in got:
                hi, lo = s * mid + half, s * mid - half
                for j in range(*cut[k]):
                    if l[j] > hi or j < 44 or min(l[j - 24:j]) <= hi or c[j] < lo: continue
                    seen = []; found = None
                    for t2 in range(j, min(j + 48, five.n - 1) + 1):          # t2: the candle just closed
                        dead = c[t2] < lo
                        y = t2 - 2
                        if found is None and y >= j and five.islow[s][y] and l[y] >= lo - half:
                            A = five.atr[t2]; best = None
                            for x1 in seen:
                                b = min(l[x1], l[y])
                                if y - x1 >= 5 and abs(l[x1] - l[y]) <= .5 * A and min(l[x1:y + 1]) >= b and max(h[x1:y + 1]) - b >= A: best = b
                            if best is not None: found = (y, best)
                            if l[y] <= hi: seen.append(y)
                        if found:
                            y, b = found
                            if t2 > y + 5 or l[t2] < b: break
                            if c[t2] > o[t2] and c[t2] > h[y]: out.append(dict(i=five.end[t2], side=s, far=s * b, atr=five.atr[t2], m=5, C=1)); break
                        if dead: break
    return out


def walk(job):
    src, only = job
    d = S.load(src); d["i"] = range(len(d))
    for a, b in zip("ohlc", ("open", "high", "low", "close")): d[a] = ((d["bid_" + b] + d["ask_" + b]) / 2).round(6)
    t = d.time.values; stamp = pd.DatetimeIndex(pd.to_datetime(t, unit="ms", utc=True)); mask = np.zeros(len(d), int)
    for bit, (zone, a, b) in Z.items(): n = stamp.tz_convert(zone); mask += bit * np.asarray((n.dayofweek < 5) & (n.hour >= a) & (n.hour < b))
    ny = stamp.tz_convert("America/New_York"); nymin = np.asarray(ny.hour * 60 + ny.minute); shut = (nymin >= 945) & (nymin < 1080); shifted = (ny.tz_localize(None) + pd.Timedelta(hours=7)); tradeday = np.asarray((shifted.normalize() - pd.Timestamp("1970-01-01")).days)
    five, quarter, hour = (Bars(d, t // (m * 60000)) for m in (5, 15, 60)); five.starts = np.r_[0, five.end[:-1]]; five.views = {s: view(five, s) for s in (1, -1)}; five.islow = {s: np.isin(range(five.n), five.views[s][5]).tolist() for s in (1, -1)}; frames = {5: five, 15: quarter}
    found = {only: find_a(five, quarter) if only == "A" else find_b(quarter, d, shut) if only == "B" else find_c(d, five, hour, tradeday, nymin)}; q = {k: d[k].values for k in ("bid_open", "bid_high", "bid_low", "ask_open", "ask_high", "ask_low")}; mid0 = d.o.values; start = pd.Timestamp(START[src]).value // 10**6; out = []; last = len(t) - 1
    for what, rows in found.items():
        used = set()
        for r in rows:
            i, s, limit = r["i"], r["side"], "price" in r
            if i > last or t[i] < start or not mask[i] or shut[i] or (i, s) in used or (not limit and t[i] - t[i - 1] > 180000): continue
            base = r["price"] if limit else mid0[i]; u = s * (base - r["far"]) / r["atr"] + .1
            if u <= .1 or u > (8 if what == "C" else 5): continue
            used.add((i, s)); u = u if limit else max(u, 1.); stop = base - s * u * r["atr"]; buy, sell = ("ask", "bid") if s == 1 else ("bid", "ask"); fill = r["price"] if limit else q[buy + "_open"][i]; R = s * (fill - stop); left = (1005 - nymin[i]) % 1440; finish = t[i] + left * 60000
            f = frames[r["m"]]; _, _, l, c, _, lows = view(f, s) if r["m"] == 15 else f.views[s]; e = {}; bad, good, op = q[sell + ("_low" if s == 1 else "_high")], q[sell + ("_high" if s == 1 else "_low")], q[sell + "_open"]
            goals = {"1.5R": fill + s * 1.5 * R, "2R": fill + s * 2 * R, "trail": None}
            if what == "B": goals["level"] = r["goal"]
            for name, goal in goals.items():
                j = i; nb = int(np.searchsorted(f.end, i, "right"))
                while True:
                    if j >= last or t[j] >= finish:
                        if t[j] - finish > 600000 and j - 1 > i: j -= 1
                        px, k = op[j], 2; break
                    if goal is None and j > i and f.end[nb] <= j:
                        z = int(np.searchsorted(lows, nb - 2, "left")) - 1; b = nb; nb += 1                # swings known before that candle closed
                        if z >= 0 and c[b] < l[lows[z]]: px, k = op[j], 2; break
                    if s * (bad[j] - stop) <= 0: px, k = (op[j] if j > i and s * (op[j] - stop) <= 0 else stop), 2; break
                    if goal is not None and (j > i or not limit) and s * (good[j] - goal) >= 0: px, k = goal, 1; break
                    j += 1
                e['second ' + name] = (s * (px - fill) - .05 * k) / R
            out.append(dict(what=what, time=int(t[i]), side=s, units=u, open=int(mask[i]), **e))
    return src, only, pd.DataFrame(out)


if __name__ == "__main__":
    with ProcessPoolExecutor(9) as p:
        for src, w, c in p.map(walk, [(s, w) for s in START for w in "ABC"]):
            a = pd.read_pickle(os.path.join(DATA, "research-25", src + ".pkl")); m = a[a.what == w].merge(c, on=["time", "side"], how="outer", indicator=True, suffixes=("", " b")); b = m[m._merge == "both"]; names = ("1.5R", "2R", "trail") + (("level",) if w == "B" else ())
            print(f"{src} {w}: first {(a.what == w).sum()}, second {len(c)}, matched {len(b)}; stop size differs {(abs(b.units - b['units b']) > 1e-6).sum()}, sessions differ {(b.open != b['open b']).sum()}; " + ", ".join(f"{e} differs {(~(abs(b['main ' + e] - b['second ' + e]) <= 1e-6)).sum()} ({b['main ' + e].mean():+.4f} {b['second ' + e].mean():+.4f})" for e in names), flush=True)
