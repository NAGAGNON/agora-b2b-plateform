"""Each strategy: one scenario that must fire, one where a single condition is missing, plus contract properties."""
from __future__ import annotations

import numpy as np
import pytest

from tests.helpers import fake_frame, fake_snapshot
from uqai.analysis.advanced import Zone
from uqai.analysis.orderflow import BookStats, FlowSummary, TradeFlow
from uqai.snapshot import DerivStats
from uqai.strategies.library import ALL, build_strategies
from uqai.types import Direction, MovePhase, Regime


def one(strat, snap):
    sigs = strat.evaluate(snap)
    return sigs


def S(sid):
    return build_strategies()[sid]


def htf(adx=28.0):
    return fake_frame("1h", last={"adx": adx})


# ------------------------------------------------------------------ scenarios that must fire
def trend_following_long(adx=28.0, macro=0.8):
    f15 = fake_frame("15m", last=dict(ema20=101.0, ema50=99.5, ema9=101.5, close=102.0, don_hi=101.8, dist_ema20_atr=1.0, rsi=62, macd_hist=0.1, sl=100.0))
    return fake_snapshot({"15m": f15, "1h": htf(adx)}, macro=macro, regime=Regime.TREND_UP)


def test_trend_following():
    sig = one(S("trend_following"), trend_following_long())
    assert len(sig) == 1 and sig[0].direction is Direction.LONG
    s = sig[0]
    assert s.stop == pytest.approx(99.75) and s.targets[0] == pytest.approx(102 + 2 * 2.25)
    assert not one(S("trend_following"), trend_following_long(adx=15))          # weak HTF trend -> nothing
    assert not one(S("trend_following"), trend_following_long(macro=0.1))       # HTF not aligned -> nothing


def test_trend_following_short_is_symmetric():
    f15 = fake_frame("15m", last=dict(ema20=99.0, ema50=100.5, ema9=98.5, close=98.0, don_lo=98.2, dist_ema20_atr=-1.0, rsi=38, macd_hist=-0.1, sh=100.0))
    sig = one(S("trend_following"), fake_snapshot({"15m": f15, "1h": htf()}, macro=-0.8, regime=Regime.TREND_DOWN))
    assert len(sig) == 1 and sig[0].direction is Direction.SHORT and sig[0].stop > sig[0].entry_ref and sig[0].targets[0] < sig[0].entry_ref


def pullback(rsi_prev=44, rej=True):
    f15 = fake_frame("15m", rows={-10: dict(close=104.0), -2: dict(rsi=rsi_prev)},
                     last=dict(ema20=101.0, ema50=99.5, low=100.9, close=101.5, rsi=48, rej_bull=rej))
    return fake_snapshot({"15m": f15, "1h": htf()}, macro=0.6, regime=Regime.TREND_UP)


def test_trend_pullback():
    sig = one(S("trend_pullback"), pullback())
    assert len(sig) == 1 and sig[0].prefers_limit and sig[0].stop == pytest.approx(99.0)
    assert not one(S("trend_pullback"), pullback(rej=False))                    # no rejection candle
    assert not one(S("trend_pullback"), pullback(rsi_prev=60))                  # RSI not turning up


def breakout(rvol=2.0, squeeze=True):
    f15 = fake_frame("15m", rows={-3: dict(squeeze=squeeze), -2: dict(adx=20)},
                     last=dict(open=101.8, close=103.0, high=103.2, don_hi=102.0, don_lo=99.0, body=1.2, rvol=rvol, adx=25, dist_ema20_atr=1.5, close_pos=0.8, ema20=101.5))
    return fake_snapshot({"15m": f15, "1h": htf()}, macro=0.2, regime=Regime.COMPRESSION)


def test_breakout():
    sig = one(S("breakout"), breakout())
    assert len(sig) == 1 and sig[0].stop == pytest.approx(100.5)
    assert not one(S("breakout"), breakout(rvol=1.1))                           # no volume
    assert not one(S("breakout"), breakout(squeeze=False))                      # no prior compression
    snap = breakout()
    snap.phase = MovePhase.ADVANCED
    assert not one(S("breakout"), snap)                                         # never chase an advanced move


def breakout_retest(held=True):
    rows = {-6: dict(bos_up=True, sh=101.0, rvol=2.0, close=102.0)}
    rows.update({p: dict(close=101.5) for p in (-5, -4, -3, -2)})      # the broken level holds on every bar after the break
    if not held:
        rows[-4] = dict(close=100.0)                                   # one close falls back well below the level
    f15 = fake_frame("15m", rows=rows, last=dict(low=100.9, close=101.4, rej_bull=True))
    return fake_snapshot({"15m": f15, "1h": htf()}, macro=0.5, regime=Regime.TREND_UP)


def test_breakout_retest():
    sig = one(S("breakout_retest"), breakout_retest())
    assert len(sig) == 1 and sig[0].stop == pytest.approx(100.5) and sig[0].prefers_limit
    assert not one(S("breakout_retest"), breakout_retest(held=False))           # level failed in between: not a clean retest


def test_liquidity_sweep():
    f15 = fake_frame("15m", last=dict(sweep_bull=True, rej_bull=True, close_pos=0.7, low=98.0, close=99.6, sweep_strength=2, rvol=1.6))
    sig = one(S("liquidity_sweep"), fake_snapshot({"15m": f15}, macro=0.1, regime=Regime.RANGE))
    assert len(sig) == 1 and sig[0].stop == pytest.approx(97.85)
    assert not one(S("liquidity_sweep"), fake_snapshot({"15m": f15}, macro=-0.9, regime=Regime.TREND_DOWN))   # no knife-catching against a strong HTF trend


def smc(tap=True):
    z = Zone("fvg_bull", 99.2, 100.4, 100)
    f15 = fake_frame("15m", rows={-10: dict(bos_up=True)}, last=dict(trend_state=1, sh=106.0, sl=98.0, low=99.8 if tap else 101.0, close=100.0, open=99.9), zones=[z])
    return fake_snapshot({"15m": f15, "1h": htf()}, macro=0.3, regime=Regime.TREND_UP)


def test_smc_ict():
    sig = one(S("smc_ict"), smc())
    assert len(sig) == 1 and sig[0].stop == pytest.approx(98.95) and sig[0].targets[0] == 106.0 and sig[0].entry_low == 99.2
    assert not one(S("smc_ict"), smc(tap=False))                                # price never tapped the FVG


def mean_rev(regime=Regime.RANGE, adx=15):
    f15 = fake_frame("15m", last=dict(low=97.5, open=97.6, close=98.2, rsi=28, adx=adx, bb_lo=98.0, bb_mid=100.0, bb_up=102.0))
    return fake_snapshot({"15m": f15}, regime=regime)


def test_mean_reversion_only_in_ranges():
    sig = one(S("mean_reversion"), mean_rev())
    assert len(sig) == 1 and sig[0].targets[0] == 100.0 and sig[0].stop == pytest.approx(97.0)
    assert not one(S("mean_reversion"), mean_rev(regime=Regime.TREND_DOWN))      # never fade a trend
    assert not one(S("mean_reversion"), mean_rev(adx=30))


def momentum(rvol=1.6):
    f15 = fake_frame("15m", rows={-2: dict(macd_hist=0.1)},
                     last=dict(roc5=0.01, roc20=0.02, macd_hist=0.3, close=102.0, vwap=100.5, rvol=rvol, adx=24, ema9=101.5, ema20=101.0, ema50=99.5, rsi=62, dist_ema20_atr=1.2))
    return fake_snapshot({"15m": f15, "1h": htf()}, macro=0.5, regime=Regime.TREND_UP)


def test_momentum_and_phase_gate():
    assert len(one(S("momentum"), momentum())) == 1
    assert not one(S("momentum"), momentum(rvol=1.0))
    s = momentum()
    s.phase = MovePhase.EXHAUSTED
    assert not one(S("momentum"), s)                                            # exhausted move is not bought


def test_volatility_expansion():
    rows = {p: dict(bw_pctile=0.1) for p in range(-11, -1)}
    f15 = fake_frame("15m", rows=rows, last=dict(atr_ratio=1.6, rvol=2.0, impulse_up=True, close=103.0, low=101.5))
    sig = one(S("volatility_expansion"), fake_snapshot({"15m": f15}, macro=0.2, regime=Regime.EXPANSION))
    assert len(sig) == 1 and sig[0].stop == pytest.approx(101.5)
    f2 = fake_frame("15m", last=dict(atr_ratio=1.6, rvol=2.0, impulse_up=True, close=103.0, low=101.5))
    assert not one(S("volatility_expansion"), fake_snapshot({"15m": f2}, macro=0.2))                  # no prior compression


def flow(obi=0.3, cvd=0.3, buy=0.7, withdrawal=False, absorption=0):
    b = BookStats(1, 99.95, 100.05, 100.0, 0.05, 100.0, obi, obi, 1e4, 1e4, 1e5, 1e5, True)
    return FlowSummary(b, TradeFlow(60), TradeFlow(300, buy_vol=buy * 10, sell_vol=(1 - buy) * 10, n=50), cvd, 10.0, obi, absorption, withdrawal, 0.0)


def test_order_flow_needs_real_flow_data():
    f5 = fake_frame("5m")
    assert not one(S("order_flow"), fake_snapshot({"5m": f5}))                                         # no book/trades -> nothing (no fake flow)
    sig = one(S("order_flow"), fake_snapshot({"5m": f5}, flow=flow()))
    assert len(sig) == 1 and sig[0].direction is Direction.LONG and sig[0].brain == "orderflow"
    assert not one(S("order_flow"), fake_snapshot({"5m": f5}, flow=flow(withdrawal=True)))          # liquidity pulled
    assert not one(S("order_flow"), fake_snapshot({"5m": f5}, flow=flow(obi=0.05, cvd=0.0, buy=0.5)))
    short = one(S("order_flow"), fake_snapshot({"5m": f5}, flow=flow(obi=-0.3, cvd=-0.3, buy=0.3)))
    assert len(short) == 1 and short[0].direction is Direction.SHORT


def test_data_gated_strategies_stay_silent_without_real_data():
    f15, f5 = fake_frame("15m"), fake_frame("5m")
    base = fake_snapshot({"15m": f15, "5m": f5})
    for sid in ("liquidation_cascade", "funding_rate", "open_interest"):
        assert S(sid).missing_data(base.available_data()), sid
        assert not one(S(sid), base)
    assert "funding" not in base.available_data()


def test_liquidation_cascade_with_real_data_shape():
    rows = {-4: dict(close=102.0)}
    f5 = fake_frame("5m", rows=rows, last=dict(close=100.0, open=99.4, low=99.0, rvol=2.5))
    d = DerivStats(liq_long_usd_15m=5e6, liq_short_usd_15m=1e5, liq_baseline_usd_15m=5e5)
    sig = one(S("liquidation_cascade"), fake_snapshot({"5m": f5}, derivs=d, regime=Regime.HIGH_VOL))
    assert len(sig) == 1 and sig[0].direction is Direction.LONG
    quiet = DerivStats(liq_long_usd_15m=6e5, liq_short_usd_15m=1e5, liq_baseline_usd_15m=5e5)
    assert not one(S("liquidation_cascade"), fake_snapshot({"5m": f5}, derivs=quiet))


def test_funding_and_open_interest_with_real_data_shape():
    f15 = fake_frame("15m", last=dict(dist_ema20_atr=2.0, rej_bear=True, high=102.5, close=101.5))
    d = DerivStats(funding_rate=0.0003, funding_pctile=0.97)
    sig = one(S("funding_rate"), fake_snapshot({"15m": f15}, derivs=d, regime=Regime.RANGE))
    assert len(sig) == 1 and sig[0].direction is Direction.SHORT and sig[0].brain == "quant"
    assert not one(S("funding_rate"), fake_snapshot({"15m": f15}, derivs=DerivStats(funding_rate=0.0001, funding_pctile=0.6)))
    f2 = fake_frame("15m", last=dict(close=102.0, don_hi=101.0, rvol=1.4, ema20=100.5))
    oi = one(S("open_interest"), fake_snapshot({"15m": f2}, macro=0.3, derivs=DerivStats(open_interest=1e9, oi_change_1h_pct=3.0), regime=Regime.TREND_UP))
    assert len(oi) == 1 and oi[0].direction is Direction.LONG


# ------------------------------------------------------------------ contract properties
SCENARIOS = {"trend_following": trend_following_long, "trend_pullback": pullback, "breakout": breakout, "breakout_retest": breakout_retest,
             "smc_ict": smc, "mean_reversion": mean_rev, "momentum": momentum}


@pytest.mark.parametrize("sid", list(SCENARIOS))
def test_signal_contract(sid):
    s = one(S(sid), SCENARIOS[sid]())[0]
    assert s.strategy_id == sid and s.symbol == "BTC/EUR" and 0 <= s.confidence <= 1
    d = s.direction.value
    assert (s.entry_ref - s.stop) * d > 0, "stop must be on the losing side"
    assert all((t - s.entry_ref) * d > 0 for t in s.targets), "targets must be on the winning side"
    assert s.entry_low <= s.entry_ref <= s.entry_high or s.prefers_limit
    assert s.invalidation and s.rationale and s.features_used and s.rr(0) > 0.9
    assert 0.3 <= s.risk_per_unit / 1.0 <= 6.0                                  # stop distance sane in ATR units
    assert s.tags["regime"] and s.tags["max_bars"] > 0


def test_unfavourable_regime_lowers_confidence_and_bad_data_does_too():
    good = one(S("trend_following"), trend_following_long())[0].confidence
    snap = trend_following_long()
    snap.regime.primary = Regime.DISORDERLY
    assert one(S("trend_following"), snap)[0].confidence < good
    snap2 = trend_following_long()
    snap2.dq.score = 0.5
    assert one(S("trend_following"), snap2)[0].confidence == pytest.approx(good * 0.5, rel=0.01)


def test_absurd_stops_are_rejected_not_clamped():
    f = fake_frame("15m", last=dict(sweep_bull=True, rej_bull=True, close_pos=0.7, low=90.0, close=99.6, sweep_strength=1))     # 9.6 ATR stop
    assert not one(S("liquidity_sweep"), fake_snapshot({"15m": f}, macro=0.1))


def test_nan_inputs_never_produce_signals():
    f = fake_frame("15m", last=dict(atr=np.nan))
    assert not one(S("trend_following"), fake_snapshot({"15m": f, "1h": htf()}, macro=0.8))


def test_registry_and_config_switch_off():
    all_s = build_strategies()
    assert set(all_s) == {c.id for c in ALL} and len(all_s) == 13
    assert "breakout" not in build_strategies({"breakout": {"enabled": False}})
    assert build_strategies({"momentum": {"x": 1}})["momentum"].params["x"] == 1


def test_exit_checks():
    snap = fake_snapshot({"15m": fake_frame("15m", last=dict(close=99.0, ema50=100.0, macd_hist=-0.2)), "1h": htf()}, regime=Regime.RANGE)
    assert S("trend_following").exit_check(1, snap) is not None and S("trend_following").exit_check(-1, snap) is None
    assert S("momentum").exit_check(1, snap) is not None
