"""Research-universe selection: every exclusion carries a measurable reason; ranking is deterministic."""
from __future__ import annotations

import numpy as np
import pandas as pd

from uqai.config import CostConfig, UniverseConfig
from uqai.research_universe import HistoryStats, history_stats, select_research_universe
from uqai.scanner import UniverseEntry, UniverseResult


def _kraken(rows):
    return UniverseResult(included=[UniverseEntry(s, s.replace("/", ""), s.split("/")[0], vol, spr, 1.0, 0.0) for s, vol, spr in rows], excluded={"USDT/EUR": "stablecoin / excluded base"})


def _hs(sym, share=0.95, vol=3.0, rng=0.6, days=365.0):
    return HistoryStats(sym, 100_000, days, share, vol, rng)


def test_selection_gates_and_reasons():
    k = _kraken([("BTC/EUR", 7e7, 0.002), ("ETH/EUR", 2e7, 0.007), ("THIN/EUR", 6e5, 0.2), ("NEW/EUR", 3e6, 0.05), ("DULL/EUR", 5e6, 0.03), ("NOHIST/EUR", 4e6, 0.04)])
    hist = {"BTC/EUR": _hs("BTC/EUR"), "ETH/EUR": _hs("ETH/EUR", vol=3.5), "THIN/EUR": _hs("THIN/EUR", share=0.3), "NEW/EUR": _hs("NEW/EUR", days=40.0),
            "DULL/EUR": _hs("DULL/EUR", vol=0.9, rng=0.2)}
    cands, excluded = select_research_universe(k, hist, UniverseConfig(), CostConfig(), max_symbols=10)
    sel = [c.symbol for c in cands if c.selected]
    assert sel == ["BTC/EUR", "ETH/EUR"] or set(sel) == {"BTC/EUR", "ETH/EUR"}
    assert "thin market" in excluded["THIN/EUR"] and "recent listing" in excluded["NEW/EUR"]
    assert "too little" in excluded["DULL/EUR"] and "cannot be backtested" in excluded["NOHIST/EUR"]
    assert excluded["USDT/EUR"].startswith("stablecoin")                       # the live-universe exclusions are carried through, not lost


def test_cap_and_determinism():
    names = [f"C{i}/EUR" for i in range(8)]
    k = _kraken([(n, 1e6 * (i + 1), 0.05) for i, n in enumerate(names)])
    hist = {n: _hs(n, vol=2.0 + i * 0.1) for i, n in enumerate(names)}
    a, _ = select_research_universe(k, hist, UniverseConfig(), CostConfig(), max_symbols=3)
    b, _ = select_research_universe(k, hist, UniverseConfig(), CostConfig(), max_symbols=3)
    assert [c.symbol for c in a if c.selected] == [c.symbol for c in b if c.selected] and sum(c.selected for c in a) == 3
    assert any("ranked below" in "; ".join(c.reasons) for c in a if not c.selected)


def test_history_stats_from_real_shaped_candles():
    idx = pd.date_range("2026-01-01", periods=12 * 24 * 30, freq="5min", tz="UTC")
    rng = np.random.default_rng(0)
    px = 100 * np.exp(np.cumsum(rng.normal(0, 0.0015, len(idx))))
    df = pd.DataFrame({"open": px, "high": px * 1.001, "low": px * 0.999, "close": px, "volume": 1.0}, index=idx)
    h = history_stats("X/EUR", df)
    assert h.active_share == 1.0 and 29.5 < h.days < 30.1 and h.vol_daily_pct > 0 and h.range_1h_pct > 0
    holes = df.drop(df.index[::2])                                              # every other slot empty
    assert 0.45 < history_stats("X/EUR", holes).active_share < 0.55
    assert history_stats("X/EUR", df.iloc[:10]).days == 0.0                     # too short to describe: reported, not extrapolated
