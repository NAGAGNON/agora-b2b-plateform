"""Timeframe helpers: resampling and as-of (no look-ahead) selection of CLOSED candles."""
from __future__ import annotations

import numpy as np
import pandas as pd

from .types import TF_SECONDS

OHLCV = ["open", "high", "low", "close", "volume"]


def index_ms(idx: pd.DatetimeIndex) -> np.ndarray:
    """Epoch milliseconds of a DatetimeIndex, independent of its storage resolution (pandas 3 may use ms/us/ns)."""
    return idx.as_unit("ms").asi8


def tf_ms(tf: str) -> int:
    return TF_SECONDS[tf] * 1000


def make_frame(rows: list[tuple]) -> pd.DataFrame:
    """rows: (open_ts_ms, o, h, l, c, v). Returns a frame indexed by UTC open time."""
    if not rows:
        return pd.DataFrame(columns=OHLCV, index=pd.DatetimeIndex([], tz="UTC"), dtype=float)
    a = np.asarray(rows, dtype=float)
    idx = pd.to_datetime(a[:, 0].astype("int64"), unit="ms", utc=True)
    df = pd.DataFrame(a[:, 1:6], columns=OHLCV, index=idx)
    df = df[~df.index.duplicated(keep="last")].sort_index()
    return df


def closed_only(df: pd.DataFrame, tf: str, now_ms: int) -> pd.DataFrame:
    """Keep only candles whose close time (open + tf) is <= now. Never leaks the forming candle."""
    if df.empty:
        return df
    open_ms = index_ms(df.index)
    return df[open_ms + tf_ms(tf) <= now_ms]


def resample(df1: pd.DataFrame, tf: str, base_tf: str = "1m") -> pd.DataFrame:
    """Aggregate a finer frame into `tf`. The trailing incomplete bucket is dropped."""
    if tf == base_tf:
        return df1.copy()
    if df1.empty:
        return df1.copy()
    rule = f"{TF_SECONDS[tf]}s"
    agg = df1.resample(rule, label="left", closed="left", origin="epoch").agg(
        {"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum"}
    )
    agg = agg.dropna(subset=["open"])
    # drop incomplete last bucket: needs a base candle at/after bucket end
    last_base_close = int(index_ms(df1.index)[-1]) + TF_SECONDS[base_tf] * 1000
    keep = (index_ms(agg.index)) + tf_ms(tf) <= last_base_close
    return agg[keep]


def asof_pos(df: pd.DataFrame, tf: str, now_ms: int) -> int:
    """Position of the last candle closed at `now_ms` (or -1)."""
    if df.empty:
        return -1
    open_ms = index_ms(df.index)
    return int(np.searchsorted(open_ms + tf_ms(tf), now_ms, side="right")) - 1


def gaps(df: pd.DataFrame, tf: str) -> list[int]:
    """Indices (positions) after which a candle is missing (data-quality helper)."""
    if len(df) < 2:
        return []
    d = np.diff(index_ms(df.index))
    return [int(i) for i in np.where(d > tf_ms(tf))[0]]
