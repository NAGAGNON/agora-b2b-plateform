"""Post-trade review: separate the quality of the DECISION from the quality of the OUTCOME.

A losing trade can be a correct decision (variance) and a winning trade a poor one (luck). So every closed trade gets
* an outcome (net R, from the books),
* a process score: did the decision follow the rules the bot claims to follow, judged only with what was known at decision time,
* zero or more error tags, each backed by a rule that can be read below; tags that need data we do not have stay UNKNOWN rather than guessed.
Tags feed the hypothesis step; one occurrence proves nothing, only recurrence does.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any, Mapping

import pandas as pd

from ..timeframes import index_ms

POST_BARS = 48                       # how many candles after the exit are looked at to judge the exit itself

ERROR_KINDS = {
    "stop_too_tight": "stopped out, then price reached the original target soon after",
    "late_entry": "loss with almost no favourable excursion: the move was probably already spent",
    "false_breakout": "breakout-type entry stopped out within a few bars without follow-through",
    "wrong_regime": "taken in a regime this strategy declares unfavourable",
    "premature_exit": "left before target, then price ran far beyond the exit",
    "costs_decided_it": "the trade was right before costs; fees and slippage made it a loss",
    "stop_slippage": "stop filled much worse than planned (gap or thin book)",
    "dead_trade": "closed by the time stop with almost no movement: capital tied up for nothing",
    "contradiction_ignored": "the brains disagreed at entry and the trade lost",
}


CRITICAL_CHECKS = ("edge_positive_after_costs_or_flagged_exploratory", "regime_not_unfavourable", "plan_followed_no_manual_override")


@dataclass
class TradeReview:
    trade_id: int
    strategy: str
    regime: str | None
    r_mult: float
    process_score: float                      # share of process checks passed, 0..1
    checks: dict[str, bool]
    errors: list[str] = field(default_factory=list)
    unknown: list[str] = field(default_factory=list)        # error kinds that could not be evaluated for lack of data
    quadrant: str = ""                        # good/bad decision x good/bad outcome

    def as_dict(self) -> dict[str, Any]:
        return {"trade_id": self.trade_id, "strategy": self.strategy, "regime": self.regime, "r": self.r_mult, "process": self.process_score,
                "checks": self.checks, "errors": self.errors, "unknown": self.unknown, "quadrant": self.quadrant}


def _meta(decision: Mapping[str, Any] | None) -> dict[str, Any]:
    if not decision:
        return {}
    inp = decision.get("inputs")
    if isinstance(inp, str):
        try:
            inp = json.loads(inp)
        except ValueError:
            inp = {}
    return (inp or {}).get("meta", {}) or {}


def after_exit(post: pd.DataFrame | None, exit_ts: int) -> pd.DataFrame | None:
    """Keep ONLY the candles that open at or after the exit, oldest first. A candle that opened before the exit contains prices the position already
    lived through (and its high/low may predate the exit), so it can never be evidence about what happened afterwards. Frames without timestamps (a
    plain integer index) cannot be checked here: the caller vouches for them (`CandleMemory.after` does)."""
    if post is None:
        return None
    if isinstance(post.index, pd.DatetimeIndex):
        post = post.sort_index()
        post = post[index_ms(post.index) >= int(exit_ts)]
    return post


def window_ms(tf: Any, bars: int = POST_BARS) -> int:
    return int(bars) * _tf_min(tf) * 60_000


def review_trade(t: Mapping[str, Any], decision: Mapping[str, Any] | None = None, post: pd.DataFrame | None = None, *, unfavorable: frozenset[str] = frozenset(),
                 family_breakout: bool = False, post_bars: int = POST_BARS) -> TradeReview:
    """`t`: a row of the trades table. `decision`: the entry decision row (optional). `post`: candles AFTER the exit (optional; only used to judge
    exits - it is never used to judge the decision, which must stand on what was known then)."""
    post = after_exit(post, int(t["exit_ts"]))
    r = float(t["r_mult"] or 0.0)
    reason = str(t.get("exit_reason") or "").lower()
    d = int(1 if str(t.get("side", "buy")).lower() in ("buy", "long", "1") else -1)
    mfe, mae = float(t.get("mfe") or 0.0), float(t.get("mae") or 0.0)
    bars_held = max(1, int((int(t["exit_ts"]) - int(t["entry_ts"])) / 60_000 / max(1, _tf_min(t.get("tf")))))
    meta = _meta(decision)
    regime = t.get("regime")

    # ---- process checks: what the decision knew, not what happened afterwards
    checks: dict[str, bool] = {}
    if decision is not None:
        ev = decision.get("expectancy_r")
        exploratory = bool(t.get("exploratory"))
        checks["edge_positive_after_costs_or_flagged_exploratory"] = exploratory or (ev is not None and float(ev) > 0)
        reward_r, cost_r = meta.get("reward_r"), decision.get("cost_r")
        if reward_r and cost_r is not None:
            checks["costs_within_35pct_of_reward"] = float(cost_r) <= 0.35 * float(reward_r)
        if meta.get("consensus_note"):
            checks["no_brain_disagreement_at_entry"] = False
    checks["regime_not_unfavourable"] = not (regime and regime in unfavorable)
    checks["plan_followed_no_manual_override"] = not any(k in reason for k in ("manual", "unmanaged", "outside"))
    checks["stop_respected_within_tolerance"] = not ("stop" in reason and r < -1.6)
    score = sum(checks.values()) / len(checks) if checks else 0.0

    errs: list[str] = []
    unk: list[str] = []
    if "regime_not_unfavourable" in checks and not checks["regime_not_unfavourable"] and r < 0:
        errs.append("wrong_regime")
    if r < 0 and "stop" in reason and mfe < 0.25 and bars_held <= 6:
        errs.append("late_entry")
    if r < 0 and "stop" in reason and family_breakout and bars_held <= 6 and mfe < 0.5:
        errs.append("false_breakout")
    if "stop" in reason and r < -1.6:
        errs.append("stop_slippage")
    if "time" in reason and abs(r) < 0.3:
        errs.append("dead_trade")
    fees_r = float(t.get("fees") or 0.0) / float(t["risk_amt"]) if t.get("risk_amt") else 0.0
    if r < 0 and r + fees_r > 0:
        errs.append("costs_decided_it")
    if r < 0 and meta.get("consensus_note"):
        errs.append("contradiction_ignored")

    risk_u = float(t["risk_amt"]) / float(t["qty"]) if t.get("risk_amt") and t.get("qty") else None
    reward_r = meta.get("reward_r")
    if post is None or risk_u is None:
        unk += ["stop_too_tight", "premature_exit"]
    else:
        fut = post.iloc[:post_bars]
        ex = float(t["exit_px"])
        if len(fut):
            fav = ((fut["high"].max() - ex) if d > 0 else (ex - fut["low"].min())) / risk_u
            stop_rule = "stop" in reason and bool(reward_r)
            exit_rule = "target" not in reason and "stop" not in reason
            if stop_rule and fav >= float(reward_r) + 1.0:
                errs.append("stop_too_tight")                 # the idea was right; the stop was not placed where noise could not reach it
            if exit_rule and fav >= 1.5:
                errs.append("premature_exit")
            if len(fut) < post_bars:
                # A short window can CONFIRM an error (the best price seen can only grow with more candles) but it can never clear a trade:
                # whatever was not detected stays unknown instead of being reported as "no error".
                if stop_rule and "stop_too_tight" not in errs:
                    unk.append("stop_too_tight")
                if exit_rule and "premature_exit" not in errs:
                    unk.append("premature_exit")
        else:
            unk += ["stop_too_tight", "premature_exit"]

    good_decision = score >= 0.75 and all(checks[k] for k in CRITICAL_CHECKS if k in checks)      # breaking a core rule makes a decision weak whatever the rest says
    good_outcome = r > 0
    quadrant = {(True, True): "sound decision, good outcome", (True, False): "sound decision, bad outcome (variance)",
                (False, True): "weak decision, good outcome (luck)", (False, False): "weak decision, bad outcome"}[(good_decision, good_outcome)]
    return TradeReview(int(t.get("id", 0)), str(t["strategy"]), regime, r, score, checks, errs, unk, quadrant)


def _tf_min(tf: Any) -> int:
    return {"1m": 1, "5m": 5, "15m": 15, "1h": 60, "4h": 240}.get(str(tf), 15)
