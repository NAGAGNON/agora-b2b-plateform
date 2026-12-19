from __future__ import annotations

import pytest

from tests.conftest import BTC, ETH, PERP
from tests.helpers import NOW, fake_frame
from uqai.analysis.mtf import TFView
from uqai.config import CostConfig, UniverseConfig
from uqai.costs import breakeven_p, estimate_round_trip, expected_r, net_rr
from uqai.exchanges.base import Ticker
from uqai.scanner import build_universe, detect_phase, history_screen, quick_scan, shortlist
from uqai.types import Instrument, MovePhase


# ---------------------------------------------------------------- costs
def test_round_trip_costs_are_pessimistic_and_itemised():
    c = estimate_round_trip(BTC, 0.05, CostConfig())
    assert c.fee == pytest.approx(0.008) and c.spread == pytest.approx(0.0005)
    assert c.slippage == pytest.approx(0.0004 + 0.0012)                   # 4 bps entry + 12 bps stop exit
    assert c.total == pytest.approx(0.0101)
    assert c.in_r(100.0, 2.0) == pytest.approx(0.505)
    maker = estimate_round_trip(BTC, 0.05, CostConfig(), entry_passive=True)
    assert maker.total < c.total and maker.spread == pytest.approx(0.00025)


def test_net_rr_and_expectancy_after_costs():
    c = estimate_round_trip(BTC, 0.05, CostConfig())
    assert net_rr(100, 98, 104, c) == pytest.approx((4 - 1.01) / (2 + 1.01))
    assert net_rr(100, 98, 101, c) < 0                                      # target smaller than the costs
    assert expected_r(0.5, 2.0, 0.5) == pytest.approx(0.0)                  # 0.5*2 - 0.5 - 0.5
    assert breakeven_p(2.0, 0.5) == pytest.approx(0.5)
    assert breakeven_p(2.0, 0.0) == pytest.approx(1 / 3)                    # classic 2R break-even


def test_funding_only_for_derivatives_and_sign_follows_direction():
    perp = estimate_round_trip(PERP, 0.02, CostConfig(), funding_rate=0.0003, hold_hours=16, direction=1)
    short = estimate_round_trip(PERP, 0.02, CostConfig(), funding_rate=0.0003, hold_hours=16, direction=-1)
    assert perp.funding == pytest.approx(0.0006) and short.funding == pytest.approx(-0.0006)   # long pays, short receives
    assert estimate_round_trip(BTC, 0.02, CostConfig(), funding_rate=0.0003, hold_hours=16).funding == 0.0


# ---------------------------------------------------------------- universe
def inst(base, tick=0.0001, status="online", quote="EUR"):
    return Instrument("kraken", f"{base}/{quote}", f"{base}{quote}", base, quote, tick_size=tick, status=status)


def tk(sym, last=100.0, spread=0.05, vol=5e6, ts=NOW):
    h = last * spread / 200
    return Ticker(sym, last - h, last + h, last, vol, ts, open_24h=last * 0.97)


def test_universe_filters_with_explicit_reasons():
    ins = [BTC, ETH, inst("USDT"), inst("ALT"), inst("WIDE"), inst("OFF", status="cancel_only"), inst("COARSE", tick=0.5), inst("NEW"), inst("USDQ", quote="USD"), PERP]
    tick = {"BTC/EUR": tk("BTC/EUR", 45000, vol=5e7), "ETH/EUR": tk("ETH/EUR", 3000, vol=2e7), "USDT/EUR": tk("USDT/EUR", 0.92, vol=9e7),
            "ALT/EUR": tk("ALT/EUR", vol=1e5), "WIDE/EUR": tk("WIDE/EUR", spread=0.6), "OFF/EUR": tk("OFF/EUR"), "COARSE/EUR": tk("COARSE/EUR", last=100.0),
            "NEW/EUR": tk("NEW/EUR", ts=NOW - 3_600_000)}
    r = build_universe(ins, tick, UniverseConfig(), now_ms=NOW)
    assert r.symbols() == ["BTC/EUR", "ETH/EUR"]                            # sorted by liquidity; USD pair and perpetual silently out of scope
    assert "stablecoin" in r.excluded["USDT/EUR"] and "volume" in r.excluded["ALT/EUR"] and "spread" in r.excluded["WIDE/EUR"]
    assert "status" in r.excluded["OFF/EUR"] and "coarse" in r.excluded["COARSE/EUR"] and "stale" in r.excluded["NEW/EUR"]
    assert "BTC-PERP" not in r.excluded and "USDQ/USD" not in r.excluded


def test_history_screen_quarantines_new_and_illiquid_listings():
    cfg = UniverseConfig()
    assert history_screen("X/EUR", fake_frame("1h", n=450), cfg) is None
    assert "history" in history_screen("X/EUR", fake_frame("1h", n=120), cfg)
    assert history_screen("X/EUR", None, cfg) is not None
    dead = fake_frame("1h", n=450, rows={i: dict(volume=0.0) for i in range(300, 450, 3)})
    assert "no volume" in history_screen("X/EUR", dead, cfg)
    flat = fake_frame("1h", n=450, rows={i: dict(high=100.0, low=100.0) for i in range(300, 450, 3)})     # 1 in 3 = 17 % > 15 % threshold
    assert "flat" in history_screen("X/EUR", flat, cfg)


def test_listing_quarantine_setting_can_only_tighten_the_history_requirement():
    import dataclasses
    base = UniverseConfig()                                                   # 400 candles required by default, quarantine 14 d = 336 candles
    assert history_screen("X/EUR", fake_frame("1h", n=450), base) is None
    strict = dataclasses.replace(base, new_listing_quarantine_days=30)        # 720 candles
    assert "720" in history_screen("X/EUR", fake_frame("1h", n=450), strict)
    lax = dataclasses.replace(base, new_listing_quarantine_days=1)
    assert history_screen("X/EUR", fake_frame("1h", n=300), lax) is not None, "a short quarantine must not loosen min_history_candles_1h"


# ---------------------------------------------------------------- movement phases
def phase(rows=None, **last):
    f = fake_frame("15m", rows=rows, last=last)
    return detect_phase(TFView(f, len(f.df) - 1))


def test_phase_start_after_compression():
    p = phase(rows={-4: dict(squeeze=True)}, close=101.2, dist_ema20_atr=1.2, rvol=2.0, atr_ratio=1.3, don_hi=101.0)
    assert p.phase is MovePhase.START and p.direction == 1


def test_phase_confirmation_needs_alignment_not_volume_spike():
    p = phase(ema9=101.5, ema20=101.0, ema50=100.0, close=101.8, dist_ema20_atr=0.8, adx=25, rvol=1.0)
    assert p.phase is MovePhase.CONFIRMATION and p.direction == 1


def test_phase_advanced_and_exhausted_block_chasing():
    assert phase(close=102.5, ema20=100.0, dist_ema20_atr=2.5).phase is MovePhase.ADVANCED
    ex = phase(close=104.0, ema20=100.0, dist_ema20_atr=4.0, rsi=85)
    assert ex.phase is MovePhase.EXHAUSTED and ex.extension_atr == pytest.approx(4.0)
    assert phase(close=102.8, ema20=100.0, dist_ema20_atr=2.8, rsi=80).phase is MovePhase.EXHAUSTED     # lower extension but RSI extreme
    short = phase(close=96.0, ema20=100.0, dist_ema20_atr=-4.0, rsi=15)
    assert short.phase is MovePhase.EXHAUSTED and short.direction == -1


def test_phase_reversal_and_none():
    r = phase(rows={-3: dict(choch_up=True)}, rej_bull=True)
    assert r.phase is MovePhase.REVERSAL and r.direction == 1
    assert phase().phase is MovePhase.NONE
    assert detect_phase(TFView(fake_frame("15m", n=20), 19)).phase is MovePhase.NONE


# ---------------------------------------------------------------- scan score
def test_quick_scan_ranks_active_start_above_quiet_and_excludes_short_history():
    cfg = UniverseConfig()
    hot = fake_frame("15m", rows={-4: dict(squeeze=True)}, last=dict(close=101.2, dist_ema20_atr=1.2, rvol=3.0, atr_ratio=1.5, don_hi=101.0, roc5=0.01, adx=28))
    quiet = fake_frame("15m")
    h1 = fake_frame("1h", n=450)
    t = tk("X/EUR")
    a, b = quick_scan("HOT/EUR", hot, h1, t, NOW, cfg), quick_scan("QUIET/EUR", quiet, h1, t, NOW, cfg)
    assert a.excluded is None and a.score > 40 and a.phase.phase is MovePhase.START and b.score < 5
    c = quick_scan("NEW/EUR", hot, fake_frame("1h", n=100), t, NOW, cfg)
    assert c.excluded and c.score == 0
    exhausted = fake_frame("15m", last=dict(close=104.0, dist_ema20_atr=4.0, rvol=3.0, atr_ratio=1.5, roc5=0.03, rsi=85))
    assert quick_scan("TOP/EUR", exhausted, h1, t, NOW, cfg).score < a.score        # a blown-off move is not the most interesting one
    illiquid = quick_scan("THIN/EUR", hot, h1, tk("THIN/EUR", spread=0.2, vol=6e5), NOW, cfg)
    assert illiquid.score < a.score


def test_shortlist_keeps_forced_symbols_and_limits_size():
    cfg = UniverseConfig()
    hot = fake_frame("15m", last=dict(close=101.2, dist_ema20_atr=1.2, rvol=3.0, atr_ratio=1.5, roc5=0.01, adx=28, don_hi=101.0), rows={-4: dict(squeeze=True)})
    h1, t = fake_frame("1h", n=450), tk("X/EUR")
    res = [quick_scan(f"S{i}/EUR", hot, h1, t, NOW, cfg) for i in range(6)] + [quick_scan("BTC/EUR", fake_frame("15m"), h1, t, NOW, cfg),
                                                                                  quick_scan("OLD/EUR", hot, fake_frame("1h", n=50), t, NOW, cfg)]
    sl = shortlist(res, 3, always=["BTC/EUR"])
    syms = [r.symbol for r in sl]
    assert "BTC/EUR" in syms and len(syms) == 4 and "OLD/EUR" not in syms
