"""python -m pytest research/master10r -q     Tests needing the downloaded data skip themselves without it."""
import importlib.util
import os
import sys

import numpy as np
import pandas as pd
import pytest

HERE = os.path.dirname(os.path.abspath(__file__))


def load(name, file):
    s = importlib.util.spec_from_file_location(name, os.path.join(HERE, file))
    m = importlib.util.module_from_spec(s)
    sys.modules[name] = m
    s.loader.exec_module(m)
    return m


X, S = load("exness10r", "exness.py"), load("study10r", "study.py")
have = os.path.exists(os.path.join(S.DATA, "research-10r", "min", "2023_03.pkl"))
needs = pytest.mark.skipif(not have, reason="needs the downloaded free data")


def test_bad_quotes_are_removed_and_counted():
    d = pd.DataFrame(dict(Timestamp=["2024-01-02 10:00:00.1Z", "2024-01-02 10:00:00.1Z", "2024-01-02 10:00:05Z", "2024-01-02 10:00:01Z", "2024-01-02 10:01:00Z"],
                          Bid=[10., 10., 11., 12., 13.], Ask=[10.1, 10.1, 10.9, 12.1, 13.2]))
    k, c = X.clean(d)
    assert (c["duplicates"], c["invalid"], c["out_of_order"], len(k)) == (1, 1, 1, 3)
    m = X.minutes(k)
    assert m.n.tolist() == [2, 1] and m.bid_high.iloc[0] == 12 and m.index[1] == pd.Timestamp("2024-01-02 10:01", tz="UTC")


def rows(dates):
    f = "m_money_positions_long_all m_money_positions_short_all prod_merc_positions_long swap_positions_long_all prod_merc_positions_short swap__positions_short_all".split()
    return [dict(report_date_as_yyyy_mm_dd=str(x), open_interest_all="100", **{k: str(10 + i % 7) for k in f}) for i, x in enumerate(dates)]


def test_report_is_never_used_before_the_day_after_publication():
    c = S.positioning(rows(pd.date_range("2022-10-04", "2025-12-30", freq="7D").union([pd.Timestamp("2025-11-10")]))).set_index("report")
    assert c.usable["2024-06-04"] == pd.Timestamp("2024-06-11")          # published Friday 7 June
    assert c.usable["2023-01-31"] == pd.Timestamp("2023-02-25")          # published 24 February
    assert c.usable["2025-10-07"] == pd.Timestamp("2025-11-22")          # published 21 November
    for r, p in S.LATE.items():
        assert r not in c.index or c.usable[r] > pd.Timestamp(p)
    assert (c.usable - c.index >= pd.Timedelta(days=7)).all()


@needs
def test_nothing_after_the_decision_changes_a_feature():
    lo, hi = pd.Timestamp("2022-12-01", tz="UTC"), pd.Timestamp("2023-04-01", tz="UTC")
    e, o = (z[(z.index >= lo) & (z.index < hi)] for z in (S.exness(), S.oanda()))
    full = S.table(e, o, None)
    cols = [c for c in full if not c.startswith(("y", "size", "cost_next"))]
    for T in full.index[[400, 1100, 1900, len(full) - 5]]:
        far = T + pd.Timedelta(minutes=500)
        spoil = lambda z: pd.concat([z[z.index < T], z[(z.index >= T) & (z.index < far)].assign(**{c: 9e6 for c in z if c not in ("time", "complete")})])
        y = S.table(spoil(e), spoil(o), None)
        num = [c for c in cols if c not in ("session", "day", "calm")]
        np.testing.assert_allclose(y.loc[T, num].astype(float), full.loc[T, num].astype(float), atol=1e-9)


@needs
def test_weekly_rows_start_after_publication_and_ignore_the_future():
    d, c = S.daily(), S.positioning()
    w = S.weekly(d, c)
    assert (w.day - w.report >= pd.Timedelta(days=7)).all() and len(w) > 700
    z = w.iloc[500]
    cut = d[d.index <= z.day].copy()
    cut.loc[z.day, ["high", "low", "close"]] = 9e6
    again = S.weekly(cut, c).loc[z.day]
    for k in S.W_CONTROL + ["vol", "oi_move", "mm_level"]:
        assert again[k] == pytest.approx(z[k])
    i = d.index.get_loc(z.day)
    assert z.y5 == pytest.approx(np.log(d.open.iloc[i + 5] / d.open.iloc[i]) / z.vol / 5 ** .5)


def test_added_columns_help_only_when_they_carry_information():
    r = np.random.default_rng(1)
    day = pd.date_range("2023-01-02", periods=500, freq="B").repeat(20)
    n = len(day)
    x = pd.DataFrame({k: r.normal(size=n) for k in ("r30", "r240", "act", "act_o", "busy", "c1")}, index=pd.RangeIndex(n)).assign(day=day, session="Tokyo", good=r.normal(size=n), junk=r.normal(size=n))
    x["y"] = .1 * x.good + r.normal(size=n)
    gain = lambda k: S.compare(x, "y", [k], ["c1"])
    assert S.base.ratio_ci(x.day, gain("good").gain, gain("good").base, 99)[0] > 0 > S.base.r2(gain("junk"))
    frozen = S.compare(x[x.day < "2024-06-01"], "y", ["good"], ["c1"], later=x[x.day >= "2024-06-01"])
    part = S.compare(x[x.day < "2024-06-01"], "y", ["good"], ["c1"], later=x[x.day >= "2024-06-01"].iloc[:50])
    np.testing.assert_allclose(part.pB, frozen.pB.iloc[:50])
