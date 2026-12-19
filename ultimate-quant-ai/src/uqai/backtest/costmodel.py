"""Outcome-dependent trading costs for research, and fee scenarios.

V1 research costs every idea as if it exited at a stop (taker fee + half spread + stop slippage), win or lose. That is deliberately pessimistic
but it hides a real lever: a take-profit that rests in the book as a LIMIT order pays the maker fee and no spread or slippage, and a limit entry
pays maker too. This module prices each idea by what actually happened to it:

  entry   limit idea  -> maker fee, no spread, no slippage        (the idea was only counted if it filled)
          market idea -> taker fee + half spread + slippage
  exit    target hit  -> maker fee if `target_exit="maker"` (a resting limit), else taker + half spread + slippage
          stop hit    -> taker fee + half spread + stop slippage  (a stop is always a market-type exit)
          time exit   -> taker fee + half spread + slippage       (the position is closed at market)

Fee scenarios are WHAT-IFS for sensitivity. Only the published base tier is a fact about Kraken; the account's real tier is read from the
exchange (`TradeVolume`) when a key is available, and until then nothing here says the user has any other tier.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd


@dataclass(frozen=True)
class FeeScenario:
    name: str
    maker: float                      # fraction of notional (0.0025 = 0.25 %)
    taker: float
    target_exit: str = "maker"        # "maker": take-profit rests as a limit order; "taker": it is closed at market
    slippage_bps: float = 4.0         # market-type entry / time exit
    stop_slippage_bps: float = 12.0   # stops fill worse than limits
    limit_entries: bool = True        # False: every entry is a market order (strategy preference ignored)

    def validate(self) -> None:
        if not (0 <= self.maker < 0.05 and 0 <= self.taker < 0.05):
            raise ValueError("fees must be fractions of notional in [0, 0.05)")
        if self.target_exit not in ("maker", "taker"):
            raise ValueError("target_exit must be 'maker' or 'taker'")


# Base tier = published Kraken spot schedule at the lowest volume band (verify on the account). The others are hypothetical sensitivity points.
V1_PESSIMISTIC = FeeScenario("v1_all_taker_exits", 0.0025, 0.0040, target_exit="taker", limit_entries=True)
BASE_TIER = FeeScenario("base_tier_maker_targets", 0.0025, 0.0040, target_exit="maker")
BASE_TIER_MARKET = FeeScenario("base_tier_market_only", 0.0025, 0.0040, target_exit="taker", limit_entries=False)
BASE_TIER_SLIP2X = FeeScenario("base_tier_slippage_x2", 0.0025, 0.0040, target_exit="maker", slippage_bps=8.0, stop_slippage_bps=24.0)   # stress: slippage doubled
WHAT_IF_MID = FeeScenario("what_if_0.10/0.20", 0.0010, 0.0020, target_exit="maker")
WHAT_IF_LOW = FeeScenario("what_if_0.00/0.10", 0.0, 0.0010, target_exit="maker")
SCENARIOS = (V1_PESSIMISTIC, BASE_TIER, BASE_TIER_MARKET, BASE_TIER_SLIP2X, WHAT_IF_MID, WHAT_IF_LOW)


def cost_fraction(df: pd.DataFrame, sc: FeeScenario) -> pd.Series:
    """Round-trip cost per idea as a fraction of notional under `sc`. Needs columns: prefers_limit, spread_pct (percent), reason."""
    sc.validate()
    half = df["spread_pct"].to_numpy(float) / 100.0 / 2.0
    slip, stop_slip = sc.slippage_bps / 1e4, sc.stop_slippage_bps / 1e4
    passive_in = df["prefers_limit"].to_numpy(bool) & sc.limit_entries
    entry = np.where(passive_in, sc.maker, sc.taker + half + slip)
    reason = df["reason"].to_numpy(str)
    exit_cost = np.where(reason == "target",
                         sc.maker if sc.target_exit == "maker" else sc.taker + half + slip,
                         np.where(np.isin(reason, ("stop", "gap_skip")), sc.taker + half + stop_slip, sc.taker + half + slip))
    return pd.Series(entry + exit_cost, index=df.index)


def ex_ante_cost_fraction(df: pd.DataFrame, sc: FeeScenario) -> pd.Series:
    """Round-trip cost an observer could compute AT ENTRY: the entry plus the CONSERVATIVE exit (a stop), whatever the trade later does.

    This is what the V1 Risk Engine's cost-versus-stop rule effectively uses. The realised `cost_frac` must never be used to FILTER ideas: it is cheaper
    for the trades that end at their target (resting maker exit), so filtering on it keeps winners and manufactures an edge out of look-ahead."""
    return cost_fraction(df.assign(reason="stop"), sc)


def apply_scenario(df: pd.DataFrame, sc: FeeScenario) -> pd.DataFrame:
    """Copy of the resolved ideas with `cost_frac`, `cost_r` and `r_net_s` (net R under the scenario). Unresolved ideas are dropped.

    `cost_r` / `cost_frac` are REALISED (they depend on how the trade ended): use them to price, never to select. `cost_r_ex_ante` is known at entry and is the
    only cost measure that may be used to restrict a population."""
    r = df.dropna(subset=["gross_r", "risk_frac"]).copy()
    r = r[r["risk_frac"] > 0]
    r["cost_r_ex_ante"] = ex_ante_cost_fraction(r, sc) / r["risk_frac"]
    r["cost_frac"] = cost_fraction(r, sc)
    r["cost_r"] = r["cost_frac"] / r["risk_frac"]
    r["r_net_s"] = r["gross_r"] - r["cost_r"]
    return r
