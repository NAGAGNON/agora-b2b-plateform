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


MAX_COST_TO_RISK = 0.60                               # the V1 Risk Engine refuses a trade whose round-trip cost exceeds 60% of the stop distance (risk/engine.py)


def build_report(ideas: pd.DataFrame, scenarios: tuple[FeeScenario, ...] = SCENARIOS, headline: FeeScenario = BASE_TIER, *, is_frac: float = 0.6,
                 max_cost_to_risk: float = MAX_COST_TO_RISK) -> dict[str, Any]:
    """Study tables for every fee scenario. `tf_run` (the signal timeframe the strategy was RUN on) is the grouping timeframe.

    Besides the full population, each scenario carries a `tradable` study on the ideas the V1 Risk Engine would not refuse for cost (round-trip cost,
    entry plus a stop exit, <= `max_cost_to_risk` of the stop distance). That is a restriction known at entry, never a loosening, and it is the population a real run could trade.
    """
    ideas = ideas.copy()
    ideas["tf"] = ideas["tf_run"]
    rep: dict[str, Any] = {"ideas": int(len(ideas)), "resolved": int(ideas["gross_r"].notna().sum()), "symbols": sorted(ideas["symbol"].unique().tolist()),
                           "span": [int(ideas["ts"].min()), int(ideas["ts"].max())], "headline_scenario": headline.name, "scenarios": {}}
    for sc in scenarios:
        priced = apply_scenario(ideas, sc)
        tradable = priced[priced["cost_r_ex_ante"] <= max_cost_to_risk]          # selection uses the cost known AT ENTRY (a stop-exit), never the realised one
        by_dir = priced.groupby("direction").agg(n=("r_net_s", "size"), gross_r=("gross_r", "mean"), net_r=("r_net_s", "mean")).reset_index()
        rep["scenarios"][sc.name] = {"fees": {"maker": sc.maker, "taker": sc.taker, "target_exit": sc.target_exit, "limit_entries": sc.limit_entries},
                                     "study": json.loads(study_table(priced, by=("strategy", "tf"), is_frac=is_frac).reset_index().to_json(orient="records")),
                                     "tradable": json.loads(study_table(tradable, by=("strategy", "tf"), is_frac=is_frac).reset_index().to_json(orient="records")),
                                     "tradable_share": float(len(tradable) / len(priced)) if len(priced) else float("nan"),
                                     "directions": json.loads(by_dir.to_json(orient="records")),
                                     "assets": json.loads(asset_table(priced).reset_index().to_json(orient="records"))}
    return rep


_VERDICT_NOTE = {"EDGE_CANDIDATE": "worth paper-trading under the V1 validation rules; NOT validated", "LOSING": "negative in both halves of the sample",
                 "INCONCLUSIVE": "no reliable sign", "TOO_FEW_IDEAS": "not enough ideas in one half or on enough symbols"}


def _fmt(x: Any, nd: int = 2) -> str:
    return "-" if x is None or (isinstance(x, float) and x != x) else f"{x:.{nd}f}"


def report_markdown(rep: dict[str, Any]) -> str:
    """The study as readable Markdown: headline scenario first, then how the verdicts move with the fee assumptions. No prose claims beyond the numbers."""
    head = rep["headline_scenario"]
    ms = lambda ms_: pd.to_datetime(ms_, unit="ms", utc=True).strftime("%Y-%m-%d")                         # noqa: E731
    out = [f"# Strategy study (historical candles, simulated)", "",
           f"* ideas: {rep['ideas']} ({rep['resolved']} measured to an exit), symbols: {len(rep['symbols'])}, span: {ms(rep['span'][0])} -> {ms(rep['span'][1])}",
           f"* headline fee scenario: **{head}** (maker {rep['scenarios'][head]['fees']['maker']:.2%}, taker {rep['scenarios'][head]['fees']['taker']:.2%}); "
           "scenarios named `what_if_*` are hypothetical and do not apply to a small account",
           "* a verdict needs BOTH time halves positive and the lower 5th percentile of the out-of-sample mean above zero; `tests` = number of strategy x timeframe "
           "combinations examined (more tests = more chance that one looks good by luck)",
           "* nothing here is a performance claim: it is a measurement on past data, before any guarantee of the future", ""]
    for name, sc in rep["scenarios"].items():
        rows = sc["study"]
        out += [f"## Scenario `{name}`" + ("  (headline)" if name == head else ""), "",
                "| strategy | tf | ideas | symbols | gross R | net R | PF | in-sample net R | out-of-sample net R | OOS 5th pct | verdict |", "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|"]
        for r in rows:
            out.append(f"| {r['strategy']} | {r['tf']} | {r['n']} | {r['symbols']} | {_fmt(r['gross_r'], 3)} | {_fmt(r['net_r'], 3)} | {_fmt(r['pf'])} | {_fmt(r['is_net_r'], 3)} | "
                       f"{_fmt(r['oos_net_r'], 3)} | {_fmt(r['oos_lo5'], 3)} | {r['verdict']} |")
        out.append("")
        if name == head:
            tr = sc.get("tradable") or []
            out += [f"### Tradable subset: ideas whose round-trip cost is at most {MAX_COST_TO_RISK:.0%} of the stop distance (the V1 Risk Engine rule); "
                    f"{sc['tradable_share']:.1%} of the ideas", "",
                    "| strategy | tf | ideas | symbols | gross R | net R | PF | in-sample net R | out-of-sample net R | OOS 5th pct | verdict |", "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|"]
            for r in tr:
                out.append(f"| {r['strategy']} | {r['tf']} | {r['n']} | {r['symbols']} | {_fmt(r['gross_r'], 3)} | {_fmt(r['net_r'], 3)} | {_fmt(r['pf'])} | {_fmt(r['is_net_r'], 3)} | "
                           f"{_fmt(r['oos_net_r'], 3)} | {_fmt(r['oos_lo5'], 3)} | {r['verdict']} |")
            out += ["", "### Long vs short (all ideas; shorts need derivatives and are not tradable on spot)", "", "| direction | ideas | gross R | net R |", "|---|---:|---:|---:|"]
            for dr in sc["directions"]:
                out.append(f"| {'long' if dr['direction'] > 0 else 'short'} | {dr['n']} | {_fmt(dr['gross_r'], 3)} | {_fmt(dr['net_r'], 3)} |")
            out.append("")
            out += ["### Per asset (net R of every idea on that symbol; descriptive, no verdict)", "", "| symbol | ideas | gross R | net R | win rate | median stop % |", "|---|---:|---:|---:|---:|---:|"]
            for a in sc["assets"]:
                out.append(f"| {a['symbol']} | {a['n']} | {_fmt(a['gross_r'], 3)} | {_fmt(a['net_r'], 3)} | {_fmt(a['win'], 2)} | {_fmt(a['stop_pct'])} |")
            out.append("")
    out += ["## Verdict meanings", ""] + [f"* `{k}`: {v}" for k, v in _VERDICT_NOTE.items()]
    return "\n".join(out) + "\n"
