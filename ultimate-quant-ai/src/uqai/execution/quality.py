"""Execution Quality Engine.

Before an order: is the market good enough to trade *this size* right now, and which order type fits (market / marketable
limit / passive limit / post-only)? After an order: how far did reality drift from the plan (slippage, fees, latency, fill
ratio)? Real measurements are stored and feed back into the cost estimates used by sizing and ranking.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np

from ..analysis.orderflow import walk_book
from ..config import RiskLimits
from ..data.db import Database
from ..exchanges.base import Capabilities, Level
from ..types import Order, OrderType, Side


@dataclass
class PreTrade:
    ok: bool
    reasons: list[str] = field(default_factory=list)
    spread_pct: float = float("nan")
    est_slippage_bps: float = float("nan")      # vs mid, for the full quantity walking the visible book
    est_avg_price: float = float("nan")
    fillable: float = 0.0                        # fraction of the quantity the visible book can absorb
    depth_ratio: float = float("nan")            # order notional / visible same-side notional
    book_age_s: float = float("nan")


@dataclass
class EntryPlan:
    type: OrderType
    price: float | None
    post_only: bool
    ttl_s: float
    tif: str = "GTC"
    reason: str = ""


def pre_trade(bids: list[Level], asks: list[Level], book_ts: int, now_ms: int, side: Side, qty: float, limits: RiskLimits,
              max_book_age_s: float = 15.0, max_depth_ratio: float = 0.25) -> PreTrade:
    """Pure function. Refuses empty / crossed / stale books, wide spreads, thin depth, and costs beyond the configured slippage limit."""
    pt = PreTrade(True)
    pt.book_age_s = (now_ms - book_ts) / 1000.0
    if not bids or not asks:
        pt.ok, pt.reasons = False, ["order book empty on one side"]
        return pt
    bid, ask = bids[0][0], asks[0][0]
    if bid <= 0 or ask <= 0 or bid >= ask:
        pt.ok, pt.reasons = False, [f"order book crossed or invalid (bid {bid:g} / ask {ask:g})"]
        return pt
    mid = (bid + ask) / 2
    pt.spread_pct = (ask - bid) / mid * 100
    if pt.book_age_s > max_book_age_s:
        pt.ok = False
        pt.reasons.append(f"order book {pt.book_age_s:.0f}s old (limit {max_book_age_s:.0f}s)")
    if pt.spread_pct > limits.max_spread_pct:
        pt.ok = False
        pt.reasons.append(f"spread {pt.spread_pct:.3f}% above {limits.max_spread_pct}%")
    levels = asks if side is Side.BUY else bids
    avg, got = walk_book(levels, qty)
    pt.fillable = got / qty if qty > 0 else 0.0
    if got <= 0 or not math.isfinite(avg):
        pt.ok = False
        pt.reasons.append("no liquidity on the side we need")
        return pt
    pt.est_avg_price = avg
    pt.est_slippage_bps = abs(avg - mid) / mid * 1e4
    if pt.fillable < 0.98:
        pt.ok = False
        pt.reasons.append(f"visible book absorbs only {pt.fillable:.0%} of the order")
    if pt.est_slippage_bps / 100.0 > limits.max_slippage_pct:
        pt.ok = False
        pt.reasons.append(f"expected slippage {pt.est_slippage_bps:.1f} bps above {limits.max_slippage_pct * 100:.0f} bps")
    visible = sum(p * q for p, q in levels)
    pt.depth_ratio = (qty * mid) / visible if visible > 0 else float("inf")
    if pt.depth_ratio > max_depth_ratio:
        pt.ok = False
        pt.reasons.append(f"order is {pt.depth_ratio:.0%} of the visible depth (limit {max_depth_ratio:.0%}): it would move the price")
    return pt


def plan_entry(*, passive: bool, side: Side, bid: float, ask: float, est_slippage_bps: float, caps: Capabilities, limits: RiskLimits,
               zone: tuple[float, float] | None = None, max_chase_bps: float = 15.0, ttl_s: float = 120.0, urgent_ttl_s: float = 15.0) -> EntryPlan:
    """Pick the order type. Passive setups (pullbacks, retests, mean reversion) rest a limit at the best passive price (inside the zone);
    momentum / breakout entries take liquidity if the book is cheap enough, otherwise cap the price with a marketable limit."""
    if passive:
        px = (min(bid, zone[1]) if zone else bid) if side is Side.BUY else (max(ask, zone[0]) if zone else ask)
        return EntryPlan(OrderType.LIMIT, px, bool(caps.post_only), ttl_s, reason="passive setup: resting limit at the best passive price, cancelled if not filled in time")
    cheap = est_slippage_bps / 100.0 <= limits.max_slippage_pct * 0.5
    if cheap and "market" in caps.order_types:
        return EntryPlan(OrderType.MARKET, None, False, urgent_ttl_s, reason=f"urgent setup, book is cheap ({est_slippage_bps:.1f} bps): market order")
    cap = ask * (1 + max_chase_bps / 1e4) if side is Side.BUY else bid * (1 - max_chase_bps / 1e4)
    return EntryPlan(OrderType.LIMIT, cap, False, urgent_ttl_s, reason=f"urgent setup, book is expensive ({est_slippage_bps:.1f} bps): marketable limit capped at {max_chase_bps:g} bps of chase")


def chased_too_far(side: Side, planned: float, current_mid: float, max_chase_bps: float) -> float:
    """Adverse drift from the planned entry in bps (positive = the market ran away from us)."""
    d = (current_mid - planned) / planned * 1e4
    return d if side is Side.BUY else -d


@dataclass
class Tca:
    client_id: str
    symbol: str
    side: str
    planned_px: float
    exec_px: float
    slippage_bps: float                  # positive = cost
    fee: float
    qty: float
    filled_qty: float
    fill_ratio: float
    latency_ms: float
    kind: str


def tca(order: Order, planned_px: float, latency_ms: float, kind: str = "entry") -> Tca:
    """Post-trade analysis of one order against its plan."""
    ex = order.avg_price if order.filled_qty > 0 else float("nan")
    sign = 1.0 if order.side is Side.BUY else -1.0
    slip = (ex - planned_px) / planned_px * 1e4 * sign if planned_px and math.isfinite(ex) else float("nan")
    return Tca(order.client_id, order.symbol, order.side.value, planned_px, ex, slip, order.fee, order.qty, order.filled_qty,
               order.filled_qty / order.qty if order.qty else 0.0, latency_ms, kind)


class ExecutionLog:
    """Persists TCA rows and answers 'what does it really cost me to trade here?' for the cost model."""

    def __init__(self, db: Database):
        self.db = db
        db.execute("CREATE TABLE IF NOT EXISTS exec_quality(client_id TEXT PRIMARY KEY, ts INTEGER, symbol TEXT, side TEXT, kind TEXT, planned_px REAL, exec_px REAL, "
                   "slippage_bps REAL, fee REAL, qty REAL, filled_qty REAL, fill_ratio REAL, latency_ms REAL)")

    def record(self, t: Tca, ts: int) -> None:
        self.db.execute("INSERT OR REPLACE INTO exec_quality VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (t.client_id, ts, t.symbol, t.side, t.kind, t.planned_px, None if not math.isfinite(t.exec_px) else t.exec_px,
                         None if not math.isfinite(t.slippage_bps) else t.slippage_bps, t.fee, t.qty, t.filled_qty, t.fill_ratio, t.latency_ms))

    def recent_slippage_bps(self, symbol: str | None = None, kind: str | None = None, n: int = 50, min_n: int = 5) -> float | None:
        """75th percentile of real slippage (cost positive), or None until there are enough observations."""
        q, p = "SELECT slippage_bps s FROM exec_quality WHERE slippage_bps IS NOT NULL", []
        if symbol:
            q, p = q + " AND symbol=?", p + [symbol]
        if kind:
            q, p = q + " AND kind=?", p + [kind]
        rows = self.db.query(q + " ORDER BY ts DESC LIMIT ?", p + [n])
        if len(rows) < min_n:
            return None
        return float(np.percentile([r["s"] for r in rows], 75))

    def summary(self) -> dict[str, float]:
        r = self.db.one("SELECT COUNT(*) n, AVG(slippage_bps) slip, AVG(fill_ratio) fr, AVG(latency_ms) lat, SUM(fee) fees FROM exec_quality") or {}
        return {k: (v if v is not None else 0.0) for k, v in r.items()}
