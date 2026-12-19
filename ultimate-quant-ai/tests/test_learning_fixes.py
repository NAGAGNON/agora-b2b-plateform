"""The three defects found in the audit of the learning loop, and their corrections.

A. the review never saw the candles after an exit, so "stop too tight" / "premature exit" were always unknown;
C. a hypothesis without enough evidence stayed first in the queue forever: the first three monopolised every cycle;
D. a rejected hypothesis came back at the next cycle, successive changes compounded, and nothing corrected for the number of tests.

Every test below states a behaviour; the `audit_scenario` tests replay, on the corrected code, the three demonstrations of the audit.
"""
from __future__ import annotations

import dataclasses
import json

import numpy as np
from tests.learning_fakes import ideas, start_of
import pandas as pd
import pytest

from tests.test_learning import T0, M, dec, fake_signals, one_hyp, seeded_engine, trade
from tests.test_runtime import bot, data   # noqa: F401  (fixtures: a real paper Runtime fed by replayed candles)
from uqai.config import Config
from uqai.data.db import Database
from uqai.data.memory import CandleMemory
from uqai.journal import Journal
from uqai.learning import ledger as L
from uqai.learning.auto import MIN_TRADES_TO_JUDGE, MIN_VALIDATION_IDEAS, ROLLBACK_BELOW_R, AutoLearner
from uqai.learning.engine import LearningEngine, _boot_diff
from uqai.learning.ledger import fingerprint, steps_from_default
from uqai.learning.review import review_trade
from uqai.timeframes import make_frame
from uqai.types import Action, Decision

TF = 15 * M                                   # 15-minute candles; T0 is aligned on one
HOUR, DAY = 3_600_000, 86_400_000
EXIT = T0 + 30 * M                            # the exit of `trade()` in tests.test_learning


def bars(start_ms, n, highs=None, lows=None, price=100.0, step=TF):
    rows = [(start_ms + i * step, price, (highs[i] if highs is not None else price + 0.1), (lows[i] if lows is not None else price - 0.1), price, 1.0) for i in range(n)]
    return make_frame(rows)


# ================================================================================================ A. candles after the exit
def test_a_stop_that_was_too_tight_is_detected_from_the_candles_after_the_exit():
    t = trade()                                                   # long, stopped at 98 (risk 2.0 per unit); the plan's reward was 2R
    post = bars(EXIT, 48, highs=[104.5] + [100.1] * 47)           # price then went to 104.5: 3.25R beyond the exit, more than reward + 1R
    rv = review_trade(t, dec(), post)
    assert "stop_too_tight" in rv.errors and "stop_too_tight" not in rv.unknown


def test_a_premature_exit_is_detected_from_the_candles_after_the_exit():
    t = trade(exit_reason="time", r_mult=0.1, pnl=0.2, mfe=1.0, exit_px=98.0)
    rv = review_trade(t, dec(), bars(EXIT, 48, highs=[101.5] + [100.1] * 47))          # 1.75R further on, not a target exit
    assert "premature_exit" in rv.errors


def test_a_complete_window_that_shows_nothing_clears_the_trade_instead_of_leaving_it_unknown():
    rv = review_trade(trade(), dec(), bars(EXIT, 48))
    assert "stop_too_tight" not in rv.errors and rv.unknown == []


def test_a_short_window_can_confirm_an_error_but_never_clear_a_trade():
    short_quiet = review_trade(trade(), dec(), bars(EXIT, 10))
    assert "stop_too_tight" not in short_quiet.errors and "stop_too_tight" in short_quiet.unknown          # 10 of 48 candles: cannot say "no error"
    short_hit = review_trade(trade(), dec(), bars(EXIT, 10, highs=[104.5] * 10))
    assert "stop_too_tight" in short_hit.errors and "stop_too_tight" not in short_hit.unknown               # the best price can only grow with more candles


def test_no_data_at_all_stays_unknown_and_never_becomes_an_error():
    for post in (None, bars(EXIT, 0)):
        rv = review_trade(trade(), dec(), post)
        assert set(rv.unknown) == {"stop_too_tight", "premature_exit"} and not {"stop_too_tight", "premature_exit"} & set(rv.errors)


def test_candles_that_opened_before_the_exit_are_never_used():
    pre = bars(EXIT - 5 * TF, 5, highs=[130.0] * 5)                       # a spike the position had already lived through
    rv = review_trade(trade(), dec(), pd.concat([pre, bars(EXIT, 48)]))
    assert "stop_too_tight" not in rv.errors and rv.unknown == []
    only_past = review_trade(trade(), dec(), pre)                          # nothing is left after the exit: unknown, not a verdict from the past
    assert set(only_past.unknown) == {"stop_too_tight", "premature_exit"} and "stop_too_tight" not in only_past.errors
    shuffled = review_trade(trade(), dec(), pd.concat([bars(EXIT, 48, highs=[104.5] + [100.1] * 47), pre]))      # order of the rows does not matter
    assert "stop_too_tight" in shuffled.errors


def test_the_decision_is_judged_without_the_future():
    t = trade()
    blind = review_trade(t, dec(), None)
    informed = review_trade(t, dec(), bars(EXIT, 48, highs=[200.0] * 48))        # a future that changes the exit verdict ...
    assert (blind.process_score, blind.checks, blind.quadrant) == (informed.process_score, informed.checks, informed.quadrant)       # ... never the verdict on the decision


# ---------------------------------------------------------------------------------------------- the memory side: strict timestamps
def _memory(tf="15m", first=EXIT - 4 * TF, n=80, venue="kraken"):
    db = Database(":memory:")
    mem = CandleMemory(db, venue)
    step = {"15m": TF, "1h": 4 * TF, "4h": 16 * TF}[tf]
    mem.store.save(venue, "BTC/EUR", tf, bars(first, n, step=step))
    return db, mem


def test_candles_after_returns_only_closed_candles_from_the_exit_on():
    _, mem = _memory()
    mid_bar = EXIT + 7 * M                                                # exit in the middle of a candle: that candle (opened before) is not evidence
    got = mem.after("BTC/EUR", "15m", mid_bar, 48, now_ms=EXIT + 10 * TF)
    first_open = int(got.index[0].timestamp() * 1000)
    assert first_open >= mid_bar and first_open == EXIT + TF
    last_open = int(got.index[-1].timestamp() * 1000)
    assert last_open + TF <= EXIT + 10 * TF                                # no candle that is still forming at `now`
    assert len(mem.after("BTC/EUR", "15m", EXIT, 5, now_ms=EXIT + 60 * TF)) == 5          # never more than asked


def test_candles_after_says_none_when_it_cannot_cover_the_moment():
    _, mem = _memory(first=EXIT + 20 * TF)                                  # the memory starts long after the exit
    assert mem.after("BTC/EUR", "15m", EXIT, 48, now_ms=EXIT + 99 * TF) is None
    _, mem = _memory()
    assert mem.after("BTC/EUR", "1m", EXIT, 48, EXIT + 99 * TF) is None     # a timeframe that is not kept
    assert mem.after("DOGE/EUR", "15m", EXIT, 48, EXIT + 99 * TF) is None   # a symbol never recorded
    assert len(mem.after("BTC/EUR", "15m", EXIT, 48, now_ms=EXIT + 1)) == 0  # covered but nothing has elapsed yet: empty, not None


def test_candles_after_never_mixes_in_another_venue():
    db, mem = _memory(venue="kraken")
    mem.store.save("coinbase", "BTC/EUR", "15m", bars(EXIT, 60, highs=[500.0] * 60))
    got = mem.after("BTC/EUR", "15m", EXIT, 48, EXIT + 99 * TF)
    assert float(got["high"].max()) < 101


# ---------------------------------------------------------------------------------------------- the engine side: wait for the window
def seed(db, n=6, tf="15m", first_exit=EXIT, spacing=2 * HOUR, reason="stop"):
    j = Journal(db)
    for i in range(n):
        ex = first_exit + i * spacing
        en = ex - 30 * M
        j.decision(Decision(ts=en - M, symbol="BTC/EUR", action=Action.LONG, strategy_id="trend_following", expectancy_r=0.3, cost_r=0.2, meta={"reward_r": 2.0}))
        db.execute("INSERT INTO trades(symbol,strategy,side,entry_ts,exit_ts,entry_px,exit_px,qty,pnl,fees,r_mult,risk_amt,regime,mode,exploratory,mae,mfe,exit_reason,signal_ts,tf,meta)"
                   " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                   ("BTC/EUR", "trend_following", "buy", en, ex, 100, 98, 1, -2.2, 0.2, -1.1, 2.0, "trend_up", "PAPER", 0, -1.0, 0.6, reason, en, tf, "{}"))


def engine(db, now):
    return LearningEngine(db, Config(), clock=lambda: now[0])


def test_a_trade_is_reviewed_only_once_the_window_after_its_exit_is_complete(tmp_path):
    db = Database(tmp_path / "t.db")
    seed(db, n=1)
    mem = CandleMemory(db, "kraken")
    mem.store.save("kraken", "BTC/EUR", "15m", bars(EXIT - 2 * TF, 200, highs=[104.5] * 200))
    now = [EXIT + 10 * TF]
    fetch = lambda s, tf, frm, n: mem.after(s, tf, frm, n, now[0])             # noqa: E731
    eng = engine(db, now)
    assert eng.review_new_trades(post_fetch=fetch) == []                       # 10 of 48 candles: wait
    assert db.kv_get("learning.pending_reviews") == [1] and db.query("SELECT * FROM errors_log") == []
    restarted = engine(db, now)                                                # a restart loses nothing
    assert restarted.review_new_trades(post_fetch=fetch) == []
    now[0] = EXIT + 48 * TF
    out = restarted.review_new_trades(post_fetch=fetch)
    assert len(out) == 1 and "stop_too_tight" in out[0].errors
    assert db.kv_get("learning.pending_reviews") == [] and restarted.review_new_trades(post_fetch=fetch) == []        # once, and only once
    assert [r["kind"] for r in db.query("SELECT kind FROM errors_log")].count("stop_too_tight") == 1


def test_a_trade_still_waiting_does_not_hold_back_the_trades_that_can_be_reviewed(tmp_path):
    db = Database(tmp_path / "t.db")
    seed(db, n=1, tf="4h", first_exit=EXIT + 40 * HOUR)                         # id 1: a slow trade whose window needs about 8 days
    seed(db, n=1, tf="15m", first_exit=EXIT)                                    # id 2: a fast one, window complete long ago
    mem = CandleMemory(db, "kraken")
    mem.store.save("kraken", "BTC/EUR", "15m", bars(EXIT - 2 * TF, 400))
    mem.store.save("kraken", "BTC/EUR", "4h", bars(EXIT + 36 * HOUR, 6, step=16 * TF))
    now = [EXIT + 50 * HOUR]
    eng = engine(db, now)
    out = eng.review_new_trades(post_fetch=lambda s, tf, frm, n: mem.after(s, tf, frm, n, now[0]))
    assert [r.trade_id for r in out] == [2] and db.kv_get("learning.pending_reviews") == [1]


def test_when_no_candles_can_ever_be_had_the_trade_is_reviewed_at_once_with_unknown_tags():
    db, eng = seeded_engine()
    out = eng.review_new_trades(post_fetch=lambda s, tf, frm, n: None)
    assert len(out) == 20 and all({"stop_too_tight", "premature_exit"} <= set(r.unknown) for r in out) and eng.db.kv_get("learning.pending_reviews") == []


def test_a_review_without_a_candle_source_behaves_as_before():
    db, eng = seeded_engine()
    assert len(eng.review_new_trades()) == 20 and eng.review_new_trades() == []


def test_stop_too_tight_now_reaches_a_hypothesis_from_real_trades(tmp_path):
    db = Database(tmp_path / "t.db")
    seed(db, n=6)
    mem = CandleMemory(db, "kraken")
    mem.store.save("kraken", "BTC/EUR", "15m", bars(EXIT - 2 * TF, 600, highs=[110.0] * 600))
    now = [EXIT + 2 * DAY]
    eng = engine(db, now)
    assert len(eng.review_new_trades(post_fetch=lambda s, tf, frm, n: mem.after(s, tf, frm, n, now[0]))) == 6
    assert eng.recurring_errors()[0]["kind"] == "stop_too_tight"
    hid = eng.propose()[0]
    assert json.loads(db.one("SELECT change FROM hypotheses WHERE id=?", (hid,))["change"]) == {"stop_atr": 1.88}         # 1.5 x 1.25, rounded


async def test_the_running_robot_reads_the_candles_after_an_exit_from_its_own_memory(bot):
    rt = bot.rt
    rt.learning = LearningEngine(bot.db, bot.cfg, clock=lambda: bot.rd.now)
    seen = {}
    real = rt.learning.review_new_trades
    rt.learning.review_new_trades = lambda **kw: (seen.update(kw), real(**kw))[1]
    rt._last_learning = 0
    await rt._periodic(bot.rd.now)
    assert seen.get("post_fetch") == rt._post_fetch                              # the hourly review is given the memory-backed reader
    rt.memory.store.save(rt.memory.exchange, "BTC/EUR", "15m", bars(EXIT - 2 * TF, 100))
    assert len(rt._post_fetch("BTC/EUR", "15m", EXIT, 5)) in range(0, 6)
    assert rt._post_fetch("NOPE/EUR", "15m", EXIT, 5) is None
    rt.memory = None
    assert rt._post_fetch("BTC/EUR", "15m", EXIT, 5) is None                    # memory switched off: unknown, as before


# ================================================================================================ C. the queue
def _inconclusive_engine(db, now, n_hyp=4):
    eng = engine(db, now)
    for i in range(n_hyp):
        db.execute("INSERT INTO hypotheses(created_ts, source, strategy, statement, change, status, result, updated_ts) VALUES (1,'own_trades','trend_following',?,?,'proposed','{}',1)",
                   (f"h{i + 1}", json.dumps({"stop_atr": 2.0 + i})))
    eng._signals = lambda cfg, instruments, candles, sid, start_ms=None: pd.DataFrame({"ts": np.arange(12) * HOUR + T0, "r_net": np.random.default_rng(0).normal(0.3, 0.6, 12)})   # always 12 ideas
    return eng


def test_audit_scenario_inconclusive_hypotheses_no_longer_monopolise_the_queue():
    db, _ = seeded_engine()
    now = [T0 + 99 * HOUR]
    eng = _inconclusive_engine(db, now)
    r1 = eng.test_pending({}, {}, limit=3, min_n=30)
    r2 = eng.test_pending({}, {}, limit=3, min_n=30)
    assert sorted(r1) == [1, 2, 3] and sorted(r2) == [4]                        # the audit: {1,2,3} forever and the fourth never. Now the fourth gets its turn at once
    assert {v["verdict"] for v in (*r1.values(), *r2.values())} == {"inconclusive"}
    assert eng.test_pending({}, {}, limit=3, min_n=30) == {}                    # nothing is due until the back-off has passed
    now[0] += L.INCONCLUSIVE_BACKOFF_MS + HOUR
    assert sorted(eng.test_pending({}, {}, limit=3, min_n=30)) == [1, 2, 3]     # then the rotation starts again, least recently tested first


def test_a_new_hypothesis_is_tested_before_older_ones_are_looked_at_again():
    db, _ = seeded_engine()
    now = [T0 + 99 * HOUR]
    eng = _inconclusive_engine(db, now, n_hyp=3)
    eng.test_pending({}, {}, limit=3, min_n=30)
    now[0] += L.INCONCLUSIVE_BACKOFF_MS + HOUR
    new = db.execute("INSERT INTO hypotheses(created_ts, source, strategy, statement, change, status, result, updated_ts) VALUES (1,'own_trades','trend_following','new',?,'proposed','{}',1)", (json.dumps({"stop_atr": 9.0}),))
    assert list(eng.test_pending({}, {}, limit=2, min_n=30))[0] == new


def test_a_hypothesis_that_never_gets_enough_evidence_expires_and_leaves_the_queue():
    db, _ = seeded_engine()
    now = [T0 + 99 * HOUR]
    eng = _inconclusive_engine(db, now, n_hyp=1)
    for _ in range(L.MAX_INCONCLUSIVE):
        eng.test_pending({}, {}, limit=3, min_n=30)
        now[0] += L.INCONCLUSIVE_BACKOFF_MS + HOUR
    h = db.one("SELECT status, result FROM hypotheses WHERE id=1")
    assert h["status"] == "expired" and "expired" in json.loads(h["result"])["reason"]
    assert eng.test_pending({}, {}, limit=3, min_n=30) == {}                    # not "rejected": nothing was shown either way, and a retry is possible later (see D)
    assert db.one("SELECT status FROM hypothesis_ledger")["status"] == "expired"


def test_the_queue_state_survives_a_restart(tmp_path):
    db = Database(tmp_path / "q.db")
    now = [T0 + 99 * HOUR]
    seed(db, n=1)
    eng = _inconclusive_engine(db, now)
    assert sorted(eng.test_pending({}, {}, limit=3, min_n=30)) == [1, 2, 3]
    db.close()
    db2 = Database(tmp_path / "q.db")                                            # a new process on the same file
    eng2 = engine(db2, now)
    eng2._signals = eng._signals
    assert sorted(eng2.test_pending({}, {}, limit=3, min_n=30)) == [4]          # the three already looked at are still in their back-off
    assert db2.one("SELECT n_inconclusive n FROM hypothesis_ledger WHERE last_hid=1")["n"] == 1


# ================================================================================================ D. repeated hypotheses
def _tight_engine(now):
    db, eng = seeded_engine()
    eng.clock = lambda: now[0]
    eng.ledger.clock = eng.registry.clock = eng.clock
    eng.review_new_trades()
    return db, eng


def _fake_by(eng, key, base_mean, var_mean, n=150, seed=0):
    rng = np.random.default_rng(seed)

    def f(cfg, instruments, candles, sid, start_ms=None):
        mean = var_mean if cfg.strategies.get(sid, {}).get(key) else base_mean
        return ideas(n, mean, rng, start_of(start_ms, T0))
    eng._signals = f


def _more_tight_trades(db, n, first_id_ts):
    for i in range(n):
        ts = first_id_ts + i * HOUR
        db.execute("INSERT INTO trades(symbol,strategy,side,entry_ts,exit_ts,entry_px,exit_px,qty,pnl,fees,r_mult,risk_amt,regime,mode,exploratory,mae,mfe,exit_reason,signal_ts,tf,meta)"
                   " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                   ("BTC/EUR", "trend_following", "buy", ts, ts + 20 * M, 100, 98, 1, -2.2, 0.2, -1.1, 2.0, "trend_up", "PAPER", 0, -1.0, 0.05, "stop", ts, "15m", "{}"))


def test_audit_scenario_a_rejected_hypothesis_does_not_come_back_at_the_next_cycle():
    now = [T0 + 99 * HOUR]
    db, eng = _tight_engine(now)
    hid = eng.propose()[0]
    _fake_by(eng, "max_dist_atr", 0.0, 0.0)                                      # the change is no better than the baseline
    assert eng.test_hypothesis(hid, {}, {})["verdict"] == "rejected"
    for _ in range(40):                                                          # forty hourly cycles, each with new trades to review (the audit's trigger)
        now[0] += HOUR
        _more_tight_trades(db, 1, now[0])
        assert eng.review_new_trades() and eng.propose() == []
    assert db.one("SELECT COUNT(*) n FROM hypotheses")["n"] == 1                 # one row, ever


def test_a_rejected_hypothesis_returns_only_after_the_delay_and_with_new_trades():
    now = [T0 + 99 * HOUR]
    db, eng = _tight_engine(now)
    hid = eng.propose()[0]
    _fake_by(eng, "max_dist_atr", 0.0, 0.0)
    eng.test_hypothesis(hid, {}, {})
    # delay passed, but not enough new trades: still refused
    now[0] += L.REJECT_COOLDOWN_MS + DAY
    _more_tight_trades(db, 5, now[0])
    eng.review_new_trades()
    assert eng.propose() == []
    # enough new trades, but the delay not over for a freshly rejected one: build that case with a second hypothesis
    _more_tight_trades(db, L.RETRY_MIN_NEW_TRADES, now[0] + DAY)
    eng.review_new_trades()
    retried = eng.propose()
    assert len(retried) == 1                                                     # both conditions met: allowed, as an explicit retry
    row = db.one("SELECT n_proposed, status FROM hypothesis_ledger")
    assert row["n_proposed"] == 2 and row["status"] == "proposed"


def test_enough_new_trades_do_not_shorten_the_delay():
    now = [T0 + 99 * HOUR]
    db, eng = _tight_engine(now)
    hid = eng.propose()[0]
    _fake_by(eng, "max_dist_atr", 0.0, 0.0)
    eng.test_hypothesis(hid, {}, {})
    now[0] += 2 * DAY
    _more_tight_trades(db, 3 * L.RETRY_MIN_NEW_TRADES, now[0])
    eng.review_new_trades()
    assert eng.propose() == []                                                   # many new trades, but only 2 days after the rejection


def test_equivalent_hypotheses_share_one_identity():
    assert fingerprint("trend_following", {"stop_atr": 1.88}) == fingerprint("trend_following", {"stop_atr": 1.8801})
    assert fingerprint("trend_following", {"stop_atr": 1.88, "max_dist_atr": 2.0}) == fingerprint("trend_following", {"max_dist_atr": 2.0, "stop_atr": 1.88})
    assert fingerprint("trend_following", {"stop_atr": 1.88}) != fingerprint("breakout", {"stop_atr": 1.88})
    assert fingerprint("trend_following", {"stop_atr": 1.88}) != fingerprint("trend_following", {"stop_atr": 1.9})


def test_an_idea_equivalent_to_one_already_in_the_queue_is_not_queued_twice(tmp_path):
    now = [T0 + 99 * HOUR]
    db, eng = _tight_engine(now)
    first = eng.propose()[0]                                                     # {"max_dist_atr": 2.0}
    f = tmp_path / "ideas.json"
    f.write_text(json.dumps([{"strategy": "trend_following", "statement": "same idea, other words", "change": {"max_dist_atr": 2.001}}]))
    assert eng.import_external(f, "someone") == [first]
    assert db.one("SELECT COUNT(*) n FROM hypotheses")["n"] == 1


def test_an_external_idea_that_was_rejected_obeys_the_same_delay(tmp_path):
    now = [T0 + 99 * HOUR]
    db, eng = _tight_engine(now)
    hid = eng.propose()[0]
    _fake_by(eng, "max_dist_atr", 0.0, 0.0)
    eng.test_hypothesis(hid, {}, {})
    f = tmp_path / "ideas.json"
    f.write_text(json.dumps([{"strategy": "trend_following", "statement": "again", "change": {"max_dist_atr": 2.0}}]))
    assert eng.import_external(f, "someone") == []


def test_successive_changes_cannot_compound_beyond_two_steps_from_the_default():
    base = Config()
    default = 1.5                                                                # trend_following.stop_atr
    seen = []
    for current in (1.5, 1.88, 2.35, 2.94):                                      # what each successive adoption would start from
        cfg = dataclasses.replace(base, strategies={"trend_following": {"stop_atr": current}})
        db = Database(":memory:")
        eng = LearningEngine(db, cfg, clock=lambda: T0)
        for i in range(8):
            db.execute("INSERT INTO trades(symbol,strategy,side,entry_ts,exit_ts,r_mult,mode) VALUES ('BTC/EUR','trend_following','buy',?,?,-1,'PAPER')", (T0 + i, T0 + i + 1))
            db.execute("INSERT INTO errors_log(trade_id, ts, kind, strategy, regime, detail) VALUES (?,?,?,?,?,?)", (i + 1, T0 + i + 1, "stop_too_tight", "trend_following", "x", "{}"))
        h = db.one("SELECT change, status, statement FROM hypotheses WHERE id=?", (eng.propose()[0],))
        seen.append((current, json.loads(h["change"]), h["status"]))
        if h["status"] == "observation":
            assert "no change proposed" in h["statement"] and "steps from its default" in h["statement"]
    assert seen[0][1:] == ({"stop_atr": 1.88}, "proposed") and seen[1][1:] == ({"stop_atr": 2.35}, "proposed")        # two steps are allowed
    assert seen[2][2] == "observation" and seen[3][2] == "observation"                                                    # the third and later are only recorded
    assert steps_from_default(2.35, default) == pytest.approx(2.0, abs=0.05) and steps_from_default(2.94, default) > 2.05


def test_a_timeframe_may_move_only_one_notch_from_the_strategys_default():
    base = Config()
    eng0 = LearningEngine(Database(":memory:"), base, clock=lambda: T0)
    default_tf = eng0._strategies["breakout"].signal_tf
    chain = {"5m": "15m", "15m": "1h", "1h": "4h"}
    nxt = chain[default_tf]
    assert eng0._within_bounds("breakout", {"signal_tf": default_tf})[0] and eng0._within_bounds("breakout", {"signal_tf": nxt})[0]
    if nxt in chain:
        assert eng0._within_bounds("breakout", {"signal_tf": chain[nxt]})[0] is False         # a second notch is refused


def test_the_bar_rises_with_the_number_of_tests_already_run():
    rng = np.random.default_rng(3)
    a, b = rng.normal(0, 0.6, 60), rng.normal(0.32, 0.6, 60)
    d1, lo1, _ = _boot_diff(a, b)
    d2, lo2, _ = _boot_diff(a, b, alpha=L.ALPHA / L.MAX_FAMILY)
    assert d1 == d2 and lo2 < lo1 and lo1 > 0 > lo2                              # passes alone, fails when it is the 20th test of the month
    assert _boot_diff(a, b, alpha=L.ALPHA)[1] == _boot_diff(a, b)[1]


def _accept_with_family(prior_tests):
    now = [T0 + 99 * HOUR]
    db, eng = _tight_engine(now)
    for i in range(prior_tests):
        db.execute("INSERT INTO hypothesis_tests(ts, fingerprint, hid, phase, verdict, alpha, family) VALUES (?,?,?,?,?,?,?)", (now[0] - i * HOUR, f"other|{i}", 1, "holdout", "rejected", 0.025, i + 1))
    hid = eng.propose()[0]
    _fake_by(eng, "max_dist_atr", 0.0, 0.33, n=150)                              # 60 validation ideas each: passes at the 2.5% level, not at 2.5% / 20
    return eng.test_hypothesis(hid, {}, {}, min_n=30)


def test_the_same_evidence_is_accepted_alone_and_refused_in_a_large_family_of_tests():
    alone = _accept_with_family(0)
    crowded = _accept_with_family(25)
    assert alone["verdict"] == "accepted" and alone["family"] == 1 and alone["alpha"] == pytest.approx(L.look_alpha(L.ALPHA, 1))
    assert crowded["verdict"] == "rejected" and crowded["family"] == L.MAX_FAMILY and crowded["alpha"] == pytest.approx(L.look_alpha(L.ALPHA / L.MAX_FAMILY, 1))


def test_old_tests_and_looks_without_an_inference_do_not_count_in_the_family():
    now = [T0 + 99 * HOUR]
    db, eng = _tight_engine(now)
    db.execute("INSERT INTO hypothesis_tests(ts, fingerprint, hid, phase, verdict, alpha, family) VALUES (?,?,?,?,?,?,?)", (now[0] - L.FAMILY_WINDOW_MS - DAY, "old", 1, "holdout", "rejected", 0.025, 1))
    db.execute("INSERT INTO hypothesis_tests(ts, fingerprint, hid, phase, verdict, alpha, family) VALUES (?,?,?,?,?,?,?)", (now[0] - HOUR, "inc", 1, "holdout", "inconclusive", None, None))
    assert eng.ledger.family_size(now[0]) == 0 and eng.ledger.next_alpha(now[0]) == (L.ALPHA, 1)


def test_the_forward_look_is_corrected_for_the_same_family():
    now = [T0 + 99 * HOUR]
    db, eng = _tight_engine(now)
    for i in range(30):
        db.execute("INSERT INTO hypothesis_tests(ts, fingerprint, hid, phase, verdict, alpha, family) VALUES (?,?,?,?,?,?,?)", (now[0] - i * HOUR, f"o|{i}", 1, "holdout", "rejected", 0.025, 1))
    rid = eng.registry.register("strategy_params", "trend_following", {"stop_atr": 2.0}, status="challenger", allowed=eng.allowed)
    _fake_by(eng, "stop_atr", 0.0, 0.15)
    out = eng.forward_test(rid, {}, {}, min_n=30)
    assert out["alpha"] == pytest.approx(L.look_alpha(L.ALPHA / L.MAX_FAMILY, 1)) and out["verdict"] == "wait"


def test_audit_scenario_an_adopted_change_is_recorded_and_a_rollback_closes_it():
    now = [T0 + 99 * HOUR]
    db, eng = _tight_engine(now)
    hid = eng.propose()[0]
    _fake_by(eng, "max_dist_atr", 0.0, 0.7)
    res = eng.test_hypothesis(hid, {}, {})
    assert res["verdict"] == "accepted"
    rid = res["registry_id"]
    assert eng.registry.get(rid)["metrics"]["hypothesis_id"] == hid
    assert eng.forward_test(rid, {}, {})["verdict"] == "promoted_to_paper"
    assert db.one("SELECT status FROM hypothesis_ledger")["status"] == "adopted" and db.one("SELECT status FROM hypotheses WHERE id=?", (hid,))["status"] == "adopted"
    now[0] += HOUR
    for i in range(MIN_TRADES_TO_JUDGE):
        db.execute("INSERT INTO trades(symbol,strategy,side,entry_ts,exit_ts,r_mult,mode) VALUES (?,?,?,?,?,?,?)", ("BTC/EUR", "trend_following", "buy", now[0] + i, now[0] + 1000 + i, -0.5, "PAPER"))
    now[0] += HOUR
    rep = AutoLearner(eng, db, eng.clock)._watch_champions()[0]
    assert rep["trend_following"]["action"] == "rolled_back"
    assert db.one("SELECT status FROM hypothesis_ledger")["status"] == "rolled_back" and db.one("SELECT status FROM hypotheses WHERE id=?", (hid,))["status"] == "rejected"
    eng.review_new_trades()
    assert eng.propose() == []                                                   # the withdrawn change does not come straight back


def test_hypotheses_written_before_the_ledger_existed_are_taken_over_not_forgotten():
    db, eng = seeded_engine()
    now_ts = T0 + 99 * HOUR
    db.execute("INSERT INTO hypotheses(created_ts, source, strategy, statement, change, status, result, updated_ts) VALUES (?,?,?,?,?,?,?,?)",
               (now_ts - 5 * HOUR, "own_trades", "trend_following", "old", json.dumps({"max_dist_atr": 2.0}), "rejected", "{}", now_ts - HOUR))
    fresh = LearningEngine(db, Config(), clock=lambda: now_ts)                    # "the update": a new engine over an old database
    fresh.review_new_trades()
    assert fresh.propose() == []
    row = db.one("SELECT status, retest_after_ts FROM hypothesis_ledger")
    assert row["status"] == "rejected" and row["retest_after_ts"] == now_ts - HOUR + L.REJECT_COOLDOWN_MS


def test_the_ledger_is_permanent_and_survives_a_restart(tmp_path):
    now = [T0 + 99 * HOUR]
    db = Database(tmp_path / "l.db")
    seed(db, n=1)
    for i in range(20):
        _more_tight_trades(db, 1, T0 + i * HOUR)
    eng = engine(db, now)
    eng.review_new_trades()
    hid = eng.propose()[0]
    _fake_by(eng, "max_dist_atr", 0.0, 0.0)
    eng.test_hypothesis(hid, {}, {})
    db.close()
    db2 = Database(tmp_path / "l.db")
    eng2 = engine(db2, now)
    assert db2.one("SELECT status, n_tests FROM hypothesis_ledger")["status"] == "rejected" and eng2.ledger.family_size(now[0]) == 1
    eng2.review_new_trades()
    assert eng2.propose() == []                                                  # still refused after the restart
    assert eng2.summary()["ledger"]["hypotheses_tested_in_window"] == 1


# ================================================================================================ nothing was loosened
def test_no_statistical_threshold_was_relaxed():
    assert MIN_VALIDATION_IDEAS == 30 and MIN_TRADES_TO_JUDGE == 30 and ROLLBACK_BELOW_R == -0.15
    assert L.ALPHA == 0.025 and L.MAX_FAMILY >= 20 and L.RETRY_MIN_NEW_TRADES >= 30 and L.REJECT_COOLDOWN_MS >= 14 * DAY
    a, b = np.random.default_rng(1).normal(0, 0.6, 50), np.random.default_rng(2).normal(0.1, 0.6, 50)
    assert _boot_diff(a, b)[1] == _boot_diff(a, b, n=2000, alpha=0.025)[1]        # with a family of one test the historical computation is unchanged
    assert fake_signals and one_hyp                                               # (helpers of test_learning stay importable)
