"""Strategy contract. A strategy turns a MarketSnapshot into normalised Signals. It never sends orders,
never sees an exchange or an API key, and must declare the data it needs (`requires`)."""
from __future__ import annotations

import abc
from typing import Any

import numpy as np

from ..analysis.mtf import TFView
from ..snapshot import MarketSnapshot
from ..types import Direction, Regime, Signal


class Strategy(abc.ABC):
    id: str = ""
    brain: str = "technical"
    family: str = ""                               # information family: strategies of one family are ONE independent opinion
    signal_tf: str = "15m"
    requires: tuple[str, ...] = ()
    favorable: frozenset[Regime] = frozenset()
    unfavorable: frozenset[Regime] = frozenset({Regime.EXCEPTIONAL, Regime.DISORDERLY, Regime.LOW_LIQUIDITY})
    default_params: dict[str, Any] = {}
    features: frozenset[str] = frozenset()
    rr_targets: tuple[float, ...] = (2.0, 3.0)
    max_bars_in_trade: int = 48                    # time stop, in signal-timeframe bars
    prefers_limit: bool = False

    def __init__(self, params: dict[str, Any] | None = None):
        self.params = {**self.default_params, **(params or {})}
        tf = self.params.get("signal_tf")
        if tf:                                       # e.g. run a strategy on 1h/4h where stops are wide relative to fees
            if tf not in ("5m", "15m", "1h", "4h"):
                raise ValueError(f"{self.id}: unsupported signal_tf {tf!r}")
            self.signal_tf = str(tf)

    # ---- availability
    def missing_data(self, available: set[str]) -> list[str]:
        return [r for r in self.requires if r not in available]

    # ---- public entry point
    def evaluate(self, snap: MarketSnapshot) -> list[Signal]:
        if self.missing_data(snap.available_data()):
            return []
        v = snap.v(self.signal_tf)
        if v is None or not v.ready(60):
            return []
        out = []
        for s in self._evaluate(snap, v):
            fit = 0.1 if snap.regime.primary in self.favorable else (-0.25 if snap.regime.primary in self.unfavorable else 0.0)
            s.confidence = float(np.clip((s.confidence + fit) * snap.dq.score, 0.0, 1.0))
            s.data_quality = snap.dq.score
            s.tags.setdefault("regime", snap.regime.primary.value)
            s.tags.setdefault("max_bars", self.max_bars_in_trade)
            s.brain, s.features_used = self.brain, self.features | s.features_used
            s.prefers_limit = s.prefers_limit or self.prefers_limit
            out.append(s)
        return out

    @abc.abstractmethod
    def _evaluate(self, snap: MarketSnapshot, v: TFView) -> list[Signal]: ...

    def exit_check(self, direction: int, snap: MarketSnapshot) -> str | None:
        """Strategy-specific invalidation for an open position. None = keep."""
        return None

    # ---- helpers
    def build(self, snap: MarketSnapshot, v: TFView, d: int, entry: float, stop: float, conf: float, why: str, invalid: str,
              targets: tuple[float, ...] | None = None, zone: tuple[float, float] | None = None, extra: set[str] | None = None,
              limit: bool = False, tags: dict[str, Any] | None = None) -> Signal | None:
        atr = v.atr
        risk = abs(entry - stop)
        if np.isnan(entry) or np.isnan(stop) or np.isnan(atr) or atr <= 0:
            return None
        if (d > 0 and stop >= entry) or (d < 0 and stop <= entry):
            return None
        if risk < 0.3 * atr or risk > 6.0 * atr:                      # absurdly tight or wide stops are rejected, not "fixed"
            return None
        tg = targets if targets is not None else tuple(entry + d * risk * m for m in self.rr_targets)
        tg = tuple(t for t in tg if (t - entry) * d > 0)
        if not tg:
            return None
        lo, hi = zone if zone else (entry, entry)
        return Signal(strategy_id=self.id, symbol=snap.symbol, direction=Direction(d), timeframe=self.signal_tf, ts=snap.ts, entry_ref=float(entry),
                      entry_low=float(min(lo, hi)), entry_high=float(max(lo, hi)), stop=float(stop), targets=tuple(float(t) for t in tg),
                      confidence=float(conf), invalidation=invalid, rationale=why, brain=self.brain, features_used=frozenset(extra or ()),
                      prefers_limit=limit, tags=dict(tags or {}))

    @staticmethod
    def conf(base: float, *bonuses: float) -> float:
        return float(np.clip(base + sum(bonuses), 0.0, 0.95))

    @staticmethod
    def rsi_ok(r: float, lo: float, hi: float) -> bool:
        return not np.isnan(r) and lo <= r <= hi


def sgn(x: float) -> int:
    return 1 if x > 0 else (-1 if x < 0 else 0)
