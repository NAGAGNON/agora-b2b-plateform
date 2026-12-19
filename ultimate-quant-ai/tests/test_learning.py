"""Learning loop: post-trade review, drift, versioned registry with guard rails, hypotheses tested out-of-sample."""
from __future__ import annotations

import json

import numpy as np
from tests.learning_fakes import ideas, start_of
import pandas as pd
import pytest

from tests.conftest import BTC
from uqai.config import Config, RiskLimits
from uqai.data.db import Database
from uqai.journal import Journal
from uqai.learning.drift import PageHinkley, calibration_drift, concept_drift, feature_drift, psi
from uqai.learning.engine import LearningEngine
from uqai.learning.registry import ForbiddenChange, Registry, apply_champions, guard_payload, tunable_params
from uqai.learning.review import review_trade
from uqai.strategies.library import build_strategies
from uqai.types import Action, Decision

T0 = 1_700_000_100_000
M = 60_000


def trade(**kw):
    base = dict(id=1, symbol="BTC/EUR", strategy="trend_following", side="buy", entry_ts=T0, exit_ts=T0 + 30 * M, entry_px=100.0, exit_px=98.0, qty=1.0, pnl=-2.2, fees=0.2,
                r_mult=-1.1, risk_amt=2.0, regime="trend_up", mode="PAPER", exploratory=0, mae=-1.0, mfe=0.1, exit_reason="stop", signal_ts=T0, tf="15m", meta="{}")
    base.update(kw)
    return base


def dec(**meta):
    return {"expectancy_r": 0.3, "cost_r": 0.2, "inputs": json.dumps({"meta": {"reward_r": 2.0, **meta}})}


def candles_after(prices):
    return pd.DataFrame({"open": prices, "high": [p + 0.1 for p in prices], "low": [p - 0.1 for p in prices], "close": prices, "volume": 1.0})


# ------------------------------------------------------------------------------------------ review
def test_review_separates_decision_quality_from_outcome():
    sound_loss = review_trade(trade(mfe=0.8, entry_ts=T0, exit_ts=T0 + 600 * M), dec())
    assert sound_loss.process_score == 1.0 and "variance" in sound_loss.quadrant
    lucky = review_trade(trade(r_mult=2.0, exit_reason="target", regime="range"), dec(), unfavorable=frozenset({"range"}))
    assert "luck" in lucky.quadrant                               # 4 of 5 checks passed (0.8), but a core rule was broken: still a weak decision
    assert not lucky.checks["regime_not_unfavourable"]


def test_review_tags_each_error_by_an_explicit_rule():
    assert "late_entry" in review_trade(trade(mfe=0.05, exit_ts=T0 + 20 * M), dec()).errors
    assert "false_breakout" in review_trade(trade(mfe=0.2, exit_ts=T0 + 20 * M), dec(), family_breakout=True).errors
    assert "wrong_regime" in review_trade(trade(regime="range"), dec(), unfavorable=frozenset({"range"})).errors
    assert "stop_slippage" in review_trade(trade(r_mult=-2.3), dec()).errors
    assert "dead_trade" in review_trade(trade(r_mult=0.1, exit_reason="time stop", pnl=0.1), dec()).errors
    assert "costs_decided_it" in review_trade(trade(r_mult=-0.1, fees=0.5, exit_reason="target", mfe=2.0), dec()).errors
    assert "contradiction_ignored" in review_trade(trade(), dec(consensus_note="brains disagree")).errors


def test_stop_too_tight_needs_the_post_exit_path_and_is_unknown_without_it():
    t = trade(mfe=0.6, exit_ts=T0 + 600 * M)
    assert "stop_too_tight" in review_trade(t, dec()).unknown and "stop_too_tight" not in review_trade(t, dec()).errors
    ran = candles_after([98.5, 101, 104, 106, 107])                    # reaches +9 above the exit: risk/unit = 2, so far beyond the 2R target + 1R margin
    assert "stop_too_tight" in review_trade(t, dec(), ran).errors
    flat = candles_after([98.2, 98.1, 98.0, 98.3])
    assert "stop_too_tight" not in review_trade(t, dec(), flat).errors


def test_a_decision_is_judged_without_the_future():
    """The same decision data with different post-exit paths gets the same process score."""
    t = trade(mfe=0.6, exit_ts=T0 + 600 * M)
    a = review_trade(t, dec(), candles_after([98.5, 110, 120]))
    b = review_trade(t, dec(), candles_after([90, 80, 70]))
    assert a.process_score == b.process_score and a.checks == b.checks


# ------------------------------------------------------------------------------------------ drift
def test_psi_is_zero_for_identical_and_large_for_shifted_distributions():
    rng = np.random.default_rng(0)
    a = rng.normal(0, 1, 3000)
    assert psi(a, rng.normal(0, 1, 3000)) < 0.05
    assert psi(a, rng.normal(1.5, 1, 3000)) > 0.25
    assert np.isnan(psi(a[:10], a))


def test_feature_drift_flags_only_the_shifted_columns():
    rng = np.random.default_rng(1)
    ref = pd.DataFrame({"a": rng.normal(0, 1, 2000), "b": rng.normal(0, 1, 2000)})
    cur = pd.DataFrame({"a": rng.normal(0, 1, 2000), "b": rng.normal(2, 1, 2000)})
    fd = feature_drift(ref, cur, ["a", "b"])
    assert fd.alert == ["b"] and "a" not in fd.alert


def test_page_hinkley_detects_a_sustained_drop_but_not_noise():
    rng = np.random.default_rng(2)
    steady = rng.normal(0.2, 1.0, 300)
    assert not concept_drift(steady)["alarm"]
    broken = np.concatenate([rng.normal(0.4, 1.0, 100), rng.normal(-0.8, 1.0, 100)])
    out = concept_drift(broken)
    assert out["alarm"] and out["alarm_index"] > 100
    ph = PageHinkley()
    assert not any(ph.update(0.3) for _ in range(100))


def test_calibration_drift_needs_enough_data_then_compares_with_reference():
    rng = np.random.default_rng(3)
    p = rng.uniform(0.2, 0.8, 400)
    y = (rng.random(400) < p).astype(int)
    assert not calibration_drift(p, y, ref_brier=0.25)["drifted"]
    assert calibration_drift(1 - p, y, ref_brier=0.20)["drifted"]                # predictions now point the wrong way
    assert calibration_drift(p[:10], y[:10], 0.2)["drifted"] is False


# ------------------------------------------------------------------------------------------ registry
ALLOWED = tunable_params(build_strategies({}))


def test_tunable_surface_is_declared_by_the_strategies_themselves():
    assert {"stop_atr", "max_dist_atr", "min_adx_htf", "signal_tf"} <= ALLOWED["trend_following"]
    assert ALLOWED["breakout"] == {"signal_tf"}


@pytest.mark.parametrize("payload", [{"risk_per_trade_pct": 5}, {"max_leverage": 10}, {"nested": {"daily_loss_limit_pct": 99}}, {"kill_switch": False},
                                     {"api_key": "x"}, {"drawdown_halt_pct": 50}, {"margin_mode": "cross"}])
def test_the_learning_loop_can_never_touch_protected_areas(payload):
    with pytest.raises(ForbiddenChange):
        guard_payload("strategy_params", "trend_following", payload, ALLOWED)


def test_only_declared_parameters_are_allowed():
    with pytest.raises(ForbiddenChange):
        guard_payload("strategy_params", "trend_following", {"made_up": 1}, ALLOWED)
    with pytest.raises(ForbiddenChange):
        guard_payload("strategy_params", "no_such_strategy", {"signal_tf": "1h"}, ALLOWED)
    guard_payload("strategy_params", "trend_following", {"stop_atr": 2.0}, ALLOWED)


def test_champion_lifecycle_live_needs_a_human_and_rollback_restores_the_previous():
    db = Database(":memory:")
    reg = Registry(db)
    a = reg.register("strategy_params", "trend_following", {"stop_atr": 1.5}, allowed=ALLOWED)
    assert reg.get(a)["version"] == 1 and reg.current("strategy_params", "trend_following", "paper") is None
    reg.promote_to_challenger(a, {"x": 1})
    reg.promote_to_paper(a, {"x": 1})
    assert reg.current("strategy_params", "trend_following", "paper")["id"] == a
    assert reg.current("strategy_params", "trend_following", "live") is None                  # live never sees a paper champion
    with pytest.raises(PermissionError):
        reg.promote_to_live(a, human_confirmed=False)
    reg.promote_to_live(a, human_confirmed=True, who="owner")
    assert reg.current("strategy_params", "trend_following", "live")["id"] == a

    b = reg.register("strategy_params", "trend_following", {"stop_atr": 2.0}, allowed=ALLOWED, parent=a)
    with pytest.raises(ValueError):
        reg.promote_to_paper(b, {})                                                           # must be a challenger first
    reg.promote_to_challenger(b, {})
    reg.promote_to_paper(b, {})
    reg.promote_to_live(b, human_confirmed=True)
    assert reg.current("strategy_params", "trend_following", "live")["id"] == b
    assert reg.get(a)["status"] == "retired"
    assert reg.rollback("strategy_params", "trend_following", "live") == a
    assert reg.current("strategy_params", "trend_following", "live")["id"] == a and reg.get(b)["status"] == "degraded"
    actions = [r["action"] for r in db.query("SELECT action FROM audit")]
    assert "registry.status" in actions and len(actions) >= 8                                  # every transition is on the audit trail


def test_apply_champions_changes_strategy_params_only_and_respects_scope():
    db = Database(":memory:")
    reg = Registry(db)
    rid = reg.register("strategy_params", "trend_following", {"stop_atr": 2.2}, allowed=ALLOWED)
    reg.promote_to_challenger(rid, {})
    reg.promote_to_paper(rid, {})
    cfg = Config()
    paper = apply_champions(cfg, reg, "paper")
    live = apply_champions(cfg, reg, "live")
    assert paper.strategies["trend_following"]["stop_atr"] == 2.2
    assert "trend_following" not in live.strategies or "stop_atr" not in live.strategies["trend_following"]
    assert paper.risk == cfg.risk == RiskLimits()


# ------------------------------------------------------------------------------------------ engine
def seeded_engine(n_loss_tight=8, n_total=20):
    db = Database(":memory:")
    j = Journal(db)
    for i in range(n_total):
        ts = T0 + i * 3_600_000
        j.decision(Decision(ts=ts - M, symbol="BTC/EUR", action=Action.LONG, strategy_id="trend_following", expectancy_r=0.3, cost_r=0.2, meta={"reward_r": 2.0}))
        tight = i < n_loss_tight
        db.execute("INSERT INTO trades(symbol,strategy,side,entry_ts,exit_ts,entry_px,exit_px,qty,pnl,fees,r_mult,risk_amt,regime,mode,exploratory,mae,mfe,exit_reason,signal_ts,tf,meta)"
                   " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                   ("BTC/EUR", "trend_following", "buy", ts, ts + 20 * M, 100, 98 if tight else 103, 1, -2.2 if tight else 3, 0.2, -1.1 if tight else 1.5, 2.0, "trend_up", "PAPER", 0,
                    -1.0 if tight else -0.2, 0.05 if tight else 2.0, "stop" if tight else "target", ts, "15m", "{}"))
    return db, LearningEngine(db, Config(), clock=lambda: T0 + 99 * 3_600_000)


def test_review_is_idempotent_and_persists_errors():
    db, eng = seeded_engine()
    first = eng.review_new_trades()
    assert len(first) == 20 and eng.review_new_trades() == []
    kinds = {r["kind"]: r["n"] for r in db.query("SELECT kind, COUNT(*) n FROM errors_log GROUP BY kind")}
    assert kinds.get("late_entry") == 8


def test_recurring_errors_become_hypotheses_once_and_untunable_ones_stay_observations():
    db, eng = seeded_engine()
    eng.review_new_trades()
    rec = eng.recurring_errors()
    assert rec and rec[0]["kind"] == "late_entry" and rec[0]["share"] == pytest.approx(0.4)
    ids = eng.propose()
    assert len(ids) == 1
    h = db.one("SELECT * FROM hypotheses WHERE id=?", (ids[0],))
    assert h["status"] == "proposed" and json.loads(h["change"]) == {"max_dist_atr": 2.0}            # 2.5 x 0.8
    assert eng.propose() == []                                                                          # no duplicates
    db2, eng2 = seeded_engine()
    db2.execute("UPDATE trades SET strategy='breakout'")
    db2.execute("UPDATE decisions SET strategy='breakout'")
    eng2.review_new_trades()
    ids2 = eng2.propose()
    assert ids2 and db2.one("SELECT status FROM hypotheses WHERE id=?", (ids2[0],))["status"] == "observation"      # no tunable parameter addresses it: not pretended


def test_few_recurrences_do_not_trigger_a_proposal():
    db, eng = seeded_engine(n_loss_tight=3)
    eng.review_new_trades()
    assert eng.propose() == []


def test_external_ideas_are_data_not_commands(tmp_path):
    db, eng = seeded_engine()
    f = tmp_path / "ideas.json"
    f.write_text(json.dumps([{"strategy": "trend_following", "statement": "wider stop", "change": {"stop_atr": 2.5}},
                             {"strategy": "trend_following", "statement": "bet bigger", "change": {"risk_per_trade_pct": 3}},
                             {"strategy": "trend_following", "statement": "unknown knob", "change": {"banana": 1}}]))
    ids = eng.import_external(f, "someone")
    st = [db.one("SELECT status, source FROM hypotheses WHERE id=?", (i,)) for i in ids]
    assert [s["status"] for s in st] == ["proposed", "rejected", "rejected"] and st[0]["source"] == "external:someone"


def fake_signals(eng, base_mean, var_mean, n=150, seed=0):
    rng = np.random.default_rng(seed)

    def f(cfg, instruments, candles, sid, start_ms=None):
        mean = var_mean if cfg.strategies.get(sid, {}).get("stop_atr") else base_mean
        return ideas(n, mean, rng, start_of(start_ms, T0))
    eng._signals = f


def one_hyp(eng, db, change):
    return db.execute("INSERT INTO hypotheses(created_ts, source, strategy, statement, change, status, result, updated_ts) VALUES (?,'own_trades','trend_following','x',?,'proposed','{}',1)",
                      (T0 + 99 * 3_600_000, json.dumps(change)))               # written "now" (the seeded engine's clock): its trades are the ones it was generated from


def test_a_hypothesis_is_accepted_only_if_it_beats_the_baseline_net_of_costs_on_unseen_data():
    db, eng = seeded_engine()
    fake_signals(eng, base_mean=0.0, var_mean=0.6)
    res = eng.test_hypothesis(one_hyp(eng, db, {"stop_atr": 2.0}), {}, {})
    assert res["verdict"] == "accepted" and res["diff_lo95"] > 0 and res["windows_testable"] >= 2 and res["stress_positive"]
    assert eng.registry.get(res["registry_id"])["status"] == "challenger"                      # a challenger, never straight to a champion
    fake_signals(eng, base_mean=0.0, var_mean=0.02)
    rej = eng.test_hypothesis(one_hyp(eng, db, {"stop_atr": 2.0}), {}, {})
    assert rej["verdict"] == "rejected" and "registry_id" not in rej
    fake_signals(eng, base_mean=-0.5, var_mean=-0.1)
    neg = eng.test_hypothesis(one_hyp(eng, db, {"stop_atr": 2.0}), {}, {})
    assert neg["verdict"] == "rejected" and "negative" in neg["reason"]
    fake_signals(eng, 0.0, 0.5, n=12)
    assert eng.test_hypothesis(one_hyp(eng, db, {"stop_atr": 2.0}), {}, {})["verdict"] == "inconclusive"       # too little evidence says so, it does not guess


def test_a_forbidden_change_cannot_even_be_tested():
    db, eng = seeded_engine()
    hid = one_hyp(eng, db, {"risk_per_trade_pct": 2})
    with pytest.raises(ForbiddenChange):
        eng.test_hypothesis(hid, {}, {})


def test_forward_test_promotes_to_paper_only_with_enough_new_evidence():
    db, eng = seeded_engine()
    rid = eng.registry.register("strategy_params", "trend_following", {"stop_atr": 2.0}, status="challenger", allowed=ALLOWED)
    fake_signals(eng, 0.0, 0.7)
    out = eng.forward_test(rid, {}, {})
    assert out["verdict"] == "promoted_to_paper" and eng.registry.get(rid)["status"] == "paper_champion"
    rid2 = eng.registry.register("strategy_params", "trend_following", {"stop_atr": 3.0}, status="challenger", allowed=ALLOWED)
    fake_signals(eng, 0.0, 0.7, n=10)
    assert eng.forward_test(rid2, {}, {})["verdict"] == "wait" and eng.registry.get(rid2)["status"] == "challenger"
