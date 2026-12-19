"""Advanced concepts: FVG, order blocks, supply/demand, Fibonacci, volume profile, Wyckoff hint, A/D divergence.

These are *interpretations*: they are statistically evaluated by the arena/allocator and never
treated as certainties. Zone detection is causal: a zone exists from `formed` (its closing bar) and
stops being active at `ended` (first close through it).
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd


@dataclass
class Zone:
    kind: str                   # fvg_bull|fvg_bear|ob_bull|ob_bear|demand|supply
    lo: float
    hi: float
    formed: int
    ended: int | None = None
    touches: list = field(default_factory=list)   # bar indices that overlapped the zone after formation
    meta: dict = field(default_factory=dict)

    def active_at(self, i: int) -> bool:
        return self.formed <= i and (self.ended is None or self.ended > i)

    def n_touches(self, i: int) -> int:
        """Touches known as of bar i (never counts the future)."""
        return sum(1 for t in self.touches if t <= i)

    @property
    def mid(self) -> float:
        return (self.lo + self.hi) / 2


def _end_and_touches(zone: Zone, h: np.ndarray, l: np.ndarray, c: np.ndarray, bullish: bool) -> None:
    for j in range(zone.formed + 1, len(c)):
        if l[j] <= zone.hi and h[j] >= zone.lo:
            zone.touches.append(j)
        if (bullish and c[j] < zone.lo) or ((not bullish) and c[j] > zone.hi):
            zone.ended = j
            return


def find_fvgs(f: pd.DataFrame, min_atr: float = 0.15) -> list[Zone]:
    h, l, c = f["high"].to_numpy(), f["low"].to_numpy(), f["close"].to_numpy()
    atr = f["atr"].to_numpy()
    zones: list[Zone] = []
    for i in range(2, len(f)):
        if np.isnan(atr[i]):
            continue
        if l[i] > h[i - 2] and (l[i] - h[i - 2]) >= min_atr * atr[i]:
            z = Zone("fvg_bull", h[i - 2], l[i], i)
            _end_and_touches(z, h, l, c, True)
            zones.append(z)
        elif h[i] < l[i - 2] and (l[i - 2] - h[i]) >= min_atr * atr[i]:
            z = Zone("fvg_bear", h[i], l[i - 2], i)
            _end_and_touches(z, h, l, c, False)
            zones.append(z)
    return zones


def find_order_blocks(f: pd.DataFrame, struct: pd.DataFrame, impulse_atr: float = 1.2) -> list[Zone]:
    """Bullish OB: last bearish candle before the displacement that produced a bullish BOS/CHoCH."""
    o, h, l, c = (f[k].to_numpy() for k in ("open", "high", "low", "close"))
    atr = f["atr"].to_numpy()
    zones: list[Zone] = []
    up_ev = (struct["bos_up"] | struct["choch_up"]).to_numpy()
    dn_ev = (struct["bos_dn"] | struct["choch_dn"]).to_numpy()
    sl_idx, sh_idx = struct["sl_idx"].to_numpy(), struct["sh_idx"].to_numpy()
    for j in np.where(up_ev | dn_ev)[0]:
        bullish = bool(up_ev[j])
        origin = sl_idx[j] if bullish else sh_idx[j]
        if np.isnan(origin):
            continue
        start = int(origin)
        # displacement candle: first strong candle in direction after the origin
        disp = None
        for t in range(start + 1, j + 1):
            body = c[t] - o[t]
            if np.isnan(atr[t]):
                continue
            if (bullish and body >= impulse_atr * atr[t]) or ((not bullish) and -body >= impulse_atr * atr[t]):
                disp = t
                break
        if disp is None:
            continue
        ob = None
        for t in range(disp - 1, max(start - 1, disp - 12), -1):
            if (bullish and c[t] < o[t]) or ((not bullish) and c[t] > o[t]):
                ob = t
                break
        if ob is None:
            continue
        z = Zone("ob_bull" if bullish else "ob_bear", l[ob], h[ob], int(j), meta={"candle": int(ob)})
        _end_and_touches(z, h, l, c, bullish)
        zones.append(z)
    return zones


def find_supply_demand(f: pd.DataFrame, impulse_atr: float = 2.0, base_atr: float = 0.9) -> list[Zone]:
    """Base (small candle) immediately before a strong 1-3 candle impulse; fresh until retested."""
    o, h, l, c = (f[k].to_numpy() for k in ("open", "high", "low", "close"))
    atr = f["atr"].to_numpy()
    zones: list[Zone] = []
    for i in range(3, len(f)):
        if np.isnan(atr[i - 1]):
            continue
        span = c[i] - o[i]
        base = i - 1
        if (h[base] - l[base]) > base_atr * atr[base]:
            continue
        if span >= impulse_atr * atr[i] and c[i] > h[base]:
            z = Zone("demand", l[base], max(o[base], c[base]), i, meta={"base": base})
            _end_and_touches(z, h, l, c, True)
            zones.append(z)
        elif -span >= impulse_atr * atr[i] and c[i] < l[base]:
            z = Zone("supply", min(o[base], c[base]), h[base], i, meta={"base": base})
            _end_and_touches(z, h, l, c, False)
            zones.append(z)
    return zones


def active_zones(zones: list[Zone], i: int, kinds: tuple[str, ...] | None = None, max_age: int | None = None) -> list[Zone]:
    """Zones known and still valid *as of bar i*. `ended`/`touched` are re-derived so no future leaks."""
    out = []
    for z in zones:
        if z.formed > i or (kinds and z.kind not in kinds):
            continue
        if max_age is not None and i - z.formed > max_age:
            continue
        if z.ended is not None and z.ended <= i:
            continue
        out.append(z)
    return out


def fibonacci(swing_low: float, swing_high: float, direction: int) -> dict[str, float]:
    """Retracement/extension levels of the leg. direction=+1: up-leg (retrace down from high)."""
    rng = swing_high - swing_low
    if rng <= 0:
        return {}
    levels = {"0.382": 0.382, "0.5": 0.5, "0.618": 0.618, "0.786": 0.786}
    ext = {"1.272": 1.272, "1.618": 1.618}
    out = {}
    for k, r in levels.items():
        out[k] = swing_high - r * rng if direction > 0 else swing_low + r * rng
    for k, r in ext.items():
        out["ext" + k] = swing_low + r * rng if direction > 0 else swing_high - r * rng
    return out


def in_ote(price: float, swing_low: float, swing_high: float, direction: int) -> bool:
    """Optimal trade entry zone: 0.618-0.786 retracement of the leg."""
    fib = fibonacci(swing_low, swing_high, direction)
    if not fib:
        return False
    a, b = fib["0.618"], fib["0.786"]
    return min(a, b) <= price <= max(a, b)


@dataclass
class VolumeProfile:
    poc: float
    vah: float
    val: float
    bins: np.ndarray
    volume: np.ndarray
    hvn: list[float]


def volume_profile(f: pd.DataFrame, n_bins: int = 48, value_area: float = 0.70) -> VolumeProfile | None:
    """Volume spread uniformly over each candle's [low, high]. Computed on a closed-candle window."""
    if len(f) < 10:
        return None
    lo, hi = float(f["low"].min()), float(f["high"].max())
    if hi <= lo:
        return None
    edges = np.linspace(lo, hi, n_bins + 1)
    vol = np.zeros(n_bins)
    L, H, V = f["low"].to_numpy(), f["high"].to_numpy(), f["volume"].to_numpy()
    for a, b, v in zip(L, H, V):
        i0 = min(n_bins - 1, int((a - lo) / (hi - lo) * n_bins))
        i1 = min(n_bins - 1, int((b - lo) / (hi - lo) * n_bins))
        vol[i0:i1 + 1] += v / (i1 - i0 + 1)
    mids = (edges[:-1] + edges[1:]) / 2
    poc_i = int(vol.argmax())
    total, acc = vol.sum(), vol[poc_i]
    li = ri = poc_i
    while acc < value_area * total and (li > 0 or ri < n_bins - 1):
        left = vol[li - 1] if li > 0 else -1
        right = vol[ri + 1] if ri < n_bins - 1 else -1
        if right >= left:
            ri += 1
            acc += vol[ri]
        else:
            li -= 1
            acc += vol[li]
    thresh = vol.mean() + vol.std()
    hvn = [float(mids[i]) for i in range(n_bins) if vol[i] >= thresh and (i == 0 or vol[i] >= vol[i - 1]) and (i == n_bins - 1 or vol[i] >= vol[i + 1])]
    return VolumeProfile(float(mids[poc_i]), float(edges[ri + 1]), float(edges[li]), mids, vol, hvn)


def wyckoff_hint(f: pd.DataFrame, struct: pd.DataFrame, lookback: int = 60) -> dict:
    """PARTIAL heuristic: a sideways range + volume dry-up + spring/upthrust => accumulation/distribution candidate.
    Returned as a hint with a weak confidence; the arena measures whether it has any predictive value."""
    if len(f) < lookback + 5:
        return {"phase": "unknown", "confidence": 0.0}
    w = f.iloc[-lookback:]
    sw = struct.iloc[-lookback:]
    rng_pct = (w["high"].max() - w["low"].min()) / w["close"].mean() * 100
    flat = abs(w["close"].iloc[-1] - w["close"].iloc[0]) / w["close"].mean() * 100 < 0.35 * rng_pct
    vol_dry = w["volume"].iloc[-lookback // 3:].mean() < 0.8 * w["volume"].iloc[:lookback // 3].mean()
    spring = bool(sw["sweep_bull"].iloc[-lookback // 2:].any())
    upthrust = bool(sw["sweep_bear"].iloc[-lookback // 2:].any())
    adx_low = bool(w["adx"].iloc[-1] < 22) if "adx" in w else True
    if flat and adx_low and spring and vol_dry:
        return {"phase": "accumulation_spring", "confidence": 0.5}
    if flat and adx_low and upthrust and vol_dry:
        return {"phase": "distribution_upthrust", "confidence": 0.5}
    if flat and adx_low:
        return {"phase": "range_unresolved", "confidence": 0.25}
    return {"phase": "none", "confidence": 0.0}


def ad_divergence(f: pd.DataFrame, lookback: int = 30) -> int:
    """+1 bullish (price lower low, A/D+OBV rising), -1 bearish, 0 none. Uses the last `lookback` closed bars."""
    if len(f) < lookback + 1 or "ad" not in f:
        return 0
    w = f.iloc[-lookback:]
    price_chg = w["close"].iloc[-1] - w["close"].iloc[0]
    flow = (w["ad"].iloc[-1] - w["ad"].iloc[0]) + (w["obv"].iloc[-1] - w["obv"].iloc[0])
    if price_chg < 0 and flow > 0 and w["close"].iloc[-1] <= w["close"].min() * 1.002:
        return 1
    if price_chg > 0 and flow < 0 and w["close"].iloc[-1] >= w["close"].max() * 0.998:
        return -1
    return 0
