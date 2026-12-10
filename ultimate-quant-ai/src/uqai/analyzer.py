"""Analyzer: candles -> MarketSnapshot, causally.

One instance per symbol. The same object serves live trading (fed with freshly fetched candles) and the backtester
(fed once with the whole history and asked for snapshots at successive instants): `snapshot(now)` only ever looks at
candles that are CLOSED at `now`, so the two can't disagree and a backtest cannot see the future.

Regime hysteresis is counted in closed regime-timeframe bars (1h), not in calls, so a 60-second live loop and a 15-minute
backtest step classify identically.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .analysis.mtf import TFFrame, TFView, build_frames, mtf_context
from .analysis.orderflow import FlowSummary
from .analysis.regime import RegimeState, RegimeTracker, classify
from .config import IndicatorParams, RiskLimits
from .data.quality import DQReport, check_candles, staleness
from .scanner import detect_phase
from .snapshot import DerivStats, MarketSnapshot
from .types import Instrument, MovePhase, Regime

REQUIRED_TFS = ("15m", "1h")           # a snapshot without these is not tradable; other timeframes only add context


class Analyzer:
    def __init__(self, inst: Instrument, params: IndicatorParams | None = None, limits: RiskLimits | None = None, dq_window: int = 300):
        self.inst, self.params, self.limits = inst, params or IndicatorParams(), limits or RiskLimits()
        self.raw: dict[str, pd.DataFrame] = {}
        self.frames: dict[str, TFFrame] = {}
        self.tracker = RegimeTracker()
        self.dq_window = dq_window
        self._regime_bar = -1
        self._dq_cache: dict[str, tuple[int, DQReport]] = {}
        self.last_snapshot_ts = 0

    # ------------------------------------------------------------------ data
    def load(self, candles: dict[str, pd.DataFrame]) -> None:
        """(Re)build every timeframe frame from `candles`. Features are causal, so a frame built on the full history gives the same
        value at bar i as a frame built on the history truncated at i (verified by the analysis test-suite)."""
        self.raw = {tf: df for tf, df in candles.items() if df is not None and len(df) > 0}
        self.frames = build_frames(self.raw, self.params)
        self._dq_cache.clear()

    def closed(self, tf: str, now_ms: int) -> pd.DataFrame | None:
        fr = self.frames.get(tf)
        if fr is None:
            return None
        i = fr.pos_at(now_ms)
        return None if i < 0 else self.raw[tf].iloc[: i + 1]

    # ------------------------------------------------------------------ snapshot
    def snapshot(self, now_ms: int, *, spread_pct: float = 0.05, depth_notional: float | None = None, flow: FlowSummary | None = None,
                 derivs: DerivStats | None = None, news_blocked: bool = False, check_staleness: bool = True) -> MarketSnapshot | None:
        views: dict[str, TFView] = {}
        for tf, fr in self.frames.items():
            v = fr.view_at(now_ms)
            if v is not None:
                views[tf] = v
        if not all(tf in views for tf in REQUIRED_TFS):
            return None
        dq = DQReport()
        for tf, v in views.items():
            rep = self._dq(tf, v.i, now_ms, check_staleness)
            if tf in REQUIRED_TFS:
                dq.merge(rep)
            else:                                                   # context timeframes can only lower confidence, never block
                for m in rep.critical:
                    dq.warn(m, 0.1)
                dq.warnings += rep.warnings
        regime = self._regime(now_ms, views, spread_pct, depth_notional)
        v15 = views["15m"]
        ph = detect_phase(v15) if v15.ready(30) else None
        return MarketSnapshot(symbol=self.inst.symbol, ts=now_ms, views=views, mtf=mtf_context(views), regime=regime, instrument=self.inst, dq=dq, flow=flow,
                              derivs=derivs, phase=ph.phase if ph else MovePhase.NONE, phase_direction=ph.direction if ph else 0, spread_pct=spread_pct,
                              news_blocked=news_blocked)

    def _dq(self, tf: str, i: int, now_ms: int, check_staleness: bool) -> DQReport:
        """Structural checks run once per closed bar (cached); the clock-dependent staleness check runs every call."""
        hit = self._dq_cache.get(tf)
        if hit is None or hit[0] != i:
            win = self.raw[tf].iloc[max(0, i - self.dq_window + 1): i + 1]
            hit = (i, check_candles(win, tf, now_ms, check_staleness=False))
            self._dq_cache[tf] = hit
        base = hit[1]
        rep = DQReport(base.ok, base.score, list(base.critical), list(base.warnings))
        if check_staleness:
            st = staleness(tf, int(self.frames[tf].open_ms[i]), now_ms)
            if not st.ok:
                for m in st.critical:
                    rep.fail(m)
        return rep

    def _regime(self, now_ms: int, views: dict[str, TFView], spread_pct: float, depth_notional: float | None) -> RegimeState:
        v1h, v4h = views["1h"], views.get("4h")
        if not v1h.ready(30):
            return RegimeState(Regime.UNDETERMINED, 0.0, now_ms, now_ms)
        kw = dict(spread_pct=spread_pct, depth_notional=depth_notional, max_spread_pct=self.limits.max_spread_pct)
        htf = v4h.row if v4h is not None and v4h.ready(30) else None
        cur = self.tracker.state
        immediate = classify(v1h.row, htf, **kw)[0] in RegimeTracker.IMMEDIATE        # type: ignore[arg-type]
        if v1h.i != self._regime_bar or immediate or cur is None or cur.primary in RegimeTracker.IMMEDIATE:
            self._regime_bar = v1h.i
            return self.tracker.update(now_ms, v1h.row, htf, **kw)                    # type: ignore[arg-type]
        return cur

    # ------------------------------------------------------------------ helpers used by the cycle
    def atr_pct_1h(self, now_ms: int) -> float | None:
        fr = self.frames.get("1h")
        v = fr.view_at(now_ms) if fr else None
        if v is None or not v.ready(30):
            return None
        a, p = v.atr, v.price
        return float(a / p * 100) if p > 0 and np.isfinite(a) else None

    def atr_pctile_1h(self, now_ms: int) -> float | None:
        fr = self.frames.get("1h")
        v = fr.view_at(now_ms) if fr else None
        if v is None or not v.ready(30):
            return None
        x = v.get("atr_pctile")
        return float(x) if np.isfinite(x) else None

    def closes(self, tf: str, now_ms: int, n: int = 400) -> pd.Series | None:
        d = self.closed(tf, now_ms)
        return None if d is None else d["close"].iloc[-n:]
