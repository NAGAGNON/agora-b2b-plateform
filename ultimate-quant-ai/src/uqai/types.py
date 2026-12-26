"""Core domain types shared by every engine.

Conventions
-----------
* Timestamps are integer milliseconds since epoch (UTC) in dataclasses.
* A candle is identified by its OPEN time; it is only *known* once open + timeframe has elapsed.
* Money is float in quote currency (EUR by default). Quantities are floats rounded to the
  instrument step before any order is built.
"""
from __future__ import annotations

import enum
from dataclasses import dataclass, field
from typing import Any

TF_SECONDS: dict[str, int] = {"1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14400}
TF_ORDER: tuple[str, ...] = ("1m", "5m", "15m", "1h", "4h")


class Side(str, enum.Enum):
    BUY = "buy"
    SELL = "sell"

    @property
    def sign(self) -> int:
        return 1 if self is Side.BUY else -1


class Direction(int, enum.Enum):
    LONG = 1
    SHORT = -1
    FLAT = 0


class Action(str, enum.Enum):
    LONG = "LONG"
    SHORT = "SHORT"
    CLOSE = "CLOSE"
    REDUCE = "REDUCE"
    HOLD = "HOLD"
    NO_TRADE = "NO_TRADE"


class Mode(str, enum.Enum):
    RESEARCH = "RESEARCH"
    BACKTEST = "BACKTEST"
    PAPER = "PAPER"
    LIVE_SPOT = "LIVE_SPOT"
    LIVE_DERIVATIVES = "LIVE_DERIVATIVES"

    @property
    def is_live(self) -> bool:
        return self in (Mode.LIVE_SPOT, Mode.LIVE_DERIVATIVES)


class RiskMode(str, enum.Enum):
    DEFENSIVE = "DEFENSIVE"
    NORMAL = "NORMAL"
    OPPORTUNITY = "OPPORTUNITY"
    HALT = "HALT"


class AdaptiveMode(str, enum.Enum):
    CONSERVATIVE = "CONSERVATIVE"
    NORMAL = "NORMAL"
    HIGH_OPPORTUNITY = "HIGH_OPPORTUNITY"
    DEFENSIVE = "DEFENSIVE"


class MarketType(str, enum.Enum):
    SPOT = "spot"
    MARGIN = "margin"
    FUTURES = "futures"
    PERPETUAL = "perpetual"

    @property
    def is_derivative(self) -> bool:
        return self in (MarketType.MARGIN, MarketType.FUTURES, MarketType.PERPETUAL)


class OrderType(str, enum.Enum):
    MARKET = "market"
    LIMIT = "limit"
    STOP_LOSS = "stop-loss"
    STOP_LOSS_LIMIT = "stop-loss-limit"
    TAKE_PROFIT = "take-profit"
    TAKE_PROFIT_LIMIT = "take-profit-limit"


class OrderStatus(str, enum.Enum):
    NEW = "NEW"                      # created locally, written ahead, nothing sent
    SUBMITTING = "SUBMITTING"        # request on the wire, outcome not yet known
    OPEN = "OPEN"
    PARTIALLY_FILLED = "PARTIALLY_FILLED"
    FILLED = "FILLED"
    CANCELED = "CANCELED"
    REJECTED = "REJECTED"
    EXPIRED = "EXPIRED"
    UNKNOWN = "UNKNOWN"              # timeout / ambiguous: MUST be resolved by querying the venue

    @property
    def terminal(self) -> bool:
        return self in (OrderStatus.FILLED, OrderStatus.CANCELED, OrderStatus.REJECTED, OrderStatus.EXPIRED)


class MovePhase(str, enum.Enum):
    NONE = "none"
    START = "start"
    CONFIRMATION = "confirmation"
    ADVANCED = "advanced"
    EXHAUSTED = "exhausted"
    REVERSAL = "reversal"


class Regime(str, enum.Enum):
    TREND_UP = "trend_up"
    TREND_DOWN = "trend_down"
    RANGE = "range"
    HIGH_VOL = "high_vol"
    LOW_VOL = "low_vol"
    COMPRESSION = "compression"
    EXPANSION = "expansion"
    DISORDERLY = "disorderly"
    LOW_LIQUIDITY = "low_liquidity"
    EXCEPTIONAL = "exceptional"
    UNDETERMINED = "undetermined"


class StrategyState(str, enum.Enum):
    PROBATION = "PROBATION"          # paper/explore only, statistics being collected
    VALIDATED = "VALIDATED"          # passed validation gates: may trade live (if user authorised)
    SUSPENDED = "SUSPENDED"          # degraded: no new entries
    DISABLED = "DISABLED"            # missing data or switched off


@dataclass(frozen=True)
class Instrument:
    exchange: str
    symbol: str                      # canonical "BTC/EUR"
    native: str                      # exchange-specific pair id
    base: str
    quote: str
    market_type: MarketType = MarketType.SPOT
    tick_size: float = 0.01
    lot_step: float = 1e-8
    min_qty: float = 0.0
    min_notional: float = 0.0
    maker_fee: float = 0.0025
    taker_fee: float = 0.0040
    max_leverage: float = 1.0
    status: str = "online"
    order_types: frozenset[str] = frozenset({"market", "limit"})
    margin_ok: bool = False

    def round_price(self, p: float) -> float:
        if self.tick_size <= 0:
            return p
        return round(round(p / self.tick_size) * self.tick_size, 12)

    def floor_qty(self, q: float) -> float:
        if self.lot_step <= 0:
            return q
        n = int((q + 1e-12) / self.lot_step)
        return round(n * self.lot_step, 12)


@dataclass
class Signal:
    """Normalised strategy output. Strategies never send orders; they only emit these."""
    strategy_id: str
    symbol: str
    direction: Direction
    timeframe: str
    ts: int
    entry_ref: float
    entry_low: float
    entry_high: float
    stop: float
    targets: tuple[float, ...]
    confidence: float                # raw 0..1 heuristic score - NOT a probability
    invalidation: str
    rationale: str
    brain: str = "technical"
    features_used: frozenset[str] = frozenset()
    data_quality: float = 1.0
    prefers_limit: bool = False      # passive entry (pullback / retest / mean reversion)
    tags: dict[str, Any] = field(default_factory=dict)

    @property
    def risk_per_unit(self) -> float:
        return abs(self.entry_ref - self.stop)

    def tf_hours(self) -> float:
        return TF_SECONDS[self.timeframe] / 3600.0

    def rr(self, idx: int = 0) -> float:
        if not self.targets or self.risk_per_unit <= 0:
            return 0.0
        return abs(self.targets[min(idx, len(self.targets) - 1)] - self.entry_ref) / self.risk_per_unit


@dataclass
class Fill:
    order_id: str
    symbol: str
    side: Side
    qty: float
    price: float
    fee: float
    ts: int
    liquidity: str = "taker"         # maker|taker
    trade_id: str = ""


@dataclass
class Order:
    client_id: str
    symbol: str
    side: Side
    type: OrderType
    qty: float
    price: float | None = None
    stop_price: float | None = None
    reduce_only: bool = False
    post_only: bool = False
    status: OrderStatus = OrderStatus.NEW
    exchange_id: str | None = None
    userref: int | None = None
    filled_qty: float = 0.0
    avg_price: float = 0.0
    fee: float = 0.0
    created_ts: int = 0
    updated_ts: int = 0
    strategy_id: str = ""
    purpose: str = "entry"           # entry|stop|take_profit|exit|manual
    parent_id: str | None = None
    error: str | None = None
    attached_stop: float | None = None   # protective stop trigger attached to the entry (conditional close)
    tif: str = "GTC"
    expire_ts: int | None = None
    leverage: float = 1.0

    @property
    def remaining(self) -> float:
        return max(0.0, self.qty - self.filled_qty)


@dataclass
class Position:
    symbol: str
    qty: float                       # signed: >0 long, <0 short
    avg_price: float
    opened_ts: int = 0
    stop: float | None = None
    targets: tuple[float, ...] = ()
    strategy_id: str = ""
    managed: bool = True             # False = created manually on the exchange (tracked, not managed)
    leverage: float = 1.0
    fees_paid: float = 0.0
    entry_risk: float = 0.0          # money at risk at entry (qty * |entry-stop| + costs)
    signal_id: str = ""
    liquidation_price: float | None = None
    initial_stop: float | None = None    # stop at entry; defines 1R for the life of the position (never rewritten)
    timeframe: str = "15m"               # signal timeframe: unit of the time stop

    @property
    def side(self) -> Side:
        return Side.BUY if self.qty > 0 else Side.SELL

    def unrealized(self, mark: float) -> float:
        return (mark - self.avg_price) * self.qty

    def notional(self, mark: float) -> float:
        return abs(self.qty) * mark


@dataclass
class AccountSnapshot:
    ts: int
    equity: float
    cash: float                      # free quote currency
    positions: dict[str, Position]
    marks: dict[str, float]
    open_orders: int = 0
    realized_pnl_day: float = 0.0
    realized_pnl_week: float = 0.0
    peak_equity: float = 0.0
    day_start_equity: float = 0.0
    week_start_equity: float = 0.0
    margin_used: float = 0.0
    certain: bool = True             # False => state could not be reconciled: block entries
    certain_reason: str = ""
    exposure_by_symbol: dict[str, float] = field(default_factory=dict)

    @property
    def drawdown(self) -> float:
        return max(0.0, 1.0 - self.equity / self.peak_equity) if self.peak_equity > 0 else 0.0

    def gross_exposure(self) -> float:
        return sum(abs(p.qty) * self.marks.get(s, p.avg_price) for s, p in self.positions.items())

    def open_risk(self) -> float:
        total = 0.0
        for p in self.positions.values():
            if p.stop is not None:
                total += abs(p.qty) * abs(p.avg_price - p.stop)
            else:
                total += p.entry_risk
        return total


@dataclass
class Decision:
    ts: int
    symbol: str
    action: Action
    strategy_id: str = ""
    signal: Signal | None = None
    score: float = 0.0
    p_est: float | None = None
    expectancy_r: float | None = None
    cost_r: float | None = None
    justification: str = ""
    invalidation: str = ""
    rejects: list[str] = field(default_factory=list)
    exploratory: bool = False
    mode: str = ""
    meta: dict[str, Any] = field(default_factory=dict)
