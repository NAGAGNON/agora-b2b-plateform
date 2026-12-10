"""Risk Engine - independent of strategies, models and the learning engine.

It imports only types, configuration, the cost model and pure derivatives maths. It receives an `OrderIntent`
(what somebody wants to do) and an `AccountSnapshot` (what the exchange says we have) and answers with a
`RiskVerdict`: approved or not, the exact quantity, and every reason. Nothing it decides can be overridden by a
strategy, a model or a mode; limits come from the frozen `RiskLimits`.

Sizing: qty = risk_money / (|entry - stop| + round-trip costs). Rounded DOWN to the lot step, never up. The
tightest of the risk, exposure, cash, open-risk, per-asset and daily-budget constraints binds. If the instrument
minimum would force more risk than allowed, the trade is refused instead of rounded up.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from .. import derivs_math as dm
from ..config import CostConfig, RiskLimits
from ..costs import CostEstimate, estimate_round_trip
from ..data.db import Database
from ..types import AccountSnapshot, Instrument, MarketType, Position, RiskMode
from .killswitch import KillSwitch
from .rules import stop_only_tightens

MODE_MULT = {RiskMode.DEFENSIVE: 0.5, RiskMode.NORMAL: 1.0, RiskMode.OPPORTUNITY: 1.5, RiskMode.HALT: 0.0}


@dataclass
class OrderIntent:
    ts: int
    symbol: str
    instrument: Instrument
    direction: int
    entry_price: float
    stop: float
    targets: tuple[float, ...]
    strategy_id: str
    passive: bool = False
    risk_scale: float = 1.0                    # from the decision engine (strategy budget x adaptive mode); can only lower the risk
    spread_pct: float = 0.05
    data_age_s: float = 0.0
    atr_pct_1h: float | None = None
    exploratory: bool = False
    leverage: float = 1.0
    fees: tuple[float, float] | None = None    # real (maker, taker) of the account when known
    expected_slippage_bps: float | None = None
    funding_rate: float | None = None
    correlated_open: int = 0                   # same-direction open positions inside this symbol's correlation cluster
    pending_entries: int = 0                   # entry orders already in flight


@dataclass
class RiskVerdict:
    approved: bool
    mode: RiskMode
    qty: float = 0.0
    notional: float = 0.0
    risk_money: float = 0.0
    risk_pct: float = 0.0
    cost: CostEstimate | None = None
    binding: str = ""
    reasons: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    liquidation_price: float | None = None
    margin: float = 0.0

    def explain(self) -> str:
        if self.approved:
            return f"approved {self.qty:g} ({self.notional:.2f} notional), risk {self.risk_money:.2f} = {self.risk_pct:.3f}% of equity, bound by {self.binding}; mode {self.mode.value}"
        return "refused: " + "; ".join(self.reasons)


class RiskEngine:
    def __init__(self, limits: RiskLimits, costs: CostConfig, db: Database | None = None, kill: KillSwitch | None = None, derivatives_allowed: bool = False):
        limits.validate()
        self.limits, self.costs, self.db, self.kill = limits, costs, db, kill
        self.derivatives_allowed = derivatives_allowed
        self.consecutive_errors = 0
        self._fingerprint = limits.fingerprint()
        self.latch: dict[str, Any] | None = db.kv_get("risk_latch") if db is not None else None

    # ------------------------------------------------------------------ integrity
    def limits_intact(self) -> bool:
        return self.limits.fingerprint() == self._fingerprint

    # ------------------------------------------------------------------ latch / modes
    def _set_latch(self, kind: str, reason: str, ts: int) -> None:
        if self.latch is None:
            self.latch = {"kind": kind, "reason": reason, "ts": ts}
            if self.db is not None:
                self.db.kv_set("risk_latch", self.latch)
                self.db.execute("INSERT INTO risk_events(ts, level, kind, detail) VALUES (?,?,?,?)", (ts, "HALT", kind, reason))

    def reset_latch(self, actor: str, note: str) -> bool:
        """Manual reset of a HALT latch (drawdown / errors / manual). Loss-limit latches also clear by themselves at the next day/week."""
        if not note.strip():
            raise ValueError("a note is required to reset a HALT")
        had = self.latch is not None
        self.latch = None
        self.consecutive_errors = 0
        if self.db is not None:
            self.db.kv_set("risk_latch", None)
            self.db.audit(actor, "risk_halt_reset", {"note": note, "had_latch": had})
        return had

    def record_error(self, ts: int, what: str) -> None:
        self.consecutive_errors += 1
        if self.db is not None:
            self.db.execute("INSERT INTO risk_events(ts, level, kind, detail) VALUES (?,?,?,?)", (ts, "WARN", "execution_error", what))
        if self.consecutive_errors >= self.limits.max_consecutive_errors:
            self._set_latch("errors", f"{self.consecutive_errors} consecutive execution errors (last: {what})", ts)

    def record_success(self) -> None:
        self.consecutive_errors = 0

    def loss_pct(self, acct: AccountSnapshot) -> tuple[float, float]:
        """(daily, weekly) loss as % of the equity at the start of the period, counting unrealised PnL. Gains give 0."""
        d = max(0.0, (acct.day_start_equity - acct.equity) / acct.day_start_equity * 100) if acct.day_start_equity > 0 else 0.0
        w = max(0.0, (acct.week_start_equity - acct.equity) / acct.week_start_equity * 100) if acct.week_start_equity > 0 else 0.0
        return d, w

    def assess_mode(self, acct: AccountSnapshot, ts: int, opportunity_eligible: bool = False) -> RiskMode:
        lim = self.limits
        day, week = self.loss_pct(acct)
        dd = acct.drawdown * 100
        if self.latch is not None and self.latch["kind"] in ("daily", "weekly"):
            if self.latch["kind"] == "daily" and ts // 86_400_000 > self.latch["ts"] // 86_400_000:
                self.reset_latch("system", "new trading day")
            elif self.latch["kind"] == "weekly" and ts // 604_800_000 > self.latch["ts"] // 604_800_000:
                self.reset_latch("system", "new trading week")
        if dd >= lim.drawdown_halt_pct:
            self._set_latch("drawdown", f"drawdown {dd:.1f}% >= halt threshold {lim.drawdown_halt_pct}%", ts)
        if day >= lim.daily_loss_limit_pct:
            self._set_latch("daily", f"daily loss {day:.2f}% >= {lim.daily_loss_limit_pct}%", ts)
        if week >= lim.weekly_loss_limit_pct:
            self._set_latch("weekly", f"weekly loss {week:.2f}% >= {lim.weekly_loss_limit_pct}%", ts)
        if self.latch is not None or (self.kill is not None and self.kill.active):
            return RiskMode.HALT
        if dd >= lim.drawdown_review_pct or day >= 0.6 * lim.daily_loss_limit_pct:
            return RiskMode.DEFENSIVE
        if opportunity_eligible and dd < 1.0 and day == 0.0:
            return RiskMode.OPPORTUNITY
        return RiskMode.NORMAL

    def risk_pct_for(self, mode: RiskMode, acct: AccountSnapshot, risk_scale: float = 1.0) -> float:
        lim = self.limits
        dd_factor = float(np.clip(1.0 - acct.drawdown * 100 / lim.drawdown_halt_pct, 0.0, 1.0))      # risk shrinks as drawdown grows
        pct = lim.risk_per_trade_pct * MODE_MULT[mode] * dd_factor * float(np.clip(risk_scale, 0.0, 1.0))
        return float(min(pct, lim.risk_ordinary_cap_pct, lim.risk_hard_cap_pct))

    # ------------------------------------------------------------------ entry validation + sizing
    def size_and_validate(self, it: OrderIntent, acct: AccountSnapshot, opportunity_eligible: bool = False) -> RiskVerdict:
        lim, inst = self.limits, it.instrument
        mode = self.assess_mode(acct, it.ts, opportunity_eligible)
        v = RiskVerdict(False, mode)
        rej = v.reasons
        if not self.limits_intact():
            rej.append("risk limits fingerprint changed at runtime: refusing everything")
        if mode is RiskMode.HALT:
            rej.append("HALT: " + (self.latch["reason"] if self.latch else "kill switch active"))
        if not acct.certain:
            rej.append(f"account state uncertain ({acct.certain_reason or 'not reconciled'})")
        if acct.equity <= 0:
            rej.append("no equity")
        if it.data_age_s > lim.max_data_age_s:
            rej.append(f"market data {it.data_age_s:.0f}s old (limit {lim.max_data_age_s:.0f}s)")
        if inst.status != "online":
            rej.append(f"instrument status {inst.status}")
        if it.direction < 0 and inst.market_type is MarketType.SPOT:
            rej.append("cannot sell short on spot")
        if inst.market_type.is_derivative:
            if not self.derivatives_allowed:
                rej.append("derivatives trading is not enabled")
            if it.leverage > min(lim.max_leverage, max(inst.max_leverage, 1.0)) + 1e-9:
                rej.append(f"leverage {it.leverage:g}x above the limit {min(lim.max_leverage, inst.max_leverage):g}x")
        elif it.leverage > 1.0:
            rej.append("leverage requested on a spot instrument")
        if it.spread_pct > lim.max_spread_pct:
            rej.append(f"spread {it.spread_pct:.3f}% above {lim.max_spread_pct}%")
        if it.expected_slippage_bps is not None and it.expected_slippage_bps / 100 > lim.max_slippage_pct:
            rej.append(f"expected slippage {it.expected_slippage_bps / 100:.2f}% above {lim.max_slippage_pct}%")
        if it.atr_pct_1h is not None and it.atr_pct_1h > lim.extreme_vol_atr_pct:
            rej.append(f"extreme volatility (1h ATR {it.atr_pct_1h:.1f}% of price)")
        n_open = len(acct.positions) + it.pending_entries
        if n_open >= lim.max_positions:
            rej.append(f"{n_open} positions/entries already at the maximum {lim.max_positions}")
        if it.correlated_open >= lim.max_correlated_positions:
            rej.append(f"{it.correlated_open} correlated positions already open (max {lim.max_correlated_positions})")
        d, entry, stop = it.direction, it.entry_price, it.stop
        if not (np.isfinite(entry) and np.isfinite(stop) and entry > 0 and stop > 0):
            rej.append("entry/stop not finite")
        elif (d > 0 and stop >= entry) or (d < 0 and stop <= entry):
            rej.append("stop is not on the losing side of the entry")
        if rej:
            return v

        cost = estimate_round_trip(inst, it.spread_pct, self.costs, entry_passive=it.passive, exit_is_stop=True, slippage_bps=it.expected_slippage_bps,
                                   fees=it.fees, funding_rate=it.funding_rate, hold_hours=24.0, direction=d)
        v.cost = cost
        stop_dist, cost_px = abs(entry - stop), cost.in_price(entry)
        if cost_px / stop_dist > lim.max_cost_to_risk:
            rej.append(f"round-trip costs {cost_px / entry * 100:.2f}% are {cost_px / stop_dist:.0%} of the stop distance (limit {lim.max_cost_to_risk:.0%}): the stop is thinner than the costs")
            return v
        risk_u = stop_dist + cost_px                                   # money lost per unit when the stop is hit, costs included
        E = acct.equity
        pct = self.risk_pct_for(mode, acct, it.risk_scale)
        risk_money = E * pct / 100.0
        if risk_money <= 0:
            rej.append("risk budget is zero in the current mode / drawdown")
            return v

        gross = acct.gross_exposure()
        sym_notional = abs(acct.positions[it.symbol].qty) * acct.marks.get(it.symbol, entry) if it.symbol in acct.positions else 0.0
        sym_risk = (abs(acct.positions[it.symbol].qty) * abs(acct.positions[it.symbol].avg_price - (acct.positions[it.symbol].stop or acct.positions[it.symbol].avg_price))
                    if it.symbol in acct.positions else 0.0)
        day_pct, _ = self.loss_pct(acct)
        daily_left = max(0.0, (lim.daily_loss_limit_pct - day_pct) / 100.0 * (acct.day_start_equity or E))
        lev = max(1.0, it.leverage)
        cash_free = max(0.0, acct.cash - lim.min_cash_buffer_pct / 100.0 * E)
        caps = {
            "risk budget": risk_money / risk_u,
            "open-risk cap": max(0.0, lim.max_open_risk_pct / 100.0 * E - acct.open_risk()) / risk_u,
            "per-asset risk cap": max(0.0, lim.max_risk_per_asset_pct / 100.0 * E - sym_risk) / risk_u,
            "per-asset exposure cap": max(0.0, lim.max_exposure_per_asset_pct / 100.0 * E - sym_notional) / entry,
            "gross exposure cap": max(0.0, lim.max_gross_exposure_pct / 100.0 * E * (1.0 if lev <= 1.0 else lev) - gross) / entry,
            "daily loss budget": daily_left / risk_u,
        }
        if inst.market_type is MarketType.SPOT:
            caps["available cash"] = cash_free / (entry * (1.0 + (inst.taker_fee if it.fees is None else it.fees[1]) + 0.001))
        else:
            caps["available margin"] = cash_free * lev / (entry * (1.0 + 0.001))
        if it.atr_pct_1h is not None and it.atr_pct_1h > 0.5 * lim.extreme_vol_atr_pct:
            caps["volatility scaling"] = 0.5 * risk_money / risk_u
            v.notes.append("elevated volatility: quantity halved")
        binding, qty_raw = min(caps.items(), key=lambda kv: kv[1])
        qty = inst.floor_qty(qty_raw)                                  # always DOWN
        v.binding = binding
        notional = qty * entry
        if qty <= 0 or qty < inst.min_qty - 1e-15:
            rej.append(f"quantity {qty_raw:.8f} below the instrument minimum {inst.min_qty:g} (binding constraint: {binding})")
            return v
        min_notional = max(inst.min_notional, lim.min_order_notional_eur)
        if notional < min_notional:
            rej.append(f"order value {notional:.2f} below the minimum {min_notional:.2f} (binding constraint: {binding}); the capital cannot fund this trade within the risk limits")
            return v
        actual_risk = qty * risk_u
        if actual_risk > E * lim.risk_hard_cap_pct / 100.0 + 1e-9 or actual_risk > risk_money * (1 + 1e-9) + 1e-9:
            rej.append("internal check failed: sized risk exceeds the allowed risk")        # defence in depth: must never happen
            return v
        if binding != "risk budget" and actual_risk < 0.5 * risk_money:
            rej.append(f"'{binding}' cuts the trade to {actual_risk / risk_money:.0%} of its intended risk: not worth taking")
            return v
        if inst.market_type.is_derivative:
            liq = dm.liquidation_price(d, entry, lev, taker_fee=inst.taker_fee)
            v.liquidation_price, v.margin = liq, dm.initial_margin(qty, entry, lev)
            if liq is not None and abs(entry - liq) < lim.min_liq_distance_mult * stop_dist:
                rej.append(f"liquidation price {liq:.2f} is only {abs(entry - liq) / stop_dist:.1f} stop distances away (need >= {lim.min_liq_distance_mult:g})")
                return v
            if v.margin > cash_free + 1e-9:
                rej.append(f"margin {v.margin:.2f} exceeds free cash {cash_free:.2f}")
                return v
        v.approved, v.qty, v.notional = True, qty, notional
        v.risk_money, v.risk_pct = actual_risk, actual_risk / E * 100.0
        if it.exploratory:
            v.notes.append("exploratory trade: paper evidence collection")
        return v

    # ------------------------------------------------------------------ exits and stop changes are never blocked by HALT, only sanity-checked
    def validate_exit(self, pos: Position | None, qty: float, reduce_only: bool = True) -> tuple[bool, str]:
        if pos is None or pos.qty == 0:
            return False, "no position to reduce"
        if not reduce_only:
            return False, "exit orders must be reduce-only"
        if qty <= 0 or qty > abs(pos.qty) * (1 + 1e-9):
            return False, f"exit quantity {qty:g} exceeds the position {abs(pos.qty):g}"
        return True, "ok"

    def validate_stop_update(self, pos: Position, new_stop: float, price: float) -> tuple[bool, str]:
        return stop_only_tightens(1 if pos.qty > 0 else -1, pos.stop, new_stop, price)

    def to_json(self) -> str:
        return json.dumps({"latch": self.latch, "errors": self.consecutive_errors, "limits": self._fingerprint})
