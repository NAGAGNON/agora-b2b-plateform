from __future__ import annotations

import numpy as np
import pytest

from tests.conftest import BTC, ETH
from tests.helpers import NOW, fake_frame, fake_snapshot
from tests.test_selection import GOOD, S, long_sig, ranker, snap
from uqai.adaptive import AdaptiveEngine, AdaptiveInputs
from uqai.allocator import StrategyAllocator, TradeStat
from uqai.brains import BRAINS, Consensus
from uqai.config import AdaptiveConfig, RiskLimits, ValidationConfig
from uqai.data.db import Database
from uqai.decision import DecisionContext, DecisionEngine
from uqai.risk.rules import stop_only_tightens
from uqai.types import AccountSnapshot, Action, AdaptiveMode, Direction, Mode, MovePhase, Position, Regime, RiskMode, Signal, StrategyState

H = 3_600_000


# ============================================================ stop rule
def test_stop_can_only_tighten():
    assert stop_only_tightens(1, 98.0, 99.0, 102.0)[0] and stop_only_tightens(-1, 104.0, 103.0, 100.0)[0]
    assert not stop_only_tightens(1, 98.0, 97.0, 102.0)[0]                      # widening a long's stop: refused
    assert not stop_only_tightens(-1, 104.0, 105.0, 100.0)[0]                   # widening a short's stop: refused
    assert not stop_only_tightens(1, 98.0, 103.0, 102.0)[0]                     # on the wrong side of the market
    assert stop_only_tightens(1, None, 98.0, 102.0)[0]                          # adding protection where there is none
    assert not stop_only_tightens(1, 98.0, float("nan"), 102.0)[0] and not stop_only_tightens(1, 98.0, -1.0)[0]
    assert stop_only_tightens(1, 98.0, 98.0, 102.0) == (True, "unchanged")


# ============================================================ adaptive engine
def adaptive(db=None, now=0, **kw):
    return AdaptiveEngine(AdaptiveConfig(**kw), RiskLimits(), db=db, now_ms=now)


def inp(ts, **kw):
    base = dict(n_high_quality=1, median_spread_pct=0.05, vol_pctile=0.4, avg_corr=0.5, recent_expectancy_r=0.1, recent_trades=20)
    base.update(kw)
    return AdaptiveInputs(ts=ts, **base)


def test_adaptive_boots_cautious_then_earns_normal_and_high_opportunity():
    a = adaptive()
    assert a.mode is AdaptiveMode.CONSERVATIVE
    d = a.update(inp(2 * H, n_high_quality=0))
    assert d.mode is AdaptiveMode.CONSERVATIVE and "no high-quality opportunity" in d.reasons
    d = a.update(inp(3 * H))
    assert d.mode is AdaptiveMode.NORMAL and d.changed
    assert a.update(inp(3 * H + 60_000, n_high_quality=4)).mode is AdaptiveMode.NORMAL      # dwell time: no flapping
    d = a.update(inp(5 * H, n_high_quality=4))
    assert d.mode is AdaptiveMode.HIGH_OPPORTUNITY
    assert a.update(inp(9 * H, n_high_quality=4, avg_corr=0.95)).mode is AdaptiveMode.NORMAL   # opportunities that are all one bet are not "high opportunity"


@pytest.mark.parametrize("kw,needle", [(dict(drawdown_pct=5.5), "drawdown"), (dict(daily_loss_frac=0.7), "daily loss"), (dict(consecutive_losses=4), "consecutive"),
                                       (dict(vol_pctile=0.99), "volatility"), (dict(exceptional_share=0.4), "exceptional"), (dict(data_quality=0.3), "data quality"),
                                       (dict(recent_expectancy_r=-0.4, recent_trades=12), "last 12 trades"), (dict(risk_halt=True), "HALT")])
def test_defensive_triggers_immediately_and_names_the_cause(kw, needle):
    a = adaptive(now=0)
    a.mode, a.since = AdaptiveMode.HIGH_OPPORTUNITY, 10 * H
    d = a.update(inp(10 * H + 1000, n_high_quality=5, **kw))                         # one second after the last change: no dwell needed to protect capital
    assert d.mode is AdaptiveMode.DEFENSIVE and d.changed and any(needle in r for r in d.reasons)
    assert not d.policy.allow_new_entries and d.policy.risk_scale == 0.0 and d.policy.max_positions == 0


def test_leaving_defensive_needs_dwell_and_real_calm():
    a = adaptive()
    a.update(inp(10 * H, drawdown_pct=6.0))
    assert a.mode is AdaptiveMode.DEFENSIVE
    assert a.update(inp(10 * H + 10 * 60_000)).mode is AdaptiveMode.DEFENSIVE                  # recovered, but dwell not elapsed
    assert a.update(inp(12 * H, drawdown_pct=4.5)).mode is AdaptiveMode.DEFENSIVE              # below trigger but not clearly calm (< 80 % of it)
    assert a.update(inp(13 * H, drawdown_pct=3.0)).mode is AdaptiveMode.NORMAL


def test_policies_never_loosen_quality_or_exceed_hard_caps():
    a = adaptive()
    lim = RiskLimits()
    pol = {m: a.policy(m) for m in AdaptiveMode}
    assert all(p.risk_scale <= 1.0 and p.max_positions <= lim.max_positions for p in pol.values())
    assert pol[AdaptiveMode.HIGH_OPPORTUNITY].min_score >= pol[AdaptiveMode.NORMAL].min_score          # more chances never means lower standards
    assert pol[AdaptiveMode.HIGH_OPPORTUNITY].risk_scale <= pol[AdaptiveMode.NORMAL].risk_scale
    assert pol[AdaptiveMode.CONSERVATIVE].risk_scale < pol[AdaptiveMode.NORMAL].risk_scale and pol[AdaptiveMode.CONSERVATIVE].min_score > pol[AdaptiveMode.NORMAL].min_score
    assert pol[AdaptiveMode.HIGH_OPPORTUNITY].scan_interval_s < pol[AdaptiveMode.NORMAL].scan_interval_s


def test_mode_changes_are_logged_and_state_survives_restart():
    db = Database(":memory:")
    a = adaptive(db)
    a.update(inp(3 * H))
    row = db.one("SELECT * FROM mode_changes")
    assert (row["old"], row["new"], row["kind"]) == ("CONSERVATIVE", "NORMAL", "adaptive") and "high-quality" in row["reason"] and "median_spread_pct" in row["metrics"]
    b = adaptive(db)
    assert b.mode is AdaptiveMode.NORMAL and b.since == 3 * H


# ============================================================ decision engine
def account(positions=None, certain=True, equity=300.0):
    return AccountSnapshot(NOW, equity, equity, positions or {}, {}, certain=certain, certain_reason="not reconciled" if not certain else "", peak_equity=equity)


def validated_allocator():
    a = StrategyAllocator({k: v.family for k, v in S.items()})
    for sid in ("trend_following", "mean_reversion"):
        a.add_trades([TradeStat(sid, GOOD[i % 10], i, "trend_up", "oos") for i in range(60)] + [TradeStat(sid, GOOD[i % 10], 5000 + i, "trend_up", "paper") for i in range(60)])
    a.review(1)
    return a


def engine(alloc=None, **kw):
    alloc = alloc or StrategyAllocator({k: v.family for k, v in S.items()})
    return DecisionEngine(RiskLimits(), ValidationConfig(), alloc, S, **kw), alloc


def ctx(mode=Mode.PAPER, am=AdaptiveMode.NORMAL, risk=RiskMode.NORMAL, acct=None, **kw):
    pol = AdaptiveEngine(AdaptiveConfig(), RiskLimits()).policy(am)
    return DecisionContext(NOW, mode, pol, risk, acct or account(), **kw)


def opp(sig=None, snapshot=None, alloc=None, inst=BTC):
    return ranker(alloc).rank(sig or long_sig(), snapshot or snap(), inst)


def test_paper_trading_takes_a_good_unproven_strategy_as_exploratory_with_reduced_risk():
    eng, alloc = engine()
    d = eng.decide("BTC/EUR", [opp(alloc=alloc)], None, ctx())
    assert d.action is Action.LONG and d.exploratory and "EXPLORATORY" in d.justification
    assert d.meta["risk_scale"] == pytest.approx(0.15 / 0.25) and d.signal.strategy_id == "trend_following" and d.invalidation
    assert d.mode == "PAPER" and d.cost_r > 0 and d.p_est == pytest.approx(0.35)


def test_real_money_requires_a_validated_strategy():
    eng, alloc = engine()
    d = eng.decide("BTC/EUR", [opp(alloc=alloc)], None, ctx(Mode.LIVE_SPOT))
    assert d.action is Action.NO_TRADE and any("not validated" in r for r in d.rejects)
    eng, alloc = engine(validated_allocator())
    assert alloc.state("trend_following") is StrategyState.VALIDATED
    d = eng.decide("BTC/EUR", [opp(alloc=alloc)], None, ctx(Mode.LIVE_SPOT))
    assert d.action is Action.LONG and not d.exploratory and d.expectancy_r > 0.05 and 0 < d.meta["risk_scale"] <= 1.0


def test_negative_expectancy_after_costs_is_refused_even_for_a_validated_strategy(monkeypatch):
    eng, alloc = engine(validated_allocator())
    monkeypatch.setattr(alloc, "p_win", lambda sid, regime=None: (0.10, 100))
    d = eng.decide("BTC/EUR", [opp(alloc=alloc)], None, ctx(Mode.LIVE_SPOT))
    assert d.action is Action.NO_TRADE and any("expectancy after costs" in r for r in d.rejects)


@pytest.mark.parametrize("kw,needle", [(dict(kill_switch=True), "kill switch"), (dict(risk=RiskMode.HALT), "HALT"), (dict(am=AdaptiveMode.DEFENSIVE), "DEFENSIVE"),
                                       (dict(acct=account(certain=False)), "uncertain")])
def test_hard_stops_block_entries_with_a_reason(kw, needle):
    eng, alloc = engine()
    d = eng.decide("BTC/EUR", [opp(alloc=alloc)], None, ctx(**kw))
    assert d.action is Action.NO_TRADE and any(needle in r for r in d.rejects), d.rejects


def test_no_signal_is_a_decision_too():
    eng, _ = engine()
    d = eng.decide("BTC/EUR", [], None, ctx())
    assert d.action is Action.NO_TRADE and "no strategy" in d.justification


def test_ranking_rejections_and_unusable_strategies_never_become_trades():
    eng, alloc = engine()
    bad = opp(long_sig(tp=104.5), alloc=alloc)
    d = eng.decide("BTC/EUR", [bad], None, ctx())
    assert d.action is Action.NO_TRADE and any("ranking" in r for r in d.rejects)
    alloc.force_state("trend_following", StrategyState.SUSPENDED, 1, "test")
    d = eng.decide("BTC/EUR", [opp(alloc=alloc)], None, ctx())
    assert d.action is Action.NO_TRADE and any("SUSPENDED" in r for r in d.rejects)


def test_contradictory_signals_cancel_each_other_even_if_the_short_cannot_be_executed():
    eng, alloc = engine()
    long_o = opp(long_sig(), alloc=alloc)
    short_sig = Signal("mean_reversion", "BTC/EUR", Direction.SHORT, "15m", NOW, 102.0, 102.0, 102.0, 104.25, (93.0,), 0.7, "inv", "why", tags={"max_bars": 48})
    short_o = opp(short_sig, alloc=alloc)
    short_o.score = long_o.score - 5.0
    d = eng.decide("BTC/EUR", [long_o, short_o], None, ctx())                     # spot: the short is not executable, but it is still evidence against the long
    assert d.action is Action.NO_TRADE and any("contradictory" in r for r in d.rejects)
    short_o.score = long_o.score - 40.0
    assert eng.decide("BTC/EUR", [long_o, short_o], None, ctx()).action is Action.LONG


def cons(direction, proven, dissent=True):
    return Consensus(direction, 0.5 * direction, 1, dissent, {b: 0.5 for b in BRAINS}, {b: proven for b in BRAINS}, [])


def test_brain_consensus_informs_but_proven_opposition_blocks_and_unproven_raises_the_bar():
    eng, alloc = engine()
    o = opp(alloc=alloc)
    d = eng.decide("BTC/EUR", [o], cons(-1, proven=True), ctx())
    assert d.action is Action.NO_TRADE and any("proven record" in r for r in d.rejects)
    o.score = 65.0
    d = eng.decide("BTC/EUR", [o], cons(-1, proven=False), ctx())                # unproven brains lean against: bar 60 -> 70
    assert d.action is Action.NO_TRADE and any("below 70" in r for r in d.rejects)
    o.score = 72.0
    assert eng.decide("BTC/EUR", [o], cons(-1, proven=False), ctx()).action is Action.LONG
    o.score = 58.0
    assert eng.decide("BTC/EUR", [o], Consensus(1, 0.6, 2, False, {}, {"technical": True}, []), ctx()).score == 63.0      # proven agreement: +5, which clears the bar


def test_mode_threshold_is_enforced():
    eng, alloc = engine()
    o = opp(alloc=alloc)
    o.score = 65.0
    assert eng.decide("BTC/EUR", [o], None, ctx(am=AdaptiveMode.NORMAL)).action is Action.LONG
    d = eng.decide("BTC/EUR", [o], None, ctx(am=AdaptiveMode.CONSERVATIVE))
    assert d.action is Action.NO_TRADE and any("below 70" in r for r in d.rejects)


def test_cooldown_flip_flop_and_daily_cap():
    eng, alloc = engine()
    o = opp(alloc=alloc)
    eng.register_exit("BTC/EUR", NOW - 10 * 60_000, 1, -1.0)
    d = eng.decide("BTC/EUR", [o], None, ctx())
    assert d.action is Action.NO_TRADE and any("cooldown after a losing exit" in r for r in d.rejects)
    eng.register_exit("BTC/EUR", NOW - 2 * H, 1, -1.0)
    assert eng.decide("BTC/EUR", [o], None, ctx()).action is Action.LONG                  # cooldown over
    eng.register_exit("BTC/EUR", NOW - 20 * 60_000, -1, 1.0)                               # a SHORT just closed in profit; we now want to go long
    o.score = 66.0
    d = eng.decide("BTC/EUR", [o], None, ctx())
    assert d.action is Action.NO_TRADE and any("flip-flop" in r for r in d.rejects)
    eng.last_exit.clear()
    for _ in range(3):
        eng.register_entry("BTC/EUR", NOW)
    assert any("entries on BTC/EUR today" in r for r in eng.decide("BTC/EUR", [o], None, ctx()).rejects)
    restored, _ = engine()
    restored.load_state(eng.state())
    assert restored.entries == eng.entries and restored.last_exit == eng.last_exit


def test_existing_position_is_held_or_closed_never_pyramided():
    eng, alloc = engine()
    held = account({"BTC/EUR": Position("BTC/EUR", 0.002, 100.0, NOW - H, stop=98.0)})
    o = opp(alloc=alloc)
    assert eng.decide("BTC/EUR", [o], None, ctx(acct=held)).action is Action.HOLD
    short_sig = Signal("mean_reversion", "BTC/EUR", Direction.SHORT, "15m", NOW, 102.0, 102.0, 102.0, 104.25, (93.0,), 0.8, "inv", "why", tags={"max_bars": 48})
    s_o = opp(short_sig, snapshot=snap(regime=Regime.RANGE, phase=MovePhase.NONE), alloc=alloc)       # mean reversion is only allowed in a range
    s_o.score = 85.0
    d = eng.decide("BTC/EUR", [s_o], None, ctx(acct=held))
    assert d.action is Action.CLOSE and "opposing" in d.justification


def test_cycle_respects_slots_and_does_not_double_a_correlated_bet():
    eng, alloc = engine()
    sig_eth = long_sig()
    sig_eth.symbol = "ETH/EUR"
    sig_sol = long_sig()
    sig_sol.symbol = "SOL/EUR"
    a, b, c = opp(long_sig(conf=0.9), alloc=alloc), opp(sig_eth, alloc=alloc, inst=ETH), opp(sig_sol, alloc=alloc)
    a.score, b.score, c.score = 80.0, 75.0, 70.0
    out = eng.decide_cycle([a, b, c], {}, ctx(am=AdaptiveMode.HIGH_OPPORTUNITY, corr={("BTC/EUR", "ETH/EUR"): 0.9}))
    by = {x.symbol: x for x in out}
    assert by["BTC/EUR"].action is Action.LONG and by["SOL/EUR"].action is Action.LONG
    assert by["ETH/EUR"].action is Action.NO_TRADE and any("same bet twice" in r for r in by["ETH/EUR"].rejects)
    out = eng.decide_cycle([a, b, c], {}, ctx(am=AdaptiveMode.NORMAL))               # NORMAL allows 2 positions
    assert sum(x.action is Action.LONG for x in out) == 2
    assert [x for x in out if x.action is Action.NO_TRADE][0].symbol == "SOL/EUR" and "outranked" in [x for x in out if x.action is Action.NO_TRADE][0].rejects[-1]
    full = account({"X/EUR": Position("X/EUR", 1, 1.0), "Y/EUR": Position("Y/EUR", 1, 1.0)})
    assert all(x.action is not Action.LONG for x in eng.decide_cycle([a], {}, ctx(acct=full)))


# ============================================================ managing open positions
def msnap(price, phase=MovePhase.NONE, pdir=0, **last):
    s = fake_snapshot({"15m": fake_frame("15m", last=dict(close=price, **last)), "1h": fake_frame("1h")}, macro=0.5)
    s.phase, s.phase_direction = phase, pdir
    return s


def pos(**kw):
    base = dict(symbol="BTC/EUR", qty=0.01, avg_price=100.0, opened_ts=NOW - H, stop=98.0, targets=(104.0, 108.0), strategy_id="", initial_stop=98.0)
    base.update(kw)
    return Position(**base)


def test_manage_takes_partial_profit_and_never_loosens_the_stop():
    eng, _ = engine()
    d = eng.manage(pos(), msnap(104.2), ctx())
    assert d.action is Action.REDUCE and d.meta["fraction"] == 0.5 and d.meta["new_targets"] == (108.0,) and d.meta["new_stop"] >= 100.0
    assert eng.manage(pos(targets=(104.0,)), msnap(104.2), ctx()).action is Action.CLOSE
    d = eng.manage(pos(), msnap(102.5), ctx())                                    # +1.25R: stop to breakeven
    assert d.action is Action.HOLD and d.meta["new_stop"] == pytest.approx(100.1)
    assert eng.manage(pos(), msnap(101.0), ctx()).meta.get("new_stop") is None    # only +0.5R: nothing to do
    d = eng.manage(pos(stop=103.0, targets=(120.0,)), msnap(106.0), ctx())        # trail would be 104.5 (price - 1.5 ATR): tighter than 103 -> allowed
    assert d.meta["new_stop"] == pytest.approx(104.5)
    d = eng.manage(pos(stop=105.5, targets=(120.0,)), msnap(106.0), ctx())        # trail 104.5 would LOOSEN a 105.5 stop -> ignored
    assert d.action is Action.HOLD and "new_stop" not in d.meta


def test_manage_short_positions_mirror_long_ones():
    eng, _ = engine()
    p = pos(qty=-0.01, avg_price=100.0, stop=102.0, initial_stop=102.0, targets=(96.0, 92.0))
    assert eng.manage(p, msnap(95.8), ctx()).action is Action.REDUCE
    assert eng.manage(p, msnap(97.5), ctx()).meta["new_stop"] == pytest.approx(99.9)
    assert eng.manage(p, msnap(102.1), ctx()).action is Action.CLOSE


def test_manage_exits_safely():
    eng, _ = engine()
    assert "breached" in eng.manage(pos(), msnap(97.9), ctx()).justification
    assert eng.manage(pos(), msnap(101.0), ctx(flatten=True)).action is Action.CLOSE
    old = pos(strategy_id="trend_following", opened_ts=NOW - 120 * 900_000)
    d = eng.manage(old, msnap(100.5), ctx())
    assert d.action is Action.CLOSE and ("time stop" in d.justification or "invalidation" in d.justification)
    d = eng.manage(pos(), msnap(102.5, phase=MovePhase.EXHAUSTED, pdir=1), ctx())
    assert d.action is Action.CLOSE and "exhausted" in d.justification
    assert eng.manage(pos(), msnap(101.0), ctx()).justification == "hold: thesis intact"


def test_manage_defensive_mode_locks_in_small_profits():
    eng, _ = engine()
    d = eng.manage(pos(), msnap(101.3), ctx(am=AdaptiveMode.DEFENSIVE))           # +0.65R in DEFENSIVE: stop to breakeven
    assert d.meta["new_stop"] == pytest.approx(100.1)
    assert "new_stop" not in eng.manage(pos(), msnap(101.3), ctx()).meta
