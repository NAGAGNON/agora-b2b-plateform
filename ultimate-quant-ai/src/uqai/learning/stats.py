"""Statistics of the learning loop: does a change REALLY beat the current version after costs, on data it was not built from?

Why a new module (defect E of the audit). The first test resampled single ideas as if they were independent coin flips. They are not:
* two ideas of the same asset a few hours apart share the same price path; BTC and ETH share most of theirs;
* so the interval was too narrow and "significant" results appeared by luck.

What is done here, with plain choices (none of them tuned on results):
* TIME BLOCKS. The calendar is cut into blocks (at least one day, and at least twice the longest idea). All assets of one block stay together, so the
  correlation between assets and between neighbouring ideas is kept inside the block. Whole blocks are resampled, never single ideas.
* PAIRED comparison. For every block the statistic is  net R of the challenger - net R of the champion  over the very same period. Market luck that hit
  both versions cancels out; only what the change itself added or removed remains.
* The lower bound is the MORE CAUTIOUS of (a) the percentile of the block bootstrap and (b) a Student-t bound on the block differences (df = blocks - 1):
  the bootstrap alone is unreliable with few blocks and in the far tail, the t bound alone ignores the shape of the data.
* SUCCESSIVE WINDOWS. The validation period is cut into N_WINDOWS distinct consecutive windows; the improvement must be positive in every window that holds
  enough ideas, and at least two windows must hold enough. One lucky month does not pass.
* NOT ONE ASSET. Removing any single asset must leave the improvement positive, and at least MIN_ASSETS assets must have ideas.
* COST STRESS. The same comparison is repeated with every cost (fees, spread, slippage) multiplied by COST_STRESS: an improvement that only exists with
  optimistic costs is not an improvement.
* If any of the structural conditions cannot be checked (too few blocks, windows, assets) the answer is INCONCLUSIVE, never "accepted".

Every number below can only make acceptance harder than before; none was chosen to obtain more adoptions. They are prudence choices, not optimised values.
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from scipy import stats as _st

DAY_MS = 86_400_000
N_WINDOWS = 3                  # distinct, consecutive validation windows
MIN_WINDOW_IDEAS = 8           # ideas of EACH version a window needs to be judged on its own
MIN_WINDOWS_TESTABLE = 2       # windows that must be judgeable (and positive)
MIN_BLOCKS = 12                # blocks holding at least one idea: below this the interval is not worth reading
MIN_ASSETS = 2                 # distinct assets with ideas
COST_STRESS = 2.0              # every estimated cost doubled for the stress run
N_BOOT = 4000
LOOK_BUDGET_SPLIT = "alpha / (k * (k + 1))"   # sum over k = 1 for all looks: the total error budget of one hypothesis is spent once, whatever the number of looks


def look_alpha(alpha_family: float, k: int) -> float:
    """Level of the k-th look (k >= 1) at the SAME hypothesis. The levels of all looks add up to `alpha_family`, so looking again and again at a growing sample
    cannot raise the chance of a false adoption above the budget of that hypothesis (the first look gets half, the second a sixth, ...)."""
    k = max(1, int(k))
    return float(alpha_family) / (k * (k + 1))


def prepare(df: pd.DataFrame | None) -> pd.DataFrame:
    """Normalise a frame of ideas: ts, symbol, end_ts, r_net, cost_r. Missing columns get neutral values (a missing symbol is one pseudo-asset, a missing
    end_ts means the idea lasts an instant, a missing cost is zero), which makes the structural checks stricter, not looser."""
    if df is None or len(df) == 0:
        return pd.DataFrame({"ts": pd.Series(dtype="int64"), "symbol": pd.Series(dtype="object"), "end_ts": pd.Series(dtype="int64"),
                             "r_net": pd.Series(dtype="float64"), "cost_r": pd.Series(dtype="float64")})
    out = pd.DataFrame({"ts": df["ts"].astype("int64").to_numpy(), "r_net": df["r_net"].astype(float).to_numpy()})
    out["symbol"] = df["symbol"].astype(str).to_numpy() if "symbol" in df else "?"
    out["end_ts"] = df["end_ts"].astype("int64").to_numpy() if "end_ts" in df else out["ts"]
    c = df["cost_r"].astype(float).fillna(0.0).to_numpy() if "cost_r" in df else np.zeros(len(df))
    out["cost_r"] = c
    return out.sort_values("ts", kind="stable").reset_index(drop=True)


def block_length_ms(*frames: pd.DataFrame) -> int:
    """At least one day, and at least twice the longest idea (so that an idea and its neighbours do not straddle many blocks)."""
    d = [float((f["end_ts"] - f["ts"]).quantile(0.9)) for f in frames if len(f)]
    return int(max(DAY_MS, 2 * max(d) if d else 0))


def _block_sums(f: pd.DataFrame, t0: int, n_blocks: int, block_ms: int, col: str = "r_net") -> np.ndarray:
    idx = ((f["ts"].to_numpy() - t0) // block_ms).astype(int).clip(0, n_blocks - 1)
    return np.bincount(idx, weights=f[col].to_numpy(float), minlength=n_blocks)[:n_blocks]


def _lower(d: np.ndarray, alpha: float, n_boot: int, seed: int) -> tuple[float, float, float]:
    """(mean, cautious lower bound at one-sided level alpha, share of bootstrap means above zero) for per-block values `d`."""
    b = len(d)
    mean = float(d.mean())
    if b < 3:
        return mean, -np.inf, float(mean > 0)                      # two blocks or fewer: no interval can be read
    if float(d.std(ddof=1)) == 0.0:
        return mean, mean, float(mean > 0)                         # every block identical: the interval is a point
    rng = np.random.default_rng(seed)
    boots = np.concatenate([rng.choice(d, (min(1000, n_boot - i), b), replace=True).mean(axis=1) for i in range(0, n_boot, 1000)])
    pct = float(np.percentile(boots, 100 * alpha))
    tb = mean - float(_st.t.ppf(1 - alpha, b - 1)) * float(d.std(ddof=1)) / np.sqrt(b)
    return mean, min(pct, tb), float((boots > 0).mean())


def paired_block_test(champion: pd.DataFrame, challenger: pd.DataFrame, alpha: float, *, n_windows: int = N_WINDOWS, seed: int = 11, n_boot: int = N_BOOT,
                      stress: float = COST_STRESS) -> dict[str, Any]:
    """Champion vs challenger over the same period. Returns every number a decision needs and the plain list of unmet structural conditions in `missing`
    (non-empty -> the verdict must be 'inconclusive'). It does not decide; `decide` does."""
    a, b = prepare(champion), prepare(challenger)
    out: dict[str, Any] = {"alpha": alpha, "n_champion": len(a), "n_challenger": len(b), "missing": []}
    if len(a) == 0 or len(b) == 0:
        out["missing"].append("one of the two versions has no idea in the validation period")
        return out
    t0, t1 = int(min(a["ts"].min(), b["ts"].min())), int(max(a["ts"].max(), b["ts"].max()))
    blk = block_length_ms(a, b)
    nb = int((t1 - t0) // blk) + 1
    sa, sb = _block_sums(a, t0, nb, blk), _block_sums(b, t0, nb, blk)
    ca, cb = np.bincount(((a["ts"] - t0) // blk).astype(int).clip(0, nb - 1), minlength=nb), np.bincount(((b["ts"] - t0) // blk).astype(int).clip(0, nb - 1), minlength=nb)
    used = (ca + cb) > 0
    d = sb - sa
    mean, lo, pb = _lower(d, alpha, n_boot, seed)
    out.update(block_ms=blk, n_blocks=nb, blocks_with_ideas=int(used.sum()), mean_champion=float(a["r_net"].mean()), mean_challenger=float(b["r_net"].mean()),
               diff_per_block=mean, diff_lo=lo, p_better=pb, diff_per_idea=float(b["r_net"].mean() - a["r_net"].mean()))
    if used.sum() < MIN_BLOCKS:
        out["missing"].append(f"only {int(used.sum())} time blocks hold ideas (need {MIN_BLOCKS}): too few independent periods")
    # ---- distinct consecutive windows
    edges = np.linspace(t0, t1 + 1, n_windows + 1)
    wins: list[dict[str, Any]] = []
    for w in range(n_windows):
        ma = (a["ts"] >= edges[w]) & (a["ts"] < edges[w + 1])
        mb = (b["ts"] >= edges[w]) & (b["ts"] < edges[w + 1])
        ok = int(ma.sum()) >= MIN_WINDOW_IDEAS and int(mb.sum()) >= MIN_WINDOW_IDEAS
        dw = float(b.loc[mb, "r_net"].sum() - a.loc[ma, "r_net"].sum())
        wins.append({"from": int(edges[w]), "to": int(edges[w + 1]), "n_champion": int(ma.sum()), "n_challenger": int(mb.sum()), "testable": ok, "diff_r": dw if ok else None,
                     "mean_champion": float(a.loc[ma, "r_net"].mean()) if ma.any() else None, "mean_challenger": float(b.loc[mb, "r_net"].mean()) if mb.any() else None})
    out["windows"] = wins
    testable = [w for w in wins if w["testable"]]
    out["windows_testable"] = len(testable)
    out["windows_all_positive"] = bool(testable) and all(float(w["diff_r"]) > 0 for w in testable)
    if len(testable) < MIN_WINDOWS_TESTABLE:
        out["missing"].append(f"only {len(testable)} validation windows hold {MIN_WINDOW_IDEAS}+ ideas of each version (need {MIN_WINDOWS_TESTABLE})")
    # ---- one asset must not carry the result
    assets = sorted(set(a["symbol"]) | set(b["symbol"]))
    per_asset = {s: float(b.loc[b["symbol"] == s, "r_net"].sum() - a.loc[a["symbol"] == s, "r_net"].sum()) for s in assets}
    out["per_asset_diff_r"] = per_asset
    out["assets"] = len(assets)
    if len(assets) < MIN_ASSETS:
        out["missing"].append(f"ideas from {len(assets)} asset(s) only (need {MIN_ASSETS}): a result on one market says nothing about the others")
        out["asset_robust"] = False
    else:
        total = sum(per_asset.values())
        out["asset_robust"] = all(total - v > 0 for v in per_asset.values()) if total > 0 else False      # drop any one asset: still better
    # ---- cost stress: every estimated cost multiplied
    ra, rb = a["r_net"] - (stress - 1.0) * a["cost_r"], b["r_net"] - (stress - 1.0) * b["cost_r"]
    stress_diff = float(rb.sum() - ra.sum())
    out.update(stress=stress, stress_diff_r=stress_diff, stress_mean_challenger=float(rb.mean()), stress_mean_champion=float(ra.mean()), stress_positive=bool(stress_diff > 0),
               data_end_ts=int(max(a["end_ts"].max(), b["end_ts"].max())))
    return out


def decide(res: dict[str, Any], min_n: int) -> tuple[str, str]:
    """('accepted' | 'rejected' | 'inconclusive', reason). Order matters: missing structure is never turned into a rejection, nor into an acceptance."""
    if res["n_champion"] < min_n or res["n_challenger"] < min_n:
        return "inconclusive", f"fewer than {min_n} validation ideas ({res['n_champion']} champion / {res['n_challenger']} challenger): not enough evidence either way"
    if res["missing"]:
        return "inconclusive", "; ".join(res["missing"])
    if not (res["diff_lo"] > 0 and res["mean_challenger"] > 0):
        return "rejected", ("not shown to beat the current version net of costs on unseen data (block-paired bound %+.3f R per block)" % res["diff_lo"]
                            if res["mean_challenger"] > 0 else "still negative after costs")
    if not res["windows_all_positive"]:
        return "rejected", "the improvement is not positive in every successive validation window"
    if not res["asset_robust"]:
        return "rejected", "the improvement disappears when a single asset is removed"
    if not res["stress_positive"]:
        return "rejected", f"the improvement disappears when every cost is multiplied by {res['stress']:g}"
    return "accepted", "better than the current version in the block-paired test, in every window, without any single asset, and with costs multiplied"


def block_lower_mean(r: np.ndarray, ts: np.ndarray, alpha: float, *, seed: int = 11, n_boot: int = N_BOOT) -> dict[str, Any]:
    """Mean net R of ONE group of ideas (not a comparison) with a cautious lower bound from whole time blocks. Used to screen refused ideas and a suspended
    strategy's shadow ideas. Ratio estimator: total R / number of ideas, resampling blocks."""
    r, ts = np.asarray(r, float), np.asarray(ts, np.int64)
    if len(r) == 0:
        return {"n": 0, "mean": None, "lo": None, "blocks": 0}
    t0 = int(ts.min())
    nb = int((int(ts.max()) - t0) // DAY_MS) + 1
    idx = ((ts - t0) // DAY_MS).astype(int)
    s, c = np.bincount(idx, weights=r, minlength=nb), np.bincount(idx, minlength=nb).astype(float)
    used = c > 0
    s, c = s[used], c[used]
    nbu = len(s)
    mean = float(s.sum() / c.sum())
    if nbu < 3:
        return {"n": int(len(r)), "mean": mean, "lo": -np.inf, "blocks": int(nbu)}
    rng = np.random.default_rng(seed)
    pick = rng.integers(0, nbu, (n_boot, nbu))
    boots = s[pick].sum(axis=1) / np.maximum(c[pick].sum(axis=1), 1.0)
    pct = float(np.percentile(boots, 100 * alpha))
    contrib = s - mean * c                                                  # linearised ratio residuals: their spread gives the t-based standard error
    tb = mean - float(_st.t.ppf(1 - alpha, nbu - 1)) * float(contrib.std(ddof=1)) / (c.mean() * np.sqrt(nbu))
    return {"n": int(len(r)), "mean": mean, "lo": min(pct, tb), "blocks": int(nbu)}
