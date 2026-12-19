"""Execution Engine against the PaperExchange simulator (which can inject timeouts, rejects, partial fills and disconnects).

These tests are about SAFETY properties: no duplicate orders after an ambiguous failure, no unprotected position, no entry on an
uncertain account, exits never blocked, and the ledger always converging on the exchange's truth.
"""
from __future__ import annotations

from dataclasses import dataclass

import pytest

from tests.conftest import BTC, ETH, PERP
from uqai.config import CostConfig, RiskLimits, RuntimeConfig
from uqai.data.db import Database
from uqai.exchanges.base import OrderRejected, PermissionReport
from uqai.exchanges.paper import PaperExchange
from uqai.execution.engine import ExecutionEngine
from uqai.portfolio import Portfolio
from uqai.risk.engine import OrderIntent, RiskEngine
from uqai.risk.killswitch import KillSwitch
from uqai.types import Mode, OrderStatus, OrderType

T0 = 1_700_000_000_000
INSTR = {"BTC/EUR": BTC, "ETH/EUR": ETH, "BTC-PERP": PERP}


@dataclass
class Rig:
    ex: PaperExchange
    db: Database
    pf: Portfolio
    risk: RiskEngine
    eng: ExecutionEngine
    ks: KillSwitch


def rig(tmp_path, cash=300.0, mode=Mode.PAPER, derivs=False, gate=None, ex=None, db=None) -> Rig:
    if ex is None:
        ex = PaperExchange([BTC, ETH, PERP], cash=cash, seed=1)
        ex.set_time(T0)
        ex.set_quote("BTC/EUR", 44_990.0, 45_010.0)
        ex.set_quote("ETH/EUR", 2_999.0, 3_001.0)
        ex.set_quote("BTC-PERP", 44_990.0, 45_010.0)
    db = db or Database(":memory:")
    ks = KillSwitch(tmp_path / "KILL", db)
    pf = Portfolio(db, mode=mode)
    risk = RiskEngine(RiskLimits(), CostConfig(), db, ks, derivs)
    eng = ExecutionEngine(ex, db, pf, risk, ks, INSTR, mode=mode, runtime=RuntimeConfig(), clock=lambda: ex.now_ms, live_gate=gate)
    return Rig(ex, db, pf, risk, eng, ks)


async def enter(r: Rig, passive=False, entry=45_000.0, stop=44_100.0, symbol="BTC/EUR", inst=BTC, **kw):
    await r.eng.reconcile()
    it = OrderIntent(ts=r.ex.now_ms, symbol=symbol, instrument=inst, direction=1, entry_price=entry, stop=stop, targets=(entry * 1.08, entry * 1.12),
                     strategy_id="trend_following", passive=passive, spread_pct=0.044, data_age_s=1.0, **kw)
    acct = r.pf.account_for(inst.market_type, r.risk.limits, r.risk.derivatives_allowed, r.ex.now_ms)
    v = r.risk.size_and_validate(it, acct)
    assert v.approved, v.reasons
    return await r.eng.submit_entry(it, v), v, it


def spy_place(ex: PaperExchange):
    calls = []
    orig = ex.place_order

    async def spy(order, instrument, validate_only=False):
        calls.append((order.userref, order.purpose, order.type))
        return await orig(order, instrument, validate_only)
    ex.place_order = spy
    return calls


# ============================================================ the happy path
async def test_market_entry_becomes_a_protected_position_and_is_measured(tmp_path):
    r = rig(tmp_path)
    res, v, _ = await enter(r)
    assert res.ok and res.status == "FILLED"
    pos = r.pf.positions["BTC/EUR"]
    assert pos.managed and pos.qty == pytest.approx(v.qty) and pos.stop == 44_100.0 and pos.strategy_id == "trend_following" and pos.targets[0] == pytest.approx(48_600.0)
    stops = r.eng._active("BTC/EUR", ("stop",))
    assert len(stops) == 1 and stops[0].stop_price == 44_100.0 and stops[0].remaining == pytest.approx(pos.qty)         # the venue holds the protection
    row = r.db.one("SELECT * FROM exec_quality WHERE kind='entry'")
    assert row["slippage_bps"] > 0 and row["fill_ratio"] == pytest.approx(1.0)                                         # market order: paid spread + slippage
    rep = await r.eng.reconcile()
    assert rep.certain and not rep.issues and r.eng.settled
    assert r.db.one("SELECT userref, status FROM orders WHERE purpose='entry'")["status"] == "FILLED"


async def test_no_second_entry_on_a_symbol_already_held_or_pending(tmp_path):
    r = rig(tmp_path)
    await enter(r)
    it = OrderIntent(ts=r.ex.now_ms, symbol="BTC/EUR", instrument=BTC, direction=1, entry_price=45_000.0, stop=44_100.0, targets=(48_600.0,), strategy_id="x")
    v = r.risk.size_and_validate(it, r.pf.account(r.ex.now_ms))
    res = await r.eng.submit_entry(it, v)
    assert not res.ok and "already positioned" in res.reason


# ============================================================ ambiguous outcomes: never resend
async def test_timeout_after_acceptance_is_resolved_by_query_and_never_resent(tmp_path):
    r = rig(tmp_path)
    calls = spy_place(r.ex)
    r.ex.faults["timeout_after_accept"] = 1                      # the order IS on the venue, but the reply was lost
    res, v, _ = await enter(r)
    assert not res.ok and res.status == "UNKNOWN" and r.pf.positions == {}
    assert len(calls) == 1
    again = await r.eng.submit_entry(*(await _intent_for(r)))     # a second attempt while the first is unresolved is refused
    assert not again.ok and "unknown state" in again.reason
    rep = await r.eng.tick()
    assert [c for c in calls if c[1] == "entry"] == calls[:1] and len([c for c in calls if c[1] == "entry"]) == 1             # no second ENTRY was ever sent
    assert any("IS on the exchange" in a for a in rep.actions)
    assert r.pf.positions["BTC/EUR"].qty == pytest.approx(v.qty) and r.pf.positions["BTC/EUR"].stop == 44_100.0
    assert sum(1 for o in r.ex.orders.values() if o.userref) == 1                                          # exactly one order carries a userref on the venue
    assert r.eng.settled and r.db.one("SELECT status FROM orders WHERE purpose='entry'")["status"] == "FILLED"


async def _intent_for(r: Rig):
    it = OrderIntent(ts=r.ex.now_ms, symbol="ETH/EUR", instrument=ETH, direction=1, entry_price=3_000.0, stop=2_900.0, targets=(3_300.0,), strategy_id="x", spread_pct=0.05)
    v = r.risk.size_and_validate(it, r.pf.account(r.ex.now_ms))
    assert v.approved, v.reasons
    return it, v


async def test_timeout_before_acceptance_is_written_off_only_after_the_venue_denied_it_twice(tmp_path):
    r = rig(tmp_path)
    calls = spy_place(r.ex)
    r.ex.faults["timeout_before_accept"] = 1
    res, _, _ = await enter(r)
    assert res.status == "UNKNOWN" and not r.ex.orders
    await r.eng.tick()
    o = r.db.one("SELECT status FROM orders")
    assert o["status"] == "UNKNOWN" and not r.eng.settled                    # one 'not found' is not proof
    r.ex.set_time(T0 + 61_000)
    rep = await r.eng.tick()
    assert r.db.one("SELECT status, error FROM orders")["status"] == "REJECTED" and any("written off" in a for a in rep.actions)
    assert r.eng.settled and len(calls) == 1 and r.pf.positions == {}                  # still exactly one order ever sent
    assert r.db.one("SELECT COUNT(*) n FROM audit WHERE action='unknown_written_off'")["n"] == 1


async def test_an_unreachable_venue_keeps_unknown_orders_unknown(tmp_path):
    r = rig(tmp_path)
    r.ex.faults["timeout_before_accept"] = 1
    await enter(r)
    r.ex.faults["disconnect"] = True
    r.ex.set_time(T0 + 600_000)
    rep = await r.eng.tick()
    assert r.db.one("SELECT status FROM orders")["status"] == "UNKNOWN" and not rep.certain


async def test_rejected_entry_leaves_no_position_and_counts_as_an_execution_error(tmp_path):
    r = rig(tmp_path)
    r.ex.faults["reject_next"] = "EOrder:Insufficient funds"
    res, _, _ = await enter(r)
    assert not res.ok and res.status == "REJECTED" and r.pf.positions == {} and r.risk.consecutive_errors == 1
    assert r.db.one("SELECT status FROM orders")["status"] == "REJECTED"


async def test_a_crash_between_write_ahead_and_send_is_recovered_at_startup(tmp_path):
    r = rig(tmp_path)
    await r.eng.reconcile()
    o = r.eng._new_order("BTC/EUR", __import__("uqai.types", fromlist=["Side"]).Side.BUY, OrderType.MARKET, 0.0005, purpose="entry")      # row exists, nothing was sent
    r2 = rig(tmp_path, ex=r.ex, db=r.db)                                                                                  # "restart": fresh objects, same database & venue
    rep = await r2.eng.startup()
    assert r.db.one("SELECT status FROM orders WHERE client_id=?", (o.client_id,))["status"] == "UNKNOWN" and not rep.settled
    r.ex.set_time(T0 + 61_000)
    await r2.eng.tick()
    r.ex.set_time(T0 + 62_000)
    await r2.eng.tick()
    assert r.db.one("SELECT status FROM orders WHERE client_id=?", (o.client_id,))["status"] == "REJECTED" and r2.eng.settled and not r.ex.orders


# ============================================================ partial fills, passive entries
async def test_partial_fill_is_protected_for_exactly_what_was_filled(tmp_path):
    r = rig(tmp_path)
    r.ex.faults["partial_ratio"] = 0.5
    res, v, _ = await enter(r)
    pos = r.pf.positions["BTC/EUR"]
    assert pos.qty == pytest.approx(v.qty * 0.5, rel=1e-3) and res.order.status is OrderStatus.CANCELED          # the rest of a market order is cancelled, not chased
    stop = r.eng._active("BTC/EUR", ("stop",))[0]
    assert stop.remaining == pytest.approx(pos.qty)
    assert pos.entry_risk == pytest.approx(pos.qty * (abs(pos.avg_price - 44_100.0) + r.pf.extra["BTC/EUR"]["cost_px"]))


async def test_passive_entry_rests_then_expires_unfilled(tmp_path):
    r = rig(tmp_path)
    res, _, _ = await enter(r, passive=True)
    o = res.order
    assert res.ok and o.type is OrderType.LIMIT and o.price == pytest.approx(44_990.0) and o.status is OrderStatus.OPEN and o.post_only and r.pf.positions == {}
    assert r.eng.pending_entries() == 1
    r.ex.set_time(T0 + 121_000)
    rep = await r.eng.tick()
    assert any("time-to-live" in a for a in rep.actions) and r.eng.pending_entries() == 0 and r.ex.orders[o.exchange_id].status is OrderStatus.CANCELED


async def test_passive_entry_filled_later_by_the_market_gets_its_stop(tmp_path):
    r = rig(tmp_path)
    res, v, _ = await enter(r, passive=True)
    r.ex.feed_candle("BTC/EUR", T0 + 1000, 45_000.0, 45_020.0, 44_900.0, 44_950.0, 100.0)
    await r.eng.tick()
    pos = r.pf.positions["BTC/EUR"]
    assert pos.qty == pytest.approx(v.qty) and pos.stop == 44_100.0 and len(r.eng._active("BTC/EUR", ("stop",))) == 1
    fill = r.db.one("SELECT liquidity FROM fills WHERE order_id=?", (res.order.client_id,))
    assert fill["liquidity"] == "maker"


async def test_resting_entry_is_cancelled_when_price_reaches_the_stop_first(tmp_path):
    r = rig(tmp_path)
    await enter(r, passive=True)
    r.ex.set_quote("BTC/EUR", 44_050.0, 44_070.0)
    r.eng.pf.update_marks({"BTC/EUR": 44_060.0})
    rep = await r.eng.tick()
    assert any("setup invalid" in a for a in rep.actions) and r.eng.pending_entries() == 0


# ============================================================ stops
async def test_stop_out_closes_the_ledger_and_notifies_subscribers(tmp_path):
    r = rig(tmp_path)
    seen = []
    r.eng.on_closed.append(seen.append)
    await enter(r)
    r.ex.feed_candle("BTC/EUR", T0 + 1000, 45_000.0, 45_050.0, 44_000.0, 44_100.0, 100.0)
    rep = await r.eng.tick()
    assert r.pf.positions == {} and len(rep.closed) == 1 and len(seen) == 1
    t = seen[0]
    assert t.exit_reason == "stop" and t.pnl < 0 and -1.5 < t.r_mult < -0.7 and t.strategy_id == "trend_following"
    assert r.eng._active("BTC/EUR") == [] and r.ex.bal.get("BTC", 0.0) == pytest.approx(0.0, abs=1e-9)


async def test_a_stop_fill_on_an_order_we_never_adopted_is_still_attributed(tmp_path):
    r = rig(tmp_path)
    await enter(r)
    r.db.execute("DELETE FROM orders WHERE purpose='stop'")                      # we never learnt about the venue-created stop
    r.ex.feed_candle("BTC/EUR", T0 + 1000, 45_000.0, 45_050.0, 44_000.0, 44_100.0, 100.0)
    await r.eng.tick()
    assert r.pf.positions == {} and r.db.one("SELECT exit_reason FROM trades")["exit_reason"] == "stop"
    assert r.db.one("SELECT COUNT(*) n FROM audit WHERE action='orphan_fill_attributed'")["n"] == 1


async def test_move_stop_only_tightens_and_rolls_back_when_the_new_stop_is_refused(tmp_path):
    r = rig(tmp_path)
    await enter(r)
    ok = await r.eng.move_stop("BTC/EUR", 44_500.0)
    assert ok.ok and ok.status == "MOVED" and r.pf.positions["BTC/EUR"].stop == 44_500.0
    stops = r.eng._active("BTC/EUR", ("stop",))
    assert len(stops) == 1 and stops[0].stop_price == 44_500.0
    assert (await r.eng.move_stop("BTC/EUR", 44_000.0)).status == "REFUSED"                     # loosening
    assert (await r.eng.move_stop("BTC/EUR", 46_000.0)).status == "REFUSED"                     # wrong side of the market
    assert r.eng._active("BTC/EUR", ("stop",))[0].stop_price == 44_500.0
    orig = r.ex.place_order

    async def refuse_new_stop(order, inst, validate_only=False):
        if order.type is OrderType.STOP_LOSS and order.stop_price == 44_800.0:
            raise OrderRejected("EOrder:Invalid price")
        return await orig(order, inst, validate_only)
    r.ex.place_order = refuse_new_stop
    back = await r.eng.move_stop("BTC/EUR", 44_800.0)
    assert back.status == "ROLLED_BACK" and r.pf.positions["BTC/EUR"].stop == 44_500.0
    assert r.eng._active("BTC/EUR", ("stop",))[0].stop_price == 44_500.0 and "BTC/EUR" in r.pf.positions        # protection restored


async def test_if_no_stop_can_be_placed_the_position_is_closed(tmp_path):
    r = rig(tmp_path)
    await enter(r)
    orig = r.ex.place_order

    async def no_stops(order, inst, validate_only=False):
        if order.type is OrderType.STOP_LOSS:
            raise OrderRejected("EOrder:Invalid price")
        return await orig(order, inst, validate_only)
    r.ex.place_order = no_stops
    res = await r.eng.move_stop("BTC/EUR", 44_500.0)
    assert res.status == "FLATTENED" and r.pf.positions == {}
    assert r.db.one("SELECT exit_reason FROM trades")["exit_reason"] == "unprotected"


async def test_a_vanished_protective_stop_is_replaced_and_a_stopless_position_is_closed(tmp_path):
    r = rig(tmp_path)
    await enter(r)
    await r.ex.cancel_all()                                                      # somebody cancelled the stop on the venue
    rep = await r.eng.tick()
    stops = r.eng._active("BTC/EUR", ("stop",))
    assert any("protective stop" in a for a in rep.actions) and len(stops) == 1 and stops[0].stop_price == 44_100.0
    r.pf.positions["BTC/EUR"].stop = None
    await r.ex.cancel_all()
    rep = await r.eng.tick()
    assert r.pf.positions == {} and r.db.one("SELECT exit_reason FROM trades")["exit_reason"] == "unprotected"


async def test_a_breached_stop_level_is_closed_at_market_not_left_to_a_stale_order(tmp_path):
    r = rig(tmp_path)
    await enter(r)
    await r.ex.cancel_all()
    r.ex.set_quote("BTC/EUR", 44_000.0, 44_020.0)
    r.pf.update_marks({"BTC/EUR": 44_010.0})
    rep = await r.eng.tick()
    assert r.pf.positions == {} and any("already beyond the stop" in a for a in rep.actions)


# ============================================================ exits
async def test_full_exit_cancels_the_stop_first_and_books_the_reason(tmp_path):
    r = rig(tmp_path)
    await enter(r)
    res = await r.eng.close_position("BTC/EUR", "first target reached", code="target")
    assert res.ok and r.pf.positions == {} and r.eng._active("BTC/EUR") == []
    t = r.db.one("SELECT exit_reason, pnl FROM trades")
    assert t["exit_reason"] == "target"
    assert r.db.one("SELECT COUNT(*) n FROM orders WHERE purpose='exit' AND status='FILLED'")["n"] == 1


async def test_partial_exit_keeps_a_stop_on_the_remainder_at_the_tightened_level(tmp_path):
    r = rig(tmp_path)
    _, v, _ = await enter(r)
    res = await r.eng.close_position("BTC/EUR", "half at target", fraction=0.5, code="target", new_stop=44_900.0, new_targets=(51_000.0,))
    pos = r.pf.positions["BTC/EUR"]
    assert res.ok and pos.qty == pytest.approx(v.qty / 2, rel=0.02) and pos.stop == 44_900.0 and pos.targets == (51_000.0,)
    stops = r.eng._active("BTC/EUR", ("stop",))
    assert len(stops) == 1 and stops[0].stop_price == 44_900.0 and stops[0].remaining == pytest.approx(pos.qty)
    assert r.db.one("SELECT COUNT(*) n FROM trades")["n"] == 0                  # still open: one trade per round trip


async def test_a_second_exit_is_not_stacked_on_a_pending_one(tmp_path):
    r = rig(tmp_path)
    await enter(r)
    r.ex.faults["timeout_after_accept"] = 1
    first = await r.eng.close_position("BTC/EUR", "x")
    assert first.status == "UNKNOWN"
    second = await r.eng.close_position("BTC/EUR", "x again")
    assert not second.ok and second.status == "PENDING"


async def test_manual_positions_are_never_touched(tmp_path):
    r = rig(tmp_path)
    r.ex.bal["ETH"] = 0.05
    await r.eng.reconcile()
    assert not r.pf.positions["ETH/EUR"].managed
    res = await r.eng.close_position("ETH/EUR", "should not")
    assert not res.ok and "manual" in res.reason and r.ex.bal["ETH"] == 0.05
    st = r.ks.trigger("test", "me", "flatten")
    await r.eng.tick()
    assert r.ex.bal["ETH"] == 0.05                                               # even the flatten kill policy leaves the user's own holdings alone


# ============================================================ kill switch / gate / halt
async def test_kill_switch_blocks_entries_but_never_exits(tmp_path):
    r = rig(tmp_path)
    await enter(r)
    r.ks.trigger("test", "me", "block_only")
    it = OrderIntent(ts=r.ex.now_ms, symbol="ETH/EUR", instrument=ETH, direction=1, entry_price=3_000.0, stop=2_900.0, targets=(3_300.0,), strategy_id="x", spread_pct=0.05)
    from uqai.risk.engine import RiskVerdict
    forced = RiskVerdict(True, r.risk.assess_mode(r.pf.account(r.ex.now_ms), r.ex.now_ms), qty=0.01, notional=30.0)
    res = await r.eng.submit_entry(it, forced)
    assert not res.ok and "kill switch" in res.reason
    out = await r.eng.close_position("BTC/EUR", "closing while killed", code="manual")
    assert out.ok and r.pf.positions == {}


async def test_kill_policy_cancel_entries_keeps_stops(tmp_path):
    r = rig(tmp_path)
    await enter(r)                                                                  # held position with its stop
    r.ex.set_quote("ETH/EUR", 2_999.0, 3_001.0)
    await r.eng.reconcile()
    it = OrderIntent(ts=r.ex.now_ms, symbol="ETH/EUR", instrument=ETH, direction=1, entry_price=3_000.0, stop=2_900.0, targets=(3_300.0,), strategy_id="x", passive=True, spread_pct=0.05)
    v = r.risk.size_and_validate(it, r.pf.account(r.ex.now_ms))
    assert v.approved, v.reasons
    placed = await r.eng.submit_entry(it, v)
    assert placed.ok and r.eng.pending_entries() == 1
    r.ks.trigger("stop entering", "me", "cancel_entries")
    rep = await r.eng.tick()
    assert r.eng.pending_entries() == 0 and any("cancelled" in a for a in rep.actions)
    assert len(r.eng._active("BTC/EUR", ("stop",))) == 1 and "BTC/EUR" in r.pf.positions


async def test_kill_policy_flatten_closes_every_managed_position(tmp_path):
    r = rig(tmp_path)
    await enter(r)
    r.ks.trigger("panic", "me", "flatten")
    rep = await r.eng.tick()
    assert r.pf.positions == {} and any("flatten BTC/EUR" in a for a in rep.actions)
    assert r.db.one("SELECT exit_reason FROM trades")["exit_reason"] == "kill_flatten" and r.eng._active() == []
    rep2 = await r.eng.tick()
    assert not [a for a in rep2.actions if "flatten" in a]                           # idempotent


async def test_closed_live_gate_blocks_entries_only(tmp_path):
    state = {"open": True}
    r = rig(tmp_path, gate=lambda: (state["open"], "no authorisation on file"))
    await enter(r)
    state["open"] = False
    it, v = await _intent_for(r)
    res = await r.eng.submit_entry(it, v)
    assert not res.ok and "not authorised" in res.reason
    assert (await r.eng.close_position("BTC/EUR", "exit")).ok


async def test_halt_latch_blocks_entries_not_exits(tmp_path):
    r = rig(tmp_path)
    await enter(r)
    r.risk.latch = {"kind": "manual", "reason": "operator halt", "ts": r.ex.now_ms}
    it = OrderIntent(ts=r.ex.now_ms, symbol="ETH/EUR", instrument=ETH, direction=1, entry_price=3_000.0, stop=2_900.0, targets=(3_300.0,), strategy_id="x")
    from uqai.risk.engine import RiskVerdict
    res = await r.eng.submit_entry(it, RiskVerdict(True, r.risk.assess_mode(r.pf.account(r.ex.now_ms), r.ex.now_ms), qty=0.01, notional=30.0))
    assert not res.ok and "HALT" in res.reason
    assert (await r.eng.close_position("BTC/EUR", "exit")).ok


async def test_unapproved_verdicts_never_reach_the_exchange(tmp_path):
    r = rig(tmp_path)
    calls = spy_place(r.ex)
    await r.eng.reconcile()
    it = OrderIntent(ts=r.ex.now_ms, symbol="BTC/EUR", instrument=BTC, direction=1, entry_price=45_000.0, stop=44_800.0, targets=(46_000.0,), strategy_id="x", spread_pct=0.05)
    v = r.risk.size_and_validate(it, r.pf.account(r.ex.now_ms))
    assert not v.approved
    res = await r.eng.submit_entry(it, v)
    assert not res.ok and calls == [] and r.db.one("SELECT COUNT(*) n FROM orders")["n"] == 0


# ============================================================ pre-trade quality
@pytest.mark.parametrize("setup,needle", [
    (lambda r: r.ex.set_quote("BTC/EUR", 44_900.0, 45_100.0), "spread"),
    (lambda r: r.ex.set_time(T0 + 120_000), "old"),
    (lambda r: r.ex.set_quote("BTC/EUR", 44_990.0, 45_010.0, bids=[(44_990.0, 5.0)], asks=[(45_010.0, 0.0001)]), "absorbs only"),
])
async def test_pre_trade_checks_refuse_bad_markets(tmp_path, setup, needle):
    r = rig(tmp_path)
    await r.eng.reconcile()
    setup(r)
    it = OrderIntent(ts=r.ex.now_ms, symbol="BTC/EUR", instrument=BTC, direction=1, entry_price=45_000.0, stop=44_100.0, targets=(48_600.0,), strategy_id="x", spread_pct=0.05)
    v = r.risk.size_and_validate(it, r.pf.account(r.ex.now_ms))
    assert v.approved, v.reasons
    res = await r.eng.submit_entry(it, v)
    assert not res.ok and needle in res.reason and r.db.one("SELECT COUNT(*) n FROM orders")["n"] == 0


async def test_the_engine_does_not_chase_a_runaway_price(tmp_path):
    r = rig(tmp_path)
    await r.eng.reconcile()
    it = OrderIntent(ts=r.ex.now_ms, symbol="BTC/EUR", instrument=BTC, direction=1, entry_price=44_000.0, stop=43_200.0, targets=(47_000.0,), strategy_id="x", spread_pct=0.05)
    v = r.risk.size_and_validate(it, r.pf.account(r.ex.now_ms))
    assert v.approved, v.reasons
    res = await r.eng.submit_entry(it, v)
    assert not res.ok and "not chasing" in res.reason


# ============================================================ state: uncertainty, restarts, trade-feed lag
async def test_unreachable_exchange_makes_the_account_uncertain_and_blocks_entries(tmp_path):
    r = rig(tmp_path)
    await r.eng.reconcile()
    r.ex.faults["disconnect"] = True
    rep = await r.eng.tick()
    assert not rep.certain and not r.pf.account(r.ex.now_ms).certain
    r.ex.faults["disconnect"] = False
    it = OrderIntent(ts=r.ex.now_ms, symbol="ETH/EUR", instrument=ETH, direction=1, entry_price=3_000.0, stop=2_900.0, targets=(3_300.0,), strategy_id="x", spread_pct=0.05)
    v = r.risk.size_and_validate(it, r.pf.account(r.ex.now_ms))
    assert not v.approved and any("uncertain" in x for x in v.reasons)               # the Risk Engine refuses to size on an uncertain account...
    from uqai.risk.engine import RiskVerdict
    forced = RiskVerdict(True, v.mode, qty=0.01, notional=30.0)
    res = await r.eng.submit_entry(it, forced)
    assert not res.ok and "uncertain" in res.reason                                   # ...and the engine independently refuses to send
    await r.eng.reconcile()
    assert r.pf.account(r.ex.now_ms).certain


async def test_restart_keeps_the_position_its_stop_and_creates_no_new_orders(tmp_path):
    r = rig(tmp_path)
    await enter(r)
    n_orders = len(r.ex.orders)
    r2 = rig(tmp_path, ex=r.ex, db=r.db)
    rep = await r2.eng.startup()
    pos = r2.pf.positions["BTC/EUR"]
    assert rep.certain and pos.managed and pos.stop == 44_100.0 and pos.targets[0] == pytest.approx(48_600.0) and len(r.ex.orders) == n_orders
    assert len(r2.eng._active("BTC/EUR", ("stop",))) == 1 and r2.pf.track["peak"] > 0


async def test_trade_feed_lag_blocks_entries_then_books_the_exchange_order_record(tmp_path):
    r = rig(tmp_path)
    lag = {"on": True}
    orig = r.ex.my_trades

    async def laggy(since=None):
        return [] if lag["on"] else await orig(since)
    r.ex.my_trades = laggy
    res, v, _ = await enter(r)
    assert res.ok and r.pf.positions == {}                                            # the order filled, but no trade report yet: nothing is booked
    rep = await r.eng.tick()
    assert not r.eng.settled and any("waiting for the trade report" in a for a in rep.actions)
    again = await r.eng.reconcile()
    assert not again.certain and "in flight" in again.reason                          # the balance shows coins the ledger does not know: NOT adopted, entries blocked
    r.ex.set_time(T0 + 91_000)
    rep = await r.eng.tick()
    pos = r.pf.positions["BTC/EUR"]
    assert pos.qty == pytest.approx(v.qty, rel=1e-6) and pos.managed and pos.stop == 44_100.0 and any("order record" in a for a in rep.actions)
    assert r.db.one("SELECT COUNT(*) n FROM fills WHERE trade_id LIKE 'synth-%'")["n"] == 1 and r.db.one("SELECT COUNT(*) n FROM audit WHERE action='synthetic_fill'")["n"] == 1
    lag["on"] = False
    await r.eng.tick()
    assert r.pf.positions["BTC/EUR"].qty == pytest.approx(v.qty, rel=1e-6)           # the late REAL report does not double count the synthetic booking
    assert r.db.one("SELECT COUNT(*) n FROM audit WHERE action='late_fill_superseded'")["n"] == 1
    again = await r.eng.reconcile()
    assert again.certain and not again.issues


# ============================================================ readiness
async def test_preflight_paper_passes_and_reads_balances(tmp_path):
    r = rig(tmp_path)
    ok, notes = await r.eng.preflight(["BTC/EUR", "ETH/EUR"])
    assert ok and any("balances readable" in n for n in notes) and any("fee" in n for n in notes)
    ok, notes = await r.eng.preflight(["DOGE/EUR"])
    assert not ok and any("not available" in n for n in notes)


@pytest.mark.parametrize("withdraw,expect_ok", [(False, True), (True, False), (None, False)])
async def test_live_mode_requires_a_key_that_provably_cannot_withdraw(tmp_path, withdraw, expect_ok):
    r = rig(tmp_path, mode=Mode.LIVE_SPOT)

    async def perms():
        return PermissionReport(ok_read=True, can_trade=True, can_withdraw=withdraw, details=["probe"])
    r.ex.check_permissions = perms
    ok, notes = await r.eng.preflight(["BTC/EUR"])
    assert ok is expect_ok
    if not expect_ok:
        assert any("withdraw" in n.lower() for n in notes)


# ============================================================ derivatives (paper only)
async def test_perpetual_paper_entry_tracks_margin_and_keeps_a_reduce_only_stop(tmp_path):
    r = rig(tmp_path, derivs=True)
    res, v, _ = await enter(r, symbol="BTC-PERP", inst=PERP)
    assert res.ok
    pos = r.pf.positions["BTC-PERP"]
    assert pos.qty == pytest.approx(v.qty) and pos.stop == 44_100.0
    stop = r.eng._active("BTC-PERP", ("stop",))[0]
    assert stop.reduce_only and stop.remaining == pytest.approx(pos.qty)
    rep = await r.eng.reconcile()
    assert rep.certain and r.pf.margin_used == pytest.approx(pos.qty * pos.avg_price, rel=0.01)                 # 1x leverage: margin == notional
    closed = await r.eng.close_position("BTC-PERP", "done", code="manual")
    assert closed.ok and r.pf.positions == {}
