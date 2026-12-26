"""Order-book and trade-tape statistics for the symbols under deep analysis, polled over REST once per cycle.

This is a SNAPSHOT feed, not a stream (PARTIAL by design): one real book and the recent tape every ~60 s, folded into the same rolling
`FlowTracker` the strategies were written against. Consequences that are deliberate and documented:
* fast liquidity changes between two polls are invisible - the order-flow strategy therefore stays a PROBATION strategy that must earn its
  evidence in paper trading like any other;
* the data is only used while it is fresh: past `max_age_s` the provider returns nothing, so the strategy is blocked instead of trading on a stale book;
* a crossed / empty / non-monotonic book is withheld (never "repaired").
Every sample that is used is also written to `flow_log`, so a decision can be reconstructed with the data that existed at that instant.
"""
from __future__ import annotations

import dataclasses
import logging
from typing import Any, Callable, Iterable

from ..analysis.orderflow import FlowSummary, FlowTracker
from ..data.db import Database

log = logging.getLogger("uqai.flow")


class FlowProvider:
    def __init__(self, adapter: Any, db: Database | None = None, *, max_age_s: float = 120.0, horizon: int = 30, depth: int = 25, tape_s: float = 300.0):
        self.adapter, self.db = adapter, db
        self.max_age_s, self.horizon, self.depth, self.tape_s = max_age_s, horizon, depth, tape_s
        self.trackers: dict[str, FlowTracker] = {}
        self.last: dict[str, tuple[int, FlowSummary]] = {}
        self.errors: dict[str, str] = {}

    async def refresh(self, symbols: Iterable[str], now_ms: int) -> None:
        for s in symbols:
            try:
                bids, asks, _ts = await self.adapter.order_book(s, self.depth)
                trades = await self.adapter.recent_trades(s, now_ms - int(self.tape_s * 1000))
            except Exception as e:                                          # noqa: BLE001 - one symbol failing must not stop the others or the cycle
                self.errors[s] = f"{type(e).__name__}: {e}"[:200]
                continue
            summary = self.trackers.setdefault(s, FlowTracker(self.horizon)).update(bids, asks, trades, now_ms)
            if summary is None:
                self.errors[s] = "order book inconsistent (crossed, empty or unordered): flow withheld"
                self.last.pop(s, None)
                continue
            self.errors.pop(s, None)
            self.last[s] = (now_ms, summary)
            self._log(s, now_ms, summary)

    def _log(self, symbol: str, now_ms: int, f: FlowSummary) -> None:
        if self.db is None:
            return
        try:
            self.db.execute("INSERT OR REPLACE INTO flow_log(ts, symbol, obi5, ofi, cvd_slope, buy_ratio, spread_pct, depth05) VALUES(?,?,?,?,?,?,?,?)",
                            (now_ms, symbol, f.book.obi5, f.ofi_sum, f.cvd_slope, f.flow_300s.buy_ratio, f.book.spread_pct, f.book.depth_bid_05 + f.book.depth_ask_05))
        except Exception:                                                   # noqa: BLE001 - logging must never break trading
            log.exception("flow_log write failed")

    def __call__(self, symbol: str, now_ms: int) -> FlowSummary | None:
        """The hook the trading cycle calls: the summary with its age, or None when there is nothing fresh enough to trust."""
        rec = self.last.get(symbol)
        if rec is None:
            return None
        age = (now_ms - rec[0]) / 1000
        return None if age > self.max_age_s or age < 0 else dataclasses.replace(rec[1], age_s=age)


def describe(fp: FlowProvider | Callable | None, symbol: str, now_ms: int) -> dict[str, Any] | None:
    """Small JSON-able view for the dashboard."""
    if not isinstance(fp, FlowProvider):
        return None
    f = fp(symbol, now_ms)
    if f is None:
        return {"available": False, "error": fp.errors.get(symbol)}
    return {"available": True, "age_s": round(f.age_s, 1), "obi": round(f.obi_mean, 3), "cvd_slope": round(f.cvd_slope, 3),
            "buy_ratio_5m": round(f.flow_300s.buy_ratio, 3), "absorption": f.absorption, "liquidity_withdrawal": f.liquidity_withdrawal}
