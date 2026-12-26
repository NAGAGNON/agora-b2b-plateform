"""Stress tests: does the system stay inside its rules when conditions get worse than the assumptions?

Each scenario is a baseline run with ONE thing made worse. What we check is not 'does it still make money' (usually it will not) but:
* no invariant violation (no entry while HALTED, no managed position without a protective stop, accounting identity),
* the drawdown stays bounded by the Risk Engine's halt threshold plus a documented gap allowance,
* costs: how fast the result degrades as spread / slippage / fees grow.
"""
from __future__ import annotations

import dataclasses
from dataclasses import dataclass, field
from typing import Any, Mapping

import numpy as np
import pandas as pd

from ..config import Config
from ..timeframes import index_ms, resample
from ..types import Instrument
from .engine import BacktestConfig, Backtester


@dataclass
class StressRow:
    name: str
    trades: int
    net_pnl: float
    fees: float
    max_drawdown_pct: float
    expectancy_r: float | None
    violations: list[str]
    equity_identity_ok: bool
    note: str = ""


@dataclass
class StressReport:
    rows: list[StressRow]
    halt_threshold_pct: float
    breaches: list[str] = field(default_factory=list)

    @property
    def passed(self) -> bool:
        return not self.breaches


def rebuild_timeframes(base5m: pd.DataFrame, tfs: tuple[str, ...] = ("15m", "1h", "4h")) -> dict[str, pd.DataFrame]:
    return {"5m": base5m, **{tf: resample(base5m, tf, "5m") for tf in tfs}}


def inject_shock(base5m: pd.DataFrame, at_ts_ms: int, pct: float, retrace: float = 0.0, bars: int = 1, vol_mult: float = 8.0) -> pd.DataFrame:
    """Gap the market by `pct` (negative = crash) at `at_ts_ms`: every later candle is shifted, and the first `bars` candles are wide with
    `vol_mult` x volume. `retrace` (0..1) hands back part of the move over the next 12 bars. The series stays internally consistent."""
    df = base5m.copy()
    ms = index_ms(df.index)
    i0 = int(np.searchsorted(ms, at_ts_ms))
    if i0 >= len(df) - 14:
        raise ValueError("shock too close to the end of the series")
    shift = np.ones(len(df))
    shift[i0:] = 1.0 + pct
    if retrace:
        ramp = np.linspace(0.0, retrace * -pct, 12)
        shift[i0 + bars: i0 + bars + 12] = 1.0 + pct + ramp
        shift[i0 + bars + 12:] = 1.0 + pct * (1 - retrace)
    for c in ("open", "high", "low", "close"):
        df[c] = df[c].to_numpy() * shift
    df.iloc[i0: i0 + bars, df.columns.get_loc("volume")] *= vol_mult
    # the gap candle must contain the jump: widen its range so high/low cover the discontinuity
    prev_close = df["close"].to_numpy()[i0 - 1]
    op = df["open"].to_numpy()[i0]
    k = df.columns.get_loc
    df.iloc[i0, k("low")] = min(df.iloc[i0, k("low")], op, prev_close * (1 + min(pct, 0)))
    df.iloc[i0, k("high")] = max(df.iloc[i0, k("high")], op, prev_close * (1 + max(pct, 0)))
    return df


def _row(name: str, res: Any, note: str = "") -> StressRow:
    m = res.metrics
    ident = abs(sum(t["pnl"] for t in res.trades) - (res.equity[-1] - res.config.start_equity)) < 1e-6 if res.equity else True
    return StressRow(name, int(m["trades"]), float(m["net_pnl"]), float(m.get("fees") or 0.0), float(m.get("max_drawdown_pct") or 0.0), m.get("expectancy_r"),
                     list(res.violations), ident, note)


def run_stress(cfg: Config, instruments: Mapping[str, Instrument], candles: Mapping[str, Mapping[str, pd.DataFrame]], bcfg: BacktestConfig | None = None,
               cost_multipliers: tuple[float, ...] = (2.0, 3.0), shock_pct: float = -0.12, outage_hours: float = 6.0, gap_allowance_pct: float = 2.0) -> StressReport:
    """Baseline + worse costs + crash gap + venue outage. `gap_allowance_pct` is the extra drawdown tolerated beyond the halt threshold because a
    stop cannot protect against a gap (documented limitation, not a bug)."""
    base = bcfg or BacktestConfig()
    syms = list(candles)

    def go(b: BacktestConfig, c=candles):
        return Backtester(cfg, instruments, b).run(c)

    rows = [_row("baseline", go(base))]
    first = instruments[syms[0]]
    for k in cost_multipliers:
        b = dataclasses.replace(base, spread_bps=base.spread_bps * k, slippage_bps=base.slippage_bps * k, stop_slippage_bps=base.stop_slippage_bps * k,
                                fee_override=(first.maker_fee * k, first.taker_fee * k) if base.fee_override is None else (base.fee_override[0] * k, base.fee_override[1] * k))
        rows.append(_row(f"costs x{k:g}", go(b), "spread, slippage, stop slippage and fees all multiplied"))

    ref = candles[syms[0]]["5m"]
    ms = index_ms(ref.index)
    at = int(ms[int(len(ms) * 0.6)])
    shocked = {s: {**rebuild_timeframes(inject_shock(candles[s]["5m"], at, shock_pct, retrace=0.3))} for s in syms}
    rows.append(_row(f"crash {shock_pct:.0%} gap", go(base, shocked), "single-candle gap, 30% retraced: stops cannot fill at their price"))
    pump = {s: rebuild_timeframes(inject_shock(candles[s]["5m"], at, -shock_pct, retrace=0.3)) for s in syms}
    rows.append(_row(f"spike {-shock_pct:+.0%} gap", go(base, pump), "upward gap: adverse for shorts and for late longs"))

    out_start = int(ms[int(len(ms) * 0.5)])
    rows.append(_row(f"venue outage {outage_hours:g}h", go(dataclasses.replace(base, outage=(out_start, out_start + int(outage_hours * 3_600_000)))),
                     "adapter disconnected: no new entries, protective orders must survive"))

    halt = cfg.risk.drawdown_halt_pct
    breaches: list[str] = []
    for r in rows:
        if r.violations:
            breaches.append(f"{r.name}: invariant violated: {r.violations[0]}")
        if not r.equity_identity_ok:
            breaches.append(f"{r.name}: accounting identity broken")
        if r.max_drawdown_pct > halt + gap_allowance_pct:
            breaches.append(f"{r.name}: drawdown {r.max_drawdown_pct:.1f}% exceeds the halt threshold {halt:.0f}% + {gap_allowance_pct:.0f}% gap allowance")
    return StressReport(rows, halt, breaches)
