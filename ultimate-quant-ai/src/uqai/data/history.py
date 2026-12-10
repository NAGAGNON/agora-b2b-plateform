"""Historical candle download and storage for backtests.

Kraken's public OHLC endpoint only returns the latest ~720 candles per timeframe, which is not enough to validate anything, so deep history comes
from venues that page properly (Bitvavo, Coinbase). The venue's prices are NOT the venue where the bot trades: a backtest on Coinbase candles
approximates Kraken (same asset, same market), it is not identical - the report says so.

Only 5m candles are downloaded; 15m / 1h / 4h are built from them with the same resampler the live bot uses, so research and live agree.
Candles are validated (gaps, duplicates, malformed OHLC) and a series with problems is reported, never silently patched.
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any

import pandas as pd

from ..timeframes import gaps, index_ms, resample, tf_ms
from .db import CandleStore, Database
from .quality import check_candles


@dataclass
class HistoryReport:
    exchange: str
    symbol: str
    rows: int
    first_ms: int | None
    last_ms: int | None
    gaps: int
    missing_bars: int
    problems: list[str] = field(default_factory=list)
    stored: int = 0

    @property
    def usable(self) -> bool:
        return self.rows > 0 and not self.problems


async def download_5m(adapter: Any, symbol: str, days: float, db: Database | None = None, end_ms: int | None = None, align_ms: int = 4 * 3_600_000) -> tuple[pd.DataFrame, HistoryReport]:
    """Download `days` of 5m candles ending at the last COMPLETE 4h boundary (so every derived timeframe has only complete bars)."""
    end = end_ms or int(time.time() * 1000)
    end -= end % align_ms
    start = end - int(days * 86_400_000)
    df = await adapter.candles_range(symbol, "5m", start, end)
    df = df[(index_ms(df.index) >= start) & (index_ms(df.index) < end)] if len(df) else df
    rep = analyse(adapter.caps.name, symbol, df)
    if db is not None and len(df):
        rep.stored = CandleStore(db).save(adapter.caps.name, symbol, "5m", df)
    return df, rep


def analyse(exchange: str, symbol: str, df: pd.DataFrame) -> HistoryReport:
    if len(df) == 0:
        return HistoryReport(exchange, symbol, 0, None, None, 0, 0, ["no candles returned"])
    ms = index_ms(df.index)
    g = gaps(df, "5m")
    missing = int(sum((int(ms[i + 1] - ms[i]) // tf_ms("5m")) - 1 for i in g))
    rep = HistoryReport(exchange, symbol, len(df), int(ms[0]), int(ms[-1]), len(g), missing)
    q = check_candles(df, "5m", int(ms[-1]) + tf_ms("5m"), check_staleness=False)
    rep.problems = [m for m in q.critical]
    # quiet markets legitimately have no trades in a 5m bar on small pairs; flag only if a meaningful share is missing
    if missing / max(1, len(df) + missing) > 0.02:
        rep.problems.append(f"{missing} missing 5m bars ({missing / (len(df) + missing):.1%}): the series has holes")
    return rep


def build_timeframes(df5: pd.DataFrame, tfs: tuple[str, ...] = ("15m", "1h", "4h")) -> dict[str, pd.DataFrame]:
    return {"5m": df5, **{tf: resample(df5, tf, "5m") for tf in tfs}}


def load_timeframes(db: Database, exchange: str, symbol: str) -> dict[str, pd.DataFrame]:
    df5 = CandleStore(db).load(exchange, symbol, "5m")
    if len(df5) == 0:
        raise ValueError(f"no stored 5m candles for {exchange} {symbol}: run `uqai history` first")
    return build_timeframes(df5)
