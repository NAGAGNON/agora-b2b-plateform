"""Emulated ("ghost") protective stop: the rules, as pure functions on plain data.

WHAT THIS IS - and what it is NOT
---------------------------------
A venue that cannot hold a stop order (the Kraken CLI paper account has only market and limit orders) is given an *emulated* stop: the level is
stored by us, compared with the prices WE observe, and when it is crossed a simulated market exit is requested. That is all it is.

    It is NOT a protection that is guaranteed in real conditions. It is not an order resting on an exchange.
    * it sees only the prices it is given (one quote per cycle and the closed 5-minute candles): a spike between two observations can be missed
      by the quote check (the candle check narrows that, it does not close it);
    * it does nothing while the bot is stopped, crashed or blind; on restart it can only look back at the candles it is fed;
    * the exit is a market order: after a gap it fills where the market is, not at the stop level.
    Every journal line, status text and capability flag that concerns it says "EMULATED".

This module is part of the Risk Engine's package: it imports nothing but plain types, knows nothing about any exchange, and cannot send an order.
The adapter that owns the position persists the stops, calls these functions, and performs the (simulated) exit they ask for.

Consistency with the internal PaperExchange (tests/test_ghost_stop.py proves it, same inputs -> same numbers):
  * a closed candle triggers a SELL stop when its low <= trigger; the reference is min(open, trigger), so a gap through the stop is paid at the open;
  * the modelled exit price is reference * (1 -/+ stop_slippage_bps) (same 12 bps default as PaperExchange.stop_slip_bps);
  * a candle counts only if it opened at or after the stop was created.
Quote observations are the extra rule this venue needs: a SELL stop triggers when the observed bid <= trigger, reference = min(bid, trigger).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from ..types import Side

ARMED, TRIGGERED, EXECUTED, CANCELED = "ARMED", "TRIGGERED", "EXECUTED", "CANCELED"

HONESTY = ("EMULATED stop: watched by this bot only while it runs, on sampled prices (one quote per cycle + closed 5m candles). It is not a venue order, "
           "gives no guarantee in real conditions, can miss a spike, and fills at the market after a gap.")


@dataclass(frozen=True)
class GhostPolicy:
    stop_slippage_bps: float = 12.0
    max_quote_age_s: float = 90.0
    safety_grace_s: float = 300.0

    def __post_init__(self) -> None:
        if not (0.0 <= self.stop_slippage_bps <= 200.0) or self.max_quote_age_s <= 0 or self.safety_grace_s <= 0:
            raise ValueError("invalid ghost stop policy")


@dataclass
class GhostStop:
    stop_id: str                               # also the exchange_id the execution engine sees ("G-...")
    client_id: str
    symbol: str
    side: str                                  # side of the EXIT order: "sell" protects a long, "buy" a short
    qty: float
    trigger: float
    created_ts: int
    userref: int | None = None
    strategy_id: str = ""
    parent_id: str | None = None
    state: str = ARMED
    last_seen_ts: int = 0                      # last time a fresh quote was evaluated against it
    blind_since_ts: int | None = None          # explicit safety state: no usable observation since this instant
    trigger_ts: int | None = None
    trigger_source: str = ""                   # "quote" | "candle" | "safety"
    trigger_ref: float = 0.0                   # market reference at the trigger (min(bid, trigger) / min(open, trigger))
    model_exit_px: float = 0.0                 # modelled exit price: reference with slippage
    gap: bool = False                          # the market was already beyond the stop level
    exec_attempts: int = 0
    exec_seq_before: int = 0                   # CLI sequence number before the exit was sent (resolves an unknown outcome without resending)
    exec_unknown: bool = False
    exec_qty: float = 0.0                      # quantity of the exit being attempted (what is held may be less than the stop's qty)

    def to_dict(self) -> dict[str, Any]:
        return dict(vars(self))

    @staticmethod
    def from_dict(d: dict[str, Any]) -> "GhostStop":
        return GhostStop(**d)

    @property
    def is_sell(self) -> bool:
        return self.side == Side.SELL.value


@dataclass(frozen=True)
class Verdict:
    action: str                                # none | hold | trigger | stale | safety_exit
    ref: float = 0.0
    model_px: float = 0.0
    gap: bool = False
    source: str = ""
    reason: str = ""


NONE = Verdict("none")


def model_exit_price(side: str, ref: float, policy: GhostPolicy) -> float:
    slip = policy.stop_slippage_bps / 1e4
    return ref * (1 - slip) if side == Side.SELL.value else ref * (1 + slip)


def validate_new_stop(side: str, trigger: float, bid: float | None, ask: float | None, tick: float) -> tuple[bool, str]:
    """A stop must sit on the protective side of the market, else it would fire the moment it is armed (the engine then closes the position
    explicitly, as it does for a real stop already breached). Unknown prices are not guessed: the stop is refused."""
    if trigger is None or trigger <= 0:
        return False, "stop level missing or not positive"
    if not bid or not ask or bid <= 0 or ask < bid:
        return False, "no usable quote: an emulated stop is not armed blind"
    if side == Side.SELL.value and trigger >= bid:
        return False, f"sell stop {trigger:g} is not below the bid {bid:g}"
    if side == Side.BUY.value and trigger <= ask:
        return False, f"buy stop {trigger:g} is not above the ask {ask:g}"
    return True, "ok"


def _fresh(quote_ts: int | None, now: int, policy: GhostPolicy, bid: float | None, ask: float | None) -> bool:
    if not bid or not ask or bid <= 0 or ask < bid or not quote_ts:
        return False
    return (now - quote_ts) / 1000.0 <= policy.max_quote_age_s


def observe_quote(stop: GhostStop, bid: float | None, ask: float | None, quote_ts: int | None, now: int, policy: GhostPolicy) -> Verdict:
    """One observation of the market. Mutates only the stop's safety bookkeeping (last_seen / blind_since)."""
    if stop.state != ARMED:
        return NONE
    if not _fresh(quote_ts, now, policy, bid, ask):
        if stop.blind_since_ts is None:
            stop.blind_since_ts = now
            return Verdict("stale", reason="no fresh quote: the emulated stop is BLIND (entries blocked, safety timer started)")
        if (now - stop.blind_since_ts) / 1000.0 >= policy.safety_grace_s:
            return Verdict("safety_exit", source="safety",
                           reason=f"blind for {(now - stop.blind_since_ts) / 1000:.0f}s (>= {policy.safety_grace_s:g}s): an unwatched stop protects nothing, position is closed in simulation")
        return Verdict("stale", reason="still blind")
    stop.blind_since_ts = None
    stop.last_seen_ts = now
    assert bid is not None and ask is not None
    if stop.is_sell and bid <= stop.trigger:
        ref = min(bid, stop.trigger)
        return Verdict("trigger", ref, model_exit_price(stop.side, ref, policy), bid < stop.trigger, "quote", f"bid {bid:g} <= stop {stop.trigger:g}")
    if (not stop.is_sell) and ask >= stop.trigger:
        ref = max(ask, stop.trigger)
        return Verdict("trigger", ref, model_exit_price(stop.side, ref, policy), ask > stop.trigger, "quote", f"ask {ask:g} >= stop {stop.trigger:g}")
    return Verdict("hold")


def observe_candle(stop: GhostStop, open_ms: int, o: float, h: float, l: float, policy: GhostPolicy) -> Verdict:
    """A CLOSED candle (same rule as PaperExchange._match_candle). Pure: the caller decides what to do with the verdict."""
    if stop.state != ARMED or stop.created_ts > open_ms:
        return NONE
    if stop.is_sell and l <= stop.trigger:
        ref = min(o, stop.trigger)
        return Verdict("trigger", ref, model_exit_price(stop.side, ref, policy), o < stop.trigger, "candle", f"candle low {l:g} <= stop {stop.trigger:g}")
    if (not stop.is_sell) and h >= stop.trigger:
        ref = max(o, stop.trigger)
        return Verdict("trigger", ref, model_exit_price(stop.side, ref, policy), o > stop.trigger, "candle", f"candle high {h:g} >= stop {stop.trigger:g}")
    return Verdict("hold")


def mark_triggered(stop: GhostStop, v: Verdict, now: int) -> None:
    stop.state, stop.trigger_ts = TRIGGERED, now
    stop.trigger_source, stop.trigger_ref, stop.model_exit_px, stop.gap = v.source, v.ref, v.model_px, v.gap


def describe(stop: GhostStop) -> dict[str, Any]:
    """What the dashboard / journal may say about a stop. It never says "protected" without the qualifier."""
    return {"stop_id": stop.stop_id, "symbol": stop.symbol, "trigger": stop.trigger, "qty": stop.qty, "state": stop.state, "kind": "EMULATED",
            "blind": stop.blind_since_ts is not None, "guaranteed": False, "note": HONESTY}
