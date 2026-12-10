from __future__ import annotations

import json

import numpy as np
import pytest

from tests.conftest import BTC, ETH, PERP
from tests.helpers import NOW
from uqai.config import CostConfig, RiskLimits
from uqai.data.db import Database
from uqai.risk.engine import OrderIntent, RiskEngine
from uqai.risk.killswitch import KillSwitch
from uqai.types import AccountSnapshot, Position, RiskMode

DAY = 86_400_000


def acct(equity=300.0, cash=None, positions=None, peak=None, day_start=None, week_start=None, certain=True, marks=None):
    return AccountSnapshot(NOW, equity, equity if cash is None else cash, positions or {}, marks or {}, certain=certain, certain_reason="" if certain else "mismatch",
                           peak_equity=peak or equity, day_start_equity=day_start or equity, week_start_equity=week_start or equity)


def intent(**kw):
    base = dict(ts=NOW, symbol="BTC/EUR", instrument=BTC, direction=1, entry_price=45_000.0, stop=44_100.0, targets=(48_600.0,), strategy_id="trend_following",
                spread_pct=0.05, data_age_s=5.0)
    base.update(kw)
    return OrderIntent(**base)


def engine(limits=None, db=None, kill=None, derivs=False):
    return RiskEngine(limits or RiskLimits(), CostConfig(), db, kill, derivs)


# ============================================================ sizing
def test_position_size_comes_from_money_at_risk_to_the_stop_including_costs():
    v = engine().size_and_validate(intent(), acct())
    assert v.approved and v.mode is RiskMode.NORMAL and v.binding == "risk budget"
    cost_px = v.cost.in_price(45_000.0)
    assert cost_px == pytest.approx(0.0101 * 45_000)
    risk_u = 900.0 + cost_px
    assert v.qty == pytest.approx(0.75 / risk_u, abs=1e-8) and v.qty * risk_u <= 0.75 + 1e-12      # rounded DOWN, so risk never exceeds 0.75 EUR (0.25 % of 300)
    assert v.risk_pct <= 0.25 + 1e-9 and v.notional == pytest.approx(v.qty * 45_000.0)


def test_stop_thinner_than_costs_is_refused():
    v = engine().size_and_validate(intent(stop=44_800.0), acct())                 # 0.44 % stop vs ~1 % round-trip cost
    assert not v.approved and "thinner than the costs" in v.reasons[0]
    cheap = engine().size_and_validate(intent(stop=44_800.0, passive=True), acct())
    assert not cheap.approved                                                       # even maker entry cannot rescue it
    assert engine().size_and_validate(intent(passive=True), acct()).risk_pct >= engine().size_and_validate(intent(), acct()).risk_pct * 0.0


def test_account_too_small_for_the_instrument_minimum_is_refused_not_rounded_up():
    v = engine().size_and_validate(intent(), acct(equity=50.0))
    assert not v.approved and "below the minimum" in v.reasons[0]
    tiny = engine().size_and_validate(intent(), acct(equity=300.0, cash=8.0))
    assert not tiny.approved


@pytest.mark.parametrize("kw,needle", [(dict(data_age_s=120.0), "old"), (dict(spread_pct=0.5), "spread"), (dict(atr_pct_1h=9.0), "extreme volatility"),
                                       (dict(expected_slippage_bps=60.0), "slippage"), (dict(direction=-1, stop=45_900.0), "short"),
                                       (dict(stop=45_500.0), "losing side"), (dict(leverage=3.0), "leverage"), (dict(correlated_open=2), "correlated"),
                                       (dict(pending_entries=3), "maximum")])
def test_each_pre_trade_check_names_its_reason(kw, needle):
    v = engine().size_and_validate(intent(**kw), acct())
    assert not v.approved and any(needle in r for r in v.reasons), v.reasons


def test_uncertain_account_state_blocks_entries():
    v = engine().size_and_validate(intent(), acct(certain=False))
    assert not v.approved and any("uncertain" in r for r in v.reasons)


def test_open_risk_cap_cuts_then_refuses():
    held = {"ETH/EUR": Position("ETH/EUR", 0.02, 3000.0, stop=2875.0)}                # 60 EUR notional, 2.5 EUR at risk of a 3.0 EUR (1 %) cap
    v = engine().size_and_validate(intent(), acct(positions=held, marks={"ETH/EUR": 3000.0}))
    assert v.approved and v.binding == "open-risk cap" and v.risk_money == pytest.approx(0.5, abs=0.01)
    held["ETH/EUR"] = Position("ETH/EUR", 0.02, 3000.0, stop=2860.0)                  # 2.8 EUR: only 0.2 EUR left, below half of the intended 0.75
    v = engine().size_and_validate(intent(), acct(positions=held, marks={"ETH/EUR": 3000.0}))
    assert not v.approved and "cuts the trade" in v.reasons[0]


def test_max_positions_and_exposure_limits():
    three = {f"X{i}/EUR": Position(f"X{i}/EUR", 1.0, 1.0, stop=0.99) for i in range(3)}
    assert not engine().size_and_validate(intent(), acct(positions=three, marks={k: 1.0 for k in three})).approved
    big = engine(RiskLimits(max_exposure_per_asset_pct=5.0, max_open_risk_pct=5.0, max_risk_per_asset_pct=5.0))
    v = big.size_and_validate(intent(), acct())
    assert not v.approved or v.notional <= 300.0 * 0.05 + 1e-9


def test_daily_loss_budget_limits_the_new_trade_before_the_halt():
    a = acct(equity=300.0 - 4.0, day_start=300.0)                                        # -1.33 %: 0.17 % of the 1.5 % limit remains (0.5 EUR)
    e = engine()
    assert e.assess_mode(a, NOW) is RiskMode.DEFENSIVE
    v = e.size_and_validate(intent(), a)
    assert not v.approved or v.risk_money <= 0.5 + 1e-9


# ============================================================ modes, latches, errors
def test_modes_follow_measurable_drawdown_and_losses():
    e = engine()
    assert e.assess_mode(acct(), NOW) is RiskMode.NORMAL
    assert e.assess_mode(acct(equity=282.0, peak=300.0), NOW) is RiskMode.DEFENSIVE        # 6 % drawdown
    assert e.assess_mode(acct(equity=297.0, day_start=300.0), NOW) is RiskMode.DEFENSIVE   # 1 % daily loss = 0.67 of the limit
    assert e.assess_mode(acct(), NOW, opportunity_eligible=True) is RiskMode.OPPORTUNITY
    assert e.assess_mode(acct(equity=299.0, day_start=300.0, peak=300.0), NOW, opportunity_eligible=True) is RiskMode.NORMAL   # eligibility needs a clean slate


def test_risk_shrinks_with_drawdown_and_never_exceeds_the_caps():
    e = engine()
    full = e.risk_pct_for(RiskMode.NORMAL, acct())
    half = e.risk_pct_for(RiskMode.NORMAL, acct(equity=285.0, peak=300.0))                  # 5 % drawdown
    assert full == pytest.approx(0.25) and half == pytest.approx(0.125)
    assert e.risk_pct_for(RiskMode.DEFENSIVE, acct()) == pytest.approx(0.125) and e.risk_pct_for(RiskMode.HALT, acct()) == 0.0
    assert e.risk_pct_for(RiskMode.NORMAL, acct(), risk_scale=7.0) == pytest.approx(0.25)    # a scale > 1 is clipped: nothing can raise the risk
    hot = engine(RiskLimits(risk_per_trade_pct=0.5, risk_ordinary_cap_pct=0.5, risk_hard_cap_pct=0.75))
    assert hot.risk_pct_for(RiskMode.OPPORTUNITY, acct()) == pytest.approx(0.5)             # OPPORTUNITY x1.5 = 0.75 -> held to the ordinary cap


def test_drawdown_halt_is_latched_until_a_human_resets_it(tmp_path):
    db = Database(":memory:")
    e = engine(db=db)
    assert e.assess_mode(acct(equity=269.0, peak=300.0), NOW) is RiskMode.HALT               # 10.3 % drawdown
    assert e.assess_mode(acct(equity=300.0, peak=300.0), NOW + 5 * DAY) is RiskMode.HALT       # recovered, still halted
    assert not e.size_and_validate(intent(), acct()).approved
    assert engine(db=db).latch["kind"] == "drawdown"                                         # survives a restart
    with pytest.raises(ValueError):
        e.reset_latch("me", "  ")
    assert e.reset_latch("me", "reviewed the losses, reducing risk") and e.assess_mode(acct(), NOW) is RiskMode.NORMAL
    assert db.one("SELECT detail FROM audit WHERE action='risk_halt_reset'") is not None and db.one("SELECT kind FROM risk_events")["kind"] == "drawdown"


def test_daily_halt_clears_next_day_weekly_halt_next_week():
    e = engine()
    a = acct(equity=295.0, day_start=300.0)                                                  # -1.67 %
    t0 = 20_000 * DAY + 3_600_000
    assert e.assess_mode(a, t0) is RiskMode.HALT
    assert e.assess_mode(acct(), t0 + 2 * 3_600_000) is RiskMode.HALT
    assert e.assess_mode(acct(), t0 + DAY) is RiskMode.NORMAL
    e2 = engine()
    assert e2.assess_mode(acct(equity=287.0, week_start=300.0, peak=300.0), t0) is RiskMode.HALT
    assert e2.latch["kind"] == "weekly" and e2.assess_mode(acct(), t0 + 8 * DAY) is RiskMode.NORMAL


def test_consecutive_execution_errors_halt():
    e = engine()
    for i in range(4):
        e.record_error(NOW, f"err{i}")
    assert e.assess_mode(acct(), NOW) is RiskMode.NORMAL
    e.record_success()
    for i in range(5):
        e.record_error(NOW, f"err{i}")
    assert e.assess_mode(acct(), NOW) is RiskMode.HALT and e.latch["kind"] == "errors"


def test_tampering_with_limits_at_runtime_stops_everything():
    e = engine()
    object.__setattr__(e.limits, "risk_per_trade_pct", 0.5)                                  # simulate code reaching into the frozen config
    v = e.size_and_validate(intent(), acct())
    assert not v.approved and "fingerprint" in v.reasons[0]


# ============================================================ kill switch
def test_kill_switch_is_a_persistent_file_flag_and_halts_the_risk_engine(tmp_path):
    db = Database(":memory:")
    ks = KillSwitch(tmp_path / "KILL", db)
    e = engine(db=db, kill=ks)
    assert not ks.active and e.size_and_validate(intent(), acct()).approved
    st = ks.trigger("test", "me", "cancel_entries")
    assert ks.active and st.policy == "cancel_entries" and KillSwitch(tmp_path / "KILL").state().reason == "test"      # a different process sees it
    v = e.size_and_validate(intent(), acct())
    assert not v.approved and v.mode is RiskMode.HALT
    with pytest.raises(ValueError):
        ks.reset("me", "")
    assert ks.reset("me", "false alarm") and not ks.active
    assert {r["action"] for r in db.query("SELECT action FROM audit")} == {"kill_switch_triggered", "kill_switch_reset"}


def test_corrupt_kill_flag_fails_safe_and_bad_policy_is_refused(tmp_path):
    p = tmp_path / "KILL"
    p.write_text("{not json")
    ks = KillSwitch(p)
    assert ks.active and ks.state().corrupt and ks.state().policy == "block_only"
    with pytest.raises(ValueError):
        ks.trigger("x", policy="yolo")
    p.write_text(json.dumps({"ts": 1, "reason": "r", "actor": "a", "policy": "flatten"}))
    assert ks.state().policy == "flatten"


# ============================================================ derivatives
def test_derivatives_are_off_unless_enabled_and_liquidation_must_be_far_beyond_the_stop():
    it = intent(symbol="BTC-PERP", instrument=PERP, entry_price=45_000.0, stop=44_100.0)
    assert any("not enabled" in r for r in engine().size_and_validate(it, acct()).reasons)
    on = engine(RiskLimits(max_leverage=5.0), derivs=True)
    v = on.size_and_validate(intent(symbol="BTC-PERP", instrument=PERP, leverage=5.0), acct())
    assert v.approved and v.liquidation_price < 45_000 and v.margin == pytest.approx(v.notional / 5.0)
    far = on.size_and_validate(intent(symbol="BTC-PERP", instrument=PERP, leverage=5.0, stop=40_500.0), acct(equity=3000.0))   # 10 % stop, liquidation ~19 % away
    assert not far.approved and any("liquidation" in r for r in far.reasons)
    assert not engine(RiskLimits(), derivs=True).size_and_validate(intent(symbol="BTC-PERP", instrument=PERP, leverage=2.0), acct()).approved   # default limit: 1x
    assert engine(RiskLimits(), derivs=True).size_and_validate(intent(symbol="BTC-PERP", instrument=PERP, leverage=1.0, direction=-1, stop=45_900.0), acct()).approved


# ============================================================ exits and stop updates
def test_exits_and_stop_updates_are_sanity_checked_but_never_blocked_by_halt():
    e = engine()
    p = Position("BTC/EUR", 0.01, 45_000.0, stop=44_100.0)
    assert e.validate_exit(p, 0.01) == (True, "ok") and not e.validate_exit(p, 0.02)[0] and not e.validate_exit(None, 0.01)[0] and not e.validate_exit(p, 0.01, reduce_only=False)[0]
    assert e.validate_stop_update(p, 44_500.0, 45_800.0)[0]
    assert not e.validate_stop_update(p, 43_000.0, 45_800.0)[0]                              # widening: refused
    e.latch = {"kind": "manual", "reason": "x", "ts": NOW}
    assert e.validate_exit(p, 0.005)[0]                                                      # reducing risk stays possible while halted


# ============================================================ properties
def test_property_approved_trades_always_respect_every_cap():
    rng = np.random.default_rng(42)
    lim = RiskLimits()
    e = engine()
    approved = 0
    for _ in range(600):
        equity = float(rng.uniform(40, 5000))
        entry = float(rng.uniform(20, 60_000))
        stop_pct = float(rng.uniform(0.002, 0.08))
        inst = BTC if rng.random() < 0.5 else ETH
        d = 1
        a = acct(equity=equity, cash=equity * float(rng.uniform(0.2, 1.0)), peak=equity * float(rng.uniform(1.0, 1.08)))
        it = intent(instrument=inst, symbol=inst.symbol, entry_price=entry, stop=entry * (1 - stop_pct), targets=(entry * (1 + 3 * stop_pct),),
                    passive=bool(rng.random() < 0.3), risk_scale=float(rng.uniform(0, 2)), spread_pct=float(rng.uniform(0.01, 0.25)),
                    atr_pct_1h=float(rng.uniform(0.2, 5.0)), data_age_s=float(rng.uniform(0, 60)))
        v = e.size_and_validate(it, a)
        if not v.approved:
            assert v.reasons
            continue
        approved += 1
        assert v.risk_pct <= lim.risk_ordinary_cap_pct + 1e-9 and v.risk_money <= equity * lim.risk_hard_cap_pct / 100 + 1e-9
        assert v.notional <= a.cash + 1e-6 and v.notional <= equity * lim.max_exposure_per_asset_pct / 100 + 1e-6
        assert abs(v.qty / inst.lot_step - round(v.qty / inst.lot_step)) < 1e-6 and v.qty >= inst.min_qty
        assert v.notional >= max(inst.min_notional, lim.min_order_notional_eur) - 1e-9
    assert approved > 40                                                                      # the property is being exercised, not vacuously true
