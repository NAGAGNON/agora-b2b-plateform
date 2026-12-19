"""Long candle memory.

The live feed only ever holds the last 720 candles per timeframe (about 2.5 days of 5m). That is too little for the robot to judge its own
correction ideas. This module keeps every CLOSED candle the robot has seen, in its own database, so the evidence grows day after day, and can
optionally be seeded with older history from another public venue (stitched in BEFORE the primary venue's first candle, with the seam reported).

Never invents a candle: whatever is missing stays missing. Nothing here can place an order.
"""
from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

import pandas as pd

from ..backtest.engine import WARMUP_BARS
from ..timeframes import index_ms, tf_ms
from .db import CandleStore, Database
from .history import build_timeframes, download_5m

KEEP_TFS = ("5m", "15m", "1h", "4h")
DAY_MS = 86_400_000
MIN_5M_BARS = 288                      # one day of 5m: below that there is nothing worth judging against


class CandleMemory:
    def __init__(self, db: Database, exchange: str, keep_days: float = 60.0):
        self.db, self.exchange, self.keep_days = db, exchange, float(keep_days)
        self.store = CandleStore(db)

    # ------------------------------------------------------------------ writing
    def record(self, symbol: str, frames: Mapping[str, pd.DataFrame]) -> int:
        """Store the closed candles the feed holds. Only what is new is written (the last stored bar is rewritten, in case it was cut short)."""
        n = 0
        for tf in KEEP_TFS:
            df = frames.get(tf)
            if df is None or len(df) == 0:
                continue
            last = self.store.latest_ts(self.exchange, symbol, tf)
            if last is not None:
                df = df[index_ms(df.index) >= last]
            n += self.store.save(self.exchange, symbol, tf, df)
        return n

    async def backfill(self, adapter: Any, symbol: str, days: float, end_ms: int | None = None) -> dict[str, Any]:
        """Seed older history from a public venue that serves it. Stored under THAT venue's name; `frames` stitches it before our own first candle."""
        df5, rep = await download_5m(adapter, symbol, days, self.db, end_ms)
        venue = adapter.caps.name
        stored = {"5m": rep.stored}
        if len(df5):
            for tf, df in build_timeframes(df5, ("15m", "1h", "4h")).items():
                if tf != "5m":
                    stored[tf] = self.store.save(venue, symbol, tf, df)
        return {"symbol": symbol, "venue": venue, "bars_5m": rep.rows, "missing_5m": rep.missing_bars, "problems": rep.problems, "stored": stored}

    def prune(self, now_ms: int) -> int:
        cut = int(now_ms - self.keep_days * DAY_MS)
        n = self.db.one("SELECT COUNT(*) n FROM candles WHERE ts<?", (cut,))["n"]
        if n:
            self.db.execute("DELETE FROM candles WHERE ts<?", (cut,))
        return int(n)

    # ------------------------------------------------------------------ reading
    def _older_venue(self, symbol: str) -> str | None:
        r = self.db.one("SELECT exchange, COUNT(*) n FROM candles WHERE symbol=? AND tf='5m' AND exchange<>? GROUP BY exchange ORDER BY n DESC LIMIT 1", (symbol, self.exchange))
        return str(r["exchange"]) if r else None

    def _tf(self, symbol: str, tf: str, start_ms: int, older: str | None) -> tuple[pd.DataFrame, int | None]:
        own = self.store.load(self.exchange, symbol, tf, start_ms)
        if older is None:
            return own, None
        old = self.store.load(older, symbol, tf, start_ms)
        if len(old) == 0:
            return own, None
        if len(own) == 0:
            return old, None
        seam = int(index_ms(own.index)[0])
        old = old[index_ms(old.index) < seam]
        return (pd.concat([old, own]) if len(old) else own), (seam if len(old) else None)

    def frames(self, symbols: Sequence[str], now_ms: int, days: float, max_symbols: int | None = None) -> tuple[dict[str, dict[str, pd.DataFrame]], dict[str, Any]]:
        """Candles for the symbols that have enough history to be judged: `days` of simulation plus the indicator warm-up. Returns (frames, notes)."""
        warm_ms = int(max(WARMUP_BARS["1h"] * 3_600_000, WARMUP_BARS["15m"] * 900_000) * 1.05) + 12 * 3_600_000
        start = int(now_ms - days * DAY_MS - warm_ms)
        out: dict[str, dict[str, pd.DataFrame]] = {}
        notes: dict[str, Any] = {"skipped": {}, "seams": {}, "days_5m": {}}
        for s in symbols:
            if max_symbols is not None and len(out) >= max_symbols:
                break
            older = self._older_venue(s)
            fr: dict[str, pd.DataFrame] = {}
            for tf in ("5m", "15m", "1h", "4h"):
                df, seam = self._tf(s, tf, start, older)
                fr[tf] = df
                if seam is not None and tf == "5m":
                    notes["seams"][s] = {"venue": older, "seam_ms": seam}
            if len(fr["5m"]) < MIN_5M_BARS or len(fr["15m"]) <= WARMUP_BARS["15m"] or len(fr["1h"]) <= WARMUP_BARS["1h"]:
                notes["skipped"][s] = f"history too short ({len(fr['5m'])} x 5m, {len(fr['15m'])} x 15m, {len(fr['1h'])} x 1h)"
                continue
            out[s] = fr
            ms = index_ms(fr["5m"].index)
            notes["days_5m"][s] = round((int(ms[-1]) - int(ms[0])) / DAY_MS, 1)
        return out, notes

    def after(self, symbol: str, tf: str, from_ts_ms: int, n_bars: int, now_ms: int) -> pd.DataFrame | None:
        """The robot's OWN closed candles of `tf` that open at or after `from_ts_ms`, at most `n_bars`, oldest first. Used to judge an exit by what followed it.

        Strict on time: a candle is returned only if it has completely elapsed at `now_ms` (so nothing from the future, and no candle still being written),
        and never one that opened before `from_ts_ms`. Returns None, not an empty frame, when the memory cannot cover that moment at all (timeframe not kept,
        symbol never recorded, or the memory starts after the exit): "no data" must not be mistaken for "nothing happened". Only the primary venue is read:
        candles borrowed from another venue are never mixed into the judgement of this robot's own trades."""
        if tf not in KEEP_TFS:
            return None
        first = self.db.one("SELECT MIN(ts) a FROM candles WHERE exchange=? AND symbol=? AND tf=?", (self.exchange, symbol, tf))
        step = tf_ms(tf)
        if not first or first["a"] is None or int(first["a"]) > int(from_ts_ms) + step:
            return None
        df = self.store.load(self.exchange, symbol, tf, int(from_ts_ms), int(now_ms) - step + 1)         # ts + step <= now: the candle is over
        return df.iloc[: int(n_bars)]

    def coverage(self, symbols: Sequence[str]) -> list[dict[str, Any]]:
        rows = []
        for s in symbols:
            for tf in KEEP_TFS:
                r = self.db.one("SELECT exchange, COUNT(*) n, MIN(ts) a, MAX(ts) b FROM candles WHERE symbol=? AND tf=? GROUP BY exchange ORDER BY n DESC", (s, tf))
                if r:
                    rows.append({"symbol": s, "tf": tf, "venue": r["exchange"], "bars": r["n"], "first_ms": r["a"], "last_ms": r["b"], "days": round((r["b"] - r["a"]) / DAY_MS, 1)})
        return rows
