"""Opportunity funnel: where does each strategy idea die, and would it have been worth keeping?

V1 refuses most trades. That is only a defect if the refused ideas would have made money after costs. This module
answers the question empirically, with no look-ahead, on the same analysis code the live bot runs:

  1. every snapshot step the 13 strategies are evaluated exactly as `collect_signals` does;
  2. each idea is passed through the real `OpportunityRanker` (the hard cost / spread / regime / chase gates) and through
     the decision-level rules that can be replayed without an account (spot has no short, contradictions, minimum score);
  3. each idea also gets its own triple-barrier outcome NET of costs, whatever the verdict was.

So for every rejection reason we can read the mean net R of what was rejected. A gate that rejects ideas whose mean net
R is clearly negative is doing its job; a gate that rejects ideas that would have been profitable is mis-calibrated.
Nothing here loosens anything: it only measures. Account-state rules (adaptive mode, cooldowns, position slots) are NOT
replayed here; the full `Backtester` covers those.
"""
from __future__ import annotations

from typing import Any, Mapping

import numpy as np
import pandas as pd

from ..analyzer import Analyzer
from ..config import Config
from ..outcomes import triple_barrier
from ..ranking import OpportunityRanker
from ..strategies.library import build_strategies
from ..timeframes import index_ms, tf_ms
from ..types import Instrument
from .engine import first_tradable_ms

# (substring of the ranker's reason, stable category name)
_CATEGORIES = (
    ("data quality", "data_quality"),
    ("news", "news_blackout"),
    ("spread", "spread"),
    ("net RR", "net_rr_after_costs"),
    ("costs eat", "cost_to_reward"),
    ("refusing to chase", "chasing"),
    ("no new entries", "regime_blocked"),
    ("instrument status", "instrument"),
    ("unfavourable", "regime_unfavourable"),
)


def categorize(reason: str) -> str:
    for needle, cat in _CATEGORIES:
        if needle in reason:
            return cat
    return "other"


def collect_funnel(cfg: Config, instruments: Mapping[str, Instrument], candles: Mapping[str, Mapping[str, pd.DataFrame]], *, step_tf: str = "15m",
                   fill_tf: str = "5m", start_ms: int | None = None, end_ms: int | None = None, strategies: frozenset[str] | None = None,
                   min_bars_left: int = 12, min_score: float = 60.0, margin: float = 15.0, shortable: frozenset[str] = frozenset(), through: float = 0.0, derivs: Any = None) -> pd.DataFrame:
    """One row per strategy idea (non-overlapping per strategy/symbol/direction, like `collect_signals`), resolved or not.

    Columns: ts, symbol, strategy, direction, tf, regime, phase, score, net_rr, gross_rr, cost_total, cost_r, stop_pct, spread_pct,
    ranker_ok, rejects (|-joined categories), short_blocked, contradicted, score_ok, passes (survives every replayable gate),
    resolved, filled, r_net, gross_r, risk_frac, prefers_limit, reason, bars. `r_net` (V1 cost model) and `gross_r` are NaN when the idea never
    resolved or a limit order never filled; `costmodel.apply_scenario` re-prices `gross_r` under any fee scenario without re-running the analysis.
    `through` > 0 only lets a limit order fill when price trades through it by that fraction (queue / adverse-selection pessimism).
    `derivs` (a `data.derivs.DerivHistory`) feeds REAL, causally-lagged funding / open-interest / liquidation stats to the three data-gated strategies;
    without it they stay silent exactly as in live trading without a derivatives feed.
    """
    lo = first_tradable_ms(candles)
    if lo is None:
        raise ValueError("not enough history to warm the indicators up")
    step, fms = tf_ms(step_tf), tf_ms(fill_tf)
    strat = {k: v for k, v in build_strategies(cfg.strategies).items() if strategies is None or k in strategies}
    ranker = OpportunityRanker(cfg.risk, cfg.costs, strat, allocator=None)
    rows: list[dict[str, Any]] = []
    for sym, inst in instruments.items():
        if sym not in candles:
            continue
        an = Analyzer(inst, cfg.ind, cfg.risk)
        an.load(dict(candles[sym]))
        fdf = candles[sym][fill_tf]
        opens = index_ms(fdf.index)
        arr = fdf[["open", "high", "low", "close", "volume"]]
        last_open = int(opens[-1])
        t0 = max(lo, start_ms or 0)
        t0 += (-t0) % step
        t1 = min(end_ms or (last_open + fms), last_open + fms)
        busy: dict[tuple[str, int], int] = {}
        now = t0
        while now < t1:
            i0 = int(np.searchsorted(opens, now, side="left"))
            if i0 >= len(opens) - min_bars_left:
                break
            snap = an.snapshot(now, check_staleness=False, derivs=derivs.stats_at(sym, now) if derivs is not None else None)
            if snap is not None and snap.dq.ok:
                ranked = []
                for sid, st in strat.items():
                    for sig in st.evaluate(snap):
                        if not sig.targets:
                            continue
                        ranked.append(ranker.rank(sig, snap, inst))
                if ranked:
                    can_short = sym in shortable
                    usable = [o for o in ranked if o.accepted and (int(o.signal.direction.value) > 0 or can_short)]
                    best = max(usable, key=lambda o: o.score) if usable else None
                    contradicted: set[int] = set()
                    if best is not None:
                        d = int(best.signal.direction.value)
                        opp = [o for o in ranked if int(o.signal.direction.value) == -d and o.score >= best.score - margin and o.signal.data_quality > 0.5]
                        if opp:
                            contradicted.add(id(best))
                    for o in ranked:
                        sig = o.signal
                        key = (sig.strategy_id, int(sig.direction.value))
                        if busy.get(key, 0) > now:
                            continue
                        d = int(sig.direction.value)
                        horizon = int(sig.tags.get("max_bars", 48) * tf_ms(sig.timeframe) / fms)
                        fwd = arr.iloc[i0: i0 + horizon + (6 if sig.prefers_limit else 0)]
                        out = triple_barrier(fwd, d, sig.entry_ref, sig.stop, sig.targets[0], horizon, 0.0, limit=sig.prefers_limit, final=True, through=through)
                        ok_resolved = bool(out.resolved and out.filled)
                        if ok_resolved:
                            busy[key] = now + max(1, out.bars) * fms
                        short_blocked = d < 0 and not can_short
                        score_ok = o.score >= min_score
                        passes = o.accepted and not short_blocked and score_ok and id(o) not in contradicted and o is best
                        risk_frac = abs(out.entry_px - sig.stop) / out.entry_px if ok_resolved and out.entry_px == out.entry_px else np.nan
                        gross_r = float(out.r_net) if ok_resolved else np.nan                      # cost 0 above: this IS the gross R
                        rows.append({
                            "ts": now, "symbol": sym, "strategy": sig.strategy_id, "direction": d, "tf": sig.timeframe, "regime": snap.regime.primary.value,
                            "phase": snap.phase.value, "score": o.score, "net_rr": o.net_rr, "gross_rr": sig.rr(0), "cost_total": o.cost.total, "cost_r": o.cost_r,
                            "stop_pct": abs(sig.entry_ref - sig.stop) / sig.entry_ref, "spread_pct": snap.spread_pct, "ranker_ok": o.accepted,
                            "rejects": "|".join(sorted({categorize(r) for r in o.rejects})), "short_blocked": short_blocked, "contradicted": id(o) in contradicted,
                            "score_ok": score_ok, "passes": passes, "resolved": bool(out.resolved), "filled": bool(out.filled),
                            "r_net": gross_r - o.cost.total / risk_frac if ok_resolved and risk_frac > 0 else np.nan,       # V1 cost model (every exit costed as a stop)
                            "gross_r": gross_r, "risk_frac": risk_frac, "prefers_limit": bool(sig.prefers_limit), "reason": out.reason, "bars": int(out.bars),
                        })
            now += step
    df = pd.DataFrame(rows)
    if len(df):
        df = df.sort_values("ts", kind="stable").reset_index(drop=True)
    return df


def funnel_summary(df: pd.DataFrame) -> pd.DataFrame:
    """Per strategy: ideas, then the survivors after each replayable stage, with the mean net R of the ideas at that stage."""
    if df.empty:
        return pd.DataFrame()
    out = []
    for sid, g in df.groupby("strategy"):
        r = g.dropna(subset=["r_net"])
        stages = {
            "ideas": g, "resolved+filled": r,
            "no_short_on_spot": r[~r["short_blocked"]],
            "ranker_ok": r[~r["short_blocked"] & r["ranker_ok"]],
            "score_ok": r[~r["short_blocked"] & r["ranker_ok"] & r["score_ok"]],
            "passes_all": r[r["passes"]],
        }
        row: dict[str, Any] = {"strategy": sid}
        for name, s in stages.items():
            row[f"n_{name}"] = len(s)
            row[f"R_{name}"] = float(s["r_net"].mean()) if name != "ideas" and len(s) else np.nan
        out.append(row)
    return pd.DataFrame(out).set_index("strategy")


def rejection_table(df: pd.DataFrame) -> pd.DataFrame:
    """Per rejection category: how many resolved ideas it removed (alone or with others) and the mean net R of those ideas.

    A category whose rejected ideas have a clearly negative mean net R is protecting capital; one whose rejected ideas are profitable
    is a candidate for recalibration (still needing out-of-sample confirmation before anything changes).
    """
    r = df.dropna(subset=["r_net"])
    rows = []
    cats = sorted({c for s in r["rejects"] for c in s.split("|") if c})
    for c in cats + ["short_blocked"]:
        m = r["short_blocked"] if c == "short_blocked" else r["rejects"].str.split("|").apply(lambda x, c=c: c in x)
        g = r[m]
        if len(g):
            rows.append({"category": c, "n": len(g), "mean_r": float(g["r_net"].mean()), "win_rate": float((g["r_net"] > 0).mean()),
                         "share_of_ideas": len(g) / max(1, len(r))})
    return pd.DataFrame(rows).set_index("category") if rows else pd.DataFrame()
