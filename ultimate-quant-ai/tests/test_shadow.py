"""Shadow (virtual) outcome learning: every idea is judged after the fact on the real closed candles that follow it, costs included,
whether or not the bot took it. It records results only: no capital, no order, no limit changed."""
from __future__ import annotations

import ast
from pathlib import Path

from uqai.data.db import Database
from uqai.shadow import MIN_N, ShadowLearner, classify
from uqai.timeframes import make_frame, tf_ms
from uqai.types import Action, Decision, Direction, Signal

T0 = 1_700_000_000_000 - (1_700_000_000_000 % 900_000)       # aligned on a 15m candle
M15 = tf_ms("15m")


def sig(ts=T0, strategy="breakout", direction=Direction.LONG, entry=100.0, stop=99.0, target=102.0, tags=None) -> Signal:
    return Signal(strategy, "BTC/EUR", direction, "15m", ts, entry, entry, entry, stop, (target,), 0.7, "inv", "why", tags=tags or {})


def candles(prices: list[tuple[float, float, float, float]], start=T0 + M15):
    return make_frame([(start + i * M15, o, h, l, c, 100.0) for i, (o, h, l, c) in enumerate(prices)])


def refused(s: Signal, text: str) -> Decision:
    return Decision(s.ts, s.symbol, Action.NO_TRADE, rejects=[f"{s.strategy_id} LONG: {text}"])


def test_classify_gives_plain_categories():
    assert classify("ranking: move already EXHAUSTED: refusing to chase") == "mouvement deja avance"
    assert classify("ranking: net RR 1.20 below 1.5 after costs (0.40% round trip)") == "gain/risque trop faible apres couts"
    assert classify("adaptive mode DEFENSIVE: new entries suspended") == "mode defensif"
    assert classify("something nobody planned") == "autre"


def test_refused_idea_is_judged_after_costs_on_real_following_candles():
    db = Database(":memory:")
    sh = ShadowLearner(db)
    s = sig()
    assert sh.record(1, s, "trend_up", 0.002, refused(s, "ranking: net RR 1.2 below 1.5 after costs"))
    # next open 100, price runs to the 102 target
    fwd = candles([(100.0, 101.0, 99.8, 100.8), (100.8, 102.5, 100.5, 102.2)])
    assert sh.resolve("BTC/EUR", {"15m": fwd}, T0 + 10 * M15) == 1
    r = db.one("SELECT * FROM shadow_outcomes")
    assert r["resolved"] == 1 and r["filled"] == 1 and r["exit_reason"] == "target" and r["taken"] == 0
    assert r["category"] == "gain/risque trop faible apres couts"
    assert 1.5 < r["r_net"] < 2.0                                  # 2R minus the round-trip cost expressed in R (0.2 R)
    assert abs(r["r_net"] - (2.0 - 0.002 * 100.0 / 1.0)) < 1e-9


def test_losing_idea_is_a_loss_and_stop_wins_ties():
    db = Database(":memory:")
    sh = ShadowLearner(db)
    s = sig()
    sh.record(1, s, "range", 0.0, refused(s, "ranking: x"))
    fwd = candles([(100.0, 102.5, 98.5, 99.0)])                    # the same candle touches stop AND target: stop first
    sh.resolve("BTC/EUR", {"15m": fwd}, T0 + 5 * M15)
    assert db.one("SELECT r_net, exit_reason FROM shadow_outcomes") == {"r_net": -1.0, "exit_reason": "stop"}


def test_never_uses_candles_that_are_not_closed_yet():
    db = Database(":memory:")
    sh = ShadowLearner(db)
    s = sig()
    sh.record(1, s, "range", 0.0, refused(s, "ranking: x"))
    fwd = candles([(100.0, 103.0, 99.9, 102.8)])
    assert sh.resolve("BTC/EUR", {"15m": fwd}, T0 + M15 + 1) == 0   # that candle closes at T0 + 2*M15: not visible yet
    assert db.one("SELECT resolved FROM shadow_outcomes")["resolved"] == 0


def test_duplicates_of_the_same_idea_are_stored_once_per_candle():
    db = Database(":memory:")
    sh = ShadowLearner(db)
    a, b = sig(ts=T0 + 1000), sig(ts=T0 + 61_000)                   # same strategy / symbol / direction / candle, 60 s apart
    assert sh.record(1, a, "r", 0.0, None) is True
    assert sh.record(2, b, "r", 0.0, None) is False
    assert db.one("SELECT COUNT(*) AS n FROM shadow_outcomes")["n"] == 1
    assert sh.record(3, sig(ts=T0 + M15 + 1), "r", 0.0, None) is True   # the next candle is a new idea


def test_taken_idea_is_marked_taken_and_signal_row_receives_the_result():
    db = Database(":memory:")
    sh = ShadowLearner(db)
    s = sig()
    sid = db.execute("INSERT INTO signals(ts, strategy, symbol, direction, tf, entry, stop, targets) VALUES (?,?,?,?,?,?,?,?)", (s.ts, s.strategy_id, s.symbol, 1, "15m", 100.0, 99.0, "[102.0]"))
    d = Decision(s.ts, s.symbol, Action.LONG, strategy_id=s.strategy_id, signal=s)
    sh.record(sid, s, "r", 0.0, d)
    sh.resolve("BTC/EUR", {"15m": candles([(100.0, 102.5, 100.0, 102.0)])}, T0 + 5 * M15)
    assert db.one("SELECT taken, category FROM shadow_outcomes") == {"taken": 1, "category": "pris"}
    assert db.one("SELECT outcome_r FROM signals WHERE id=?", (sid,))["outcome_r"] == 2.0


def test_summary_draws_no_conclusion_below_the_minimum_and_never_changes_anything():
    db = Database(":memory:")
    sh = ShadowLearner(db)
    for i in range(5):
        s = sig(ts=T0 + i * M15 + 5)
        sh.record(i + 1, s, "r", 0.0, refused(s, "ranking: net RR 1.0 below 1.5 after costs"))
    sh.resolve("BTC/EUR", {"15m": candles([(100.0, 102.5, 100.0, 102.0)] * 12)}, T0 + 40 * M15)
    sm = sh.summary()
    g = sm["by_category"]["gain/risque trop faible apres couts"]
    assert g["n"] >= 1 and g["n"] < MIN_N and "pas assez" in g["verdict"]
    assert "Aucun reglage" in sm["note"]
    sh.publish(T0)
    assert db.kv_get("shadow_summary")["ideas_recorded"] == 5


def test_enough_judged_losers_are_reported_as_losing():
    db = Database(":memory:")
    sh = ShadowLearner(db)
    for i in range(MIN_N + 2):
        s = sig(ts=T0 + i * M15 + 5)
        sh.record(i + 1, s, "r", 0.003, refused(s, "ranking: costs eat 60% of the reward (limit 35%)"))
    sh.resolve("BTC/EUR", {"15m": candles([(100.0, 100.4, 98.0, 98.5)] * (MIN_N + 40))}, T0 + (MIN_N + 60) * M15)
    g = sh.summary()["by_category"]["couts trop eleves"]
    assert g["n"] >= MIN_N and g["mean_r"] < 0 and "aurait perdu" in g["verdict"]


def test_shadow_module_cannot_reach_orders_keys_or_risk():
    src = Path(__file__).resolve().parents[1] / "src" / "uqai" / "shadow.py"
    mods = {n.module for n in ast.walk(ast.parse(src.read_text())) if isinstance(n, ast.ImportFrom) and n.module}
    assert not [m for m in mods if m.split(".")[0] in {"exchanges", "execution", "security", "risk", "ops", "api"}]
