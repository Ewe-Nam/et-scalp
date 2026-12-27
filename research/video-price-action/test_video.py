"""python -m pytest research/video-price-action -q"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, pandas as pd, pytest; import video as V
S = V.S; ms = lambda s: pd.Timestamp(s).value // 10**6; LEAD = 5760; OPEN = 1_700_000_000_000 // S.DAY * S.DAY


@pytest.fixture(scope="module")
def real():
    d = S.load("oanda-early"); return d[(d.time >= ms("2021-01-01")) & (d.time < ms("2021-10-01"))].reset_index(drop=True)


def flip(d):
    f = pd.DataFrame(dict(time=d.time))
    for a, b in (("bid", "ask"), ("ask", "bid")):
        for x, y in (("open", "open"), ("close", "close"), ("high", "low"), ("low", "high")): f[f"{a}_{x}"] = 4000 - d[f"{b}_{y}"]
    return f


def free(d, seed):
    """Each minute's move mirrored or not at random: same volatility and spread, no direction."""
    s = np.random.default_rng(seed).choice([-1, 1], len(d)); m = {k: ((d["bid_" + k] + d["ask_" + k]) / 2).values for k in ("open", "high", "low", "close")}; half = (d.ask_open - d.bid_open).values / 2
    gap = m["open"] - np.r_[m["open"][0], m["close"][:-1]]; body = m["close"] - m["open"]; up, down = m["high"] - m["open"], m["open"] - m["low"]; o = m["open"][0] + np.cumsum(s * gap) + np.r_[0, np.cumsum(s * body)[:-1]]
    q = dict(open=o, close=o + s * body, high=o + np.where(s > 0, up, down), low=o - np.where(s > 0, down, up)); return pd.DataFrame(dict(time=d.time.values, **{f"{a}_{k}": v + g * half for a, g in (("bid", -1), ("ask", 1)) for k, v in q.items()}))


def run(k, r): return V.trade(k, r.i, r.side, r.units, r.atr, r.m, None if not r.what.startswith("B") or np.isnan(r.price) else r.price, r.goal if r.what.startswith("B") else None)


def test_buy_and_sell_are_mirrors(real):
    ka, kb = V.Market(real), V.Market(flip(real)); a, b = V.everything(ka, 0)[0], V.everything(kb, 0)[0]; assert len(a) == len(b) > 500; b = b.assign(side=-b.side); c = ["what", "i", "side"]; a, b = a.sort_values(c).reset_index(drop=True), b.sort_values(c).reset_index(drop=True)
    assert (a[c] == b[c]).all().all() and np.allclose(a.units, b.units)
    for what in V.VERSIONS: assert (a.what == what).sum() > 3, what
    x = a.groupby("what").head(40); y = b.loc[x.index].assign(side=lambda q: -q.side)
    for r, q in zip(x.itertuples(), y.itertuples()):
        u, w = run(ka, r), run(kb, q); assert all(np.isclose(u[z], w[z], atol=1e-6) for z in u if z != "found"), (r.what, r.i)


def test_later_data_changes_nothing(real):
    a = V.everything(V.Market(real), 0)[0]; c = ["what", "i", "side", "far", "atr", "units", "level"]
    for cut in np.random.default_rng(4).integers(150_000, len(real), 4):
        b = V.everything(V.Market(real.iloc[:int(cut)]), 0)[0]; p, q = (z[z.i < cut - 1][c].sort_values(c[:3]).reset_index(drop=True) for z in (a, b)); assert len(p) > 300; pd.testing.assert_frame_equal(p, q)


def small(path, spread=.2):
    """The path, after four days of small swings around its first price."""
    lead = path[0][0] + np.sin(np.arange(LEAD + 1) / 45) * np.linspace(1, 0, LEAD + 1); path = [(a, max(a, b), min(a, b), b) for a, b in zip(lead[:-1], lead[1:])] + [tuple(x) for x in path]; n = len(path); T = OPEN + (14 * 60 - LEAD) * S.MIN + np.arange(n) * S.MIN; p = np.array(path, float); d = pd.DataFrame(dict(time=T))
    for a, g in (("bid", -spread / 2), ("ask", spread / 2)):
        for j, x in enumerate(("open", "high", "low", "close")): d[f"{a}_{x}"] = p[:, j] + g
    return V.Market(d)
def flat(n, x=100): return [(x, x, x, x)] * n


def test_fills():
    go = lambda path, **a: V.trade(small(path), LEAD + 30, 1, 1.0, 1.0, 5, **dict(dict(goal_r=3.), **a)); R = 1.1                       # ask 100.10, stop 99
    t = go(flat(33) + [(100, 103, 100, 103)] + flat(300, 103)); assert np.isclose(t["R"], R) and np.isclose(t["n 2R"], 2) and t["k 2R"] == 1 and t["h 2R"] == 3 and np.isclose(t["f 2R"], 2)
    t = go(flat(33) + [(100, 103, 98, 100)] + flat(300)); assert np.isclose(t["n 2R"], -1) and t["k 2R"] == 2                       # both touched: the stop counts
    t = go(flat(33) + [(98, 98, 98, 98)] + flat(300, 98)); assert np.isclose(t["n 2R"], (97.9 - 100.1) / R)                         # gap through the stop
    t = go(flat(700)); assert np.isclose(t["n 2R"], -.2 / R) and np.isclose(t["g 2R"], 0)                                          # time exit pays the spread only
    p = dict(price=99.5, goal=101.)                                                                                              # limit: stop one unit below the fill
    t = go(flat(30) + [(100, 105, 99.3, 100)] + flat(3) + [(100, 101.2, 100, 101)] + flat(300, 101), **p); assert np.isclose(t["R"], 1) and np.isclose(t["n level"], 1.5) and t["h level"] == 4   # no target in the fill minute
    t = go(flat(30) + [(100, 100, 98, 98)] + flat(300, 98), **p); assert np.isclose(t["n level"], -1) and t["h level"] == 0        # run straight through


def test_fibonacci_order_by_hand():
    """Trend, impulse 100 -> 110, then a fall: the buy must sit at 110 - 7.86 = 102.14 with its stop under 100."""
    legs = [(96, 97, 20), (97, 92, 8), (92, 103, 10), (103, 100, 5), (100, 110, 8), (110, 101, 12), (101, 112, 8), (112, 112, 40)]; c = np.concatenate([np.linspace(a, b, n * 15 + e)[1:] for (a, b, n), e in zip(legs, (8, 1, 1, 1, 1, 1, 1, 1))]); o = np.r_[96, c[:-1]]
    k = small(np.c_[o, np.maximum(o, c), np.minimum(o, c), c]); r = [q for q in V.strategy_b(k, 15) if q["side"] == 1 and abs(q["goal"] - 110) < 1e-6]; assert len(r) == 1; r = r[0]
    assert np.isclose(r["level"], 102.14) and np.isclose(r["far"], 100) and np.isclose(r["price"], 102.14) and k.v["ask_low"][r["i"]] <= 102.14 < k.v["ask_low"][r["i"] - 1]


def test_no_direction_gives_nothing(real):
    g = {}
    for seed in range(4):
        k = V.Market(free(real, seed)); d = V.everything(k, 0)[0]
        for r in d[d.what.isin(["A", "A single top", "B", "B M5", "C", "C single top"])].itertuples(): g.setdefault(r.what[0], []).append(run(k, r)["g 2R"])
    for w, x in g.items(): x = np.array(x); z = x.mean() / x.std() * len(x) ** .5; print(w, len(x), x.mean(), z); assert abs(z) < 3.5
