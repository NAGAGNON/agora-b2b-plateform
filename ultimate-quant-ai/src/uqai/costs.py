"""Round-trip trading cost model, shared by ranking, decision, risk sizing and the backtester.

All values are FRACTIONS of notional (0.0025 = 0.25 %), except `spread_pct` arguments which follow the
exchange convention of PERCENT (0.05 = 0.05 %). Costs are deliberately pessimistic:

* the protective stop is a market-type exit: taker fee + half spread + stop slippage;
* take-profit is software-managed on Kraken spot (no native OCO), so it is also costed as taker unless
  the caller states a resting limit exit;
* a passive (maker) entry pays no spread/slippage but may simply not fill - that opportunity cost is a
  backtest/paper measurement, not something to price here.
"""
from __future__ import annotations

from dataclasses import dataclass

from .config import CostConfig
from .types import Instrument


@dataclass(frozen=True)
class CostEstimate:
    fee: float            # entry + exit fees
    spread: float         # half-spread paid on each market-type leg
    slippage: float       # entry + exit slippage
    funding: float        # signed: >0 is a cost (derivatives only)

    @property
    def total(self) -> float:
        return self.fee + self.spread + self.slippage + self.funding

    def in_price(self, entry: float) -> float:
        return self.total * entry

    def in_r(self, entry: float, risk_per_unit: float) -> float:
        return self.in_price(entry) / risk_per_unit if risk_per_unit > 0 else float("inf")

    def breakdown(self) -> dict[str, float]:
        return {"fee": self.fee, "spread": self.spread, "slippage": self.slippage, "funding": self.funding, "total": self.total}


def estimate_round_trip(inst: Instrument, spread_pct: float, costs: CostConfig, *, entry_passive: bool = False, exit_passive: bool = False,
                        exit_is_stop: bool = True, slippage_bps: float | None = None, funding_rate: float | None = None,
                        hold_hours: float = 0.0, direction: int = 1, fees: tuple[float, float] | None = None) -> CostEstimate:
    maker, taker = fees if fees is not None else (inst.maker_fee, inst.taker_fee)
    half = max(0.0, spread_pct) / 100.0 / 2.0
    slip = (costs.default_slippage_bps if slippage_bps is None else slippage_bps) / 1e4
    stop_slip = costs.stop_slippage_bps / 1e4
    fee = (maker if entry_passive else taker) + (maker if exit_passive else taker)
    spread = (0.0 if entry_passive else half) + (0.0 if exit_passive else half)
    slippage = (0.0 if entry_passive else slip) + (0.0 if exit_passive else (stop_slip if exit_is_stop else slip))
    funding = 0.0
    if inst.market_type.is_derivative and funding_rate is not None and hold_hours > 0:
        funding = direction * funding_rate * (hold_hours / costs.funding_interval_h)
    return CostEstimate(fee, spread, slippage, funding)


def net_rr(entry: float, stop: float, target: float, cost: CostEstimate) -> float:
    """(reward - costs) / (risk + costs), all in price units. <= 0 means the trade cannot pay for itself."""
    risk, reward, c = abs(entry - stop), abs(target - entry), cost.in_price(entry)
    denom = risk + c
    return (reward - c) / denom if denom > 0 else 0.0


def expected_r(p_win: float, reward_r: float, cost_r: float) -> float:
    """Expectancy in R after costs: win pays `reward_r`, loss costs 1R, both pay the round-trip cost."""
    return p_win * reward_r - (1.0 - p_win) * 1.0 - cost_r


def breakeven_p(reward_r: float, cost_r: float) -> float:
    """Win probability needed for zero expectancy."""
    return (1.0 + cost_r) / (reward_r + 1.0) if reward_r + 1.0 > 0 else 1.0
