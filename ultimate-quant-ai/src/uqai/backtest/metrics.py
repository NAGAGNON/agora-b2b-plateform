"""Performance metrics. Everything is net of fees, spread, slippage and funding because it is computed from booked trades and the
simulated account's own equity. Ratios that would be meaningless on a tiny sample are returned as None, never as a flattering number."""
from __future__ import annotations

import math
from typing import Any, Iterable, Mapping, Sequence

import numpy as np
import pandas as pd

MIN_DAYS_FOR_RATIOS = 20
MIN_TRADES_FOR_STATS = 1


def _f(x: float) -> float | None:
    return float(x) if x is not None and np.isfinite(x) else None


def equity_stats(ts_ms: Sequence[int], equity: Sequence[float], start_equity: float | None = None) -> dict[str, Any]:
    """Max drawdown from the full-resolution curve; Sharpe / Sortino from DAILY returns (annualised with 365 days: crypto trades every day)."""
    if len(equity) < 2:
        return {"net_return_pct": 0.0, "max_drawdown_pct": 0.0, "sharpe": None, "sortino": None, "days": 0.0}
    eq = pd.Series(np.asarray(equity, float), index=pd.to_datetime(np.asarray(ts_ms, "int64"), unit="ms", utc=True))
    eq = eq[~eq.index.duplicated(keep="last")]
    start = float(start_equity if start_equity is not None else eq.iloc[0])
    peak = eq.cummax()
    dd = float(((peak - eq) / peak).max()) if (peak > 0).all() else float("nan")
    daily = eq.resample("1D").last().dropna()
    days = float((eq.index[-1] - eq.index[0]).total_seconds() / 86400)
    sharpe = sortino = None
    if len(daily) >= MIN_DAYS_FOR_RATIOS:
        r = daily.pct_change().dropna()
        if r.std(ddof=1) > 0:
            sharpe = float(r.mean() / r.std(ddof=1) * math.sqrt(365))
        down = r[r < 0]
        dsd = float(np.sqrt((down ** 2).sum() / len(r))) if len(r) else 0.0
        if dsd > 0:
            sortino = float(r.mean() / dsd * math.sqrt(365))
    return {"start_equity": start, "end_equity": float(eq.iloc[-1]), "net_return_pct": float((eq.iloc[-1] / start - 1) * 100), "max_drawdown_pct": _f(dd * 100) if np.isfinite(dd) else None,
            "sharpe": sharpe, "sortino": sortino, "days": days}


def trade_stats(rows: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Statistics of closed trades. `rows` are `trades` table rows (pnl net of fees, r_mult net of costs)."""
    n = len(rows)
    if n == 0:
        return {"trades": 0, "net_pnl": 0.0, "fees": 0.0, "win_rate": None, "profit_factor": None, "expectancy_r": None, "avg_win": None, "avg_loss": None}
    pnl = np.array([float(r["pnl"]) for r in rows])
    r_m = np.array([float(r["r_mult"] or 0.0) for r in rows])
    wins, losses = pnl[pnl > 0], pnl[pnl < 0]
    gross_win, gross_loss = float(wins.sum()), float(-losses.sum())
    pf = (gross_win / gross_loss) if gross_loss > 0 else (math.inf if gross_win > 0 else None)
    se = float(r_m.std(ddof=1) / math.sqrt(n)) if n > 1 else None
    return {"trades": n, "net_pnl": float(pnl.sum()), "fees": float(sum(float(r["fees"] or 0.0) for r in rows)), "win_rate": float((pnl > 0).mean()),
            "profit_factor": pf, "expectancy_r": float(r_m.mean()), "expectancy_r_se": se, "median_r": float(np.median(r_m)), "total_r": float(r_m.sum()),
            "avg_win": float(wins.mean()) if len(wins) else None, "avg_loss": float(losses.mean()) if len(losses) else None,
            "best_r": float(r_m.max()), "worst_r": float(r_m.min()), "max_consecutive_losses": _max_streak(pnl < 0), "exploratory": int(sum(1 for r in rows if r.get("exploratory")))}


def _max_streak(flags: Iterable[bool]) -> int:
    best = cur = 0
    for f in flags:
        cur = cur + 1 if f else 0
        best = max(best, cur)
    return best


def group_stats(rows: Sequence[Mapping[str, Any]], key: str) -> dict[str, dict[str, Any]]:
    groups: dict[str, list[Mapping[str, Any]]] = {}
    for r in rows:
        groups.setdefault(str(r.get(key) or "unknown"), []).append(r)
    out = {}
    for k, g in sorted(groups.items()):
        s = trade_stats(g)
        out[k] = {x: s[x] for x in ("trades", "net_pnl", "win_rate", "profit_factor", "expectancy_r", "total_r") if x in s}
    return out


def r_drawdown(r_mult: Sequence[float]) -> float:
    """Maximum drawdown of the cumulative R curve, in R."""
    c = np.cumsum(np.asarray(r_mult, float))
    if len(c) == 0:
        return 0.0
    peak = np.maximum.accumulate(np.concatenate([[0.0], c]))[1:]
    return float((peak - c).max())


def bootstrap_expectancy(r_mult: Sequence[float], n_boot: int = 4000, seed: int = 7) -> dict[str, float | None]:
    """Bootstrap of the mean R: how much of the average is luck? `p_positive` = share of resamples with mean > 0."""
    r = np.asarray(r_mult, float)
    if len(r) < 5:
        return {"mean": float(r.mean()) if len(r) else None, "lo95": None, "hi95": None, "p_positive": None}
    rng = np.random.default_rng(seed)
    means = rng.choice(r, size=(n_boot, len(r)), replace=True).mean(axis=1)
    return {"mean": float(r.mean()), "lo95": float(np.percentile(means, 2.5)), "hi95": float(np.percentile(means, 97.5)), "p_positive": float((means > 0).mean())}


def summarize(rows: Sequence[Mapping[str, Any]], ts_ms: Sequence[int], equity: Sequence[float], start_equity: float, market_types: Mapping[str, str] | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {**trade_stats(rows), **equity_stats(ts_ms, equity, start_equity)}
    out["max_drawdown_r"] = r_drawdown([float(r["r_mult"] or 0.0) for r in rows])
    out["bootstrap"] = bootstrap_expectancy([float(r["r_mult"] or 0.0) for r in rows])
    out["by_symbol"] = group_stats(rows, "symbol")
    out["by_strategy"] = group_stats(rows, "strategy")
    out["by_timeframe"] = group_stats(rows, "tf")
    out["by_regime"] = group_stats(rows, "regime")
    out["by_exit"] = group_stats(rows, "exit_reason")
    if market_types:
        tagged = [{**r, "market": "spot" if market_types.get(r["symbol"], "SPOT") == "SPOT" else "derivatives"} for r in rows]
        out["by_market"] = group_stats(tagged, "market")
    return out
