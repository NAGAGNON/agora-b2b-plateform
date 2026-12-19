"""Signal-level research: what happened after every idea the strategies produced?

No sizing, no risk gates, no order book: just 'signal -> triple-barrier outcome net of costs', one row per idea. This is the dataset
for (a) per-strategy / per-regime statistics and (b) the signal-quality model. Ideas of the same strategy, symbol and direction
that would still be 'open' are NOT sampled again (a strategy cannot hold two positions), which keeps rows from overlapping and
the effective sample honest.
"""
from __future__ import annotations

from typing import Any, Mapping

import numpy as np
import pandas as pd

from ..analyzer import Analyzer
from ..config import Config
from ..costs import estimate_round_trip
from ..ml.features import signal_features
from ..outcomes import triple_barrier
from ..strategies.library import build_strategies
from ..timeframes import index_ms, tf_ms
from ..types import Instrument
from .engine import first_tradable_ms

META_COLS = ["ts", "symbol", "strategy", "brain", "tf", "regime", "r_net", "reason", "bars", "filled"]


def collect_signals(cfg: Config, instruments: Mapping[str, Instrument], candles: Mapping[str, Mapping[str, pd.DataFrame]], *, step_tf: str = "15m",
                    fill_tf: str = "5m", start_ms: int | None = None, end_ms: int | None = None, strategies: frozenset[str] | None = None,
                    min_bars_left: int = 12) -> pd.DataFrame:
    """One row per resolved, FILLED idea. Unfilled limit ideas are dropped (they cost nothing and teach nothing about the edge)."""
    lo = first_tradable_ms(candles)
    if lo is None:
        raise ValueError("not enough history to warm the indicators up")
    step = tf_ms(step_tf)
    fms = tf_ms(fill_tf)
    rows: list[dict[str, Any]] = []
    strat = {k: v for k, v in build_strategies(cfg.strategies).items() if strategies is None or k in strategies}
    for sym, inst in instruments.items():
        if sym not in candles:
            continue
        an = Analyzer(inst, cfg.ind, cfg.risk)
        an.load(dict(candles[sym]))
        fdf = candles[sym][fill_tf]
        opens = index_ms(fdf.index)
        arr = fdf[["open", "high", "low", "close", "volume"]]
        last_open = int(opens[-1])
        t0 = max(lo, start_ms or 0, int(opens[0]))                    # never judge an idea against fills that start AFTER it (short 5m history)
        t0 += (-t0) % step
        t1 = min(end_ms or (last_open + fms), last_open + fms)
        busy: dict[tuple[str, int], int] = {}
        now = t0
        while now < t1:
            i0 = int(np.searchsorted(opens, now, side="left"))
            if i0 >= len(opens) - min_bars_left:
                break
            snap = an.snapshot(now, check_staleness=False)
            if snap is not None and snap.dq.ok:
                for sid, st in strat.items():
                    for sig in st.evaluate(snap):
                        key = (sid, int(sig.direction.value))
                        if busy.get(key, 0) > now or not sig.targets:
                            continue
                        cost = estimate_round_trip(inst, snap.spread_pct, cfg.costs, entry_passive=sig.prefers_limit, exit_is_stop=True).total
                        horizon = int(sig.tags.get("max_bars", 48) * tf_ms(sig.timeframe) / fms)
                        fwd = arr.iloc[i0: i0 + horizon + (6 if sig.prefers_limit else 0)]
                        out = triple_barrier(fwd, int(sig.direction.value), sig.entry_ref, sig.stop, sig.targets[0], horizon, cost, limit=sig.prefers_limit, final=True)
                        if not (out.resolved and out.filled):
                            continue
                        busy[key] = now + max(1, out.bars) * fms
                        row = {"ts": now, "symbol": sym, "strategy": sid, "brain": sig.brain, "tf": sig.timeframe, "regime": snap.regime.primary.value,
                               "r_net": out.r_net, "reason": out.reason, "bars": out.bars, "filled": 1, "end_ts": now + max(1, out.bars) * fms}
                        row.update(signal_features(sig, snap, cost))
                        rows.append(row)
            now += step
    df = pd.DataFrame(rows)
    if len(df):
        df = df.sort_values("ts", kind="stable").reset_index(drop=True)
    return df


def edge_table(df: pd.DataFrame, by: str | list[str] = "strategy", min_n: int = 1) -> pd.DataFrame:
    """Mean net R, win rate and a bootstrap probability that the mean is positive, per group. `n` is the effective sample (non-overlapping ideas)."""
    if df.empty:
        return pd.DataFrame(columns=["n", "mean_r", "win_rate", "p_positive"])
    rng = np.random.default_rng(7)
    out = []
    for key, g in df.groupby(by):
        r = g["r_net"].to_numpy(float)
        if len(r) < min_n:
            continue
        ppos = float((rng.choice(r, size=(1500, len(r)), replace=True).mean(axis=1) > 0).mean()) if len(r) >= 5 else np.nan
        out.append({**({"group": key} if isinstance(by, str) else dict(zip(by, key))), "n": len(r), "mean_r": float(r.mean()), "win_rate": float((r > 0).mean()), "p_positive": ppos})
    return pd.DataFrame(out).set_index("group" if isinstance(by, str) else by)
