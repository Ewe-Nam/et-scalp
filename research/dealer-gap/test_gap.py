import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np; from lib import *


def test_gap_uses_only_the_past():
    r = np.random.default_rng(1); a, b = r.normal(0, .03, 500).cumsum(), np.zeros(500); x, u = gaps(a, b, 30, 20); y, v = gaps(a[:300], b[:300], 30, 20); assert np.allclose(x[:300], y, equal_nan=True) and np.allclose(u[:300], v, equal_nan=True)
    a2 = a.copy(); a2[299] += 1; y, v = gaps(a2, b, 30, 20); assert np.isclose(y[299] - x[299], 1) and np.isclose(v[299], u[299])       # today's jump never raises its own bar


def test_events_wait_five_minutes():
    T = np.arange(20) * 60_000; x = np.zeros(20); x[[2, 4, 8]] = 1; assert events(T, x, np.full(20, .02), np.ones(20, bool)).tolist() == [2, 8]


def test_prices_paid():
    t = np.arange(0, 400_000, 500); mid = np.where(t >= 13_000, 101., 100.); o = outcome(t, mid - .06, mid + .06, [5_000, 5_000], [1, -1])                    # price steps up 5 seconds after entry
    assert np.allclose(o.g5d3, [1, -1]) and np.allclose(o.n5d3, [1 - .12, -1 - .12]) and np.allclose(o.g5d10, 0) and np.allclose(o.n60d10, -.12) and np.allclose(o.up60, [1, 0]) and np.allclose(o.down60, [0, -1])
    t = np.array([0, 1000, 60_000]); o = outcome(t, np.array([1., 1, 2]), np.array([1.1, 1.1, 2.1]), [1000], [1]); assert np.isnan(o.g30d3[0]) and np.isclose(o.g60d3[0], 1)   # a stale quote is refused


def test_sessions():
    f = lambda s: pd.Timestamp(s).value // 10**6; assert session(np.array([f(x) for x in ("2024-01-10 01:00", "2024-01-10 08:30", "2024-01-10 13:30", "2024-01-10 18:00", "2024-07-10 07:30", "2024-01-13 10:00")])).tolist() == ["Tokyo", "London", "Overlap", "New York", "London", ""]
