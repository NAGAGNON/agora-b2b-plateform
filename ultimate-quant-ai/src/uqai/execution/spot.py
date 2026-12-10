"""Spot Engine: what is specific to buying and holding coins outright.

Execution itself (orders, stops, reconciliation) lives in `ExecutionEngine`; this layer answers spot questions: can this account
afford to trade this pair at all within its risk limits, what do we hold, and what have the spot trades earned net of every cost.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np

from ..config import CostConfig, RiskLimits
from ..costs import estimate_round_trip
from ..data.db import Database
from ..portfolio import Portfolio
from ..types import Instrument, MarketType


@dataclass
class Feasibility:
    ok: bool
    min_equity: float             # smallest equity that can fund the minimum order inside the risk limits at this stop
    notional_at_risk_budget: float
    reasons: list[str]


def feasibility(inst: Instrument, price: float, stop_pct: float, equity: float, limits: RiskLimits, costs: CostConfig, spread_pct: float = 0.05) -> Feasibility:
    """Small-capital check: with this equity, this stop distance and these costs, is the minimum order inside the risk budget?
    (The scanner uses it to drop pairs that a small account cannot trade without breaking its own limits.)"""
    reasons: list[str] = []
    if inst.market_type is not MarketType.SPOT:
        return Feasibility(False, float("inf"), 0.0, ["not a spot instrument"])
    stop_dist = price * stop_pct / 100.0
    cost = estimate_round_trip(inst, spread_pct, costs, exit_is_stop=True).in_price(price)
    if stop_dist <= 0 or cost / stop_dist > limits.max_cost_to_risk:
        return Feasibility(False, float("inf"), 0.0, [f"costs ({cost / price * 100:.2f}% round trip) are {cost / max(stop_dist, 1e-12):.0%} of a {stop_pct:g}% stop (limit {limits.max_cost_to_risk:.0%})"])
    risk_per_unit = stop_dist + cost
    min_qty = max(inst.min_qty, max(inst.min_notional, limits.min_order_notional_eur) / price)
    min_risk_money = min_qty * risk_per_unit
    min_equity = min_risk_money / (limits.risk_per_trade_pct / 100.0)
    budget = equity * limits.risk_per_trade_pct / 100.0
    qty = inst.floor_qty(budget / risk_per_unit)
    notional = qty * price
    if qty < min_qty or notional < max(inst.min_notional, limits.min_order_notional_eur):
        reasons.append(f"risk budget {budget:.2f} buys {qty:g} but the minimum order is {min_qty:g} ({min_qty * price:.2f}): needs about {min_equity:.0f} of equity at this stop")
    if notional > equity * limits.max_exposure_per_asset_pct / 100.0:
        reasons.append("position would exceed the per-asset exposure limit")
    return Feasibility(not reasons, min_equity, notional, reasons)


class SpotEngine:
    def __init__(self, portfolio: Portfolio, db: Database, instruments: dict[str, Instrument]):
        self.pf, self.db, self.inst = portfolio, db, instruments

    def holdings(self) -> list[dict[str, Any]]:
        out = []
        for sym, p in self.pf.positions.items():
            i = self.inst.get(sym)
            if i is None or i.market_type is not MarketType.SPOT:
                continue
            mk = self.pf.marks.get(sym, p.avg_price)
            out.append({"symbol": sym, "asset": i.base, "qty": p.qty, "avg_price": p.avg_price, "mark": mk, "value": p.qty * mk, "unrealized": p.unrealized(mk),
                        "stop": p.stop, "targets": list(p.targets), "strategy": p.strategy_id, "managed": p.managed, "opened_ts": p.opened_ts})
        return sorted(out, key=lambda h: -h["value"])

    def net_performance(self, since_ts: int | None = None, modes: tuple[str, ...] | None = None) -> dict[str, Any]:
        """Closed spot trades only, net of fees. Exploratory trades are reported separately (they exist to gather evidence, not to earn)."""
        spot = [s for s, i in self.inst.items() if i.market_type is MarketType.SPOT]
        if not spot:
            return summarize_trades([])
        q = f"SELECT * FROM trades WHERE symbol IN ({','.join('?' * len(spot))})"
        p: list[Any] = list(spot)
        if since_ts is not None:
            q, p = q + " AND exit_ts >= ?", p + [since_ts]
        if modes:
            q, p = q + f" AND mode IN ({','.join('?' * len(modes))})", p + list(modes)
        rows = self.db.query(q, p)
        return summarize_trades(rows)


def summarize_trades(rows: list[dict[str, Any]]) -> dict[str, Any]:
    if not rows:
        return {"trades": 0, "net_pnl": 0.0, "fees": 0.0}
    pnl = np.array([r["pnl"] for r in rows], float)
    r_m = np.array([r["r_mult"] or 0.0 for r in rows], float)
    wins, losses = pnl[pnl > 0], pnl[pnl < 0]
    return {"trades": len(rows), "net_pnl": float(pnl.sum()), "fees": float(sum(r["fees"] or 0.0 for r in rows)), "win_rate": float((pnl > 0).mean()),
            "avg_win": float(wins.mean()) if len(wins) else 0.0, "avg_loss": float(losses.mean()) if len(losses) else 0.0,
            "profit_factor": float(wins.sum() / -losses.sum()) if len(losses) and losses.sum() < 0 else (float("inf") if len(wins) else 0.0),
            "expectancy_r": float(r_m.mean()), "exploratory": int(sum(1 for r in rows if r["exploratory"])),
            "by_strategy": {k: float(sum(r["pnl"] for r in rows if r["strategy"] == k)) for k in sorted({r["strategy"] for r in rows})}}
