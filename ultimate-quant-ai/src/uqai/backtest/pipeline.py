"""End-to-end, reproducible strategy study on real history: universe -> history -> idea tables per signal timeframe -> re-priced -> verdicts.

Everything the user needs to repeat the study on their own machine in one command (`uqai research`). Heavy work (the analysis of a year of
5-minute candles per symbol) is spread over processes, one symbol per task, and every intermediate table is written to disk so a crash or a
change of fee scenario never forces a recompute: the funnel stores GROSS outcomes, fee scenarios are applied afterwards.
"""
from __future__ import annotations

import dataclasses
import json
import os
import pickle
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

import pandas as pd

from ..config import Config
from ..data.db import CandleStore, Database
from ..data.history import build_timeframes, fill_no_trade_bars
from ..types import Instrument
from .costmodel import BASE_TIER, SCENARIOS, FeeScenario, apply_scenario
from .funnel import collect_funnel
from .study import asset_table, study_table

ALL_SIGNAL_TFS = ("15m", "1h", "4h")
HISTORY_EXCHANGE = "history"                         # CandleStore namespace for downloaded research candles (the venue is recorded in the report)


def load_candles(db_path: str | Path, venue: str, symbol: str) -> tuple[dict[str, pd.DataFrame], int]:
    """5m candles of `symbol` from the store, no-trade slots represented as flat bars, derived timeframes built. Returns (frames, bars_added)."""
    db = Database(db_path)
    try:
        df5 = CandleStore(db).load(venue, symbol, "5m")
    finally:
        db.close()
    df5, added = fill_no_trade_bars(df5)
    return build_timeframes(df5), added


def _work(args: tuple[Any, ...]) -> tuple[str, str, int, int, str]:
    cfg, inst, db_path, venue, tf, out_dir, through, derivs_path, only = args
    sym = inst.symbol
    try:
        candles, added = load_candles(db_path, venue, sym)
        derivs = None
        if derivs_path:
            from ..data.derivs import DerivHistory
            with open(derivs_path, "rb") as f:
                derivs = DerivHistory(pickle.load(f))
        cfgs = dataclasses.replace(cfg, strategies={sid: {**cfg.strategies.get(sid, {}), "signal_tf": tf} for sid in _all_ids()})
        df = collect_funnel(cfgs, {sym: inst}, {sym: candles}, through=through, derivs=derivs, strategies=frozenset(only) if only else None)
        df.to_pickle(os.path.join(out_dir, f"{sym.replace('/', '_')}__{tf}.pkl"))
        return sym, tf, len(df), added, ""
    except Exception as e:                                       # noqa: BLE001 - one symbol failing must not lose the others
        return sym, tf, -1, 0, f"{type(e).__name__}: {e}"[:300]


def _all_ids() -> list[str]:
    from ..strategies.library import ALL
    return [c.id for c in ALL]


def run_funnels(cfg: Config, instruments: dict[str, Instrument], db_path: str | Path, venue: str, tfs: tuple[str, ...], out_dir: str | Path, *, jobs: int = 4,
                through: float = 0.0, derivs_path: str | None = None, only: tuple[str, ...] | None = None) -> tuple[dict[str, dict[str, int]], dict[str, str]]:
    """One funnel per (symbol, signal timeframe). Returns ({tf: {symbol: ideas}}, {"symbol/tf": error}); -1 ideas = failed. Delete the folder to recompute."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    tasks = [(cfg, inst, str(db_path), venue, tf, str(out), through, derivs_path, only) for tf in tfs for inst in instruments.values()]
    res: dict[str, dict[str, int]] = {tf: {} for tf in tfs}
    errors: dict[str, str] = {}
    with ProcessPoolExecutor(max_workers=max(1, jobs)) as ex:
        for sym, tf, n, _added, err in ex.map(_work, tasks):
            res[tf][sym] = n
            if err:
                errors[f"{sym}/{tf}"] = err
    return res, errors


def load_ideas(out_dir: str | Path, tfs: tuple[str, ...] | None = None) -> pd.DataFrame:
    frames = []
    for f in sorted(Path(out_dir).glob("*__*.pkl")):
        sym_part, tf = f.stem.rsplit("__", 1)
        if tfs is not None and tf not in tfs:
            continue
        d = pd.read_pickle(f)
        if len(d):
            d["tf_run"] = tf
            frames.append(d)
    return pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()


def build_report(ideas: pd.DataFrame, scenarios: tuple[FeeScenario, ...] = SCENARIOS, headline: FeeScenario = BASE_TIER, *, is_frac: float = 0.6) -> dict[str, Any]:
    """Study tables for every fee scenario. `tf_run` (the signal timeframe the strategy was RUN on) is the grouping timeframe."""
    ideas = ideas.copy()
    ideas["tf"] = ideas["tf_run"]
    rep: dict[str, Any] = {"ideas": int(len(ideas)), "resolved": int(ideas["gross_r"].notna().sum()), "symbols": sorted(ideas["symbol"].unique().tolist()),
                           "span": [int(ideas["ts"].min()), int(ideas["ts"].max())], "headline_scenario": headline.name, "scenarios": {}}
    for sc in scenarios:
        priced = apply_scenario(ideas, sc)
        rep["scenarios"][sc.name] = {"fees": {"maker": sc.maker, "taker": sc.taker, "target_exit": sc.target_exit, "limit_entries": sc.limit_entries},
                                     "study": json.loads(study_table(priced, by=("strategy", "tf"), is_frac=is_frac).reset_index().to_json(orient="records")),
                                     "assets": json.loads(asset_table(priced).reset_index().to_json(orient="records"))}
    return rep
