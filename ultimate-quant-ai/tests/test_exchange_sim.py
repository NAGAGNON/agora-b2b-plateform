"""PaperExchange (simulation) behaviour: fills, fees, pessimistic matching, protective stops, faults, derivatives, persistence."""
from __future__ import annotations

import pytest

from tests.conftest import BTC, ETH, PERP, mk
from uqai import derivs_math as dm
from uqai.exchanges.base import ExchangeTimeout, OrderRejected, TransientError
from uqai.exchanges.paper import PaperExchange
from uqai.types import OrderStatus, OrderType, Side

T0 = 1_700_000_000_000
M = 60_000


async def test_market_buy_pays_spread_slippage_and_taker_fee(px):
    o = await px.place_order(mk(qty=0.002), BTC)
    assert o.status == OrderStatus.FILLED
    assert o.avg_price > 45_010.0                                   # paid the ask + slippage, never the mid
    cost = 0.002 * o.avg_price
    assert px.bal["EUR"] == pytest.approx(300 - cost - cost * 0.004)
    assert px.bal["BTC"] == pytest.approx(0.002)
    assert px.fees_total == pytest.approx(cost * 0.004)


async def test_market_order_walks_real_book_and_cannot_buy_more_than_visible(px):
    px.set_quote("BTC/EUR", 100.0, 101.0, bids=[(100.0, 5)], asks=[(101.0, 0.001), (103.0, 0.001)])
    o = await px.place_order(mk(qty=0.01), BTC)
    assert o.filled_qty == pytest.approx(0.002)                      # only 0.002 visible; the rest is cancelled (IOC), not invented
    assert o.avg_price > 101.0 and o.status == OrderStatus.CANCELED or o.status == OrderStatus.PARTIALLY_FILLED


async def test_insufficient_funds_and_min_size_and_precision_rejected(px):
    with pytest.raises(OrderRejected, match="Insufficient funds"):
        await px.place_order(mk(qty=0.05), BTC)                      # 0.05 BTC ~ 2250 EUR > 300
    with pytest.raises(OrderRejected, match="minimum"):
        await px.place_order(mk(qty=0.00001), BTC)
    with pytest.raises(OrderRejected, match="precision"):
        await px.place_order(mk(qty=0.0012345678912), BTC)
    with pytest.raises(OrderRejected, match="precision"):
        await px.place_order(mk(typ=OrderType.LIMIT, price=44_000.07, qty=0.002), BTC)
    with pytest.raises(OrderRejected, match="userref"):
        o = mk()
        o.userref = None
        await px.place_order(o, BTC)


async def test_limit_buy_rests_and_fills_only_when_price_trades_through(px):
    o = await px.place_order(mk(typ=OrderType.LIMIT, price=44_500.0, qty=0.002), BTC)
    assert o.status == OrderStatus.OPEN and px.available("EUR") < 300       # funds are reserved
    px.feed_candle("BTC/EUR", T0, 45_000, 45_100, 44_500.0, 45_050, 10)      # touches but does not trade through
    assert (await px.find_order(o)).status == OrderStatus.OPEN
    fills = px.feed_candle("BTC/EUR", T0 + M, 45_000, 45_050, 44_490.0, 44_600, 10)
    assert fills and fills[0].price == 44_500.0 and fills[0].liquidity == "maker"
    assert px.bal["BTC"] == pytest.approx(0.002)
    assert px.fees_total == pytest.approx(0.002 * 44_500 * 0.0025)           # maker fee, not taker


async def test_limit_fill_is_capped_by_candle_participation(px):
    o = await px.place_order(mk(typ=OrderType.LIMIT, price=44_500.0, qty=0.002), BTC)
    px.feed_candle("BTC/EUR", T0, 45_000, 45_050, 44_400.0, 44_600, 0.004)   # candle volume 0.004 -> max 10% = 0.0004
    od = await px.find_order(o)
    assert od.status == OrderStatus.PARTIALLY_FILLED and od.filled_qty == pytest.approx(0.0004)


async def test_orders_cannot_fill_on_candles_that_closed_before_they_were_placed(px):
    px.set_time(T0 + 5 * M)
    o = await px.place_order(mk(typ=OrderType.LIMIT, price=44_500.0, qty=0.002), BTC)
    px.feed_candle("BTC/EUR", T0, 45_000, 45_050, 44_000.0, 44_600, 10)      # an OLD candle (opened before the order existed)
    assert (await px.find_order(o)).status == OrderStatus.OPEN


async def test_post_only_that_would_cross_is_rejected(px):
    with pytest.raises(OrderRejected, match="Post only"):
        await px.place_order(mk(typ=OrderType.LIMIT, price=45_500.0, qty=0.002, post_only=True), BTC)


async def test_attached_stop_exists_from_the_fill_and_triggers_with_slippage(px):
    o = mk(qty=0.002, attached_stop=44_000.0)
    await px.place_order(o, BTC)
    stops = [s for s in await px.open_orders() if s.purpose == "stop"]
    assert len(stops) == 1 and stops[0].stop_price == 44_000.0 and stops[0].qty == pytest.approx(0.002) and stops[0].side == Side.SELL
    fills = px.feed_candle("BTC/EUR", T0, 45_000, 45_050, 43_900.0, 44_100, 10)
    assert fills and fills[0].price == pytest.approx(44_000.0 * (1 - 0.0012))   # stop slippage 12 bps
    assert px.bal.get("BTC", 0) == pytest.approx(0, abs=1e-12)
    assert not [s for s in await px.open_orders()]


async def test_stop_gap_fills_at_open_not_at_stop(px):
    await px.place_order(mk(qty=0.002, attached_stop=44_000.0), BTC)
    fills = px.feed_candle("BTC/EUR", T0, 43_000.0, 43_500, 42_500.0, 43_200, 10)     # gaps below the stop
    assert fills[0].price == pytest.approx(43_000.0 * (1 - 0.0012))                  # filled near the open, far worse than 44_000


async def test_same_candle_touching_stop_and_target_counts_as_stop(px):
    o = await px.place_order(mk(typ=OrderType.LIMIT, price=44_800.0, qty=0.002, attached_stop=44_000.0), BTC)
    # one candle: fills the limit entry (low<44_800), reaches 46_000 (a target) AND 43_900 (stop). Stop must win.
    fills = px.feed_candle("BTC/EUR", T0, 45_000, 46_000, 43_900.0, 45_500, 10)
    sides = [f.side for f in fills]
    assert Side.BUY in sides and Side.SELL in sides
    sell = [f for f in fills if f.side is Side.SELL][0]
    assert sell.price < 44_000.0
    assert px.bal.get("BTC", 0) == pytest.approx(0, abs=1e-9)


async def test_stop_fill_cancels_orphan_sibling_orders(px):
    await px.place_order(mk(qty=0.002), BTC)
    stop = await px.place_order(mk(side=Side.SELL, typ=OrderType.STOP_LOSS, qty=0.002, stop=44_000.0, purpose="stop"), BTC)
    # second protective order cannot be placed on the same coins: funds are reserved by the first (like a real spot venue)
    with pytest.raises(OrderRejected, match="Insufficient funds"):
        await px.place_order(mk(side=Side.SELL, typ=OrderType.LIMIT, qty=0.002, price=46_000.0, purpose="take_profit"), BTC)
    px.feed_candle("BTC/EUR", T0, 45_000, 45_050, 43_900.0, 44_100, 10)
    assert (await px.find_order(stop)).status == OrderStatus.FILLED


async def test_cancel_and_find_by_userref(px):
    o = await px.place_order(mk(typ=OrderType.LIMIT, price=44_000.0, qty=0.002), BTC)
    found = await px.find_order(mk_probe(o.userref))
    assert found is not None and found.exchange_id == o.exchange_id
    assert await px.cancel_order(o) is True
    assert await px.cancel_order(o) is False                          # idempotent
    assert px.available("EUR") == pytest.approx(300)                  # reservation released


def mk_probe(userref):
    o = mk()
    o.userref, o.exchange_id = userref, None
    return o


# ------------------------------------------------------------------ fault injection
async def test_timeout_before_accept_leaves_no_order(px):
    px.faults["timeout_before_accept"] = 1
    o = mk()
    with pytest.raises(ExchangeTimeout):
        await px.place_order(o, BTC)
    assert await px.find_order(o) is None and px.bal["EUR"] == 300


async def test_timeout_after_accept_means_order_exists_on_venue(px):
    px.faults["timeout_after_accept"] = 1
    o = mk()
    with pytest.raises(ExchangeTimeout):
        await px.place_order(o, BTC)
    found = await px.find_order(o)
    assert found is not None and found.status == OrderStatus.FILLED        # the dangerous case: client thinks "unknown", venue filled


async def test_reject_disconnect_partial(px):
    px.faults["reject_next"] = "EOrder:Rate limit exceeded"
    with pytest.raises(OrderRejected):
        await px.place_order(mk(), BTC)
    px.faults["disconnect"] = True
    with pytest.raises(TransientError):
        await px.balances()
    px.faults["disconnect"] = False
    px.faults["partial_ratio"] = 0.4
    o = await px.place_order(mk(qty=0.005), BTC)
    assert o.filled_qty == pytest.approx(0.002) and o.status in (OrderStatus.PARTIALLY_FILLED, OrderStatus.CANCELED)


# ------------------------------------------------------------------ equity / persistence
async def test_equity_is_cash_plus_marked_holdings_and_roundtrip_state(px):
    await px.place_order(mk(qty=0.002, attached_stop=44_000.0), BTC)
    eq = px.equity()
    assert eq == pytest.approx(px.bal["EUR"] + 0.002 * 45_000.0)
    assert eq < 300                                                   # paid spread + fee: a fresh position is never free
    st = px.to_state()
    px2 = PaperExchange([BTC, ETH, PERP], cash=0)
    px2.load_state(st)
    assert px2.bal == px.bal and set(px2.orders) == set(px.orders)
    assert [o.status for o in px2.orders.values()] == [o.status for o in px.orders.values()]


# ------------------------------------------------------------------ derivatives (paper only)
def test_liquidation_price_math():
    assert dm.liquidation_price(+1, 100.0, 1.0) is None                      # unlevered long cannot be liquidated
    lp = dm.liquidation_price(+1, 100.0, 10.0, 0.005, 0.0005)
    assert lp == pytest.approx(100 * (1 - 0.1 + 0.0055)) and 90 < lp < 95
    sp = dm.liquidation_price(-1, 100.0, 10.0, 0.005, 0.0005)
    assert sp == pytest.approx(100 * (1 + 0.1 - 0.0055)) and 100 < sp < 110
    assert dm.funding_payment(2.0, 100.0, 0.0001) == pytest.approx(-0.02)    # long pays when rate > 0
    assert dm.funding_payment(-2.0, 100.0, 0.0001) == pytest.approx(0.02)    # short receives
    assert dm.initial_margin(2, 100, 5) == 40


async def test_perp_short_pnl_funding_and_liquidation(px):
    px.cash = None
    o = await px.place_order(mk("BTC-PERP", Side.SELL, qty=0.002, leverage=1.0), PERP)
    p = px.perp["BTC-PERP"]
    assert p.qty == pytest.approx(-0.002) and p.margin == pytest.approx(0.002 * o.avg_price)
    assert px.equity() < 300 and px.equity() > 299                             # only fees/spread paid at open
    px.set_quote("BTC-PERP", 44_000.0, 44_020.0)
    assert px.equity() > 300 - 1 + 0.002 * (o.avg_price - 44_010) - 0.01       # short gains when price falls
    pay = px.apply_funding("BTC-PERP", 0.0001)
    assert pay > 0 and px.funding_total == pay                                 # short receives positive funding
    c = await px.place_order(mk("BTC-PERP", Side.BUY, qty=0.002, reduce_only=True), PERP)
    assert px.perp["BTC-PERP"].qty == 0 and px.realized_pnl > 0


async def test_perp_leverage_over_instrument_limit_rejected_and_liquidation_executes(px):
    with pytest.raises(OrderRejected, match="Leverage"):
        await px.place_order(mk("BTC-PERP", Side.BUY, qty=0.002, leverage=10.0), PERP)
    await px.place_order(mk("BTC-PERP", Side.BUY, qty=0.01, leverage=5.0), PERP)
    liq = px.perp["BTC-PERP"].liq
    assert liq is not None and 35_000 < liq < 40_000
    before = px.equity()
    px.feed_candle("BTC-PERP", T0, 45_000, 45_000, liq - 100, liq + 50, 5)
    assert px.liquidations == 1 and px.perp["BTC-PERP"].qty == 0
    assert px.equity() < before - 50                                          # a real, large loss was booked
