"""PaperExchange - a *simulated* venue (never presented as a real exchange connection).

Used for PAPER trading (real market data in, fictitious fills out) and for BACKTESTS (candle replay). Realism rules,
all deliberately pessimistic:
* market orders walk the real order book when one is supplied, otherwise cross the spread + slippage + size impact;
* a resting LIMIT only fills when price trades THROUGH it, and at most `participation` x candle volume per candle;
* stops trigger on the candle's low/high, fill at the worse of stop/open, then pay `stop_slippage_bps`;
* if one candle touches both an attached stop and a target, the STOP wins;
* an order placed during a cycle can only be matched by candles that occur AFTER it (no look-ahead);
* fault injection reproduces timeouts (including 'accepted but ack lost'), rejects, partial fills and disconnects.
"""
from __future__ import annotations

import copy
import itertools
import time
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd

from .. import derivs_math as dm
from ..analysis.orderflow import walk_book
from ..types import Fill, Instrument, MarketType, Order, OrderStatus, OrderType, Side
from .base import Capabilities, ExchangeAdapter, ExchangeTimeout, Level, OrderRejected, PermissionReport, Ticker, TransientError


@dataclass
class PerpPosition:
    qty: float = 0.0
    avg: float = 0.0
    leverage: float = 1.0
    margin: float = 0.0
    liq: float | None = None


@dataclass
class _Book:
    bid: float
    ask: float
    ts: int
    bids: list[Level] = field(default_factory=list)
    asks: list[Level] = field(default_factory=list)


class PaperExchange(ExchangeAdapter):
    caps = Capabilities(name="paper", spot=True, perpetual=True, order_types=frozenset({"market", "limit", "stop-loss", "take-profit"}),
                        conditional_orders=True, attached_close=True, reduce_only=True, post_only=True, private_api=True, simulated=True,
                        client_order_ref="userref", notes="SIMULATION - fills are fictitious")

    def __init__(self, instruments: list[Instrument], cash: float = 300.0, quote: str = "EUR", seed: int = 1, spread_bps: float = 6.0,
                 slippage_bps: float = 4.0, stop_slippage_bps: float = 12.0, impact_coeff: float = 10.0, participation: float = 0.10,
                 maintenance_margin: float = 0.005, fee_override: tuple[float, float] | None = None):
        self.inst = {i.symbol: i for i in instruments}
        self.quote = quote
        self.bal: dict[str, float] = {quote: cash}
        self.perp: dict[str, PerpPosition] = {}
        self.orders: dict[str, Order] = {}
        self._fills: list[Fill] = []
        self._ids = itertools.count(1)
        self._tids = itertools.count(1)
        self.now_ms = int(time.time() * 1000)
        self.books: dict[str, _Book] = {}
        self.spread_bps, self.slip_bps, self.stop_slip_bps = spread_bps, slippage_bps, stop_slippage_bps
        self.impact_coeff, self.participation, self.mmr = impact_coeff, participation, maintenance_margin
        self.fee_override = fee_override
        self.rng = np.random.default_rng(seed)
        self.faults: dict[str, Any] = {"timeout_before_accept": 0, "timeout_after_accept": 0, "reject_next": None, "partial_ratio": None,
                                       "disconnect": False, "read_timeout": 0}
        self._cand_vol: dict[str, float] = {}
        self.realized_pnl = 0.0
        self.fees_total = 0.0
        self.funding_total = 0.0
        self.liquidations = 0

    # ------------------------------------------------------------------ simulation drivers
    def set_time(self, ts_ms: int) -> None:
        self.now_ms = int(ts_ms)

    def set_quote(self, symbol: str, bid: float, ask: float, ts: int | None = None, bids: list[Level] | None = None, asks: list[Level] | None = None) -> None:
        self.books[symbol] = _Book(bid, ask, ts or self.now_ms, bids or [], asks or [])

    def _quote_from_price(self, symbol: str, px: float) -> None:
        half = px * self.spread_bps / 2e4
        self.set_quote(symbol, px - half, px + half)

    def fee_rates(self, symbol: str) -> tuple[float, float]:
        if self.fee_override:
            return self.fee_override
        i = self.inst[symbol]
        return i.maker_fee, i.taker_fee

    def mark(self, symbol: str) -> float | None:
        b = self.books.get(symbol)
        return (b.bid + b.ask) / 2 if b else None

    def feed_candle(self, symbol: str, open_ms: int, o: float, h: float, l: float, c: float, v: float, tf_ms: int = 60_000) -> list[Fill]:
        """Replay one CLOSED candle: advance the clock to its close, match resting orders against its range, refresh the quote."""
        self.now_ms = open_ms + tf_ms
        self._cand_vol[symbol] = v
        fills: list[Fill] = []
        for oid in [k for k, od in self.orders.items() if od.symbol == symbol and not od.status.terminal and od.created_ts <= open_ms]:
            od = self.orders.get(oid)
            if od is None or od.status.terminal:
                continue
            fills += self._match_candle(od, o, h, l, c, v)
        self._quote_from_price(symbol, c)
        fills += self._check_liquidation(symbol, l, h)
        return fills

    # ------------------------------------------------------------------ matching
    def _remaining_cap(self, od: Order, v: float, px: float) -> float:
        cap = self.participation * v
        return min(od.remaining, cap) if v > 0 else od.remaining

    def _match_candle(self, od: Order, o: float, h: float, l: float, c: float, v: float) -> list[Fill]:
        fills: list[Fill] = []
        if od.type is OrderType.LIMIT:
            hit = (od.side is Side.BUY and l < od.price) or (od.side is Side.SELL and h > od.price)
            if hit:
                q = self._remaining_cap(od, v, od.price)
                if self.faults["partial_ratio"]:
                    q = min(q, od.remaining * self.faults["partial_ratio"])
                    self.faults["partial_ratio"] = None
                f = self._execute(od, q, od.price, "maker")
                fills += f
        elif od.type in (OrderType.STOP_LOSS, OrderType.TAKE_PROFIT):
            sell = od.side is Side.SELL
            is_stop = od.type is OrderType.STOP_LOSS
            trig = od.stop_price
            if (sell and is_stop and l <= trig) or ((not sell) and is_stop and h >= trig):
                gap = min(o, trig) if sell else max(o, trig)           # gapped through the stop: the open is what you get
                slip = self.stop_slip_bps / 1e4
                px = gap * (1 - slip) if sell else gap * (1 + slip)
                fills += self._execute(od, od.remaining, px, "taker")
            elif ((not is_stop) and sell and h >= trig) or ((not is_stop) and (not sell) and l <= trig):
                fills += self._execute(od, od.remaining, trig, "taker")
        for fl in list(fills):                                           # attached stops evaluate against the SAME candle (pessimistic)
            parent = self.orders.get(fl.order_id)
            if parent and parent.attached_stop is not None:
                fills += self._sync_attached_stop(parent, same_candle=(o, h, l, c, v))
        return fills

    def _sync_attached_stop(self, parent: Order, same_candle: tuple | None = None) -> list[Fill]:
        """Create/grow the protective stop for what the parent has filled so far."""
        sid = f"S-{parent.exchange_id}"
        stop = self.orders.get(sid)
        side = Side.SELL if parent.side is Side.BUY else Side.BUY
        qty = parent.filled_qty
        fills: list[Fill] = []
        if stop is None or stop.status.terminal:
            if stop is not None and stop.status.terminal:
                return fills
            stop = Order(client_id=f"{parent.client_id}-stop", symbol=parent.symbol, side=side, type=OrderType.STOP_LOSS, qty=qty,
                         stop_price=parent.attached_stop, status=OrderStatus.OPEN, exchange_id=sid, created_ts=self.now_ms, updated_ts=self.now_ms,
                         strategy_id=parent.strategy_id, purpose="stop", parent_id=parent.client_id, reduce_only=True)
            self.orders[sid] = stop
        else:
            stop.qty = qty
        if same_candle:
            fills += self._match_candle_stop_only(stop, *same_candle)
        return fills

    def _match_candle_stop_only(self, stop: Order, o: float, h: float, l: float, c: float, v: float) -> list[Fill]:
        sell = stop.side is Side.SELL
        if (sell and l <= stop.stop_price) or ((not sell) and h >= stop.stop_price):
            slip = self.stop_slip_bps / 1e4
            px = stop.stop_price * (1 - slip) if sell else stop.stop_price * (1 + slip)
            return self._execute(stop, stop.remaining, px, "taker")
        return []

    # ------------------------------------------------------------------ accounting
    def _reserved(self, asset: str) -> float:
        tot = 0.0
        for od in self.orders.values():
            if od.status.terminal:
                continue
            inst = self.inst[od.symbol]
            if inst.market_type is not MarketType.SPOT:
                continue
            if od.side is Side.SELL and inst.base == asset:
                tot += od.remaining
            elif od.side is Side.BUY and inst.quote == asset:
                px = od.price or od.stop_price or (self.mark(od.symbol) or 0)
                tot += od.remaining * px * (1 + self.fee_rates(od.symbol)[1])
        return tot

    def available(self, asset: str) -> float:
        free = self.bal.get(asset, 0.0) - self._reserved(asset)
        if asset == self.quote:
            free -= sum(p.margin for p in self.perp.values())
        return free

    def _execute(self, od: Order, qty: float, price: float, liq: str) -> list[Fill]:
        qty = min(qty, od.remaining)
        if qty <= 1e-15:
            return []
        inst = self.inst[od.symbol]
        maker, taker = self.fee_rates(od.symbol)
        fee = qty * price * (maker if liq == "maker" else taker)
        if inst.market_type is MarketType.SPOT:
            if od.side is Side.BUY:
                cost = qty * price + fee
                if self.bal.get(inst.quote, 0.0) < cost - 1e-9:
                    od.status, od.error = OrderStatus.REJECTED, "insufficient funds at fill"
                    return []
                self.bal[inst.quote] -= cost
                self.bal[inst.base] = self.bal.get(inst.base, 0.0) + qty
            else:
                if self.bal.get(inst.base, 0.0) < qty - 1e-12:
                    od.status, od.error = OrderStatus.REJECTED, "insufficient base at fill"
                    return []
                self.bal[inst.base] -= qty
                self.bal[inst.quote] = self.bal.get(inst.quote, 0.0) + qty * price - fee
        else:
            if not self._apply_perp(inst, od, qty, price, fee):
                return []
        self.fees_total += fee
        od.avg_price = (od.avg_price * od.filled_qty + price * qty) / (od.filled_qty + qty) if od.filled_qty + qty else price
        od.filled_qty += qty
        od.fee += fee
        od.updated_ts = self.now_ms
        od.status = OrderStatus.FILLED if od.remaining <= 1e-12 else OrderStatus.PARTIALLY_FILLED
        fl = Fill(od.exchange_id or "", od.symbol, od.side, qty, price, fee, self.now_ms, liq, f"T{next(self._tids)}")
        self._fills.append(fl)
        out = [fl]
        # a filled protective stop / exit cancels the sibling stop-or-target orders on that symbol (no orphan stops)
        if od.purpose in ("stop", "exit", "take_profit") and not self._position_qty(od.symbol):
            for other in self.orders.values():
                if other is not od and other.symbol == od.symbol and not other.status.terminal and other.purpose in ("stop", "take_profit"):
                    other.status, other.updated_ts = OrderStatus.CANCELED, self.now_ms
        return out

    def _position_qty(self, symbol: str) -> float:
        inst = self.inst[symbol]
        if inst.market_type is MarketType.SPOT:
            return self.bal.get(inst.base, 0.0) if self.bal.get(inst.base, 0.0) * (self.mark(symbol) or 1) > 1e-6 else 0.0
        return self.perp.get(symbol, PerpPosition()).qty

    def _apply_perp(self, inst: Instrument, od: Order, qty: float, price: float, fee: float) -> bool:
        """Linear perpetual accounting. Margin is *locked* (not removed from cash); equity = cash + unrealised PnL."""
        p = self.perp.setdefault(inst.symbol, PerpPosition())
        signed = qty if od.side is Side.BUY else -qty
        lev = max(od.leverage, 1.0)
        if p.qty == 0 or np.sign(p.qty) == np.sign(signed):
            add_margin = dm.initial_margin(qty, price, lev)
            if self.available(inst.quote) < add_margin + fee - 1e-9:
                od.status, od.error = OrderStatus.REJECTED, "insufficient margin"
                return False
            newq = p.qty + signed
            p.avg = (p.avg * abs(p.qty) + price * qty) / abs(newq)
            p.margin += add_margin
            p.qty, p.leverage = newq, lev
        else:
            if od.reduce_only and qty > abs(p.qty) + 1e-12:
                qty = abs(p.qty)
            close_q = min(qty, abs(p.qty))
            realized = dm.pnl(np.sign(p.qty) * close_q, p.avg, price)
            p.margin -= p.margin * close_q / abs(p.qty)
            self.bal[inst.quote] = self.bal.get(inst.quote, 0.0) + realized
            self.realized_pnl += realized
            left = abs(p.qty) - close_q
            if qty > close_q + 1e-15:                                    # flip: the remainder opens the opposite side
                rem = qty - close_q
                p.qty, p.avg, p.margin, p.leverage = float(np.sign(signed) * rem), price, dm.initial_margin(rem, price, lev), lev
            elif left < 1e-12:
                p.qty, p.avg, p.margin = 0.0, 0.0, 0.0
            else:
                p.qty = float(np.sign(p.qty) * left)
        self.bal[inst.quote] = self.bal.get(inst.quote, 0.0) - fee
        p.liq = dm.liquidation_price(1 if p.qty > 0 else -1, p.avg, p.leverage, self.mmr, self.fee_rates(inst.symbol)[1]) if p.qty else None
        return True

    def _check_liquidation(self, symbol: str, low: float, high: float) -> list[Fill]:
        p = self.perp.get(symbol)
        if not p or p.qty == 0 or p.liq is None:
            return []
        if (p.qty > 0 and low <= p.liq) or (p.qty < 0 and high >= p.liq):
            od = Order(f"LIQ-{next(self._ids)}", symbol, Side.SELL if p.qty > 0 else Side.BUY, OrderType.MARKET, abs(p.qty), status=OrderStatus.OPEN,
                       exchange_id=f"LIQ{next(self._ids)}", created_ts=self.now_ms, purpose="liquidation", leverage=p.leverage, reduce_only=True)
            self.orders[od.exchange_id] = od
            fills = self._execute(od, od.qty, p.liq, "taker")
            self.liquidations += 1
            return fills
        return []

    def apply_funding(self, symbol: str, rate: float) -> float:
        p = self.perp.get(symbol)
        if not p or p.qty == 0:
            return 0.0
        mk = self.mark(symbol) or p.avg
        pay = dm.funding_payment(p.qty, mk, rate)
        self.bal[self.quote] = self.bal.get(self.quote, 0.0) + pay
        self.funding_total += pay
        return pay

    # ------------------------------------------------------------------ valuation / persistence
    def equity(self, marks: dict[str, float] | None = None) -> float:
        """cash + spot holdings at mark + unrealised perp PnL (margin stays inside cash)."""
        eq = self.bal.get(self.quote, 0.0)
        for sym, i in self.inst.items():
            mk = (marks or {}).get(sym) or self.mark(sym)
            if not mk:
                continue
            if i.market_type is MarketType.SPOT:
                eq += self.bal.get(i.base, 0.0) * mk
            else:
                p = self.perp.get(sym)
                if p and p.qty:
                    eq += dm.pnl(p.qty, p.avg, mk)
        return eq

    def to_state(self) -> dict[str, Any]:
        return {"bal": self.bal, "perp": {k: vars(v) for k, v in self.perp.items()}, "orders": {k: _order_dict(o) for k, o in self.orders.items()},
                "ids": next(self._ids) - 1, "tids": next(self._tids) - 1, "realized": self.realized_pnl, "fees": self.fees_total,
                "funding": self.funding_total, "fills": [vars(f) | {"side": f.side.value} for f in self._fills[-500:]]}

    def load_state(self, s: dict[str, Any]) -> None:
        self.bal = dict(s["bal"])
        self.perp = {k: PerpPosition(**v) for k, v in s.get("perp", {}).items()}
        self.orders = {k: _order_from(d) for k, d in s["orders"].items()}
        self._ids, self._tids = itertools.count(s["ids"] + 1), itertools.count(s["tids"] + 1)
        self.realized_pnl, self.fees_total, self.funding_total = s["realized"], s["fees"], s.get("funding", 0.0)
        self._fills = [Fill(**(f | {"side": Side(f["side"])})) for f in s.get("fills", [])]

    # ------------------------------------------------------------------ ExchangeAdapter: public
    def _read_guard(self) -> None:
        if self.faults["disconnect"]:
            raise TransientError("paper: disconnected")
        if self.faults["read_timeout"] > 0:
            self.faults["read_timeout"] -= 1
            raise ExchangeTimeout("paper: read timeout")

    async def server_time_ms(self) -> int:
        self._read_guard()
        return self.now_ms

    async def instruments(self) -> list[Instrument]:
        return list(self.inst.values())

    async def tickers(self, symbols: list[str] | None = None) -> dict[str, Ticker]:
        self._read_guard()
        out = {}
        for s, b in self.books.items():
            if symbols is None or s in symbols:
                out[s] = Ticker(s, b.bid, b.ask, (b.bid + b.ask) / 2, 0.0, b.ts)
        return out

    async def candles(self, symbol: str, tf: str, since_ms: int | None = None, limit: int | None = None) -> pd.DataFrame:
        raise NotImplementedError("PaperExchange has no market data of its own: the data layer feeds it")

    async def order_book(self, symbol: str, depth: int = 25) -> tuple[list[Level], list[Level], int]:
        self._read_guard()
        b = self.books[symbol]
        return b.bids[:depth] or [(b.bid, 1e9)], b.asks[:depth] or [(b.ask, 1e9)], b.ts

    async def recent_trades(self, symbol: str, since_ms: int | None = None) -> list[tuple[int, float, float, str]]:
        return []

    # ------------------------------------------------------------------ ExchangeAdapter: private
    async def balances(self) -> dict[str, float]:
        self._read_guard()
        return {k: v for k, v in self.bal.items() if abs(v) > 1e-12}

    async def open_orders(self) -> list[Order]:
        self._read_guard()
        return [copy.copy(o) for o in self.orders.values() if not o.status.terminal]

    async def closed_orders(self, since_ms: int | None = None) -> list[Order]:
        self._read_guard()
        return [copy.copy(o) for o in self.orders.values() if o.status.terminal and (since_ms is None or o.updated_ts >= since_ms)]

    async def find_order(self, order: Order) -> Order | None:
        self._read_guard()
        for o in self.orders.values():
            if (order.exchange_id and o.exchange_id == order.exchange_id) or (order.userref is not None and o.userref == order.userref):
                return copy.copy(o)
        return None

    async def my_trades(self, since_ms: int | None = None) -> list[Fill]:
        self._read_guard()
        return [f for f in self._fills if since_ms is None or f.ts >= since_ms]

    def positions_perp(self) -> dict[str, PerpPosition]:
        return {k: v for k, v in self.perp.items() if v.qty}

    async def perp_positions(self) -> dict[str, dict[str, float]]:
        self._read_guard()
        return {k: {"qty": v.qty, "avg": v.avg, "leverage": v.leverage, "margin": v.margin, "liq": v.liq} for k, v in self.perp.items() if v.qty}

    async def check_permissions(self) -> PermissionReport:
        return PermissionReport(ok_read=True, can_trade=True, can_withdraw=False, details=["SIMULATION: no real account"])

    async def fee_schedule(self, symbols: list[str]) -> dict[str, tuple[float, float]]:
        return {s: self.fee_rates(s) for s in symbols if s in self.inst}

    def _validate(self, order: Order, inst: Instrument) -> None:
        if inst.status not in ("online", "post_only"):
            raise OrderRejected(f"EOrder:Trading unavailable ({inst.status})", "EOrder:Trading unavailable")
        if inst.status == "post_only" and not order.post_only:
            raise OrderRejected("EOrder:Post only order required", "EOrder:Post only")
        if order.qty <= 0 or abs(inst.floor_qty(order.qty) - order.qty) > max(inst.lot_step, 1e-12) * 1e-6:
            raise OrderRejected("EOrder:Invalid volume (precision)")
        for px in (order.price, order.stop_price):
            if px is not None and inst.tick_size > 0 and abs(inst.round_price(px) - px) > inst.tick_size * 1e-6:
                raise OrderRejected("EOrder:Invalid price (precision)")
        if order.qty + 1e-12 < inst.min_qty:
            raise OrderRejected("EOrder:Order minimum not met", "EOrder:Order minimum not met")
        ref = order.price or order.stop_price or (self.mark(order.symbol) or 0)
        if ref and order.qty * ref < inst.min_notional - 1e-9:
            raise OrderRejected("EOrder:Order minimum not met (cost)", "EOrder:Order minimum not met")
        if order.userref is None:
            raise OrderRejected("userref is mandatory (idempotency reference)")
        if order.type is OrderType.LIMIT and order.price is None:
            raise OrderRejected("EOrder:Invalid price")
        if order.type in (OrderType.STOP_LOSS, OrderType.TAKE_PROFIT) and order.stop_price is None:
            raise OrderRejected("EOrder:Invalid price")

    async def place_order(self, order: Order, instrument: Instrument, validate_only: bool = False) -> Order:
        if self.faults["disconnect"]:
            raise TransientError("paper: disconnected")
        if self.faults["timeout_before_accept"] > 0:
            self.faults["timeout_before_accept"] -= 1
            raise ExchangeTimeout("paper: timeout before the order reached the venue")
        if self.faults["reject_next"]:
            msg, self.faults["reject_next"] = self.faults["reject_next"], None
            raise OrderRejected(msg, msg)
        inst = self.inst[order.symbol]
        self._validate(order, inst)
        b = self.books.get(order.symbol)
        if b is None:
            raise OrderRejected("EService:Market in cancel only mode (no quote)")
        # funds check at acceptance (spot)
        if inst.market_type is MarketType.SPOT:
            if order.side is Side.BUY:
                px = order.price or b.ask
                need = order.qty * px * (1 + self.fee_rates(order.symbol)[1])
                if self.available(inst.quote) < need - 1e-9:
                    raise OrderRejected("EOrder:Insufficient funds", "EOrder:Insufficient funds")
            elif self.available(inst.base) < order.qty - 1e-12:
                raise OrderRejected("EOrder:Insufficient funds", "EOrder:Insufficient funds")
        else:
            lev = min(order.leverage, inst.max_leverage if inst.max_leverage else 1.0)
            if order.leverage > 1.0 and lev < order.leverage:
                raise OrderRejected("EOrder:Leverage exceeds instrument limit")
        if order.post_only and order.type is OrderType.LIMIT and ((order.side is Side.BUY and order.price >= b.ask) or (order.side is Side.SELL and order.price <= b.bid)):
            raise OrderRejected("EOrder:Post only order", "EOrder:Post only order")
        if validate_only:
            return order
        o = copy.copy(order)
        o.exchange_id = f"P{next(self._ids):06d}"
        o.created_ts = o.updated_ts = self.now_ms
        o.status = OrderStatus.OPEN
        self.orders[o.exchange_id] = o
        # marketable orders execute immediately
        if o.type is OrderType.MARKET or (o.type is OrderType.LIMIT and ((o.side is Side.BUY and o.price >= b.ask) or (o.side is Side.SELL and o.price <= b.bid))):
            self._fill_marketable(o, b)
        if o.status is OrderStatus.OPEN and o.type is OrderType.MARKET:
            o.status = OrderStatus.CANCELED                           # nothing could be filled
        if self.faults["timeout_after_accept"] > 0:
            self.faults["timeout_after_accept"] -= 1
            raise ExchangeTimeout("paper: ack lost - the order IS on the venue")
        order.exchange_id, order.status = o.exchange_id, o.status
        order.filled_qty, order.avg_price, order.fee = o.filled_qty, o.avg_price, o.fee
        return order

    def _fill_marketable(self, o: Order, b: _Book) -> None:
        levels = b.asks if o.side is Side.BUY else b.bids
        q = o.qty
        if self.faults["partial_ratio"]:
            q = o.qty * self.faults["partial_ratio"]
            self.faults["partial_ratio"] = None
        if levels:
            avg, got = walk_book(levels, q)
            if got <= 0:
                return
            slip = self.slip_bps / 1e4 * 0.5
            px = avg * (1 + slip) if o.side is Side.BUY else avg * (1 - slip)
            q = min(q, got)
        else:
            vol = self._cand_vol.get(o.symbol, 0.0)
            ref = b.ask if o.side is Side.BUY else b.bid
            impact = 0.0
            if vol > 0:
                impact = min(50.0, self.impact_coeff * (q * ref) / max(0.05 * vol * ref, 1e-9))
            slip = (self.slip_bps + impact) / 1e4
            px = ref * (1 + slip) if o.side is Side.BUY else ref * (1 - slip)
        if o.type is OrderType.LIMIT:
            px = min(px, o.price) if o.side is Side.BUY else max(px, o.price)
        fills = self._execute(o, q, px, "taker")
        if o.attached_stop is not None and fills:
            self._sync_attached_stop(o)
        if o.type is OrderType.MARKET and o.remaining > 1e-12 and o.status is OrderStatus.PARTIALLY_FILLED:
            o.status = OrderStatus.CANCELED                           # IOC semantics for market orders

    async def cancel_order(self, order: Order) -> bool:
        if self.faults["disconnect"]:
            raise TransientError("paper: disconnected")
        for o in self.orders.values():
            if (order.exchange_id and o.exchange_id == order.exchange_id) or (order.userref is not None and o.userref == order.userref):
                if o.status.terminal:
                    return False
                o.status, o.updated_ts = (OrderStatus.CANCELED, self.now_ms)
                return True
        return False

    async def cancel_all(self, symbol: str | None = None) -> int:
        n = 0
        for o in self.orders.values():
            if not o.status.terminal and (symbol is None or o.symbol == symbol):
                o.status, o.updated_ts = OrderStatus.CANCELED, self.now_ms
                n += 1
        return n


def _order_dict(o: Order) -> dict[str, Any]:
    d = dict(vars(o))
    d["side"], d["type"], d["status"] = o.side.value, o.type.value, o.status.value
    return d


def _order_from(d: dict[str, Any]) -> Order:
    d = dict(d)
    d["side"], d["type"], d["status"] = Side(d["side"]), OrderType(d["type"]), OrderStatus(d["status"])
    return Order(**d)
