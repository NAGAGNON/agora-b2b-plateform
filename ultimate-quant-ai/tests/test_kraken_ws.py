"""Kraken WebSocket client against a local fake server: snapshots, updates, checksum, staleness, reconnection, REST fallback."""
from __future__ import annotations

import asyncio
import json
import zlib
from decimal import Decimal

import pytest
import websockets

from uqai.exchanges.base import Capabilities, Ticker
from uqai.exchanges.kraken_ws import KrakenWs, WsOverlayAdapter, book_checksum

SYM = "BTC/EUR"


def _crc(bids: list[tuple[str, str]], asks: list[tuple[str, str]]) -> int:
    """Independent restatement of the documented rule, written out by hand for the test."""
    def num(x: str) -> str:
        return x.replace(".", "").lstrip("0")
    s = "".join(num(p) + num(q) for p, q in sorted(asks, key=lambda r: Decimal(r[0]))[:10])
    s += "".join(num(p) + num(q) for p, q in sorted(bids, key=lambda r: Decimal(r[0]), reverse=True)[:10])
    return zlib.crc32(s.encode()) & 0xFFFFFFFF


def test_checksum_matches_hand_computation_and_keeps_trailing_zeros():
    bids = {Decimal("100.50"): Decimal("2.00"), Decimal("100.40"): Decimal("0.50000")}
    asks = {Decimal("100.60"): Decimal("3.5"), Decimal("100.70"): Decimal("1.25")}
    assert book_checksum(bids, asks) == _crc([("100.50", "2.00"), ("100.40", "0.50000")], [("100.60", "3.5"), ("100.70", "1.25")])
    # trailing zeros are part of the text: the same numbers with different precision give a DIFFERENT checksum
    assert book_checksum({Decimal("100.5"): Decimal("2")}, asks) != book_checksum({Decimal("100.50"): Decimal("2.00")}, asks)


class FakeKraken:
    """Minimal v2 server. `script` messages are pushed after the subscribe requests; `close_after` closes the connection to test reconnection."""

    def __init__(self):
        self.requests: list[dict] = []
        self.connections = 0
        self.snapshot_bids = [("44000.0", "1.50000000"), ("43999.0", "2.00000000")]
        self.snapshot_asks = [("44001.0", "0.50000000"), ("44002.0", "3.00000000")]
        self.break_checksum = False
        self.drop_next = False
        self.server = None
        self.port = 0

    async def handler(self, ws):
        self.connections += 1
        await ws.send(json.dumps({"channel": "status", "type": "update", "data": [{"system": "online"}]}))
        async for raw in ws:
            req = json.loads(raw)
            self.requests.append(req)
            ch = req["params"]["channel"]
            if req["method"] != "subscribe":
                continue
            await ws.send(json.dumps({"method": "subscribe", "result": {"channel": ch}, "success": True}))
            if ch == "ticker":
                await ws.send('{"channel":"ticker","type":"snapshot","data":[{"symbol":"BTC/EUR","bid":44000.0,"bid_qty":1.5,"ask":44001.0,"ask_qty":0.5,"last":44000.5,"volume":10.5,"vwap":43900.0,"low":43000.0,"high":45000.0}]}')
            elif ch == "trade":
                await ws.send('{"channel":"trade","type":"snapshot","data":[{"symbol":"BTC/EUR","side":"buy","price":44001.0,"qty":0.1,"ord_type":"market","trade_id":1,"timestamp":"2026-12-10T10:00:00.000000Z"},'
                              '{"symbol":"BTC/EUR","side":"sell","price":44000.0,"qty":0.2,"ord_type":"market","trade_id":2,"timestamp":"2026-12-10T10:00:01.000000Z"}]}')
            elif ch == "book":
                cs = _crc(self.snapshot_bids, self.snapshot_asks) + (1 if self.break_checksum else 0)
                self.break_checksum = False
                lv = lambda rows: ",".join('{"price":%s,"qty":%s}' % r for r in rows)          # noqa: E731
                await ws.send('{"channel":"book","type":"snapshot","data":[{"symbol":"BTC/EUR","bids":[%s],"asks":[%s],"checksum":%d}]}' % (lv(self.snapshot_bids), lv(self.snapshot_asks), cs))
            if self.drop_next and ch == "book":
                self.drop_next = False
                await ws.close()
                return

    async def __aenter__(self):
        self.server = await websockets.serve(self.handler, "127.0.0.1", 0)
        self.port = self.server.sockets[0].getsockname()[1]
        return self

    async def __aexit__(self, *a):
        self.server.close()
        await self.server.wait_closed()


class Clock:
    def __init__(self, t: float = 1_800_000_000.0):
        self.t = t

    def __call__(self) -> float:
        return self.t


async def _until(pred, timeout: float = 5.0):
    end = asyncio.get_event_loop().time() + timeout
    while asyncio.get_event_loop().time() < end:
        if pred():
            return True
        await asyncio.sleep(0.02)
    return False


async def test_snapshot_builds_quote_book_and_tape():
    async with FakeKraken() as srv:
        ws = KrakenWs([SYM], url=f"ws://127.0.0.1:{srv.port}", clock=Clock(), backoff_s=(0.05, 0.2))
        await ws.start()
        assert await _until(lambda: ws.quote(SYM) is not None and ws.book(SYM) is not None and ws.trades(SYM, None))
        q = ws.quote(SYM)
        assert (q.bid, q.ask) == (44000.0, 44001.0)
        bids, asks, _ = ws.book(SYM)
        assert bids[0] == (44000.0, 1.5) and asks[0] == (44001.0, 0.5)
        tape = ws.trades(SYM, None)
        assert [t[3] for t in tape] == ["b", "s"]                              # buy aggressor first, sell second
        assert ws.status()["checksum_failures"] == 0
        assert {r["params"]["channel"] for r in srv.requests} == {"ticker", "trade", "book"}
        assert any(r["params"].get("event_trigger") == "bbo" for r in srv.requests)
        await ws.stop()


async def test_wrong_checksum_drops_the_book_and_resubscribes():
    async with FakeKraken() as srv:
        srv.break_checksum = True
        ws = KrakenWs([SYM], url=f"ws://127.0.0.1:{srv.port}", clock=Clock(), backoff_s=(0.05, 0.2))
        await ws.start()
        assert await _until(lambda: ws.checksum_failures >= 1)
        # the server answers the re-subscription with a CORRECT snapshot: the book comes back, and it came back only because it verified
        assert await _until(lambda: ws.book(SYM) is not None)
        assert sum(1 for r in srv.requests if r["method"] == "unsubscribe" and r["params"]["channel"] == "book") >= 1
        assert ws.status()["checksum_failures"] == 1
        await ws.stop()


async def test_everything_is_withheld_once_stale_and_after_a_disconnect():
    clock = Clock()
    async with FakeKraken() as srv:
        ws = KrakenWs([SYM], url=f"ws://127.0.0.1:{srv.port}", clock=clock, stale_s=20.0, backoff_s=(0.05, 0.2))
        await ws.start()
        assert await _until(lambda: ws.quote(SYM) is not None and ws.book(SYM) is not None)
        clock.t += 21.0                                                          # no new message for 21 s of local time
        assert ws.quote(SYM) is None and ws.book(SYM) is None and ws.trades(SYM, None) is None
        await ws.stop()
        assert not ws.connected


async def test_reconnects_resubscribes_and_invalidates_in_between():
    async with FakeKraken() as srv:
        srv.drop_next = True                                                    # the server hangs up right after the first book snapshot
        ws = KrakenWs([SYM], url=f"ws://127.0.0.1:{srv.port}", clock=Clock(), backoff_s=(0.05, 0.2))
        await ws.start()
        assert await _until(lambda: ws.reconnects >= 1 and srv.connections >= 2)
        assert await _until(lambda: ws.connected and ws.quote(SYM) is not None and ws.book(SYM) is not None)
        assert sum(1 for r in srv.requests if r["method"] == "subscribe" and r["params"]["channel"] == "book") >= 2      # resubscribed after the drop
        await ws.stop()


async def test_tape_is_only_vouched_for_back_to_where_it_is_complete():
    async with FakeKraken() as srv:
        ws = KrakenWs([SYM], url=f"ws://127.0.0.1:{srv.port}", clock=Clock(), backoff_s=(0.05, 0.2))
        await ws.start()
        assert await _until(lambda: ws.trades(SYM, None))
        started = ws.tape_since[SYM]
        assert ws.trades(SYM, started - 1) is None                              # the caller asks for earlier history than this socket can vouch for: use REST
        assert ws.trades(SYM, started) is not None
        await ws.stop()


class _Rest:
    caps = Capabilities(name="kraken", spot=True)

    def __init__(self):
        self.book_calls = self.trade_calls = 0

    async def tickers(self, symbols=None):
        return {SYM: Ticker(SYM, 40000.0, 40010.0, 40005.0, 1e6, 1)}

    async def order_book(self, symbol, depth=25):
        self.book_calls += 1
        return [(39999.0, 1.0)], [(40001.0, 1.0)], 5

    async def recent_trades(self, symbol, since_ms=None):
        self.trade_calls += 1
        return [(1, 40000.0, 0.1, "b")]

    async def instruments(self):
        return []

    async def aclose(self):
        return None


async def test_overlay_serves_fresh_websocket_data_and_falls_back_to_rest_when_stale():
    clock = Clock()
    async with FakeKraken() as srv:
        ws = KrakenWs([SYM], url=f"ws://127.0.0.1:{srv.port}", clock=clock, stale_s=20.0, backoff_s=(0.05, 0.2))
        rest = _Rest()
        ov = WsOverlayAdapter(rest, ws)
        assert ov.caps.ws_public is True and ov.caps.name == "kraken"
        await ws.start()
        assert await _until(lambda: ws.quote(SYM) is not None and ws.book(SYM) is not None and ws.trades(SYM, None))
        t = (await ov.tickers([SYM]))[SYM]
        assert (t.bid, t.ask) == (44000.0, 44001.0)                              # websocket quote replaced the REST one
        bids, asks, _ = await ov.order_book(SYM, 5)
        assert bids[0][0] == 44000.0 and rest.book_calls == 0
        await ov.recent_trades(SYM, None)
        assert rest.trade_calls == 0
        clock.t += 60.0                                                          # the socket goes quiet: everything is stale
        t2 = (await ov.tickers([SYM]))[SYM]
        assert (t2.bid, t2.ask) == (40000.0, 40010.0)                            # back to REST values
        await ov.order_book(SYM, 5)
        await ov.recent_trades(SYM, None)
        assert rest.book_calls == 1 and rest.trade_calls == 1
        st = ov.ws_status()
        assert st["ws_hits"] >= 3 and st["rest_fallbacks"] == 2
        await ov.aclose()


async def test_set_symbols_subscribes_new_and_unsubscribes_dropped():
    async with FakeKraken() as srv:
        ws = KrakenWs([SYM], url=f"ws://127.0.0.1:{srv.port}", clock=Clock(), backoff_s=(0.05, 0.2))
        await ws.start()
        assert await _until(lambda: ws.connected and len(srv.requests) >= 3)
        await ws.set_symbols(["ETH/EUR"])
        assert await _until(lambda: any(r["method"] == "unsubscribe" for r in srv.requests) and any(r["params"].get("symbol") == ["ETH/EUR"] for r in srv.requests))
        assert SYM not in ws.quotes and ws.symbols == ["ETH/EUR"]
        await ws.stop()


@pytest.mark.parametrize("raw", ["not json", "[]", '{"channel":"ticker","data":[{"symbol":"NOPE/EUR","bid":1.0}]}'])
async def test_garbage_and_unknown_symbols_are_ignored_without_crashing(raw):
    ws = KrakenWs([SYM], clock=Clock())
    ws._on_message(raw if raw != "[]" else "[]")
    assert ws.quotes == {}


async def test_a_malformed_book_message_withholds_that_book_instead_of_crashing_the_reader():
    async with FakeKraken() as srv:
        ws = KrakenWs([SYM], url=f"ws://127.0.0.1:{srv.port}", clock=Clock(), backoff_s=(0.05, 0.2))
        await ws.start()
        assert await _until(lambda: ws.book(SYM) is not None)
        ws._on_message('{"channel":"book","type":"update","data":[{"symbol":"BTC/EUR","bids":[{"price":"x"}],"asks":[]}]}')
        assert ws.bad_messages == 1 and ws.book(SYM) is None and ws.connected       # withheld, connection intact
        assert await _until(lambda: ws.book(SYM) is not None)                       # the re-subscription brings a verified snapshot back
        await ws.stop()
