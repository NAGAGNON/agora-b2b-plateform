"""Strategy study statistics: known-truth synthetic ideas must be classified correctly, and noise must never be called an edge."""
from __future__ import annotations

import numpy as np
import pandas as pd

from uqai.backtest.costmodel import BASE_TIER, BASE_TIER_MARKET, V1_PESSIMISTIC, WHAT_IF_LOW, FeeScenario, apply_scenario, cost_fraction
from uqai.backtest.study import EDGE_CANDIDATE, INCONCLUSIVE, LOSING, TOO_FEW, WEEK_MS, asset_table, cluster_bootstrap, profit_factor, study_table, time_cut

T0 = 1_700_000_000_000


def _ideas(rng, strategy, mean_r, n=600, symbols=("A", "B", "C", "D"), span_weeks=40, tf="1h", sd=1.2):
    ts = np.sort(rng.integers(T0, T0 + span_weeks * WEEK_MS, n))
    r = rng.normal(mean_r, sd, n)
    return pd.DataFrame({"ts": ts, "symbol": rng.choice(symbols, n), "strategy": strategy, "tf": tf, "gross_r": r, "r_net_s": r, "cost_r": 0.1, "risk_frac": 0.01})


def test_known_truth_classification():
    rng = np.random.default_rng(3)
    df = pd.concat([_ideas(rng, "real_edge", +0.35), _ideas(rng, "loser", -0.45), _ideas(rng, "noise", 0.0), _ideas(rng, "thin", 0.5, n=20)], ignore_index=True)
    t = study_table(df, by=("strategy", "tf"))
    assert t.loc[("real_edge", "1h"), "verdict"] == EDGE_CANDIDATE
    assert t.loc[("loser", "1h"), "verdict"] == LOSING
    assert t.loc[("noise", "1h"), "verdict"] in (INCONCLUSIVE, LOSING) and t.loc[("noise", "1h"), "verdict"] != EDGE_CANDIDATE
    assert t.loc[("thin", "1h"), "verdict"] == TOO_FEW
    assert (t["tests"] == 4).all()                                        # the number of combinations examined travels with every verdict


def test_an_edge_that_only_exists_in_sample_is_not_a_candidate():
    rng = np.random.default_rng(5)
    a, b = _ideas(rng, "fade", +0.6, n=300, span_weeks=24), _ideas(rng, "fade", -0.6, n=300, span_weeks=24)
    b["ts"] += 24 * WEEK_MS                                                # first half wins, second half loses by the same amount
    t = study_table(pd.concat([a, b], ignore_index=True), by=("strategy", "tf"))
    row = t.loc[("fade", "1h")]
    assert row["is_net_r"] > 0 > row["oos_net_r"] and row["verdict"] != EDGE_CANDIDATE


def test_many_noise_strategies_rarely_produce_a_candidate():
    rng = np.random.default_rng(11)
    df = pd.concat([_ideas(rng, f"s{i}", 0.0, n=400) for i in range(20)], ignore_index=True)
    t = study_table(df, by=("strategy", "tf"))
    assert (t["verdict"] == EDGE_CANDIDATE).sum() <= 1                    # 20 coin-flip strategies: at most the odd false positive, never a crowd


def test_cluster_bootstrap_is_wider_than_naive_when_ideas_cluster_in_time():
    rng = np.random.default_rng(1)
    weeks = np.repeat(np.arange(30), 20)                                   # 20 ideas per week sharing one market shock
    shock = np.repeat(rng.normal(0, 1.0, 30), 20)
    r = shock + rng.normal(0, 0.2, 600)
    p, lo, hi = cluster_bootstrap(r, weeks)
    naive_se = r.std() / np.sqrt(len(r))
    assert (hi - lo) / (2 * 1.645) > 2 * naive_se                          # honest uncertainty is far larger than treating 600 ideas as independent
    assert 0.0 <= p <= 1.0


def test_profit_factor_and_time_cut():
    assert profit_factor(np.array([2.0, -1.0, -1.0])) == 1.0
    assert profit_factor(np.array([1.0, 1.0])) == float("inf")
    df = pd.DataFrame({"ts": [0, 100]})
    assert time_cut(df, 0.6) == 60


def test_asset_table_is_descriptive():
    rng = np.random.default_rng(2)
    t = asset_table(_ideas(rng, "x", 0.1, n=200))
    assert set(t.columns) >= {"n", "gross_r", "net_r", "win", "cost_r", "stop_pct"} and t["n"].sum() == 200


# ---------------------------------------------------------------------------------------------------------------------- cost scenarios
def _rows(reasons, limit):
    return pd.DataFrame({"reason": reasons, "prefers_limit": limit, "spread_pct": 0.10, "gross_r": [1.0] * len(reasons), "risk_frac": 0.01})


def test_outcome_dependent_costs():
    df = _rows(["target", "stop", "time"], [True, True, False])
    half, slip, sslip = 0.0005, 0.0004, 0.0012
    c = cost_fraction(df, BASE_TIER)
    assert c[0] == 0.0025 + 0.0025                                          # limit entry (maker) + resting limit target (maker): no spread, no slippage
    assert c[1] == 0.0025 + (0.0040 + half + sslip)                         # limit entry + stop exit (taker, spread, stop slippage)
    assert c[2] == (0.0040 + half + slip) + (0.0040 + half + slip)          # market entry + time exit at market
    assert cost_fraction(df, V1_PESSIMISTIC)[0] > c[0]                      # V1 priced a winning limit target like a stop: strictly more pessimistic
    assert cost_fraction(df, BASE_TIER_MARKET)[0] > c[0]
    assert cost_fraction(df, WHAT_IF_LOW)[0] < c[0]


def test_apply_scenario_prices_gross_r_and_drops_unresolved():
    df = _rows(["target", "stop"], [True, True])
    df.loc[1, "gross_r"] = np.nan                                           # unresolved / unfilled idea
    out = apply_scenario(df, BASE_TIER)
    assert len(out) == 1 and out["cost_r"].iloc[0] == (0.0050 / 0.01) and out["r_net_s"].iloc[0] == 1.0 - 0.5


def test_scenario_validation():
    import pytest
    with pytest.raises(ValueError):
        FeeScenario("bad", 0.2, 0.2).validate()
    with pytest.raises(ValueError):
        FeeScenario("bad", 0.001, 0.002, target_exit="sometimes").validate()


def test_filtering_ideas_on_the_realised_cost_manufactures_an_edge_but_the_ex_ante_cost_does_not():
    """Regression for a look-ahead trap found in this project: target exits are cheaper (resting maker order) than stop exits, so selecting
    `cost_r <= cap` AFTER pricing keeps winners. On a zero-edge random-walk population the realised-cost filter shows a fake gross edge; the
    ex-ante filter (entry + a stop exit, known at entry) must not."""
    from uqai.backtest.costmodel import apply_scenario
    rng = np.random.default_rng(7)
    n = 20_000
    risk = rng.choice([0.004, 0.008, 0.012, 0.016, 0.02, 0.03], n)
    win = rng.random(n) < 1 / 3                                              # 2R target vs 1R stop on a martingale: P(target) = 1/3, gross expectancy 0
    df = pd.DataFrame({"ts": np.arange(n) * 900_000, "symbol": rng.choice(list("ABCD"), n), "strategy": "x", "tf": "15m", "direction": 1,
                       "gross_r": np.where(win, 2.0, -1.0), "risk_frac": risk, "prefers_limit": True, "spread_pct": 0.05,
                       "reason": np.where(win, "target", "stop")})
    assert abs(df["gross_r"].mean()) < 0.05
    p = apply_scenario(df, BASE_TIER)
    biased = p[p["cost_r"] <= 0.6]
    honest = p[p["cost_r_ex_ante"] <= 0.6]
    assert biased["gross_r"].mean() > 0.10                                   # the trap: a "tradable" population that looks profitable before costs
    assert abs(honest["gross_r"].mean()) < 0.08                              # the causal selection keeps a zero-edge population at zero
    assert len(honest) > 1000                                                # and it still has enough ideas to be a meaningful test
