"""Kraken adapter tests against a mocked HTTP transport (no network, no keys, no money).
Live read-only checks are in test_live_public.py (marker: network)."""
from __future__ import annotations

import base64
import json
import urllib.parse

import httpx
import pytest

from uqai.exchanges.base import (AuthError, ExchangeTimeout, OrderRejected, PermissionDenied, RateLimited)
from uqai.exchanges.kraken import KrakenAdapter, norm_asset, sign
from uqai.types import Instrument, Order, OrderStatus, OrderType, Side

SECRET = base64.b64encode(b"unit-test-secret-not-real").decode()

ASSET_PAIRS = {"error": [], "result": {
    "XXBTZEUR": {"altname": "XBTEUR", "wsname": "XBT/EUR", "base": "XXBT", "quote": "ZEUR", "pair_decimals": 1, "lot_decimals": 8,
                 "leverage_buy": [2, 3], "fees": [], "fees_maker": [], "ordermin": "0.00006", "costmin": "0.45", "tick_size": "0.1", "status": "online"},
    "XDGEUR": {"altname": "XDGEUR", "wsname": "XDG/EUR", "base": "XXDG", "quote": "ZEUR", "pair_decimals": 6, "lot_decimals": 8,
               "leverage_buy": [], "fees": [[0, 0.4]], "fees_maker": [[0, 0.25]], "ordermin": "50", "costmin": "0.45", "tick_size": "0.000001", "status": "post_only"},
}}


def make(handler, key="K", secret=SECRET):
    transport = httpx.MockTransport(handler)
    return KrakenAdapter(key, secret, client=httpx.AsyncClient(transport=transport), public_rate=1000, private_rate=1000)


def route(table):
    calls = []

    def handler(req: httpx.Request) -> httpx.Response:
        name = req.url.path.rsplit("/", 1)[-1]
        calls.append((name, dict(urllib.parse.parse_qsl(req.content.decode())) if req.method == "POST" else dict(req.url.params), req))
        res = table[name]
        if isinstance(res, Exception):
            raise res
        if callable(res):
            return res(req)
        return httpx.Response(200, json=res)
    handler.calls = calls
    return handler


def test_signature_matches_documented_example():
    """Kraken's published example for AddOrder (docs.kraken.com 'Authentication')."""
    secret = "kQH5HW/8p1uGOVjbgWA7FunAmGO8lsSUXNsu3eow76sz84Q18fWxnyRzBHCd3pd5nE9qa99HAZtuZuj6F1huXg=="
    data = {"nonce": 1616492376594, "ordertype": "limit", "pair": "XBTUSD", "price": 37500, "type": "buy", "volume": 1.25}
    assert sign("/0/private/AddOrder", data, secret) == "4/dpxb3iT4tp/ZCVEwSnEsLxx0bqyhLpdfOpc6fn7OR8+UClSV5n9E6aSS8MPtnRfp32bAb0nmbRn6H8ndwLUQ=="


def test_asset_normalisation():
    assert [norm_asset(x) for x in ("XXBT", "ZEUR", "XETH", "XXDG", "SOL", "XBT.F", "USDT", "ZUSD")] == ["BTC", "EUR", "ETH", "DOGE", "SOL", "BTC", "USDT", "USD"]


async def test_instruments_parse_real_shape():
    k = make(route({"AssetPairs": ASSET_PAIRS}))
    ins = {i.symbol: i for i in await k.instruments()}
    btc = ins["BTC/EUR"]
    assert (btc.native, btc.tick_size, btc.min_qty, btc.min_notional, btc.lot_step) == ("XBTEUR", 0.1, 0.00006, 0.45, 1e-8)
    assert btc.taker_fee == 0.004 and btc.maker_fee == 0.0025            # defaults flagged: AssetPairs returned no fee tiers
    doge = ins["DOGE/EUR"]
    assert doge.status == "post_only" and doge.taker_fee == 0.004 and doge.maker_fee == 0.0025


async def test_tickers_all_pairs_and_quote_volume():
    tk = {"error": [], "result": {"XXBTZEUR": {"a": ["45010", "1", "1"], "b": ["45000", "1", "1"], "c": ["45005", "0.1"], "v": ["10", "100"],
                                               "p": ["45100", "45200"], "h": ["0", "46000"], "l": ["0", "44000"], "o": "45500"}}}
    k = make(route({"AssetPairs": ASSET_PAIRS, "Ticker": tk}))
    out = await k.tickers()
    t = out["BTC/EUR"]
    assert t.bid == 45000 and t.ask == 45010 and t.quote_volume_24h == pytest.approx(100 * 45200)
    assert t.spread_pct == pytest.approx(10 / 45005 * 100)


async def test_candles_and_book_and_trades():
    ohlc = {"error": [], "result": {"XXBTZEUR": [[1700000000, "1", "2", "0.5", "1.5", "1.2", "10", 5], [1700000060, "1.5", "2", "1", "1.8", "1.4", "7", 4]], "last": 1700000000}}
    depth = {"error": [], "result": {"XXBTZEUR": {"bids": [["99.0", "1.0", 1700000100], ["98.0", "2.0", 1700000100]], "asks": [["101.0", "1.5", 1700000100]]}}}
    trades = {"error": [], "result": {"XXBTZEUR": [["100.0", "0.5", 1700000050.5, "b", "m", "", 1], ["99.5", "0.2", 1700000051.0, "s", "l", "", 2]], "last": "1"}}
    k = make(route({"AssetPairs": ASSET_PAIRS, "OHLC": ohlc, "Depth": depth, "Trades": trades}))
    df = await k.candles("BTC/EUR", "1m")
    assert len(df) == 2 and df["volume"].tolist() == [10.0, 7.0] and df.index[0].tz is not None
    bids, asks, ts = await k.order_book("BTC/EUR")
    assert bids[0] == (99.0, 1.0) and asks[0] == (101.0, 1.5) and ts == 1700000100_000
    tr = await k.recent_trades("BTC/EUR")
    assert tr == [(1700000050500, 100.0, 0.5, "b"), (1700000051000, 99.5, 0.2, "s")]


def test_build_add_order_exact_body():
    k = make(route({}))
    inst = Instrument("kraken", "BTC/EUR", "XBTEUR", "BTC", "EUR", tick_size=0.1, lot_step=1e-8, min_qty=0.00006, min_notional=0.45)
    o = Order("c1", "BTC/EUR", Side.BUY, OrderType.LIMIT, 0.0012345678901, price=44999.97, post_only=True, userref=42, attached_stop=44000.04)
    b = k.build_add_order(o, inst)
    assert b == {"pair": "XBTEUR", "type": "buy", "ordertype": "limit", "volume": "0.00123456", "userref": 42, "price": "45000.0",
                 "oflags": "post", "close[ordertype]": "stop-loss", "close[price]": "44000.0"}
    assert k.build_add_order(o, inst, validate_only=True)["validate"] == "true"
    m = Order("c2", "BTC/EUR", Side.SELL, OrderType.MARKET, 0.01, userref=43)
    assert k.build_add_order(m, inst) == {"pair": "XBTEUR", "type": "sell", "ordertype": "market", "volume": "0.01000000", "userref": 43}
    with pytest.raises(OrderRejected):
        k.build_add_order(Order("c3", "BTC/EUR", Side.BUY, OrderType.MARKET, 0.01, post_only=True, userref=1), inst)
    with pytest.raises(OrderRejected):                                   # no idempotency reference -> refuse to build
        k.build_add_order(Order("c4", "BTC/EUR", Side.BUY, OrderType.MARKET, 0.01), inst)


async def test_place_order_signs_and_returns_txid():
    seen = {}

    def add(req):
        seen["headers"], seen["body"] = req.headers, req.content.decode()
        return httpx.Response(200, json={"error": [], "result": {"descr": {"order": "x"}, "txid": ["OABC-123"]}})
    k = make(route({"AssetPairs": ASSET_PAIRS, "AddOrder": add}))
    inst = (await k.instruments())[0]
    o = Order("c1", "BTC/EUR", Side.BUY, OrderType.MARKET, 0.001, userref=7)
    out = await k.place_order(o, inst)
    assert out.exchange_id == "OABC-123" and out.status == OrderStatus.OPEN
    assert seen["headers"]["API-Key"] == "K" and len(base64.b64decode(seen["headers"]["API-Sign"])) == 64
    assert "nonce=" in seen["body"] and "userref=7" in seen["body"]


async def test_timeout_on_write_is_never_retried_and_is_flagged_unknown():
    attempts = []

    def add(req):
        attempts.append(1)
        raise httpx.ReadTimeout("slow")
    k = make(route({"AssetPairs": ASSET_PAIRS, "AddOrder": add}))
    inst = (await k.instruments())[0]
    with pytest.raises(ExchangeTimeout):
        await k.place_order(Order("c1", "BTC/EUR", Side.BUY, OrderType.MARKET, 0.001, userref=7), inst)
    assert len(attempts) == 1                                           # exactly ONE attempt: no blind resend


async def test_reads_retry_on_transient_errors_then_succeed():
    n = {"i": 0}

    def bal(req):
        n["i"] += 1
        if n["i"] < 3:
            return httpx.Response(200, json={"error": ["EService:Busy"]})
        return httpx.Response(200, json={"error": [], "result": {"ZEUR": "300.5", "XXBT": "0.01", "XBT.F": "5", "XXDG": "10"}})
    k = make(route({"Balance": bal}))
    assert await k.balances() == {"EUR": 300.5, "BTC": 0.01, "DOGE": 10.0}      # staked ".F" balance is NOT spendable
    assert n["i"] == 3


@pytest.mark.parametrize("err,exc", [(["EAPI:Rate limit exceeded"], RateLimited), (["EGeneral:Permission denied"], PermissionDenied),
                                     (["EAPI:Invalid key"], AuthError), (["EOrder:Insufficient funds"], OrderRejected),
                                     (["EOrder:Order minimum not met"], OrderRejected)])
async def test_error_mapping(err, exc):
    k = make(route({"AssetPairs": ASSET_PAIRS, "AddOrder": {"error": err}}))
    inst = (await k.instruments())[0]
    with pytest.raises(exc):
        await k.place_order(Order("c", "BTC/EUR", Side.BUY, OrderType.MARKET, 0.001, userref=1), inst)


def _od(status, vol, ex, userref=9, typ="limit"):
    return {"status": status, "opentm": 1700000000.0, "closetm": 1700000100.0, "vol": str(vol), "vol_exec": str(ex), "price": "45000", "fee": "0.5",
            "userref": userref, "descr": {"pair": "XBTEUR", "type": "buy", "ordertype": typ, "price": "45000"}}


async def test_order_status_mapping_and_find_by_userref_closed():
    table = {"AssetPairs": ASSET_PAIRS,
             "OpenOrders": {"error": [], "result": {"open": {"O1": _od("open", 1, 0.4)}}},
             "ClosedOrders": {"error": [], "result": {"closed": {"O2": _od("closed", 1, 1)}}}}
    k = make(route(table))
    op = (await k.open_orders())[0]
    assert op.status == OrderStatus.PARTIALLY_FILLED and op.filled_qty == 0.4 and op.symbol == "BTC/EUR" and op.userref == 9
    cl = (await k.closed_orders())[0]
    assert cl.status == OrderStatus.FILLED
    # find: not open -> falls back to closed history by userref
    table["OpenOrders"] = {"error": [], "result": {"open": {}}}
    probe = Order("c", "BTC/EUR", Side.BUY, OrderType.LIMIT, 1, price=1, userref=9, created_ts=1700000000_000)
    found = await k.find_order(probe)
    assert found is not None and found.exchange_id == "O2" and found.status == OrderStatus.FILLED
    table["ClosedOrders"] = {"error": [], "result": {"closed": {}}}
    assert await k.find_order(probe) is None


async def test_permissions_probe_flags_withdraw_capable_key():
    base = {"AssetPairs": ASSET_PAIRS, "Balance": {"error": [], "result": {"ZEUR": "1"}}}
    # (a) trade-only key: AddOrder validate OK, withdraw denied -> live safe
    safe = make(route({**base, "AddOrder": {"error": [], "result": {"descr": {"order": "v"}}}, "WithdrawMethods": {"error": ["EGeneral:Permission denied"]}}))
    r = await safe.check_permissions()
    assert r.ok_read and r.can_trade is True and r.can_withdraw is False and r.live_safe
    # (b) key that can reach withdrawal => HARD BLOCK
    risky = make(route({**base, "AddOrder": {"error": [], "result": {"descr": {"order": "v"}}}, "WithdrawMethods": {"error": [], "result": []}}))
    r = await risky.check_permissions()
    assert r.can_withdraw is True and not r.live_safe and any("DANGER" in d for d in r.details)
    # (c) cannot tell => treated as unsafe
    odd = make(route({**base, "AddOrder": {"error": [], "result": {}}, "WithdrawMethods": {"error": ["EService:Weird"]}}))
    r = await odd.check_permissions()
    assert r.can_withdraw is None and not r.live_safe
    # (d) read-only key
    ro = make(route({**base, "AddOrder": {"error": ["EGeneral:Permission denied"]}, "WithdrawMethods": {"error": ["EGeneral:Permission denied"]}}))
    r = await ro.check_permissions()
    assert r.can_trade is False


async def test_fee_schedule_uses_account_tier():
    tv = {"error": [], "result": {"currency": "ZUSD", "volume": "1000", "fees": {"XBTEUR": {"fee": "0.2600"}}, "fees_maker": {"XBTEUR": {"fee": "0.1600"}}}}
    k = make(route({"AssetPairs": ASSET_PAIRS, "TradeVolume": tv}))
    await k.instruments()
    assert await k.fee_schedule(["BTC/EUR"]) == {"BTC/EUR": (pytest.approx(0.0016), pytest.approx(0.0026))}


async def test_no_credentials_means_no_private_access():
    k = KrakenAdapter(client=httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(500))))
    with pytest.raises(AuthError):
        await k.balances()


async def test_nonce_strictly_increasing():
    k = make(route({}))
    ns = [k._next_nonce() for _ in range(500)]
    assert ns == sorted(set(ns))
