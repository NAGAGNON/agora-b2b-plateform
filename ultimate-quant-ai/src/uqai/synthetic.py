"""SYNTHETIC market generator - for unit tests and engine smoke tests ONLY.

It is never used by the trading runtime, never fed to the scanner/exchange layer in paper or live mode,
and any backtest that uses it is labelled `synthetic=True`. Results on it prove the plumbing works,
not that any strategy has an edge.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from .timeframes import OHLCV
from .types import TF_SECONDS


def gen_candles(n: int = 2000, tf: str = "1m", start_ms: int = 1_700_000_000_000, seed: int = 7, price0: float = 30_000.0,
                drift: float = 0.0, vol: float = 0.0006, regimes: list[tuple[int, float, float]] | None = None,
                vol_base: float = 10.0) -> pd.DataFrame:
    """regimes: list of (length, drift_per_bar, vol_per_bar). Defaults to a single regime."""
    rng = np.random.default_rng(seed)
    segs = regimes or [(n, drift, vol)]
    rets: list[float] = []
    for length, mu, sg in segs:
        rets.extend(rng.normal(mu, sg, length))
    rets_a = np.asarray(rets[:n])
    n = len(rets_a)
    close = price0 * np.exp(np.cumsum(rets_a))
    open_ = np.concatenate([[price0], close[:-1]])
    sg_all = np.abs(rets_a) + 1e-5
    wick_up = np.abs(rng.normal(0, 0.5, n)) * sg_all * close * 0.8
    wick_dn = np.abs(rng.normal(0, 0.5, n)) * sg_all * close * 0.8
    high = np.maximum(open_, close) + wick_up
    low = np.minimum(open_, close) - wick_dn
    vol_ = vol_base * (1 + 3 * np.abs(rets_a) / (np.mean(np.abs(rets_a)) + 1e-12) * 0.3) * rng.lognormal(0, 0.3, n)
    step = TF_SECONDS[tf] * 1000
    idx = pd.to_datetime(start_ms + step * np.arange(n), unit="ms", utc=True)
    return pd.DataFrame({"open": open_, "high": high, "low": low, "close": close, "volume": vol_}, index=idx)[OHLCV]


def regime_path(seed: int = 3, bar: int = 300) -> list[tuple[int, float, float]]:
    """up-trend, range, crash, recovery, compression: used to exercise regime detection."""
    return [(bar * 2, 0.0006, 0.0006), (bar * 2, 0.0, 0.0005), (bar // 2, -0.004, 0.003), (bar * 2, 0.0004, 0.0007), (bar, 0.0, 0.00015)]
