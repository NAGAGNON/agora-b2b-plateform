"""READ-ONLY checks against the real public endpoints (no key, no account, no order). Run with: pytest -m network"""
from __future__ import annotations

import time

import pytest

from uqai.analysis.orderflow import book_stats
from uqai.data.quality import compare_prices
from uqai.exchanges.kraken import KrakenAdapter
from uqai.exchanges.public_venues import BitvavoAdapter, CoinbaseAdapter
from uqai.timeframes import closed_only

pytestmark = pytest.mark.network


@pytest.fixture
async def kraken():
    k = KrakenAdapter()
    yield k
    await k.aclose()


async def test_kraken_live_market_data(kraken):
    ins = {i.symbol: i for i in await kraken.instruments()}
    assert "BTC/EUR" in ins and ins["BTC/EUR"].min_qty > 0 and ins["BTC/EUR"].tick_size > 0
    assert len([i for i in ins.values() if i.quote == "EUR"]) > 50
    t = (await kraken.tickers(["BTC/EUR", "ETH/EUR"]))
    assert t["BTC/EUR"].bid < t["BTC/EUR"].ask and t["BTC/EUR"].quote_volume_24h > 0
    for tf in ("1m", "5m", "15m", "1h", "4h"):
        df = await kraken.candles("BTC/EUR", tf)
        assert len(df) > 100 and (df["high"] >= df["low"]).all()
        assert len(closed_only(df, tf, int(time.time() * 1000))) == len(df) - 1 or len(closed_only(df, tf, int(time.time() * 1000))) == len(df)
    bids, asks, ts = await kraken.order_book("BTC/EUR", 25)
    assert book_stats(bids, asks, ts).consistent
    tr = await kraken.recent_trades("BTC/EUR")
    assert tr and {x[3] for x in tr} <= {"b", "s"}
    all_t = await kraken.tickers()
    assert len(all_t) > 200                                              # one call -> whole universe (scanner tier 0)


async def test_coinbase_and_bitvavo_live_and_cross_venue_consistency(kraken):
    cb, bv = CoinbaseAdapter(), BitvavoAdapter()
    try:
        c1 = await cb.candles("BTC/EUR", "1h")
        c4 = await cb.candles("BTC/EUR", "4h")
        assert len(c1) > 100 and len(c4) > 20 and (c4.index.hour % 4 == 0).all()
        bids, asks, ts = await cb.order_book("BTC/EUR")
        assert book_stats(bids, asks, ts).consistent
        bb, ba, bts = await bv.order_book("BTC/EUR")
        assert book_stats(bb, ba, bts).consistent
        bvc = await bv.candles("BTC/EUR", "4h")
        assert len(bvc) > 50
        kt, ct, vt = (await kraken.tickers(["BTC/EUR"]))["BTC/EUR"], (await cb.tickers(["BTC/EUR"]))["BTC/EUR"], (await bv.tickers(["BTC/EUR"]))["BTC/EUR"]
        assert compare_prices({"kraken": kt.mid, "coinbase": ct.mid, "bitvavo": vt.mid}, tol_bps=60).ok     # 3 venues within 0.6 %
    finally:
        await cb.http.client.aclose()
        await bv.http.client.aclose()


async def test_coinbase_history_paging():
    cb = CoinbaseAdapter()
    try:
        end = int(time.time() * 1000) // 3_600_000 * 3_600_000
        df = await cb.candles_range("BTC/EUR", "1h", end - 700 * 3_600_000, end)       # > 2 pages of 300
        assert len(df) > 600 and df.index.is_monotonic_increasing and not df.index.duplicated().any()
    finally:
        await cb.http.client.aclose()
