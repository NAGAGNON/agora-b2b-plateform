"""Defect F of the audit: virtual learning, drift alarms and the suspension of probation strategies.

SYNTHETIC data throughout: these tests prove the wiring and the rules, not that any idea, strategy or alarm is worth money."""
from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest

from tests.learning_fakes import HOUR
from tests.test_learning import ALLOWED, T0, seeded_engine
from tests.test_runtime import bot, data   # noqa: F401  (fixtures: a real paper Runtime fed by replayed candles)
from uqai.allocator import REACTIVATION_MIN_DAYS, StrategyAllocator, TradeStat
from uqai.config import ValidationConfig
from uqai.data.db import Database
from uqai.learning import watch as W
from uqai.learning.auto import AutoLearner
from uqai.learning.virtual import MAX_NEW_PER_SCAN, MIN_CASES, ShadowCandidates
from uqai.shadow import ShadowLearner
from uqai.types import StrategyState

DAY = 86_400_000
NOW = T0 + 60 * DAY


# =============================================================================================== shadow -> hypotheses
def shadow_rows(db, strategy, category, n, mean, days=24, sd=0.4, seed=0, taken=0, symbol_cycle=("BTC/EUR", "ETH/EUR", "SOL/EUR"), start=T0):
    rng = np.random.default_rng(seed)
    base = db.one("SELECT COALESCE(MAX(id),0) m FROM shadow_outcomes")["m"]
    for i in range(n):
        ts = start + int(i * days * DAY / n)
        db.execute("INSERT INTO shadow_outcomes(signal_id, ts, bucket, strategy, symbol, direction, tf, regime, entry, stop, target, horizon_bars, cost_frac, limit_entry, taken,"
                   " category, reason, resolved, filled, r_net, exit_reason, bars, resolved_ts) VALUES (0,?,?,?,?,1,'15m','trend_up',100,98,104,48,0.003,0,?,?,'x',1,1,?,'target',5,?)",
                   (ts, base + i + 1, strategy, symbol_cycle[i % len(symbol_cycle)], taken, category, float(rng.normal(mean, sd)), ts + 3 * HOUR))


def cands(db_eng=None):
    db, eng = db_eng or seeded_engine()
    return db, eng, ShadowCandidates(eng)


def test_a_group_of_refused_ideas_that_keeps_winning_becomes_a_recorded_observation_not_a_change():
    db, eng, sc = cands()
    shadow_rows(db, "trend_following", "gain/risque trop faible apres couts", 40, 0.6)
    rep = sc.scan()
    assert len(rep["created"]) == 1 and rep["groups_examined"] == 1
    h = db.one("SELECT * FROM hypotheses WHERE id=?", (rep["created"][0],))
    assert h["source"] == "shadow" and h["status"] == "observation" and "observe" in json.loads(h["change"])
    res = json.loads(h["result"])
    assert res["generation"]["from"] == T0 and res["evidence"]["n"] == 40 and res["evidence"]["lower_bound"] > 0
    ev = W.recent_events(db)
    assert ev[0]["kind"] == "hypothesis_candidate" and ev[0]["detail"]["hypothesis_id"] == h["id"]
    assert db.query("SELECT * FROM registry") == [] and eng.cfg.strategies == {}                   # nothing was adopted, nothing in any configuration changed
    assert sc.scan()["created"] == []                                                              # the same finding is not written twice


def test_not_every_refused_idea_becomes_a_hypothesis():
    db, eng, sc = cands()
    shadow_rows(db, "trend_following", "spread trop large", MIN_CASES - 1, 0.8)                       # too few cases
    shadow_rows(db, "momentum", "couts trop eleves", 40, 0.8, days=8, seed=1)                         # too few distinct days
    shadow_rows(db, "breakout", "avis des cerveaux", 40, -0.4, seed=2)                                # it would have lost: the filter was right
    shadow_rows(db, "breakout", "regime defavorable", 40, 0.0, seed=3)                                # neutral
    rep = sc.scan()
    assert rep["created"] == [] and db.query("SELECT * FROM hypotheses WHERE source='shadow'") == []


def test_safety_refusals_never_become_candidates_however_well_they_would_have_done():
    db, eng, sc = cands()
    for i, cat in enumerate(("mode defensif", "arret d'urgence", "etat du compte incertain", "qualite des donnees", "annonce economique", "limite quotidienne", "plus de place")):
        shadow_rows(db, "trend_following", cat, 40, 1.0, seed=i, start=T0 + i)
    rep = sc.scan()
    assert rep["groups_examined"] == 0 and rep["created"] == []


def test_screening_many_groups_raises_the_bar_for_each_one():
    db, eng, sc = cands()
    shadow_rows(db, "trend_following", "couts trop eleves", 40, 0.20, seed=11)                       # a modest edge: it passes when it is the only group looked at ...
    alone = sc.scan()
    assert alone["screening_level"] == pytest.approx(0.025) and len(alone["created"]) == 1
    db2, eng2, sc2 = cands()
    shadow_rows(db2, "trend_following", "couts trop eleves", 40, 0.20, seed=11)                      # ... and not when twenty groups are examined together
    noise = [(sid, cat) for sid in ("breakout", "momentum", "mean_reversion", "trend_pullback") for cat in ("spread trop large", "regime defavorable", "avis des cerveaux", "score ou esperance trop bas", "autre")]
    for i, (sid, cat) in enumerate(noise[:19]):
        shadow_rows(db2, sid, cat, 40, 0.0, seed=70 + i, start=T0 + i)
    crowded = sc2.scan()
    assert crowded["groups_examined"] == 20 and crowded["screening_level"] == pytest.approx(0.025 / 20)
    assert crowded["created"] == [] and db2.query("SELECT * FROM hypotheses WHERE source='shadow'") == []   # the same evidence is no longer enough


def test_only_a_few_candidates_per_scan():
    db, eng, sc = cands()
    for i, (sid, cat) in enumerate((("trend_following", "spread trop large"), ("trend_following", "couts trop eleves"), ("breakout", "regime defavorable"), ("momentum", "avis des cerveaux"))):
        shadow_rows(db, sid, cat, 40, 0.8 + 0.1 * i, seed=i)
    assert len(sc.scan()["created"]) == MAX_NEW_PER_SCAN


def test_a_refusal_a_strategy_parameter_can_express_is_queued_for_the_normal_validation():
    db, eng, sc = cands()
    shadow_rows(db, "trend_following", "mouvement deja avance", 40, 0.7)
    hid = sc.scan()["created"][0]
    h = db.one("SELECT * FROM hypotheses WHERE id=?", (hid,))
    default = eng._strategies["trend_following"].default_params["max_dist_atr"]
    assert h["status"] == "proposed" and json.loads(h["change"]) == {"max_dist_atr": round(default * 1.25, 2)}
    assert eng.ledger.due(5) == [hid]                                                              # waits in the same queue as every idea of the robot's own
    assert json.loads(h["result"])["generation"]["from"] == T0                                     # the refused ideas' period is excluded from its validation
    assert db.query("SELECT * FROM registry") == []                                                # and it is not a challenger, let alone a champion


# =============================================================================================== drift alarms
def candles(rng, days=45, calm=0.001, wild_last=0.001, n_sym=("BTC/EUR", "ETH/EUR")):
    n = days * 288
    idx = pd.date_range(end=pd.Timestamp("2026-12-01", tz="UTC"), periods=n, freq="5min")
    out = {}
    for sym in n_sym:
        sd = np.where(np.arange(n) >= n - 7 * 288, wild_last, calm)
        c = 100 * np.exp(np.cumsum(rng.normal(0, sd)))
        rng_hl = np.abs(rng.normal(0, sd, n)) * c
        out[sym] = {"5m": pd.DataFrame({"open": c, "high": c + rng_hl, "low": c - rng_hl, "close": c, "volume": rng.lognormal(3, 0.3 + 5 * (sd - 0.001), n)}, index=idx)}
    return out


def test_a_market_that_changed_shape_raises_a_market_wide_alert_and_a_calm_one_does_not():
    db = Database(":memory:")
    w = W.DriftWatch(db, lambda: NOW)
    assert w.feature_check(candles(np.random.default_rng(1)))["market_wide"] is False and w.frozen("trend_following") is None
    w2 = W.DriftWatch(Database(":memory:"), lambda: NOW)
    rep = w2.feature_check(candles(np.random.default_rng(1), wild_last=0.006))
    assert rep["market_wide"] is True and rep["alerting"] == 2 and "feature:market" in w2.active
    assert "market-wide feature drift" in w2.frozen("trend_following") and w2.frozen("breakout") is not None
    kinds = [e["kind"] for e in W.recent_events(w2.db)]
    assert "feature_drift_alert_raised" in kinds


def test_an_alert_is_journalled_when_raised_and_when_cleared_not_every_cycle_and_survives_a_restart():
    db = Database(":memory:")
    w = W.DriftWatch(db, lambda: NOW)
    wild = candles(np.random.default_rng(2), wild_last=0.006)
    for _ in range(3):
        w.run(wild)
    assert [e["kind"] for e in W.recent_events(db) if e["subject"] == "market-wide"] == ["feature_drift_alert_raised"]
    w2 = W.DriftWatch(db, lambda: NOW + HOUR)                                                      # a restart: same persisted state
    assert w2.freeze_global and "feature:market" in w2.active
    w2.run(wild)
    assert len([e for e in W.recent_events(db) if e["kind"] == "feature_drift_alert_raised" and e["subject"] == "market-wide"]) == 1
    w2.run(candles(np.random.default_rng(3)))
    assert [e["kind"] for e in W.recent_events(db) if e["subject"] == "market-wide"][0] == "feature_drift_alert_cleared" and not w2.freeze_global


def _trades(db, sid, rs, start=T0):
    for i, r in enumerate(rs):
        db.execute("INSERT INTO trades(symbol,strategy,side,entry_ts,exit_ts,r_mult,mode) VALUES (?,?,?,?,?,?,?)", ("BTC/EUR", sid, "buy", start + i * HOUR, start + i * HOUR + 600_000, float(r), "PAPER"))


def test_a_strategy_whose_own_results_turned_down_is_flagged_and_a_steady_one_is_not():
    db = Database(":memory:")
    rng = np.random.default_rng(4)
    _trades(db, "steady", rng.normal(0.2, 0.8, 60))
    _trades(db, "turned", np.concatenate([rng.normal(0.5, 0.8, 30), rng.normal(-1.2, 0.8, 40)]))
    _trades(db, "young", rng.normal(-1, 0.5, 10))
    w = W.DriftWatch(db, lambda: NOW)
    rep = w.concept_check()
    assert rep["turned"]["alarm"] and not rep["steady"]["alarm"] and "need" not in rep["young"].get("note", "") and not rep["young"]["alarm"]
    assert "concept drift" in w.frozen("turned") and w.frozen("steady") is None and w.frozen("young") is None
    assert [e["kind"] for e in W.recent_events(db)] == ["concept_drift_alert_raised"]


def _decisions_and_trades(db, p_ref, win_ref, n_ref, p_cur, win_cur, n_cur, seed=0):
    rng = np.random.default_rng(seed)
    i = 0
    for p, win, n in ((p_ref, win_ref, n_ref), (p_cur, win_cur, n_cur)):
        for _ in range(n):
            ts = T0 + i * HOUR
            db.execute("INSERT INTO decisions(ts, symbol, action, strategy, p_est) VALUES (?,?,?,?,?)", (ts - 60_000, "BTC/EUR", "LONG", "trend_following", p))
            db.execute("INSERT INTO trades(symbol,strategy,side,entry_ts,exit_ts,r_mult,mode) VALUES (?,?,?,?,?,?,?)",
                       ("BTC/EUR", "trend_following", "buy", ts, ts + 600_000, 1.0 if rng.random() < win else -1.0, "PAPER"))
            i += 1


def test_calibration_drift_is_detected_when_the_stated_probabilities_stop_matching_and_not_before_there_is_enough_data():
    db = Database(":memory:")
    _decisions_and_trades(db, 0.6, 0.6, 100, 0.8, 0.3, 70)
    w = W.DriftWatch(db, lambda: NOW)
    rep = w.calibration_check()
    assert rep["alarm"] and "calibration" in w.active and "calibration drift" in w.frozen("anything")
    db2 = Database(":memory:")
    _decisions_and_trades(db2, 0.6, 0.6, 100, 0.6, 0.6, 70, seed=1)                              # still calibrated
    assert not W.DriftWatch(db2, lambda: NOW).calibration_check()["alarm"]
    db3 = Database(":memory:")
    _decisions_and_trades(db3, 0.6, 0.6, 30, 0.9, 0.1, 20)                                         # not enough pairs: it says so instead of guessing
    r3 = W.DriftWatch(db3, lambda: NOW).calibration_check()
    assert not r3["alarm"] and "need" in r3["note"]


# --------------------------------------------------------------------------------------- the alarms are really wired into the adoption
def test_an_active_alarm_freezes_the_adoption_without_spending_a_look_and_it_is_journalled_once():
    db, eng = seeded_engine()
    rid = eng.registry.register("strategy_params", "trend_following", {"stop_atr": 2.0}, status="challenger", allowed=ALLOWED)
    al = AutoLearner(eng, db, eng.clock)
    wild = candles(np.random.default_rng(5), wild_last=0.006)
    from tests.test_learning import fake_signals
    fake_signals(eng, 0.0, 0.7)
    rep = al.step({}, wild)
    assert rep["forward"][str(rid)]["verdict"] == "frozen" and rep["changed"] == [] and eng.registry.get(rid)["status"] == "challenger"
    assert rep["drift"]["feature"]["market_wide"] and eng.ledger.looks(f"registry:{rid}", "forward") == 0
    al.step({}, wild)
    blocked = [e for e in W.recent_events(db) if e["kind"] == "adoption_blocked"]
    assert len(blocked) == 1 and blocked[0]["detail"]["registry_id"] == rid
    calm = candles(np.random.default_rng(6))
    rep3 = al.step({}, calm)                                                                       # the alarm cleared: the same challenger is now judged normally
    assert rep3["forward"][str(rid)]["verdict"] == "promoted_to_paper" and rep3["changed"] == ["trend_following"]


def test_the_auto_learner_still_cannot_leave_paper_and_the_watch_has_no_way_to_trade():
    db, eng = seeded_engine()
    with pytest.raises(PermissionError):
        AutoLearner(eng, db, eng.clock, scope="live")
    import inspect
    src = inspect.getsource(W) + inspect.getsource(ShadowCandidates)
    assert "promote_to_live" not in src and "force_state" not in src and "kill" not in src.lower()


# =============================================================================================== probation: suspension and re-entry
def alloc(**kw):
    return StrategyAllocator({"momentum": "momentum", "breakout": "breakout"}, ValidationConfig(**kw))


def trades(sid, rs, source="paper", start=1000):
    return [TradeStat(sid, float(r), start + i, "trend_up", source) for i, r in enumerate(rs)]


def test_a_probation_strategy_with_30_losing_paper_trades_is_suspended_with_a_precise_reason():
    a = alloc()
    a.add_trades(trades("momentum", [-0.2] * 30))                                                    # -6 R in total: under the 8 R drawdown line, so it is the average that decides
    out = a.review(10)
    assert a.state("momentum") is StrategyState.SUSPENDED and a.rec["momentum"].suspended_from == "PROBATION"
    assert out[0].reason.startswith("probation suspended: 30 paper trades average -0.20R") and a.budget("momentum") == 0.0


def test_the_suspension_rules_use_only_the_existing_thresholds_and_not_a_noisy_start():
    v = ValidationConfig()
    a = alloc()
    a.add_trades(trades("momentum", [-0.2] * 29))                                                   # 29 trades, -5.8 R: neither the 30-trade rule nor the 8 R drawdown
    a.add_trades(trades("breakout", [-0.14] * 40))                                                   # 40 trades averaging -0.14: above the -0.15 line
    a.review(10)
    assert a.state("momentum") is StrategyState.PROBATION and a.state("breakout") is StrategyState.PROBATION
    a.add_trades(trades("momentum", [-0.2] * 1, start=2000))                                          # the 30th trade: -0.2 average -> suspended
    a.review(11)
    assert a.state("momentum") is StrategyState.SUSPENDED and v.degrade_expectancy_r == -0.15 and v.min_paper_trades == 30 and v.max_drawdown_r == 8.0


def test_a_deep_drawdown_suspends_before_30_trades():
    a = alloc()
    a.add_trades(trades("momentum", [1.0, 1.0, 1.0] + [-1.0] * 12))                                  # peak +3 R then -12 R: a 12 R drawdown in 15 trades
    out = a.review(10)
    assert a.state("momentum") is StrategyState.SUSPENDED and "drawdown" in out[0].reason


def test_only_paper_and_live_trades_count_and_a_steady_strategy_is_left_alone():
    a = alloc()
    a.add_trades(trades("momentum", [-1.0] * 40, source="oos"))                                      # bad backtest trades do not suspend a paper strategy
    a.add_trades(trades("breakout", np.random.default_rng(0).normal(0.05, 0.6, 60)))
    a.review(10)
    assert a.state("momentum") is StrategyState.PROBATION and a.state("breakout") is StrategyState.PROBATION


def _ideas(db, sid, rs, start, days):
    rng_ts = [start + int(i * days * DAY / len(rs)) for i in range(len(rs))]
    for i, (ts, r) in enumerate(zip(rng_ts, rs)):
        db.execute("INSERT INTO shadow_outcomes(signal_id, ts, bucket, strategy, symbol, direction, tf, regime, entry, stop, target, horizon_bars, cost_frac, limit_entry, taken, category,"
                   " reason, resolved, filled, r_net, exit_reason, bars, resolved_ts) VALUES (0,?,?,?,?,1,'15m','x',100,98,104,48,0.003,0,0,'regime defavorable','',1,1,?,'t',5,?)",
                   (ts, i + 1, sid, "BTC/EUR", float(r), ts + HOUR))


def test_virtual_evidence_for_a_comeback_is_demanding():
    db = Database(":memory:")
    sh = ShadowLearner(db)
    rng = np.random.default_rng(1)
    _ideas(db, "momentum", rng.normal(0.4, 0.4, 60), T0, 30)
    ev = sh.evidence("momentum", T0 - 1, NOW)
    assert ev["ok"] and ev["lo"] > 0 and ev["span_days"] >= 14 and "positive in every window" in ev["summary"]
    _ideas(db, "breakout", rng.normal(0.4, 0.4, 20), T0, 30)                                          # too few ideas
    assert not sh.evidence("breakout", T0 - 1, NOW)["ok"] and "20/30" in sh.evidence("breakout", T0 - 1, NOW)["reasons"][0]
    _ideas(db, "slow", rng.normal(0.4, 0.4, 40), T0, 6)                                               # all within six days
    ev = sh.evidence("slow", T0 - 1, NOW)
    assert not ev["ok"] and any("days" in r for r in ev["reasons"])
    mixed = np.concatenate([rng.normal(1.2, 0.3, 20), rng.normal(-0.3, 0.3, 20), rng.normal(1.2, 0.3, 20)])
    _ideas(db, "bumpy", mixed, T0, 30)                                                                # positive overall, but a whole window lost
    ev = sh.evidence("bumpy", T0 - 1, NOW)
    assert not ev["ok"] and any("every successive window" in r for r in ev["reasons"])
    assert sh.evidence("momentum", T0 + 40 * DAY, NOW)["n"] == 0                                      # ideas from before the suspension never count


def test_reactivation_only_back_to_probation_after_the_delay_and_only_on_evidence():
    a = alloc()
    a.add_trades(trades("momentum", [-0.3] * 30))
    a.review(10)
    assert a.state("momentum") is StrategyState.SUSPENDED
    good = {"momentum": {"ok": True, "summary": "40 virtual ideas average +0.4R"}}
    assert a.review(10 + 3 * DAY, good) == [] and a.state("momentum") is StrategyState.SUSPENDED          # evidence is there, the delay is not
    t = 10 + REACTIVATION_MIN_DAYS * DAY
    assert a.review(t, {"momentum": {"ok": False, "reasons": ["not enough"]}}) == [] and a.state("momentum") is StrategyState.SUSPENDED
    tr = a.review(t, good)
    assert a.state("momentum") is StrategyState.PROBATION and tr[0].reason.startswith("probation resumed") and "never straight to validated" in tr[0].reason
    assert a.rec["momentum"].since_ts == t and a.budget("momentum") > 0                                  # back on the small exploratory budget, fresh evidence only
    assert a.perf("momentum", sources=("paper",), since_ts=a.rec["momentum"].since_ts).n == 0           # the old losing trades no longer count against it
    a.review(t + 1, good)
    assert a.state("momentum") is StrategyState.PROBATION                                               # evidence alone never makes it VALIDATED


def test_a_validated_strategy_suspended_for_degradation_is_never_brought_back_by_virtual_evidence():
    a = alloc()
    a.force_state("momentum", StrategyState.VALIDATED, 1, "test")
    a.force_state("momentum", StrategyState.SUSPENDED, 2, "test")
    assert a.rec["momentum"].suspended_from == "VALIDATED"
    a.review(2 + 90 * DAY, {"momentum": {"ok": True, "summary": "x"}})
    assert a.state("momentum") is StrategyState.SUSPENDED


def test_the_suspension_survives_a_restart_and_does_not_repeat():
    a = alloc()
    a.add_trades(trades("momentum", [-0.3] * 30))
    a.review(10)
    b = alloc()
    b.load_dict(a.to_dict())
    assert b.state("momentum") is StrategyState.SUSPENDED and b.rec["momentum"].suspended_from == "PROBATION"
    assert b.review(11) == []                                                                         # nothing new is announced after the restart
    old = a.to_dict()
    for r in old["rec"].values():
        r.pop("suspended_from", None)                                                                 # a state file written by the previous version
    c = alloc()
    c.load_dict(old)
    assert c.state("momentum") is StrategyState.SUSPENDED and c.rec["momentum"].suspended_from == ""


# --------------------------------------------------------------------------------------- the running cycle journals it
async def test_the_running_cycle_suspends_a_probation_strategy_and_writes_it_to_the_learning_journal(bot):
    cyc = bot.stack.cycle
    cyc.allocator.add_trades(trades("momentum", [-0.4] * 30, start=1))
    cyc._review_ts = 0
    await bot.tick(1)
    assert cyc.allocator.state("momentum") is StrategyState.SUSPENDED
    ev = [e for e in W.recent_events(bot.db) if e["kind"] == "strategy_suspended"]
    assert ev and ev[0]["subject"] == "momentum" and ev[0]["detail"]["reason"].startswith("probation suspended")
    assert any(r["action"] == "transition" for r in bot.db.query("SELECT action FROM audit WHERE actor='allocator'"))
