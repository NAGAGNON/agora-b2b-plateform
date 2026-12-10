"""Causal technical indicators (value at row i only depends on rows <= i).

Everything here is vectorised with pandas/numpy. `compute_features` builds the per-timeframe
feature frame consumed by price-action, structure, regime and the strategies.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from ..config import IndicatorParams


def sma(s: pd.Series, n: int) -> pd.Series:
    return s.rolling(n, min_periods=n).mean()


def ema(s: pd.Series, n: int) -> pd.Series:
    return s.ewm(span=n, adjust=False, min_periods=n).mean()


def wilder(s: pd.Series, n: int) -> pd.Series:
    return s.ewm(alpha=1.0 / n, adjust=False, min_periods=n).mean()


def true_range(df: pd.DataFrame) -> pd.Series:
    pc = df["close"].shift(1)
    return pd.concat([df["high"] - df["low"], (df["high"] - pc).abs(), (df["low"] - pc).abs()], axis=1).max(axis=1)


def atr(df: pd.DataFrame, n: int = 14) -> pd.Series:
    return wilder(true_range(df), n)


def rsi(close: pd.Series, n: int = 14) -> pd.Series:
    d = close.diff()
    up = wilder(d.clip(lower=0), n)
    dn = wilder((-d).clip(lower=0), n)
    rs = up / dn.replace(0, np.nan)
    out = 100 - 100 / (1 + rs)
    out = out.where(dn != 0, 100.0)          # no losses at all -> RSI 100
    out = out.where(~((up == 0) & (dn == 0)), 50.0)
    return out.where(up.notna() & dn.notna())


def stoch_rsi(close: pd.Series, n: int = 14, k: int = 3, d: int = 3) -> tuple[pd.Series, pd.Series]:
    r = rsi(close, n)
    lo, hi = r.rolling(n, min_periods=n).min(), r.rolling(n, min_periods=n).max()
    raw = ((r - lo) / (hi - lo).replace(0, np.nan)) * 100
    kk = raw.rolling(k, min_periods=k).mean()
    return kk, kk.rolling(d, min_periods=d).mean()


def macd(close: pd.Series, fast: int = 12, slow: int = 26, sig: int = 9) -> tuple[pd.Series, pd.Series, pd.Series]:
    m = ema(close, fast) - ema(close, slow)
    s = m.ewm(span=sig, adjust=False, min_periods=sig).mean()
    return m, s, m - s


def adx(df: pd.DataFrame, n: int = 14) -> tuple[pd.Series, pd.Series, pd.Series]:
    up = df["high"].diff()
    dn = -df["low"].diff()
    plus = pd.Series(np.where((up > dn) & (up > 0), up, 0.0), index=df.index)
    minus = pd.Series(np.where((dn > up) & (dn > 0), dn, 0.0), index=df.index)
    tr_s = wilder(true_range(df), n)
    pdi = 100 * wilder(plus, n) / tr_s
    mdi = 100 * wilder(minus, n) / tr_s
    dx = 100 * (pdi - mdi).abs() / (pdi + mdi).replace(0, np.nan)
    return wilder(dx.fillna(0).where(pdi.notna()), n), pdi, mdi


def bollinger(close: pd.Series, n: int = 20, k: float = 2.0) -> tuple[pd.Series, pd.Series, pd.Series, pd.Series]:
    mid = sma(close, n)
    sd = close.rolling(n, min_periods=n).std(ddof=0)
    up, lo = mid + k * sd, mid - k * sd
    return mid, up, lo, (up - lo) / mid


def keltner(df: pd.DataFrame, n: int = 20, atr_n: int = 10, mult: float = 1.5) -> tuple[pd.Series, pd.Series, pd.Series]:
    mid = ema(df["close"], n)
    a = atr(df, atr_n)
    return mid, mid + mult * a, mid - mult * a


def vwap_daily(df: pd.DataFrame) -> pd.Series:
    """Session VWAP anchored at 00:00 UTC (crypto trades 24/7)."""
    tp = (df["high"] + df["low"] + df["close"]) / 3
    day = df.index.floor("D")
    pv = (tp * df["volume"]).groupby(day).cumsum()
    v = df["volume"].groupby(day).cumsum()
    return pv / v.replace(0, np.nan)


def rolling_percentile(s: pd.Series, window: int) -> pd.Series:
    """Percentile rank (0..1) of the current value within the trailing window (causal)."""
    return s.rolling(window, min_periods=max(20, window // 4)).apply(
        lambda x: (x[:-1] < x[-1]).mean() if len(x) > 1 else np.nan, raw=True)


def obv(df: pd.DataFrame) -> pd.Series:
    return (np.sign(df["close"].diff().fillna(0)) * df["volume"]).cumsum()


def ad_line(df: pd.DataFrame) -> pd.Series:
    rng = (df["high"] - df["low"]).replace(0, np.nan)
    mfm = ((df["close"] - df["low"]) - (df["high"] - df["close"])) / rng
    return (mfm.fillna(0) * df["volume"]).cumsum()


def compute_features(df: pd.DataFrame, p: IndicatorParams | None = None) -> pd.DataFrame:
    """Return `df` plus every indicator column. Strictly causal."""
    p = p or IndicatorParams()
    f = df[["open", "high", "low", "close", "volume"]].copy()
    c = f["close"]
    for n in p.emas:
        f[f"ema{n}"] = ema(c, n)
    for n in p.smas:
        f[f"sma{n}"] = sma(c, n)
    f["rsi"] = rsi(c, p.rsi)
    f["srsi_k"], f["srsi_d"] = stoch_rsi(c, p.stoch_rsi, p.stoch_k, p.stoch_d)
    f["macd"], f["macd_sig"], f["macd_hist"] = macd(c, p.macd_fast, p.macd_slow, p.macd_signal)
    f["adx"], f["pdi"], f["mdi"] = adx(f, p.adx)
    f["atr"] = atr(f, p.atr)
    f["atr_pct"] = f["atr"] / c * 100
    f["atr_fast"] = atr(f, 5)
    f["bb_mid"], f["bb_up"], f["bb_lo"], f["bb_bw"] = bollinger(c, p.bb, p.bb_std)
    f["bb_pctb"] = (c - f["bb_lo"]) / (f["bb_up"] - f["bb_lo"]).replace(0, np.nan)
    f["kc_mid"], f["kc_up"], f["kc_lo"] = keltner(f, p.kc, p.kc_atr, p.kc_mult)
    f["squeeze"] = (f["bb_up"] < f["kc_up"]) & (f["bb_lo"] > f["kc_lo"])
    f["vwap"] = vwap_daily(f)
    f["vol_ma"] = sma(f["volume"], p.vol_ma)
    f["rvol"] = f["volume"] / f["vol_ma"].replace(0, np.nan)
    f["don_hi"] = f["high"].rolling(p.donchian, min_periods=p.donchian).max().shift(1)
    f["don_lo"] = f["low"].rolling(p.donchian, min_periods=p.donchian).min().shift(1)
    f["ret1"] = c.pct_change()
    f["roc5"] = c.pct_change(5)
    f["roc20"] = c.pct_change(20)
    f["ema20_slope"] = f["ema20"].pct_change(5) * 100 if "ema20" in f else np.nan
    f["dist_ema20_atr"] = (c - f["ema20"]) / f["atr"].replace(0, np.nan) if "ema20" in f else np.nan
    f["bw_pctile"] = rolling_percentile(f["bb_bw"], 200)
    f["atr_pctile"] = rolling_percentile(f["atr_pct"], 200)
    f["atr_ratio"] = f["atr_fast"] / f["atr"].replace(0, np.nan)
    f["obv"] = obv(f)
    f["ad"] = ad_line(f)
    f["obv_slope"] = f["obv"].diff(10)
    f["ad_slope"] = f["ad"].diff(10)
    path = c.diff().abs().rolling(20, min_periods=20).sum()
    f["er"] = (c - c.shift(20)).abs() / path.replace(0, np.nan)      # Kaufman efficiency ratio (trendiness)
    f["body"] = (c - f["open"]).abs()
    f["range"] = f["high"] - f["low"]
    return f
