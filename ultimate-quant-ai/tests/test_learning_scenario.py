"""One complete story of the learning loop, from a losing trade to a withdrawn change, on SYNTHETIC data.

It chains what the other tests check one by one. It demonstrates that the PIPELINE is wired end to end and obeys its rules; it does not show that a real
trade, a real market or a real improvement behaves this way. `python -m tests.test_learning_scenario` prints the story."""
from __future__ import annotations

import json

import numpy as np

from tests.learning_fakes import HOUR, shared_world
from tests.test_learning import T0, seeded_engine
from tests.test_learning_virtual import candles, shadow_rows
from uqai.learning.auto import MIN_TRADES_TO_JUDGE, AutoLearner
from uqai.learning.virtual import ShadowCandidates
from uqai.learning.watch import recent_events

DAY = 24 * HOUR


def run_story() -> list[dict]:
    log: list[dict] = []
    say = lambda step, **kw: log.append({"step": step, **kw})                                                             # noqa: E731
    now = [T0 + 99 * HOUR]
    db, eng = seeded_engine()
    eng.clock = lambda: now[0]
    eng.ledger.clock = eng.registry.clock = eng.clock

    # 1. a losing trade is recorded and reviewed (8 of the 20 trades stopped out too tight)
    t1 = db.one("SELECT * FROM trades WHERE id=1")
    reviews = eng.review_new_trades()
    say("1 trade perdant enregistre et revu", trade_id=1, r=t1["r_mult"], tag=reviews[0].errors, quadrant=reviews[0].quadrant, errors_logged=db.one("SELECT COUNT(*) n FROM errors_log")["n"])

    # 2. the error repeats -> ONE hypothesis, remembering the trades it was generated from
    hid = eng.propose()[0]
    h = db.one("SELECT * FROM hypotheses WHERE id=?", (hid,))
    gen = json.loads(h["result"])["generation"]
    say("2 erreur repetee -> hypothese", hypothesis=json.loads(h["change"]), generation_window_h=(gen["to"] - gen["from"]) / HOUR, status=h["status"])

    # 3. test on data it was NOT built from: block-paired, windows, assets, costs
    market = shared_world(np.random.default_rng(42), T0 - 60 * DAY)
    eng._signals = lambda cfg, ins, c, sid, start_ms=None: market(0.45 if cfg.strategies.get(sid, {}).get("max_dist_atr") else 0.0, start_ms, n_days=75 if start_ms is None else 40)
    res = eng.test_hypothesis(hid, {}, {}, min_n=30)
    say("3 test sur donnees jamais vues", verdict=res["verdict"], n=(res["n_base"], res["n_var"]), blocks=res["blocks_with_ideas"], bound_per_block=round(res["diff_lo95"], 3),
        level=res["alpha"], windows_ok=res["windows_all_positive"], without_one_asset=res["asset_robust"], costs_doubled_ok=res["stress_positive"], excluded_generation=res["generation"] is not None)
    rid = res["registry_id"]
    say("3b challenger (jamais champion d'emblee)", registry_status=eng.registry.get(rid)["status"])

    # 4. forward test on data that did not exist when the challenger was chosen; alarms must be quiet
    now[0] = res["data_end_ts"] + 20 * DAY
    al = AutoLearner(eng, db, eng.clock)
    rep = al.step({}, candles(np.random.default_rng(1)))
    say("4 test avance + alarmes", forward=rep["forward"][str(rid)]["verdict"], alarms=rep["drift"]["active"], changed=rep["changed"])

    # 5. its own trades go bad -> automatic return to the previous version, and the idea is closed
    now[0] += DAY
    for i in range(MIN_TRADES_TO_JUDGE):
        db.execute("INSERT INTO trades(symbol,strategy,side,entry_ts,exit_ts,r_mult,mode) VALUES (?,?,?,?,?,?,?)",
                   ("BTC/EUR", "trend_following", "buy", now[0] + i, now[0] + 1000 + i, -0.5, "PAPER"))
    now[0] += HOUR
    rep2 = al.step({}, candles(np.random.default_rng(2)))
    ledger = db.one("SELECT status, retest_after_ts FROM hypothesis_ledger")
    say("5 les resultats se degradent", champions=rep2["champions"].get("trend_following", {}).get("action"), ledger=ledger["status"],
        retry_not_before_days=round((ledger["retest_after_ts"] - now[0]) / DAY, 1), drift_alarms=rep2["drift"]["active"])
    eng.review_new_trades()
    say("5b l'idee ne revient pas d'elle-meme", reproposed=eng.propose())

    # 6. virtual learning: refused ideas that keep winning become an observation, never a change
    shadow_rows(db, "breakout", "gain/risque trop faible apres couts", 40, 0.6, start=now[0] - 30 * DAY)
    sc = ShadowCandidates(eng).scan()
    say("6 idees refusees -> observation", created=sc["created"], status=db.one("SELECT status FROM hypotheses WHERE id=?", (sc["created"][0],))["status"], registry_rows=len(db.query("SELECT * FROM registry WHERE status='challenger'")))
    say("journal", events=[e["kind"] for e in recent_events(db)][::-1])
    return log


def test_a_complete_story_from_a_losing_trade_to_a_withdrawn_change():
    log = {e["step"]: e for e in run_story()}
    assert log["1 trade perdant enregistre et revu"]["tag"] and log["1 trade perdant enregistre et revu"]["r"] < 0
    assert log["2 erreur repetee -> hypothese"]["status"] == "proposed" and log["2 erreur repetee -> hypothese"]["generation_window_h"] >= 7
    s3 = log["3 test sur donnees jamais vues"]
    assert s3["verdict"] == "accepted" and s3["windows_ok"] and s3["without_one_asset"] and s3["costs_doubled_ok"] and s3["bound_per_block"] > 0 and s3["excluded_generation"]
    assert log["3b challenger (jamais champion d'emblee)"]["registry_status"] == "challenger"
    s4 = log["4 test avance + alarmes"]
    assert s4["forward"] == "promoted_to_paper" and s4["alarms"] == [] and s4["changed"] == ["trend_following"]
    s5 = log["5 les resultats se degradent"]
    assert s5["champions"] == "rolled_back" and s5["ledger"] == "rolled_back" and s5["retry_not_before_days"] > 10
    assert log["5b l'idee ne revient pas d'elle-meme"]["reproposed"] == []
    s6 = log["6 idees refusees -> observation"]
    assert s6["status"] == "observation" and s6["registry_rows"] == 0
    kinds = log["journal"]["events"]
    assert "hypothesis_candidate" in kinds


if __name__ == "__main__":
    for e in run_story():
        print(json.dumps(e, default=str, ensure_ascii=False))
