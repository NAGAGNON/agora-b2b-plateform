"""Kraken WebSocket v2 PUBLIC market data: continuous quotes, trade tape and a checksum-verified order book.

Read-only and keyless: this module cannot place, change or cancel an order (that stays on the REST adapter, which is the only code that holds keys).

Design rules, all in the interest of never trading on a stale or wrong picture:
* every message is stamped on RECEIPT with the local clock; a quote, book or tape older than `stale_s` is reported as unavailable, never reused;
* the order book is rebuilt from a snapshot and patched by updates; after every update the CRC32 checksum Kraken sends is recomputed from the top
  10 levels (decimal text exactly as published) and compared. A mismatch drops that book and re-subscribes: a wrong book is withheld, never "repaired";
* a dropped connection invalidates everything for the symbols it served until fresh snapshots arrive; reconnection uses capped exponential backoff;
* `WsOverlayAdapter` serves quotes / book / tape from here ONLY while they are fresh and falls back to REST otherwise, counting both, so a flaky
  socket degrades the bot to its V1 behaviour instead of blinding it.
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
import zlib
from collections import deque
from dataclasses import dataclass, field, replace
from datetime import datetime
from decimal import Decimal
from typing import Any, Callable, Iterable

from ..types import Instrument
from .base import Capabilities, Ticker

log = logging.getLogger("uqai.ws")
WS_URL = "wss://ws.kraken.com/v2"
CHECKSUM_LEVELS = 10


def _iso_ms(s: str) -> int:
    return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp() * 1000)


def _digits(x: Decimal) -> str:
    """Kraken checksum text of one number: the decimal point removed and leading zeros stripped, trailing zeros KEPT (they are part of the precision)."""
    return format(x, "f").replace(".", "").lstrip("0")


def book_checksum(bids: dict[Decimal, Decimal], asks: dict[Decimal, Decimal]) -> int:
    """CRC32 over the best 10 asks (ascending) followed by the best 10 bids (descending), price then quantity for each level."""
    parts = [_digits(p) + _digits(asks[p]) for p in sorted(asks)[:CHECKSUM_LEVELS]]
    parts += [_digits(p) + _digits(bids[p]) for p in sorted(bids, reverse=True)[:CHECKSUM_LEVELS]]
    return zlib.crc32("".join(parts).encode()) & 0xFFFFFFFF


@dataclass
class WsQuote:
    bid: float
    ask: float
    last: float
    volume_24h: float
    vwap: float
    high: float
    low: float
    recv_ms: int


@dataclass
class WsBook:
    bids: dict[Decimal, Decimal] = field(default_factory=dict)
    asks: dict[Decimal, Decimal] = field(default_factory=dict)
    depth: int = 25
    valid: bool = False
    recv_ms: int = 0


class KrakenWs:
    """Maintains the live state for a set of symbols. `start()` spawns the reader task; `stop()` ends it."""

    def __init__(self, symbols: Iterable[str], *, url: str = WS_URL, book_depth: int = 25, stale_s: float = 20.0, tape_max: int = 4000,
                 connect: Callable[..., Any] | None = None, clock: Callable[[], float] = time.time, backoff_s: tuple[float, float] = (1.0, 30.0)):
        self.symbols: list[str] = list(dict.fromkeys(symbols))
        self.url, self.book_depth, self.stale_s, self.tape_max = url, book_depth, stale_s, tape_max
        self._connect = connect
        self.clock = clock
        self.backoff_s = backoff_s
        self.quotes: dict[str, WsQuote] = {}
        self.books: dict[str, WsBook] = {}
        self.tape: dict[str, deque[tuple[int, float, float, str]]] = {}
        self.tape_since: dict[str, int] = {}                  # local time the trade subscription started delivering: how far back the tape is complete
        self.connected = False
        self.reconnects = 0
        self.checksum_failures = 0
        self.bad_messages = 0
        self.messages = 0
        self.last_msg_ms = 0
        self.last_error = ""
        self._task: asyncio.Task | None = None
        self._ws: Any = None
        self._stop = asyncio.Event()

    # ------------------------------------------------------------------ lifecycle
    def now_ms(self) -> int:
        return int(self.clock() * 1000)

    async def start(self) -> None:
        if self._task is None:
            self._stop.clear()
            self._task = asyncio.create_task(self._run(), name="kraken-ws")

    async def stop(self) -> None:
        self._stop.set()
        if self._ws is not None:
            try:
                await self._ws.close()
            except Exception:                                   # noqa: BLE001 - shutting down
                pass
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):         # noqa: BLE001
                pass
            self._task = None
        self.connected = False

    async def set_symbols(self, symbols: Iterable[str]) -> None:
        """Change the watched set at run time (the scanner re-ranks). New symbols are subscribed, dropped ones released."""
        new = list(dict.fromkeys(symbols))
        added, removed = [s for s in new if s not in self.symbols], [s for s in self.symbols if s not in new]
        self.symbols = new
        for s in removed:
            self.quotes.pop(s, None), self.books.pop(s, None), self.tape.pop(s, None), self.tape_since.pop(s, None)
        if self.connected and self._ws is not None:
            if removed:
                await self._send_subs("unsubscribe", removed)
            if added:
                await self._send_subs("subscribe", added)

    # ------------------------------------------------------------------ connection loop
    async def _open(self) -> Any:
        if self._connect is not None:
            return await self._connect(self.url)
        import websockets
        return await websockets.connect(self.url, open_timeout=15, ping_interval=20, ping_timeout=20, max_size=2**22)

    async def _run(self) -> None:
        delay = self.backoff_s[0]
        while not self._stop.is_set():
            try:
                self._ws = await self._open()
                self.connected = True
                self.last_error = ""
                delay = self.backoff_s[0]
                await self._send_subs("subscribe", self.symbols)
                async for raw in self._ws:
                    self._on_message(raw)
                self.last_error = "connection closed by the server"
            except asyncio.CancelledError:
                raise
            except Exception as e:                              # noqa: BLE001 - any failure means: invalidate and reconnect
                self.last_error = f"{type(e).__name__}: {e}"[:200]
            finally:
                self._invalidate()
            if self._stop.is_set():
                break
            self.reconnects += 1
            log.warning("kraken ws down (%s); reconnecting in %.0fs", self.last_error, delay)
            try:
                await asyncio.wait_for(self._stop.wait(), timeout=delay)
            except asyncio.TimeoutError:
                pass
            delay = min(delay * 2, self.backoff_s[1])

    def _invalidate(self) -> None:
        self.connected = False
        self._ws = None
        self.quotes.clear()
        for b in self.books.values():
            b.valid = False
        self.tape_since.clear()                                # after a gap the tape is no longer complete from its old start

    async def _send_subs(self, method: str, symbols: list[str]) -> None:
        if not symbols or self._ws is None:
            return
        reqs = [{"channel": "ticker", "symbol": symbols, "event_trigger": "bbo"}, {"channel": "trade", "symbol": symbols, "snapshot": True},
                {"channel": "book", "symbol": symbols, "depth": self.book_depth}]
        for p in reqs:
            if method == "unsubscribe":
                p = {k: v for k, v in p.items() if k in ("channel", "symbol", "depth")}
            await self._ws.send(json.dumps({"method": method, "params": p}))

    # ------------------------------------------------------------------ messages
    def _on_message(self, raw: str | bytes) -> None:
        now = self.now_ms()
        self.messages += 1
        self.last_msg_ms = now
        try:
            msg = json.loads(raw, parse_float=Decimal)
        except (ValueError, TypeError):
            self.last_error = "unparseable message ignored"
            return
        if not isinstance(msg, dict):
            self.bad_messages += 1
            return
        ch = msg.get("channel")
        if msg.get("method") in ("subscribe", "unsubscribe") and msg.get("success") is False:
            self.last_error = f"{msg.get('method')} refused: {str(msg.get('error'))[:120]}"
            return
        try:
            if ch == "ticker":
                for d in msg.get("data", []):
                    self._on_ticker(d, now)
            elif ch == "trade":
                for d in msg.get("data", []):
                    self._on_trade(d, now, snapshot=msg.get("type") == "snapshot")
            elif ch == "book":
                for d in msg.get("data", []):
                    self._on_book(d, now, snapshot=msg.get("type") == "snapshot")
        except Exception as e:                                  # noqa: BLE001 - a malformed payload must not tear the connection down ...
            self.bad_messages += 1
            self.last_error = f"malformed {ch} message ignored: {type(e).__name__}"
            if ch == "book":                                    # ... but a book that may be half-patched is withheld until a fresh snapshot
                for d in msg.get("data", []) if isinstance(msg.get("data"), list) else []:
                    if isinstance(d, dict) and d.get("symbol") in self.books:
                        self.books[d["symbol"]].valid = False
                        asyncio.get_event_loop().create_task(self._resubscribe_book(d["symbol"]))

    def _on_ticker(self, d: dict[str, Any], now: int) -> None:
        s = d.get("symbol")
        if s not in self.symbols:
            return
        prev = self.quotes.get(s)
        f = lambda k, dflt=0.0: float(d[k]) if d.get(k) is not None else dflt          # noqa: E731
        self.quotes[s] = WsQuote(bid=f("bid", prev.bid if prev else 0.0), ask=f("ask", prev.ask if prev else 0.0), last=f("last", prev.last if prev else 0.0),
                                 volume_24h=f("volume", prev.volume_24h if prev else 0.0), vwap=f("vwap", prev.vwap if prev else 0.0),
                                 high=f("high", prev.high if prev else 0.0), low=f("low", prev.low if prev else 0.0), recv_ms=now)

    def _on_trade(self, d: dict[str, Any], now: int, snapshot: bool) -> None:
        s = d.get("symbol")
        if s not in self.symbols:
            return
        buf = self.tape.setdefault(s, deque(maxlen=self.tape_max))
        row = (_iso_ms(d["timestamp"]), float(d["price"]), float(d["qty"]), "b" if d.get("side") == "buy" else "s")
        if not buf or row[0] >= buf[-1][0]:
            buf.append(row)
        if s not in self.tape_since:
            self.tape_since[s] = row[0] if snapshot else now

    def _on_book(self, d: dict[str, Any], now: int, snapshot: bool) -> None:
        s = d.get("symbol")
        if s not in self.symbols:
            return
        b = self.books.setdefault(s, WsBook(depth=self.book_depth))
        if snapshot:
            b.bids.clear(), b.asks.clear()
        for side, book in (("bids", b.bids), ("asks", b.asks)):
            for lv in d.get(side, []):
                p, q = Decimal(lv["price"]), Decimal(lv["qty"])
                if q == 0:
                    book.pop(p, None)
                else:
                    book[p] = q
        # keep exactly the subscribed depth: anything beyond it is not covered by the exchange's checksum guarantees
        for book, rev in ((b.bids, True), (b.asks, False)):
            for p in sorted(book, reverse=rev)[b.depth:]:
                del book[p]
        want = d.get("checksum")
        if want is not None and book_checksum(b.bids, b.asks) != int(want):
            self.checksum_failures += 1
            b.valid = False
            b.bids.clear(), b.asks.clear()
            self.last_error = f"book checksum mismatch on {s}: book dropped, resubscribing"
            asyncio.get_event_loop().create_task(self._resubscribe_book(s))
            return
        if snapshot or b.valid:
            b.valid = bool(b.bids and b.asks and max(b.bids) < min(b.asks))        # a crossed book is withheld, not fixed
        b.recv_ms = now

    async def _resubscribe_book(self, symbol: str) -> None:
        try:
            if self._ws is not None:
                await self._ws.send(json.dumps({"method": "unsubscribe", "params": {"channel": "book", "symbol": [symbol], "depth": self.book_depth}}))
                await self._ws.send(json.dumps({"method": "subscribe", "params": {"channel": "book", "symbol": [symbol], "depth": self.book_depth}}))
        except Exception as e:                                   # noqa: BLE001
            self.last_error = f"book resubscribe failed: {type(e).__name__}"

    # ------------------------------------------------------------------ fresh-only accessors
    def _fresh(self, recv_ms: int, now_ms: int | None = None) -> bool:
        return ((now_ms if now_ms is not None else self.now_ms()) - recv_ms) <= self.stale_s * 1000

    def quote(self, symbol: str) -> WsQuote | None:
        q = self.quotes.get(symbol)
        return q if (self.connected and q is not None and q.bid > 0 and q.ask >= q.bid and self._fresh(q.recv_ms)) else None

    def book(self, symbol: str, depth: int = 25) -> tuple[list[tuple[float, float]], list[tuple[float, float]], int] | None:
        b = self.books.get(symbol)
        if not (self.connected and b is not None and b.valid and self._fresh(b.recv_ms)):
            return None
        bids = [(float(p), float(b.bids[p])) for p in sorted(b.bids, reverse=True)[:depth]]
        asks = [(float(p), float(b.asks[p])) for p in sorted(b.asks)[:depth]]
        return bids, asks, b.recv_ms

    def trades(self, symbol: str, since_ms: int | None) -> list[tuple[int, float, float, str]] | None:
        """The tape since `since_ms`, or None when this socket cannot vouch for the whole window (then the caller must use REST)."""
        buf = self.tape.get(symbol)
        started = self.tape_since.get(symbol)
        if not (self.connected and buf and started is not None and self.last_msg_ms and self._fresh(self.last_msg_ms)):
            return None
        if since_ms is not None and since_ms < started:
            return None
        return [t for t in buf if since_ms is None or t[0] > since_ms]

    def status(self) -> dict[str, Any]:
        now = self.now_ms()
        return {"connected": self.connected, "reconnects": self.reconnects, "checksum_failures": self.checksum_failures, "bad_messages": self.bad_messages, "messages": self.messages,
                "last_message_age_s": round((now - self.last_msg_ms) / 1000, 1) if self.last_msg_ms else None, "last_error": self.last_error,
                "symbols": len(self.symbols), "fresh_quotes": sum(1 for s in self.symbols if self.quote(s) is not None),
                "valid_books": sum(1 for s in self.symbols if self.book(s, 1) is not None)}


# ====================================================================================================================== REST-compatible overlay
class WsOverlayAdapter:
    """Delegates everything to the wrapped (REST) adapter, but answers `tickers`, `order_book` and `recent_trades` from the WebSocket whenever
    it can vouch for the data. It is for market-DATA consumers only; order placement keeps using the REST adapter directly."""

    def __init__(self, inner: Any, ws: KrakenWs):
        self._inner, self.ws = inner, ws
        self.ws_hits = 0
        self.rest_fallbacks = 0

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)

    @property
    def caps(self) -> Capabilities:
        return replace(self._inner.caps, ws_public=True)

    async def instruments(self) -> list[Instrument]:
        return await self._inner.instruments()

    async def tickers(self, symbols: list[str] | None = None) -> dict[str, Ticker]:
        out = await self._inner.tickers(symbols)
        for s in list(out):
            q = self.ws.quote(s)
            if q is None:
                continue
            t = out[s]
            out[s] = replace(t, bid=q.bid, ask=q.ask, last=q.last or t.last, ts=q.recv_ms)
            self.ws_hits += 1
        return out

    async def order_book(self, symbol: str, depth: int = 25):
        b = self.ws.book(symbol, depth)
        if b is not None:
            self.ws_hits += 1
            return b
        self.rest_fallbacks += 1
        return await self._inner.order_book(symbol, depth)

    async def recent_trades(self, symbol: str, since_ms: int | None = None):
        t = self.ws.trades(symbol, since_ms)
        if t is not None:
            self.ws_hits += 1
            return t
        self.rest_fallbacks += 1
        return await self._inner.recent_trades(symbol, since_ms)

    async def aclose(self) -> None:
        await self.ws.stop()
        await self._inner.aclose()

    async def set_symbols(self, symbols: Iterable[str]) -> None:
        await self.ws.set_symbols(symbols)

    def ws_status(self) -> dict[str, Any]:
        return {**self.ws.status(), "ws_hits": self.ws_hits, "rest_fallbacks": self.rest_fallbacks}

