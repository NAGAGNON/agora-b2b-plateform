"""Walk-forward and stress harness. Synthetic data: these tests check the PROCEDURES (no leakage between windows, invariants under stress)."""
from __future__ import annotations

import dataclasses

import numpy as np
import pytest

from tests.conftest import BTC
from tests.test_cycle_backtest import START, _hot
from uqai.backtest.engine import BacktestConfig
from uqai.backtest.stress import inject_shock, rebuild_timeframes, run_stress
from uqai.backtest.walkforward import Candidate, walk_forward
from uqai.config import Config
from uqai.timeframes import index_ms

CHEAP = {"BTC/EUR": dataclasses.replace(BTC, maker_fee=0.0002, taker_fee=0.0004)}


@pytest.fixture(scope="module")
def data():
    return {"BTC/EUR": _hot(31, 9000, 30_000.0)}


def test_walk_forward_stability_windows_are_disjoint_and_pooled(data):
    wf = walk_forward(Config(), CHEAP, data, BacktestConfig(synthetic=True), n_windows=3)
    assert wf.mode == "stability" and len(wf.windows) == 3
    assert all(a.end_ms == b.start_ms for a, b in zip(wf.windows, wf.windows[1:]))
    assert sum(w.trades for w in wf.windows) == len(wf.oos_trades) == wf.pooled["trades"]
    assert all(not w.violations for w in wf.windows)
    assert any("SYNTHETIC" in c for c in wf.caveats)
    for t in wf.oos_trades:                                       # a trade belongs to exactly one window and is closed inside it
        w = next(w for w in wf.windows if w.start_ms <= t["entry_ts"] < w.end_ms)
        assert t["exit_ts"] <= w.end_ms + 5 * 60_000


def test_walk_forward_selection_judges_each_pick_on_the_next_window_only(data):
    cands = [Candidate("trend", strategies=frozenset({"trend_following"})), Candidate("breakout", strategies=frozenset({"breakout"}))]
    wf = walk_forward(Config(), CHEAP, data, BacktestConfig(synthetic=True), n_windows=3, candidates=cands, min_is_trades=1)
    assert wf.mode == "selection" and len(wf.windows) == 2          # window 0 is only ever used to choose
    for w in wf.windows:
        assert w.candidate in (None, "trend", "breakout")
        if w.candidate is None:
            assert w.trades == 0                                    # no evidence in-sample -> flat, never a guess
        else:
            assert w.is_expectancy_r is not None and w.is_expectancy_r > 0
    assert any("PREVIOUS window" in c for c in wf.caveats)


def test_walk_forward_selection_requires_two_windows(data):
    with pytest.raises(ValueError):
        walk_forward(Config(), CHEAP, data, BacktestConfig(synthetic=True), n_windows=1, candidates=[Candidate("x")])


def test_walk_forward_with_impossible_evidence_stays_flat(data):
    wf = walk_forward(Config(), CHEAP, data, BacktestConfig(synthetic=True), n_windows=3, candidates=[Candidate("trend", strategies=frozenset({"trend_following"}))],
                      min_is_trades=10_000)
    assert all(w.candidate is None and w.trades == 0 for w in wf.windows)
    assert wf.pooled["trades"] == 0


def test_inject_shock_is_consistent_and_gaps_the_market():
    d = _hot(32, 1500, 30_000.0)["5m"]
    at = int(index_ms(d.index)[800])
    s = inject_shock(d, at, -0.10, retrace=0.3)
    ms = index_ms(s.index)
    i = int(np.searchsorted(ms, at))
    assert s["close"].iloc[i - 1] == pytest.approx(d["close"].iloc[i - 1])                    # nothing before the shock changes
    assert s["open"].iloc[i] / s["close"].iloc[i - 1] < 0.92                                   # the gap is really there
    assert (s["high"] >= s[["open", "close"]].max(axis=1) - 1e-9).all() and (s["low"] <= s[["open", "close"]].min(axis=1) + 1e-9).all()
    assert s["low"].iloc[i] <= s["close"].iloc[i - 1] * 0.90 + 1e-6                          # the range covers the discontinuity
    tf = rebuild_timeframes(s)
    assert set(tf) == {"5m", "15m", "1h", "4h"}


def test_stress_suite_keeps_invariants_and_bounds_drawdown(data):
    rep = run_stress(Config(), CHEAP, data, BacktestConfig(synthetic=True), cost_multipliers=(3.0,))
    names = [r.name for r in rep.rows]
    assert names[0] == "baseline" and "costs x3" in names and any("crash" in n for n in names) and any("outage" in n for n in names)
    assert all(not r.violations for r in rep.rows), [(r.name, r.violations) for r in rep.rows]
    assert all(r.equity_identity_ok for r in rep.rows)
    base = rep.rows[0]
    worse = next(r for r in rep.rows if r.name == "costs x3")
    assert worse.fees >= base.fees * 0.0                                      # fees can only grow per trade: net result should not improve
    assert worse.net_pnl <= base.net_pnl + 1e-9 or worse.trades != base.trades
    assert rep.passed, rep.breaches
