"""Market structure: confirmed swings, HH/HL/LH/LL, BOS / CHoCH, equal highs/lows, liquidity sweeps.

Causality: a pivot at bar p is only *confirmed* at bar p+k (k bars to its right must exist), so every
column at row i is computed from bars <= i. tests/test_analysis_causality.py proves this by
recomputing on truncated data.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd


@dataclass
class Swing:
    idx: int            # bar of the pivot
    price: float
    confirmed_at: int   # bar at which it became knowable


@dataclass
class StructureResult:
    cols: pd.DataFrame
    swing_highs: list[Swing] = field(default_factory=list)
    swing_lows: list[Swing] = field(default_factory=list)


def market_structure(f: pd.DataFrame, k: int = 3, eq_tol_atr: float = 0.15) -> StructureResult:
    h = f["high"].to_numpy(float)
    l = f["low"].to_numpy(float)
    c = f["close"].to_numpy(float)
    atr = f["atr"].to_numpy(float) if "atr" in f else np.full(len(f), np.nan)
    n = len(f)
    cols = {k_: np.full(n, np.nan) for k_ in ("sh", "sl", "prev_sh", "prev_sl", "eq_high", "eq_low", "sh_idx", "sl_idx")}
    ev = {k_: np.zeros(n, dtype=bool) for k_ in ("bos_up", "bos_dn", "choch_up", "choch_dn", "sweep_bull", "sweep_bear")}
    struct = np.zeros(n, dtype=np.int8)
    trend_state = np.zeros(n, dtype=np.int8)
    sweep_strength = np.zeros(n, dtype=np.int8)

    highs: list[Swing] = []
    lows: list[Swing] = []
    cur_sh = prev_sh = cur_sl = prev_sl = None
    sh_broken = sl_broken = False
    sh_swept = sl_swept = False
    trend = 0
    st = 0
    for i in range(n):
        p = i - k
        if p >= k:
            win_l = h[p - k:p]
            if h[p] > win_l.max() and h[p] >= h[p + 1:p + k + 1].max():
                prev_sh, cur_sh = cur_sh, Swing(p, h[p], i)
                highs.append(cur_sh)
                sh_broken = sh_swept = False
            win_l = l[p - k:p]
            if l[p] < win_l.min() and l[p] <= l[p + 1:p + k + 1].min():
                prev_sl, cur_sl = cur_sl, Swing(p, l[p], i)
                lows.append(cur_sl)
                sl_broken = sl_swept = False
            if cur_sh and prev_sh and cur_sl and prev_sl:
                if cur_sh.price > prev_sh.price and cur_sl.price > prev_sl.price:
                    st = 1
                elif cur_sh.price < prev_sh.price and cur_sl.price < prev_sl.price:
                    st = -1
                else:
                    st = 0
        # --- break of structure / change of character (close beyond last confirmed swing)
        if cur_sh is not None and not sh_broken and c[i] > cur_sh.price:
            if trend == -1:
                ev["choch_up"][i] = True
            else:
                ev["bos_up"][i] = True
            trend, sh_broken = 1, True
        if cur_sl is not None and not sl_broken and c[i] < cur_sl.price:
            if trend == 1:
                ev["choch_dn"][i] = True
            else:
                ev["bos_dn"][i] = True
            trend, sl_broken = -1, True
        # --- equal highs / lows pools among the last confirmed swings
        tol = eq_tol_atr * atr[i] if not np.isnan(atr[i]) else 0.0
        eqh = eql = np.nan
        if len(highs) >= 2 and tol > 0:
            a, b = highs[-1].price, highs[-2].price
            if abs(a - b) <= tol and c[i] <= max(a, b):
                eqh = max(a, b)
        if len(lows) >= 2 and tol > 0:
            a, b = lows[-1].price, lows[-2].price
            if abs(a - b) <= tol and c[i] >= min(a, b):
                eql = min(a, b)
        # --- liquidity sweeps: wick through a confirmed level, close back inside
        lvl_lo = cur_sl.price if cur_sl else np.nan
        if not np.isnan(eql):
            lvl_lo = min(lvl_lo, eql) if not np.isnan(lvl_lo) else eql
        if not np.isnan(lvl_lo) and not sl_swept and l[i] < lvl_lo < c[i] and not ev["choch_dn"][i] and not ev["bos_dn"][i]:
            ev["sweep_bull"][i] = True
            sweep_strength[i] = 2 if not np.isnan(eql) else 1
            sl_swept = True
        lvl_hi = cur_sh.price if cur_sh else np.nan
        if not np.isnan(eqh):
            lvl_hi = max(lvl_hi, eqh) if not np.isnan(lvl_hi) else eqh
        if not np.isnan(lvl_hi) and not sh_swept and h[i] > lvl_hi > c[i] and not ev["choch_up"][i] and not ev["bos_up"][i]:
            ev["sweep_bear"][i] = True
            sweep_strength[i] = max(sweep_strength[i], 2 if not np.isnan(eqh) else 1)
            sh_swept = True
        cols["sh"][i] = cur_sh.price if cur_sh else np.nan
        cols["sl"][i] = cur_sl.price if cur_sl else np.nan
        cols["sh_idx"][i] = cur_sh.idx if cur_sh else np.nan
        cols["sl_idx"][i] = cur_sl.idx if cur_sl else np.nan
        cols["prev_sh"][i] = prev_sh.price if prev_sh else np.nan
        cols["prev_sl"][i] = prev_sl.price if prev_sl else np.nan
        cols["eq_high"][i], cols["eq_low"][i] = eqh, eql
        struct[i] = st
        trend_state[i] = trend

    out = pd.DataFrame({**cols, **ev}, index=f.index)
    out["struct"] = struct
    out["trend_state"] = trend_state
    out["sweep_strength"] = sweep_strength
    return StructureResult(out, highs, lows)
