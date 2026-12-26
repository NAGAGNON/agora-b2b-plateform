"""Candlestick / price-action flags. Row i uses candles <= i only."""
from __future__ import annotations

import numpy as np
import pandas as pd


def price_action(f: pd.DataFrame, impulse_atr: float = 1.2) -> pd.DataFrame:
    """`f` must already contain OHLCV + atr (see compute_features). Returns boolean/float columns."""
    o, h, l, c = f["open"], f["high"], f["low"], f["close"]
    rng = (h - l).replace(0, np.nan)
    body = (c - o).abs()
    top = np.maximum(o, c)
    bot = np.minimum(o, c)
    up_wick = h - top
    lo_wick = bot - l
    atr = f["atr"]
    bull, bear = c > o, c < o
    pbody_top = top.shift(1)
    pbody_bot = bot.shift(1)
    out = pd.DataFrame(index=f.index)
    out["bull"], out["bear"] = bull, bear
    out["close_pos"] = (c - l) / rng                     # 0 = closed on the low, 1 = on the high
    out["doji"] = body <= 0.10 * rng
    out["pin_bull"] = (lo_wick >= 2 * body) & (lo_wick >= 0.6 * rng) & (up_wick <= 0.25 * rng)
    out["pin_bear"] = (up_wick >= 2 * body) & (up_wick >= 0.6 * rng) & (lo_wick <= 0.25 * rng)
    out["rej_bull"] = (lo_wick >= 0.5 * rng) & (out["close_pos"] >= 0.55)
    out["rej_bear"] = (up_wick >= 0.5 * rng) & (out["close_pos"] <= 0.45)
    out["engulf_bull"] = bull & bear.shift(1, fill_value=False) & (top >= pbody_top) & (bot <= pbody_bot) & (body > body.shift(1))
    out["engulf_bear"] = bear & bull.shift(1, fill_value=False) & (top >= pbody_top) & (bot <= pbody_bot) & (body > body.shift(1))
    out["impulse_up"] = bull & (body >= impulse_atr * atr) & (out["close_pos"] >= 0.70)
    out["impulse_dn"] = bear & (body >= impulse_atr * atr) & (out["close_pos"] <= 0.30)
    out["inside_bar"] = (h <= h.shift(1)) & (l >= l.shift(1))
    # consolidation: last 8 candles span <= 3 ATR
    span8 = h.rolling(8, min_periods=8).max() - l.rolling(8, min_periods=8).min()
    out["consolidation"] = span8 <= 3.0 * atr
    # acceleration / deceleration of candle bodies
    prev_mean_body = body.shift(1).rolling(3, min_periods=3).mean()
    out["accel"] = (body > 1.3 * prev_mean_body) & (rng > rng.shift(1))
    out["decel"] = (body < 0.6 * prev_mean_body) & (rng < rng.shift(1))
    # reversal configurations: after >=3 candles in one direction
    down3 = (c.shift(1) < o.shift(1)) & (c.shift(2) < o.shift(2)) & (c.shift(3) < o.shift(3))
    up3 = (c.shift(1) > o.shift(1)) & (c.shift(2) > o.shift(2)) & (c.shift(3) > o.shift(3))
    out["reversal_bull"] = down3 & (out["engulf_bull"] | out["pin_bull"])
    out["reversal_bear"] = up3 & (out["engulf_bear"] | out["pin_bear"])
    # continuation: impulse followed by a small inside / low-range pause in the same direction
    out["cont_bull"] = out["impulse_up"].shift(1, fill_value=False) & (out["inside_bar"] | out["decel"]) & (c >= c.shift(1) - 0.5 * atr)
    out["cont_bear"] = out["impulse_dn"].shift(1, fill_value=False) & (out["inside_bar"] | out["decel"]) & (c <= c.shift(1) + 0.5 * atr)
    return out
