"""Catastrophe-stop study (research only): mechanics on synthetic data with known outcomes, causality, frozen-spec protection, isolation."""
from __future__ import annotations

import ast
import json
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

from uqai.backtest import catastrophe as cz
from uqai.backtest import horizon as hz

SRC = Path(cz.__file__).resolve().parents[1]
SPEC = json.loads(cz.SPEC_PATH.read_text(encoding="utf-8"))
SPEC_SHA256 = "93039e280b2cb81c3bb1ed6b722fb008c5d6e8047a6c64f4ec8098f3bd6b4193"


def mk(opens, lows, closes=None, atr=2.0, rlow=90.0, T=None):
    """One-asset market: bar j has open opens[j], low lows[j], close closes[j] (default = open)."""
    n = len(opens)
    T = T or n
    pad = lambda x: np.r_[np.asarray(x, float), np.full(T - n, np.nan)][None, :]       # noqa: E731
    O, L = pad(opens), pad(lows)
    C = pad(closes if closes is not None else opens)
    Cf = pd.DataFrame(C.T).ffill().to_numpy().T
    return SimpleNamespace(O=O, L=L, C=C, Cf=Cf, H=O, ATR=np.full((1, T), atr), RLOW=np.full((1, T), rlow), end=np.array([n - 1]), T=T)


def spec(kind, p=0.0):
    return cz.StopSpec(f"{kind}{p}", kind, p)


# ---------------------------------------------------------------------------------------------------- frozen specification
def test_frozen_spec_is_untouched_and_study_constants_follow_it():
    assert cz.spec_digest() == SPEC_SHA256, "the frozen forward-test specification changed: the stop study must not alter it"
    assert cz.N_BARS == SPEC["breakout_days"] * 6 and cz.HOLD_BARS == SPEC["hold_days"] * 6
    assert cz.SLOT == SPEC["slot_fraction"] and cz.MAXPOS == SPEC["max_positions"] and cz.CAP == SPEC["capital_eur"]
    assert SPEC["stop_loss"] is None if "stop_loss" in SPEC else True
    assert len(cz.frozen_bases()) == 29


def test_study_module_is_isolated_from_execution_and_live_code():
    tree = ast.parse(Path(cz.__file__).read_text(encoding="utf-8"))
    mods = set()
    for n in ast.walk(tree):
        if isinstance(n, ast.ImportFrom):
            mods.add(("." * n.level) + (n.module or ""))
        elif isinstance(n, ast.Import):
            mods.update(a.name for a in n.names)
    text = " ".join(sorted(mods))
    for banned in ("forward", "execution", "security", "exchanges", "ops", "api", "runtime", "cli", "cycle"):
        assert banned not in {m.split(".")[-1] for m in mods if "uqai" in m or m.startswith(".")} or banned == "exchanges" and False, (banned, text)
    # the risk engine is imported read-only, inside the compatibility check only (never at module level)
    assert not any(isinstance(n, (ast.Import, ast.ImportFrom)) and "risk" in (getattr(n, "module", "") or "") for n in tree.body)


# ---------------------------------------------------------------------------------------------------- stop mechanics
def test_no_stop_exits_at_the_open_after_five_days():
    n = cz.HOLD_BARS + 3
    m = mk([100.0] * n, [95.0] * n)
    r = cz.resolve(m, 0, 1, spec("none"))
    assert r.kind == "time" and r.bar == 1 + cz.HOLD_BARS and r.px == 100.0 and r.f0 == 0.0


def test_intrabar_stop_fills_at_the_level_plus_stop_slippage():
    n = cz.HOLD_BARS + 3
    lows = [100.0] * n
    opens = [100.0] * n
    lows[5] = 85.0                                                   # bar 5 trades down through the 90 stop; it opened at 100
    m = mk(opens, lows)
    r = cz.resolve(m, 0, 1, spec("pct", 0.10))
    assert r.kind == "stop" and r.bar == 5 and not r.gap
    assert r.level == pytest.approx(90.0) and r.px == pytest.approx(90.0 * (1 - cz.STOP_SLIP))
    assert cz.net_return(100.0, r) < -0.10                           # a 10 % stop costs more than 10 % once fees and slippage are paid


def test_gap_below_the_stop_fills_at_the_open_not_at_the_stop():
    n = cz.HOLD_BARS + 3
    opens = [100.0] * n
    lows = [100.0] * n
    opens[7], lows[7] = 70.0, 68.0                                   # the bar OPENS 22 % under the 90 stop
    m = mk(opens, lows)
    r = cz.resolve(m, 0, 1, spec("pct", 0.10))
    assert r.kind == "stop" and r.gap and r.px == pytest.approx(70.0 * (1 - cz.STOP_SLIP))
    assert r.px < r.level                                            # the gap loss is NOT capped at the stop level: this is what "catastrophe" stops cannot promise
    assert cz.net_return(100.0, r) < -0.30


def test_entry_bar_can_stop_out_immediately():
    n = cz.HOLD_BARS + 3
    opens = [100.0] * n
    lows = [100.0] * n
    lows[1] = 80.0
    r = cz.resolve(mk(opens, lows), 0, 1, spec("pct", 0.10))
    assert r.kind == "stop" and r.bar == 1


def test_trailing_stop_only_ratchets_up():
    n = cz.HOLD_BARS + 3
    closes = [100.0, 100.0] + [110.0 + k for k in range(10)] + [119.0] * (n - 12)       # climbs to 119, then flat
    opens = list(closes)
    lows = list(closes)
    lows[20] = 111.0                                                 # a dip that is above the trailed stop (119 - 4*2 = 111 is not above... see below)
    m = mk(opens, lows, closes, atr=2.0)
    r = cz.resolve(m, 0, 1, spec("trail", 4))
    # initial stop = 100 - 4*2 = 92; after the climb the stop is 119 - 8 = 111 and never goes back down
    assert r.kind == "stop" and r.bar == 20 and r.level == pytest.approx(111.0)
    assert r.level > 92.0


def test_atr_and_range_stops_refuse_the_entry_when_the_level_is_unknown():
    n = cz.HOLD_BARS + 3
    m = mk([100.0] * n, [100.0] * n, atr=float("nan"), rlow=float("nan"))
    assert cz.resolve(m, 0, 1, spec("atr", 4)) is None              # no valid stop => no entry (the engine's invariant)
    assert cz.resolve(m, 0, 1, spec("range", 0.3)) is None


def test_range_stop_is_capped_at_its_maximum_distance():
    n = cz.HOLD_BARS + 3
    m = mk([100.0] * n, [100.0] * n, rlow=40.0)                      # the 20-day low is 60 % away: the cap (30 %) must apply
    assert cz.initial_stop(m, 0, 1, spec("range", 0.30)) == pytest.approx(70.0)


def test_risk_derived_stops_follow_the_slot_arithmetic():
    assert cz.risk_stop_fraction(0.50) == pytest.approx(0.50 / 100 / 0.05 - cz.ROUND_TRIP_COST)
    assert cz.risk_stop_fraction(0.25) < cz.risk_stop_fraction(0.50) < cz.risk_stop_fraction(0.75)
    # a SLOT-sized position stopped out at that distance loses (about) the stated share of equity, costs and stop slippage included
    f = cz.risk_stop_fraction(0.50)
    loss_eur = cz.SLOT * cz.CAP * (f + cz.ROUND_TRIP_COST)
    assert loss_eur / cz.CAP * 100 == pytest.approx(0.50)


# ---------------------------------------------------------------------------------------------------- causality
def test_atr_uses_completed_days_only():
    rng = np.random.default_rng(3)
    idx = pd.date_range("2024-01-01", periods=6 * 60, freq="4h", tz="UTC")
    c = 100 + np.cumsum(rng.normal(0, 1, len(idx)))
    df = pd.DataFrame({"open": c, "high": c + 1, "low": c - 1, "close": c, "volume": 1.0}, index=idx)
    a1 = hz.make_asset("X/EUR", "4h", df)
    base = cz._daily_atr_causal(a1)
    df2 = df.copy()
    df2.iloc[-1, df2.columns.get_loc("high")] += 500.0               # a spike in the LAST bar of the last day
    a2 = hz.make_asset("X/EUR", "4h", df2)
    changed = cz._daily_atr_causal(a2)
    last_day = idx[-1].floor("D")
    same_day = idx.floor("D") == last_day
    assert np.allclose(base[same_day], changed[same_day], equal_nan=True)     # the day in progress never feeds its own ATR


def test_variants_are_declared_up_front_with_unique_keys_and_three_pre_registered_risk_stops():
    v = cz.variants()
    keys = [s.key for s in v]
    assert len(keys) == len(set(keys)) and keys[0] == "none"
    assert set(cz.PRE_REGISTERED) <= set(keys) and all(k.startswith("risk") for k in cz.PRE_REGISTERED)


# ---------------------------------------------------------------------------------------------------- portfolio on a toy market
def toy_market(n_assets=3, bars=200, entry_bar=10):
    A = n_assets
    O = np.full((A, bars), 100.0)
    L = np.full((A, bars), 99.0)
    C = np.full((A, bars), 100.0)
    ev = np.zeros((A, bars), bool)
    ev[:, entry_bar - 1] = True
    days = pd.date_range("2024-01-01", periods=bars // 6 + 1, freq="D", tz="UTC")
    idx = pd.date_range("2024-01-01", periods=bars, freq="4h", tz="UTC")
    day_last = np.array([min(6 * d + 5, bars - 1) for d in range(bars // 6)])
    return SimpleNamespace(O=O, L=L, C=C, Cf=C.copy(), H=O.copy(), ATR=np.full((A, bars), 2.0), RLOW=np.full((A, bars), 95.0), end=np.full(A, bars - 1), T=bars, EV=ev,
                           STR=np.full((A, bars), 0.01), syms=[f"A{i}/EUR" for i in range(A)], idx=idx, day_last=day_last, days=pd.DatetimeIndex(idx.floor("D")[day_last]))


def test_portfolio_baseline_pays_costs_and_never_exceeds_the_slots():
    m = toy_market(7)                                                # 7 simultaneous signals, 5 slots
    r = cz.run_portfolio(m, spec("none"), "frozen")
    assert len(r.trades) == cz.MAXPOS
    assert r.exposure.max() <= cz.MAXPOS * cz.SLOT + 1e-9
    assert (r.trades["stopped"] == False).all()                       # noqa: E712
    # flat price: every trade loses exactly the round-trip cost
    assert r.trades["net"].iloc[0] == pytest.approx(100 * (1 - cz.CS) / (100 * (1 + cz.CS)) - 1)


def test_portfolio_stop_loss_is_realised_and_logged():
    m = toy_market(1)
    m.L[0, 20] = 80.0                                                # a 20 % wick through a 10 % stop
    r = cz.run_portfolio(m, spec("pct", 0.10), "frozen")
    t = r.trades.iloc[0]
    assert bool(t["stopped"]) and not bool(t["gap"]) and t["x"] == 20
    assert t["pnl"] < 0 and t["beyond"] > 0                           # filled beyond the stop level because of the stop slippage


def test_entry_is_skipped_when_no_stop_can_be_computed():
    m = toy_market(1)
    m.ATR[:] = np.nan
    r = cz.run_portfolio(m, spec("atr", 4), "frozen")
    assert len(r.trades) == 0 and r.skipped["no_stop_possible"] == 1


def test_engine_mode_refuses_the_baseline_because_it_has_no_stop():
    r = cz.run_portfolio(toy_market(2), spec("none"), "engine", 0.5, 2)
    assert len(r.trades) == 0 and r.skipped["no_stop_possible"] == 2


def test_engine_mode_sizes_from_risk_not_from_the_slot():
    m = toy_market(1)
    s = cz.StopSpec("risk050", "risk", 0.50)
    r = cz.run_portfolio(m, s, "engine", 0.50, 2)
    f = cz.risk_stop_fraction(0.50)
    assert r.trades["notional"].iloc[0] == pytest.approx(0.005 * cz.CAP / (f + cz.ROUND_TRIP_COST))
    assert r.trades["notional"].iloc[0] == pytest.approx(cz.SLOT * cz.CAP)       # 0.50 % risk on a 5 % slot IS the frozen slot: the identity the "euro stop" rests on
    m2 = toy_market(1)
    r2 = cz.run_portfolio(m2, spec("pct", 0.10), "engine", 0.25, 3)               # a 10 % stop with a 0.25 % risk budget
    assert r2.trades["notional"].iloc[0] == pytest.approx(0.0025 * cz.CAP / (0.10 + cz.ROUND_TRIP_COST))
    assert r2.trades["notional"].iloc[0] < cz.SLOT * cz.CAP / 2                  # the engine sizes it below half of the frozen slot


# ---------------------------------------------------------------------------------------------------- the real Risk Engine (read-only)
def test_real_risk_engine_cannot_hold_the_frozen_slot_with_a_wide_stop():
    df = cz.engine_compat(300.0)
    free = ~df.all_positions_in_one_correlation_cluster
    pick = lambda pct: df[np.isclose(df.stop_pct, pct) & free].iloc[0]                  # noqa: E731
    narrow, wide, mid = pick(3.0), pick(30.0), pick(10.0)
    assert narrow.first_position_approved and narrow.first_notional_eur > 15.0 * 0.9
    assert mid.first_notional_eur < 15.0 / 2                          # at a 10 % stop the engine sizes below half of the frozen slot
    assert not wide.first_position_approved and "below the minimum" in wide.why_the_next_is_refused
    assert (df.positions_accepted_in_a_row <= 3).all()                # max_positions = 3 is never exceeded
    corr = df[df.all_positions_in_one_correlation_cluster & df.first_position_approved]
    assert (corr.positions_accepted_in_a_row <= 2).all()              # max_correlated_positions = 2
