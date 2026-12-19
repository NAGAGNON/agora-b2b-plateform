"""Data Quality Engine. Never invents data: it only detects problems and BLOCKS new entries on the affected symbol."""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd

from ..timeframes import gaps, index_ms, tf_ms
from ..types import TF_SECONDS


@dataclass
class DQReport:
    ok: bool = True
    score: float = 1.0                         # 0..1, multiplies signal confidence
    critical: list[str] = field(default_factory=list)   # block new entries
    warnings: list[str] = field(default_factory=list)   # reduce score only

    def fail(self, msg: str, penalty: float = 1.0) -> None:
        self.critical.append(msg)
        self.ok = False
        self.score = max(0.0, self.score - penalty)

    def warn(self, msg: str, penalty: float = 0.1) -> None:
        self.warnings.append(msg)
        self.score = max(0.0, self.score - penalty)

    @property
    def blocks_entries(self) -> bool:
        return not self.ok

    def merge(self, other: "DQReport") -> "DQReport":
        self.critical += other.critical
        self.warnings += other.warnings
        self.ok = self.ok and other.ok
        self.score = min(self.score, other.score)
        return self


def check_candles(df: pd.DataFrame, tf: str, now_ms: int, max_age_bars: float = 2.5, max_jump_pct: float = 15.0,
                  min_bars: int = 60, check_staleness: bool = True) -> DQReport:
    """`df` must contain CLOSED candles only (see timeframes.closed_only)."""
    r = DQReport()
    if len(df) < min_bars:
        r.fail(f"{tf}: only {len(df)} candles (< {min_bars})")
        return r
    if not df.index.is_monotonic_increasing:
        r.fail(f"{tf}: timestamps not sorted")
    if df.index.duplicated().any():
        r.fail(f"{tf}: duplicate timestamps")
    o, h, l, c, v = (df[k].to_numpy(dtype=float) for k in ("open", "high", "low", "close", "volume"))
    if any(np.isnan(x).any() for x in (o, h, l, c, v)):
        r.fail(f"{tf}: NaN values")
    if any((x <= 0).any() for x in (o, h, l, c)):
        r.fail(f"{tf}: non-positive prices")
    bad = (h < np.maximum(np.maximum(o, c), l) - 1e-9) | (l > np.minimum(np.minimum(o, c), h) + 1e-9)
    if bad.any():
        r.fail(f"{tf}: {int(bad.sum())} candles with inconsistent OHLC")
    if (v < 0).any():
        r.fail(f"{tf}: negative volume")
    step = np.diff(index_ms(df.index))
    g = np.where(step > tf_ms(tf))[0]
    recent_gaps = [int(i) for i in g if i >= len(df) - 120]
    if recent_gaps:
        r.fail(f"{tf}: {len(recent_gaps)} missing candle(s) in the last 120 bars")
    elif len(g):
        r.warn(f"{tf}: {len(g)} older gap(s)", 0.05)
    with np.errstate(divide="ignore", invalid="ignore"):
        ret = np.abs(c[1:] / c[:-1] - 1.0) * 100
    if (ret[-30:] > max_jump_pct).any():
        r.fail(f"{tf}: price jump > {max_jump_pct}% in one bar (possible bad tick)")
    vol = v[-200:]
    if len(vol) > 50 and vol.std(ddof=1) > 0:
        z = (vol[-1] - vol[:-1].mean()) / (vol[:-1].std(ddof=1) + 1e-12)
        if z > 12:
            r.warn(f"{tf}: volume anomaly z={z:.1f}", 0.1)
    if (v[-20:] == 0).all():
        r.warn(f"{tf}: zero volume over the last 20 bars", 0.2)
    if check_staleness:
        last_close = int(index_ms(df.index)[-1]) + tf_ms(tf)
        age = now_ms - last_close
        if age > max_age_bars * tf_ms(tf):
            r.fail(f"{tf}: stale - last closed candle is {age / 1000:.0f}s old")
        if age < -1000:
            r.fail(f"{tf}: candle from the future (clock skew {-age / 1000:.0f}s)")
    return r


def staleness(tf: str, last_open_ms: int, now_ms: int, max_age_bars: float = 2.5) -> DQReport:
    """Only the clock-dependent part of `check_candles` (cheap): lets callers cache the expensive structural checks per closed bar."""
    r = DQReport()
    age = now_ms - (last_open_ms + tf_ms(tf))
    if age > max_age_bars * tf_ms(tf):
        r.fail(f"{tf}: stale - last closed candle is {age / 1000:.0f}s old")
    if age < -1000:
        r.fail(f"{tf}: candle from the future (clock skew {-age / 1000:.0f}s)")
    return r


def check_book(consistent: bool, issue: str, age_s: float, max_age_s: float, spread_pct: float, max_spread_pct: float) -> DQReport:
    r = DQReport()
    if not consistent:
        r.fail(f"book inconsistent: {issue}")
    if age_s > max_age_s:
        r.fail(f"book stale: {age_s:.1f}s")
    if np.isnan(spread_pct) or spread_pct > max_spread_pct:
        r.warn(f"spread {spread_pct:.3f}% above {max_spread_pct}%", 0.3)
    return r


@dataclass
class PriceCompare:
    ok: bool
    max_dev_bps: float
    outlier: str | None = None


def compare_prices(prices: dict[str, float], tol_bps: float = 40.0) -> PriceCompare:
    """Divergence between providers: deviation of each venue from the median."""
    vals = {k: v for k, v in prices.items() if v and v > 0}
    if len(vals) < 2:
        return PriceCompare(True, 0.0)
    med = float(np.median(list(vals.values())))
    dev = {k: abs(v / med - 1) * 1e4 for k, v in vals.items()}
    worst = max(dev, key=dev.get)
    return PriceCompare(dev[worst] <= tol_bps, float(dev[worst]), worst if dev[worst] > tol_bps else None)


def timeframe_consistency(frames: dict[str, pd.DataFrame], tol_bps: float = 80.0) -> DQReport:
    """Last closes of different timeframes must be coherent (catches desynchronised feeds)."""
    r = DQReport()
    last = {tf: float(df["close"].iloc[-1]) for tf, df in frames.items() if len(df)}
    if len(last) >= 2:
        med = float(np.median(list(last.values())))
        for tf, v in last.items():
            if abs(v / med - 1) * 1e4 > tol_bps:
                r.fail(f"{tf}: close {v} deviates {abs(v / med - 1) * 1e4:.0f} bps from other timeframes (desync)")
    return r
