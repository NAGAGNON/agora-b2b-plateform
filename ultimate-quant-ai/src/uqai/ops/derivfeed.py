"""Live derivatives statistics for PAPER / RESEARCH runs: real funding, open interest and liquidation volume from Kraken Futures' public data.

* Read-only and key-less: it cannot trade. It is NOT created for LIVE_SPOT (see `ops/factory.py`): the three data-gated strategies are validated
  in backtest and paper first, and a real-money run never leans on them without a human decision.
* The refresh runs in a background task so a slow data endpoint can never delay a trading cycle. If the data stops refreshing, the hook returns
  None (the strategies go silent) instead of serving stale numbers.
* Nothing is invented: a symbol without a Kraken perpetual, a series that is too short for its percentile window, or a bucket that is not yet
  published simply yields None for that field.
"""
from __future__ import annotations

import asyncio
import logging
from collections.abc import Sequence
from typing import Any

from ..data.derivs import DerivHistory, fetch_series
from ..snapshot import DerivStats

log = logging.getLogger("uqai.derivs")


class LiveDerivs:
    def __init__(self, client: Any, *, window_days: int = 35, refresh_s: float = 1800.0, max_symbols: int = 12, timeout_s: float = 120.0):
        self.client = client
        self.window_days, self.refresh_s, self.max_symbols, self.timeout_s = window_days, refresh_s, max_symbols, timeout_s
        self.history = DerivHistory({})
        self.last_ok_ms = 0
        self.last_try_ms = 0
        self.refreshes = 0
        self.errors = 0
        self.last_error = ""
        self.symbols: tuple[str, ...] = ()
        self._task: asyncio.Task | None = None

    # ------------------------------------------------------------------ refresh
    def kick(self, symbols: Sequence[str], now_ms: int) -> bool:
        """Start a background refresh when one is due and none is running. Never blocks the caller. Returns True when a refresh was started."""
        if self._task is not None and not self._task.done():
            return False
        wanted = tuple(symbols[: self.max_symbols])
        due = now_ms - self.last_try_ms >= self.refresh_s * 1000 or (set(wanted) - set(self.symbols) and now_ms - self.last_try_ms >= 60_000)
        if not wanted or not due:
            return False
        self.last_try_ms = now_ms
        self._task = asyncio.ensure_future(self._refresh(wanted, now_ms))
        return True

    async def _refresh(self, symbols: tuple[str, ...], now_ms: int) -> None:
        try:
            to_s = now_ms // 1000
            series = await asyncio.wait_for(fetch_series(self.client, list(symbols), to_s - self.window_days * 86_400, to_s), self.timeout_s)
            self.history = DerivHistory(series)
            self.symbols = tuple(symbols)
            self.last_ok_ms = now_ms
            self.refreshes += 1
            self.last_error = ""
        except asyncio.CancelledError:
            raise
        except Exception as e:                                               # noqa: BLE001 - a data problem must never reach the trading loop
            self.errors += 1
            self.last_error = f"{type(e).__name__}: {e}"[:200]
            log.warning("derivatives refresh failed: %s", self.last_error)

    # ------------------------------------------------------------------ the hook the trading cycle calls
    def __call__(self, symbol: str, now_ms: int) -> DerivStats | None:
        if self.last_ok_ms == 0 or now_ms - self.last_ok_ms > 3 * self.refresh_s * 1000:
            return None                                                      # never refreshed, or refreshing has stopped: do not serve old numbers
        return self.history.stats_at(symbol, now_ms)

    def status(self, now_ms: int) -> dict[str, Any]:
        return {"symbols": list(self.history.series), "refreshes": self.refreshes, "errors": self.errors, "last_error": self.last_error,
                "age_s": None if self.last_ok_ms == 0 else round((now_ms - self.last_ok_ms) / 1000, 1)}

    async def aclose(self) -> None:
        if self._task is not None and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):                      # noqa: BLE001
                pass
        await self.client.aclose()
