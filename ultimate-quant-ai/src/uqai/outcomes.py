"""Causal outcome resolution of a trade idea: stop / target / time barrier on CLOSED candles that come after
the decision. One implementation shared by the brain arena, ML labelling and the backtester so that all of
them judge ideas identically and pessimistically:

* a market-type entry fills at the OPEN of the first candle after the decision (never at the already-printed close);
* a limit entry fills only if price trades through the limit inside `fill_window` bars, otherwise `no_fill`;
* inside one candle the stop is assumed to hit before the target;
* a candle that opens beyond the stop exits at that open (gap), i.e. worse than -1R;
* round-trip costs are subtracted from every outcome.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd


@dataclass
class Outcome:
    resolved: bool
    filled: bool
    r_net: float
    reason: str                 # target | stop | time | no_fill | gap_skip | pending
    bars: int = 0
    entry_px: float = float("nan")
    exit_px: float = float("nan")
    mae_r: float = 0.0
    mfe_r: float = 0.0


def triple_barrier(fwd: pd.DataFrame, direction: int, entry_ref: float, stop: float, target: float, horizon_bars: int, cost_frac: float,
                   limit: bool = False, fill_window: int = 4, final: bool = False, through: float = 0.0) -> Outcome:
    """`fwd` = closed candles strictly after the decision, oldest first. `final=True` forces resolution at the data's end.

    `through` (fraction of price, default 0) makes the limit-fill test stricter: price must trade THROUGH the limit by that fraction, not merely
    touch it. A resting order that is only touched is usually still queued behind others; requiring trade-through is the cheap, pessimistic
    way to model that (and the adverse selection that comes with it: the orders that do fill are the ones price kept running through)."""
    n = len(fwd)
    if n == 0:
        return Outcome(False, False, 0.0, "pending")
    o, h, l, c = (fwd[k].to_numpy(dtype=float) for k in ("open", "high", "low", "close"))
    d = 1 if direction > 0 else -1
    j0 = 0
    if limit:
        entry, j0 = entry_ref, -1
        for j in range(min(n, fill_window)):
            if (l[j] <= entry_ref * (1.0 - through)) if d > 0 else (h[j] >= entry_ref * (1.0 + through)):
                j0 = j
                break
        if j0 < 0:
            if n >= fill_window or final:
                return Outcome(True, False, 0.0, "no_fill", n)
            return Outcome(False, False, 0.0, "pending", n)
    else:
        entry = float(o[0])
    risk = (entry - stop) * d
    if risk <= 0 or (target - entry) * d <= 0:
        return Outcome(True, False, 0.0, "gap_skip", 0, entry)
    cost_r = cost_frac * entry / risk
    mae = mfe = 0.0
    last = min(n, j0 + horizon_bars)
    for j in range(j0, last):
        gap_stop = j > j0 and (o[j] - stop) * d <= 0                     # a later candle opening beyond the stop exits at its open
        adverse = (l[j] - entry) if d > 0 else (entry - h[j])
        favourable = (h[j] - entry) if d > 0 else (entry - l[j])
        mae, mfe = min(mae, adverse / risk), max(mfe, favourable / risk)
        stop_hit = (l[j] <= stop) if d > 0 else (h[j] >= stop)
        tgt_hit = ((h[j] >= target) if d > 0 else (l[j] <= target)) and not (limit and j == j0)   # on a limit's fill bar the high may precede the fill
        if gap_stop:
            return Outcome(True, True, (o[j] - entry) * d / risk - cost_r, "stop", j - j0 + 1, entry, float(o[j]), mae, mfe)
        if stop_hit:                                  # stop wins ties inside a candle
            return Outcome(True, True, -1.0 - cost_r, "stop", j - j0 + 1, entry, stop, mae, mfe)
        if tgt_hit:
            return Outcome(True, True, (target - entry) * d / risk - cost_r, "target", j - j0 + 1, entry, target, mae, mfe)
    if n - j0 >= horizon_bars or final:
        k = last - 1
        return Outcome(True, True, (c[k] - entry) * d / risk - cost_r, "time", k - j0 + 1, entry, float(c[k]), mae, mfe)
    return Outcome(False, True, 0.0, "pending", n - j0, entry, float("nan"), mae, mfe)
