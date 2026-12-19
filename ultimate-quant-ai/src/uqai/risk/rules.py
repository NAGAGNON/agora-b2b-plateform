"""Pure, dependency-free risk rules. Imported by the risk engine, the decision engine and the executor so that
the same definition protects every code path."""
from __future__ import annotations


def stop_only_tightens(direction: int, old_stop: float | None, new_stop: float, price: float | None = None) -> tuple[bool, str]:
    """A protective stop may only move TOWARDS the price (less risk). It may never be loosened to 'give the trade
    room', and never be placed on the wrong side of the market. Setting a stop where none exists is allowed.
    Returns (allowed, reason)."""
    if new_stop is None or new_stop != new_stop or new_stop <= 0:
        return False, "invalid stop price"
    if price is not None and ((direction > 0 and new_stop >= price) or (direction < 0 and new_stop <= price)):
        return False, "stop on the wrong side of the market"
    if old_stop is None:
        return True, "stop added"
    if (direction > 0 and new_stop < old_stop) or (direction < 0 and new_stop > old_stop):
        return False, f"refused: moving the stop from {old_stop} to {new_stop} would increase the risk"
    return True, "stop tightened" if new_stop != old_stop else "unchanged"
