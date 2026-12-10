"""MarketSnapshot: everything a strategy / brain / decision engine may know about one symbol at one instant.

Built from CLOSED candles only (as-of `ts`). Strategies receive this object and nothing else: no connector, no keys.
"""
from __future__ import annotations

from dataclasses import dataclass, field

from .analysis.mtf import MTFContext, TFView
from .analysis.orderflow import FlowSummary
from .analysis.regime import RegimeState
from .data.quality import DQReport
from .types import Instrument, MovePhase


@dataclass
class DerivStats:
    """Real derivatives data. Fields stay None when no real provider supplied them (never fabricated)."""
    ts: int = 0
    funding_rate: float | None = None             # per funding interval
    funding_pctile: float | None = None           # percentile of the current rate vs its own history (0..1)
    open_interest: float | None = None
    oi_change_1h_pct: float | None = None
    liq_long_usd_15m: float | None = None
    liq_short_usd_15m: float | None = None
    liq_baseline_usd_15m: float | None = None     # typical 15m liquidation volume
    liq_window_min: int = 15                      # real width of the liquidation buckets above (the names say 15m; hourly history sets 60)


@dataclass
class MarketSnapshot:
    symbol: str
    ts: int
    views: dict[str, TFView]
    mtf: MTFContext
    regime: RegimeState
    instrument: Instrument
    dq: DQReport = field(default_factory=DQReport)
    flow: FlowSummary | None = None
    derivs: DerivStats | None = None
    phase: MovePhase = MovePhase.NONE
    phase_direction: int = 0              # +1/-1: direction of the move the phase refers to
    spread_pct: float = 0.05
    news_blocked: bool = False

    def v(self, tf: str) -> TFView | None:
        v = self.views.get(tf)
        return v if v is not None and v.ready(30) else None

    @property
    def price(self) -> float:
        for tf in ("1m", "5m", "15m", "1h"):
            if tf in self.views:
                return self.views[tf].price
        return float("nan")

    def available_data(self) -> set[str]:
        have = {"candles"}
        if self.flow is not None:
            have |= {"book", "trades"}
        if self.derivs is not None:
            if self.derivs.funding_rate is not None:
                have.add("funding")
            if self.derivs.open_interest is not None:
                have.add("open_interest")
            if self.derivs.liq_long_usd_15m is not None:
                have.add("liquidations")
        return have
