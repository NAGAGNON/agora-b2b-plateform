from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from tests.conftest import BTC, ETH, PERP
from uqai.config import RiskLimits
from uqai.data.db import Database
from uqai.portfolio import (ExchangeState, Portfolio, correlated_open, correlation_clusters, correlation_matrix, day_id, exposure_report, week_id)
from uqai.types import Fill, MarketType, Order, OrderStatus, OrderType, Position, Side

T0 = 1_700_000_000_000          # Tuesday 2023-11-14 22:13 UTC
DAY = 86_400_000
INSTR = {"BTC/EUR": BTC, "ETH/EUR": ETH}
_n = iter(range(1, 100_000))


def fill(side, qty, price, ts=T0, oid="o1", fee=None, liq="taker"):
    n = next(_n)
    fee = qty * price * 0.004 if fee is None else fee
    return Fill(oid, "BTC/EUR", side, qty, price, fee, ts, liq, f"T{n}")


def order(cid="e1", side=Side.BUY, purpose="entry", stop=None, qty=0.0005, **kw):
    return Order(cid, "BTC/EUR", side, OrderType.MARKET, qty, userref=next(_n), purpose=purpose, attached_stop=stop, strategy_id="trend_following", **kw)


INTENT = {"stop": 44_100.0, "targets": [48_600.0], "strategy_id": "trend_following", "cost_px": 454.5, "regime": "trend_up", "exploratory": False, "signal_ts": T0 - 60_000,
          "timeframe": "15m", "ts": T0}


def pf(db=None, **kw):
    p = Portfolio(db or Database(":memory:"), **kw)
    p.set_instruments(INSTR)
    return p


def entered(p, qty=0.0005, price=45_000.0):
    p.register_intent("e1", INTENT)
    return p.apply_fill(fill(Side.BUY, qty, price), order("e1", stop=44_100.0, qty=qty))


# ============================================================ fills -> positions
def test_entry_fill_builds_a_position_with_the_intent_metadata():
    p = pf()
    r = entered(p)
    pos = r.position
    assert r.applied and pos.qty == pytest.approx(0.0005) and pos.avg_price == 45_000.0 and pos.stop == 44_100.0 and pos.initial_stop == 44_100.0
    assert pos.targets == (48_600.0,) and pos.strategy_id == "trend_following" and pos.managed and pos.timeframe == "15m"
    assert pos.entry_risk == pytest.approx(0.0005 * (900.0 + 454.5)) and pos.fees_paid == pytest.approx(0.09)


def test_the_same_fill_delivered_twice_is_booked_once():
    p = pf()
    p.register_intent("e1", INTENT)
    f = fill(Side.BUY, 0.0005, 45_000.0)
    o = order("e1", stop=44_100.0)
    assert p.apply_fill(f, o).applied and not p.apply_fill(f, o).applied
    assert p.positions["BTC/EUR"].qty == pytest.approx(0.0005)
    assert p.db.one("SELECT COUNT(*) n FROM fills")["n"] == 1


def test_partial_entry_fills_average_the_price_and_grow_the_risk():
    p = pf()
    p.register_intent("e1", INTENT)
    o = order("e1", stop=44_100.0, qty=0.001)
    p.apply_fill(fill(Side.BUY, 0.0004, 45_000.0), o)
    r = p.apply_fill(fill(Side.BUY, 0.0006, 45_100.0), o)
    assert r.position.qty == pytest.approx(0.001) and r.position.avg_price == pytest.approx((0.0004 * 45_000 + 0.0006 * 45_100) / 0.001)
    assert r.position.entry_risk == pytest.approx(0.001 * (abs(r.position.avg_price - 44_100) + 454.5))


def test_stop_out_is_booked_as_a_minus_one_r_style_trade_with_fees():
    p = pf()
    entered(p)
    r = p.apply_fill(fill(Side.SELL, 0.0005, 44_050.0, ts=T0 + 3_600_000, oid="s1"), order("s1", Side.SELL, "stop"))
    assert len(r.closed) == 1 and "BTC/EUR" not in p.positions
    t = r.closed[0]
    assert t.exit_reason == "stop" and t.pnl == pytest.approx(-0.475 - 0.09 - 0.0005 * 44_050 * 0.004) and t.fees == pytest.approx(0.09 + 0.0881)
    assert -1.2 < t.r_mult < -0.8 and t.mae_r <= 0 and t.regime == "trend_up" and not t.exploratory and t.tf == "15m"
    row = p.db.one("SELECT * FROM trades")
    assert row["symbol"] == "BTC/EUR" and row["side"] == "long" and row["exit_reason"] == "stop" and row["pnl"] == pytest.approx(t.pnl) and row["r_mult"] == pytest.approx(t.r_mult)


def test_partial_exit_then_close_is_one_trade_and_realized_slices_add_up():
    p = pf()
    p.register_intent("e1", INTENT)
    p.apply_fill(fill(Side.BUY, 0.0006, 45_000.0), order("e1", stop=44_100.0, qty=0.0006))
    half = p.apply_fill(fill(Side.SELL, 0.0003, 46_000.0, ts=T0 + 1000, oid="x1"), order("x1", Side.SELL, "exit"))
    assert not half.closed and p.positions["BTC/EUR"].qty == pytest.approx(0.0003)
    day_pnl, _ = p.realized(T0 + 1000)
    assert day_pnl == pytest.approx(0.3 - 0.0552 - 0.054)                                  # first slice: gross - exit fee - share of the entry fee
    last = p.apply_fill(fill(Side.SELL, 0.0003, 44_900.0, ts=T0 + 2000, oid="x2"), order("x2", Side.SELL, "exit"))
    t = last.closed[0]
    assert p.db.one("SELECT COUNT(*) n FROM trades")["n"] == 1
    assert t.qty == pytest.approx(0.0006) and t.exit_px == pytest.approx(45_450.0) and t.pnl == pytest.approx(0.27 - 0.108 - 0.0552 - 0.0003 * 44_900 * 0.004)
    assert p.realized(T0 + 2000)[0] == pytest.approx(t.pnl)                                # slices sum to the trade


def test_realized_pnl_is_split_by_utc_day_and_monday_week():
    p = pf()
    p.register_intent("e1", INTENT)
    p.apply_fill(fill(Side.BUY, 0.0005, 45_000.0), order("e1", stop=44_100.0))
    p.apply_fill(fill(Side.SELL, 0.0005, 46_000.0, ts=T0 + 1000, oid="x1"), order("x1", Side.SELL, "take_profit"))
    pnl = p.realized(T0 + 1000)[0]
    assert pnl > 0 and p.realized(T0 + DAY)[0] == 0.0 and p.realized(T0 + 1000)[1] == pytest.approx(pnl) and p.realized(T0 + 6 * DAY)[1] == 0.0
    assert week_id(T0 + 6 * DAY) == week_id(T0) + 1 and day_id(T0 + DAY) == day_id(T0) + 1


def test_positions_survive_a_restart():
    db = Database(":memory:")
    p = pf(db)
    entered(p)
    p2 = Portfolio(db)
    assert p2.positions["BTC/EUR"].qty == pytest.approx(0.0005) and p2.positions["BTC/EUR"].targets == (48_600.0,) and p2.extra["BTC/EUR"]["regime"] == "trend_up"


def test_short_perp_flip_closes_then_opens_the_remainder():
    p = pf()
    p.set_instruments({"BTC-PERP": PERP})
    p.apply_fill(Fill("o", "BTC-PERP", Side.SELL, 0.002, 45_000.0, 0.045, T0, "taker", "TP1"), Order("c1", "BTC-PERP", Side.SELL, OrderType.MARKET, 0.002, strategy_id="x"))
    assert p.positions["BTC-PERP"].qty == pytest.approx(-0.002)
    r = p.apply_fill(Fill("o", "BTC-PERP", Side.BUY, 0.003, 44_000.0, 0.066, T0 + 1, "taker", "TP2"), Order("c2", "BTC-PERP", Side.BUY, OrderType.MARKET, 0.003, purpose="exit"))
    assert r.closed and r.closed[0].direction == -1 and r.closed[0].pnl > 0
    assert p.positions["BTC-PERP"].qty == pytest.approx(0.001)                              # the remainder opened a long


# ============================================================ reconciliation
def state(balances, orders=None, perps=None, ts=T0):
    return ExchangeState(ts, balances, orders or [], perps or {})


def test_reconcile_matching_state_is_certain_and_values_the_account():
    p = pf()
    entered(p)
    rep = p.sync(state({"EUR": 275.0, "BTC": 0.0005}), {"BTC/EUR": 45_000.0, "ETH/EUR": 3000.0}, INSTR)
    assert rep.certain and not rep.issues and rep.equity == pytest.approx(297.5) and rep.cash_free == pytest.approx(275.0)
    a = p.account(T0)
    assert a.certain and a.equity == pytest.approx(297.5) and a.peak_equity == pytest.approx(297.5) and "BTC/EUR" in a.positions
    a.positions["BTC/EUR"].qty = 99                                                         # the snapshot is a copy: consumers cannot corrupt the ledger
    assert p.positions["BTC/EUR"].qty == pytest.approx(0.0005)


def test_unknown_holding_is_adopted_as_unmanaged_and_reported():
    p = pf()
    rep = p.sync(state({"EUR": 150.0, "ETH": 0.05}), {"BTC/EUR": 45_000.0, "ETH/EUR": 3000.0}, INSTR)
    pos = p.positions["ETH/EUR"]
    assert rep.certain and rep.issues and "UNMANAGED" in rep.adopted[0] and not pos.managed and pos.qty == pytest.approx(0.05) and rep.equity == pytest.approx(300.0)
    assert p.db.one("SELECT detail FROM audit WHERE action='reconcile'") is not None


def test_position_closed_outside_the_bot_is_booked_as_an_estimated_external_trade():
    p = pf()
    entered(p)
    rep = p.sync(state({"EUR": 297.0}), {"BTC/EUR": 44_000.0, "ETH/EUR": 3000.0}, INSTR)
    assert rep.certain and "BTC/EUR" not in p.positions and "estimated" in rep.adopted[0]
    row = p.db.one("SELECT exit_reason, exit_px, meta FROM trades")
    assert row["exit_reason"] == "external" and row["exit_px"] == pytest.approx(44_000.0) and '"estimated": true' in row["meta"]


def test_mismatch_while_orders_are_in_flight_is_not_adopted_and_blocks_entries():
    p = pf()
    entered(p)
    rep = p.sync(state({"EUR": 297.0}), {"BTC/EUR": 44_000.0}, INSTR, settled=False)
    assert not rep.certain and "in flight" in rep.reason and "BTC/EUR" in p.positions          # a late fill would otherwise be counted twice
    assert not p.account(T0).certain
    rep2 = p.sync(state({"EUR": 275.0, "BTC": 0.0005}), {"BTC/EUR": 45_000.0}, INSTR, settled=False)
    assert rep2.certain                                                                       # nothing differs: unsettled orders alone do not blind us


def test_quantity_drift_is_adopted_and_a_missing_price_is_uncertain():
    p = pf()
    entered(p)
    rep = p.sync(state({"EUR": 275.0, "BTC": 0.0003}), {"BTC/EUR": 45_000.0}, INSTR)
    assert rep.certain and p.positions["BTC/EUR"].qty == pytest.approx(0.0003) and rep.issues
    rep = p.sync(state({"EUR": 275.0, "BTC": 0.0003}), {}, {"BTC/EUR": BTC}, settled=True)
    assert p.marks["BTC/EUR"] == 45_000.0 and rep.certain                                      # the last known mark is kept for valuation...
    q = pf()
    rep = q.sync(state({"EUR": 100.0, "BTC": 0.003}), {}, INSTR)
    assert not rep.certain and "no market price" in rep.reason                                 # ...but with no price at all the account cannot be valued


def test_dust_is_ignored_and_open_buy_orders_reserve_cash():
    p = pf()
    rep = p.sync(state({"EUR": 300.0, "BTC": 0.00001}), {"BTC/EUR": 45_000.0}, INSTR)
    assert "BTC/EUR" not in p.positions and rep.certain
    buy = Order("b1", "BTC/EUR", Side.BUY, OrderType.LIMIT, 0.001, price=44_000.0, status=OrderStatus.OPEN, userref=7)
    rep = p.sync(state({"EUR": 300.0}, [buy]), {"BTC/EUR": 45_000.0}, INSTR, known_client_ids={"b1"})
    assert rep.cash_free == pytest.approx(300.0 - 0.001 * 44_000.0 * 1.004) and not rep.foreign_orders and p.account(T0).open_orders == 1


def test_orders_not_created_by_the_bot_are_reported_and_left_alone():
    p = pf()
    manual = Order("manual-1", "ETH/EUR", Side.SELL, OrderType.LIMIT, 0.01, price=4000.0, status=OrderStatus.OPEN)
    rep = p.sync(state({"EUR": 300.0, "ETH": 0.0}, [manual]), {"ETH/EUR": 3000.0}, INSTR, known_client_ids={"b1"})
    assert len(rep.foreign_orders) == 1 and "left alone" in rep.foreign_orders[0]


def test_holdings_without_a_market_are_listed_as_unvalued():
    p = pf()
    rep = p.sync(state({"EUR": 300.0, "PEPE": 1e6}), {"BTC/EUR": 45_000.0}, INSTR)
    assert rep.unvalued == ["PEPE"]


def test_derivative_positions_are_valued_and_adopted_when_unknown():
    p = pf()
    p.set_instruments({"BTC-PERP": PERP})
    inst = {**INSTR, "BTC-PERP": PERP}
    rep = p.sync(state({"EUR": 300.0}, perps={"BTC-PERP": {"qty": 0.002, "avg": 44_000.0, "leverage": 1.0, "margin": 88.0, "liq": None}}),
                 {"BTC-PERP": 45_000.0, "BTC/EUR": 45_000.0}, inst)
    assert rep.certain and not p.positions["BTC-PERP"].managed and rep.equity == pytest.approx(302.0) and p.margin_used == pytest.approx(88.0)
    assert rep.cash_free == pytest.approx(300.0 - 88.0)
    rep = p.sync(state({"EUR": 302.0}), {"BTC-PERP": 45_000.0}, inst)                          # exchange reports no perp any more (liquidated / closed elsewhere)
    assert "BTC-PERP" not in p.positions and "closed outside the bot" in rep.adopted[0]


# ============================================================ equity baselines
def test_peak_day_and_week_baselines_roll_and_survive_restarts():
    db = Database(":memory:")
    p = pf(db)
    marks = {"BTC/EUR": 45_000.0}
    p.sync(state({"EUR": 300.0}, ts=T0), marks, INSTR)
    p.sync(state({"EUR": 291.0}, ts=T0 + 3_600_000), marks, INSTR)
    a = p.account(T0 + 3_600_000)
    assert a.peak_equity == pytest.approx(300.0) and a.day_start_equity == pytest.approx(300.0) and a.drawdown == pytest.approx(0.03)
    p2 = Portfolio(db)                                                                          # restart: the drawdown is not forgotten
    assert p2.track["peak"] == pytest.approx(300.0) and p2.track["day_start"] == pytest.approx(300.0)
    p.sync(state({"EUR": 295.0}, ts=T0 + DAY), marks, INSTR)
    assert p.track["day_start"] == pytest.approx(295.0) and p.track["week_start"] == pytest.approx(300.0) and p.track["peak"] == pytest.approx(300.0)
    p.sync(state({"EUR": 296.0}, ts=T0 + 6 * DAY), marks, INSTR)                                # Monday: new week
    assert p.track["week_start"] == pytest.approx(296.0)
    assert len(db.kv_get("equity_curve")) == 4


def test_declared_deposits_are_not_profit_and_rebasing_the_peak_is_audited():
    p = pf()
    marks = {"BTC/EUR": 45_000.0}
    p.sync(state({"EUR": 300.0}), marks, INSTR)
    p.declare_cash_flow(100.0, "me", "deposit")
    p.sync(state({"EUR": 400.0}, ts=T0 + 1000), marks, INSTR)
    a = p.account(T0 + 1000)
    assert a.peak_equity == pytest.approx(400.0) and a.day_start_equity == pytest.approx(400.0) and a.drawdown == 0.0
    with pytest.raises(ValueError):
        p.declare_cash_flow(-50.0, "me", " ")
    p.sync(state({"EUR": 350.0}, ts=T0 + 2000), marks, INSTR)
    assert p.account(T0 + 2000).drawdown == pytest.approx(0.125)
    assert p.rebase_peak("me", "reviewed the drawdown") == pytest.approx(400.0) and p.account(T0 + 2000).drawdown == 0.0
    assert {r["action"] for r in p.db.query("SELECT action FROM audit")} >= {"cash_flow_declared", "peak_rebased"}


def test_a_stale_or_failed_reconciliation_makes_the_account_uncertain():
    p = pf()
    assert not p.account(T0).certain and "not reconciled" in p.account(T0).certain_reason
    p.sync(state({"EUR": 300.0}), {"BTC/EUR": 45_000.0}, INSTR)
    assert p.account(T0 + 60_000).certain
    old = p.account(T0 + 600_000)
    assert not old.certain and "old" in old.certain_reason
    p.mark_uncertain("balance read timed out")
    assert not p.account(T0 + 1000).certain and p.account(T0 + 1000).certain_reason == "balance read timed out"


def test_capital_buckets_keep_spot_money_away_from_derivatives():
    p = pf()
    p.sync(state({"EUR": 300.0}), {"BTC/EUR": 45_000.0}, INSTR)
    lim = RiskLimits()
    assert p.account_for(MarketType.PERPETUAL, lim, derivs_enabled=True).cash == pytest.approx(60.0)       # 20 % of equity, no more
    assert p.account_for(MarketType.SPOT, lim, derivs_enabled=True).cash == pytest.approx(240.0)           # spot never sees the derivative bucket
    assert p.account_for(MarketType.SPOT, lim, derivs_enabled=False).cash == pytest.approx(300.0)           # derivatives off: nothing is held back
    p.margin_used = 50.0
    p.cash_free = 250.0
    assert p.account_for(MarketType.PERPETUAL, lim, derivs_enabled=True).cash == pytest.approx(10.0)


# ============================================================ exposure & correlation
def _closes(seed, n=240, base=None, beta=0.0, vol=0.01):
    rng = np.random.default_rng(seed)
    r = rng.normal(0, vol, n) + (beta * base if base is not None else 0.0)
    return r


def test_correlation_matrix_clusters_and_same_bet_counting():
    idx = pd.date_range("2024-01-01", periods=240, freq="15min")
    ra = _closes(1)
    rb = ra * 0.9 + _closes(2, vol=0.003)
    rc = _closes(3)
    closes = {k: pd.Series(100 * np.exp(np.cumsum(r)), index=idx) for k, r in {"BTC/EUR": ra, "ETH/EUR": rb, "XRP/EUR": rc}.items()}
    corr = correlation_matrix(closes)
    assert corr[("BTC/EUR", "ETH/EUR")] > 0.9 and abs(corr[("BTC/EUR", "XRP/EUR")]) < 0.3
    cl = correlation_clusters(corr, sorted(closes), 0.75)
    assert {"BTC/EUR", "ETH/EUR"} in cl and {"XRP/EUR"} in cl
    held = {"BTC/EUR": Position("BTC/EUR", 0.001, 45_000.0)}
    assert correlated_open("ETH/EUR", 1, held, corr, 0.75) == 1 and correlated_open("XRP/EUR", 1, held, corr, 0.75) == 0 and correlated_open("ETH/EUR", -1, held, corr, 0.75) == 0
    assert correlation_matrix({"A": closes["BTC/EUR"].iloc[:20], "B": closes["ETH/EUR"].iloc[:20]}) == {}                  # too short: unknown, not zero


def test_exposure_report_splits_by_asset_strategy_direction_and_bucket():
    p = pf()
    p.set_instruments({"BTC-PERP": PERP})
    inst = {**INSTR, "BTC-PERP": PERP}
    p.positions = {"BTC/EUR": Position("BTC/EUR", 0.002, 45_000.0, stop=44_100.0, strategy_id="trend_following"),
                   "ETH/EUR": Position("ETH/EUR", 0.02, 3_000.0, managed=False),
                   "BTC-PERP": Position("BTC-PERP", -0.001, 45_000.0, stop=45_900.0, strategy_id="mean_reversion")}
    a = p.account(T0)
    a.equity, a.marks = 300.0, {"BTC/EUR": 45_000.0, "ETH/EUR": 3_000.0, "BTC-PERP": 45_000.0}
    rep = exposure_report(a, inst)
    assert rep["long"] == pytest.approx(90.0 + 60.0) and rep["short"] == pytest.approx(45.0) and rep["net"] == pytest.approx(105.0)
    assert rep["spot"] == pytest.approx(150.0) and rep["derivatives"] == pytest.approx(45.0) and rep["unmanaged"] == pytest.approx(60.0)
    assert rep["by_asset"]["BTC"]["notional"] == pytest.approx(135.0) and rep["by_strategy"]["trend_following"]["risk"] == pytest.approx(0.002 * 900.0)
    assert "(manual)" in rep["by_strategy"] and rep["open_risk"] == pytest.approx(0.002 * 900 + 0.001 * 900)
