"""Execution Engine: the only component (besides the adapter itself) that sends orders.

Invariants (each one is covered by tests/test_execution.py):
  * WRITE-AHEAD: an order row exists in the database (status NEW) before anything goes on the wire; userref comes from a persisted
    counter, so a crash can never lead to a second order with the same reference.
  * NEVER RESEND AFTER AN AMBIGUOUS FAILURE. A timeout / transport error / 5xx on a write leaves the order UNKNOWN. UNKNOWN orders are
    resolved by QUERYING the exchange (by userref); only when the venue has twice denied knowing the order, after a grace period, is
    it written off. The engine never re-submits by itself: a later decision gets a fresh userref.
  * NOTHING IS FILLED UNTIL THE EXCHANGE SAYS SO: positions come from fills reported by the venue (idempotent per trade id).
  * EVERY MANAGED POSITION HAS A PROTECTIVE STOP ON THE VENUE, or it is closed. A stop is only ever tightened (validated by the Risk
    Engine) and a replacement that fails is rolled back to the previous stop.
  * Exits and stops are never blocked by HALT / the kill switch; entries are, and so is anything while the live gate is closed.
  * The state is reconciled with the exchange (balances, orders, positions); when it cannot be determined the account is UNCERTAIN
    and entries stay blocked.

The engine never decides anything: it executes what the Decision Engine proposed and the Risk Engine sized.
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any, Callable, Mapping

import numpy as np

from ..config import RiskLimits, RuntimeConfig
from ..data.db import Database
from ..exchanges.base import AuthError, ExchangeAdapter, ExchangeError, OrderRejected, RateLimited
from ..portfolio import ClosedTrade, ExchangeState, Portfolio, ReconcileReport
from ..risk.engine import OrderIntent, RiskEngine, RiskVerdict
from ..risk.killswitch import KillSwitch
from ..types import Fill, Instrument, MarketType, Mode, Order, OrderStatus, OrderType, Position, Signal, Side
from .quality import ExecutionLog, chased_too_far, plan_entry, pre_trade, tca

ACTIVE = (OrderStatus.NEW, OrderStatus.SUBMITTING, OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED, OrderStatus.UNKNOWN)
AMBIGUOUS = (OrderStatus.NEW, OrderStatus.SUBMITTING, OrderStatus.UNKNOWN)
STOP_TYPES = (OrderType.STOP_LOSS, OrderType.STOP_LOSS_LIMIT)
TP_TYPES = (OrderType.TAKE_PROFIT, OrderType.TAKE_PROFIT_LIMIT)


@dataclass
class ExecResult:
    ok: bool
    status: str
    reason: str = ""
    order: Order | None = None
    closed: list[ClosedTrade] = field(default_factory=list)


@dataclass
class TickReport:
    ts: int
    settled: bool
    certain: bool
    closed: list[ClosedTrade] = field(default_factory=list)
    actions: list[str] = field(default_factory=list)
    reconcile: ReconcileReport | None = None


class ExecutionEngine:
    def __init__(self, adapter: ExchangeAdapter, db: Database, portfolio: Portfolio, risk: RiskEngine, kill: KillSwitch | None,
                 instruments: Mapping[str, Instrument], *, mode: Mode = Mode.PAPER, runtime: RuntimeConfig | None = None,
                 clock: Callable[[], int] | None = None, live_gate: Callable[[], tuple[bool, str]] | None = None,
                 unknown_grace_s: float = 60.0, gap_grace_s: float = 90.0, max_book_age_s: float = 15.0):
        self.adapter, self.db, self.pf, self.risk, self.kill = adapter, db, portfolio, risk, kill
        self.inst: dict[str, Instrument] = dict(instruments)
        self.mode, self.rt = mode, runtime or RuntimeConfig()
        self.limits: RiskLimits = risk.limits
        self.clock = clock or (lambda: int(time.time() * 1000))
        self.gate = live_gate
        self.unknown_grace_s, self.gap_grace_s, self.max_book_age_s = unknown_grace_s, gap_grace_s, max_book_age_s
        self.log = ExecutionLog(db)
        self.pf.set_instruments(self.inst)
        self.on_closed: list[Callable[[ClosedTrade], None]] = []
        self.fees: dict[str, tuple[float, float]] = {}
        self._meta: dict[str, dict[str, Any]] = db.kv_get("order_meta", {}) or {}
        self._protect_fail: dict[str, int] = {}
        self._last_reconcile = 0
        self._open_cache: list[Order] = []

    # ================================================================== persistence
    def now(self) -> int:
        return int(self.clock())

    def _save(self, o: Order) -> None:
        o.updated_ts = self.now()
        self.db.execute(
            "INSERT INTO orders(client_id,userref,symbol,side,type,qty,price,stop_price,status,exchange_id,filled_qty,avg_price,fee,created_ts,updated_ts,strategy,purpose,parent_id,"
            "attached_stop,error,mode,reduce_only,post_only) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(client_id) DO UPDATE SET "
            "qty=excluded.qty, price=excluded.price, stop_price=excluded.stop_price, status=excluded.status, exchange_id=excluded.exchange_id, filled_qty=excluded.filled_qty, "
            "avg_price=excluded.avg_price, fee=excluded.fee, updated_ts=excluded.updated_ts, error=excluded.error",
            (o.client_id, o.userref, o.symbol, o.side.value, o.type.value, o.qty, o.price, o.stop_price, o.status.value, o.exchange_id, o.filled_qty, o.avg_price, o.fee,
             o.created_ts, o.updated_ts, o.strategy_id, o.purpose, o.parent_id, o.attached_stop, o.error, self.mode.value, int(o.reduce_only), int(o.post_only)))

    @staticmethod
    def _from_row(r: dict[str, Any]) -> Order:
        return Order(client_id=r["client_id"], symbol=r["symbol"], side=Side(r["side"]), type=OrderType(r["type"]), qty=r["qty"], price=r["price"], stop_price=r["stop_price"],
                     reduce_only=bool(r["reduce_only"]), post_only=bool(r["post_only"]), status=OrderStatus(r["status"]), exchange_id=r["exchange_id"], userref=r["userref"],
                     filled_qty=r["filled_qty"] or 0.0, avg_price=r["avg_price"] or 0.0, fee=r["fee"] or 0.0, created_ts=r["created_ts"] or 0, updated_ts=r["updated_ts"] or 0,
                     strategy_id=r["strategy"] or "", purpose=r["purpose"] or "entry", parent_id=r["parent_id"], error=r["error"], attached_stop=r["attached_stop"])

    def _active(self, symbol: str | None = None, purposes: tuple[str, ...] | None = None, statuses: tuple[OrderStatus, ...] = ACTIVE) -> list[Order]:
        q = f"SELECT * FROM orders WHERE status IN ({','.join('?' * len(statuses))})"
        p: list[Any] = [s.value for s in statuses]
        if symbol:
            q, p = q + " AND symbol=?", p + [symbol]
        if purposes:
            q, p = q + f" AND purpose IN ({','.join('?' * len(purposes))})", p + list(purposes)
        return [self._from_row(r) for r in self.db.query(q + " ORDER BY created_ts, userref", p)]

    def _by_exchange_id(self, xid: str) -> Order | None:
        r = self.db.one("SELECT * FROM orders WHERE exchange_id=?", (xid,)) if xid else None
        return self._from_row(r) if r else None

    def get_order(self, client_id: str) -> Order | None:
        r = self.db.one("SELECT * FROM orders WHERE client_id=?", (client_id,))
        return self._from_row(r) if r else None

    def _m(self, cid: str) -> dict[str, Any]:
        return self._meta.setdefault(cid, {})

    def _persist_meta(self) -> None:
        if len(self._meta) > 600:
            live = {o.client_id for o in self._active()}
            for k in sorted(self._meta, key=lambda k: self._meta[k].get("ts", 0))[: len(self._meta) - 500]:
                if k not in live:
                    self._meta.pop(k, None)
        self.db.kv_set("order_meta", self._meta)

    def _new_order(self, symbol: str, side: Side, typ: OrderType, qty: float, *, purpose: str, price: float | None = None, stop_price: float | None = None,
                   strategy_id: str = "", reduce_only: bool = False, post_only: bool = False, attached_stop: float | None = None, leverage: float = 1.0,
                   parent_id: str | None = None, **meta: Any) -> Order:
        """Write-ahead: the row (status NEW, with its permanent userref) is committed BEFORE the order is sent."""
        ref = self.db.next_counter("userref")
        now = self.now()
        o = Order(client_id=f"uqai-{self.mode.value.lower()}-{ref}", symbol=symbol, side=side, type=typ, qty=qty, price=price, stop_price=stop_price, reduce_only=reduce_only,
                  post_only=post_only, userref=ref, created_ts=now, updated_ts=now, strategy_id=strategy_id, purpose=purpose, parent_id=parent_id,
                  attached_stop=attached_stop, leverage=leverage)
        self._save(o)
        self._m(o.client_id).update({"ts": now, **meta})
        self._persist_meta()
        return o

    def _finish_closed(self, closed: list[ClosedTrade]) -> None:
        for ct in closed:
            for cb in self.on_closed:
                try:
                    cb(ct)
                except Exception as e:                                   # a faulty subscriber must never break execution
                    self.db.audit("execution", "on_closed_callback_error", {"error": repr(e)})

    # ================================================================== the single write path
    async def _send(self, o: Order) -> str:
        """Returns 'placed' | 'rejected' | 'unknown'. Ambiguous failures leave the order UNKNOWN and are never retried here."""
        inst, now = self.inst[o.symbol], self.now()
        o.status = OrderStatus.SUBMITTING
        self._save(o)                                                    # the intent to send is on disk before the bytes are
        t0 = time.monotonic()
        try:
            res = await self.adapter.place_order(o, inst)
        except OrderRejected as e:
            o.status, o.error = OrderStatus.REJECTED, f"rejected: {e}"
            self._save(o)
            self.risk.record_error(now, f"{o.symbol} {o.purpose} rejected: {e}")
            return "rejected"
        except (RateLimited, AuthError) as e:                            # refused before processing: certainly not placed
            o.status, o.error = OrderStatus.REJECTED, f"not placed: {type(e).__name__}: {e}"
            self._save(o)
            self.risk.record_error(now, f"{o.symbol} {o.purpose} not placed: {e}")
            return "rejected"
        except Exception as e:                                           # timeout / transport / 5xx / anything unexpected: the venue MAY have it
            o.status, o.error = OrderStatus.UNKNOWN, f"{type(e).__name__}: {e}"
            self._save(o)
            self._m(o.client_id).update({"unknown_since": now, "misses": 0})
            self._persist_meta()
            self.risk.record_error(now, f"{o.symbol} {o.purpose}: outcome unknown ({type(e).__name__})")
            self.db.audit("execution", "order_unknown", {"client_id": o.client_id, "userref": o.userref, "error": repr(e)})
            return "unknown"
        if res is not o:
            o.exchange_id, o.filled_qty, o.avg_price, o.fee = res.exchange_id, res.filled_qty, res.avg_price, res.fee
            o.status = res.status
        if o.status in (OrderStatus.NEW, OrderStatus.SUBMITTING):
            o.status = OrderStatus.OPEN
        self._save(o)
        self._m(o.client_id)["latency_ms"] = (time.monotonic() - t0) * 1000
        if o.status.terminal:
            self._finalize(o)
        self._persist_meta()
        self.risk.record_success()
        return "placed"

    async def _cancel_verified(self, o: Order) -> bool:
        """Cancel, then ask the exchange what became of the order (a cancel can race a fill, and its reply can be lost)."""
        try:
            await self.adapter.cancel_order(o)
        except Exception:
            pass
        try:
            cur = await self.adapter.find_order(o)
        except Exception:
            return False
        if cur is None:
            if o.exchange_id is None and o.status in AMBIGUOUS:
                return False
            o.status = OrderStatus.CANCELED
        else:
            self._merge(o, cur)
        self._save(o)
        return o.status.terminal

    def _merge(self, o: Order, x: Order) -> None:
        o.exchange_id = o.exchange_id or x.exchange_id
        o.status, o.filled_qty, o.fee = x.status, x.filled_qty, x.fee or o.fee
        o.avg_price = x.avg_price or o.avg_price
        self._save(o)
        if o.status.terminal:
            self._finalize(o)

    def _finalize(self, o: Order) -> None:
        m = self._m(o.client_id)
        if m.get("tca_done") or o.filled_qty <= 0 or o.purpose == "synthetic":
            return
        planned = m.get("planned_px") or (o.stop_price if o.purpose == "stop" else None) or o.avg_price
        self.log.record(tca(o, float(planned), float(m.get("latency_ms", 0.0)), o.purpose), self.now())
        m["tca_done"] = True
        self._persist_meta()

    # ================================================================== reading the exchange: fills, order states, children
    async def _collect_fills(self) -> tuple[list[ClosedTrade], int]:
        cursor = self.db.kv_get("fills_cursor", 0) or 0
        since = max(0, cursor - 120_000) if cursor else self.now() - 2 * 86_400_000
        fills = await self.adapter.my_trades(since)
        closed: list[ClosedTrade] = []
        applied = 0
        for f in sorted(fills, key=lambda f: (f.ts, f.trade_id)):
            o = self._by_exchange_id(f.order_id) or self._attribute_orphan(f)
            if o is None:
                continue                                                  # a trade of another origin (manual): it will show in the balances
            if self.db.one("SELECT 1 AS x FROM fills WHERE order_id=? AND trade_id LIKE 'synth-%'", (o.client_id,)):
                if not self.db.one("SELECT 1 AS x FROM fills WHERE trade_id=?", (f.trade_id,)):
                    # the ledger already holds this order's fills, booked from the venue's own order record: the late trade report is archived, not re-applied
                    self.db.execute("INSERT INTO fills(trade_id, order_id, symbol, side, qty, price, fee, ts, liquidity) VALUES (?,?,?,?,?,?,?,?,?)",
                                    (f.trade_id, f"{o.client_id}#late", f.symbol, f.side.value, f.qty, f.price, f.fee, f.ts, f.liquidity))
                    self.db.audit("execution", "late_fill_superseded", {"client_id": o.client_id, "trade_id": f.trade_id, "qty": f.qty})
                continue
            res = self.pf.apply_fill(f, o, reason=self._m(o.client_id).get("exit_code"))
            if res.applied:
                applied += 1
                closed += res.closed
                self._refresh_totals(o)
        if fills:
            self.db.kv_set("fills_cursor", max(cursor, max(f.ts for f in fills)))
        self._finish_closed(closed)
        return closed, applied

    def _attribute_orphan(self, f: Fill) -> Order | None:
        """A fill on an order we never saw (typically the protective stop the venue created for us): if it reduces one of our positions, it is ours."""
        pos = self.pf.positions.get(f.symbol)
        if pos is None or not pos.managed or np.sign(pos.qty) != -f.side.sign or f.qty > abs(pos.qty) * (1 + 1e-6):
            return None
        o = Order(client_id=f"ext-{f.order_id}", symbol=f.symbol, side=f.side, type=OrderType.STOP_LOSS, qty=f.qty, status=OrderStatus.FILLED, exchange_id=f.order_id,
                  purpose="stop", strategy_id=pos.strategy_id, filled_qty=f.qty, avg_price=f.price, fee=f.fee, created_ts=f.ts, updated_ts=f.ts, reduce_only=True)
        self._save(o)
        self.db.audit("execution", "orphan_fill_attributed", {"order": f.order_id, "symbol": f.symbol, "qty": f.qty, "price": f.price})
        return o

    def _refresh_totals(self, o: Order) -> None:
        r = self.db.one("SELECT COALESCE(SUM(qty),0) q, COALESCE(SUM(qty*price),0) n, COALESCE(SUM(fee),0) f FROM fills WHERE order_id=?", (o.client_id,))
        if r and r["q"] > o.filled_qty + 1e-15:
            o.filled_qty, o.avg_price, o.fee = r["q"], r["n"] / r["q"], r["f"]
            self._save(o)

    def _booked(self, o: Order) -> tuple[float, float]:
        r = self.db.one("SELECT COALESCE(SUM(qty),0) q, COALESCE(SUM(fee),0) f FROM fills WHERE order_id=?", (o.client_id,))
        return (r["q"], r["f"]) if r else (0.0, 0.0)

    async def _poll_orders(self) -> None:
        now = self.now()
        self._open_cache = await self.adapter.open_orders()
        by_id = {x.exchange_id: x for x in self._open_cache if x.exchange_id}
        by_ref = {x.userref: x for x in self._open_cache if x.userref is not None}
        for o in self._active(statuses=(OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED)):
            x = by_id.get(o.exchange_id) or (by_ref.get(o.userref) if o.userref is not None else None)
            if x is None:
                x = await self.adapter.find_order(o)
            if x is None:
                o.status = OrderStatus.UNKNOWN
                self._save(o)
                self._m(o.client_id).update({"unknown_since": now, "misses": 0})
                continue
            self._merge(o, x)
        self._persist_meta()

    async def _adopt_children(self) -> None:
        """Orders the venue created on our behalf (the stop attached to an entry) become ours; anything else stays foreign and untouched."""
        for x in self._open_cache:
            if self._by_exchange_id(x.exchange_id or "") is not None:
                continue
            pos = self.pf.positions.get(x.symbol)
            parent = self.get_order(x.parent_id) if x.parent_id else None
            mine = parent is not None or (pos is not None and pos.managed and x.type in STOP_TYPES + TP_TYPES and np.sign(pos.qty) == -x.side.sign)
            if not mine:
                continue
            x.client_id = x.client_id if not self.get_order(x.client_id) else f"ext-{x.exchange_id}"
            x.purpose = "take_profit" if x.type in TP_TYPES else "stop"
            x.strategy_id = x.strategy_id or (pos.strategy_id if pos else (parent.strategy_id if parent else ""))
            x.reduce_only = True
            self._save(x)
            self.db.audit("execution", "child_order_adopted", {"client_id": x.client_id, "exchange_id": x.exchange_id, "type": x.type.value, "stop": x.stop_price})

    def _check_gaps(self) -> list[str]:
        """The venue says an order filled X, our fills table holds less: wait for the trade feed; after a grace period book the venue's own
        order summary as a (flagged) synthetic fill. Never invent: the quantity, average price and fee come from the exchange's order record."""
        notes, now = [], self.now()
        notes_now = now
        for r in self.db.query("SELECT * FROM orders WHERE filled_qty > 0 AND updated_ts >= ?", (notes_now - 3 * 86_400_000,)):
            o = self._from_row(r)
            q, fee = self._booked(o)
            inst = self.inst.get(o.symbol)
            tol = max((inst.lot_step if inst else 1e-8) * 2, o.filled_qty * 1e-6)
            m = self._m(o.client_id)
            if o.filled_qty - q <= tol:
                if m.pop("gap_since", None) is not None:
                    self._persist_meta()
                continue
            since = m.setdefault("gap_since", now)
            if now - since >= self.gap_grace_s * 1000 and o.exchange_id:
                gap_qty = o.filled_qty - q
                f = Fill(o.exchange_id, o.symbol, o.side, gap_qty, o.avg_price, max(0.0, o.fee - fee), now, "taker", f"synth-{o.client_id}-{o.filled_qty:.10f}")
                res = self.pf.apply_fill(f, o, reason=m.get("exit_code"))
                self.db.audit("execution", "synthetic_fill", {"client_id": o.client_id, "qty": gap_qty, "price": o.avg_price, "applied": res.applied})
                self._finish_closed(res.closed)
                m.pop("gap_since", None)
                notes.append(f"{o.client_id}: {gap_qty:g} booked from the exchange's order record after {self.gap_grace_s:.0f}s without a trade report")
            else:
                notes.append(f"{o.client_id}: waiting for the trade report of {o.filled_qty - q:g}")
        self._persist_meta()
        return notes

    # ================================================================== unknown outcomes
    async def _resolve_unknown(self) -> list[str]:
        notes, now = [], self.now()
        for o in self._active(statuses=AMBIGUOUS):
            m = self._m(o.client_id)
            m.setdefault("unknown_since", o.updated_ts or now)
            try:
                found = await self.adapter.find_order(o)
            except Exception as e:
                notes.append(f"{o.client_id}: venue not reachable to resolve it ({type(e).__name__}); entries stay blocked")
                continue
            if found is not None:
                self._merge(o, found)
                if o.status in AMBIGUOUS:
                    o.status = OrderStatus.OPEN
                    self._save(o)
                notes.append(f"{o.client_id}: resolved by query - it IS on the exchange ({o.status.value}); nothing was resent")
                continue
            m["misses"] = m.get("misses", 0) + 1
            if now - m["unknown_since"] >= self.unknown_grace_s * 1000 and m["misses"] >= 2:
                o.status, o.error = OrderStatus.REJECTED, "not found on the exchange after the grace period: it never reached the venue"
                self._save(o)
                self.db.audit("execution", "unknown_written_off", {"client_id": o.client_id, "userref": o.userref, "misses": m["misses"]})
                notes.append(f"{o.client_id}: denied by the venue {m['misses']} times over {self.unknown_grace_s:.0f}s: written off (a new decision would get a new reference)")
            else:
                notes.append(f"{o.client_id}: not found yet ({m['misses']}); waiting")
        self._persist_meta()
        return notes

    # ================================================================== state
    def unsettled_reasons(self) -> list[str]:
        r = [f"{o.client_id} {o.purpose} is {o.status.value}" for o in self._active(statuses=AMBIGUOUS)]
        r += [f"{cid}: fills missing" for cid, m in self._meta.items() if "gap_since" in m]
        return r

    @property
    def settled(self) -> bool:
        return not self.unsettled_reasons()

    def pending_entries(self) -> int:
        return len(self._active(purposes=("entry",)))

    def _kill_state(self):
        return self.kill.state() if self.kill is not None else None

    async def reconcile(self) -> ReconcileReport:
        """collect -> read the venue -> collect again. A fill that lands between the two collections means the balances we read may be
        older than the ledger: that round adopts nothing (settled=False) and the next one decides."""
        now = self.now()
        try:
            await self._collect_fills()
            await self._poll_orders()
            await self._adopt_children()
            await self._collect_fills()
            balances = await self.adapter.balances()
            open_orders = await self.adapter.open_orders()
            perps = await self.adapter.perp_positions()
            tick = await self.adapter.tickers(None)
            _, late = await self._collect_fills()
        except Exception as e:
            reason = f"reconciliation failed: {type(e).__name__}: {e}"
            self.pf.mark_uncertain(reason)
            self.db.audit("execution", "reconcile_failed", {"error": repr(e)})
            return ReconcileReport(now, False, reason)
        self._check_gaps()
        marks = {s: t.mid for s, t in tick.items() if t.bid > 0 and t.ask > 0}
        known = {o["client_id"] for o in self.db.query("SELECT client_id FROM orders")} | {str(o["userref"]) for o in self.db.query("SELECT userref FROM orders WHERE userref IS NOT NULL")} \
            | {o["exchange_id"] for o in self.db.query("SELECT exchange_id FROM orders WHERE exchange_id IS NOT NULL")}
        rep = self.pf.sync(ExchangeState(now, balances, open_orders, perps), marks, self.inst, settled=self.settled and late == 0, known_client_ids=known)
        self._last_reconcile = now
        return rep

    # ================================================================== entries
    async def submit_entry(self, intent: OrderIntent, verdict: RiskVerdict, sig: Signal | None = None, zone: tuple[float, float] | None = None) -> ExecResult:
        sym, now = intent.symbol, self.now()

        def refuse(why: str) -> ExecResult:
            self.db.audit("execution", "entry_refused", {"symbol": sym, "reason": why})
            return ExecResult(False, "REFUSED", why)

        inst = self.inst.get(sym)
        if inst is None:
            return refuse("unknown instrument")
        if not verdict.approved or verdict.qty <= 0:
            return refuse("the Risk Engine did not approve this order")
        if self.kill is not None and self.kill.active:
            return refuse("kill switch active")
        if self.risk.latch is not None:
            return refuse(f"risk HALT: {self.risk.latch['reason']}")
        if not self.risk.limits_intact():
            return refuse("risk limits changed at runtime")
        if self.gate is not None:
            ok, why = self.gate()
            if not ok:
                return refuse(f"live trading not authorised: {why}")
        acct = self.pf.account(now)
        if not acct.certain:
            return refuse(f"account state uncertain: {acct.certain_reason}")
        if self._active(statuses=AMBIGUOUS):
            return refuse("an order of unknown state exists: resolving it first")
        if sym in self.pf.positions:
            return refuse("already positioned on this symbol: no pyramiding")
        if self._active(sym, ("entry",)):
            return refuse("an entry order is already pending on this symbol")
        side = Side.BUY if intent.direction > 0 else Side.SELL
        try:
            bids, asks, bts = await self.adapter.order_book(sym, 25)
        except Exception as e:
            return refuse(f"order book unavailable ({type(e).__name__}): not trading blind")
        qty = inst.floor_qty(verdict.qty)
        pt = pre_trade(bids, asks, bts, now, side, qty, self.limits, self.max_book_age_s)
        if not pt.ok:
            return refuse("pre-trade: " + "; ".join(pt.reasons))
        bid, ask = bids[0][0], asks[0][0]
        mid = (bid + ask) / 2
        drift = chased_too_far(side, intent.entry_price, mid, self.rt.max_chase_bps)
        if not intent.passive and drift > self.rt.max_chase_bps:
            return refuse(f"price ran {drift:.0f} bps away from the plan (limit {self.rt.max_chase_bps:g}): not chasing")
        if (intent.direction > 0 and mid <= intent.stop) or (intent.direction < 0 and mid >= intent.stop):
            return refuse("price is already beyond the stop")
        plan = plan_entry(passive=intent.passive, side=side, bid=bid, ask=ask, est_slippage_bps=pt.est_slippage_bps, caps=self.adapter.caps, limits=self.limits, zone=zone,
                          max_chase_bps=self.rt.max_chase_bps, ttl_s=self.rt.entry_ttl_s)
        price = inst.round_price(plan.price) if plan.price else None
        ref_px = price or (ask if side is Side.BUY else bid)
        if qty < inst.min_qty or qty * ref_px < max(inst.min_notional, self.limits.min_order_notional_eur):
            return refuse("quantity below the instrument minimum at the execution price")
        stop_px = inst.round_price(intent.stop)
        attached = stop_px if self.adapter.caps.attached_close else None
        o = self._new_order(sym, side, plan.type, qty, purpose="entry", price=price, strategy_id=intent.strategy_id, post_only=plan.post_only, attached_stop=attached,
                            leverage=intent.leverage, planned_px=mid, decision_px=intent.entry_price, ttl_ts=now + int(plan.ttl_s * 1000), plan=plan.reason)
        o.tif = plan.tif
        self.pf.register_intent(o.client_id, {
            "stop": stop_px, "targets": [inst.round_price(t) for t in intent.targets], "strategy_id": intent.strategy_id, "ts": now,
            "cost_px": verdict.cost.in_price(intent.entry_price) if verdict.cost else 0.0, "exploratory": intent.exploratory,
            "regime": sig.tags.get("regime") if sig else None, "signal_ts": sig.ts if sig else None, "timeframe": sig.timeframe if sig else "15m",
            "signal_id": f"{sig.strategy_id}:{sig.ts}" if sig else ""})
        outcome = await self._send(o)
        if outcome == "placed":
            await self._after_write()
        o = self.get_order(o.client_id) or o
        return ExecResult(outcome == "placed", o.status.value, o.error or plan.reason, o)

    async def _after_write(self) -> None:
        """Right after a write: pull the fills it produced, refresh order states, make sure the position is protected."""
        await self._collect_fills()
        await self._poll_orders()
        await self._adopt_children()
        await self._collect_fills()
        await self._ensure_protection()

    # ================================================================== exits and stops
    async def close_position(self, symbol: str, reason: str, fraction: float = 1.0, code: str = "exit", new_stop: float | None = None,
                             new_targets: tuple[float, ...] | None = None) -> ExecResult:
        pos = self.pf.positions.get(symbol)
        if pos is None:
            return ExecResult(False, "NOOP", "no position")
        if not pos.managed:
            return ExecResult(False, "REFUSED", "position was not opened by the bot (manual): not touching it")
        if self._active(symbol, ("exit",)):
            return ExecResult(False, "PENDING", "an exit order is already pending")
        inst, caps = self.inst[symbol], self.adapter.caps
        total = abs(pos.qty)
        mark = self.pf.marks.get(symbol, pos.avg_price)
        qty = inst.floor_qty(total) if fraction >= 1.0 else inst.floor_qty(total * fraction)
        floor_n = max(inst.min_notional, self.limits.min_order_notional_eur)
        if fraction < 1.0 and (qty < inst.min_qty or qty * mark < floor_n or (total - qty) < inst.min_qty or (total - qty) * mark < floor_n):
            qty = inst.floor_qty(total)                                   # a remainder too small to trade (or to protect) is not left behind
        ok, why = self.risk.validate_exit(pos, qty)
        if not ok:
            return ExecResult(False, "REFUSED", why)
        stops = self._active(symbol, ("stop", "take_profit"))
        if stops and (inst.market_type is MarketType.SPOT or not caps.reduce_only):          # on spot the resting stop holds the coins: it must go first
            for s in stops:
                if not await self._cancel_verified(s):
                    return ExecResult(False, "FAILED", f"could not remove the resting stop {s.client_id} (state unknown): exit postponed, stop stays")
            await self._collect_fills()
            pos = self.pf.positions.get(symbol)
            if pos is None:
                return ExecResult(True, "CLOSED_BY_STOP", "the stop filled while the exit was being prepared")
            qty = min(qty, inst.floor_qty(abs(pos.qty)))
        side = Side.SELL if pos.qty > 0 else Side.BUY
        o = self._new_order(symbol, side, OrderType.MARKET, qty, purpose="exit", strategy_id=pos.strategy_id, reduce_only=caps.reduce_only, leverage=pos.leverage,
                            planned_px=mark, exit_code=code, reason=reason)
        self.db.audit("execution", "exit_requested", {"symbol": symbol, "qty": qty, "fraction": fraction, "code": code, "reason": reason})
        outcome = await self._send(o)
        if outcome == "placed":
            if new_targets is not None:
                self.pf.set_targets(symbol, tuple(new_targets))
            await self._collect_fills()
            after = self.pf.positions.get(symbol)
            if after is not None and new_stop is not None:
                okk, _ = self.risk.validate_stop_update(after, new_stop, self.pf.marks.get(symbol, mark))
                if okk:
                    self.pf.set_stop(symbol, inst.round_price(new_stop))
            await self._after_write()
        else:
            await self._ensure_protection()                               # an exit that did not go through must not leave the position bare
        o = self.get_order(o.client_id) or o
        return ExecResult(outcome == "placed", o.status.value, o.error or reason, o)

    async def move_stop(self, symbol: str, new_stop: float) -> ExecResult:
        pos = self.pf.positions.get(symbol)
        if pos is None or not pos.managed:
            return ExecResult(False, "NOOP", "no managed position")
        inst = self.inst[symbol]
        new_stop = inst.round_price(new_stop)
        ok, why = self.risk.validate_stop_update(pos, new_stop, self.pf.marks.get(symbol, pos.avg_price))
        if not ok:
            return ExecResult(False, "REFUSED", why)
        if pos.stop is not None and abs(new_stop - pos.stop) < inst.tick_size / 2:
            return ExecResult(True, "UNCHANGED", "stop already there")
        old = pos.stop
        for s in self._active(symbol, ("stop",)):
            if not await self._cancel_verified(s):
                return ExecResult(False, "FAILED", f"could not remove the old stop {s.client_id}: left in place")
        await self._collect_fills()
        pos = self.pf.positions.get(symbol)
        if pos is None:
            return ExecResult(True, "CLOSED_BY_STOP", "the old stop filled while it was being replaced")
        self.pf.set_stop(symbol, new_stop)
        out = await self._place_stop(pos)
        if out == "rejected":                                             # roll back to the previous protection, whatever it takes
            self.pf.set_stop(symbol, old)
            back = await self._place_stop(self.pf.positions[symbol]) if old is not None else "rejected"
            if back == "rejected":
                await self.close_position(symbol, "stop replacement failed and the old stop could not be restored", code="unprotected")
                return ExecResult(False, "FLATTENED", "stop replacement failed; position closed for safety")
            return ExecResult(False, "ROLLED_BACK", "new stop refused by the venue: previous stop restored")
        return ExecResult(True, "MOVED", why)

    async def _place_stop(self, pos: Position) -> str:
        inst = self.inst[pos.symbol]
        side = Side.SELL if pos.qty > 0 else Side.BUY
        o = self._new_order(pos.symbol, side, OrderType.STOP_LOSS, inst.floor_qty(abs(pos.qty)), purpose="stop", stop_price=inst.round_price(pos.stop), strategy_id=pos.strategy_id,
                            reduce_only=self.adapter.caps.reduce_only, leverage=pos.leverage, planned_px=pos.stop)
        out = await self._send(o)
        if out == "placed":
            await self._poll_orders()
        return out

    async def _ensure_protection(self) -> list[str]:
        acts: list[str] = []
        for sym, pos in list(self.pf.positions.items()):
            if not pos.managed:
                continue
            inst = self.inst.get(sym)
            if inst is None:
                continue
            if self._active(sym, ("exit",)) or self._active(sym, statuses=AMBIGUOUS):
                continue                                                  # something is in flight: do not stack another order on top of it
            mark = self.pf.marks.get(sym)
            if pos.stop is None:
                acts.append(f"{sym}: managed position without any stop: closing it")
                r = await self.close_position(sym, "no protective stop defined", code="unprotected")
                acts.append(f"{sym}: {r.status}")
                continue
            stops = self._active(sym, ("stop",))
            want = inst.floor_qty(abs(pos.qty))
            cover = sum(s.remaining for s in stops)
            tol_px = max(abs(pos.stop) * 5e-4, inst.tick_size)
            if stops and abs(cover - want) <= max(inst.lot_step * 2, want * 1e-3) and all(s.stop_price is not None and abs(s.stop_price - pos.stop) <= tol_px for s in stops):
                self._protect_fail.pop(sym, None)
                continue
            if mark is not None and ((pos.qty > 0 and mark <= pos.stop) or (pos.qty < 0 and mark >= pos.stop)):
                acts.append(f"{sym}: price is already beyond the stop: closing at market")
                for s in stops:
                    await self._cancel_verified(s)
                r = await self.close_position(sym, "stop level already breached", code="stop")
                acts.append(f"{sym}: {r.status}")
                continue
            ok = True
            for s in stops:
                ok = ok and await self._cancel_verified(s)
            if not ok:
                acts.append(f"{sym}: could not cancel the mismatching stop: will retry")
                continue
            await self._collect_fills()
            if sym not in self.pf.positions:
                continue
            out = await self._place_stop(self.pf.positions[sym])
            acts.append(f"{sym}: protective stop {'(re)placed at ' + format(pos.stop, 'g') if out == 'placed' else out}")
            if out == "rejected":
                self._protect_fail[sym] = self._protect_fail.get(sym, 0) + 1
                if self._protect_fail[sym] >= 2:
                    r = await self.close_position(sym, "protective stop was refused twice by the venue", code="unprotected")
                    acts.append(f"{sym}: flattened for lack of protection ({r.status})")
            else:
                self._protect_fail.pop(sym, None)
        return acts

    async def _cleanup_orphans(self) -> list[str]:
        acts = []
        for o in self._active(purposes=("stop", "take_profit")):
            if o.symbol not in self.pf.positions and not self._active(o.symbol, ("exit",)):
                if await self._cancel_verified(o):
                    acts.append(f"{o.symbol}: orphan {o.purpose} {o.client_id} cancelled")
        return acts

    async def _expire_entries(self) -> list[str]:
        acts, now = [], self.now()
        for o in self._active(purposes=("entry",), statuses=(OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED)):
            m = self._m(o.client_id)
            mark = self.pf.marks.get(o.symbol)
            stop = self.pf.intent(o.client_id).get("stop")
            why = None
            if m.get("ttl_ts") and now >= m["ttl_ts"]:
                why = "entry not filled within its time-to-live"
            elif stop is not None and mark is not None and ((o.side is Side.BUY and mark <= stop) or (o.side is Side.SELL and mark >= stop)):
                why = "price reached the stop level before the entry filled: setup invalid"
            if why and await self._cancel_verified(o):
                acts.append(f"{o.symbol}: entry {o.client_id} cancelled ({why})")
        if acts:
            await self._after_write()
        return acts

    # ================================================================== kill switch policies
    async def _apply_kill(self) -> list[str]:
        st = self._kill_state()
        if st is None or st.policy == "block_only":
            return []
        acts: list[str] = []
        for o in self._active(purposes=("entry",)):
            if o.status in AMBIGUOUS:
                continue                                                  # resolved first, cancelled on the next pass
            if await self._cancel_verified(o):
                acts.append(f"kill switch: entry {o.client_id} on {o.symbol} cancelled")
        if st.policy == "flatten":
            await self._collect_fills()
            for sym, pos in list(self.pf.positions.items()):
                if pos.managed:
                    r = await self.close_position(sym, f"kill switch ({st.reason})", code="kill_flatten")
                    acts.append(f"kill switch: flatten {sym} -> {r.status}")
        return acts

    # ================================================================== the maintenance loop
    async def tick(self, reconcile: bool | None = None) -> TickReport:
        now = self.now()
        actions: list[str] = []
        closed_before = self.db.one("SELECT COALESCE(MAX(id),0) m FROM trades")["m"]
        rep: ReconcileReport | None = None
        try:
            actions += await self._resolve_unknown()
            await self._collect_fills()
            await self._poll_orders()
            await self._adopt_children()
            await self._collect_fills()
            actions += self._check_gaps()
            actions += await self._apply_kill()
            actions += await self._expire_entries()
            actions += await self._ensure_protection()
            actions += await self._cleanup_orphans()
            due = reconcile if reconcile is not None else (now - self._last_reconcile >= self.rt.reconcile_every_s * 1000)
            if due:
                rep = await self.reconcile()
        except ExchangeError as e:
            self.pf.mark_uncertain(f"exchange error during maintenance: {type(e).__name__}: {e}")
            actions.append(f"maintenance interrupted: {e}")
        new = self.db.query("SELECT * FROM trades WHERE id > ? ORDER BY id", (closed_before,))
        closed = [ClosedTrade(r["symbol"], r["strategy"], 1 if r["side"] == "long" else -1, r["entry_ts"], r["exit_ts"], r["entry_px"], r["exit_px"], r["qty"], r["pnl"], r["fees"],
                              r["r_mult"], r["risk_amt"], r["regime"], r["mode"], bool(r["exploratory"]), r["mae"], r["mfe"], r["exit_reason"], r["signal_ts"], r["tf"], db_id=r["id"])
                  for r in new]
        return TickReport(now, self.settled, self.pf.account(now).certain, closed, actions, rep)

    async def startup(self) -> TickReport:
        """After a restart nothing is assumed: orders caught mid-flight are demoted to UNKNOWN and resolved by query, then the account is
        reconciled with the exchange BEFORE any entry is possible."""
        now = self.now()
        for o in self._active(statuses=(OrderStatus.NEW, OrderStatus.SUBMITTING)):
            o.status, o.error = OrderStatus.UNKNOWN, "found mid-flight at startup"
            self._save(o)
            self._m(o.client_id).update({"unknown_since": now, "misses": 0})
        self._persist_meta()
        self.db.audit("execution", "startup", {"mode": self.mode.value})
        return await self.tick(reconcile=True)

    # ================================================================== readiness
    async def preflight(self, symbols: list[str]) -> tuple[bool, list[str]]:
        """Everything that must be true before this venue may be used for trading. Live modes additionally need a key that cannot withdraw."""
        notes: list[str] = []
        ok = True
        try:
            perm = await self.adapter.check_permissions()
            notes += perm.details
            if not perm.ok_read:
                ok = False
                notes.append("BLOCK: the key cannot read the account")
            if self.mode.is_live and not perm.live_safe:
                ok = False
                notes.append("BLOCK: live trading needs a key that provably has NO withdrawal permission" + (" (could not be determined)" if perm.can_withdraw is None else " (this key CAN withdraw)"))
            if self.mode.is_live and perm.can_trade is False:
                ok = False
                notes.append("BLOCK: the key has no trading permission")
        except Exception as e:
            return False, [f"BLOCK: permission check failed: {type(e).__name__}: {e}"]
        try:
            bal = await self.adapter.balances()
            notes.append(f"balances readable ({', '.join(f'{k} {v:g}' for k, v in sorted(bal.items())) or 'empty'})")
        except Exception as e:
            ok = False
            notes.append(f"BLOCK: balances unreadable: {type(e).__name__}: {e}")
        for s in symbols:
            i = self.inst.get(s)
            if i is None:
                ok = False
                notes.append(f"BLOCK: {s} is not available on this exchange")
            elif i.status != "online":
                ok = False
                notes.append(f"BLOCK: {s} status is {i.status}")
        try:
            fees = await self.adapter.fee_schedule([s for s in symbols if s in self.inst])
            self.fees.update(fees)
            if fees:
                notes.append("real fee tier: " + ", ".join(f"{s} maker {m * 100:.3f}% / taker {t * 100:.3f}%" for s, (m, t) in fees.items()))
            else:
                notes.append("fee tier unavailable: instrument default fees are used (conservative)")
        except Exception as e:
            notes.append(f"fee tier could not be read ({type(e).__name__}): default fees used")
        return ok, notes
