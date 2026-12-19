"""Exchange port. Every venue implements this; nothing outside `uqai.exchanges` and the execution layer
may hold an adapter (strategies, AI and learning never see API keys or connectors)."""
from __future__ import annotations

import abc
import asyncio
import time
from dataclasses import dataclass, field

import pandas as pd

from ..types import Fill, Instrument, Order

Level = tuple[float, float]


class ExchangeError(Exception):
    """Base error. `retryable` tells the caller whether a plain retry of a READ is acceptable."""
    retryable = False


class ExchangeTimeout(ExchangeError):
    """The outcome of the request is UNKNOWN. For writes the caller must query before any resend."""
    retryable = False


class TransientError(ExchangeError):
    retryable = True


class RateLimited(TransientError):
    pass


class AuthError(ExchangeError):
    pass


class PermissionDenied(AuthError):
    pass


class OrderRejected(ExchangeError):
    def __init__(self, msg: str, code: str = ""):
        super().__init__(msg)
        self.code = code


@dataclass(frozen=True)
class Capabilities:
    name: str
    spot: bool = True
    margin: bool = False
    futures: bool = False
    perpetual: bool = False
    order_types: frozenset[str] = frozenset({"market", "limit"})
    conditional_orders: bool = False       # exchange-resident stop-loss / take-profit
    attached_close: bool = False           # stop attached to the entry order (conditional close)
    oco: bool = False
    reduce_only: bool = False
    post_only: bool = False
    ws_public: bool = False
    ws_private: bool = False
    sandbox: bool = False
    simulated: bool = False
    emulated_stops: bool = False          # protective stops are NOT venue-side orders: the bot watches prices and sells itself (see risk/ghost_stop.py)
    private_api: bool = False              # False => market data only (cannot trade)
    client_order_ref: str = ""             # "userref" | "cl_ord_id" | "client_order_id" | ""
    candle_timeframes: tuple[str, ...] = ("1m", "5m", "15m", "1h", "4h")
    max_candles_per_call: int = 720
    notes: str = ""


@dataclass
class Ticker:
    symbol: str
    bid: float
    ask: float
    last: float
    quote_volume_24h: float
    ts: int
    open_24h: float = 0.0
    high_24h: float = 0.0
    low_24h: float = 0.0

    @property
    def spread_pct(self) -> float:
        mid = (self.bid + self.ask) / 2
        return (self.ask - self.bid) / mid * 100 if mid > 0 else float("nan")

    @property
    def mid(self) -> float:
        return (self.bid + self.ask) / 2


@dataclass
class PermissionReport:
    ok_read: bool = False
    can_trade: bool | None = None          # None = could not be determined
    can_withdraw: bool | None = None       # None = could not be determined; True is a HARD BLOCK for live
    details: list[str] = field(default_factory=list)

    @property
    def live_safe(self) -> bool:
        return bool(self.ok_read and self.can_withdraw is False)


class TokenBucket:
    """Async token bucket to respect exchange rate limits."""

    def __init__(self, rate_per_s: float, burst: float):
        self.rate, self.burst = rate_per_s, burst
        self._tokens, self._ts = burst, time.monotonic()
        self._lock = asyncio.Lock()

    async def acquire(self, cost: float = 1.0) -> None:
        async with self._lock:
            while True:
                now = time.monotonic()
                self._tokens = min(self.burst, self._tokens + (now - self._ts) * self.rate)
                self._ts = now
                if self._tokens >= cost:
                    self._tokens -= cost
                    return
                await asyncio.sleep((cost - self._tokens) / self.rate)


class ExchangeAdapter(abc.ABC):
    caps: Capabilities

    @property
    def name(self) -> str:
        return self.caps.name

    # ---------------- public market data
    @abc.abstractmethod
    async def server_time_ms(self) -> int: ...

    @abc.abstractmethod
    async def instruments(self) -> list[Instrument]: ...

    @abc.abstractmethod
    async def tickers(self, symbols: list[str] | None = None) -> dict[str, Ticker]: ...

    @abc.abstractmethod
    async def candles(self, symbol: str, tf: str, since_ms: int | None = None, limit: int | None = None) -> pd.DataFrame:
        """OHLCV indexed by open time. May include the still-forming last candle: callers filter with closed_only()."""

    @abc.abstractmethod
    async def order_book(self, symbol: str, depth: int = 25) -> tuple[list[Level], list[Level], int]: ...

    @abc.abstractmethod
    async def recent_trades(self, symbol: str, since_ms: int | None = None) -> list[tuple[int, float, float, str]]:
        """(ts_ms, price, qty, aggressor 'b'|'s')"""

    # ---------------- private (account + trading). Market-data-only venues raise NotImplementedError.
    async def balances(self) -> dict[str, float]:
        raise NotImplementedError(f"{self.name}: private API not implemented")

    async def open_orders(self) -> list[Order]:
        raise NotImplementedError(f"{self.name}: private API not implemented")

    async def closed_orders(self, since_ms: int | None = None) -> list[Order]:
        raise NotImplementedError(f"{self.name}: private API not implemented")

    async def find_order(self, order: Order) -> Order | None:
        """Look an order up by its client reference / exchange id. Used to resolve UNKNOWN outcomes."""
        raise NotImplementedError(f"{self.name}: private API not implemented")

    async def my_trades(self, since_ms: int | None = None) -> list[Fill]:
        raise NotImplementedError(f"{self.name}: private API not implemented")

    async def place_order(self, order: Order, instrument: Instrument, validate_only: bool = False) -> Order:
        raise NotImplementedError(f"{self.name}: private API not implemented")

    async def cancel_order(self, order: Order) -> bool:
        raise NotImplementedError(f"{self.name}: private API not implemented")

    async def cancel_all(self, symbol: str | None = None) -> int:
        raise NotImplementedError(f"{self.name}: private API not implemented")

    async def perp_positions(self) -> dict[str, dict[str, float]]:
        """Open derivative positions as {symbol: {qty, avg, leverage, margin, liq}}. Spot-only venues have none."""
        return {}

    async def check_permissions(self) -> PermissionReport:
        return PermissionReport(details=[f"{self.name}: private API not implemented"])

    async def fee_schedule(self, symbols: list[str]) -> dict[str, tuple[float, float]]:
        """symbol -> (maker, taker) as fractions, from the account's real tier when available."""
        return {}

    async def aclose(self) -> None:
        return None
