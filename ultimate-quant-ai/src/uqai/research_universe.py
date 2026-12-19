"""Which cryptocurrencies are worth researching (and later trading) on Kraken? A measurable, explainable selection.

Four independent facts decide, none of them an opinion:
  liquidity   24h EUR volume on Kraken (live ticker) and the continuity of trading on the history venue (share of 5-minute slots with a trade);
  spread      current Kraken bid/ask spread;
  volatility  realised daily volatility and the typical 1h range, which only matter RELATIVE to the round-trip cost
              (a pair that moves 0.3% an hour cannot pay a 0.8% round trip, however liquid it is);
  tradability the instrument exists on Kraken spot in EUR, is online, is not a stablecoin, and its tick size is fine enough.

Every pair that is left out says why. The result is a snapshot of TODAY's market: choosing history windows from today's liquid pairs is
survivorship-biased (pairs that died or got delisted are absent), which the research report states next to its numbers.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from .config import CostConfig, UniverseConfig
from .data.history import active_share
from .scanner import UniverseResult
from .timeframes import resample


@dataclass
class HistoryStats:
    symbol: str
    rows: int
    days: float
    active_share: float
    vol_daily_pct: float            # std of 1h log returns * sqrt(24), in percent
    range_1h_pct: float             # median (high - low) / close of 1h bars, in percent


def history_stats(symbol: str, df5: pd.DataFrame) -> HistoryStats:
    if len(df5) < 24 * 12:
        return HistoryStats(symbol, len(df5), 0.0, 0.0, float("nan"), float("nan"))
    h1 = resample(df5, "1h", "5m")
    ret = np.log(h1["close"]).diff().dropna()
    rng = ((h1["high"] - h1["low"]) / h1["close"]).median() * 100
    days = (df5.index[-1] - df5.index[0]).total_seconds() / 86_400
    return HistoryStats(symbol, len(df5), float(days), active_share(df5), float(ret.std() * np.sqrt(24) * 100), float(rng))


@dataclass
class Candidate:
    symbol: str
    quote_volume_24h: float
    spread_pct: float
    active_share: float
    vol_daily_pct: float
    range_1h_pct: float
    move_to_cost: float             # typical 1h range / round-trip cost: how many times a typical hour moves more than the trade costs
    score: float = 0.0
    selected: bool = False
    reasons: list[str] = field(default_factory=list)


def _z(x: pd.Series) -> pd.Series:
    sd = x.std(ddof=0)
    return (x - x.mean()) / sd if sd and np.isfinite(sd) else x * 0.0


def select_research_universe(kraken: UniverseResult, hist: dict[str, HistoryStats], cfg: UniverseConfig, costs: CostConfig, *, max_symbols: int = 20,
                             min_active_share: float = 0.80, min_days: float = 180.0, min_vol_daily_pct: float = 1.5, min_move_to_cost: float = 0.5,
                             round_trip_cost: float | None = None) -> tuple[list[Candidate], dict[str, str]]:
    """Returns (ranked candidates, excluded symbol -> reason). `kraken` is the live Kraken universe (already volume/spread/tick filtered)."""
    # market in + market out at the base tier: the pessimistic round trip a typical hour must beat
    rt = round_trip_cost if round_trip_cost is not None else 2 * costs.taker_fee + 2 * costs.default_slippage_bps / 1e4
    excluded: dict[str, str] = dict(kraken.excluded)
    cands: list[Candidate] = []
    for e in kraken.included:
        h = hist.get(e.symbol)
        if h is None:
            excluded[e.symbol] = "no history on the research venue: cannot be backtested"
            continue
        c = Candidate(e.symbol, e.quote_volume_24h, e.spread_pct, h.active_share, h.vol_daily_pct, h.range_1h_pct,
                      (h.range_1h_pct / 100.0) / rt if rt > 0 and np.isfinite(h.range_1h_pct) else float("nan"))
        if h.days < min_days:
            c.reasons.append(f"only {h.days:.0f} days of history (< {min_days:.0f}): too short to validate (a recent listing, or a short download)")
        if h.active_share < min_active_share:
            c.reasons.append(f"trades in only {h.active_share:.0%} of 5-minute slots (< {min_active_share:.0%}): thin market")
        if not np.isfinite(h.vol_daily_pct) or h.vol_daily_pct < min_vol_daily_pct:
            c.reasons.append(f"daily volatility {h.vol_daily_pct:.2f}% (< {min_vol_daily_pct}%): moves too little to pay the costs")
        if np.isfinite(c.move_to_cost) and c.move_to_cost < min_move_to_cost:
            c.reasons.append(f"typical 1h range is only {c.move_to_cost:.2f}x the round-trip cost (< {min_move_to_cost})")
        cands.append(c)
    ok = [c for c in cands if not c.reasons]
    if ok:
        d = pd.DataFrame({"lv": [np.log(c.quote_volume_24h) for c in ok], "sp": [-c.spread_pct for c in ok], "ac": [c.active_share for c in ok],
                          "vo": [c.vol_daily_pct for c in ok]})
        sc = 0.4 * _z(d["lv"]) + 0.2 * _z(d["sp"]) + 0.2 * _z(d["ac"]) + 0.2 * _z(d["vo"])
        for c, s in zip(ok, sc):
            c.score = float(s)
        ok.sort(key=lambda c: -c.score)
        for c in ok[:max_symbols]:
            c.selected = True
        for c in ok[max_symbols:]:
            c.reasons.append(f"ranked below the top {max_symbols}")
    for c in cands:
        if not c.selected:
            excluded[c.symbol] = "; ".join(c.reasons)
    cands.sort(key=lambda c: (not c.selected, -c.score))
    return cands, excluded
