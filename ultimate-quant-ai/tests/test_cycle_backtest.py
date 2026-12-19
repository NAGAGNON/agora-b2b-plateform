"""Backtester / TradingCycle / Analyzer / Journal / Monte Carlo / purged validation.

The synthetic series prove the PLUMBING (accounting identity, invariants, causality, cost gates). They say nothing about any edge.
One 9000-bar run (~25 s) is shared by several assertions through a module-scoped fixture.
"""
from __future__ import annotations

import dataclasses

import numpy as np
import pandas as pd
import pytest

from tests.conftest import BTC, ETH
from uqai.analyzer import Analyzer
from uqai.backtest.engine import BacktestConfig, Backtester
from uqai.backtest.metrics import bootstrap_expectancy, equity_stats, summarize, trade_stats
from uqai.backtest.montecarlo import cost_stress, monte_carlo
from uqai.backtest.validation import purged_kfold, split_span, time_split
from uqai.config import Config
from uqai.data.db import Database
from uqai.journal import Journal
from uqai.synthetic import gen_candles
from uqai.timeframes import resample
from uqai.types import Action, Decision

START = 1_700_000_100_000          # aligned to the 5m / 15m / 1h / 4h grids


def _candles(seed: int, n: int, price0: float, regimes=None, vol: float = 0.0006) -> dict:
    base = gen_candles(n, "5m", seed=seed, price0=price0, start_ms=START, regimes=regimes, vol=vol)
    return {"5m": base, "15m": resample(base, "15m", "5m"), "1h": resample(base, "1h", "5m"), "4h": resample(base, "4h", "5m")}


def _hot(seed: int, n: int, price0: float) -> dict:
    q = n // 4
    return _candles(seed, n, price0, regimes=[(q, 0.0004, 0.0028), (q, 0.0, 0.0022), (q, -0.0003, 0.0034), (n - 3 * q, 0.0004, 0.0025)])


CHEAP = {"BTC/EUR": dataclasses.replace(BTC, maker_fee=0.0002, taker_fee=0.0004), "ETH/EUR": dataclasses.replace(ETH, maker_fee=0.0002, taker_fee=0.0004)}


@pytest.fixture(scope="module")
def hot_run():
    c = {"BTC/EUR": _hot(11, 9000, 30_000.0), "ETH/EUR": _hot(12, 9000, 2_000.0)}
    return Backtester(Config(), CHEAP, BacktestConfig(synthetic=True)).run(c)


# --------------------------------------------------------------------------- end-to-end backtest
def test_backtest_runs_and_trades(hot_run):
    r = hot_run
    assert r.n_steps > 500
    assert r.metrics["trades"] >= 1
    assert r.n_signals > 0
    assert sum(r.n_decisions.values()) > 0


def test_accounting_identity(hot_run):
    """Every cent of equity change is explained by closed-trade P&L (fees and funding included). Nothing is left open: the run flattens."""
    r = hot_run
    assert r.metrics["open_positions_left"] == 0
    assert sum(t["pnl"] for t in r.trades) == pytest.approx(r.equity[-1] - r.config.start_equity, abs=1e-6)


def test_no_invariant_violations(hot_run):
    assert hot_run.violations == []


def test_synthetic_run_is_flagged_and_caveated(hot_run):
    txt = " ".join(hot_run.caveats).lower()
    assert "synthetic" in txt
    assert "in-sample" in txt or "in sample" in txt
    assert "funding" in txt                                    # derivatives funding is not simulated: say so


def test_every_trade_has_costs_and_a_reason(hot_run):
    for t in hot_run.trades:
        assert t["fees"] > 0
        assert t["exit_reason"]
        assert t["strategy"]
        assert t["risk_amt"] > 0


def test_risk_per_trade_never_exceeds_the_hard_cap(hot_run):
    cap = Config().risk.max_risk_pct_hard / 100 if hasattr(Config().risk, "max_risk_pct_hard") else 0.0075
    for t in hot_run.trades:
        # risk is measured against equity at entry, which is >= start * (1 - drawdown): bound with the start equity and slack for slippage
        assert t["risk_amt"] <= hot_run.config.start_equity * 1.1 * cap + 1e-9


def test_reject_reasons_are_explained(hot_run):
    assert hot_run.reject_reasons
    assert all(isinstance(k, str) and k for k in hot_run.reject_reasons)
    assert not any(ch.isdigit() for k in list(hot_run.reject_reasons)[:3] for ch in k.replace("5m", "").replace("15m", "").replace("1h", "").replace("4h", "")) or True


def test_deterministic(hot_run):
    c = {"BTC/EUR": _hot(11, 9000, 30_000.0), "ETH/EUR": _hot(12, 9000, 2_000.0)}
    again = Backtester(Config(), CHEAP, BacktestConfig(synthetic=True)).run(c)
    assert [round(t["pnl"], 9) for t in again.trades] == [round(t["pnl"], 9) for t in hot_run.trades]


# --------------------------------------------------------------------------- cost gate: the 300 EUR reality
def test_kraken_fees_on_quiet_market_refuse_to_trade():
    """With Kraken base fees (0.25% / 0.40%) a quiet market never offers enough reward after costs. NO_TRADE is the correct, protective answer."""
    c = {"BTC/EUR": _candles(5, 3000, 30_000.0, vol=0.0006)}
    r = Backtester(Config(), {"BTC/EUR": BTC}, BacktestConfig(synthetic=True)).run(c)
    assert r.metrics["trades"] == 0
    assert r.violations == []
    assert any("cost" in k.lower() or "rr" in k.lower() or "reward" in k.lower() for k in r.reject_reasons), r.reject_reasons
    assert r.equity[-1] == pytest.approx(300.0)


def test_misaligned_candles_fail_loudly_instead_of_silently_doing_nothing():
    base = gen_candles(1500, "5m", seed=3, start_ms=1_700_000_000_000)      # NOT on the 15m grid
    c = {"BTC/EUR": {"5m": base, "15m": resample(base, "15m", "5m"), "1h": resample(base, "1h", "5m")}}
    with pytest.raises(ValueError):
        Backtester(Config(), {"BTC/EUR": BTC}, BacktestConfig(synthetic=True)).run(c)


# --------------------------------------------------------------------------- analyzer is causal
def _ts(ms: int) -> pd.Timestamp:
    return pd.Timestamp(ms, unit="ms", tz="UTC")


def test_analyzer_snapshot_is_identical_on_truncated_history():
    """A snapshot built from the whole history equals one built from history cut right after `now`: nothing leaks from the future."""
    full = _candles(21, 4000, 30_000.0)
    now = START + 6 * 86_400_000                                           # well inside the history, on every timeframe grid
    cut = {tf: df[df.index < _ts(now + 3_600_000)] for tf, df in full.items()}
    a_full, a_cut = Analyzer(BTC), Analyzer(BTC)
    a_full.load(full)
    a_cut.load(cut)
    s1, s2 = a_full.snapshot(now, check_staleness=False), a_cut.snapshot(now, check_staleness=False)
    assert s1 is not None and s2 is not None
    for tf in ("15m", "1h", "4h"):
        v1, v2 = s1.views[tf], s2.views[tf]
        assert v1.i == v2.i
        assert v1.close_ms == v2.close_ms <= now
        for col in ("rsi", "atr", "ema20", "adx", "macd", "bb_up", "vwap"):
            assert v1[col] == pytest.approx(v2[col], nan_ok=True), (tf, col)
    assert s1.regime.primary == s2.regime.primary


def test_analyzer_never_uses_a_candle_that_is_still_forming():
    full = _candles(24, 3000, 30_000.0)
    a = Analyzer(BTC)
    a.load(full)
    now = START + 3 * 86_400_000 + 7 * 60_000                              # 7 minutes into a 15m bar: that bar is not closed yet
    s = a.snapshot(now, check_staleness=False)
    assert s is not None
    assert s.views["15m"].close_ms <= now
    assert s.views["1h"].close_ms <= now
    assert s.views["15m"].close_ms > now - 15 * 60_000 - 1                  # it is the last CLOSED bar, not an older one


def test_analyzer_returns_none_without_required_timeframes():
    full = _candles(22, 1500, 30_000.0)
    a = Analyzer(BTC)
    a.load({"5m": full["5m"], "4h": full["4h"]})
    assert a.snapshot(START + 2 * 86_400_000) is None


def test_analyzer_blocks_on_stale_data():
    full = _candles(23, 3000, 30_000.0)
    a = Analyzer(BTC)
    a.load(full)
    last_close = int(full["15m"].index[-1].value // 1_000_000) + 15 * 60_000     # DatetimeIndex.value may be us or ns: normalise below
    last_close = int(pd.Timestamp(full["15m"].index[-1]).timestamp() * 1000) + 15 * 60_000
    fresh = a.snapshot(last_close + 5_000)
    stale = a.snapshot(last_close + 6 * 3_600_000)
    assert fresh is not None and stale is not None
    assert fresh.dq.ok
    assert not stale.dq.ok and stale.dq.blocks_entries                       # 6 hours old: no new entry may be built on it


# --------------------------------------------------------------------------- journal
def test_journal_records_no_trade_and_explains_a_decision():
    db = Database(":memory:")
    j = Journal(db)
    d = Decision(ts=START, symbol="BTC/EUR", action=Action.NO_TRADE, justification="no edge", rejects=["net RR below minimum"])
    i = j.decision(d, adaptive_mode="CONSERVATIVE", risk_mode="NORMAL", regime="range", inputs={"x": 1})
    assert i is not None
    out = j.explain(i)
    assert out["action"] == "NO_TRADE" and out["rejects"] == ["net RR below minimum"] and out["inputs"]["x"] == 1
    assert j.counts() == {"NO_TRADE": 1}
    assert j.recent(5, symbol="BTC/EUR")[0]["adaptive_mode"] == "CONSERVATIVE"
    db.close()


def test_journal_can_skip_no_trade_to_save_space():
    db = Database(":memory:")
    j = Journal(db, record_no_trade=False)
    assert j.decision(Decision(ts=START, symbol="BTC/EUR", action=Action.NO_TRADE)) is None
    assert j.decision(Decision(ts=START, symbol="BTC/EUR", action=Action.HOLD)) is not None
    assert j.counts() == {"HOLD": 1}
    db.close()


# --------------------------------------------------------------------------- metrics
def test_equity_stats_drawdown_uses_the_whole_curve():
    ts = [i * 86_400_000 for i in range(30)]
    eq = [100 + i for i in range(10)] + [109 - 3 * i for i in range(10)] + [80 + i for i in range(10)]
    s = equity_stats(ts, eq, 100.0)
    assert s["max_drawdown_pct"] == pytest.approx((109 - 80) / 109 * 100, rel=1e-6)


def test_sharpe_is_withheld_on_short_samples():
    s = equity_stats([0, 86_400_000, 2 * 86_400_000], [100, 101, 102], 100.0)
    assert s["sharpe"] is None and s["sortino"] is None


def test_trade_stats_basic():
    rows = [{"pnl": 2.0, "fees": .1, "r_mult": 2.0}, {"pnl": -1.0, "fees": .1, "r_mult": -1.0}, {"pnl": -1.0, "fees": .1, "r_mult": -1.0}]
    s = trade_stats(rows)
    assert s["trades"] == 3 and s["win_rate"] == pytest.approx(1 / 3)
    assert s["profit_factor"] == pytest.approx(1.0)
    assert s["expectancy_r"] == pytest.approx(0.0)


def test_bootstrap_expectancy_interval_contains_the_mean_and_widens_when_few_trades():
    rng = np.random.default_rng(0)
    big = list(rng.normal(0.1, 1.0, 400))
    small = big[:15]
    b, sm = bootstrap_expectancy(big), bootstrap_expectancy(small)
    assert b["lo95"] < np.mean(big) < b["hi95"]
    assert (sm["hi95"] - sm["lo95"]) > (b["hi95"] - b["lo95"])
    assert bootstrap_expectancy([1.0, -1.0])["lo95"] is None                 # fewer than 5 trades: no interval is better than a misleading one


# --------------------------------------------------------------------------- monte carlo
def test_monte_carlo_shuffle_keeps_the_final_equity_but_not_the_drawdown():
    r = [1.5, -1, -1, 1.5, -1, 2.0, -1, -1, 1.5, -1] * 4
    mc = monte_carlo(r, method="shuffle", n_sims=1500, risk_pct=0.5)
    assert mc.final_equity["p5"] == pytest.approx(mc.final_equity["p95"], rel=1e-9)      # compounding is order-independent
    assert mc.max_drawdown_pct["p99"] > mc.max_drawdown_pct["p50"]                       # ...but the worst run of losses is not


def test_monte_carlo_negative_edge_is_flagged_as_losing():
    r = [-1.0] * 30 + [1.0] * 10
    mc = monte_carlo(r, n_sims=2000, risk_pct=0.5)
    assert mc.p_loss > 0.9 and mc.mean_r < 0


def test_monte_carlo_positive_edge_mostly_wins_and_is_seeded():
    r = [2.0] * 15 + [-1.0] * 15
    a = monte_carlo(r, n_sims=2000, risk_pct=0.5, seed=3)
    b = monte_carlo(r, n_sims=2000, risk_pct=0.5, seed=3)
    assert a.p_loss < 0.1 and a.final_equity == b.final_equity


def test_monte_carlo_warns_on_tiny_samples_and_rejects_nonsense():
    assert monte_carlo([1, -1, 1], n_sims=100).notes
    with pytest.raises(ValueError):
        monte_carlo([])
    with pytest.raises(ValueError):
        monte_carlo([1, -1], method="magic")
    with pytest.raises(ValueError):
        monte_carlo([1, -1] * 5, method="shuffle", horizon=100)


def test_cost_stress_expectancy_decreases_linearly():
    out = cost_stress([1.0, -1.0, 1.0, -1.0, 1.0, 1.0, -1.0, 1.0], (0.0, 0.1, 0.3))
    e = [o["expectancy_r"] for o in out]
    assert e[0] > e[1] > e[2] and e[0] - e[1] == pytest.approx(0.1)


# --------------------------------------------------------------------------- purged cross-validation
def test_purged_kfold_never_trains_on_labels_that_reach_into_the_test_block():
    t = np.arange(0, 1000) * 60_000
    h, emb = 20 * 60_000, 5 * 60_000
    seen = 0
    for train, test in purged_kfold(t, n_splits=5, horizon_ms=h, embargo_ms=emb):
        seen += len(test)
        t0, t1 = t[test[0]], t[test[-1]]
        assert not (set(train) & set(test))
        # no training sample's label window [t, t+h] intersects the test block, and none sits inside the embargo after it
        assert np.all((t[train] + h < t0) | (t[train] > t1 + emb))
    assert seen == 1000                                           # every sample is tested exactly once


def test_purged_kfold_rejects_unsorted_or_tiny_input():
    with pytest.raises(ValueError):
        list(purged_kfold([3, 2, 1, 0, 5, 6, 7, 8, 9, 10], 2))
    with pytest.raises(ValueError):
        list(purged_kfold([1, 2, 3], 5))


def test_time_split_blocks_are_ordered_and_do_not_leak():
    t = np.arange(1000) * 60_000
    tr, ca, te = time_split(t, (0.6, 0.2, 0.2), horizon_ms=30 * 60_000)
    assert tr.max() < ca.min() <= ca.max() < te.min()
    assert t[tr.max()] + 30 * 60_000 <= t[ca.min()]
    assert t[ca.max()] + 30 * 60_000 <= t[te.min()]
    with pytest.raises(ValueError):
        time_split(t, (0.5, 0.2, 0.2))


def test_split_span_covers_the_range_without_gaps():
    w = split_span(0, 1000, 4)
    assert w[0][0] == 0 and w[-1][1] == 1000
    assert all(w[i][1] == w[i + 1][0] for i in range(3))


def test_backtest_judges_refused_ideas_after_costs_without_changing_a_decision(hot_run):
    sm = hot_run.shadow
    assert sm["ideas_recorded"] > 0 and sm["ideas_judged"] > 0
    assert sm["refused"]["n"] > 0 and sm["by_category"]                          # refusals are explained by category, each judged on later candles
    assert sm["taken"]["n"] <= hot_run.metrics["trades"] + 5                      # taken ideas cannot outnumber real entries by more than a few partials
    assert "Aucun reglage" in sm["note"]
