"""Synthetic ideas for the learning tests. Frames carry what `collect_signals` really returns: ts, symbol, end_ts, r_net, cost_r.
They are SYNTHETIC: they show that the statistics behave as designed, not that any strategy has an edge."""
from __future__ import annotations

import numpy as np
import pandas as pd

HOUR = 3_600_000
SYMBOLS = ("BTC/EUR", "ETH/EUR", "SOL/EUR", "XRP/EUR", "DOGE/EUR")


def ideas(n: int, mean: float, rng: np.random.Generator, t0: int, step_h: float = 4.0, sd: float = 0.6, symbols: tuple[str, ...] = SYMBOLS, cost_r: float = 0.08,
          life_h: float = 3.0) -> pd.DataFrame:
    ts = t0 + (np.arange(n) * step_h * HOUR).astype("int64")
    return pd.DataFrame({"ts": ts, "symbol": [symbols[i % len(symbols)] for i in range(n)], "end_ts": ts + int(life_h * HOUR),
                         "r_net": rng.normal(mean, sd, n), "cost_r": cost_r})


def start_of(start_ms: int | None, t0: int) -> int:
    """Where a fake history begins: at `t0`, or just after `start_ms` when the caller asks for ideas from a given moment on (the forward test)."""
    return t0 if start_ms is None else max(t0, int(start_ms) + HOUR)


def shared_world(rng: np.random.Generator, t0: int, days: int = 160, day_sd: float = 0.8, idea_sd: float = 0.4, per_day: int = 6, symbols: tuple[str, ...] = SYMBOLS,
                 cost_r: float = 0.08):
    """A market whose luck is SHARED by every version of a strategy (as in reality): `make(effect, start_ms)` returns the ideas a version with that effect would have had
    from `start_ms` on. Two versions differ only by `effect` and by their own idea noise."""
    day = rng.normal(0.0, day_sd, days)
    day_ms = 24 * HOUR

    def make(effect: float, start_ms: int | None = None, base: float = 0.1, n_days: int = 40) -> pd.DataFrame:
        first = 0 if start_ms is None else max(0, int((start_ms - t0) // day_ms) + 1)
        last = min(days, first + n_days)
        ts = np.array([t0 + d * day_ms + k * 4 * HOUR for d in range(first, last) for k in range(per_day)], dtype="int64")
        r = np.array([day[d] for d in range(first, last) for _ in range(per_day)]) + base + effect + rng.normal(0, idea_sd, len(ts))
        return pd.DataFrame({"ts": ts, "symbol": [symbols[i % len(symbols)] for i in range(len(ts))], "end_ts": ts + 3 * HOUR, "r_net": r, "cost_r": cost_r})
    return make
