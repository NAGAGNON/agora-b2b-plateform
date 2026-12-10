"""Signal-quality model: calibration, honest out-of-sample verdict, purging, persistence and the veto-only integration."""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from tests.test_decision import ctx, engine, opp, validated_allocator
from uqai.ml import quality as Q
from uqai.ml.features import feature_names
from uqai.ml.quality import Calibrator, QualityModel, QualityScorer, evaluate_quality, fit_quality_model
from uqai.types import Action, Mode

H = 3_600_000


def make_df(n: int = 2500, informative: bool = True, seed: int = 1) -> pd.DataFrame:
    """Feature table in the exact column layout the research step produces. `m15_trend_atr` carries the signal when `informative`."""
    rng = np.random.default_rng(seed)
    cols = feature_names()
    X = pd.DataFrame(rng.normal(size=(n, len(cols))), columns=cols)
    for c in cols:
        if c.startswith(("strat_", "reg_")):
            X[c] = (rng.random(n) < 0.1).astype(float)
    p = 1 / (1 + np.exp(-2.2 * X["m15_trend_atr"])) if informative else np.full(n, 0.45)
    win = rng.random(n) < p
    X["r_net"] = np.where(win, 1.4, -1.1)
    X["ts"] = np.arange(n) * 15 * 60_000
    X["end_ts"] = X["ts"] + 2 * H
    X["confidence"] = rng.random(n)                               # unrelated to the outcome: the baseline the model must beat
    return X


def test_calibrator_fixes_an_overconfident_score_and_stays_monotone():
    rng = np.random.default_rng(0)
    p_true = rng.uniform(0.2, 0.8, 4000)
    y = (rng.random(4000) < p_true).astype(int)
    raw = np.clip(0.5 + (p_true - 0.5) * 2.2, 0.01, 0.99)       # overconfident version of the truth
    for n in (200, 4000):                                          # platt below 300 rows, isotonic above
        cal = Calibrator().fit(raw[:n], y[:n])
        out = cal.transform(raw[n:] if n < 4000 else raw)
        assert cal.kind == ("platt" if n < 300 else "isotonic")
        assert np.all((out >= 0) & (out <= 1)) and np.all(np.diff(out[np.argsort(raw[n:] if n < 4000 else raw)]) >= -1e-9)
    ece_raw, _ = Q._ece(raw, y)
    ece_cal, _ = Q._ece(cal.transform(raw), y)
    assert ece_cal < ece_raw


def test_calibrator_refuses_to_fit_on_degenerate_data():
    assert Calibrator().fit(np.array([0.3, 0.6] * 40), np.ones(80, int)).kind == "none"


def test_a_real_signal_is_found_and_declared_useful():
    rep = evaluate_quality(make_df(informative=True))
    assert rep.useful, rep.reasons
    assert rep.auc_lo95 > 0.5 and rep.brier < rep.brier_baseline
    assert rep.uplift_lo95 > 0 and rep.mean_r_approved > rep.mean_r_all
    assert rep.uplift_r > (rep.uplift_confidence_baseline or 0)


def test_pure_noise_is_rejected_with_reasons():
    rep = evaluate_quality(make_df(informative=False, seed=5))
    assert not rep.useful and rep.reasons


def test_too_little_data_is_reported_not_modelled():
    rep = evaluate_quality(make_df(120))
    assert not rep.useful and rep.folds_run == 0 and "not enough" in rep.reasons[0]


def test_training_rows_never_include_outcomes_unknown_at_the_start_of_the_test_block(monkeypatch):
    df = make_df(1800)
    seen: list[tuple[int, int]] = []
    real = Q.fit_quality_model

    def spy(pool, **kw):
        seen.append((int(pool["end_ts"].max()), len(pool)))
        return real(pool, **kw)

    monkeypatch.setattr(Q, "fit_quality_model", spy)
    evaluate_quality(df, n_folds=4)
    edges = np.linspace(0, len(df), 6).astype(int)
    starts = [int(df["ts"].iloc[edges[k]]) for k in range(1, 5)]
    assert len(seen) == 4
    for (max_end, _), t0 in zip(seen, starts):
        assert max_end <= t0                                    # no label that resolves inside or after the test block was used to train


def test_fit_returns_none_on_tiny_or_one_class_data():
    assert fit_quality_model(make_df(50)) is None
    d = make_df(400)
    d["r_net"] = 1.0
    assert fit_quality_model(d) is None


def test_model_roundtrip_and_feature_mismatch_refusal(tmp_path):
    m = fit_quality_model(make_df(900))
    assert m is not None
    path = Q.model_path(tmp_path, 1)
    m.save(path, {"note": "test"})
    m2 = QualityModel.load(path)
    X = make_df(50, seed=9)
    assert np.allclose(m.predict(X), m2.predict(X))
    bad = QualityModel(["only_one"], m.clf, m.cal, m.threshold, m.base_rate, m.trained_rows, m.trained_until_ts)
    bad.save(tmp_path / "bad.joblib")
    with pytest.raises(ValueError):
        QualityModel.load(tmp_path / "bad.joblib")


def test_scorer_is_silent_unless_deployed_and_never_raises():
    m = fit_quality_model(make_df(900))
    assert QualityScorer(m, deployed=False).p(None, None, 0.0) is None            # not deployed: no effect at all
    assert QualityScorer(None, deployed=True).deployed is False
    assert QualityScorer(m, deployed=True).p(object(), object(), 0.0) is None      # broken input must not break trading


# ---------------------------------------------------------------- integration: the model can only veto
def test_model_can_veto_a_validated_strategy_but_never_raise_its_probability():
    eng, alloc = engine(validated_allocator())
    base = eng.decide("BTC/EUR", [opp(alloc=alloc)], None, ctx(Mode.LIVE_SPOT))
    assert base.action is Action.LONG
    p_alloc = base.meta["p_win"]

    optimistic = opp(alloc=alloc)
    optimistic.signal.tags["p_model"] = 0.99
    d = eng.decide("BTC/EUR", [optimistic], None, ctx(Mode.LIVE_SPOT))
    assert d.action is Action.LONG and d.p_est == pytest.approx(p_alloc)          # 0.99 does not lift the probability above what the track record supports

    pessimistic = opp(alloc=alloc)
    pessimistic.signal.tags["p_model"] = 0.05
    d = eng.decide("BTC/EUR", [pessimistic], None, ctx(Mode.LIVE_SPOT))
    assert d.action is Action.NO_TRADE and any("expectancy after costs" in r for r in d.rejects) and d.meta["p_model"] == 0.05
