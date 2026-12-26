"""Pure derivatives arithmetic (linear, quote-margined perpetuals). No I/O, fully unit-tested."""
from __future__ import annotations


def initial_margin(qty: float, price: float, leverage: float) -> float:
    return abs(qty) * price / max(leverage, 1.0)


def liquidation_price(direction: int, entry: float, leverage: float, maint_margin_rate: float = 0.005, taker_fee: float = 0.0005) -> float | None:
    """Isolated-margin liquidation price. At leverage 1 a long cannot be liquidated (returns None)."""
    if leverage <= 1.0:
        if direction > 0:
            return None                       # fully collateralised long
        return entry * (2.0 - maint_margin_rate - taker_fee)    # short at 1x: price would have to ~double
    if direction > 0:
        return entry * (1.0 - 1.0 / leverage + maint_margin_rate + taker_fee)
    return entry * (1.0 + 1.0 / leverage - maint_margin_rate - taker_fee)


def funding_payment(qty: float, mark: float, rate: float) -> float:
    """Cash flow for the position holder over one funding interval. >0 = receives, <0 = pays.
    Positive rate: longs pay shorts."""
    return -qty * mark * rate


def pnl(qty: float, entry: float, mark: float) -> float:
    return qty * (mark - entry)


def margin_ratio(equity_in_position: float, notional: float) -> float:
    return equity_in_position / notional if notional > 0 else float("inf")
