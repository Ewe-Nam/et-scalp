import os, sys
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import lib
S = pd.Timestamp("2019-03-05 08:00").value // 10**6


def bars(x, half=.25, start=S):
    """One quote path x per minute: open x[i], close x[i+1]."""
    o, c = x[:-1], x[1:]; d = dict(open=o, close=c, high=np.maximum(o, c), low=np.minimum(o, c)); f = pd.DataFrame({**{"bid_" + k: v - half for k, v in d.items()}, **{"ask_" + k: v + half for k, v in d.items()}, **d}); f.index = start + np.arange(len(f)) * lib.MIN; return f


def book(t, p, extra=()):
    b = {round(p - 20 + .5 * i, 2): [round(p - 20 + .5 * i, 2), .03, .03] for i in range(80)}
    for at, buy, sell in extra: b[at] = [at, buy * .03, sell * .03]
    return [t, p, .5, t, list(b.values())]


def run(x, books, monkeypatch, old=None):
    monkeypatch.setattr(lib, "books", lambda _: books); return lib.events("x", bars(x), old)


def test_levels_name_stops_and_limits():
    x = lib.levels(book(S, 1300, [(1303.0, 10, 1), (1296.0, 1, 10), (1304.5, 1, 12), (1298.0, 12, 1), (1302.0, 4, 1)]), 1300.0).set_index("at")
    assert x.cluster[x.cluster].index.tolist() == [1296.5, 1303.0] and x.heavy[x.heavy].index.tolist() == [1298.5, 1304.5]      # a level below is met at its upper edge
    assert not x.plain[1303.5] and not x.plain[1302.0] and x.plain[1301.0] and x["round"][1295.5]
    assert np.isclose(x.d[1303.0], 3 / 1300) and np.isclose(x.d[1296.5], 3.5 / 1300)


def test_touch_uses_the_book_only_after_two_minutes(monkeypatch):
    x = np.full(200, 1300.0); x[121:] = 1300 + .3 * np.arange(79); e = run(x, [book(S + 120 * lib.MIN, 1300, [(1303.0, 10, 1)])], monkeypatch); c = e[e.kind == "cluster"].iloc[0]
    assert c.p0 == x[122] and c.side == 1 and c["T"] == S + 130 * lib.MIN and c.wait == 9 and x[131] >= 1303 > x[130]
    e = run(x, [book(S + 130 * lib.MIN, 1303, [(1303.0, 10, 1)])], monkeypatch); assert not (e.kind == "cluster").any()                  # already passed when usable


def test_later_prices_and_books_change_nothing(monkeypatch):
    x = 1300 + np.cumsum(np.random.default_rng(1).normal(0, .25, 3000)); bk = [book(S + i * 20 * lib.MIN, round(x[i * 20] * 2) / 2, [(round(x[i * 20] * 2) / 2 + 2, 10, 1), (round(x[i * 20] * 2) / 2 - 2, 1, 10)]) for i in range(7, 145)]
    a = run(x, bk, monkeypatch); f = lib.follow(a, bars(x)); cut = f.iloc[len(f) // 2]; n = int((cut.entry - S) // lib.MIN) + 300; y = x.copy(); y[n:] = 1; keep = [b for b in bk if b[0] <= cut.book]
    b = run(y, keep, monkeypatch); a = a[a.book <= cut.book]; assert len(a) > 30; pd.testing.assert_frame_equal(a.reset_index(drop=True), b.reset_index(drop=True))
    g = lib.follow(b, bars(y)); same = f[f.book <= cut.book]; assert np.allclose(g.g60, same.g60) and np.allclose(g[["vol", "ran", "speed"]], same[["vol", "ran", "speed"]])


def one(x, side=1, at=None):
    m = bars(x); e = pd.DataFrame([dict(kind="cluster", book=S, T=S + 150 * lib.MIN, side=side, at=at or 1301.0, p0=1300.0, d=.001, wait=5, stops=9., limits=1., tail=9.)]); return lib.follow(e, m).iloc[0]


def test_fills_stops_and_mirror():
    r = np.random.default_rng(2).normal(0, .1, 150); base = np.r_[1300 + r, np.full(400, 1301.0)]; x = base.copy(); x[200:] = 1304; a = one(x); p = 1301.30
    assert np.isclose(a.n60, (1303.75 - .05 - p) / p * 1e4) and np.isclose(a.g60, 3 / 1301 * 1e4) and not a.s60 and a.n15 < 0
    x = base.copy(); x[160:] = 1290; a = one(x); q = 1301.25; stop = 1300.75 - .0015 * q
    assert a.s60 and np.isclose(a.n60, (stop - .05 - p) / p * 1e4) and np.isclose(a.r60, a.n60 / a.R) and np.isclose(a.R, (p - stop) / p * 1e4)
    b = one(2602 - x, -1); assert b.s60 and np.isclose(b.n60, a.n60, atol=.05) and np.isclose(b.g60, a.g60, atol=.2)


def test_matching_finds_a_planted_edge_and_invents_none():
    r = np.random.default_rng(3); n = 6000; f = pd.DataFrame(dict(d=r.uniform(.0005, .005, n), wait=r.integers(1, 20, n), vol=r.uniform(1, 4, n), speed=r.uniform(.5, 5, n), ran=r.normal(0, 20, n), side=r.choice([-1, 1], n), session=r.integers(0, 3, n), quarter=r.integers(0, 4, n), entry=S + np.arange(n) * 60 * lib.MIN))
    f["g60"] = 3 * f.speed + r.normal(0, 15, n); a = f[f.speed > 2.5].iloc[:1500]; pool = f.drop(a.index); assert a.g60.mean() - pool.g60.mean() > 1.5
    e, _, _ = lib.against(a, pool); assert e[1] < 0 < e[2]; e, _, _ = lib.against(a.assign(g60=a.g60 + 3), pool); assert e[1] > 0


def test_old_book_is_moved_to_todays_price(monkeypatch):
    x = np.full(200, 1430.0); x[125:] = 1430 + .3 * np.arange(75); w = 7 * 1440 * lib.MIN; now = book(S + 120 * lib.MIN, 1430); old = {now[0] - w: book(now[0] - w, 1300, [(1303.0, 10, 1)])}
    e = run(x, [now], monkeypatch, old); c = e[e.kind == "cluster"].iloc[0]; assert np.isclose(c["at"], 1303 * 1.1) and c.side == 1 and not (run(x, [now], monkeypatch).kind == "cluster").any()


def test_controls_are_dropped_only_after_a_cluster():
    t = lambda *k: pd.DataFrame(dict(T=[S + i * lib.MIN for i in k])); assert ((lib.fresh(t(10, 50, 60, 100, 119, 120), t(60))["T"] - S) // lib.MIN).tolist() == [10, 50, 120]


def test_rounded_shares_count_whole_orders():
    b = book(S, 1300); b[4] = [[z[0], .0251, .0251] for z in b[4]]; b[4][46] = [1303.0, .1254, .0251]; x = lib.levels(b, 1300.0).set_index("at"); assert x.stop[1303.0] == 5 and x.cluster[1303.0]
