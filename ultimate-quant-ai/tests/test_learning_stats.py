"""Defect E of the audit: the statistics of the learning loop.

Everything here is SYNTHETIC. These tests show that the method behaves as designed (it does not accept noise, it does not hide behind correlated ideas, it
says "inconclusive" when it cannot know); they say nothing about whether any real strategy has an edge."""
from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest

from tests.learning_fakes import HOUR, SYMBOLS, ideas, start_of
from tests.test_learning import T0, seeded_engine
from tests.test_learning_fixes import _fake_by, _tight_engine
from uqai.learning import ledger as L
from uqai.learning import stats as S
from uqai.learning.engine import LearningEngine, _boot_diff

DAY = 86_400_000


def clustered(rng, days=40, per_day=6, day_sd=1.0, idea_sd=0.5, effect=0.0, shared=None, cost=0.08, symbols=SYMBOLS):
    """Ideas that share the luck of their day (what real ideas on a few correlated markets do)."""
    day = shared if shared is not None else rng.normal(0, day_sd, days)
    ts = np.array([T0 + d * DAY + k * 4 * HOUR for d in range(days) for k in range(per_day)], np.int64)
    r = np.array([day[d] for d in range(days) for _ in range(per_day)]) + effect + rng.normal(0, idea_sd, days * per_day)
    return pd.DataFrame({"ts": ts, "symbol": [symbols[i % len(symbols)] for i in range(len(ts))], "end_ts": ts + 3 * HOUR, "r_net": r, "cost_r": cost}), day


# ---------------------------------------------------------------------------------------------------- 1. correlated ideas are not independent draws
def test_idea_level_resampling_accepts_noise_far_too_often_and_the_block_test_does_not():
    wrong = right = 0
    sims = 120
    for seed in range(sims):
        rng = np.random.default_rng(seed)
        a, _ = clustered(rng)                                                      # two versions that trade different days: no real difference at all
        b, _ = clustered(rng)
        wrong += _boot_diff(a["r_net"].to_numpy(), b["r_net"].to_numpy(), n=1000)[1] > 0
        right += S.decide(S.paired_block_test(a, b, 0.025, n_boot=600), 30)[0] == "accepted"
    assert wrong / sims > 0.10                                                      # the old test: far above its nominal 2.5%
    assert right / sims <= 0.05                                                     # the block-paired test: around or below nominal


def test_pairing_removes_the_luck_both_versions_shared():
    rng = np.random.default_rng(5)
    a, day = clustered(rng, day_sd=1.5, idea_sd=0.3, effect=0.5)
    b, _ = clustered(rng, shared=day, idea_sd=0.3, effect=0.7)                       # same market luck, a real +0.2 R per idea
    assert _boot_diff(a["r_net"].to_numpy(), b["r_net"].to_numpy())[1] < 0           # unpaired: swamped by the shared luck
    res = S.paired_block_test(a, b, 0.025)
    assert res["diff_lo"] > 0 and S.decide(res, 30)[0] == "accepted"                # paired: the real improvement is visible


# ---------------------------------------------------------------------------------------------------- 2. what must also hold
def _decide(a, b, **kw):
    res = S.paired_block_test(a, b, 0.025, **kw)
    return S.decide(res, 30), res


def test_one_good_window_is_not_enough():
    rng = np.random.default_rng(7)
    a, day = clustered(rng, idea_sd=0.3, day_sd=0.0)
    b, _ = clustered(rng, shared=day, idea_sd=0.3)
    third = len(b) // 3
    b.loc[:third - 1, "r_net"] += 2.0                                                # a big gain in the first third ...
    b.loc[third:, "r_net"] -= 0.1                                                    # ... and a small loss afterwards
    (v, why), res = _decide(a, b)
    assert res["diff_lo"] > 0 and v == "rejected" and "every successive validation window" in why


def test_one_asset_must_not_carry_the_result():
    rng = np.random.default_rng(8)
    a, day = clustered(rng, idea_sd=0.3, day_sd=0.0)
    b, _ = clustered(rng, shared=day, idea_sd=0.3)
    b.loc[b["symbol"] == "BTC/EUR", "r_net"] += 1.6                                  # the whole gain comes from BTC ...
    b.loc[b["symbol"] != "BTC/EUR", "r_net"] -= 0.2                                  # ... while every other market does slightly worse
    (v, why), res = _decide(a, b)
    assert res["diff_lo"] > 0 and not res["asset_robust"] and v == "rejected" and "single asset" in why


def test_an_improvement_that_only_exists_with_optimistic_costs_is_refused():
    rng = np.random.default_rng(9)
    a, day = clustered(rng, idea_sd=0.3, day_sd=0.0, cost=0.05)
    b, _ = clustered(rng, shared=day, idea_sd=0.3, effect=0.2, cost=0.5)             # +0.2 R at the estimated costs, but its costs are ten times larger
    (v, why), res = _decide(a, b)
    assert res["diff_per_idea"] > 0 and not res["stress_positive"] and v == "rejected" and "cost" in why
    assert res["stress"] == S.COST_STRESS


def test_too_little_structure_is_inconclusive_never_accepted():
    rng = np.random.default_rng(10)
    a, day = clustered(rng, days=8, per_day=10, idea_sd=0.2, day_sd=0.0)
    b, _ = clustered(rng, days=8, per_day=10, shared=day, idea_sd=0.2, effect=1.0)  # a huge effect, but over 8 days only
    (v, why), res = _decide(a, b)
    assert v == "inconclusive" and "time blocks" in why
    one, _ = clustered(rng, symbols=("BTC/EUR",), idea_sd=0.2, day_sd=0.0)
    (v2, why2), _ = _decide(one, one.assign(r_net=one["r_net"] + 1.0))
    assert v2 == "inconclusive" and "asset" in why2
    (v3, why3), _ = _decide(a.head(5), b.head(5))
    assert v3 == "inconclusive" and "fewer than 30" in why3


def test_the_blocks_cover_whole_days_and_at_least_twice_the_longest_idea():
    f = ideas(40, 0.0, np.random.default_rng(0), T0, life_h=3.0)
    assert S.block_length_ms(S.prepare(f)) == DAY
    long = ideas(40, 0.0, np.random.default_rng(0), T0, life_h=40.0)
    assert S.block_length_ms(S.prepare(long)) >= 2 * 40 * HOUR


def test_the_cautious_bound_is_never_above_either_of_its_two_parts():
    d = np.random.default_rng(1).normal(0.5, 1.0, 30)
    mean, lo, _ = S._lower(d, 0.0125, 4000, 3)
    t = mean - S._st.t.ppf(1 - 0.0125, 29) * d.std(ddof=1) / np.sqrt(30)
    assert lo <= t + 1e-12 and lo < mean


# ---------------------------------------------------------------------------------------------------- 3. repeated looks at ONE hypothesis
def test_all_the_looks_at_one_hypothesis_spend_the_budget_once():
    assert sum(S.look_alpha(0.025, k) for k in range(1, 1000)) == pytest.approx(0.025, rel=2e-3)
    assert S.look_alpha(0.025, 1) == 0.0125 and S.look_alpha(0.025, 2) < S.look_alpha(0.025, 1) / 2
    assert sum(S.look_alpha(0.025, k) for k in range(1, L.MAX_FORWARD_LOOKS + 1)) < 0.025


def test_the_ledger_counts_hypotheses_not_looks_and_each_look_costs_more():
    now = [T0]
    from uqai.data.db import Database
    db = Database(":memory:")
    led = L.HypothesisLedger(db, lambda: now[0])
    a1, f1 = led.next_alpha(fp="x|1", phase="forward")
    assert (a1, f1) == (L.ALPHA / 2, 1)
    for k in range(3):
        led.record_test("x|1", 1, "forward", "wait", a1, f1)
        now[0] += HOUR
    a4, f4 = led.next_alpha(fp="x|1", phase="forward")
    assert f4 == 1 and a4 == pytest.approx(S.look_alpha(L.ALPHA, 4))                 # three looks at the same hypothesis: still a family of ONE
    led.record_test("y|1", 2, "holdout", "rejected", 0.0125, 1)
    assert led.family_size(now[0]) == 2 and led.next_alpha(fp="y|1", phase="forward")[1] == 2    # a second hypothesis raises the bar for everyone, once


# ---------------------------------------------------------------------------------------------------- 4. generation / selection / final validation
def _gen_engine():
    now = [T0 + 99 * HOUR]
    db, eng = _tight_engine(now)
    return db, eng, now


def test_ideas_that_touch_the_generation_period_never_reach_the_validation():
    db, eng, now = _gen_engine()
    hid = eng.propose()[0]
    gen = json.loads(db.one("SELECT result FROM hypotheses WHERE id=?", (hid,))["result"])["generation"]
    assert gen["from"] == T0 and gen["to"] >= T0 + 7 * HOUR                         # the hypothesis remembers the trades it was built from
    _fake_by(eng, "max_dist_atr", 0.0, 0.5)
    res = eng.test_hypothesis(hid, {}, {})
    assert res["generation"] == gen and res["n_base"] < res["n_base_total"]          # some ideas were set aside
    full = S.prepare(eng._signals(eng.cfg, {}, {}, "trend_following"))
    kept, _ = LearningEngine._validation_slice(full, full, gen)
    pad = S.block_length_ms(kept)
    assert 0 < len(kept) < len(full)
    assert not ((kept["end_ts"] >= gen["from"] - pad) & (kept["ts"] <= gen["to"] + pad)).any()      # nothing that touches the generation period (plus one block each side) is kept


def test_an_idea_without_a_generation_window_keeps_the_historical_rule_of_ignoring_the_first_60_percent():
    base = S.prepare(ideas(100, 0.0, np.random.default_rng(0), T0))
    kb, kv = LearningEngine._validation_slice(base, base, None)
    assert kb["ts"].min() >= base["ts"].min() + 0.6 * (base["ts"].max() - base["ts"].min()) - 1 and len(kb) == len(kv) == 40


def test_the_forward_test_only_looks_at_ideas_after_the_selection_data_and_the_challenger():
    db, eng, now = _gen_engine()
    hid = eng.propose()[0]
    _fake_by(eng, "max_dist_atr", 0.0, 0.7)
    res = eng.test_hypothesis(hid, {}, {})
    assert res["verdict"] == "accepted"
    rid = res["registry_id"]
    metrics = eng.registry.get(rid)["metrics"]
    assert metrics["selection_data_end"] == res["data_end_ts"]                       # the registry remembers where the selection's data stopped
    seen = {}
    rng = np.random.default_rng(3)

    def leaky(cfg, instruments, candles, sid, start_ms=None):                       # a source that IGNORES start_ms and returns old ideas too
        seen["start_ms"] = start_ms
        return ideas(150, 0.7 if cfg.strategies.get(sid, {}).get("max_dist_atr") else 0.0, rng, T0)
    eng._signals = leaky
    now[0] = res["data_end_ts"] + 40 * DAY
    out = eng.forward_test(rid, {}, {})
    assert seen["start_ms"] == max(int(eng.registry.get(rid)["created_ts"]), res["data_end_ts"])
    assert out["since"] == seen["start_ms"] and out["n_champion"] < 150              # whatever lay before it was dropped, not counted


# ---------------------------------------------------------------------------------------------------- 5. repeated looks in the engine
def test_inconclusive_structure_does_not_spend_a_look():
    db, eng, now = _gen_engine()
    hid = eng.propose()[0]
    _fake_by(eng, "max_dist_atr", 0.0, 0.7, n=40)                                    # 40 ideas over ~7 days: too few blocks
    res = eng.test_hypothesis(hid, {}, {}, min_n=5)
    fp = db.one("SELECT fingerprint FROM hypothesis_ledger")["fingerprint"]
    assert res["verdict"] == "inconclusive" and eng.ledger.looks(fp, "holdout") == 0


def test_a_challenger_that_never_proves_itself_is_withdrawn_after_its_looks_are_spent():
    db, eng, now = _gen_engine()
    rid = eng.registry.register("strategy_params", "trend_following", {"stop_atr": 2.0}, status="challenger", allowed=eng.allowed)
    verdicts = []
    for k in range(L.MAX_FORWARD_LOOKS + 1):
        _fake_by(eng, "stop_atr", 0.0, 0.05, seed=100 + k)                           # a tiny, unprovable advantage, new data every time
        now[0] += 6 * HOUR
        out = eng.forward_test(rid, {}, {})
        verdicts.append(out["verdict"])
        if out["verdict"] != "wait":
            break
    assert verdicts[:-1] == ["wait"] * (len(verdicts) - 1) and verdicts[-1] == "rejected"
    assert len(verdicts) == L.MAX_FORWARD_LOOKS                                      # seven looks, then it is withdrawn
    assert eng.registry.get(rid)["status"] == "rejected"
    fp = f"registry:{rid}"
    assert eng.ledger.looks(fp, "forward") == L.MAX_FORWARD_LOOKS
    assert eng.ledger.next_alpha(fp=fp, phase="forward")[0] < L.ALPHA / 50           # the level of a further look would be negligible
