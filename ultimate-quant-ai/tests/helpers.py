"""Hand-built feature frames: neutral defaults + per-row overrides, so each strategy rule is tested in isolation."""
from __future__ import annotations

import numpy as np
import pandas as pd

from tests.conftest import BTC
from uqai.analysis.advanced import Zone
from uqai.analysis.mtf import MTFContext, TFFrame, TFView
from uqai.analysis.regime import RegimeState
from uqai.analysis.structure import StructureResult
from uqai.config import IndicatorParams
from uqai.data.quality import DQReport
from uqai.snapshot import MarketSnapshot
from uqai.types import Regime, TF_SECONDS

NOW = 1_700_000_000_000

BOOL_COLS = ["bull", "bear", "doji", "pin_bull", "pin_bear", "rej_bull", "rej_bear", "engulf_bull", "engulf_bear", "impulse_up", "impulse_dn",
             "inside_bar", "consolidation", "accel", "decel", "reversal_bull", "reversal_bear", "cont_bull", "cont_bear", "squeeze",
             "bos_up", "bos_dn", "choch_up", "choch_dn", "sweep_bull", "sweep_bear"]

DEFAULT = dict(open=100.0, high=100.5, low=99.5, close=100.0, volume=100.0, ema9=100.0, ema20=100.0, ema50=100.0, ema100=100.0, ema200=100.0,
               sma20=100.0, sma50=100.0, sma200=100.0, rsi=50.0, srsi_k=50.0, srsi_d=50.0, macd=0.0, macd_sig=0.0, macd_hist=0.0, adx=15.0,
               pdi=15.0, mdi=15.0, atr=1.0, atr_pct=1.0, atr_fast=1.0, bb_mid=100.0, bb_up=102.0, bb_lo=98.0, bb_bw=0.04, bb_pctb=0.5,
               kc_mid=100.0, kc_up=102.0, kc_lo=98.0, vwap=100.0, vol_ma=100.0, rvol=1.0, don_hi=101.0, don_lo=99.0, ret1=0.0, roc5=0.0,
               roc20=0.0, ema20_slope=0.0, dist_ema20_atr=0.0, bw_pctile=0.5, atr_pctile=0.5, atr_ratio=1.0, er=0.3, obv=0.0, ad=0.0,
               obv_slope=0.0, ad_slope=0.0, body=0.2, range=1.0, close_pos=0.5, sh=np.nan, sl=np.nan, prev_sh=np.nan, prev_sl=np.nan,
               eq_high=np.nan, eq_low=np.nan, sh_idx=np.nan, sl_idx=np.nan, struct=0, trend_state=0, sweep_strength=0)


def fake_frame(tf="15m", n=120, rows: dict[int, dict] | None = None, last: dict | None = None, zones: list[Zone] | None = None) -> TFFrame:
    d = {k: [v] * n for k, v in DEFAULT.items()}
    for b in BOOL_COLS:
        d[b] = [False] * n
    step = TF_SECONDS[tf] * 1000
    start = NOW - n * step
    idx = pd.to_datetime(start + step * np.arange(n), unit="ms", utc=True)
    df = pd.DataFrame(d, index=idx)
    for pos, ov in (rows or {}).items():
        for k, v in ov.items():
            df.iloc[pos, df.columns.get_loc(k)] = v
    for k, v in (last or {}).items():
        df.iloc[-1, df.columns.get_loc(k)] = v
    return TFFrame(tf, df, StructureResult(pd.DataFrame(index=idx)), zones or [], IndicatorParams())


def fake_snapshot(frames: dict[str, TFFrame], macro=0.0, signal=0.0, micro=0.0, regime=Regime.RANGE, **kw) -> MarketSnapshot:
    views = {tf: TFView(f, len(f.df) - 1) for tf, f in frames.items()}
    ctx = MTFContext({}, {"micro": micro, "signal": signal, "macro": macro}, [], macro, signal, micro)
    rs = RegimeState(regime, 0.8, NOW, NOW - 3_600_000)
    return MarketSnapshot("BTC/EUR", NOW, views, ctx, rs, BTC, DQReport(), **kw)
