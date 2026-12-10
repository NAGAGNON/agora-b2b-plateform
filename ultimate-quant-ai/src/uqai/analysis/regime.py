"""Market Regime Engine: rule-based, explainable, with confidence, start time, duration and history.

Deterministic on purpose: the regime gates strategies and risk, so it must not be a black box.
(An ML model may *agree/disagree* with it as a diagnostic - see uqai.ml - but never overrides it.)
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from ..types import Regime


@dataclass
class RegimeState:
    primary: Regime
    confidence: float
    ts: int
    since: int
    secondary: list[Regime] = field(default_factory=list)
    drivers: dict[str, float] = field(default_factory=dict)

    @property
    def duration_s(self) -> float:
        return max(0.0, (self.ts - self.since) / 1000.0)

    def tradable_for_trend(self) -> bool:
        return self.primary in (Regime.TREND_UP, Regime.TREND_DOWN, Regime.EXPANSION)


def _g(row: pd.Series, k: str, default: float = np.nan) -> float:
    v = row.get(k, default)
    return default if v is None else float(v)


def classify(row: pd.Series, row_htf: pd.Series | None = None, spread_pct: float | None = None,
             depth_notional: float | None = None, max_spread_pct: float = 0.30, min_depth: float = 0.0) -> tuple[Regime, float, list[Regime], dict[str, float]]:
    """Classify from the *last closed* feature row of the regime timeframe (1h) with optional 4h context."""
    adx, pdi, mdi = _g(row, "adx"), _g(row, "pdi"), _g(row, "mdi")
    er = _g(row, "er")
    atrp, atr_ratio, bwp = _g(row, "atr_pctile"), _g(row, "atr_ratio"), _g(row, "bw_pctile")
    rvol = _g(row, "rvol")
    c, e20, e50, e200 = _g(row, "close"), _g(row, "ema20"), _g(row, "ema50"), _g(row, "ema200")
    atr = _g(row, "atr")
    ret1 = abs(_g(row, "ret1", 0.0))
    drivers = {"adx": adx, "er": er, "atr_pctile": atrp, "atr_ratio": atr_ratio, "bw_pctile": bwp, "rvol": rvol}
    sec: list[Regime] = []
    if not np.isnan(atrp):
        if atrp >= 0.80:
            sec.append(Regime.HIGH_VOL)
        elif atrp <= 0.20:
            sec.append(Regime.LOW_VOL)
    # 1) exceptional conditions
    if (not np.isnan(atr) and atr > 0 and c > 0 and ret1 * c / atr >= 4.0) or (atrp >= 0.99 and atr_ratio >= 2.0):
        return Regime.EXCEPTIONAL, 0.9, sec, drivers
    # 2) liquidity
    if (spread_pct is not None and spread_pct > max_spread_pct) or (depth_notional is not None and depth_notional < min_depth):
        drivers["spread_pct"] = spread_pct if spread_pct is not None else np.nan
        return Regime.LOW_LIQUIDITY, 0.8, sec, drivers
    if np.isnan(adx) or np.isnan(e50):
        return Regime.UNDETERMINED, 0.0, sec, drivers
    # 3) disorderly: violent but directionless
    if atrp >= 0.85 and er < 0.20:
        return Regime.DISORDERLY, min(1.0, 0.5 + atrp - er), sec, drivers
    # 4) compression / expansion
    if bwp <= 0.15 and bool(row.get("squeeze", False)):
        return Regime.COMPRESSION, 0.7 + 0.3 * (0.15 - bwp) / 0.15, sec, drivers
    # 5) trends
    up = adx >= 22 and pdi > mdi and e20 > e50 and c > e50
    dn = adx >= 22 and mdi > pdi and e20 < e50 and c < e50
    if up or dn:
        conf = min(1.0, adx / 40.0)
        if not np.isnan(e200):
            conf = min(1.0, conf + (0.15 if ((up and e50 > e200) or (dn and e50 < e200)) else -0.1))
        if row_htf is not None:
            hb = np.sign(_g(row_htf, "close") - _g(row_htf, "ema50", np.nan))
            if (up and hb < 0) or (dn and hb > 0):
                conf *= 0.7
                drivers["htf_conflict"] = 1.0
        return (Regime.TREND_UP if up else Regime.TREND_DOWN), float(max(0.2, conf)), sec, drivers
    if atr_ratio >= 1.4 and rvol >= 1.3:
        return Regime.EXPANSION, 0.6, sec, drivers
    if adx < 20 and er < 0.35:
        return Regime.RANGE, float(min(1.0, 0.5 + (20 - adx) / 40 + (0.35 - er))), sec, drivers
    if Regime.HIGH_VOL in sec:
        return Regime.HIGH_VOL, 0.5, sec, drivers
    if Regime.LOW_VOL in sec:
        return Regime.LOW_VOL, 0.5, sec, drivers
    return Regime.UNDETERMINED, 0.3, sec, drivers


class RegimeTracker:
    """Adds hysteresis, start time, duration and history on top of `classify`."""

    IMMEDIATE = {Regime.EXCEPTIONAL, Regime.LOW_LIQUIDITY, Regime.DISORDERLY}

    def __init__(self, confirm: int = 2, history: int = 500):
        self.confirm = confirm
        self.state: RegimeState | None = None
        self._cand: tuple[Regime, int] | None = None
        self.history: deque[RegimeState] = deque(maxlen=history)

    def update(self, ts: int, row: pd.Series, row_htf: pd.Series | None = None, **kw) -> RegimeState:
        reg, conf, sec, drv = classify(row, row_htf, **kw)
        if self.state is None:
            self.state = RegimeState(reg, conf, ts, ts, sec, drv)
            self.history.append(self.state)
            return self.state
        cur = self.state
        if reg == cur.primary:
            self._cand = None
            self.state = RegimeState(reg, conf, ts, cur.since, sec, drv)
            return self.state
        if reg in self.IMMEDIATE or cur.primary in (Regime.UNDETERMINED,):
            self._switch(ts, reg, conf, sec, drv)
            return self.state
        if self._cand and self._cand[0] == reg:
            self._cand = (reg, self._cand[1] + 1)
        else:
            self._cand = (reg, 1)
        if self._cand[1] >= self.confirm:
            self._switch(ts, reg, conf, sec, drv)
        else:
            self.state = RegimeState(cur.primary, cur.confidence * 0.95, ts, cur.since, cur.secondary, cur.drivers)
        return self.state

    def _switch(self, ts: int, reg: Regime, conf: float, sec: list[Regime], drv: dict[str, float]) -> None:
        self.state = RegimeState(reg, conf, ts, ts, sec, drv)
        self.history.append(self.state)
        self._cand = None
