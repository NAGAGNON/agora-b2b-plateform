"""Outcome barrier, brain arena and opportunity ranking."""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from tests.conftest import BTC, ETH
from tests.helpers import NOW, fake_frame, fake_snapshot
from uqai.allocator import StrategyAllocator, TradeStat
from uqai.brains import BRAINS, MIN_BRAIN_N, BrainArena, BrainView, brain_views
from uqai.config import CostConfig, RiskLimits
from uqai.data.db import Database
from uqai.outcomes import triple_barrier
from uqai.ranking import WEIGHTS, OpportunityRanker
from uqai.strategies.library import build_strategies
from uqai.types import Direction, MovePhase, Position, Regime, Signal, StrategyState


def candles(rows, tf_s=900, start=NOW):
    idx = pd.to_datetime(start + tf_s * 1000 * np.arange(len(rows)), unit="ms", utc=True)
    return pd.DataFrame(rows, columns=["open", "high", "low", "close"], index=idx).assign(volume=1.0)


# ============================================================ triple barrier
def test_market_long_hits_target_and_pays_costs():
    f = candles([(100, 101, 99, 100.5), (100.5, 104.5, 100, 104)])
    o = triple_barrier(f, 1, 100, 98, 104, 10, 0.01)
    assert (o.reason, o.bars, o.filled) == ("target", 2, True) and o.r_net == pytest.approx(2.0 - 0.5)
    assert o.mfe_r == pytest.approx(2.25) and o.mae_r == pytest.approx(-0.5)


def test_stop_beats_target_inside_one_candle_and_gaps_are_worse_than_minus_one():
    tie = candles([(100, 105, 97, 101)])
    assert triple_barrier(tie, 1, 100, 98, 104, 10, 0.0).r_net == pytest.approx(-1.0)
    gap = candles([(100, 100.5, 99.5, 100), (96, 97, 95, 96.5)])
    o = triple_barrier(gap, 1, 100, 98, 104, 10, 0.01)
    assert o.reason == "stop" and o.exit_px == 96 and o.r_net == pytest.approx(-2.0 - 0.5)


def test_time_barrier_and_pending():
    flat = candles([(100, 100.4, 99.6, 100.2)] * 3)
    assert not triple_barrier(flat, 1, 100, 98, 104, 5, 0.0).resolved                    # still inside the horizon
    o = triple_barrier(flat, 1, 100, 98, 104, 3, 0.0)
    assert (o.resolved, o.reason, o.bars) == (True, "time", 3) and o.r_net == pytest.approx(0.1)
    assert triple_barrier(flat, 1, 100, 98, 104, 5, 0.0, final=True).reason == "time"
    assert not triple_barrier(flat.iloc[0:0], 1, 100, 98, 104, 5, 0.0).resolved


def test_short_is_the_mirror_image():
    f = candles([(100, 101, 99, 99.5), (99.5, 100, 95.5, 96)])
    o = triple_barrier(f, -1, 100, 102, 96, 10, 0.0)
    assert o.reason == "target" and o.r_net == pytest.approx(2.0)
    up = candles([(100, 102.5, 99.8, 102)])
    assert triple_barrier(up, -1, 100, 102, 96, 10, 0.0).r_net == pytest.approx(-1.0)


def test_limit_entry_needs_a_trade_through_and_ignores_same_bar_target():
    nofill = candles([(101, 102, 99.6, 101)] * 4)
    o = triple_barrier(nofill, 1, 99.0, 97, 103, 10, 0.0, limit=True)
    assert (o.resolved, o.filled, o.reason) == (True, False, "no_fill")
    assert not triple_barrier(nofill.iloc[:2], 1, 99.0, 97, 103, 10, 0.0, limit=True).resolved
    fill_bar = candles([(100, 104, 98.9, 103), (103, 103.2, 102.5, 103)])                  # bar 0 fills AND prints the target high
    o = triple_barrier(fill_bar, 1, 99.0, 97, 103, 10, 0.0, limit=True)
    assert o.reason != "target" or o.bars > 1                                              # target on the fill bar is not credited


def test_entry_already_beyond_stop_is_skipped_not_booked():
    f = candles([(97, 98, 96, 97)])
    o = triple_barrier(f, 1, 100, 98, 104, 5, 0.0)
    assert (o.resolved, o.filled, o.reason) == (True, False, "gap_skip")


# ============================================================ brains
S = build_strategies()


def sig(sid, d=1, conf=0.6, brain="technical", entry=100.0, stop=98.0, tp=106.0, tf="15m", limit=False):
    return Signal(sid, "BTC/EUR", Direction(d), tf, NOW, entry, entry, entry, stop if d > 0 else 2 * entry - stop, (tp if d > 0 else 2 * entry - tp,), conf, "inv", "why",
                  brain=brain, tags={"max_bars": 6}, prefers_limit=limit)


def test_brain_view_counts_one_vote_per_information_family():
    views = brain_views([sig("trend_following", conf=0.6), sig("trend_pullback", conf=0.7), sig("momentum", conf=0.5)], S)
    t = views["technical"]
    assert t.direction == 1 and t.strength == pytest.approx(0.7)             # same family: strongest one, not 0.6+0.7+0.5
    mixed = brain_views([sig("trend_following", conf=0.7), sig("mean_reversion", d=-1, conf=0.6)], S)["technical"]
    assert mixed.direction == 1 and mixed.strength == pytest.approx(0.1 / np.sqrt(2)) or mixed.direction == 0
    tie = brain_views([sig("trend_following", conf=0.6), sig("mean_reversion", d=-1, conf=0.55)], S)["technical"]
    assert tie.direction == 0 and tie.strength == 0                          # contradiction: no opinion
    assert set(views) == set(BRAINS)


def make_view(brain="technical", d=1, strength=0.8, sid="trend_following", **kw):
    return BrainView(brain, d, strength, [sig(sid, d, brain=brain, **kw)])


def test_arena_records_resolves_and_scores_shadow_calls():
    arena = BrainArena()
    assert arena.record(NOW, "BTC/EUR", make_view(), "trend_up", cost_frac=0.0)
    assert not arena.record(NOW, "BTC/EUR", BrainView("momentum"), "trend_up", 0.0)       # no opinion -> nothing stored
    arena.record(NOW, "BTC/EUR", make_view(), "trend_up", 0.0)                           # idempotent
    assert arena.db.one("SELECT COUNT(*) n FROM arena_calls")["n"] == 1
    fwd = candles([(100, 101, 99.5, 100.5), (100.5, 106.5, 100, 106)], start=NOW)         # decision at NOW, next candles open at NOW
    assert arena.resolve("BTC/EUR", {"15m": fwd}, now_ms=NOW + 900_000) == 0              # only the first candle is closed yet: still open
    assert arena.resolve("BTC/EUR", {"15m": fwd}, now_ms=NOW + 2 * 900_000) == 1
    assert arena.results("technical") == [pytest.approx(3.0)] and arena.results("technical", "range") == []
    assert arena.stats("technical").n == 1


def test_resolution_never_uses_candles_that_have_not_closed():
    arena = BrainArena()
    arena.record(NOW, "BTC/EUR", make_view(), "trend_up", 0.0)
    fwd = candles([(100, 100.5, 99.5, 100), (100, 107, 95, 100)], start=NOW)              # second candle (not closed at now) holds both barriers
    arena.resolve("BTC/EUR", {"15m": fwd}, now_ms=NOW + 900_000 + 10)
    assert arena.db.one("SELECT resolved FROM arena_calls")["resolved"] == 0


def seed(arena, brain, regime, rs, ts0=0):
    for i, r in enumerate(rs):
        arena.db.execute("INSERT INTO arena_calls(ts,symbol,brain,direction,strength,regime,tf,horizon_bars,entry_px,stop_px,target_px,cost_frac,r_net,resolved)"
                         " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1)", (ts0 + i, "BTC/EUR", brain, 1, 0.5, regime, "15m", 6, 100, 98, 104, 0.0, r))


GOOD = [2.0, -1.0, -1.0, 2.0, -1.0, 1.0, -0.5, 2.0, -1.0, 1.0]
BAD = [-1.0, -1.0, 1.0, -1.0, -1.0, 2.0, -1.0, -1.0, -0.5, -1.0]


def test_weights_stay_neutral_until_evidence_then_follow_regime_results():
    a = BrainArena()
    w, ev = a.weights("range")
    assert set(w.values()) == {0.25} and not any(ev.values())
    seed(a, "technical", "range", GOOD * 5)
    seed(a, "momentum", "range", BAD * 5, ts0=1000)
    seed(a, "orderflow", "range", GOOD[:5])                                 # too few calls to trust
    w, ev = a.weights("range")
    assert w["technical"] > 0.25 and ev["technical"] and w["momentum"] == 0.0 and not ev["momentum"]
    assert w["orderflow"] == 0.25 and not ev["orderflow"]
    assert a.best_brain("range") == "technical" and a.leaderboard("range")[0]["brain"] == "technical"
    assert len(GOOD * 5) >= MIN_BRAIN_N


def test_regime_specific_record_overrides_the_global_one_only_with_enough_calls():
    a = BrainArena()
    seed(a, "technical", "trend_up", GOOD * 8)
    seed(a, "technical", "range", BAD * 3, ts0=5000)                        # 30 bad calls in 'range'
    assert a.weights("range")[0]["technical"] < a.weights("trend_up")[0]["technical"]
    seed(a, "quant", "trend_up", GOOD * 8)
    seed(a, "quant", "range", BAD, ts0=5000)                                # only 10 in 'range': global record still rules
    assert a.weights("range")[0]["quant"] == a.weights("trend_up")[0]["quant"]


def test_correlated_brains_merge_and_do_not_count_as_two_confirmations():
    a = BrainArena()
    pat = {"technical": [1, -1] * 10, "momentum": [1, -1] * 10, "orderflow": [1, 1, -1, -1] * 5, "quant": [1, -1, -1, 1] * 5}
    for b, ds in pat.items():
        for i, d in enumerate(ds):
            a.db.execute("INSERT INTO arena_calls(ts,symbol,brain,direction,strength,regime,tf,horizon_bars,entry_px,stop_px,target_px,cost_frac,resolved)"
                         " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0)", (i * 900_000, "BTC/EUR", b, d, 0.5, "range", "15m", 6, 100, 98, 104, 0.0))
    cl = a.clusters()
    assert {"technical", "momentum"} in cl and len(cl) == 3
    views = {b: make_view(b, 1, 0.8) for b in BRAINS}
    c = a.consensus(views, "range")
    assert c.direction == 1 and c.independent_agree == 3 and not c.dissent
    fresh = BrainArena().consensus(views, "range")
    assert fresh.independent_agree == 4 and not fresh.informative                 # no proven record: informs, never authorises


def test_consensus_flags_dissent_and_informative_needs_a_proven_brain():
    a = BrainArena()
    seed(a, "technical", "range", GOOD * 5)
    views = {"technical": make_view("technical", 1, 0.9), "momentum": make_view("momentum", -1, 0.8, sid="momentum"), "orderflow": BrainView("orderflow"), "quant": BrainView("quant")}
    c = a.consensus(views, "range")
    assert c.dissent and c.direction == 1 and c.informative and c.evidence["technical"]
    assert a.consensus({b: BrainView(b) for b in BRAINS}, "range").direction == 0


# ============================================================ ranking
def long_sig(tp=111.0, conf=0.7, limit=False, sid="trend_following"):
    return Signal(sid, "BTC/EUR", Direction.LONG, "15m", NOW, 102.0, 102.0, 102.0, 99.75, (tp,), conf, "inv", "why", features_used=frozenset({"ema", "swing", "structure"}),
                  tags={"max_bars": 48}, prefers_limit=limit)


def snap(phase=MovePhase.CONFIRMATION, regime=Regime.TREND_UP, spread=0.05, dq_ok=True, news=False, macro=0.8):
    f15 = fake_frame("15m", last=dict(rvol=1.8, close=102.0))
    s = fake_snapshot({"15m": f15, "1h": fake_frame("1h")}, macro=macro, signal=0.7, micro=0.5, regime=regime)
    s.phase, s.phase_direction, s.spread_pct, s.news_blocked = phase, 1, spread, news
    if not dq_ok:
        s.dq.fail("stale 15m candles")
    return s


def ranker(allocator=None):
    return OpportunityRanker(RiskLimits(), CostConfig(), S, allocator)


def test_weights_are_a_partition_of_one():
    assert sum(WEIGHTS.values()) == pytest.approx(1.0)


def test_good_opportunity_is_accepted_with_bounded_explainable_score():
    o = ranker().rank(long_sig(), snap(), BTC)
    assert o.accepted and 0 < o.score <= 100 and all(0 <= v <= 1 for v in o.components.values())
    assert o.net_rr > 1.5 and o.cost_to_reward < 0.35 and "net RR" in o.explain()


def test_costs_reject_trades_that_cannot_pay_for_themselves():
    o = ranker().rank(long_sig(tp=106.5), snap(), BTC)                          # a plain 2R target on 1% round-trip costs
    assert not o.accepted and any("net RR" in r for r in o.rejects) and not any("costs eat" in r for r in o.rejects)   # cost is 23 % of reward: RR gate only
    tiny = ranker().rank(long_sig(tp=104.5), snap(), BTC)                       # reward 2.5 vs 1.03 of costs: 41 % of the reward
    assert any("costs eat" in r for r in tiny.rejects) and any("net RR" in r for r in tiny.rejects)
    cheaper = ranker().rank(long_sig(tp=106.5, limit=True), snap(), BTC)       # passive entry saves spread+slippage+taker fee
    assert cheaper.net_rr > o.net_rr and cheaper.cost.total < o.cost.total


@pytest.mark.parametrize("kw,needle", [(dict(dq_ok=False), "data quality"), (dict(news=True), "blackout"), (dict(spread=0.6), "spread"),
                                       (dict(phase=MovePhase.EXHAUSTED), "chase"), (dict(phase=MovePhase.ADVANCED), "chase"),
                                       (dict(regime=Regime.DISORDERLY), "no new entries")])
def test_each_hard_reject_names_its_reason(kw, needle):
    o = ranker().rank(long_sig(), snap(**kw), BTC)
    assert not o.accepted and any(needle in r for r in o.rejects), o.rejects


def test_fading_an_exhausted_move_is_not_chasing():
    s = snap(phase=MovePhase.EXHAUSTED)
    s.phase_direction = -1                                                        # the over-extended move was DOWN; we are buying the dip
    o = ranker().rank(long_sig(sid="mean_reversion"), s, BTC)
    assert not any("chase" in r for r in o.rejects) and o.components["momentum"] > 0.8


def test_correlated_same_direction_position_penalises_but_hedge_does_not():
    base = ranker().rank(long_sig(), snap(), BTC).score
    held = {"ETH/EUR": Position("ETH/EUR", 0.1, 3000.0)}
    corr = {("BTC/EUR", "ETH/EUR"): 0.9}
    pen = ranker().rank(long_sig(), snap(), BTC, held, corr)
    assert pen.penalty == pytest.approx(13.5) and pen.score == pytest.approx(base - 13.5)
    hedge = ranker().rank(long_sig(), snap(), BTC, {"ETH/EUR": Position("ETH/EUR", -0.1, 3000.0)}, corr)
    assert hedge.penalty == 0.0
    assert ranker().rank(long_sig(), snap(), BTC, held, {("BTC/EUR", "ETH/EUR"): 0.3}).penalty == 0.0


def test_reliability_reflects_the_track_record_not_the_hope():
    a = StrategyAllocator({k: v.family for k, v in S.items()})
    r0 = ranker(a).rank(long_sig(), snap(), BTC)
    assert r0.components["reliability"] == 0.3 and "probation" in r0.reliability_note
    a.add_trades([TradeStat("trend_following", GOOD[i % 10], i, "trend_up", "oos") for i in range(60)] + [TradeStat("trend_following", GOOD[i % 10], 5000 + i, "trend_up", "paper") for i in range(60)])
    a.review(1)
    assert a.state("trend_following") is StrategyState.VALIDATED
    r1 = ranker(a).rank(long_sig(), snap(), BTC)
    assert r1.components["reliability"] > 0.8 and r1.score > r0.score
    a.force_state("trend_following", StrategyState.SUSPENDED, 2, "test")
    assert ranker(a).rank(long_sig(), snap(), BTC).components["reliability"] == 0.0


def test_rank_all_puts_accepted_first_and_sorts_by_score():
    items = [(long_sig(tp=106.5), snap(), BTC), (long_sig(conf=0.5), snap(), BTC), (long_sig(conf=0.9), snap(), BTC)]
    out = ranker().rank_all(items)
    assert [o.accepted for o in out] == [True, True, False] and out[0].score >= out[1].score
    assert out[0].signal.confidence == 0.9
