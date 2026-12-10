"""Derivatives Engine: access gates, liquidation watch and funding for perpetual / futures positions.

REAL derivatives are OFF by default and stay blocked until ALL of these hold - the human's explicit switches, the venue's real
capabilities, a key that cannot withdraw, and statistical validation. In PAPER mode the simulator may be used freely to test
strategies. The bundled Kraken adapter is spot-only, so a real derivatives venue does not exist in this build: that is reported as a
blocker, never papered over. Spot capital never covers a derivative position (see `Portfolio.account_for`).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np

from ..config import LiveConfig, RiskLimits
from ..exchanges.base import Capabilities
from ..portfolio import Portfolio
from ..types import Instrument, Mode


@dataclass
class Eligibility:
    allowed: bool
    blockers: list[str] = field(default_factory=list)
    paper_only: bool = False


def eligibility(mode: Mode, live: LiveConfig, caps: Capabilities, *, authorised: bool = False, validated_strategies: int = 0, key_cannot_withdraw: bool = False) -> Eligibility:
    """May derivatives be used in this mode on this venue? Paper: yes on the simulator. Real: only with every gate open."""
    if mode in (Mode.RESEARCH, Mode.BACKTEST):
        return Eligibility(True, paper_only=True)
    if mode is Mode.PAPER:
        return Eligibility(True, paper_only=True) if (caps.simulated or caps.perpetual or caps.futures) else Eligibility(False, [f"{caps.name} offers no derivative market and is not a simulator"])
    b: list[str] = []
    if mode is not Mode.LIVE_DERIVATIVES:
        b.append("derivatives need the LIVE_DERIVATIVES mode")
    if not live.derivatives_enabled:
        b.append("live derivatives are disabled in the configuration (default)")
    if not live.derivatives_jurisdiction_confirmed:
        b.append("you have not confirmed that derivatives are legal for you and that your account is eligible")
    if caps.simulated:
        b.append("this venue is a simulation")
    if not (caps.perpetual or caps.futures or caps.margin):
        b.append(f"{caps.name} adapter has no derivative or margin support (spot only)")
    if not caps.private_api:
        b.append("no private API")
    if not authorised:
        b.append("no valid explicit human authorisation for live derivatives")
    if not key_cannot_withdraw:
        b.append("the API key is not proven to be without withdrawal rights")
    if validated_strategies <= 0:
        b.append("no strategy has passed statistical validation")
    return Eligibility(not b, b)


@dataclass
class LiquidationAlert:
    symbol: str
    kind: str                          # "reduce" | "close"
    reason: str
    distance_to_liq_pct: float
    stop_multiple: float


def liquidation_watch(portfolio: Portfolio, instruments: dict[str, Instrument], limits: RiskLimits) -> list[LiquidationAlert]:
    """For every managed derivative position: how many stop-distances separate the price from liquidation? The Risk Engine demands
    `min_liq_distance_mult` at entry; here we act when that cushion erodes (margin shrinks with losses, funding, fee drift)."""
    out: list[LiquidationAlert] = []
    for sym, pos in portfolio.positions.items():
        inst = instruments.get(sym)
        if inst is None or not inst.market_type.is_derivative or not pos.managed or pos.liquidation_price is None:
            continue
        mk = portfolio.marks.get(sym, pos.avg_price)
        d_liq = abs(mk - pos.liquidation_price)
        d_stop = abs(mk - pos.stop) if pos.stop is not None else float("nan")
        pct = d_liq / mk * 100
        crossed = (pos.qty > 0 and mk <= pos.liquidation_price) or (pos.qty < 0 and mk >= pos.liquidation_price)
        if crossed:
            out.append(LiquidationAlert(sym, "close", "price is at / beyond the liquidation price", 0.0, 0.0))
        elif np.isfinite(d_stop) and d_stop > 0:
            mult = d_liq / d_stop
            if mult < 1.5:
                out.append(LiquidationAlert(sym, "close", f"liquidation only {mult:.1f} stop-distances away: closing before the exchange does it for us", pct, mult))
            elif mult < 0.7 * limits.min_liq_distance_mult:
                out.append(LiquidationAlert(sym, "reduce", f"liquidation cushion eroded to {mult:.1f} stop-distances (entry required {limits.min_liq_distance_mult:g})", pct, mult))
        elif pct < 3.0:
            out.append(LiquidationAlert(sym, "close", f"no stop and liquidation only {pct:.1f}% away", pct, 0.0))
    return out


async def enforce(alerts: list[LiquidationAlert], engine: Any) -> list[str]:
    """Act on the alerts through the execution engine (reduce-only exits)."""
    acts = []
    for a in alerts:
        res = await engine.close_position(a.symbol, a.reason, fraction=1.0 if a.kind == "close" else 0.5, code="liquidation_risk")
        acts.append(f"{a.symbol}: {a.kind} -> {res.status}")
    return acts


def accrue_funding(portfolio: Portfolio, paper: Any, rates: dict[str, float]) -> dict[str, float]:
    """Paper only: charge funding at REAL published rates supplied by a data provider (never invented). Returns payments by symbol."""
    paid: dict[str, float] = {}
    for sym, rate in rates.items():
        amt = paper.apply_funding(sym, rate)
        if amt:
            portfolio.add_funding(sym, amt)
            paid[sym] = amt
    return paid
