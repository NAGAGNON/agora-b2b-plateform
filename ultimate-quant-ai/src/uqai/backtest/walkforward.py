"""Walk-forward evaluation.

Two questions, kept separate on purpose:

1. STABILITY (no tuning): run the SAME configuration over consecutive, non-overlapping windows. A strategy whose result comes from one lucky
   window shows up immediately (few positive windows, wide spread of window expectancies).
2. TUNING WITHOUT SELF-DECEPTION (candidate grid): for each window k, pick the best candidate on window k-1 (in-sample), then measure the
   pick on window k (out-of-sample), after an embargo gap. Only the out-of-sample trades are pooled. If no candidate has enough
   in-sample evidence the bot stays FLAT for that window - 'no trade' is a legitimate outcome, not a failure.

`efficiency` = OOS expectancy / IS expectancy of the chosen candidates. Near 1: the tuning generalises. Near 0 or negative: it was
curve-fitting. Every number is net of fees, spread and slippage because the backtester is.
"""
from __future__ import annotations

import dataclasses
from dataclasses import dataclass, field
from typing import Any, Mapping, Sequence

import pandas as pd

from ..config import Config
from ..types import Instrument
from .engine import BacktestConfig, BacktestResult, Backtester, first_tradable_ms
from .metrics import bootstrap_expectancy, trade_stats
from .validation import split_span


@dataclass
class Candidate:
    name: str
    params: dict[str, dict[str, Any]] | None = None                 # strategy parameter overrides
    strategies: frozenset[str] | None = None                        # restrict to these strategies


@dataclass
class WindowReport:
    idx: int
    start_ms: int
    end_ms: int
    candidate: str | None                                           # None = stayed flat (no candidate had enough in-sample evidence)
    trades: int
    net_pnl: float
    expectancy_r: float | None
    max_drawdown_pct: float
    is_expectancy_r: float | None = None
    is_trades: int | None = None
    violations: list[str] = field(default_factory=list)


@dataclass
class WalkForwardResult:
    mode: str
    windows: list[WindowReport]
    oos_trades: list[dict[str, Any]]
    pooled: dict[str, Any]
    bootstrap: dict[str, Any]
    positive_windows: int
    traded_windows: int
    efficiency: float | None
    caveats: list[str]

    def r_multiples(self) -> list[float]:
        return [float(t["r_mult"] or 0.0) for t in self.oos_trades]


def _span(candles: Mapping[str, Mapping[str, pd.DataFrame]], fill_tf: str) -> tuple[int, int]:
    """[first instant the indicators are warmed up, end of the shortest series): windows only cover time the bot could actually trade."""
    from ..timeframes import index_ms, tf_ms
    lo = first_tradable_ms(candles)
    if lo is None:
        raise ValueError("not enough history to warm the indicators up (need > 210 1h candles and > 80 15m candles)")
    hi = min(int(index_ms(c[fill_tf].index)[-1]) + tf_ms(fill_tf) for c in candles.values())
    return lo, hi


def _run(cfg: Config, insts: Mapping[str, Instrument], base: BacktestConfig, candles, start: int, end: int, cand: Candidate | None = None) -> BacktestResult:
    kw: dict[str, Any] = dict(start_ms=start, end_ms=end, flatten_at_end=True)
    if cand is not None:
        kw.update(params=cand.params, strategies=cand.strategies, label=cand.name)
    return Backtester(cfg, insts, dataclasses.replace(base, **kw)).run(candles)


def _report(idx: int, w: tuple[int, int], res: BacktestResult, cand: str | None, **kw: Any) -> WindowReport:
    m = res.metrics
    return WindowReport(idx, w[0], w[1], cand, int(m["trades"]), float(m["net_pnl"]), m.get("expectancy_r"), float(m.get("max_drawdown_pct") or 0.0),
                        violations=list(res.violations), **kw)


def _finish(mode: str, reports: list[WindowReport], oos: list[dict[str, Any]], caveats: list[str]) -> WalkForwardResult:
    traded = [w for w in reports if w.trades > 0]
    ismeans = [(w.is_expectancy_r, w.expectancy_r) for w in traded if w.is_expectancy_r is not None and w.expectancy_r is not None]
    eff = None
    if ismeans and sum(a for a, _ in ismeans) > 0:
        eff = sum(b for _, b in ismeans) / sum(a for a, _ in ismeans)
    return WalkForwardResult(mode, reports, oos, trade_stats(oos), bootstrap_expectancy([float(t["r_mult"] or 0.0) for t in oos]),
                             sum(1 for w in traded if w.net_pnl > 0), len(traded), eff, caveats)


def walk_forward(cfg: Config, instruments: Mapping[str, Instrument], candles: Mapping[str, Mapping[str, pd.DataFrame]], bcfg: BacktestConfig | None = None,
                 n_windows: int = 6, candidates: Sequence[Candidate] | None = None, min_is_trades: int = 8, embargo_ms: int = 0) -> WalkForwardResult:
    base = bcfg or BacktestConfig()
    lo, hi = _span(candles, base.fill_tf)
    wins = split_span(lo, hi, n_windows)
    caveats: list[str] = []
    if base.synthetic:
        caveats.append("SYNTHETIC data: this checks the procedure, not any market edge")
    reports: list[WindowReport] = []
    oos: list[dict[str, Any]] = []
    if not candidates:
        for k, w in enumerate(wins):
            res = _run(cfg, instruments, base, candles, *w)
            reports.append(_report(k, w, res, "fixed"))
            oos += res.trades
        caveats.append(f"fixed configuration over {n_windows} consecutive windows: measures STABILITY over time; no parameter was tuned")
        return _finish("stability", reports, oos, caveats)

    if n_windows < 2:
        raise ValueError("candidate selection needs at least 2 windows (one to choose on, one to test on)")
    for k in range(1, n_windows):
        tr = (wins[k - 1][0], wins[k - 1][1] - embargo_ms)
        te = (wins[k][0] + embargo_ms, wins[k][1])
        scored: list[tuple[float, Candidate, int]] = []
        for c in candidates:
            r_is = _run(cfg, instruments, base, candles, *tr, cand=c)
            e, n = r_is.metrics.get("expectancy_r"), int(r_is.metrics["trades"])
            if e is not None and n >= min_is_trades:
                scored.append((float(e), c, n))
        if not scored or max(s[0] for s in scored) <= 0:
            empty = BacktestResult("flat", {"trades": 0, "net_pnl": 0.0, "max_drawdown_pct": 0.0, "expectancy_r": None}, [], [], [], [], [], 0, {}, te, base)
            reports.append(_report(k, te, empty, None))
            continue
        e_is, best, n_is = max(scored, key=lambda s: s[0])
        res = _run(cfg, instruments, base, candles, *te, cand=best)
        reports.append(_report(k, te, res, best.name, is_expectancy_r=e_is, is_trades=n_is))
        oos += res.trades
    caveats.append(f"each candidate was chosen on the PREVIOUS window and judged on the NEXT one ({len(candidates)} candidates, >= {min_is_trades} in-sample trades required; "
                   "otherwise the bot stays flat)")
    caveats.append("the more candidates are tried, the more likely one looks good by chance: keep the grid small and compare `efficiency` with 1")
    return _finish("selection", reports, oos, caveats)
