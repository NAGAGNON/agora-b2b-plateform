"""Strategy study: which (strategy, timeframe) pairs show an after-cost edge that survives out-of-sample, and which clearly lose?

Input is the idea table produced by `funnel.collect_funnel` re-priced with a `costmodel.FeeScenario` (`r_net_s`). Everything here is descriptive
statistics with guard rails against fooling ourselves:

* ideas are clustered by calendar week for the bootstrap: ideas on different symbols in the same week are not independent observations
  (crypto moves together), so resampling single ideas would overstate confidence;
* the sample is cut in TIME (first `is_frac` of the span = in-sample, the rest = out-of-sample) and a verdict needs BOTH halves;
* the number of combinations examined is reported next to every verdict, because the more combinations are tried the likelier one looks good by chance;
* a verdict is never "validated": the best a pair can earn is EDGE_CANDIDATE, which only means "worth paper-trading under the V1 validation rules".
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

WEEK_MS = 7 * 86_400_000
EDGE_CANDIDATE, LOSING, INCONCLUSIVE, TOO_FEW = "EDGE_CANDIDATE", "LOSING", "INCONCLUSIVE", "TOO_FEW_IDEAS"


def profit_factor(r: np.ndarray) -> float:
    wins, losses = r[r > 0].sum(), -r[r < 0].sum()
    return float("inf") if losses == 0 and wins > 0 else (float(wins / losses) if losses > 0 else float("nan"))


def cluster_bootstrap(r: np.ndarray, clusters: np.ndarray, n_boot: int = 2000, seed: int = 7) -> tuple[float, float, float]:
    """(P[mean > 0], 5th percentile of the mean, 95th percentile) when whole clusters (weeks) are resampled with replacement."""
    if len(r) == 0:
        return float("nan"), float("nan"), float("nan")
    rng = np.random.default_rng(seed)
    uniq, inv = np.unique(clusters, return_inverse=True)
    sums = np.bincount(inv, weights=r, minlength=len(uniq))
    cnts = np.bincount(inv, minlength=len(uniq)).astype(float)
    k = len(uniq)
    draws = rng.integers(0, k, size=(n_boot, k))
    means = sums[draws].sum(axis=1) / np.maximum(cnts[draws].sum(axis=1), 1.0)
    return float((means > 0).mean()), float(np.percentile(means, 5)), float(np.percentile(means, 95))


def _stats(g: pd.DataFrame, col: str) -> dict[str, Any]:
    r = g[col].to_numpy(float)
    p, lo, hi = cluster_bootstrap(r, (g["ts"].to_numpy(np.int64) // WEEK_MS))
    return {"n": len(r), "net_r": float(r.mean()) if len(r) else float("nan"), "win": float((r > 0).mean()) if len(r) else float("nan"),
            "pf": profit_factor(r) if len(r) else float("nan"), "p_pos": p, "lo5": lo, "hi95": hi}


def time_cut(df: pd.DataFrame, is_frac: float = 0.6) -> int:
    lo, hi = int(df["ts"].min()), int(df["ts"].max())
    return int(lo + is_frac * (hi - lo))


def study_table(df: pd.DataFrame, by: tuple[str, ...] = ("strategy", "tf"), col: str = "r_net_s", is_frac: float = 0.6, min_oos: int = 30,
                min_symbols: int = 3) -> pd.DataFrame:
    """One row per group with in-/out-of-sample results and a verdict. `df` must carry `ts`, `symbol`, `gross_r` and `col`."""
    if df.empty:
        return pd.DataFrame()
    cut = time_cut(df, is_frac)
    groups = list(df.groupby(list(by)))
    n_tests = len(groups)
    rows = []
    for key, g in groups:
        key = key if isinstance(key, tuple) else (key,)
        ins, oos = g[g["ts"] < cut], g[g["ts"] >= cut]
        a, o, full = _stats(ins, col), _stats(oos, col), _stats(g, col)
        per_sym = g.groupby("symbol")[col].agg(["mean", "size"])
        per_sym = per_sym[per_sym["size"] >= 5]
        sym_pos = float((per_sym["mean"] > 0).mean()) if len(per_sym) else float("nan")
        row = dict(zip(by, key))
        row.update({"n": full["n"], "symbols": int(g["symbol"].nunique()), "gross_r": float(g["gross_r"].mean()), "net_r": full["net_r"], "win": full["win"], "pf": full["pf"],
                    "is_n": a["n"], "is_net_r": a["net_r"], "oos_n": o["n"], "oos_net_r": o["net_r"], "oos_pf": o["pf"], "oos_p_pos": o["p_pos"], "oos_lo5": o["lo5"],
                    "symbols_positive": sym_pos, "tests": n_tests})
        if o["n"] < min_oos or a["n"] < min_oos or row["symbols"] < min_symbols:
            row["verdict"] = TOO_FEW
        elif a["net_r"] > 0 and o["net_r"] > 0 and o["lo5"] > 0 and (np.isnan(sym_pos) or sym_pos >= 0.5):
            row["verdict"] = EDGE_CANDIDATE
        elif a["net_r"] < 0 and o["net_r"] < 0 and o["p_pos"] <= 0.2:
            row["verdict"] = LOSING
        else:
            row["verdict"] = INCONCLUSIVE
        rows.append(row)
    out = pd.DataFrame(rows).set_index(list(by))
    return out.sort_values("oos_net_r", ascending=False)


def asset_table(df: pd.DataFrame, col: str = "r_net_s") -> pd.DataFrame:
    """Per symbol: ideas, mean gross and net R, win rate. Descriptive only: no verdict at this granularity (too few ideas per cell)."""
    if df.empty:
        return pd.DataFrame()
    g = df.groupby("symbol").agg(n=(col, "size"), gross_r=("gross_r", "mean"), net_r=(col, "mean"), win=("gross_r", lambda x: float((x > 0).mean())),
                                 cost_r=("cost_r", "median"), stop_pct=("risk_frac", lambda x: 100 * float(np.median(x))))
    return g.sort_values("net_r", ascending=False)
