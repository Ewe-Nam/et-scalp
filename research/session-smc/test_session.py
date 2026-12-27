"""python -m pytest research/session-smc -q"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, pandas as pd, pytest; import lib as S
OPEN = 1_700_000_000_000 // S.DAY * S.DAY


@pytest.fixture(scope="module")
def real():
    d = S.load("oanda-early"); return d[(d.time >= pd.Timestamp("2019-05-01").value // 10**6) & (d.time < pd.Timestamp("2019-11-01").value // 10**6)].reset_index(drop=True)


def table(d): return S.setups(S.Market(d), 0)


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


def test_buy_and_sell_are_mirrors(real):
    a, b = table(real), table(flip(real)); assert len(a) == len(b) > 500; key = ["what", "i"]; a, b = a.sort_values(key + ["side"]).reset_index(), b.assign(side=-b.side).sort_values(key + ["side"]).reset_index()
    assert (a.side == b.side).all() and (a.i == b.i).all() and np.allclose(a.units, b.units); ka, kb = S.Market(real), S.Market(flip(real)); f = a[a.what == "full"]; assert len(f) > 50
    for r, q in zip(f.itertuples(), b[b.what == "full"].itertuples()):
        x, y = S.trade(ka, r.i, r.side, r.units, r.atr, r.bar), S.trade(kb, q.i, -q.side, q.units, q.atr, q.bar); assert all(np.isclose(x[c], y[c], atol=1e-6) for c in x if c not in ("found",))


def test_later_data_changes_nothing(real):
    a = table(real); rng = np.random.default_rng(4)
    for cut in rng.integers(40_000, len(real), 6):
        cut = int(cut); b = table(real.iloc[:cut]); q = a[a.i < cut - 1]; b = b[b.i < cut - 1]; c = ["what", "i", "side", "far", "kind", "session", "units", "atr", "near", "edge", "swing"]
        pd.testing.assert_frame_equal(q[c].reset_index(drop=True), b[c].reset_index(drop=True))


def small(path, spread=.2):
    n = len(path); T = OPEN + 14 * 60 * S.MIN + np.arange(n) * S.MIN; p = np.array(path, float); d = pd.DataFrame(dict(time=T))
    for a, g in (("bid", -spread / 2), ("ask", spread / 2)):
        for j, k in enumerate(("open", "high", "low", "close")): d[f"{a}_{k}"] = p[:, j] + g
    k = S.Market.__new__(S.Market); k.T = T; k.v = {c: d[c].values for c in S.COLS}; k.v["open"] = p[:, 0]; k.mnm = S.clock(T, "America/New_York")[1]; return k


def flat(n, x=100): return [(x, x, x, x)] * n


def test_fills_and_costs():
    go = lambda path: S.trade(small(path), 0, 1, 1.0, 1.0, 0, goal=2., exits=("2R",)); R = 1.15                 # ask 100.10 + 0.05, stop 99
    t = go(flat(3) + [(100, 103, 100, 103)] + flat(300, 103)); assert np.isclose(t["R"], R) and np.isclose(t["n 2R"], 2) and t["h 2R"] == 3
    t = go(flat(3) + [(100, 103, 98, 100)] + flat(300)); assert np.isclose(t["n 2R"], -1 - .05 / R)              # both touched: the stop counts
    t = go(flat(3) + [(98, 98, 98, 98)] + flat(300, 98)); assert np.isclose(t["n 2R"], (97.9 - 100.15 - .05) / R)   # gap through the stop
    t = go(flat(400)); assert t["h 2R"] == 240 and np.isclose(t["n 2R"], -.30 / R) and np.isclose(t["g 2R"], 0)     # time exit pays spread and slippage only


def test_sessions_follow_local_clocks():
    T = lambda s: pd.Timestamp(s).value // 10**6
    k = S.Market.__new__(S.Market); k.B = np.array([T(x) for x in ("2024-01-10 07:55", "2024-01-10 08:00", "2024-07-10 06:55", "2024-07-10 07:00", "2024-07-10 12:00", "2024-03-20 12:00", "2024-03-20 11:55", "2024-07-10 16:00", "2024-07-10 21:00", "2024-07-13 13:00")]); k.windows()
    assert list(k.session) == ["Tokyo", "London", "Tokyo", "London", "London-New York", "London-New York", "London", "New York", "", ""]


def test_no_direction_gives_nothing_and_a_planted_push_is_seen(real):
    g = []
    for seed in range(8):
        d = free(real, seed); k = S.Market(d); q = S.setups(k, 0); q = q[q.what == "full"]; g += [S.trade(k, r.i, r.side, r.units, r.atr, r.bar)["g 2R"] for r in q.itertuples()]
    g = np.array(g); print(len(g), g.mean(), g.std() / len(g) ** .5); assert abs(g.mean()) < 3 * g.std() / len(g) ** .5
    add = np.zeros(len(d))
    for r in q.itertuples(): add[r.i:r.i + 60] += r.side * r.atr * .03
    p = d.copy(); p[S.COLS] = p[S.COLS].add(np.cumsum(add), axis=0); w = S.Market(p); gain = np.array([S.trade(w, r.i, r.side, r.units, r.atr, r.bar)["g 2R"] - S.trade(k, r.i, r.side, r.units, r.atr, r.bar)["g 2R"] for r in q.itertuples()])
    print("planted", gain.mean(), gain.std() / len(gain) ** .5); assert gain.mean() > .15
