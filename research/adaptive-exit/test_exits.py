"""python -m pytest research/adaptive-exit -q     Small made-up paths with known answers, plus a look-ahead test."""
import os, sys
import numpy as np, pandas as pd, pytest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib, portfolio
M = lib.MIN


def mk(moves, side=1, R=1.0, spread=0.1, every=1000):
    """Price moves in dollars, one quote a second."""
    mid = 2000 + side * np.array([0.0, *moves]); t = np.arange(len(mid)) * every + 10 * M
    bid, ask = mid - spread / 2, mid + spread / 2
    e = dict(t=10 * M, i=0, side=side, R=R, bid=bid[0], ask=ask[0], price=(ask if side == 1 else bid)[0] + side * lib.SLIP)
    n = 100; B = dict(T=np.arange(n) * M, trend=np.full(n, side), trend_prev=np.full(n, side), five=np.arange(n) % 5 == 0, **{"weak1": np.zeros(n, bool), "weak-1": np.zeros(n, bool)})
    return lib.Path(e, t, bid, ask, B), B


@pytest.mark.parametrize("side", [1, -1])
def test_costs_and_fixed_hold(side):
    p, _ = mk([0.0] * 100, side)
    r = p.run(after=30_000)
    assert r["net"] == pytest.approx(-0.2) and r["mid"] == pytest.approx(0) and r["cost"] == pytest.approx(0.2)


@pytest.mark.parametrize("side", [1, -1])
def test_stop_fills_at_the_worse_price(side):
    r = mk([-0.5, -3.0, 5.0], side)[0].run()
    assert r["why"] == "stop" and r["net"] == pytest.approx(-3.0 - 0.15 - 0.05)


def test_target_has_no_slippage_and_stop_comes_first():
    assert mk([2.0] * 5)[0].run(target=1)["net"] == pytest.approx(1.0)
    assert mk([-2.0, 9.0])[0].run(target=1)["why"] == "stop"


def test_trailing_only_tightens_and_starts_at_one_r():
    p, _ = mk([0.9, 0.0] + [0.0] * 5 + [3.0, 2.5, 1.0] + [9.0] * 5)
    r = p.run(trail=True)
    assert r["why"] == "trail" and r["hold"] == 10          # best gain 2.85, stop 1.85, first quote under it is 0.85
    assert r["net"] == pytest.approx(0.85 - 0.05)


def test_slow_checks_miss_a_stop():
    p, _ = mk([0, -2, 0, 0, 0, 0, 0, 0, 0, 0] + [1.0] * 100)
    assert p.run(after=30_000)["why"] == "stop" and p.run(after=30_000, every=8)["why"] == "signal"


def test_adaptive_rules():
    p, B = mk([0.0] * 1700)
    assert p.signals() == dict(M1=None, M5=None, AD=None)
    B["weak1"][12] = True                                   # weak early: no adaptive exit, M1 leaves
    assert p.signals()["M1"] == 2 * M and p.signals()["AD"] is None
    B["trend"][15] = 0                                      # one neutral bar is only weak
    assert p.signals()["M5"] == 5 * M and p.signals()["AD"] is None
    B["trend"][20] = 0; B["trend_prev"][20] = 0             # two in a row is invalidation
    assert p.signals()["AD"] == 10 * M
    B["trend"][15] = -1                                     # reversal acts at once
    assert p.signals()["AD"] == 5 * M


def test_progress_saves_a_weak_trade():
    for climb, want in ((0.0, 6 * M), (0.01, None)):
        p, B = mk(np.arange(1700) * climb); B["weak1"][16] = True
        assert p.signals()["AD"] == want


def sample():
    d = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "research-10r", "min", "2023_03.pkl")
    if not os.path.exists(d): pytest.skip("no local data")
    m = pd.read_pickle(d); m.index = pd.DatetimeIndex(m.index).as_unit("ms").asi8
    return m


def test_bars_never_read_the_future():
    m = sample(); full = lib.bars(m); cut = lib.bars(m.iloc[:9001])
    cols = ["trend", "trend_prev", "atr", "weak1", "weak-1", "five"]
    a, b = full[cols].iloc[:9001], cut[cols]
    pd.testing.assert_frame_equal(a[a.index < b.index[-1] - 5 * M], b[b.index < b.index[-1] - 5 * M])
    # and the very last closed bar agrees too
    assert (a.iloc[-1] == b.iloc[-1]).all()
    x, y = lib.setups(full), lib.setups(cut)
    pd.testing.assert_frame_equal(x[x["T"] <= y["T"].max()].reset_index(drop=True), y)


def test_trend_matches_the_desk_rule():
    m = sample(); b = lib.bars(m); mid = ((m.bid_close + m.ask_close) / 2)
    for n in (3000, 7777, 15001):
        T = b["T"].iloc[n]; s = mid.iloc[: n + 1]; g = s.groupby(s.index // (5 * M)).last(); g = g[(g.index + 1) * 5 * M <= T]
        now, before, last = g.iloc[-20:].mean(), g.iloc[-21:-1].mean(), g.iloc[-1]
        assert b.trend.iloc[n] == (1 if last > now > before else -1 if last < now < before else 0)


def test_portfolio_never_exceeds_six_and_refuses_averaging_down():
    n = 9; E = pd.DataFrame(dict(t=np.arange(n) * 1000, side=1, price=2000.0, bid=2001.0, ask=2001.1, R=1.0))
    x = pd.DataFrame([dict(net=1.0, usd=1.0, hold=600.0)])
    x = pd.concat([x] * n, ignore_index=True)
    taken, why, most = portfolio.admit(E, x)
    assert taken.sum() == 6 and most == 6 and (why == "full").sum() == 3
    E["bid"] = 1999.0
    taken, why, _ = portfolio.admit(E, x)
    assert taken.sum() == 1 and (why == "averaging").sum() == 8
    x["hold"] = 0.5
    assert portfolio.admit(E, x)[0].all()                   # each closes before the next: slots free up
