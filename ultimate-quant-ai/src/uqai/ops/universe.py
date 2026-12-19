"""Live universe manager: which symbols deserve a full multi-timeframe analysis right now.

Tier 0  eligibility  - instruments the connected exchange really lists, filtered on liquidity, spread, tick size, status (scanner.build_universe).
Tier 1  interest     - a cheap activity score from closed 15m/1h candles, a few symbols per cycle (round-robin) so the public API rate limit is respected
                       (scanner.quick_scan). New listings and anomalous histories are quarantined (scanner.history_screen).
Tier 2  deep         - the shortlist: top scorers PLUS the watchlist PLUS every open position. Only these get the full analysis and can be traded.

Nothing here can enter a trade: it only decides where the analysis effort goes. An open position is never dropped from the deep set.
"""
from __future__ import annotations

import logging
from collections import deque
from dataclasses import dataclass, field
from typing import Callable, Iterable, Mapping, Sequence

from ..analysis.mtf import build_frames
from ..config import IndicatorParams, UniverseConfig
from ..exchanges.base import ExchangeAdapter, Ticker
from ..scanner import ScanResult, UniverseResult, build_universe, quick_scan, shortlist
from ..timeframes import closed_only
from ..types import Instrument

log = logging.getLogger("uqai.universe")


@dataclass
class UniverseStatus:
    eligible: int = 0
    excluded: dict[str, str] = field(default_factory=dict)
    scanned: int = 0
    deep: list[str] = field(default_factory=list)
    last_refresh: int = 0
    errors: dict[str, str] = field(default_factory=dict)


class UniverseManager:
    def __init__(self, cfg: UniverseConfig, ind: IndicatorParams, instruments: Mapping[str, Instrument], adapter: ExchangeAdapter, clock: Callable[[], int], *,
                 watchlist: Sequence[str] = (), per_cycle: int = 4, refresh_s: float = 1800.0, fresh_s: float = 7200.0, min_score: float = 8.0):
        self.cfg, self.ind, self.inst, self.adapter, self.clock = cfg, ind, instruments, adapter, clock
        self.watchlist = [s for s in watchlist if s in instruments]
        self.per_cycle, self.refresh_s, self.fresh_s, self.min_score = per_cycle, refresh_s, fresh_s, min_score
        self.universe = UniverseResult()
        self.results: dict[str, ScanResult] = {}
        self.scanned_at: dict[str, int] = {}
        self.queue: deque[str] = deque()
        self.status = UniverseStatus()

    # ------------------------------------------------------------------ tier 0
    async def _tickers(self, symbols: Sequence[str], chunk: int = 40) -> dict[str, Ticker]:
        out: dict[str, Ticker] = {}
        for i in range(0, len(symbols), chunk):
            try:
                out.update(await self.adapter.tickers(list(symbols[i:i + chunk])))
            except Exception as e:                                              # noqa: BLE001 - a partial universe is still usable
                self.status.errors["tickers"] = f"{type(e).__name__}: {e}"[:160]
        return out

    async def refresh(self, now: int) -> None:
        cands = [s for s, i in self.inst.items() if i.quote in self.cfg.quote_currencies and i.base not in self.cfg.exclude_bases]
        tick = await self._tickers(cands)
        if tick:
            self.status.errors.pop("tickers", None)
        self.universe = build_universe((self.inst[s] for s in cands), tick, self.cfg, now_ms=now)
        elig = self.universe.symbols()                                          # sorted by 24h quote volume, most liquid first
        order = [s for s in self.watchlist if s in elig] + [s for s in elig if s not in self.watchlist]
        self.queue = deque(order[: self.cfg.max_scan_symbols])
        self.status.eligible = len(elig)
        self.status.excluded = dict(list(self.universe.excluded.items())[:50])
        self.status.last_refresh = now
        self._tickers_cache = tick

    # ------------------------------------------------------------------ tier 1
    async def _scan_one(self, s: str, now: int) -> None:
        try:
            c15 = closed_only(await self.adapter.candles(s, "15m", limit=200), "15m", now)
            c1h = closed_only(await self.adapter.candles(s, "1h", limit=720), "1h", now)
            fr = build_frames({"15m": c15, "1h": c1h}, self.ind)
            res = quick_scan(s, fr["15m"], fr.get("1h"), getattr(self, "_tickers_cache", {}).get(s), now, self.cfg)
        except Exception as e:                                                  # noqa: BLE001
            self.status.errors[s] = f"{type(e).__name__}: {e}"[:160]
            return
        self.status.errors.pop(s, None)
        self.results[s] = res
        self.scanned_at[s] = now

    async def step(self, now: int, always: Iterable[str] = ()) -> list[str]:
        """Advance the scan a little and return the symbols to analyse this cycle (always-set first)."""
        if not self.queue and (now - self.status.last_refresh >= self.refresh_s * 1000 or not self.universe.included):
            await self.refresh(now)
        for _ in range(min(self.per_cycle, len(self.queue))):
            await self._scan_one(self.queue.popleft(), now)
        self.status.scanned = len(self.results)
        return self.deep(now, always)

    def deep(self, now: int, always: Iterable[str] = ()) -> list[str]:
        forced = [s for s in dict.fromkeys([*self.watchlist, *always]) if s in self.inst]
        fresh = [r for s, r in self.results.items() if now - self.scanned_at.get(s, 0) <= self.fresh_s * 1000]
        short = shortlist(fresh, self.cfg.max_deep_symbols, always=forced, min_score=self.min_score)
        out = list(dict.fromkeys([*forced, *[r.symbol for r in short]]))        # forced symbols stay even if the scan excluded them: they are watched/held
        self.status.deep = out
        return out

    def describe(self, now: int) -> dict:
        rows = sorted(({"symbol": s, "score": round(r.score, 1), "phase": r.phase.phase.value, "reasons": r.reasons[:3], "excluded": r.excluded,
                        "age_s": int((now - self.scanned_at.get(s, now)) / 1000)} for s, r in self.results.items()), key=lambda x: -x["score"])
        return {"eligible": self.status.eligible, "scanned": self.status.scanned, "deep": self.status.deep, "last_refresh": self.status.last_refresh,
                "top": rows[:15], "excluded_sample": dict(list(self.status.excluded.items())[:15]), "errors": dict(self.status.errors)}
