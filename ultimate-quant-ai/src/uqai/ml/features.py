"""Features of a trade idea, computed identically in research (history) and live: only information available at the decision instant.

A signal is described by what a trader would look at: the shape of the idea (direction, reward/risk, cost in R, how far the stop is), the
state of two timeframes (momentum, trend strength, volatility, volume), the multi-timeframe bias aligned with the trade direction, the
regime and the strategy family. No price level is used (a model that memorises '30000' learns nothing), and no calendar field beyond
the weekend flag.
"""
from __future__ import annotations

import math
from typing import Any

from ..snapshot import MarketSnapshot
from ..types import Regime, Signal

STRATEGY_IDS: tuple[str, ...] = ()           # filled lazily from the library so that adding a strategy needs no change here
REGIMES = tuple(r.value for r in Regime)


def _strategy_ids() -> tuple[str, ...]:
    global STRATEGY_IDS
    if not STRATEGY_IDS:
        from ..strategies.library import ALL
        STRATEGY_IDS = tuple(sorted(c.id for c in ALL))
    return STRATEGY_IDS


def _f(x: Any) -> float:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return math.nan
    return v


def signal_features(sig: Signal, snap: MarketSnapshot, cost_frac: float) -> dict[str, float]:
    d = int(sig.direction.value)
    entry = sig.entry_ref
    risk = abs(entry - sig.stop)
    f: dict[str, float] = {
        "direction": float(d),
        "tf_hours": sig.tf_hours(),
        "confidence": _f(sig.confidence),
        "rr": _f(sig.rr(0)),
        "risk_pct": risk / entry * 100.0 if entry > 0 else math.nan,
        "cost_r": cost_frac * entry / risk if risk > 0 else math.nan,
        "passive": float(sig.prefers_limit),
        "dq": _f(sig.data_quality),
        "spread_pct": _f(snap.spread_pct),
        "weekend": float(((snap.ts // 86_400_000) + 4) % 7 >= 5),                # 1970-01-01 was a Thursday
        "regime_conf": _f(snap.regime.confidence),
        "phase_aligned": float(snap.phase_direction * d),
    }
    for tf, tag in (("15m", "m15"), ("1h", "h1")):
        v = snap.views.get(tf)
        if v is None or not v.ready(30):
            for k in ("rsi", "adx", "atr_pct", "rvol", "bb_pctb", "trend_atr", "ret1_dir"):
                f[f"{tag}_{k}"] = math.nan
            continue
        atr = _f(v.get("atr"))
        f[f"{tag}_rsi"] = _f(v.get("rsi"))
        f[f"{tag}_adx"] = _f(v.get("adx"))
        f[f"{tag}_atr_pct"] = _f(v.get("atr_pct"))
        f[f"{tag}_rvol"] = _f(v.get("rvol"))
        f[f"{tag}_bb_pctb"] = _f(v.get("bb_pctb"))
        f[f"{tag}_trend_atr"] = (_f(v.get("close")) - _f(v.get("ema50"))) / atr * d if atr and atr > 0 else math.nan      # >0: price already on the trade's side of EMA50
        f[f"{tag}_ret1_dir"] = _f(v.get("ret1")) * d
    m = snap.mtf
    f["macro_aligned"], f["signal_aligned"], f["micro_aligned"] = m.htf_bias * d, m.signal_bias * d, m.micro_bias * d
    f["n_divergences"] = float(len(m.divergences))
    sid = sig.strategy_id
    for s in _strategy_ids():
        f[f"strat_{s}"] = float(sid == s)
    reg = snap.regime.primary.value
    for r in REGIMES:
        f[f"reg_{r}"] = float(reg == r)
    return f


def feature_names() -> list[str]:
    base = ["direction", "tf_hours", "confidence", "rr", "risk_pct", "cost_r", "passive", "dq", "spread_pct", "weekend", "regime_conf", "phase_aligned"]
    for tag in ("m15", "h1"):
        base += [f"{tag}_{k}" for k in ("rsi", "adx", "atr_pct", "rvol", "bb_pctb", "trend_atr", "ret1_dir")]
    base += ["macro_aligned", "signal_aligned", "micro_aligned", "n_divergences"]
    base += [f"strat_{s}" for s in _strategy_ids()] + [f"reg_{r}" for r in REGIMES]
    return base
