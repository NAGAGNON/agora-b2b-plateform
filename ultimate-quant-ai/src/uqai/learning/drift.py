"""Drift detection. A model or strategy that worked can stop working; the point is to notice with numbers, not feelings.

* feature drift: Population Stability Index between the training distribution and recent data (0.10 watch, 0.25 act);
* concept drift on the outcome stream: Page-Hinkley test for a DROP in mean net R;
* calibration drift: recent Brier score / ECE of the model's own probabilities against what happened.
A drift alarm never changes trading by itself except to REMOVE something (degrade a model / suspend a strategy): it can only make the bot more cautious.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Iterable, Sequence

import numpy as np
import pandas as pd


def psi(reference: Sequence[float], current: Sequence[float], bins: int = 10, eps: float = 1e-4) -> float:
    ref = np.asarray(reference, float)
    cur = np.asarray(current, float)
    ref, cur = ref[~np.isnan(ref)], cur[~np.isnan(cur)]
    if len(ref) < 30 or len(cur) < 30:
        return float("nan")
    edges = np.unique(np.quantile(ref, np.linspace(0, 1, bins + 1)))
    if len(edges) < 3:
        return 0.0
    edges[0], edges[-1] = -np.inf, np.inf
    p = np.histogram(ref, edges)[0] / len(ref) + eps
    q = np.histogram(cur, edges)[0] / len(cur) + eps
    return float(np.sum((q - p) * np.log(q / p)))


@dataclass
class FeatureDrift:
    psi: dict[str, float]
    watch: list[str] = field(default_factory=list)
    alert: list[str] = field(default_factory=list)


def feature_drift(ref: pd.DataFrame, cur: pd.DataFrame, cols: Iterable[str], watch: float = 0.10, alert: float = 0.25) -> FeatureDrift:
    out = {c: psi(ref[c].to_numpy(float), cur[c].to_numpy(float)) for c in cols if c in ref and c in cur}
    return FeatureDrift(out, [c for c, v in out.items() if not np.isnan(v) and watch <= v < alert], [c for c, v in out.items() if not np.isnan(v) and v >= alert])


class PageHinkley:
    """Detects a sustained DECREASE of the mean of a stream (here: net R per trade).

    Thresholds are in units of the stream's own standard deviation, so the same settings work for a calm and for a noisy strategy.
    `delta` is the drift tolerated before it counts as degradation; `lam` the alarm level. On a stationary stream the false-alarm
    probability is about exp(-2*delta*lam) (here ~0.05%); a drop of one standard deviation is flagged within a few tens of trades."""

    def __init__(self, delta: float = 0.15, lam: float = 25.0, min_n: int = 20):
        self.delta, self.lam, self.min_n = delta, lam, min_n
        self.n, self.mean, self._m2 = 0, 0.0, 0.0
        self.cum, self.cum_max = 0.0, 0.0
        self.alarm = False

    def update(self, x: float) -> bool:
        self.n += 1
        d = x - self.mean
        self.mean += d / self.n
        self._m2 += d * (x - self.mean)
        sd = max((self._m2 / max(1, self.n - 1)) ** 0.5, 1e-9)
        self.cum += (x - self.mean) / sd + self.delta          # >= 0 on average while the stream sits at its own running mean
        self.cum_max = max(self.cum_max, self.cum)
        if self.n >= self.min_n and self.cum_max - self.cum > self.lam:
            self.alarm = True
        return self.alarm


def concept_drift(r_stream: Sequence[float], delta: float = 0.15, lam: float = 25.0) -> dict[str, float | bool | int | None]:
    ph = PageHinkley(delta, lam)
    at = None
    for i, x in enumerate(r_stream):
        if ph.update(float(x)) and at is None:
            at = i
    return {"alarm": ph.alarm, "alarm_index": at, "n": len(r_stream), "mean_r": float(np.mean(r_stream)) if len(r_stream) else None}


def calibration_drift(p: Sequence[float], y: Sequence[int], ref_brier: float, ref_ece: float | None = None, tol: float = 0.03, min_n: int = 50) -> dict[str, float | bool | None]:
    p, y = np.asarray(p, float), np.asarray(y, float)
    if len(p) < min_n:
        return {"drifted": False, "brier": None, "ece": None, "n": len(p), "reason": f"only {len(p)} recent predictions (need {min_n})"}
    brier = float(np.mean((p - y) ** 2))
    bins = np.clip((p * 10).astype(int), 0, 9)
    ece = float(sum((bins == b).mean() * abs(p[bins == b].mean() - y[bins == b].mean()) for b in range(10) if (bins == b).any()))
    drifted = brier > ref_brier + tol or (ref_ece is not None and ece > ref_ece + 2 * tol)
    return {"drifted": bool(drifted), "brier": brier, "ece": ece, "n": len(p)}
