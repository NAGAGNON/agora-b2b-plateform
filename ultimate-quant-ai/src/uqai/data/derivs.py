"""Real derivatives market data (funding rate, open interest, liquidations) from Kraken Futures' PUBLIC endpoints.

Read-only: no key, no account, no order. Nothing here can trade; it only turns published numbers into the `DerivStats` the three data-gated
strategies (funding_rate, open_interest, liquidation_cascade) consume. Nothing is fabricated: when a series is missing for a symbol, or a
value is not yet published at the decision time, the field stays None and those strategies stay silent.

Causality (no look-ahead) is the whole point of `DerivHistory.stats_at`: at time `t` it only uses hourly points whose bar has CLOSED
(`bar_ts + 1h <= t`), and funding points at least one hour old, because the rate attached to an hour is only known once that hour is over.

What the spot bot trades (EUR spot pairs) and what this data describes (USD-margined perpetuals on another Kraken market) are related but not
the same market: a funding extreme on PF_SOLUSD is evidence about positioning in SOL, not a quote for SOL/EUR. Reports say so.
"""
from __future__ import annotations

import asyncio
from bisect import bisect_right
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd

from ..snapshot import DerivStats
from ..timeframes import index_ms

HOUR_S = 3600
_BASE_ALIASES = {"BTC": "XBT", "DOGE": "DOGE"}


def perp_symbol(spot_symbol: str, known: set[str] | frozenset[str]) -> str | None:
    """'BTC/EUR' -> 'PF_XBTUSD' when that linear perpetual exists on Kraken Futures, else None (no guessing)."""
    base = spot_symbol.split("/")[0].upper()
    cand = f"PF_{_BASE_ALIASES.get(base, base)}USD"
    return cand if cand in known else None


# ====================================================================================================================== causal provider
@dataclass
class DerivSeries:
    funding: pd.DataFrame = field(default_factory=lambda: pd.DataFrame())
    oi: pd.DataFrame = field(default_factory=lambda: pd.DataFrame())
    liq: pd.DataFrame = field(default_factory=lambda: pd.DataFrame())
    perp: str = ""


class DerivHistory:
    """Causal view over stored hourly derivative series. One `DerivSeries` per spot symbol."""

    FUNDING_LAG_S = HOUR_S
    PCTILE_WINDOW = 24 * 30                                  # hourly points: 30 days
    LIQ_BASELINE_WINDOW = 24 * 14

    def __init__(self, series: dict[str, DerivSeries]):
        self.series = series
        self._prep: dict[str, dict[str, Any]] = {}
        for sym, s in series.items():
            self._prep[sym] = {
                "f_ts": (index_ms(s.funding.index) if len(s.funding) else np.array([], dtype="int64")),
                "f_rel": s.funding["rel"].to_numpy(float) if len(s.funding) else np.array([]),
                "o_ts": (index_ms(s.oi.index) if len(s.oi) else np.array([], dtype="int64")),
                "o_c": s.oi["c"].to_numpy(float) if len(s.oi) else np.array([]),
                "l_ts": (index_ms(s.liq.index) if len(s.liq) else np.array([], dtype="int64")),
                "l_tot": s.liq["v"].to_numpy(float) if len(s.liq) else np.array([]),
            }

    def has(self, symbol: str) -> bool:
        return symbol in self.series

    def stats_at(self, symbol: str, now_ms: int) -> DerivStats | None:
        p = self._prep.get(symbol)
        if p is None:
            return None
        hour = HOUR_S * 1000
        out = DerivStats(ts=now_ms, liq_window_min=60)
        # ---- funding: only rates at least one hour old; percentile vs the trailing window of the same series
        i = bisect_right(p["f_ts"], now_ms - self.FUNDING_LAG_S * 1000) - 1
        if i >= 0:
            w = p["f_rel"][max(0, i + 1 - self.PCTILE_WINDOW): i + 1]
            out.funding_rate = float(p["f_rel"][i]) * 8.0            # per 8h interval, the unit CostConfig.funding_interval_h uses
            if len(w) >= 48:
                out.funding_pctile = float((w <= p["f_rel"][i]).mean())
        # ---- open interest: last CLOSED hourly bar and the bar before it
        j = bisect_right(p["o_ts"], now_ms - hour) - 1
        if j >= 0:
            out.open_interest = float(p["o_c"][j])
            if j >= 1 and p["o_c"][j - 1] > 0:
                out.oi_change_1h_pct = float((p["o_c"][j] / p["o_c"][j - 1] - 1.0) * 100.0)
        # ---- liquidations: last CLOSED hourly bucket against the trailing median of the preceding buckets
        k = bisect_right(p["l_ts"], now_ms - hour) - 1
        if k >= 24:
            lo = max(0, k - self.LIQ_BASELINE_WINDOW)
            hist = p["l_tot"][lo:k]
            base = float(np.median(hist[hist > 0])) if (hist > 0).any() else 0.0
            # The endpoint publishes ONE total per bucket, not a long/short split. Both fields carry the total; the strategy decides the side from the
            # direction of the price move (a down-cascade is long liquidations, an up-cascade short liquidations), which is an inference, not data.
            # UNITS: despite the `_usd_` in the DerivStats field names, the numbers look like base-asset quantities, not dollars (hourly medians: BTC ~0, XRP ~1.5k,
            # DOGE ~6.5k; checked on a year of data, see docs/v2/DERIVATIVES.md). Strategies therefore only use RATIOS to the trailing baseline, never an absolute level.
            out.liq_long_usd_15m = out.liq_short_usd_15m = float(p["l_tot"][k])
            out.liq_baseline_usd_15m = base if base > 0 else None
        return out


async def fetch_series(client: Any, spot_symbols: list[str], since_s: int, to_s: int) -> dict[str, DerivSeries]:
    """Download funding, open interest and liquidation history for every spot symbol that has a Kraken linear perpetual."""
    known = await client.perps()
    out: dict[str, DerivSeries] = {}
    for sym in spot_symbols:
        pf = perp_symbol(sym, set(known))
        if pf is None:
            continue
        funding, oi, liq = await asyncio.gather(client.funding_history(pf), client.analytics(pf, "open-interest", since_s, to_s),
                                                client.analytics(pf, "liquidation-volume", since_s, to_s))
        out[sym] = DerivSeries(funding=funding, oi=oi, liq=liq, perp=pf)
    return out
