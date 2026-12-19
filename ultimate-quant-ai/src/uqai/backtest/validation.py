"""Time-series validation helpers: purged k-fold with embargo, and the window arithmetic used by walk-forward.

Why purging: a label such as 'did this trade idea reach its target within H bars' uses data up to H bars AFTER the sample. If such a
sample sits just before the validation block, its label overlaps the validation period and the score is inflated. Purging removes
training samples whose label window reaches into the validation block; the embargo also removes a margin AFTER it.
"""
from __future__ import annotations

from typing import Iterator, Sequence

import numpy as np


def purged_kfold(times_ms: Sequence[int], n_splits: int = 5, horizon_ms: int = 0, embargo_ms: int = 0) -> Iterator[tuple[np.ndarray, np.ndarray]]:
    """Yield (train_idx, test_idx) over samples ordered by time. Each test block is contiguous. A sample is dropped from the training set when
    its label window [t, t+horizon] touches the test block, or when it falls inside the embargo after it."""
    t = np.asarray(times_ms, "int64")
    if len(t) < n_splits * 2:
        raise ValueError("not enough samples for this many splits")
    if np.any(np.diff(t) < 0):
        raise ValueError("samples must be sorted by time")
    edges = np.linspace(0, len(t), n_splits + 1).astype(int)
    for k in range(n_splits):
        lo, hi = edges[k], edges[k + 1]
        test = np.arange(lo, hi)
        t0, t1 = t[lo], t[hi - 1]
        idx = np.arange(len(t))
        overlaps = (t + horizon_ms >= t0) & (t <= t1 + embargo_ms)
        train = idx[~overlaps & ~np.isin(idx, test)]
        yield train, test


def time_split(times_ms: Sequence[int], fractions: Sequence[float] = (0.6, 0.2, 0.2), horizon_ms: int = 0) -> list[np.ndarray]:
    """Consecutive blocks (train / calibration / test) with a purge gap of `horizon_ms` between blocks so that labels do not overlap."""
    t = np.asarray(times_ms, "int64")
    if np.any(np.diff(t) < 0):
        raise ValueError("samples must be sorted by time")
    if abs(sum(fractions) - 1.0) > 1e-9:
        raise ValueError("fractions must sum to 1")
    cuts = np.cumsum([0.0, *fractions]) * len(t)
    cuts = np.round(cuts).astype(int)
    blocks = []
    for k in range(len(fractions)):
        idx = np.arange(cuts[k], cuts[k + 1])
        if k < len(fractions) - 1 and len(idx):
            limit = t[cuts[k + 1]] - horizon_ms if cuts[k + 1] < len(t) else t[-1]
            idx = idx[t[idx] <= limit]
        blocks.append(idx)
    return blocks


def split_span(start_ms: int, end_ms: int, n: int) -> list[tuple[int, int]]:
    """n equal consecutive windows over [start, end)."""
    if n < 1 or end_ms <= start_ms:
        raise ValueError("invalid span")
    edges = np.linspace(start_ms, end_ms, n + 1).astype("int64")
    return [(int(edges[i]), int(edges[i + 1])) for i in range(n)]
