from __future__ import annotations

import pytest

from uqai.data.db import Database
from uqai.exchanges.paper import PaperExchange
from uqai.types import Instrument, MarketType, Order, OrderType, Side

BTC = Instrument("paper", "BTC/EUR", "XBTEUR", "BTC", "EUR", MarketType.SPOT, tick_size=0.1, lot_step=1e-8, min_qty=0.00006, min_notional=0.45,
                 maker_fee=0.0025, taker_fee=0.0040, max_leverage=1.0, order_types=frozenset({"market", "limit", "stop-loss", "take-profit"}))
ETH = Instrument("paper", "ETH/EUR", "ETHEUR", "ETH", "EUR", MarketType.SPOT, tick_size=0.01, lot_step=1e-8, min_qty=0.002, min_notional=0.45,
                 maker_fee=0.0025, taker_fee=0.0040)
PERP = Instrument("paper", "BTC-PERP", "PF_XBTUSD", "BTC", "EUR", MarketType.PERPETUAL, tick_size=0.1, lot_step=1e-4, min_qty=0.0001, min_notional=1.0,
                  maker_fee=0.0002, taker_fee=0.0005, max_leverage=5.0)


@pytest.fixture
def db():
    d = Database(":memory:")
    yield d
    d.close()


@pytest.fixture
def px():
    ex = PaperExchange([BTC, ETH, PERP], cash=300.0, seed=1)
    ex.set_time(1_700_000_000_000)
    ex.set_quote("BTC/EUR", 44_990.0, 45_010.0)
    ex.set_quote("ETH/EUR", 2_999.0, 3_001.0)
    ex.set_quote("BTC-PERP", 44_990.0, 45_010.0)
    return ex


_u = iter(range(1, 10_000))


def mk(symbol="BTC/EUR", side=Side.BUY, typ=OrderType.MARKET, qty=0.002, price=None, stop=None, **kw) -> Order:
    n = next(_u)
    return Order(client_id=f"t{n}", symbol=symbol, side=side, type=typ, qty=qty, price=price, stop_price=stop, userref=n, **kw)
