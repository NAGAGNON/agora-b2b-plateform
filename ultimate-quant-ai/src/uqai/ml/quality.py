"""Signal-quality model: P(an idea ends net-positive after costs), calibrated, evaluated out-of-sample, and used ONLY as a veto.

Why it exists: the strategies' `confidence` is a heuristic, not a probability. This model asks, from history, how ideas that looked
like this one actually ended. It earns a place in the pipeline only if, on data it never saw, it
  1. ranks ideas better than chance (AUC lower bound > 0.5),
  2. is better calibrated than predicting the base rate (Brier),
  3. selects ideas whose mean net R is higher than the unfiltered mean, with a bootstrap lower bound above zero,
  4. and beats the trivial baseline 'approve the same share by the strategy's own confidence'.
Fail any of them and `useful` is False: the model is not deployed and the bot keeps using its rules. A deployed model can only LOWER the
probability the Decision Engine uses (veto); it can never raise risk, widen limits or create a trade.

Protocol: forward chaining. Block k is tested with a model trained only on rows whose outcome was already known (`end_ts`) before
block k began (purge), calibrated on the most recent part of that pool, with the approval threshold also chosen there.
"""
from __future__ import annotations

import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, roc_auc_score

from .features import feature_names

MODEL_FORMAT = 1


class Calibrator:
    """Isotonic regression when there is enough data, otherwise Platt scaling (2 parameters cannot overfit a small block)."""

    def __init__(self) -> None:
        self.kind = "none"
        self._m: Any = None

    @staticmethod
    def _logit(p: np.ndarray) -> np.ndarray:
        p = np.clip(p, 1e-4, 1 - 1e-4)
        return np.log(p / (1 - p)).reshape(-1, 1)

    def fit(self, p: np.ndarray, y: np.ndarray) -> "Calibrator":
        if len(np.unique(y)) < 2 or len(y) < 30:
            self.kind = "none"
            return self
        if len(y) >= 300:
            self.kind, self._m = "isotonic", IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0).fit(p, y)
        else:
            self.kind, self._m = "platt", LogisticRegression().fit(self._logit(p), y)
        return self

    def transform(self, p: np.ndarray) -> np.ndarray:
        if self.kind == "isotonic":
            return np.asarray(self._m.predict(p), float)
        if self.kind == "platt":
            return self._m.predict_proba(self._logit(p))[:, 1]
        return np.asarray(p, float)


def _new_clf(seed: int) -> HistGradientBoostingClassifier:
    return HistGradientBoostingClassifier(max_depth=3, max_iter=120, learning_rate=0.05, min_samples_leaf=30, l2_regularization=1.0, early_stopping=False,
                                          random_state=seed)


@dataclass
class QualityModel:
    features: list[str]
    clf: Any
    cal: Calibrator
    threshold: float | None                    # approve when calibrated p >= threshold (None: no filtering evidence -> approve everything)
    base_rate: float
    trained_rows: int
    trained_until_ts: int
    version: int = 1

    def predict(self, X: pd.DataFrame) -> np.ndarray:
        raw = self.clf.predict_proba(X[self.features])[:, 1]
        return self.cal.transform(raw)

    def predict_one(self, feats: dict[str, float]) -> float:
        return float(self.predict(pd.DataFrame([feats]).reindex(columns=self.features))[0])

    def approves(self, p: float) -> bool:
        return self.threshold is None or p >= self.threshold

    def save(self, path: str | Path, meta: dict[str, Any] | None = None) -> None:
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        joblib.dump({"format": MODEL_FORMAT, "model": self, "meta": meta or {}}, path)

    @staticmethod
    def load(path: str | Path) -> "QualityModel":
        """Models are pickled: load only files this bot wrote itself (the var/ directory), never a downloaded one."""
        blob = joblib.load(path)
        if blob.get("format") != MODEL_FORMAT:
            raise ValueError("unsupported model file format")
        m: QualityModel = blob["model"]
        if m.features != feature_names():
            raise ValueError("this model was trained with a different feature set: retrain it")
        return m


def _choose_threshold(p: np.ndarray, r: np.ndarray, min_share: float = 0.2, min_n: int = 20) -> float | None:
    """Threshold maximising mean net R of the approved ideas on the calibration block, keeping at least `min_share` of them."""
    best, best_t = r.mean() if len(r) else 0.0, None
    for t in np.unique(np.round(np.quantile(p, np.linspace(0.2, 0.8, 13)), 4)):
        sel = p >= t
        if sel.sum() >= max(min_n, int(min_share * len(p))) and r[sel].mean() > best + 1e-9:
            best, best_t = float(r[sel].mean()), float(t)
    return best_t


def fit_quality_model(df: pd.DataFrame, calib_frac: float = 0.25, seed: int = 7) -> QualityModel | None:
    """Train on the older part, calibrate and pick the threshold on the newer part (purged by outcome time). None if there is not enough data."""
    feats = feature_names()
    df = df.sort_values("ts", kind="stable")
    cut = int(len(df) * (1 - calib_frac))
    if cut < 60 or len(df) - cut < 30:
        return None
    c0 = int(df["ts"].iloc[cut])
    fit_df = df.iloc[:cut]
    fit_df = fit_df[fit_df["end_ts"] <= c0]
    cal_df = df.iloc[cut:]
    y_fit = (fit_df["r_net"] > 0).astype(int).to_numpy()
    if len(np.unique(y_fit)) < 2 or len(fit_df) < 50:
        return None
    clf = _new_clf(seed).fit(fit_df[feats], y_fit)
    p_cal_raw = clf.predict_proba(cal_df[feats])[:, 1]
    y_cal = (cal_df["r_net"] > 0).astype(int).to_numpy()
    cal = Calibrator().fit(p_cal_raw, y_cal)
    p_cal = cal.transform(p_cal_raw)
    thr = _choose_threshold(p_cal, cal_df["r_net"].to_numpy(float))
    return QualityModel(feats, clf, cal, thr, float(y_fit.mean()), len(df), int(df["end_ts"].max()))


# ------------------------------------------------------------------------------------------------ evaluation
@dataclass
class QualityReport:
    n_rows: int
    n_oos: int
    folds_run: int
    base_rate: float | None = None
    auc: float | None = None
    auc_lo95: float | None = None
    brier: float | None = None
    brier_baseline: float | None = None
    ece: float | None = None
    reliability: list[dict[str, float]] = field(default_factory=list)
    approved_share: float | None = None
    mean_r_all: float | None = None
    mean_r_approved: float | None = None
    uplift_r: float | None = None
    uplift_lo95: float | None = None
    p_uplift_positive: float | None = None
    uplift_confidence_baseline: float | None = None
    useful: bool = False
    reasons: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _ece(p: np.ndarray, y: np.ndarray, bins: int = 10) -> tuple[float, list[dict[str, float]]]:
    edges = np.linspace(0, 1, bins + 1)
    idx = np.clip(np.digitize(p, edges[1:-1]), 0, bins - 1)
    rows, ece = [], 0.0
    for b in range(bins):
        m = idx == b
        if m.sum() == 0:
            continue
        rows.append({"bin": b, "n": int(m.sum()), "mean_p": float(p[m].mean()), "freq": float(y[m].mean())})
        ece += m.sum() / len(p) * abs(p[m].mean() - y[m].mean())
    return float(ece), rows


def evaluate_quality(df: pd.DataFrame, n_folds: int = 4, min_oos: int = 150, min_train: int = 200, seed: int = 7, n_boot: int = 1000) -> QualityReport:
    """Forward-chaining out-of-sample evaluation. `df` needs ts, end_ts, r_net and the feature columns (see research.collect_signals)."""
    feats = feature_names()
    df = df.sort_values("ts", kind="stable").reset_index(drop=True)
    rep = QualityReport(len(df), 0, 0)
    if len(df) < min_train + min_oos // 2:
        rep.reasons.append(f"only {len(df)} resolved ideas: not enough to train and test a model")
        return rep
    edges = np.linspace(0, len(df), n_folds + 2).astype(int)
    oos: list[pd.DataFrame] = []
    for k in range(1, n_folds + 1):
        b0, b1 = edges[k], edges[k + 1]
        if b1 <= b0:
            continue
        t0 = int(df["ts"].iloc[b0])
        pool = df[(df["end_ts"] <= t0) & (df.index < b0)]
        if len(pool) < min_train:
            continue
        m = fit_quality_model(pool, seed=seed)
        if m is None:
            continue
        te = df.iloc[b0:b1].copy()
        te["p"] = m.predict(te)
        te["approved"] = [m.approves(p) for p in te["p"]]
        te["base"] = m.base_rate
        oos.append(te)
        rep.folds_run += 1
    if not oos:
        rep.reasons.append("no fold had enough already-resolved history to train on")
        return rep
    o = pd.concat(oos)
    rep.n_oos = len(o)
    y = (o["r_net"] > 0).astype(int).to_numpy()
    p = o["p"].to_numpy(float)
    r = o["r_net"].to_numpy(float)
    ap = o["approved"].to_numpy(bool)
    rep.base_rate = float(y.mean())
    rep.brier, rep.brier_baseline = float(brier_score_loss(y, p)), float(brier_score_loss(y, o["base"].to_numpy(float)))
    rep.ece, rep.reliability = _ece(p, y)
    rng = np.random.default_rng(seed)
    if len(np.unique(y)) == 2:
        rep.auc = float(roc_auc_score(y, p))
        aucs = []
        for _ in range(min(n_boot, 400)):
            ii = rng.integers(0, len(y), len(y))
            if len(np.unique(y[ii])) == 2:
                aucs.append(roc_auc_score(y[ii], p[ii]))
        rep.auc_lo95 = float(np.percentile(aucs, 2.5)) if aucs else None
    rep.approved_share = float(ap.mean())
    rep.mean_r_all = float(r.mean())
    rep.mean_r_approved = float(r[ap].mean()) if ap.any() else None
    # bootstrap of the uplift 'approved minus all' on the same resample (paired)
    ups = []
    conf = o["confidence"].to_numpy(float)
    for _ in range(n_boot):
        ii = rng.integers(0, len(r), len(r))
        if ap[ii].any():
            ups.append(r[ii][ap[ii]].mean() - r[ii].mean())
    if ups:
        rep.uplift_r = float(np.mean(ups))
        rep.uplift_lo95 = float(np.percentile(ups, 2.5))
        rep.p_uplift_positive = float(np.mean(np.asarray(ups) > 0))
    if ap.any() and 0 < ap.mean() < 1:                                        # baseline: same share, chosen by the strategies' own confidence
        thr = np.quantile(conf, 1 - ap.mean())
        sel = conf >= thr
        if sel.any():
            rep.uplift_confidence_baseline = float(r[sel].mean() - r.mean())
    # verdict
    if rep.n_oos < min_oos:
        rep.reasons.append(f"only {rep.n_oos} out-of-sample ideas (need {min_oos})")
    if rep.auc_lo95 is None or rep.auc_lo95 <= 0.5:
        rep.reasons.append(f"ranking not shown to beat chance (AUC {rep.auc if rep.auc is None else round(rep.auc, 3)}, lower bound {rep.auc_lo95 if rep.auc_lo95 is None else round(rep.auc_lo95, 3)})")
    if rep.brier >= rep.brier_baseline:
        rep.reasons.append(f"probabilities no better than the base rate (Brier {rep.brier:.4f} vs {rep.brier_baseline:.4f})")
    if rep.approved_share is None or rep.approved_share < 0.10:
        rep.reasons.append("the model approves almost nothing (<10% of ideas)")
    if rep.uplift_lo95 is None or rep.uplift_lo95 <= 0:
        rep.reasons.append("approved ideas are not shown to beat the unfiltered mean net R (95% lower bound <= 0)")
    if rep.uplift_r is not None and rep.uplift_confidence_baseline is not None and rep.uplift_r <= rep.uplift_confidence_baseline:
        rep.reasons.append("no better than filtering by the strategies' own confidence score")
    rep.useful = not rep.reasons
    return rep


class QualityScorer:
    """Live/backtest hook. `p(sig, snap, cost_frac)` -> calibrated probability, or None when the model is not deployed or the features are unusable."""

    def __init__(self, model: QualityModel | None, deployed: bool = False):
        self.model, self.deployed = model, bool(deployed and model is not None)

    def p(self, sig: Any, snap: Any, cost_frac: float) -> float | None:
        if not self.deployed:
            return None
        from .features import signal_features
        try:
            return float(self.model.predict_one(signal_features(sig, snap, cost_frac)))   # type: ignore[union-attr]
        except Exception:                                                                    # a broken model must never block or alter trading
            return None


def model_path(root: str | Path, version: int) -> Path:
    return Path(root) / "models" / f"quality_v{version}.joblib"


def now_ms() -> int:
    return int(time.time() * 1000)
