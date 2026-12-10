"""Portfolio Management: the bot's ledger of what it owns, checked against what the exchange says it owns.

Two sources of truth, one rule: **the exchange wins**. The ledger (built from fills, idempotent per trade id) carries what the
exchange cannot know - stop, targets, strategy, the risk taken at entry - and is compared with the exchange at every
reconciliation. Differences are adopted from the exchange and reported; differences that cannot be explained while orders are
still in flight make the state UNCERTAIN, which blocks new entries (Risk Engine + Decision Engine both check `certain`).

Also here: equity / peak / day / week baselines (persisted, so a restart does not reset the drawdown), exposure reports,
correlation clusters, and the capital buckets that keep spot capital from ever covering a derivative position.

Limitations (documented, not hidden): one quote currency (EUR); holdings in assets with no market against that quote are not
valued; the cost basis of positions opened manually is unknown, so their PnL counts from the moment they are adopted;
deposits / withdrawals must be declared (`declare_cash_flow`) or they look like profit / loss.
"""
from __future__ import annotations

import copy
import time
from dataclasses import dataclass, field
from typing import Any, Mapping

import numpy as np
import pandas as pd

from .config import RiskLimits
from .data.db import Database
from .types import AccountSnapshot, Fill, Instrument, MarketType, Mode, Order, OrderStatus, Position, Side

DAY_MS = 86_400_000
CURVE_EVERY_MS = 300_000


def day_id(ts: int) -> int:
    return int(ts // DAY_MS)


def week_id(ts: int) -> int:
    return int((ts // DAY_MS + 3) // 7)          # weeks start on Monday (1970-01-01 was a Thursday)


# ====================================================================================================== data classes
@dataclass
class ExchangeState:
    """What the exchange said, fetched by the execution layer. `perps` maps symbol -> {qty, avg, leverage, margin, liq}."""
    ts: int
    balances: dict[str, float]
    open_orders: list[Order] = field(default_factory=list)
    perps: dict[str, dict[str, float]] = field(default_factory=dict)


@dataclass
class ReconcileReport:
    ts: int
    certain: bool
    reason: str = ""
    issues: list[str] = field(default_factory=list)          # every difference found
    adopted: list[str] = field(default_factory=list)         # differences resolved by adopting the exchange's state
    foreign_orders: list[str] = field(default_factory=list)  # open orders the bot did not create (left alone)
    unvalued: list[str] = field(default_factory=list)        # holdings with no market against the quote currency
    equity: float = 0.0
    cash_free: float = 0.0


@dataclass
class ClosedTrade:
    symbol: str
    strategy_id: str
    direction: int
    entry_ts: int
    exit_ts: int
    entry_px: float
    exit_px: float
    qty: float
    pnl: float                       # net of all fees
    fees: float
    r_mult: float
    risk_amt: float
    regime: str | None
    mode: str
    exploratory: bool
    mae_r: float
    mfe_r: float
    exit_reason: str
    signal_ts: int | None
    tf: str
    estimated: bool = False          # exit price estimated from the mark (position closed outside the bot)
    db_id: int = 0


@dataclass
class FillResult:
    applied: bool                    # False = this trade id was already booked (duplicate delivery)
    closed: list[ClosedTrade] = field(default_factory=list)
    position: Position | None = None


# ====================================================================================================== ledger
class Portfolio:
    def __init__(self, db: Database, quote: str = "EUR", mode: Mode = Mode.PAPER, dust_eur: float = 1.0, max_state_age_s: float = 240.0):
        self.db, self.quote, self.mode = db, quote, mode
        self.dust_eur, self.max_state_age_s = dust_eur, max_state_age_s
        self.positions: dict[str, Position] = {}
        self.extra: dict[str, dict[str, Any]] = {}
        self.marks: dict[str, float] = {}
        self.instruments: dict[str, Instrument] = {}
        self.cash_total = self.cash_free = self.equity = self.margin_used = 0.0
        self.open_order_count = 0
        self.last_sync_ts: int | None = None
        self.certain, self.certain_reason = False, "not reconciled yet"
        self.track: dict[str, Any] = db.kv_get("equity_track", {}) or {}
        self._load()

    # ------------------------------------------------------------------ persistence
    def _load(self) -> None:
        raw = self.db.kv_get("positions", {}) or {}
        for sym, d in raw.items():
            d = dict(d)
            d["targets"] = tuple(d.get("targets") or ())
            self.positions[sym] = Position(**d)
        self.extra = self.db.kv_get("positions_extra", {}) or {}

    def _save(self) -> None:
        self.db.kv_set("positions", {s: {**vars(p), "targets": list(p.targets)} for s, p in self.positions.items()})
        self.db.kv_set("positions_extra", self.extra)

    def set_instruments(self, instruments: Mapping[str, Instrument]) -> None:
        self.instruments = dict(instruments)

    # ------------------------------------------------------------------ intents (what the entry order was supposed to do)
    def register_intent(self, client_id: str, meta: dict[str, Any]) -> None:
        intents = self.db.kv_get("intents", {}) or {}
        intents[client_id] = meta
        if len(intents) > 400:                                   # keep the table small: oldest first
            for k in sorted(intents, key=lambda k: intents[k].get("ts", 0))[: len(intents) - 400]:
                intents.pop(k, None)
        self.db.kv_set("intents", intents)

    def intent(self, client_id: str | None) -> dict[str, Any]:
        return ((self.db.kv_get("intents", {}) or {}).get(client_id or "") or {})

    # ------------------------------------------------------------------ fills -> positions (idempotent)
    def apply_fill(self, fill: Fill, order: Order, reason: str | None = None) -> FillResult:
        key = fill.trade_id or f"{fill.order_id}:{fill.ts}:{fill.qty}:{fill.price}"
        if self.db.one("SELECT 1 AS x FROM fills WHERE trade_id=?", (key,)):
            return FillResult(False, position=self.positions.get(fill.symbol))
        self.db.execute("INSERT INTO fills(trade_id, order_id, symbol, side, qty, price, fee, ts, liquidity) VALUES (?,?,?,?,?,?,?,?,?)",
                        (key, order.client_id, fill.symbol, fill.side.value, fill.qty, fill.price, fill.fee, fill.ts, fill.liquidity))
        sym, signed = fill.symbol, fill.qty * fill.side.sign
        pos = self.positions.get(sym)
        inst = self.instruments.get(sym)
        if signed < 0 and inst is not None and inst.market_type is MarketType.SPOT:      # spot cannot go short: a sell beyond the ledger is a late / duplicate report
            have = pos.qty if pos is not None and pos.qty > 0 else 0.0
            if have <= 0 or abs(signed) > have + max(inst.lot_step * 2, 1e-12):
                self.db.audit("portfolio", "fill_beyond_ledger", {"trade_id": key, "symbol": sym, "qty": fill.qty, "ledger_qty": have})
                if have <= 0:
                    return FillResult(False)
                signed = -have
        closed: list[ClosedTrade] = []
        remaining = signed
        if pos is not None and np.sign(pos.qty) != np.sign(signed):
            closing = min(abs(signed), abs(pos.qty))
            ct = self._reduce(pos, closing, fill, order, reason)
            if ct is not None:
                closed.append(ct)
            remaining = float(np.sign(signed)) * (abs(signed) - closing)
            fee_left = fill.fee * abs(remaining) / abs(signed) if signed else 0.0
        else:
            fee_left = fill.fee
        pos = self.positions.get(sym)
        if abs(remaining) > 1e-15:
            pos = self._increase(sym, pos, remaining, fill.price, fee_left, fill.ts, order)
        self._save()
        return FillResult(True, closed, pos if pos is not None and abs(pos.qty) > 1e-15 else None)

    def _increase(self, sym: str, pos: Position | None, signed: float, price: float, fee: float, ts: int, order: Order) -> Position:
        meta = self.intent(order.client_id) or self.intent(order.parent_id)
        stop = order.attached_stop if order.attached_stop is not None else meta.get("stop")
        if pos is None:
            pos = Position(sym, 0.0, price, opened_ts=ts, stop=stop, targets=tuple(meta.get("targets") or ()), strategy_id=order.strategy_id or meta.get("strategy_id", ""),
                           managed=True, leverage=order.leverage, signal_id=str(meta.get("signal_id", "")), initial_stop=stop, timeframe=meta.get("timeframe", "15m"))
            self.positions[sym] = pos
            self.extra[sym] = {"entry_qty": 0.0, "entry_notional": 0.0, "exit_qty": 0.0, "exit_notional": 0.0, "gross": 0.0, "entry_fees": 0.0, "exit_fees": 0.0,
                               "slices": 0.0, "min_px": price, "max_px": price, "regime": meta.get("regime"), "exploratory": bool(meta.get("exploratory", False)),
                               "signal_ts": meta.get("signal_ts"), "cost_px": float(meta.get("cost_px", 0.0)), "mode": self.mode.value, "direction": int(np.sign(signed))}
        ex = self.extra.setdefault(sym, {})
        q_old = abs(pos.qty)
        pos.avg_price = (pos.avg_price * q_old + price * abs(signed)) / (q_old + abs(signed))
        pos.qty += signed
        pos.fees_paid += fee
        ex["entry_qty"] = ex.get("entry_qty", 0.0) + abs(signed)
        ex["entry_notional"] = ex.get("entry_notional", 0.0) + abs(signed) * price
        ex["entry_fees"] = ex.get("entry_fees", 0.0) + fee
        pos.entry_risk = abs(pos.qty) * (abs(pos.avg_price - pos.initial_stop) + ex.get("cost_px", 0.0)) if pos.initial_stop is not None else pos.entry_risk
        return pos

    def _reduce(self, pos: Position, closing: float, fill: Fill, order: Order, reason: str | None) -> ClosedTrade | None:
        ex = self.extra.setdefault(pos.symbol, {})
        d = 1 if pos.qty > 0 else -1
        gross = (fill.price - pos.avg_price) * closing * d
        ex["exit_qty"] = ex.get("exit_qty", 0.0) + closing
        ex["exit_notional"] = ex.get("exit_notional", 0.0) + closing * fill.price
        ex["gross"] = ex.get("gross", 0.0) + gross
        exit_fee = fill.fee * closing / fill.qty if fill.qty else 0.0
        ex["exit_fees"] = ex.get("exit_fees", 0.0) + exit_fee
        pos.fees_paid += exit_fee
        entry_share = ex.get("entry_fees", 0.0) * closing / ex["entry_qty"] if ex.get("entry_qty") else 0.0
        slice_pnl = gross - exit_fee - entry_share
        left = abs(pos.qty) - closing
        inst = self.instruments.get(pos.symbol)
        eps = max(1e-12, (inst.lot_step / 2) if inst else 0.0)
        if left <= eps:
            return self._finish(pos, fill.ts, reason or self._reason_from(order), estimated=False)
        pos.qty = float(np.sign(pos.qty) * left)
        ex["slices"] = ex.get("slices", 0.0) + slice_pnl
        self._log_realized(fill.ts, slice_pnl)
        return None

    @staticmethod
    def _reason_from(order: Order) -> str:
        return {"stop": "stop", "take_profit": "target", "liquidation": "liquidation", "manual": "manual"}.get(order.purpose, "exit")

    def _finish(self, pos: Position, ts: int, reason: str, estimated: bool) -> ClosedTrade:
        ex = self.extra.pop(pos.symbol, {})
        self.positions.pop(pos.symbol, None)
        entry_qty = ex.get("entry_qty") or abs(pos.qty) or 1e-12
        exit_qty = ex.get("exit_qty") or entry_qty
        entry_px = ex.get("entry_notional", pos.avg_price * entry_qty) / entry_qty
        exit_px = ex.get("exit_notional", 0.0) / exit_qty if ex.get("exit_qty") else pos.avg_price
        fees = ex.get("entry_fees", 0.0) + ex.get("exit_fees", 0.0)
        total = ex.get("gross", 0.0) - fees + ex.get("funding", 0.0)
        self._log_realized(ts, total - ex.get("slices", 0.0))            # the last slice carries the rounding remainder: slices sum to the trade
        d = int(ex.get("direction", 1 if pos.qty >= 0 else -1))
        init = pos.initial_stop if pos.initial_stop is not None else pos.stop
        risk_u = abs(entry_px - init) if init is not None else 0.0
        risk_amt = entry_qty * (risk_u + ex.get("cost_px", 0.0)) if risk_u > 0 else 0.0
        mae = (ex.get("min_px", entry_px) - entry_px) * d if d > 0 else (entry_px - ex.get("max_px", entry_px))
        mfe = (ex.get("max_px", entry_px) - entry_px) * d if d > 0 else (entry_px - ex.get("min_px", entry_px))
        ct = ClosedTrade(pos.symbol, pos.strategy_id, d, pos.opened_ts, ts, entry_px, exit_px, entry_qty, total, fees, total / risk_amt if risk_amt > 0 else 0.0, risk_amt,
                         ex.get("regime"), ex.get("mode", self.mode.value), bool(ex.get("exploratory", False)), mae / risk_u if risk_u > 0 else 0.0,
                         mfe / risk_u if risk_u > 0 else 0.0, reason, ex.get("signal_ts"), pos.timeframe, estimated)
        ct.db_id = self.db.execute(
            "INSERT INTO trades(symbol,strategy,side,entry_ts,exit_ts,entry_px,exit_px,qty,pnl,fees,r_mult,risk_amt,regime,mode,exploratory,mae,mfe,exit_reason,signal_ts,tf,meta) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (ct.symbol, ct.strategy_id, "long" if d > 0 else "short", ct.entry_ts, ct.exit_ts, ct.entry_px, ct.exit_px, ct.qty, ct.pnl, ct.fees, ct.r_mult, ct.risk_amt, ct.regime,
             ct.mode, int(ct.exploratory), ct.mae_r, ct.mfe_r, ct.exit_reason, ct.signal_ts, ct.tf, '{"estimated": %s}' % ("true" if estimated else "false")))
        return ct

    def _log_realized(self, ts: int, pnl: float) -> None:
        log = self.db.kv_get("realized_log", []) or []
        log.append([int(ts), float(pnl)])
        self.db.kv_set("realized_log", log[-2000:])

    def realized(self, ts: int) -> tuple[float, float]:
        log = self.db.kv_get("realized_log", []) or []
        return (sum(p for t, p in log if day_id(t) == day_id(ts)), sum(p for t, p in log if week_id(t) == week_id(ts)))

    def add_funding(self, symbol: str, amount: float) -> None:
        """Funding paid (-) or received (+) on a derivative position; it belongs to that trade's P&L."""
        if symbol in self.extra:
            self.extra[symbol]["funding"] = self.extra[symbol].get("funding", 0.0) + amount
            self._save()

    # ------------------------------------------------------------------ position metadata (set only after the exchange confirmed the change)
    def set_stop(self, symbol: str, stop: float | None) -> None:
        if symbol in self.positions:
            self.positions[symbol].stop = stop
            self._save()

    def set_targets(self, symbol: str, targets: tuple[float, ...]) -> None:
        if symbol in self.positions:
            self.positions[symbol].targets = tuple(targets)
            self._save()

    def update_marks(self, marks: Mapping[str, float]) -> None:
        self.marks.update({k: float(v) for k, v in marks.items() if v and np.isfinite(v)})
        for sym, ex in self.extra.items():
            m = self.marks.get(sym)
            if m:
                ex["min_px"], ex["max_px"] = min(ex.get("min_px", m), m), max(ex.get("max_px", m), m)

    # ------------------------------------------------------------------ reconciliation
    def mark_uncertain(self, reason: str) -> None:
        self.certain, self.certain_reason = False, reason

    def sync(self, st: ExchangeState, marks: Mapping[str, float], instruments: Mapping[str, Instrument], settled: bool = True,
             known_client_ids: set[str] | None = None) -> ReconcileReport:
        """Compare the ledger with the exchange and adopt the exchange. `settled` = no order is in flight (SUBMITTING / UNKNOWN / unprocessed
        fills). While unsettled, any difference is NOT adopted (a late fill would then be counted twice) and the state is uncertain."""
        self.instruments = {**self.instruments, **dict(instruments)}
        self.update_marks(marks)
        rep = ReconcileReport(st.ts, True)
        blocking: list[str] = []
        spot_value = 0.0
        covered_bases: set[str] = set()
        for sym, inst in instruments.items():
            if inst.market_type is not MarketType.SPOT or inst.quote != self.quote:
                continue
            covered_bases.add(inst.base)
            qty = float(st.balances.get(inst.base, 0.0))
            pos = self.positions.get(sym)
            mk = self.marks.get(sym)
            if qty <= 0 and pos is None:
                continue
            if mk is None:
                if qty > 0 or pos is not None:
                    blocking.append(f"no market price for {sym}: cannot value the holding")
                continue
            dust = qty * mk < max(self.dust_eur, inst.min_notional)
            qty_eff = 0.0 if dust else qty
            tol = max(inst.lot_step * 2, 0.005 * abs(pos.qty)) if pos is not None else inst.lot_step * 2
            if not dust:
                spot_value += qty * mk
            if pos is None and qty_eff > 0:
                msg = f"{sym}: {qty:g} held on the exchange but unknown to the ledger"
                rep.issues.append(msg)
                if settled:
                    self.positions[sym] = Position(sym, qty_eff, mk, opened_ts=st.ts, managed=False)
                    self.extra[sym] = {"entry_qty": qty_eff, "entry_notional": qty_eff * mk, "direction": 1, "min_px": mk, "max_px": mk, "mode": self.mode.value}
                    rep.adopted.append(f"{sym}: adopted as an UNMANAGED position (manual / external); cost basis unknown, valued from now")
                else:
                    blocking.append(msg + " while orders are in flight")
            elif pos is not None and qty_eff <= 0:
                msg = f"{sym}: ledger holds {pos.qty:g} but the exchange holds none"
                rep.issues.append(msg)
                if settled:
                    ct = self._external_close(pos, mk, st.ts)
                    rep.adopted.append(f"{sym}: closed outside the bot (stop / manual sale?): booked at the mark {mk:g}, estimated (trade #{ct.db_id})")
                else:
                    blocking.append(msg + " while orders are in flight")
            elif pos is not None and abs(qty_eff - pos.qty) > tol:
                msg = f"{sym}: ledger {pos.qty:g} vs exchange {qty_eff:g}"
                rep.issues.append(msg)
                if settled:
                    pos.qty = qty_eff
                    rep.adopted.append(f"{sym}: quantity adopted from the exchange ({qty_eff:g})")
                else:
                    blocking.append(msg + " while orders are in flight")
            elif pos is not None:
                pos.qty = qty_eff
        perp_upnl, margin = 0.0, 0.0
        for sym, p in st.perps.items():
            q, inst = float(p.get("qty", 0.0)), instruments.get(sym)
            if not q or inst is None:
                continue
            mk = self.marks.get(sym)
            if mk is None:
                blocking.append(f"no market price for {sym}: cannot value the derivative position")
                continue
            perp_upnl += (mk - p["avg"]) * q
            margin += float(p.get("margin", 0.0))
            pos = self.positions.get(sym)
            if pos is None:
                rep.issues.append(f"{sym}: derivative position of {q:g} unknown to the ledger")
                if settled:
                    self.positions[sym] = Position(sym, q, float(p["avg"]), opened_ts=st.ts, managed=False, leverage=float(p.get("leverage", 1.0)),
                                                   liquidation_price=p.get("liq"))
                    self.extra[sym] = {"entry_qty": abs(q), "entry_notional": abs(q) * p["avg"], "direction": 1 if q > 0 else -1, "min_px": mk, "max_px": mk, "mode": self.mode.value}
                    rep.adopted.append(f"{sym}: adopted as an UNMANAGED derivative position")
                else:
                    blocking.append(f"{sym}: unknown derivative position while orders are in flight")
            else:
                pos.liquidation_price, pos.leverage = p.get("liq"), float(p.get("leverage", pos.leverage))
                if abs(pos.qty - q) > max(inst.lot_step * 2, 0.005 * abs(pos.qty)):
                    rep.issues.append(f"{sym}: ledger {pos.qty:g} vs exchange {q:g}")
                    if settled:
                        pos.qty = q
                        rep.adopted.append(f"{sym}: derivative quantity adopted from the exchange")
                    else:
                        blocking.append(f"{sym}: derivative quantity mismatch while orders are in flight")
        for sym in [s for s, p in self.positions.items() if instruments.get(s) is not None and instruments[s].market_type.is_derivative and s not in st.perps]:
            pos = self.positions[sym]
            mk = self.marks.get(sym)
            rep.issues.append(f"{sym}: ledger holds a derivative position but the exchange reports none")
            if settled and mk:
                ct = self._external_close(pos, mk, st.ts)
                rep.adopted.append(f"{sym}: derivative position closed outside the bot (liquidation?): booked at the mark, estimated (trade #{ct.db_id})")
            elif not settled:
                blocking.append(f"{sym}: derivative position missing while orders are in flight")
        quote_total = float(st.balances.get(self.quote, 0.0))
        reserved = 0.0
        for o in st.open_orders:
            inst = instruments.get(o.symbol)
            if inst is not None and inst.market_type is MarketType.SPOT and o.side is Side.BUY and not o.status.terminal:
                px = o.price or o.stop_price or self.marks.get(o.symbol, 0.0)
                reserved += o.remaining * px * (1 + inst.taker_fee)
        known = known_client_ids or set()
        for o in st.open_orders:
            if known_client_ids is not None and not ({o.client_id, str(o.userref), str(o.exchange_id)} & known):
                rep.foreign_orders.append(f"{o.symbol} {o.side.value} {o.remaining:g} @ {o.price or o.stop_price or 'mkt'} (not created by the bot: left alone)")
        rep.unvalued = sorted(a for a, v in st.balances.items() if v > 0 and a != self.quote and a not in covered_bases)
        self.cash_total, self.margin_used, self.open_order_count = quote_total, margin, len(st.open_orders)
        self.cash_free = max(0.0, quote_total - reserved - margin)
        self.equity = quote_total + spot_value + perp_upnl
        self.last_sync_ts = st.ts
        self.roll(st.ts, self.equity)
        rep.equity, rep.cash_free = self.equity, self.cash_free
        if self.equity <= 0:
            blocking.append("equity is zero or negative")
        rep.certain, rep.reason = (not blocking), "; ".join(blocking)
        self.certain, self.certain_reason = rep.certain, rep.reason
        self._save()
        if rep.issues or rep.foreign_orders:
            self.db.audit("portfolio", "reconcile", {"issues": rep.issues, "adopted": rep.adopted, "foreign": rep.foreign_orders, "certain": rep.certain})
        return rep

    def _external_close(self, pos: Position, mark: float, ts: int) -> ClosedTrade:
        d = 1 if pos.qty > 0 else -1
        ex = self.extra.setdefault(pos.symbol, {"entry_qty": abs(pos.qty), "entry_notional": abs(pos.qty) * pos.avg_price, "direction": d})
        q = abs(pos.qty)
        gross = (mark - pos.avg_price) * q * d
        ex["exit_qty"], ex["exit_notional"] = ex.get("exit_qty", 0.0) + q, ex.get("exit_notional", 0.0) + q * mark
        ex["gross"] = ex.get("gross", 0.0) + gross
        return self._finish(pos, ts, "external", estimated=True)

    # ------------------------------------------------------------------ equity baselines
    def roll(self, ts: int, equity: float) -> None:
        t = self.track
        if "peak" not in t:
            if equity <= 0:
                return
            t.update({"day": day_id(ts), "day_start": equity, "week": week_id(ts), "week_start": equity, "peak": equity, "peak_ts": ts})
        if t.get("day") != day_id(ts):
            t["day"], t["day_start"] = day_id(ts), equity
        if t.get("week") != week_id(ts):
            t["week"], t["week_start"] = week_id(ts), equity
        if equity > t.get("peak", 0.0):
            t["peak"], t["peak_ts"] = equity, ts
        t["last_equity"], t["last_ts"] = equity, ts
        self.db.kv_set("equity_track", t)
        curve = self.db.kv_get("equity_curve", []) or []
        if not curve or ts - curve[-1][0] >= CURVE_EVERY_MS:
            curve.append([int(ts), float(equity)])
            self.db.kv_set("equity_curve", curve[-3000:])

    def declare_cash_flow(self, amount: float, actor: str, note: str) -> None:
        """A deposit (+) or withdrawal (-) made by the human: baselines move with it so it is neither profit nor loss."""
        if not note.strip():
            raise ValueError("a note is required")
        for k in ("day_start", "week_start", "peak"):
            if k in self.track:
                self.track[k] += amount
        self.db.kv_set("equity_track", self.track)
        self.db.audit(actor, "cash_flow_declared", {"amount": amount, "note": note})

    def rebase_peak(self, actor: str, note: str) -> float:
        """After a human reviewed a drawdown HALT: the high-water mark restarts from the current equity (audited; history kept)."""
        if not note.strip():
            raise ValueError("a note is required")
        old = self.track.get("peak", 0.0)
        self.track["peak"], self.track["peak_ts"] = self.equity, self.last_sync_ts or int(time.time() * 1000)
        self.db.kv_set("equity_track", self.track)
        self.db.audit(actor, "peak_rebased", {"old": old, "new": self.equity, "note": note})
        return old

    # ------------------------------------------------------------------ views
    def account(self, ts: int | None = None) -> AccountSnapshot:
        """Snapshot for the Risk Engine. Never certain when stale or when the last reconciliation failed."""
        now = ts if ts is not None else int(time.time() * 1000)
        certain, why = self.certain, self.certain_reason
        if certain and (self.last_sync_ts is None or now - self.last_sync_ts > self.max_state_age_s * 1000):
            certain, why = False, f"account state is {((now - (self.last_sync_ts or 0)) / 1000):.0f}s old (limit {self.max_state_age_s:.0f}s)"
        d_pnl, w_pnl = self.realized(now)
        t = self.track
        acct = AccountSnapshot(now, self.equity, self.cash_free, {s: copy.copy(p) for s, p in self.positions.items()}, dict(self.marks), self.open_order_count,
                               d_pnl, w_pnl, t.get("peak", self.equity), t.get("day_start", self.equity), t.get("week_start", self.equity), self.margin_used, certain, why)
        acct.exposure_by_symbol = {s: abs(p.qty) * self.marks.get(s, p.avg_price) for s, p in acct.positions.items()}
        return acct

    def account_for(self, market_type: MarketType, limits: RiskLimits, derivs_enabled: bool, ts: int | None = None) -> AccountSnapshot:
        """Capital buckets: a derivative trade may only use its own bucket (derivatives_capital_pct of equity) and spot trades never see the
        capital reserved for it. Spot capital can therefore never be pulled in to cover a derivative position (and vice versa)."""
        acct = self.account(ts)
        if not derivs_enabled:
            return acct
        bucket = self.equity * limits.derivatives_capital_pct / 100.0
        if market_type.is_derivative:
            acct.cash = max(0.0, min(acct.cash, bucket - self.margin_used))
        else:
            acct.cash = max(0.0, acct.cash - max(0.0, bucket - self.margin_used))
        return acct


# ====================================================================================================== exposure & correlation
def exposure_report(acct: AccountSnapshot, instruments: Mapping[str, Instrument] | None = None) -> dict[str, Any]:
    E = acct.equity if acct.equity > 0 else float("nan")
    by_asset: dict[str, float] = {}
    by_strategy: dict[str, dict[str, float]] = {}
    long = short = spot = deriv = unmanaged = 0.0
    for s, p in acct.positions.items():
        n = abs(p.qty) * acct.marks.get(s, p.avg_price)
        base = s.split("/")[0].split("-")[0]
        by_asset[base] = by_asset.get(base, 0.0) + n
        st = by_strategy.setdefault(p.strategy_id or "(manual)", {"notional": 0.0, "risk": 0.0})
        st["notional"] += n
        st["risk"] += abs(p.qty) * abs(p.avg_price - p.stop) if p.stop is not None else p.entry_risk
        long, short = (long + n, short) if p.qty > 0 else (long, short + n)
        inst = instruments.get(s) if instruments else None
        if inst is not None and inst.market_type.is_derivative:
            deriv += n
        else:
            spot += n
        if not p.managed:
            unmanaged += n
    return {"equity": acct.equity, "gross": long + short, "gross_pct": (long + short) / E * 100, "long": long, "short": short, "net": long - short,
            "net_pct": (long - short) / E * 100, "spot": spot, "derivatives": deriv, "unmanaged": unmanaged,
            "by_asset": {k: {"notional": v, "pct": v / E * 100} for k, v in sorted(by_asset.items(), key=lambda kv: -kv[1])},
            "by_strategy": {k: {**v, "risk_pct": v["risk"] / E * 100} for k, v in by_strategy.items()},
            "open_risk": acct.open_risk(), "open_risk_pct": acct.open_risk() / E * 100, "drawdown_pct": acct.drawdown * 100}


def correlation_matrix(closes: Mapping[str, pd.Series], min_obs: int = 60) -> dict[tuple[str, str], float]:
    """Pearson correlation of log returns over the common index. Pairs with too few common observations are omitted (unknown, not zero)."""
    rets = {k: np.log(s.astype(float)).diff() for k, s in closes.items() if len(s) > 2}
    out: dict[tuple[str, str], float] = {}
    keys = sorted(rets)
    for i, a in enumerate(keys):
        for b in keys[i + 1:]:
            j = pd.concat([rets[a], rets[b]], axis=1, join="inner").dropna()
            if len(j) >= min_obs and j.iloc[:, 0].std() > 0 and j.iloc[:, 1].std() > 0:
                out[(a, b)] = float(np.corrcoef(j.iloc[:, 0], j.iloc[:, 1])[0, 1])
    return out


def corr_of(corr: Mapping[tuple[str, str], float], a: str, b: str) -> float:
    return 1.0 if a == b else corr.get((a, b), corr.get((b, a), 0.0))


def correlation_clusters(corr: Mapping[tuple[str, str], float], symbols: list[str], threshold: float) -> list[set[str]]:
    parent = {s: s for s in symbols}

    def find(x: str) -> str:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for (a, b), c in corr.items():
        if a in parent and b in parent and c >= threshold:
            parent[find(a)] = find(b)
    groups: dict[str, set[str]] = {}
    for s in symbols:
        groups.setdefault(find(s), set()).add(s)
    return sorted(groups.values(), key=lambda g: sorted(g))


def correlated_open(symbol: str, direction: int, positions: Mapping[str, Position], corr: Mapping[tuple[str, str], float], threshold: float) -> int:
    """Open positions in the same direction that are correlated with `symbol` at or above the threshold (the 'same bet twice' count)."""
    return sum(1 for s, p in positions.items() if s != symbol and np.sign(p.qty) == direction and corr_of(corr, symbol, s) >= threshold)
