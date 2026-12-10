"""Monte Carlo on a trade list: how much of a backtest result is path luck, and how bad can the drawdown plausibly get?

Inputs are NET R-multiples (after every cost). Two resampling schemes answer different questions:
* bootstrap (with replacement): the edge itself is uncertain - what could the same process have produced?
* shuffle (without replacement): same trades, different order - how much of the drawdown is sequencing luck?
Equity compounds at a fixed fraction of CURRENT equity per trade (what the Risk Engine does at base risk).
Nothing here estimates a future return: it quantifies the uncertainty around a historical sample.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Sequence

import numpy as np


@dataclass
class MCResult:
    method: str
    n_trades: int
    n_sims: int
    horizon: int
    risk_pct: float
    start_equity: float
    final_equity: dict[str, float]            # percentiles
    max_drawdown_pct: dict[str, float]
    p_loss: float                             # P(final equity < start)
    p_drawdown_halt: float                    # P(max drawdown >= halt threshold): the Risk Engine would have stopped trading
    p_ruin: float                             # P(equity falls below ruin_frac * start)
    mean_r: float
    notes: list[str] = field(default_factory=list)


def monte_carlo(r_multiples: Sequence[float], *, start_equity: float = 300.0, risk_pct: float = 0.25, n_sims: int = 5000, horizon: int | None = None,
                halt_dd_pct: float = 10.0, ruin_frac: float = 0.5, method: str = "bootstrap", cost_shock_r: float = 0.0, seed: int = 7) -> MCResult:
    r = np.asarray(list(r_multiples), float) - float(cost_shock_r)
    n = len(r)
    notes: list[str] = []
    if n == 0:
        raise ValueError("no trades to resample")
    if method not in ("bootstrap", "shuffle"):
        raise ValueError("method must be 'bootstrap' or 'shuffle'")
    h = int(horizon or n)
    if method == "shuffle" and h > n:
        raise ValueError("shuffle cannot extend beyond the observed number of trades; use bootstrap")
    if n < 30:
        notes.append(f"only {n} trades: the resampled distribution is dominated by the sample and says little about the strategy")
    rng = np.random.default_rng(seed)
    if method == "bootstrap":
        draws = rng.choice(r, size=(n_sims, h), replace=True)
    else:
        draws = np.stack([rng.permutation(r)[:h] for _ in range(n_sims)])
    growth = 1.0 + draws * (risk_pct / 100.0)
    growth = np.maximum(growth, 0.0)                                              # a loss larger than the whole account cannot be negative equity
    curve = start_equity * np.cumprod(growth, axis=1)
    full = np.concatenate([np.full((n_sims, 1), start_equity), curve], axis=1)
    peak = np.maximum.accumulate(full, axis=1)
    dd = ((peak - full) / peak).max(axis=1) * 100
    final = curve[:, -1]
    pct = lambda a, q: {f"p{int(x)}": float(np.percentile(a, x)) for x in q}      # noqa: E731
    return MCResult(method, n, n_sims, h, risk_pct, start_equity, pct(final, (5, 25, 50, 75, 95)), pct(dd, (50, 95, 99)), float((final < start_equity).mean()),
                    float((dd >= halt_dd_pct).mean()), float((full.min(axis=1) < ruin_frac * start_equity).mean()), float(r.mean()), notes)


def cost_stress(r_multiples: Sequence[float], extra_costs_r: Sequence[float] = (0.0, 0.05, 0.10, 0.20), seed: int = 7) -> list[dict[str, float | None]]:
    """What happens to the average if real costs are worse than assumed by this many R per trade? An edge that dies at +0.1R is not an edge."""
    r = np.asarray(list(r_multiples), float)
    out = []
    rng = np.random.default_rng(seed)
    for c in extra_costs_r:
        x = r - c
        p_pos = None
        if len(x) >= 5:
            p_pos = float((rng.choice(x, size=(3000, len(x)), replace=True).mean(axis=1) > 0).mean())
        out.append({"extra_cost_r": float(c), "expectancy_r": float(x.mean()) if len(x) else None, "p_positive": p_pos})
    return out
