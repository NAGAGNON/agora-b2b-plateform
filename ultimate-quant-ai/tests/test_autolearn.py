"""Autonomous learning loop (paper only): adopts what survives unseen data, withdraws what goes bad, never touches a limit, never goes live."""
from __future__ import annotations

import json

import pytest

from tests.test_learning import ALLOWED, T0, fake_signals, one_hyp, seeded_engine
from uqai.config import Config
from uqai.learning.auto import MIN_TRADES_TO_JUDGE, AutoLearner
from uqai.learning.registry import ForbiddenChange, Registry, apply_champions
from uqai.strategies.library import build_strategies

NOW = T0 + 99 * 3_600_000                       # the fixed clock of seeded_engine
LATER = NOW + 3_600_000


def add_trades(db, n, r, sid="trend_following"):
    for i in range(n):
        db.execute("INSERT INTO trades(symbol,strategy,side,entry_ts,exit_ts,r_mult,mode) VALUES (?,?,?,?,?,?,?)",
                   ("BTC/EUR", sid, "buy", LATER + i, LATER + 1000 + i, r, "PAPER"))


def test_the_autonomous_learner_exists_in_paper_only():
    db, eng = seeded_engine()
    assert AutoLearner(eng, db, eng.clock, scope="paper").scope == "paper"
    with pytest.raises(PermissionError):
        AutoLearner(eng, db, eng.clock, scope="live")


def test_a_challenger_that_beats_the_champion_on_unseen_data_is_adopted_without_a_human():
    db, eng = seeded_engine()
    rid = eng.registry.register("strategy_params", "trend_following", {"stop_atr": 2.0}, status="challenger", allowed=ALLOWED)
    fake_signals(eng, 0.0, 0.7, n=60)
    rep = AutoLearner(eng, db, eng.clock).step({}, {})
    assert rep["changed"] == ["trend_following"] and rep["forward"][str(rid)]["verdict"] == "promoted_to_paper"
    assert eng.registry.current("strategy_params", "trend_following", "paper")["id"] == rid
    assert eng.registry.current("strategy_params", "trend_following", "live") is None             # it never reaches live
    assert db.one("SELECT detail FROM audit WHERE actor='auto-learner'") is not None                 # and it is on the audit trail
    assert db.kv_get("autolearn_report")["changed"] == ["trend_following"]


def test_a_challenger_without_enough_evidence_simply_waits():
    db, eng = seeded_engine()
    rid = eng.registry.register("strategy_params", "trend_following", {"stop_atr": 2.0}, status="challenger", allowed=ALLOWED)
    fake_signals(eng, 0.0, 0.7, n=8)
    rep = AutoLearner(eng, db, eng.clock).step({}, {})
    assert rep["changed"] == [] and rep["forward"][str(rid)]["verdict"] == "wait"
    assert eng.registry.get(rid)["status"] == "challenger"


def test_a_challenger_that_is_no_better_is_not_adopted():
    db, eng = seeded_engine()
    eng.registry.register("strategy_params", "trend_following", {"stop_atr": 2.0}, status="challenger", allowed=ALLOWED)
    fake_signals(eng, 0.3, 0.3, n=80)
    assert AutoLearner(eng, db, eng.clock).step({}, {})["changed"] == []
    assert eng.registry.current("strategy_params", "trend_following", "paper") is None


def _two_champions(eng):
    a = eng.registry.register("strategy_params", "trend_following", {"stop_atr": 1.5}, status="challenger", allowed=ALLOWED)
    eng.registry.promote_to_paper(a, {})
    b = eng.registry.register("strategy_params", "trend_following", {"stop_atr": 2.5}, status="challenger", allowed=ALLOWED, parent=a)
    eng.registry.promote_to_paper(b, {})
    return a, b


def test_a_champion_whose_own_trades_go_bad_is_withdrawn_and_the_previous_one_returns():
    db, eng = seeded_engine()
    a, b = _two_champions(eng)
    add_trades(db, MIN_TRADES_TO_JUDGE, -0.6)
    rep = AutoLearner(eng, db, eng.clock).step({}, {})
    assert rep["champions"]["trend_following"]["action"] == "rolled_back" and rep["changed"] == ["trend_following"]
    assert eng.registry.current("strategy_params", "trend_following", "paper")["id"] == a
    assert eng.registry.get(b)["status"] == "degraded"


def test_a_champion_is_not_judged_on_few_trades_or_on_trades_from_before_it_took_over():
    db, eng = seeded_engine()
    a, b = _two_champions(eng)
    add_trades(db, MIN_TRADES_TO_JUDGE - 1, -0.9)                                           # too few: a bad streak is not yet evidence
    rep = AutoLearner(eng, db, eng.clock).step({}, {})
    assert rep["changed"] == [] and eng.registry.current("strategy_params", "trend_following", "paper")["id"] == b
    db2, eng2 = seeded_engine()
    _two_champions(eng2)
    for i in range(MIN_TRADES_TO_JUDGE):                                                      # losses BEFORE the promotion belong to the previous parameters
        db2.execute("INSERT INTO trades(symbol,strategy,side,entry_ts,exit_ts,r_mult,mode) VALUES ('BTC/EUR','trend_following','buy',?,?,-0.9,'PAPER')", (T0 + i, T0 + 10 + i))
    assert AutoLearner(eng2, db2, eng2.clock).step({}, {})["changed"] == []


def test_a_good_champion_is_kept():
    db, eng = seeded_engine()
    a, b = _two_champions(eng)
    add_trades(db, MIN_TRADES_TO_JUDGE + 5, 0.4)
    assert AutoLearner(eng, db, eng.clock).step({}, {})["changed"] == []
    assert eng.registry.current("strategy_params", "trend_following", "paper")["id"] == b


def test_the_loop_cannot_adopt_a_change_to_a_risk_limit_even_if_it_looks_great():
    db, eng = seeded_engine()
    with pytest.raises(ForbiddenChange):
        eng.registry.register("strategy_params", "trend_following", {"risk_per_trade_pct": 5.0}, status="challenger", allowed=ALLOWED)
    hid = one_hyp(eng, db, {"max_leverage": 10})
    fake_signals(eng, 0.0, 2.0, n=80)
    rep = AutoLearner(eng, db, eng.clock).step({}, {})
    assert "error" in rep["tested"] and "protected" in rep["tested"]["error"]                        # refused before any test ran
    assert db.one("SELECT COUNT(*) n FROM registry")["n"] == 0                                       # nothing was registered, let alone adopted
    assert db.one("SELECT status FROM hypotheses WHERE id=?", (hid,))["status"] != "accepted_challenger"


def test_a_tested_hypothesis_becomes_a_challenger_and_then_a_champion_in_two_steps():
    db, eng = seeded_engine()
    one_hyp(eng, db, {"stop_atr": 2.5})
    fake_signals(eng, 0.0, 0.7, n=80)
    al = AutoLearner(eng, db, eng.clock)
    first = al.step({}, {})
    assert any(v["verdict"] == "accepted" for v in first["tested"].values())
    assert first["forward"], "the new challenger is then forward-tested in the same pass"
    assert eng.registry.current("strategy_params", "trend_following", "paper") is not None


def test_a_rollback_goes_back_to_the_default_parameters_when_there_is_no_earlier_champion():
    db, eng = seeded_engine()
    reg = Registry(db, eng.clock)
    base = Config()
    a = reg.register("strategy_params", "trend_following", {"stop_atr": 3.3}, status="challenger", allowed=ALLOWED)
    reg.promote_to_paper(a, {})
    adopted = build_strategies(apply_champions(base, reg, "paper").strategies)["trend_following"]
    assert adopted.params["stop_atr"] == 3.3                                                          # the champion is really applied to the strategy
    reg.rollback("strategy_params", "trend_following", "paper", actor="auto")
    back = build_strategies(apply_champions(base, reg, "paper").strategies)["trend_following"]
    assert back.params["stop_atr"] == build_strategies({})["trend_following"].default_params["stop_atr"]   # back to the shipped default
    assert back.params["stop_atr"] != 3.3


# ------------------------------------------------------------------------------------------ inside the running robot
from tests.test_runtime import bot, data   # noqa: E402,F401  (fixtures: a real paper Runtime fed by replayed candles)
from uqai.learning.engine import LearningEngine   # noqa: E402


async def test_the_running_robot_adopts_a_champion_and_reloads_its_strategy_in_place(bot):
    rt = bot.rt
    rt.learning = LearningEngine(bot.db, bot.cfg, Registry(bot.db, lambda: bot.rd.now), lambda: bot.rd.now)
    await bot.tick(2)
    rid = rt.learning.registry.register("strategy_params", "trend_following", {"stop_atr": 2.0}, status="challenger", allowed=ALLOWED)
    fake_signals(rt.learning, 0.0, 0.7, n=60)
    shared = rt.stack.strategies
    assert rt.stack.decision.strategies is shared and rt.stack.cycle.strategies is shared          # one dict: a reload reaches every engine
    before = shared["trend_following"].params["stop_atr"]
    await rt._auto_learn()
    assert rt.learning.registry.current("strategy_params", "trend_following", "paper")["id"] == rid
    assert shared["trend_following"].params["stop_atr"] == 2.0 != before
    assert rt.stack.decision.strategies["trend_following"].params["stop_atr"] == 2.0
    assert rt._auto_running is False and any("auto-learning changed" in a["msg"] for a in rt.alerts)


async def test_a_failing_auto_learning_step_never_touches_trading(bot):
    rt = bot.rt
    rt.learning = LearningEngine(bot.db, bot.cfg, Registry(bot.db, lambda: bot.rd.now), lambda: bot.rd.now)
    rt.learning.registry.register("strategy_params", "trend_following", {"stop_atr": 2.0}, status="challenger", allowed=ALLOWED)

    def boom(*a, **k):
        raise RuntimeError("simulation exploded")
    rt.learning._signals = boom
    await bot.tick(2)
    await rt._auto_learn()
    assert rt._auto_running is False
    assert (await bot.tick(1)) is not None                                                             # the trading loop carries on
    assert rt.learning.registry.current("strategy_params", "trend_following", "paper") is None


# ------------------------------------------------------------------------------------------ latency: wake right after a candle closes
def test_the_robot_wakes_right_after_a_candle_closes_instead_of_up_to_a_minute_later(bot_sync=None):
    from uqai.ops.runtime import Runtime
    cfg = Config()
    five = 5 * 60_000

    class R:                                     # just enough of a Runtime for the wait computation
        pass
    r = R()
    r.cfg, r.clock = cfg, (lambda: five * 1000 + five - 20_000)                 # 20 s before the next 5-minute close
    assert abs(Runtime._wait_s(r, 0.0) - 21.5) < 0.01                           # 20 s + 1.5 s grace, shorter than the 60 s period
    r.clock = lambda: five * 1000 + 30_000                                      # mid-bar: the regular period applies
    assert Runtime._wait_s(r, 0.0) == 60.0
    r.clock = lambda: five * 1000 + 1_000                                       # 1 s after a close: never a busy loop
    assert Runtime._wait_s(r, 0.0) >= 1.0
    assert Runtime._wait_s(r, 120.0) == 120.0                                   # after errors the backoff wins, never faster


def test_a_strategy_changes_its_parameters_at_most_once_a_week():
    db, eng = seeded_engine()
    first = eng.registry.register("strategy_params", "trend_following", {"stop_atr": 2.0}, status="challenger", allowed=ALLOWED)
    fake_signals(eng, 0.0, 0.7, n=60)
    al = AutoLearner(eng, db, eng.clock)
    assert al.step({}, {})["changed"] == ["trend_following"]
    second = eng.registry.register("strategy_params", "trend_following", {"stop_atr": 2.4}, status="challenger", allowed=ALLOWED, parent=first)
    rep = al.step({}, {})
    assert rep["changed"] == [] and rep["forward"][str(second)]["verdict"] == "cooldown"        # the more you test, the likelier one passes by luck
    import numpy as np
    import pandas as pd
    rng = np.random.default_rng(1)
    eng._signals = lambda cfg, ins, c, sid, start_ms=None: pd.DataFrame(                           # the 2.4 variant is clearly better than the current champion
        {"ts": np.arange(60) * 3_600_000 + T0, "r_net": rng.normal(0.9 if cfg.strategies.get(sid, {}).get("stop_atr") == 2.4 else 0.1, 0.6, 60)})
    later = AutoLearner(eng, db, lambda: eng.clock() + 8 * 86_400_000)
    assert later.step({}, {})["changed"] == ["trend_following"]                                  # a week on, it may change again
