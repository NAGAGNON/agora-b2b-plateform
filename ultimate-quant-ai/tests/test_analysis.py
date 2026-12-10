"""Analysis engine tests: indicator correctness vs independent computation, causality (no look-ahead),
price action / structure / SMC detectors on hand-built candles, volume profile, order flow, regime."""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from uqai.analysis import advanced as adv
from uqai.analysis import indicators as ind
from uqai.analysis import orderflow as of
from uqai.analysis.mtf import build_tf_frame, mtf_context
from uqai.analysis.price_action import price_action
from uqai.analysis.regime import RegimeTracker, classify
from uqai.analysis.structure import market_structure
from uqai.config import IndicatorParams
from uqai.synthetic import gen_candles, regime_path
from uqai.timeframes import asof_pos, closed_only, index_ms, make_frame, resample
from uqai.types import Regime


def candles(rows, start=1_700_000_000_000, step=60_000):
    return make_frame([(start + i * step, *r) for i, r in enumerate(rows)])


# ------------------------------------------------------------------ indicators vs independent maths
def test_sma_ema_known_values():
    s = pd.Series([1.0, 2, 3, 4, 5, 6])
    assert ind.sma(s, 3).tolist()[2:] == [2.0, 3.0, 4.0, 5.0]
    e = ind.ema(s, 3)
    alpha = 2 / 4
    manual = 1.0
    for x in s.iloc[1:]:
        manual = alpha * x + (1 - alpha) * manual
    assert e.iloc[-1] == pytest.approx(manual)


def test_rsi_extremes_and_range():
    up = pd.Series(np.arange(1, 60, dtype=float))
    assert ind.rsi(up, 14).iloc[-1] == pytest.approx(100.0)
    dn = pd.Series(np.arange(60, 1, -1, dtype=float))
    assert ind.rsi(dn, 14).iloc[-1] == pytest.approx(0.0, abs=1e-9)
    r = ind.rsi(gen_candles(500)["close"], 14).dropna()
    assert ((r >= 0) & (r <= 100)).all()


def test_rsi_matches_wilder_reference():
    c = gen_candles(300, seed=1)["close"].to_numpy()
    n = 14
    d = np.diff(c)
    up, dn = np.clip(d, 0, None), np.clip(-d, 0, None)
    au, ad = up[:n].mean(), dn[:n].mean()          # classic Wilder seeding (SMA), compare after warm-up
    for i in range(n, len(d)):
        au = (au * (n - 1) + up[i]) / n
        ad = (ad * (n - 1) + dn[i]) / n
    ref = 100 - 100 / (1 + au / ad)
    got = ind.rsi(pd.Series(c), n).iloc[-1]
    assert got == pytest.approx(ref, abs=0.5)      # EWM seeding differs slightly; converges


def test_atr_true_range_with_gap():
    df = candles([(10, 11, 9, 10, 1), (13, 14, 12.5, 13.5, 1)])
    tr = ind.true_range(df)
    assert tr.iloc[1] == pytest.approx(max(14 - 12.5, abs(14 - 10), abs(12.5 - 10)))


def test_bollinger_and_squeeze_columns():
    f = ind.compute_features(gen_candles(400))
    row = f.dropna().iloc[-1]
    assert row["bb_up"] > row["bb_mid"] > row["bb_lo"]
    assert 0 <= row["bb_pctb"] <= 1.5
    for col in ("ema9", "ema20", "ema50", "ema100", "ema200", "rsi", "srsi_k", "macd", "adx", "atr", "vwap", "rvol", "kc_up", "er"):
        assert col in f.columns


def test_adx_high_in_trend_low_in_noise():
    trend = ind.compute_features(gen_candles(600, drift=0.0012, vol=0.0003, seed=2))
    noise = ind.compute_features(gen_candles(600, drift=0.0, vol=0.0012, seed=3))
    assert trend["adx"].iloc[-1] > 35
    assert noise["adx"].iloc[-1] < trend["adx"].iloc[-1]


def test_vwap_resets_each_utc_day():
    idx = pd.date_range("2024-01-01 22:00", periods=240, freq="1min", tz="UTC")
    df = pd.DataFrame({"open": 100.0, "high": 101.0, "low": 99.0, "close": 100.0, "volume": 1.0}, index=idx)
    df.loc[df.index >= "2024-01-02", ["open", "high", "low", "close"]] = 200.0
    v = ind.vwap_daily(df)
    assert v[df.index >= "2024-01-02"].iloc[0] == pytest.approx(200 - 1 / 3, abs=1.5) or v[df.index >= "2024-01-02"].iloc[0] > 150


# ------------------------------------------------------------------ CAUSALITY (no look-ahead)
@pytest.mark.parametrize("cut", [250, 400, 555])
def test_features_structure_zones_are_causal(cut):
    """Recomputing on truncated data must reproduce exactly the same history: nothing may depend on the future."""
    full = gen_candles(700, seed=11, regimes=[(350, 0.0008, 0.0008), (350, -0.0006, 0.001)])
    a = build_tf_frame(full, "1m")
    b = build_tf_frame(full.iloc[:cut], "1m")
    cols = [c for c in a.df.columns if a.df[c].dtype != object]
    pd.testing.assert_frame_equal(a.df.iloc[:cut][cols], b.df[cols], check_exact=False, rtol=1e-9, atol=1e-9)
    # zones: the set of zones formed up to `cut`, as seen at `cut-1`, must match
    za = sorted((z.kind, round(z.lo, 6), round(z.hi, 6), z.formed) for z in a.zones if z.formed < cut and (z.ended is None or z.ended >= cut))
    zb = sorted((z.kind, round(z.lo, 6), round(z.hi, 6), z.formed) for z in b.zones if z.formed < cut and (z.ended is None or z.ended >= cut))
    assert za == zb


def test_asof_never_returns_forming_candle():
    df = candles([(1, 2, 0.5, 1.5, 1)] * 10, step=900_000)  # 15m candles
    t_open = int(df.index[5].value // 1_000_000)
    assert asof_pos(df, "15m", t_open) == 4                       # candle 5 just opened -> last closed is 4
    assert asof_pos(df, "15m", t_open + 899_999) == 4
    assert asof_pos(df, "15m", t_open + 900_000) == 5
    assert len(closed_only(df, "15m", t_open + 1)) == 5


def test_resample_aligns_and_drops_incomplete_bucket():
    df = gen_candles(125, tf="1m", start_ms=1_700_000_040_000)     # starts off-grid
    r5 = resample(df, "5m")
    assert (index_ms(r5.index) % 300_000 == 0).all()
    assert r5["volume"].sum() <= df["volume"].sum() + 1e-9
    first = r5.iloc[0]
    sl = df[(df.index >= r5.index[0]) & (df.index < r5.index[0] + pd.Timedelta("5min"))]
    assert first["high"] == sl["high"].max() and first["low"] == sl["low"].min() and first["open"] == sl["open"].iloc[0]
    assert r5.index[-1] + pd.Timedelta("5min") <= df.index[-1] + pd.Timedelta("1min")


# ------------------------------------------------------------------ price action
def _with_atr(df):
    df = df.copy()
    df["atr"] = 1.0
    return df


def test_engulfing_pin_doji():
    df = candles([(10, 10.2, 9.0, 9.2, 1), (9.1, 10.6, 9.0, 10.5, 1),            # bearish then bullish engulf
                  (10.5, 10.6, 8.0, 10.4, 1),                                    # long lower wick -> bull pin
                  (10, 11, 9, 10.02, 1)])                                        # doji
    pa = price_action(_with_atr(df))
    assert pa["engulf_bull"].iloc[1]
    assert pa["pin_bull"].iloc[2]
    assert pa["doji"].iloc[3]
    assert not pa["engulf_bear"].iloc[1]


def test_impulse_and_reversal_flags():
    rows = [(10, 10.1, 9.4, 9.5, 1), (9.5, 9.6, 8.9, 9.0, 1), (9.0, 9.1, 8.4, 8.5, 1), (8.5, 10.5, 8.4, 10.4, 1)]
    pa = price_action(_with_atr(candles(rows)))
    assert pa["impulse_up"].iloc[3]
    assert pa["reversal_bull"].iloc[3]


# ------------------------------------------------------------------ structure
def _zigzag():
    # up-trend with higher highs / higher lows, then a break lower (CHoCH)
    p = [10, 11, 12, 11, 10.5, 11.5, 13, 12, 11.3, 12.5, 14, 13, 12.2, 13.5, 15, 14, 12.0, 10.8, 10.0, 9.5, 9.4, 9.8, 10.0]
    rows = []
    for a, b in zip(p[:-1], p[1:]):
        rows.append((a, max(a, b) + 0.2, min(a, b) - 0.2, b, 1))
    return candles(rows)


def test_swings_bos_choch_and_confirmation_lag():
    df = ind.compute_features(_zigzag(), IndicatorParams(atr=3))
    df["atr"] = df["atr"].fillna(1.0)
    st = market_structure(df, k=2)
    sh = st.swing_highs
    assert sh, "must detect swing highs"
    for s in sh + st.swing_lows:
        assert s.confirmed_at == s.idx + 2                              # known only k bars later
    assert st.cols["bos_up"].any() or st.cols["choch_up"].any()
    assert st.cols["choch_dn"].any() or st.cols["bos_dn"].any()
    assert (st.cols["struct"] == 1).any()


def test_liquidity_sweep_detected_and_not_a_break():
    # range with a low at 9.0, then a wick below 9.0 that closes back above -> bullish sweep
    p = [10, 9.5, 9.0, 9.6, 10, 10.4, 10.1, 9.8, 10.2, 10.5, 10.2, 10.0]
    rows = [(a, max(a, b) + 0.1, min(a, b) - 0.1, b, 1) for a, b in zip(p[:-1], p[1:])]
    rows += [(10.0, 10.1, 8.6, 9.9, 3)]                                  # sweep candle
    df = candles(rows)
    df["atr"] = 0.5
    st = market_structure(df, k=2)
    assert st.cols["sweep_bull"].iloc[-1]
    assert not st.cols["choch_dn"].iloc[-1] and not st.cols["bos_dn"].iloc[-1]


# ------------------------------------------------------------------ SMC zones, fib, volume profile
def test_fvg_detected_and_mitigation_by_close_only():
    rows = [(10, 10.5, 9.8, 10.4, 1), (10.4, 12.0, 10.3, 11.8, 1), (11.8, 12.6, 11.2, 12.4, 1),   # gap: low[2]=11.2 > high[0]=10.5
            (12.4, 12.5, 10.9, 11.5, 1),                                                         # wick into gap, close above lo
            (11.5, 11.6, 9.5, 10.0, 1)]                                                          # closes below gap lo -> mitigated
    df = candles(rows)
    df["atr"] = 1.0
    z = [x for x in adv.find_fvgs(df, 0.1) if x.kind == "fvg_bull"][0]
    assert (z.lo, z.hi, z.formed) == (10.5, 11.2, 2)
    assert z.active_at(3) and not z.active_at(4)
    assert z.n_touches(2) == 0 and z.n_touches(3) == 1


def test_order_block_on_bos():
    f = ind.compute_features(gen_candles(500, seed=5, regimes=[(250, 0.0, 0.0006), (250, 0.002, 0.0006)]))
    st = market_structure(f, 3)
    obs = adv.find_order_blocks(f, st.cols)
    assert any(o.kind == "ob_bull" for o in obs)
    for o in obs:
        assert o.lo <= o.hi and o.formed >= o.meta["candle"]


def test_fibonacci_levels_and_ote():
    fib = adv.fibonacci(100, 200, +1)
    assert fib["0.5"] == 150 and fib["0.618"] == pytest.approx(138.2) and fib["ext1.272"] == pytest.approx(227.2)
    assert adv.in_ote(130, 100, 200, +1) and not adv.in_ote(190, 100, 200, +1)
    down = adv.fibonacci(100, 200, -1)
    assert down["0.5"] == 150 and down["0.618"] == pytest.approx(161.8)


def test_volume_profile_poc_and_value_area():
    rng = np.random.default_rng(0)
    rows = []
    for i in range(300):
        c = 100 + rng.normal(0, 0.4)
        rows.append((c, c + 0.3, c - 0.3, c, 50 if abs(c - 100) < 0.3 else 5))
    vp = adv.volume_profile(candles(rows))
    assert abs(vp.poc - 100) < 0.5
    assert vp.val < vp.poc < vp.vah
    assert vp.volume.sum() == pytest.approx(sum(r[4] for r in rows))


def test_ad_divergence_and_wyckoff_hint_shape():
    f = ind.compute_features(gen_candles(300, seed=9))
    assert adv.ad_divergence(f) in (-1, 0, 1)
    st = market_structure(f, 3)
    h = adv.wyckoff_hint(f, st.cols)
    assert {"phase", "confidence"} <= set(h)


# ------------------------------------------------------------------ order flow
def book(bid_q=(8, 6, 4, 2, 1), ask_q=(1, 2, 3, 4, 5), mid=100.0, tick=0.1):
    bids = [(mid - tick * (i + 1) / 2 * 1.0, q) for i, q in enumerate(bid_q)]
    asks = [(mid + tick * (i + 1) / 2 * 1.0, q) for i, q in enumerate(ask_q)]
    return bids, asks


def test_book_stats_obi_microprice_and_consistency():
    b, a = book()
    s = of.book_stats(b, a, 1)
    assert s.consistent and s.obi5 > 0 and s.microprice > s.mid
    crossed = of.book_stats([(101.0, 1)], [(100.0, 1)], 1)
    assert not crossed.consistent and crossed.issue == "crossed book"
    assert not of.book_stats([], [(100, 1)], 1).consistent


def test_slippage_walks_the_book():
    bids, asks = [(99.9, 1), (99.8, 10)], [(100.1, 1), (100.3, 10)]
    s_small, fill_small = of.expected_slippage_bps(bids, asks, "buy", 50)
    s_big, fill_big = of.expected_slippage_bps(bids, asks, "buy", 500)
    assert s_big > s_small > 0 and fill_small == 1.0
    _, fill_huge = of.expected_slippage_bps(bids, asks, "buy", 1e7)
    assert fill_huge < 1.0


def test_ofi_sign_and_trade_flow_no_future():
    up = of.order_flow_imbalance((100, 5, 100.2, 5), (100.1, 6, 100.3, 5))
    assert up > 0
    dn = of.order_flow_imbalance((100, 5, 100.2, 5), (99.9, 5, 100.1, 6))
    assert dn < 0
    trades = [(1000, 100, 1, "b"), (2000, 100, 2, "s"), (9000, 100, 50, "b")]
    f = of.trade_flow(trades, 5000, 10)
    assert f.buy_vol == 1 and f.sell_vol == 2 and f.n == 2         # the 9000ms trade is in the future
    assert of.absorption(of.TradeFlow(300, buy_vol=3, sell_vol=7, n=30), 0.0, 0.3) == 1
    assert of.absorption(of.TradeFlow(300, buy_vol=7, sell_vol=3, n=30), 0.0, -0.3) == -1


def test_flow_tracker_flags_liquidity_withdrawal():
    tr = of.FlowTracker(30)
    b, a = book(bid_q=(500,) * 5, ask_q=(500,) * 5)
    for t in range(10):
        s = tr.update(b, a, [], t * 1000)
    assert not s.liquidity_withdrawal
    b2, a2 = book(bid_q=(5,) * 5, ask_q=(5,) * 5)
    s = tr.update(b2, a2, [], 11_000)
    assert s.liquidity_withdrawal
    assert tr.update([(101, 1)], [(100, 1)], [], 12_000) is None   # inconsistent book is refused


# ------------------------------------------------------------------ regime
def _row(**kw):
    base = dict(adx=15, pdi=15, mdi=15, er=0.5, atr_pctile=0.5, atr_ratio=1.0, bw_pctile=0.5, rvol=1.0, close=100, ema20=100, ema50=100,
                ema200=100, atr=1.0, ret1=0.001, squeeze=False)
    base.update(kw)
    return pd.Series(base)


def test_regime_rules():
    assert classify(_row(adx=30, pdi=30, mdi=10, ema20=102, ema50=100, close=103))[0] == Regime.TREND_UP
    assert classify(_row(adx=30, pdi=10, mdi=30, ema20=98, ema50=100, close=97))[0] == Regime.TREND_DOWN
    assert classify(_row(adx=12, er=0.1))[0] == Regime.RANGE
    assert classify(_row(atr_pctile=0.95, er=0.1))[0] == Regime.DISORDERLY
    assert classify(_row(bw_pctile=0.05, squeeze=True))[0] == Regime.COMPRESSION
    assert classify(_row(ret1=0.06, close=100, atr=1.0))[0] == Regime.EXCEPTIONAL
    assert classify(_row(), spread_pct=0.8)[0] == Regime.LOW_LIQUIDITY
    r, conf, sec, drv = classify(_row(atr_pctile=0.9, adx=30, pdi=30, mdi=10, ema20=102, close=103, er=0.6))
    assert Regime.HIGH_VOL in sec and 0 < conf <= 1 and "adx" in drv


def test_regime_tracker_hysteresis_since_and_duration():
    tr = RegimeTracker(confirm=2)
    t = 0
    up = _row(adx=30, pdi=30, mdi=10, ema20=102, ema50=100, close=103)
    rg = _row(adx=12, er=0.1)
    s = tr.update(t, up)
    assert s.primary == Regime.TREND_UP
    s = tr.update(t + 3_600_000, rg)                                    # one range reading: no flip yet
    assert s.primary == Regime.TREND_UP
    s = tr.update(t + 7_200_000, rg)
    assert s.primary == Regime.RANGE and s.since == t + 7_200_000
    s = tr.update(t + 10_800_000, rg)
    assert s.duration_s == 3600
    s = tr.update(t + 11_000_000, _row(), spread_pct=1.0)               # immediate switch for liquidity
    assert s.primary == Regime.LOW_LIQUIDITY
    assert len(tr.history) == 3


def test_regime_detects_synthetic_phases():
    df = gen_candles(sum(r[0] for r in regime_path()), tf="1h", regimes=regime_path(), vol=0.001)
    fr = build_tf_frame(df, "1h")
    seen = {classify(fr.df.iloc[i])[0] for i in range(220, len(fr.df))}
    assert Regime.TREND_UP in seen or Regime.EXPANSION in seen
    assert len(seen) >= 3


# ------------------------------------------------------------------ multi-timeframe
def test_mtf_context_counts_groups_not_timeframes():
    from uqai.analysis.mtf import TFView
    df = gen_candles(900, drift=0.0007, vol=0.0004, seed=4)
    views = {}
    for tf in ("1m", "5m", "15m", "1h", "4h"):
        views[tf] = TFView(build_tf_frame(df, tf), len(df) - 1)
    ctx = mtf_context(views)
    assert set(ctx.group_bias) == {"micro", "signal", "macro"}
    assert ctx.independent_confirmations(+1) <= 3                      # never 5, even if all 5 TFs agree
    assert ctx.independent_confirmations(+1) + ctx.independent_confirmations(-1) <= 3
