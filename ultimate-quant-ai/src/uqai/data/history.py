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

import numpy as np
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


def active_share(df5: pd.DataFrame) -> float:
    """Share of 5-minute slots between the first and last candle in which at least one trade printed (1.0 = a bar every 5 minutes).

    Venues such as Bitvavo simply omit a candle when nothing traded, so this ratio is a measurable, venue-observed liquidity-continuity
    proxy: BTC sits near 1.0, a thin altcoin can sit far below 0.5. It is used to decide which pairs are worth researching at all."""
    if len(df5) < 2:
        return 0.0
    ms = index_ms(df5.index)
    return float(len(df5) / ((int(ms[-1]) - int(ms[0])) // tf_ms("5m") + 1))


def fill_no_trade_bars(df5: pd.DataFrame, max_run_bars: int = 36) -> tuple[pd.DataFrame, int]:
    """Represent 'nothing traded in this 5 minutes' as what it is: a flat bar (open = high = low = close = previous close, volume 0).

    This is not invented price data: no trade means the last traded price is unchanged. Only runs of at most `max_run_bars` missing slots
    (default 3 h) are filled; a longer hole is a real outage or a dead market and stays a hole, so the data-quality checks keep flagging it.
    Returns the frame and the number of bars added, which every report must state."""
    if len(df5) < 2:
        return df5, 0
    ms = index_ms(df5.index)
    step = tf_ms("5m")
    full = pd.date_range(df5.index[0], df5.index[-1], freq="5min")
    if len(full) == len(df5):
        return df5, 0
    out = df5.reindex(full)
    missing = out["close"].isna().to_numpy()
    # label each missing run with its length so only short runs are filled
    run_id = np.cumsum(~missing)
    run_len = pd.Series(missing).groupby(run_id).transform("sum").to_numpy()
    fill = missing & (run_len <= max_run_bars)
    prev_close = out["close"].ffill()
    for col in ("open", "high", "low", "close"):
        out.loc[fill, col] = prev_close[fill]
    out.loc[fill, "volume"] = 0.0
    out = out[~(missing & ~fill)]
    out.index.name = df5.index.name
    del ms, step
    return out, int(fill.sum())


def build_timeframes(df5: pd.DataFrame, tfs: tuple[str, ...] = ("15m", "1h", "4h")) -> dict[str, pd.DataFrame]:
    return {"5m": df5, **{tf: resample(df5, tf, "5m") for tf in tfs}}


def load_timeframes(db: Database, exchange: str, symbol: str) -> dict[str, pd.DataFrame]:
    df5 = CandleStore(db).load(exchange, symbol, "5m")
    if len(df5) == 0:
        raise ValueError(f"no stored 5m candles for {exchange} {symbol}: run `uqai research prepare` (or `uqai backtest`, which downloads it) first")
    return build_timeframes(df5)
