"""Long-horizon study (4h .. 1d bars, holds from 1 to 40 days): the whole validation pipeline in one reproducible function.

Question asked: does any strategy family show a statistical edge AFTER costs on horizons of 4 hours and more, on a multi-asset universe?
Everything below is computed on real candles; nothing is tuned to produce trades.  The order of the evidence is deliberate:

1. a grid of `horizon.FAMILIES x timeframes x exits` is run once, at a fixed realistic cost;
2. screening on the DEVELOPMENT window only, with max-t family-wise and Benjamini-Hochberg corrections for the size of the grid;
3. the finalists chosen on development data get ONE look at the held-out window;
4. an expanding walk-forward of the selection procedure itself, against random picks;
5. family-level hypotheses (a handful) instead of 700 correlated ones, with a Bonferroni correction;
6. regimes, and a regime-switching combination evaluated walk-forward;
7. robustness: costs (break-even), protective stops, survivorship cohorts;
8. a null experiment: the identical pipeline on shuffled markets, to measure its false-positive rate;
9. the economics at small capital.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

import numpy as np
import pandas as pd

from . import horizon as hz

TFS = ("4h", "8h", "12h", "1d")
LONG_EXITS = ("H3d", "H5d", "H10d", "H20d", "H40d", "sig")          # holds of 3 days and more (a 1-2 day hold never covers its own cost)
COST_SCAN = (0.0, 0.0010, 0.0015, 0.0020, 0.0025, 0.0030, 0.0040, 0.0050, 0.0075)
REGIMES = ("bull_lowvol", "bull_highvol", "bear_lowvol", "bear_highvol")


@dataclass
class StudyConfig:
    dev_end: str = "2024-07-01"          # everything from this day on is the held-out window
    wf_first_test: str = "2022-01-01"
    wf_months: int = 6
    boot_b: int = 2000
    min_trades: int = 300
    cost_side: float = hz.COST_SIDE
    null_seeds: int = 0
    robustness: bool = True              # cost scan, stops, cohorts
    workers: int = 4
    seed: int = 7


@dataclass
class Study:
    report: dict[str, Any] = field(default_factory=dict)
    tables: dict[str, pd.DataFrame] = field(default_factory=dict)


def build_assets(candles: dict[str, dict[str, pd.DataFrame]], syms: set[str] | None = None, min_bars: int = 400) -> dict[str, dict[str, hz.Asset]]:
    out: dict[str, dict[str, hz.Asset]] = {}
    for tf in TFS:
        out[tf] = {s: hz.make_asset(s, tf, t[tf]) for s, t in candles.items() if tf in t and len(t[tf]) > min_bars and (syms is None or s in syms)}
    return out


def _align(grid: hz.Grid, days: pd.DatetimeIndex) -> np.ndarray:
    a = grid.alpha().astype(np.float64)
    ix = grid.days.get_indexer(days)
    return np.where(ix >= 0, a[:, np.clip(ix, 0, None)], 0.0)


def _tp(x: np.ndarray, b: int = 3000, seed: int = 1) -> tuple[float, float]:
    """t-statistic and stationary-bootstrap one-sided p-value that the mean of x is > 0."""
    sd = x.std()
    t = float(x.mean() / sd * np.sqrt(len(x))) if sd > 0 else 0.0
    cnt = hz.boot_counts(len(x), b, 10, np.random.default_rng(seed))
    bm = (cnt @ x) / len(x)
    return t, float(((bm - x.mean()) >= x.mean()).mean())


def _family_series(meta: pd.DataFrame, a: np.ndarray) -> dict[str, np.ndarray]:
    lh = meta["exit"].isin(LONG_EXITS).to_numpy()
    return {f: a[((meta["family"] == f).to_numpy() & lh)].mean(0) for f in meta["family"].unique() if ((meta["family"] == f).to_numpy() & lh).any()}


def run_study(candles: dict[str, dict[str, pd.DataFrame]], cfg: StudyConfig | None = None, log: Callable[[str], None] = lambda s: None) -> Study:
    cfg = cfg or StudyConfig()
    st = Study()
    R = st.report
    assets = build_assets(candles)
    log(f"assets: { {tf: len(v) for tf, v in assets.items()} }")
    g = hz.run_grid(assets, workers=cfg.workers, cost_side=cfg.cost_side)
    days = g.days
    meta = g.meta.copy()
    meta["name"] = g.names
    A, D = g.alpha().astype(np.float64), g.daily.astype(np.float64)
    cut = int(days.searchsorted(pd.Timestamp(cfg.dev_end, tz="UTC")))
    first = int(np.argmax(np.abs(D).sum(0) > 0))
    ntr = np.array([len(g.trades[n]["net"]) for n in g.names])
    R["setup"] = {"assets": sorted({s for v in assets.values() for s in v}), "n_assets": len({s for v in assets.values() for s in v}), "configs": len(g.names),
                  "first_day": str(days[first].date()), "dev_end": cfg.dev_end, "last_day": str(days[-1].date()), "dev_days": cut - first, "holdout_days": len(days) - cut,
                  "cost_per_side_pct": cfg.cost_side * 100, "round_trip_pct": cfg.cost_side * 200, "trades_per_config": {"min": int(ntr.min()), "median": float(np.median(ntr)), "max": int(ntr.max())}}

    # ------------------------------------------------------------------ 1. grid-wide statistics
    bh = g.bh_daily["1d"].astype(float)
    R["buy_and_hold"] = {"dev": hz.perf(bh[first:cut]), "holdout": hz.perf(bh[cut:])}
    meta["alpha_dev_bp"] = A[:, first:cut].mean(1) * 1e4
    meta["alpha_ho_bp"] = A[:, cut:].mean(1) * 1e4
    meta["ret_dev_pct"] = [hz.perf(D[k, first:cut])["net_return_pct"] for k in range(len(D))]
    meta["ret_ho_pct"] = [hz.perf(D[k, cut:])["net_return_pct"] for k in range(len(D))]
    meta["maxdd_ho_pct"] = [hz.perf(D[k, cut:])["max_dd_pct"] for k in range(len(D))]
    meta["trades"] = ntr
    ts = [hz.trade_stats(g.trades[n]["net"].astype(float), g.trades[n]["gross"].astype(float), g.trades[n]["hold_days"].astype(float)) for n in g.names]
    meta["expectancy_pct"] = [t["exp_pct"] for t in ts]
    meta["profit_factor"] = [t["pf"] for t in ts]
    meta["win_rate"] = [t["win"] for t in ts]
    meta["exposure"] = g.exposure
    scr_a = hz.bootstrap_tests(A[:, first:cut], B=cfg.boot_b, seed=cfg.seed)
    scr_d = hz.bootstrap_tests(D[:, first:cut], B=cfg.boot_b, seed=cfg.seed)
    for col in ("t", "p", "p_fwer", "q_bh"):
        meta[f"{col}_alpha"] = scr_a[col].to_numpy()
        meta[f"{col}_abs"] = scr_d[col].to_numpy()
    st.tables["configs"] = meta.drop(columns=["params"])
    R["screening"] = {
        "n_configs": len(meta),
        "alpha": {"raw_p_below_5pct": int((scr_a.p < .05).sum()), "expected_by_chance": round(.05 * len(meta), 1), "fwer_below_5pct": int((scr_a.p_fwer < .05).sum()),
                  "bh_below_10pct": int((scr_a.q_bh < .10).sum()), "best_t": float(scr_a.t.max()), "best_p_fwer": float(scr_a.p_fwer[scr_a.t.argmax()]), "best": g.names[int(scr_a.t.argmax())]},
        "absolute": {"raw_p_below_5pct": int((scr_d.p < .05).sum()), "fwer_below_5pct": int((scr_d.p_fwer < .05).sum()), "bh_below_10pct": int((scr_d.q_bh < .10).sum()),
                     "best_t": float(scr_d.t.max()), "best_p_fwer": float(scr_d.p_fwer[scr_d.t.argmax()]), "best": g.names[int(scr_d.t.argmax())]},
        "note": "alpha = daily return minus the same average exposure held passively; absolute = plain net return (mostly the bull market of 2019-2024)"}
    st.tables["screening_top"] = meta.sort_values("t_alpha", ascending=False).head(15)[["name", "t_alpha", "p_alpha", "p_fwer_alpha", "q_bh_alpha", "alpha_dev_bp", "alpha_ho_bp", "trades", "expectancy_pct", "profit_factor", "win_rate", "ret_ho_pct", "maxdd_ho_pct", "exposure"]]

    # ------------------------------------------------------------------ 2. finalists: one look at the held-out window
    fin = meta.sort_values("t_alpha", ascending=False).head(10)
    ho_t = [float(A[g.names.index(n), cut:].mean() / (A[g.names.index(n), cut:].std() + 1e-18) * np.sqrt(len(days) - cut)) for n in fin["name"]]
    fin = fin.assign(t_ho_alpha=ho_t)
    st.tables["finalists_holdout"] = fin[["name", "t_alpha", "alpha_dev_bp", "alpha_ho_bp", "t_ho_alpha", "ret_dev_pct", "ret_ho_pct", "maxdd_ho_pct", "trades", "profit_factor"]]
    R["finalists"] = {"n": len(fin), "positive_holdout_alpha": int((fin["alpha_ho_bp"] > 0).sum()), "holdout_t_above_2": int((fin["t_ho_alpha"] > 2).sum()),
                      "all_configs_holdout": {"share_alpha_positive": float((meta["alpha_ho_bp"] > 0).mean()), "median_net_return_pct": float(meta["ret_ho_pct"].median())},
                      "caveat": "the finalists are variants of one idea (the same breakout rule on different bars), not ten independent confirmations"}

    # ------------------------------------------------------------------ 3. walk-forward of the selection procedure
    fl = hz.folds(days, cfg.wf_first_test, cfg.wf_months)
    wf = hz.walk_forward(A, ntr >= cfg.min_trades, fl, n_random=2000)
    x = wf["oos_alpha"][~np.isnan(wf["oos_alpha"])]
    t_wf, p_wf = _tp(x)
    rd = wf["random_dist"]
    R["walk_forward"] = {"folds": len(wf["picks"]), "oos_days": wf["n_days"], "alpha_bp_per_day": float(x.mean() * 1e4), "t": t_wf, "p_block_bootstrap": p_wf,
                         "random_picks_alpha_bp": float(rd.mean() * 1e4), "random_95pct_interval_bp": [float(np.quantile(rd, .025) * 1e4), float(np.quantile(rd, .975) * 1e4)],
                         "share_of_random_runs_at_least_as_good": float((rd >= wf["oos_mean"]).mean()),
                         "picks": [{"test_from": str(days[a].date()), "pick": g.names[k], "train_t": ts_} for a, b, k, ts_ in wf["picks"]]}

    # ------------------------------------------------------------------ 4. family-level hypotheses
    fam = _family_series(meta, A)
    famn = len(fam)
    rows = []
    for f, s in fam.items():
        td, pd_ = _tp(s[first:cut])
        th, ph = _tp(s[cut:])
        tf_, pf_ = _tp(s[first:])
        rows.append({"family": f, "configs": int(((meta["family"] == f) & meta["exit"].isin(LONG_EXITS)).sum()), "alpha_dev_bp": s[first:cut].mean() * 1e4, "t_dev": td, "p_dev": pd_,
                     "p_dev_bonferroni": min(1.0, pd_ * famn), "alpha_ho_bp": s[cut:].mean() * 1e4, "t_ho": th, "p_ho": ph, "t_full": tf_, "p_full": pf_, "p_full_bonferroni": min(1.0, pf_ * famn)})
    st.tables["family_test"] = pd.DataFrame(rows).set_index("family").sort_values("t_dev", ascending=False)
    byfam = meta.groupby("family").agg(configs=("name", "count"), alpha_dev_bp=("alpha_dev_bp", "median"), alpha_ho_bp=("alpha_ho_bp", "median"),
                                       share_positive_dev=("alpha_dev_bp", lambda v: float((v > 0).mean())), share_positive_ho=("alpha_ho_bp", lambda v: float((v > 0).mean())),
                                       median_trades=("trades", "median"), median_expectancy_pct=("expectancy_pct", "median"), median_pf=("profit_factor", "median"))
    st.tables["family_overview"] = byfam.sort_values("alpha_dev_bp", ascending=False)
    order = [f"H{h}d" for h in hz.HOLD_DAYS] + ["sig"]
    for col, tag in (("alpha_dev_bp", "dev"), ("alpha_ho_bp", "ho")):
        st.tables[f"tf_x_family_{tag}"] = meta.pivot_table(index="family", columns="tf", values=col, aggfunc="median")[list(TFS)]
        st.tables[f"hold_x_family_{tag}"] = meta.pivot_table(index="family", columns="exit", values=col, aggfunc="median")[order]
    R["horizons"] = {"median_alpha_bp_by_tf": meta.groupby("tf")[["alpha_dev_bp", "alpha_ho_bp"]].median().loc[list(TFS)].round(2).to_dict("index"),
                     "median_alpha_bp_by_hold": meta.groupby("exit")[["alpha_dev_bp", "alpha_ho_bp"]].median().loc[order].round(2).to_dict("index")}

    # ------------------------------------------------------------------ 5. regimes
    btc = candles.get("BTC/EUR", {}).get("1d")
    if btc is not None:
        c = btc["close"].copy()
        c.index = pd.DatetimeIndex(c.index)
        c.index = c.index.tz_localize("UTC") if c.index.tz is None else c.index.tz_convert("UTC")
        reg = hz.btc_regimes(c, days).to_numpy()
        tab, ab = {}, {}
        Fb = fam.get("breakout")
        for f, s in fam.items():
            tab[f] = {}
            for r in REGIMES:
                m = reg == r
                tab[f][r] = {"alpha_bp": float(s[m].mean() * 1e4), "t": float(s[m].mean() / (s[m].std() + 1e-18) * np.sqrt(m.sum())), "days": int(m.sum())}
        R["regimes"] = {"alpha_bp_and_t_by_family": tab, "days": {r: int((reg == r).sum()) for r in REGIMES}}
        names = list(fam)
        S = np.stack([fam[f] for f in names])
        oos_c = np.full(len(days), np.nan)
        oos_b = np.full(len(days), np.nan)
        log_rows = []
        for tr_end, a, b in fl:
            pick = {}
            for r in REGIMES:
                m = reg[:tr_end] == r
                if m.sum() < 120:
                    pick[r] = None
                    continue
                z = S[:, :tr_end][:, m]
                t = z.mean(1) / (z.std(1) + 1e-18) * np.sqrt(m.sum())
                k = int(np.argmax(t))
                pick[r] = k if t[k] > 1.0 else None
            for i in range(a, b):
                k = pick.get(reg[i])
                oos_c[i] = S[k, i] if k is not None else 0.0
                oos_b[i] = Fb[i] if Fb is not None else np.nan
            log_rows.append({"test_from": str(days[a].date()), **{r: (names[k] if k is not None else "cash") for r, k in pick.items()}})
        m = ~np.isnan(oos_c)
        tc, pc = _tp(oos_c[m])
        tb, pb = _tp(oos_b[m])
        R["regime_switch"] = {"alpha_bp_combo": float(oos_c[m].mean() * 1e4), "t_combo": tc, "p_combo": pc, "alpha_bp_breakout_always": float(oos_b[m].mean() * 1e4), "t_breakout_always": tb, "p_breakout_always": pb,
                              "share_of_days_in_cash": float((oos_c[m] == 0).mean()), "rule": "per regime pick the family with the best TRAINING t-statistic in that regime if t>1, else cash; applied to the next 6 months",
                              "folds": log_rows}

    # ------------------------------------------------------------------ 6. the candidate, in economic terms
    bo = ((meta["family"] == "breakout") & meta["exit"].isin(LONG_EXITS)).to_numpy()
    if bo.any():
        Sb = D[bo].mean(0)
        econ = {}
        for lab, sl in (("dev", slice(first, cut)), ("holdout", slice(cut, None)), ("full", slice(first, None))):
            econ[lab] = {f"x{s:g}": hz.perf(Sb[sl] * s) for s in (1.0, 0.5, 0.25)}
            econ[lab]["buy_and_hold"] = hz.perf(bh[sl])
        yr = pd.DataFrame({"alpha_bp_per_day": pd.Series(fam["breakout"], index=days).groupby(days.year).mean() * 1e4,
                           "strategy_return_pct": pd.Series(Sb, index=days).groupby(days.year).apply(lambda v: (np.prod(1 + v) - 1) * 100),
                           "buy_and_hold_return_pct": pd.Series(bh, index=days).groupby(days.year).apply(lambda v: (np.prod(1 + v) - 1) * 100)})
        st.tables["breakout_by_year"] = yr.loc[days[first].year:]
        R["candidate_economics"] = {"definition": "equal-weight average of the 72 breakout configurations with a hold of 3 days or more (an ensemble, not one tradable configuration)", **econ}

    # ------------------------------------------------------------------ 7. robustness
    if cfg.robustness:
        rows = []
        for c in COST_SCAN:
            gc = g if abs(c - cfg.cost_side) < 1e-12 else hz.run_grid(assets, workers=cfg.workers, cost_side=c)
            Ac = A if gc is g else _align(gc, days)
            mc = gc.meta
            r = hz.bootstrap_tests(Ac[:, first:cut], B=min(cfg.boot_b, 1000), seed=3)
            b_ = ((mc["family"] == "breakout") & mc["exit"].isin(LONG_EXITS)).to_numpy()
            Fc = Ac[b_].mean(0)
            ntc = np.array([len(gc.trades[n]["net"]) for n in gc.names])
            w = hz.walk_forward(Ac, ntc >= cfg.min_trades, fl, n_random=200)
            xw = w["oos_alpha"][~np.isnan(w["oos_alpha"])]
            t_full, p_full = _tp(Fc[first:], 2000)
            rows.append({"cost_per_side_pct": c * 100, "round_trip_pct": c * 200, "best_config_t": float(r.t.max()), "best_config_p_fwer": float(r.p_fwer[r.t.argmax()]),
                         "breakout_family_alpha_bp": float(Fc[first:].mean() * 1e4), "family_t_full": t_full, "family_p_full": p_full,
                         "walk_forward_alpha_bp": float(xw.mean() * 1e4), "walk_forward_t": float(xw.mean() / (xw.std() + 1e-18) * np.sqrt(len(xw)))})
            log(f"cost {c * 100:.2f}%/side done")
        st.tables["cost_scan"] = pd.DataFrame(rows)
        stops = []
        for k in (2.0, 3.0, 5.0):
            gs = hz.run_grid(assets, workers=cfg.workers, cost_side=cfg.cost_side, stop_k=k)
            As = _align(gs, days)
            r = hz.bootstrap_tests(As[:, first:cut], B=min(cfg.boot_b, 1000), seed=3)
            b_ = (gs.meta["family"] == "breakout").to_numpy()
            stops.append({"stop_sigma": k, "best_t": float(r.t.max()), "best_p_fwer": float(r.p_fwer[r.t.argmax()]), "breakout_median_alpha_bp": float(np.median(As[b_][:, first:cut].mean(1)) * 1e4),
                          "share_configs_positive_ho": float((As[:, cut:].mean(1) > 0).mean())})
        st.tables["stop_variant"] = pd.DataFrame(stops)
        coh = []
        for lab, cutoff in (("all", None), ("listed by end of 2022", "2022-12-31"), ("listed by 2019", "2019-12-31")):
            if cutoff is None:
                gc2, Ac2 = g, A
            else:
                keep = {s for s, t in candles.items() if "1d" in t and t["1d"].index[0] <= pd.Timestamp(cutoff, tz=t["1d"].index.tz)}
                if len(keep) < hz.MIN_XS_ASSETS:
                    continue
                gc2 = hz.run_grid(build_assets(candles, keep), workers=cfg.workers, cost_side=cfg.cost_side)
                Ac2 = _align(gc2, days)
            r = hz.bootstrap_tests(Ac2[:, first:cut], B=min(cfg.boot_b, 1000), seed=3)
            b_ = (gc2.meta["family"] == "breakout").to_numpy()
            coh.append({"universe": lab, "assets": len({s for s in gc2.syms}), "best_t": float(r.t.max()), "best_p_fwer": float(r.p_fwer[r.t.argmax()]),
                        "breakout_median_alpha_dev_bp": float(np.median(Ac2[b_][:, first:cut].mean(1)) * 1e4), "breakout_median_alpha_ho_bp": float(np.median(Ac2[b_][:, cut:].mean(1)) * 1e4)})
        st.tables["cohorts"] = pd.DataFrame(coh)

    # ------------------------------------------------------------------ 8. null experiment: same pipeline on shuffled markets
    if cfg.null_seeds > 0:
        base = {s: a for s, a in assets["4h"].items()}
        nrows = []
        for seed in range(cfg.null_seeds):
            sh = hz.shuffle_panel(base, np.random.default_rng(1000 + seed))
            na = {"4h": sh}
            for tf in ("8h", "12h", "1d"):
                na[tf] = {s: hz.resample_asset(a, tf) for s, a in sh.items() if a.n // (hz.STEP_MS[tf] // hz.STEP_MS["4h"]) > 400}
            gn = hz.run_grid(na, workers=cfg.workers, cost_side=cfg.cost_side)
            r = hz.bootstrap_tests(_align(gn, days)[:, first:cut], B=min(cfg.boot_b, 1000), seed=seed)
            nrows.append({"seed": seed, "max_t": float(r.t.max()), "raw_p_below_5pct": int((r.p < .05).sum()), "fwer_below_5pct": int((r.p_fwer < .05).sum()), "bh_below_10pct": int((r.q_bh < .10).sum())})
            log(f"null {seed + 1}/{cfg.null_seeds}")
        nd = pd.DataFrame(nrows)
        st.tables["null"] = nd
        real_best = R["screening"]["alpha"]["best_t"]
        R["null"] = {"seeds": cfg.null_seeds, "max_t_mean": float(nd.max_t.mean()), "max_t_p95": float(nd.max_t.quantile(.95)), "real_best_t": real_best,
                     "share_of_null_worlds_with_max_t_at_least_real": float((nd.max_t >= real_best).mean()),
                     "false_fwer_discoveries": int((nd.fwer_below_5pct > 0).sum()), "false_bh_discoveries": int((nd.bh_below_10pct > 0).sum()),
                     "meaning": "markets with the same bars in random order (same correlation between assets, no trend or mean reversion): how often the pipeline finds something by luck"}
    return st


def write_study(st: Study, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    (out / "tables").mkdir(exist_ok=True)

    def conv(o: Any) -> Any:
        if isinstance(o, (np.floating, np.integer)):
            return o.item()
        if isinstance(o, (np.bool_,)):
            return bool(o)
        if isinstance(o, np.ndarray):
            return o.tolist()
        if isinstance(o, pd.Timestamp):
            return str(o)
        raise TypeError(type(o))

    (out / "report.json").write_text(json.dumps(st.report, indent=1, default=conv, ensure_ascii=False))
    for k, t in st.tables.items():
        t.to_csv(out / "tables" / f"{k}.csv", index=t.index.name is not None or isinstance(t.index, pd.MultiIndex))
