from __future__ import annotations

import numpy as np
import pytest

from uqai.allocator import StrategyAllocator, TradeStat, compute_perf
from uqai.config import ValidationConfig
from uqai.strategies.library import build_strategies
from uqai.types import StrategyState

GOOD = [2.0, -1.0, -1.0, 2.0, -1.0, 1.0, -0.5, 2.0, -1.0, 1.0]        # mean +0.35R, PF 1.78
BAD = [-1.0, -1.0, 1.0, -1.0, -1.0, 2.0, -1.0, -1.0, -0.5, -1.0]       # mean -0.45R


def trades(sid, n, pattern=GOOD, source="paper", start=1000, regime="trend_up"):
    return [TradeStat(sid, pattern[i % len(pattern)], start + i, regime, source) for i in range(n)]


def alloc(**kw):
    s = build_strategies()
    a = StrategyAllocator({k: v.family or k for k, v in s.items()}, **kw)
    return a


def test_perf_math_and_shrinkage():
    p = compute_perf([2, -1, -1, 2])
    assert (p.n, p.mean_r, p.win_rate, p.profit_factor, p.max_dd_r) == (4, 0.5, 0.5, 2.0, 2.0)
    assert p.shrunk_mean_r == pytest.approx((4 * 0.5 + 20 * -0.05) / 24) and p.prob_positive == 0.5   # too few trades to claim anything
    assert compute_perf([]).shrunk_mean_r == -0.05
    big = compute_perf(GOOD * 8)
    assert big.prob_positive > 0.95 and compute_perf(BAD * 8).prob_positive < 0.05
    assert compute_perf(GOOD * 8).prob_positive == big.prob_positive            # deterministic bootstrap
    assert np.isinf(compute_perf([1, 2]).profit_factor)


def test_probation_to_validated_requires_every_gate():
    a = alloc()
    a.add_trades(trades("breakout", 29, source="oos") + trades("breakout", 60, source="paper", start=5000))
    assert a.review(1) == [] and a.state("breakout") is StrategyState.PROBATION        # 29 OOS trades: one short
    a.add_trades(trades("breakout", 1, source="oos", start=9000))
    tr = a.review(2)
    assert [(t.strategy, t.new) for t in tr] == [("breakout", StrategyState.VALIDATED)] and "gates" in tr[0].reason
    for other in a.rec:
        if other != "breakout":
            assert a.state(other) is StrategyState.PROBATION


def test_good_numbers_without_oos_evidence_never_validate():
    a = alloc()
    a.add_trades(trades("momentum", 300, source="paper"))
    a.review(1)
    assert a.state("momentum") is StrategyState.PROBATION and not a.gates("momentum")["oos_trades"][0]


def test_negative_edge_never_validates_even_with_many_trades():
    a = alloc()
    a.add_trades(trades("momentum", 60, BAD, "oos") + trades("momentum", 60, BAD, "paper", start=5000))
    a.review(1)
    assert a.state("momentum") is not StrategyState.VALIDATED                    # never validated ...
    assert a.state("momentum") is StrategyState.SUSPENDED and a.rec["momentum"].reason.startswith("probation suspended")   # ... and, with 60 paper trades of the same sign, suspended


def test_in_sample_results_are_refused():
    with pytest.raises(ValueError):
        alloc().add_trades([TradeStat("breakout", 1.0, 1, "x", source="backtest_is")])


def test_budgets_are_bounded_and_probation_is_paper_only():
    a = alloc()
    assert a.budget("breakout", live=True) == 0.0
    assert a.budget("breakout", live=False) == pytest.approx(0.15 / 0.25)
    a.add_trades(trades("breakout", 60, source="oos") + trades("breakout", 60, source="paper", start=5000))
    a.review(1)
    assert 0.25 <= a.budget("breakout", live=True) <= 1.0
    a.add_trades(trades("breakout", 200, [3.0, 3.0, -1.0], "paper", start=9000))      # a spectacular streak
    assert a.budget("breakout", live=True) <= 1.0                                     # never above the configured base risk


def test_regime_adjustment_only_with_enough_regime_sample():
    a = alloc()
    a.add_trades(trades("breakout", 60, source="oos") + trades("breakout", 60, source="paper", start=5000))
    a.review(1)
    base = a.budget("breakout", "range", live=True)
    a.add_trades(trades("breakout", 10, BAD, "paper", start=9000, regime="range"))     # 10 < 15: ignored
    assert a.budget("breakout", "range", live=True) == pytest.approx(base)
    a.add_trades(trades("breakout", 12, BAD, "paper", start=9100, regime="range"))     # now 22 bad trades in that regime
    assert a.budget("breakout", "range", live=True) < base
    assert a.budget("breakout", "trend_up", live=True) >= base * 0.99                 # other regimes untouched


def test_degradation_suspends_and_only_fresh_evidence_reactivates():
    a = alloc()
    a.add_trades(trades("breakout", 60, source="oos") + trades("breakout", 60, source="paper", start=5000))
    a.review(1)
    assert a.state("breakout") is StrategyState.VALIDATED
    a.add_trades(trades("breakout", 20, BAD, "paper", start=20_000))
    tr = a.review(50_000)
    assert tr and tr[0].new is StrategyState.SUSPENDED and a.budget("breakout", live=True) == 0.0 and a.budget("breakout", live=False) == 0.0
    a.review(50_001)
    assert a.state("breakout") is StrategyState.SUSPENDED                              # the old good trades do not revive it
    a.add_trades(trades("breakout", 30, GOOD, "paper", start=60_000))
    tr = a.review(70_000)
    assert tr and tr[0].new is StrategyState.VALIDATED and "after the suspension" in tr[0].reason


def test_missing_real_data_disables_instead_of_faking_it():
    s = build_strategies()
    a = alloc()
    req = {k: v.requires for k, v in s.items()}
    a.set_data_availability({"candles"}, req, ts=5)
    assert {sid for sid, r in a.rec.items() if r.state is StrategyState.DISABLED} == {"order_flow", "liquidation_cascade", "funding_rate", "open_interest"}
    assert a.budget("funding_rate", live=False) == 0.0
    a.set_data_availability({"candles", "book", "trades"}, req, ts=6)
    assert a.state("order_flow") is StrategyState.PROBATION and a.state("funding_rate") is StrategyState.DISABLED
    assert any(t.strategy == "order_flow" and t.new is StrategyState.PROBATION for t in a.transitions)


def test_config_switch_off_and_probability_estimate():
    a = alloc(enabled={"momentum": False})
    assert a.state("momentum") is StrategyState.DISABLED
    p0, n0 = a.p_win("breakout")
    assert p0 == pytest.approx(0.35) and n0 == 0
    a.add_trades(trades("breakout", 40, GOOD, "paper"))
    p, n = a.p_win("breakout")
    assert n == 40 and 0.35 < p < 0.5 and not a.edge_known("breakout")                  # shrunk, and not validated


def test_correlated_strategies_count_as_one_opinion():
    a = alloc()
    cl = a.clusters()
    tf = next(c for c in cl if "trend_following" in c)
    assert tf == {"trend_following", "trend_pullback", "momentum"}                        # same information family -> one opinion
    assert a.independent_count(["trend_following", "trend_pullback"]) == 1
    assert a.independent_count(["trend_following", "order_flow"]) == 2
    for i in range(30):                                                                   # empirical co-firing makes two more strategies merge
        for sid in ("mean_reversion", "volatility_expansion"):
            a.record_signal(sid, "BTC/EUR", i * 900_000, 1 if i % 2 else -1)
    assert a.independent_count(["mean_reversion", "volatility_expansion"]) == 1


def test_cluster_scale_shares_the_budget_between_validated_siblings():
    a = alloc()
    for sid in ("trend_following", "trend_pullback"):
        a.add_trades(trades(sid, 60, source="oos") + trades(sid, 60, source="paper", start=5000))
    a.review(1)
    both = a.budget("trend_following", live=True)
    a.force_state("trend_pullback", StrategyState.SUSPENDED, 2, "test")
    alone = a.budget("trend_following", live=True)
    assert both == pytest.approx(alone / np.sqrt(2))


def test_persistence_round_trip():
    a = alloc()
    a.add_trades(trades("breakout", 60, source="oos") + trades("breakout", 60, source="paper", start=5000))
    a.review(1)
    d = a.to_dict()
    b = alloc()
    b.load_dict(d)
    assert b.state("breakout") is StrategyState.VALIDATED and b.perf("breakout").n == 120
    assert b.snapshot("range")[0]["gates"] and any(r["strategy"] == "breakout" and r["budget_live"] > 0 for r in b.snapshot())
