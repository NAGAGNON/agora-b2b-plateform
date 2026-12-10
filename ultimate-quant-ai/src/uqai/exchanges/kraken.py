"""Kraken Spot adapter (official REST API).

Safety rules implemented here:
* writes (AddOrder/CancelOrder) are NEVER retried by the adapter: a timeout raises ExchangeTimeout (outcome unknown)
  and the execution engine must resolve it with find_order() before any resend;
* reads are retried with backoff on transient errors / rate limits;
* the entry order can carry an ATTACHED protective stop (`close[ordertype]=stop-loss`) so the position is protected
  from the instant of the fill, even if this process dies;
* permissions are probed: a key that can reach withdrawal endpoints makes the account `live_safe == False`.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import time
import urllib.parse
from typing import Any

import httpx
import pandas as pd

from ..timeframes import make_frame
from ..types import Fill, Instrument, MarketType, Order, OrderStatus, OrderType, Side
from .base import (AuthError, Capabilities, ExchangeAdapter, ExchangeError, ExchangeTimeout, Level, OrderRejected, PermissionDenied,
                   PermissionReport, RateLimited, Ticker, TokenBucket, TransientError)

BASE = "https://api.kraken.com"
INTERVALS = {"1m": 1, "5m": 5, "15m": 15, "1h": 60, "4h": 240}
ASSET_ALIAS = {"XBT": "BTC", "XDG": "DOGE"}


def norm_asset(code: str) -> str:
    c = code.split(".")[0]
    if len(c) == 4 and c[0] in "XZ":
        c = c[1:]
    return ASSET_ALIAS.get(c, c)


def sign(path: str, data: dict[str, Any], secret_b64: str) -> str:
    postdata = urllib.parse.urlencode(data)
    message = path.encode() + hashlib.sha256((str(data["nonce"]) + postdata).encode()).digest()
    mac = hmac.new(base64.b64decode(secret_b64), message, hashlib.sha512)
    return base64.b64encode(mac.digest()).decode()


class KrakenAdapter(ExchangeAdapter):
    caps = Capabilities(
        name="kraken", spot=True, margin=True, futures=False, perpetual=False,
        order_types=frozenset({"market", "limit", "stop-loss", "stop-loss-limit", "take-profit", "take-profit-limit"}),
        conditional_orders=True, attached_close=True, oco=False, reduce_only=False, post_only=True,
        ws_public=False, ws_private=False, sandbox=False, simulated=False, private_api=True, client_order_ref="userref",
        candle_timeframes=("1m", "5m", "15m", "1h", "4h"), max_candles_per_call=720,
        notes="Spot only in V1. No native OCO on spot: exchange-resident stop + software-managed take-profit. "
              "OHLC history is limited to the last 720 candles. Margin/futures orders are NOT implemented.")

    def __init__(self, api_key: str | None = None, api_secret: str | None = None, client: httpx.AsyncClient | None = None,
                 base_url: str = BASE, timeout_s: float = 15.0, public_rate: float = 1.5, private_rate: float = 0.33,
                 max_retries: int = 3):
        self.key, self.secret = api_key, api_secret
        self.base = base_url.rstrip("/")
        self._client = client or httpx.AsyncClient(timeout=timeout_s, headers={"User-Agent": "uqai-personal-bot"})
        self._pub = TokenBucket(public_rate, 6)
        self._priv = TokenBucket(private_rate, 15)
        self._retries = max_retries
        self._nonce = int(time.time() * 1000)
        self._pairs: dict[str, dict] = {}        # altname -> raw asset pair
        self._by_key: dict[str, str] = {}        # response key or altname -> canonical symbol
        self._native: dict[str, str] = {}        # canonical symbol -> altname
        self._instr: dict[str, Instrument] = {}

    # ------------------------------------------------------------------ plumbing
    def _next_nonce(self) -> int:
        self._nonce = max(self._nonce + 1, int(time.time() * 1000))
        return self._nonce

    @staticmethod
    def _raise_for_errors(errors: list[str]) -> None:
        if not errors:
            return
        joined = "; ".join(errors)
        if any(e.startswith("EAPI:Rate limit") or "Temporary lockout" in e or e.startswith("EOrder:Rate limit") for e in errors):
            raise RateLimited(joined)
        if any(e.startswith("EGeneral:Permission denied") for e in errors):
            raise PermissionDenied(joined)
        if any(e.startswith(("EAPI:Invalid key", "EAPI:Invalid signature", "EAPI:Invalid nonce", "EAPI:Bad request")) for e in errors):
            raise AuthError(joined)
        if any(e.startswith(("EService:Unavailable", "EService:Busy", "EGeneral:Internal error", "EService:Market in")) for e in errors):
            raise TransientError(joined)
        if any(e.startswith("EOrder:") for e in errors):
            raise OrderRejected(joined, code=errors[0])
        raise ExchangeError(joined)

    async def _public(self, method: str, params: dict[str, Any] | None = None) -> Any:
        return await self._call("GET", f"/0/public/{method}", params or {}, private=False, retry=True)

    async def _private(self, method: str, data: dict[str, Any] | None = None, retry: bool = False, cost: float = 1.0) -> Any:
        if not (self.key and self.secret):
            raise AuthError("no API credentials configured")
        return await self._call("POST", f"/0/private/{method}", data or {}, private=True, retry=retry, cost=cost)

    async def _call(self, verb: str, path: str, params: dict[str, Any], private: bool, retry: bool, cost: float = 1.0) -> Any:
        attempts = (self._retries if retry else 1)
        delay = 0.5
        last: Exception | None = None
        for _ in range(attempts):
            await (self._priv if private else self._pub).acquire(cost if private else 1.0)
            try:
                if private:
                    data = {"nonce": self._next_nonce(), **params}
                    headers = {"API-Key": self.key, "API-Sign": sign(path, data, self.secret)}
                    r = await self._client.post(self.base + path, data=data, headers=headers)
                else:
                    r = await self._client.get(self.base + path, params=params)
            except httpx.TimeoutException as e:
                last = ExchangeTimeout(f"timeout on {path}: {e}")
            except httpx.TransportError as e:
                last = ExchangeTimeout(f"transport error on {path}: {e}")
            else:
                if r.status_code in (429, 502, 503, 504):
                    last = RateLimited(f"HTTP {r.status_code}") if r.status_code == 429 else TransientError(f"HTTP {r.status_code}")
                elif r.status_code >= 400:
                    raise ExchangeError(f"HTTP {r.status_code} on {path}")
                else:
                    body = r.json()
                    try:
                        self._raise_for_errors(body.get("error", []))
                    except TransientError as e:
                        last = e
                    else:
                        return body.get("result", {})
            if not retry:
                assert last is not None
                raise last
            await asyncio.sleep(delay)
            delay = min(delay * 2, 8)
        assert last is not None
        raise last

    # ------------------------------------------------------------------ public data
    async def server_time_ms(self) -> int:
        return int((await self._public("Time"))["unixtime"]) * 1000

    async def instruments(self) -> list[Instrument]:
        raw = await self._public("AssetPairs")
        out: list[Instrument] = []
        self._pairs.clear(), self._by_key.clear(), self._native.clear(), self._instr.clear()
        for key, p in raw.items():
            ws = p.get("wsname") or ""
            if "/" not in ws:
                continue
            b, q = ws.split("/")
            base, quote = ASSET_ALIAS.get(b, b), ASSET_ALIAS.get(q, q)
            sym = f"{base}/{quote}"
            alt = p["altname"]
            tick = float(p.get("tick_size") or 10 ** -int(p.get("pair_decimals", 8)))
            inst = Instrument(
                exchange="kraken", symbol=sym, native=alt, base=base, quote=quote, market_type=MarketType.SPOT, tick_size=tick,
                lot_step=10 ** -int(p.get("lot_decimals", 8)), min_qty=float(p.get("ordermin") or 0), min_notional=float(p.get("costmin") or 0),
                maker_fee=float(p["fees_maker"][0][1]) / 100 if p.get("fees_maker") else 0.0025,
                taker_fee=float(p["fees"][0][1]) / 100 if p.get("fees") else 0.0040,
                max_leverage=float(max(p.get("leverage_buy") or [1])), status=p.get("status", "online"),
                order_types=self.caps.order_types, margin_ok=bool(p.get("leverage_buy")))
            self._pairs[alt] = p
            self._by_key[key] = sym
            self._by_key[alt] = sym
            self._native[sym] = alt
            self._instr[sym] = inst
            out.append(inst)
        return out

    async def _ensure(self) -> None:
        if not self._instr:
            await self.instruments()

    async def tickers(self, symbols: list[str] | None = None) -> dict[str, Ticker]:
        await self._ensure()
        params = {"pair": ",".join(self._native[s] for s in symbols)} if symbols else {}
        raw = await self._public("Ticker", params)
        now = int(time.time() * 1000)
        out: dict[str, Ticker] = {}
        for key, t in raw.items():
            sym = self._by_key.get(key)
            if not sym:
                continue
            try:
                bid, ask, last = float(t["b"][0]), float(t["a"][0]), float(t["c"][0])
                vol_q = float(t["v"][1]) * float(t["p"][1])
            except (KeyError, ValueError, IndexError):
                continue
            out[sym] = Ticker(sym, bid, ask, last, vol_q, now, float(t.get("o", 0) or 0), float(t["h"][1]), float(t["l"][1]))
        return out

    async def candles(self, symbol: str, tf: str, since_ms: int | None = None, limit: int | None = None) -> pd.DataFrame:
        await self._ensure()
        params: dict[str, Any] = {"pair": self._native[symbol], "interval": INTERVALS[tf]}
        if since_ms:
            params["since"] = int(since_ms // 1000)
        raw = await self._public("OHLC", params)
        rows = next((v for k, v in raw.items() if k != "last"), [])
        df = make_frame([(int(r[0]) * 1000, float(r[1]), float(r[2]), float(r[3]), float(r[4]), float(r[6])) for r in rows])
        return df.iloc[-limit:] if limit else df

    async def order_book(self, symbol: str, depth: int = 25) -> tuple[list[Level], list[Level], int]:
        await self._ensure()
        raw = await self._public("Depth", {"pair": self._native[symbol], "count": depth})
        book = next(iter(raw.values()))
        bids = [(float(p), float(q)) for p, q, *_ in book["bids"]]
        asks = [(float(p), float(q)) for p, q, *_ in book["asks"]]
        ts = max([int(x[2]) for x in book["bids"][:1] + book["asks"][:1]] or [int(time.time())]) * 1000
        return bids, asks, ts

    async def recent_trades(self, symbol: str, since_ms: int | None = None) -> list[tuple[int, float, float, str]]:
        await self._ensure()
        params: dict[str, Any] = {"pair": self._native[symbol]}
        if since_ms:
            params["since"] = int(since_ms * 1_000_000)          # Kraken cursor is nanoseconds
        raw = await self._public("Trades", params)
        rows = next((v for k, v in raw.items() if k != "last"), [])
        return [(int(float(r[2]) * 1000), float(r[0]), float(r[1]), "b" if r[3] == "b" else "s") for r in rows]

    # ------------------------------------------------------------------ private
    async def balances(self) -> dict[str, float]:
        raw = await self._private("Balance", retry=True)
        out: dict[str, float] = {}
        for code, v in raw.items():
            if "." in code:                      # staked / opt-in rewards / holds: not spendable
                continue
            out[norm_asset(code)] = out.get(norm_asset(code), 0.0) + float(v)
        return out

    def _sym(self, pair: str) -> str:
        return self._by_key.get(pair) or self._by_key.get(pair.replace("/", "")) or pair

    def _parse_order(self, txid: str, d: dict[str, Any]) -> Order:
        descr = d.get("descr", {})
        vol, ex = float(d.get("vol", 0)), float(d.get("vol_exec", 0))
        st = d.get("status", "open")
        if st == "pending":
            status = OrderStatus.OPEN
        elif st == "open":
            status = OrderStatus.PARTIALLY_FILLED if ex > 0 else OrderStatus.OPEN
        elif st == "closed":
            status = OrderStatus.FILLED if vol and ex >= vol * (1 - 1e-9) else (OrderStatus.CANCELED if ex < vol else OrderStatus.FILLED)
        elif st == "canceled":
            status = OrderStatus.CANCELED
        elif st == "expired":
            status = OrderStatus.EXPIRED
        else:
            status = OrderStatus.UNKNOWN
        otype = descr.get("ordertype", "limit")
        try:
            ot = OrderType(otype)
        except ValueError:
            ot = OrderType.LIMIT
        px = float(descr.get("price") or 0) or None
        stop = px if ot in (OrderType.STOP_LOSS, OrderType.STOP_LOSS_LIMIT, OrderType.TAKE_PROFIT, OrderType.TAKE_PROFIT_LIMIT) else None
        return Order(
            client_id=f"kr-{d.get('userref')}" if d.get("userref") is not None else f"ext-{txid}", symbol=self._sym(descr.get("pair", "")),
            side=Side.BUY if descr.get("type") == "buy" else Side.SELL, type=ot, qty=vol, price=None if stop else px, stop_price=stop,
            status=status, exchange_id=txid, userref=int(d["userref"]) if d.get("userref") is not None else None, filled_qty=ex,
            avg_price=float(d.get("price") or 0) if ex > 0 and "price" in d and float(d.get("price") or 0) else 0.0,
            fee=float(d.get("fee") or 0), created_ts=int(float(d.get("opentm", 0)) * 1000), updated_ts=int(float(d.get("closetm") or d.get("opentm", 0)) * 1000))

    async def open_orders(self) -> list[Order]:
        await self._ensure()
        raw = await self._private("OpenOrders", {"trades": "false"}, retry=True)
        return [self._parse_order(t, d) for t, d in raw.get("open", {}).items()]

    async def closed_orders(self, since_ms: int | None = None) -> list[Order]:
        await self._ensure()
        params: dict[str, Any] = {}
        if since_ms:
            params["start"] = int(since_ms // 1000)
        raw = await self._private("ClosedOrders", params, retry=True, cost=2.0)
        return [self._parse_order(t, d) for t, d in raw.get("closed", {}).items()]

    async def find_order(self, order: Order) -> Order | None:
        await self._ensure()
        if order.exchange_id:
            raw = await self._private("QueryOrders", {"txid": order.exchange_id}, retry=True)
            if order.exchange_id in raw:
                return self._parse_order(order.exchange_id, raw[order.exchange_id])
        if order.userref is not None:
            raw = await self._private("OpenOrders", {"userref": order.userref}, retry=True)
            for t, d in raw.get("open", {}).items():
                return self._parse_order(t, d)
            start = max(0, (order.created_ts // 1000) - 120)
            raw = await self._private("ClosedOrders", {"userref": order.userref, "start": start}, retry=True, cost=2.0)
            for t, d in raw.get("closed", {}).items():
                return self._parse_order(t, d)
        return None

    async def my_trades(self, since_ms: int | None = None) -> list[Fill]:
        await self._ensure()
        params: dict[str, Any] = {}
        if since_ms:
            params["start"] = int(since_ms // 1000)
        raw = await self._private("TradesHistory", params, retry=True, cost=2.0)
        out = []
        for tid, t in raw.get("trades", {}).items():
            out.append(Fill(order_id=t.get("ordertxid", ""), symbol=self._sym(t.get("pair", "")), side=Side.BUY if t["type"] == "buy" else Side.SELL,
                            qty=float(t["vol"]), price=float(t["price"]), fee=float(t["fee"]), ts=int(float(t["time"]) * 1000),
                            liquidity="maker" if t.get("maker") else "taker", trade_id=tid))
        return out

    def build_add_order(self, order: Order, inst: Instrument, validate_only: bool = False) -> dict[str, Any]:
        """Pure function (unit-tested): the exact request body. Prices/quantities are rounded to the instrument grid."""
        if order.type not in (OrderType.MARKET, OrderType.LIMIT, OrderType.STOP_LOSS, OrderType.STOP_LOSS_LIMIT,
                              OrderType.TAKE_PROFIT, OrderType.TAKE_PROFIT_LIMIT):
            raise OrderRejected(f"unsupported order type {order.type}")
        if order.userref is None:
            raise OrderRejected("userref is mandatory (idempotency reference)")
        data: dict[str, Any] = {"pair": inst.native, "type": order.side.value, "ordertype": order.type.value,
                                "volume": f"{inst.floor_qty(order.qty):.{_dec(inst.lot_step)}f}", "userref": order.userref}
        if order.type is OrderType.LIMIT:
            data["price"] = _fmt(inst.round_price(order.price), inst.tick_size)
        elif order.type in (OrderType.STOP_LOSS, OrderType.TAKE_PROFIT):
            data["price"] = _fmt(inst.round_price(order.stop_price), inst.tick_size)
        elif order.type in (OrderType.STOP_LOSS_LIMIT, OrderType.TAKE_PROFIT_LIMIT):
            data["price"] = _fmt(inst.round_price(order.stop_price), inst.tick_size)
            data["price2"] = _fmt(inst.round_price(order.price), inst.tick_size)
        if order.post_only:
            if order.type is not OrderType.LIMIT:
                raise OrderRejected("post-only only applies to limit orders")
            data["oflags"] = "post"
        if order.tif in ("IOC", "GTD") and order.type is OrderType.LIMIT:
            data["timeinforce"] = order.tif
            if order.tif == "GTD" and order.expire_ts:
                data["expiretm"] = int(order.expire_ts // 1000)
        if order.attached_stop is not None and order.side is Side.BUY:
            data["close[ordertype]"] = "stop-loss"
            data["close[price]"] = _fmt(inst.round_price(order.attached_stop), inst.tick_size)
        if validate_only:
            data["validate"] = "true"
        return data

    async def place_order(self, order: Order, instrument: Instrument, validate_only: bool = False) -> Order:
        await self._ensure()
        body = self.build_add_order(order, instrument, validate_only)
        try:
            res = await self._private("AddOrder", body, retry=False)
        except RateLimited:
            raise                                   # rejected before processing: safe to know it did not place
        if validate_only:
            return order
        txids = res.get("txid") or []
        order.exchange_id = txids[0] if txids else None
        order.status = OrderStatus.OPEN
        return order

    async def cancel_order(self, order: Order) -> bool:
        if not order.exchange_id and order.userref is None:
            return False
        try:
            res = await self._private("CancelOrder", {"txid": order.exchange_id or order.userref}, retry=False)
        except OrderRejected as e:
            if "Unknown order" in str(e):
                return False
            raise
        return int(res.get("count", 0)) > 0

    async def cancel_all(self, symbol: str | None = None) -> int:
        if symbol is None:
            return int((await self._private("CancelAll", retry=False)).get("count", 0))
        n = 0
        for o in await self.open_orders():
            if o.symbol == symbol and await self.cancel_order(o):
                n += 1
        return n

    async def fee_schedule(self, symbols: list[str]) -> dict[str, tuple[float, float]]:
        await self._ensure()
        res = await self._private("TradeVolume", {"pair": ",".join(self._native[s] for s in symbols if s in self._native), "fee-info": "true"}, retry=True)
        out = {}
        for key, f in (res.get("fees") or {}).items():
            sym = self._sym(key)
            mk = (res.get("fees_maker") or {}).get(key, {}).get("fee")
            out[sym] = (float(mk) / 100 if mk else float(f["fee"]) / 100, float(f["fee"]) / 100)
        return out

    async def check_permissions(self) -> PermissionReport:
        rep = PermissionReport()
        try:
            await self._private("Balance", retry=True)
            rep.ok_read = True
        except AuthError as e:
            rep.details.append(f"read check failed: {e}")
            return rep
        # trade permission: server-side validation of a deliberately non-executable order (validate=true: nothing is placed)
        try:
            await self._ensure()
            inst = self._instr.get("BTC/EUR") or next(iter(self._instr.values()))
            probe = Order(client_id="probe", symbol=inst.symbol, side=Side.BUY, type=OrderType.LIMIT, qty=max(inst.min_qty, inst.lot_step),
                          price=inst.round_price(1.0), userref=1)
            await self.place_order(probe, inst, validate_only=True)
            rep.can_trade = True
        except PermissionDenied:
            rep.can_trade = False
            rep.details.append("key has no 'Create & modify orders' permission")
        except OrderRejected as e:
            rep.can_trade = True                                  # reached order validation => trade permission present
            rep.details.append(f"validate-only probe returned: {e}")
        except ExchangeError as e:
            rep.details.append(f"trade permission undetermined: {e}")
        # withdrawal probe: an endpoint only reachable with 'Withdraw funds'. Success => the key is dangerous.
        try:
            await self._private("WithdrawMethods", {"asset": "XBT"}, retry=False)
            rep.can_withdraw = True
            rep.details.append("DANGER: key can reach withdrawal endpoints - create a new key WITHOUT withdrawal/transfer rights")
        except PermissionDenied:
            rep.can_withdraw = False
        except ExchangeError as e:
            rep.can_withdraw = None
            rep.details.append(f"withdrawal permission undetermined ({e}); treating as unsafe for live")
        return rep

    async def aclose(self) -> None:
        await self._client.aclose()


def _dec(step: float) -> int:
    s = f"{step:.12f}".rstrip("0")
    return len(s.split(".")[1]) if "." in s else 0


def _fmt(x: float, tick: float) -> str:
    return f"{x:.{_dec(tick)}f}"
