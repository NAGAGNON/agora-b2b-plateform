"""Multi-timeframe frames and as-of snapshots.

`TFFrame` holds a fully computed (causal) feature frame + zones for one timeframe. `view_at(now)`
returns the last CLOSED candle as of `now` - identical code path for live trading and backtests, which
is what guarantees there is no look-ahead in backtests.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd

from ..config import IndicatorParams
from ..timeframes import asof_pos, index_ms
from ..types import TF_ORDER
from . import advanced as adv
from .indicators import compute_features
from .price_action import price_action
from .structure import StructureResult, market_structure


@dataclass
class TFFrame:
    tf: str
    df: pd.DataFrame                     # OHLCV + indicators + price-action + structure columns
    structure: StructureResult
    zones: list[adv.Zone]
    params: IndicatorParams
    open_ms: np.ndarray = field(default=None, repr=False)  # type: ignore[assignment]

    def __post_init__(self) -> None:
        if self.open_ms is None:
            self.open_ms = index_ms(self.df.index)

    def col(self, name: str) -> np.ndarray | None:
        """Numpy view of one column (cached): strategies read hundreds of values per cycle, and DataFrame.__getitem__ is far too slow for that.
        The frame is immutable after construction, so the cache cannot go stale."""
        cache = self.__dict__.setdefault("_cols", {})
        if name not in cache:
            cache[name] = self.df[name].to_numpy() if name in self.df.columns else None
        return cache[name]

    def pos_at(self, now_ms: int) -> int:
        return asof_pos(self.df, self.tf, now_ms)

    def view_at(self, now_ms: int) -> "TFView | None":
        i = self.pos_at(now_ms)
        return TFView(self, i) if i >= 0 else None


@dataclass
class TFView:
    frame: TFFrame
    i: int

    @property
    def tf(self) -> str:
        return self.frame.tf

    @property
    def row(self) -> pd.Series:
        r = self.__dict__.get("_row")
        if r is None:
            r = self.__dict__["_row"] = self.frame.df.iloc[self.i]
        return r

    def prev(self, k: int = 1) -> pd.Series | None:
        return self.frame.df.iloc[self.i - k] if self.i - k >= 0 else None

    def __getitem__(self, key: str) -> Any:
        c = self.frame.col(key)
        if c is None:
            raise KeyError(key)
        return c[self.i]

    def get(self, key: str, default: Any = np.nan) -> Any:
        c = self.frame.col(key)
        return default if c is None else c[self.i]

    def window(self, n: int) -> pd.DataFrame:
        return self.frame.df.iloc[max(0, self.i - n + 1): self.i + 1]

    def zones(self, kinds: tuple[str, ...] | None = None, max_age: int | None = None) -> list[adv.Zone]:
        return adv.active_zones(self.frame.zones, self.i, kinds, max_age)

    @property
    def close_ms(self) -> int:
        from ..timeframes import tf_ms
        return int(self.frame.open_ms[self.i]) + tf_ms(self.tf)

    @property
    def price(self) -> float:
        return float(self.frame.col("close")[self.i])

    @property
    def atr(self) -> float:
        return float(self.frame.col("atr")[self.i])

    def ready(self, min_bars: int = 60) -> bool:
        return self.i >= min_bars and not np.isnan(self.get("ema50")) and not np.isnan(self.get("atr"))


def build_tf_frame(candles: pd.DataFrame, tf: str, params: IndicatorParams | None = None) -> TFFrame:
    params = params or IndicatorParams()
    f = compute_features(candles, params)
    pa = price_action(f, params.impulse_atr)
    st = market_structure(f, params.swing_k)
    df = pd.concat([f, pa, st.cols], axis=1)
    zones = adv.find_fvgs(f, params.fvg_min_atr) + adv.find_order_blocks(f, st.cols, params.impulse_atr) + adv.find_supply_demand(f)
    return TFFrame(tf, df, st, zones, params)


def build_frames(candles: dict[str, pd.DataFrame], params: IndicatorParams | None = None) -> dict[str, TFFrame]:
    return {tf: build_tf_frame(df, tf, params) for tf, df in candles.items() if len(df) > 0}


# ---------------------------------------------------------------- multi-timeframe context

GROUPS = {"micro": ("1m", "5m"), "signal": ("15m",), "macro": ("1h", "4h")}
TF_WEIGHT = {"1m": 0.5, "5m": 0.75, "15m": 1.0, "1h": 1.25, "4h": 1.5}


def tf_bias(v: TFView) -> float:
    """Directional bias of one timeframe in [-1, 1] from price vs EMAs, MACD and DI (not independent signals:
    they are blended into ONE bias value, which is what we count)."""
    r = v.row
    parts = [np.sign(r["close"] - r["ema50"]), np.sign(r["ema20"] - r["ema50"]), np.sign(r["macd_hist"])]
    if r["adx"] >= 20:
        parts.append(np.sign(r["pdi"] - r["mdi"]))
    parts = [p for p in parts if not np.isnan(p)]
    return float(np.mean(parts)) if parts else 0.0


@dataclass
class MTFContext:
    bias: dict[str, float]
    group_bias: dict[str, float]
    divergences: list[tuple[str, str]]
    htf_bias: float
    signal_bias: float
    micro_bias: float

    def independent_confirmations(self, direction: int) -> int:
        """Number of independent GROUPS (micro/signal/macro) agreeing with `direction`.
        1m+5m (or 1h+4h) agreeing counts once: they are highly correlated, not separate evidence."""
        return sum(1 for g in self.group_bias.values() if g * direction >= 0.34)

    def htf_aligned(self, direction: int) -> bool:
        return self.htf_bias * direction >= 0.0


def mtf_context(views: dict[str, TFView]) -> MTFContext:
    bias = {tf: tf_bias(v) for tf, v in views.items() if v.ready(30)}
    gb: dict[str, float] = {}
    for g, tfs in GROUPS.items():
        vals = [(bias[t], TF_WEIGHT[t]) for t in tfs if t in bias]
        gb[g] = float(sum(b * w for b, w in vals) / sum(w for _, w in vals)) if vals else 0.0
    div = []
    tfs = [t for t in TF_ORDER if t in bias]
    for a in range(len(tfs)):
        for b in range(a + 1, len(tfs)):
            if bias[tfs[a]] * bias[tfs[b]] < 0 and min(abs(bias[tfs[a]]), abs(bias[tfs[b]])) >= 0.5:
                div.append((tfs[a], tfs[b]))
    return MTFContext(bias, gb, div, gb.get("macro", 0.0), gb.get("signal", 0.0), gb.get("micro", 0.0))
