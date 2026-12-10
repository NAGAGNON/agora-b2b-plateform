"""Opportunity Ranking Engine.

Turns signals into comparable, explainable opportunities. The 0..100 score orders candidates; it is NOT a
probability of winning (that needs calibration against realised outcomes - see allocator.p_win / ml).
Every rejection carries a plain-language reason, and rejections are journaled like decisions.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Mapping

import numpy as np

from .allocator import StrategyAllocator
from .config import CostConfig, RiskLimits
from .costs import CostEstimate, estimate_round_trip, net_rr
from .snapshot import MarketSnapshot
from .strategies.base import Strategy
from .types import Instrument, MovePhase, Position, Regime, Signal, StrategyState

WEIGHTS = {"signal": 0.18, "mtf": 0.14, "momentum": 0.10, "volume": 0.10, "liquidity": 0.10, "structure": 0.08, "rr": 0.12, "regime": 0.06, "reliability": 0.12}
assert abs(sum(WEIGHTS.values()) - 1.0) < 1e-9


@dataclass
class RankedOpportunity:
    signal: Signal
    score: float
    components: dict[str, float]
    net_rr: float
    cost: CostEstimate
    cost_r: float
    cost_to_reward: float
    phase: MovePhase
    penalty: float = 0.0
    rejects: list[str] = field(default_factory=list)
    reliability_note: str = ""

    @property
    def accepted(self) -> bool:
        return not self.rejects

    def explain(self) -> str:
        top = ", ".join(f"{k} {v:.2f}" for k, v in sorted(self.components.items(), key=lambda kv: -WEIGHTS[kv[0]] * kv[1])[:4])
        return f"{self.signal.strategy_id} {self.signal.direction.name} {self.signal.symbol}: score {self.score:.0f} ({top}), net RR {self.net_rr:.2f}, cost {self.cost_r:.2f}R"


class OpportunityRanker:
    def __init__(self, limits: RiskLimits, costs: CostConfig, strategies: Mapping[str, Strategy], allocator: StrategyAllocator | None = None):
        self.limits, self.costs, self.strategies, self.allocator = limits, costs, strategies, allocator

    # ------------------------------------------------------------------ components
    def _momentum(self, snap: MarketSnapshot, sig: Signal) -> float:
        ph, d = snap.phase, int(sig.direction.value)
        pd_ = snap.phase_direction
        same = pd_ == d
        if ph is MovePhase.NONE:
            return 0.4
        if ph is MovePhase.REVERSAL:
            return 0.7 if same else 0.1
        if same:
            return {MovePhase.START: 1.0, MovePhase.CONFIRMATION: 0.8, MovePhase.ADVANCED: 0.15, MovePhase.EXHAUSTED: 0.0}[ph]
        return {MovePhase.START: 0.05, MovePhase.CONFIRMATION: 0.1, MovePhase.ADVANCED: 0.5, MovePhase.EXHAUSTED: 0.85}[ph]   # fading an over-extended move

    def _reliability(self, sid: str, regime: str) -> tuple[float, str]:
        if self.allocator is None or sid not in self.allocator.rec:
            return 0.3, "no track record"
        st = self.allocator.state(sid)
        perf = self.allocator.perf(sid)
        if st is StrategyState.VALIDATED:
            return float(np.clip(0.5 + 2.5 * perf.shrunk_mean_r, 0.0, 1.0)), f"validated, shrunk net expectancy {perf.shrunk_mean_r:+.2f}R over {perf.n} trades"
        if st is StrategyState.PROBATION:
            return 0.3, f"probation ({perf.n} trades): unproven"
        return 0.0, st.value.lower()

    # ------------------------------------------------------------------ ranking
    def rank(self, sig: Signal, snap: MarketSnapshot, inst: Instrument, positions: Mapping[str, Position] | None = None,
             corr: Mapping[tuple[str, str], float] | None = None, fees: tuple[float, float] | None = None, hold_hours: float | None = None) -> RankedOpportunity:
        d = int(sig.direction.value)
        strat = self.strategies.get(sig.strategy_id)
        v = snap.v(sig.timeframe)
        rvol = float(v.get("rvol", 1.0)) if v is not None else 1.0
        rejects: list[str] = []

        cost = estimate_round_trip(inst, snap.spread_pct, self.costs, entry_passive=sig.prefers_limit, exit_is_stop=True, fees=fees,
                                   hold_hours=hold_hours if hold_hours is not None else float(sig.tags.get("max_bars", 48)) * sig.tf_hours() / 2.0,
                                   funding_rate=snap.derivs.funding_rate if snap.derivs else None, direction=d)
        first_target = sig.targets[0]
        rr = net_rr(sig.entry_ref, sig.stop, first_target, cost)
        reward = abs(first_target - sig.entry_ref)
        cost_px = cost.in_price(sig.entry_ref)
        c2r = cost_px / reward if reward > 0 else float("inf")
        cost_r = cost.in_r(sig.entry_ref, sig.risk_per_unit)

        # ---- hard rejects (each with its reason)
        if not snap.dq.ok:
            rejects.append("data quality blocks entries: " + "; ".join(snap.dq.critical[:2]))
        if snap.news_blocked:
            rejects.append("news/economic-event blackout")
        if snap.spread_pct > self.limits.max_spread_pct:
            rejects.append(f"spread {snap.spread_pct:.3f}% above {self.limits.max_spread_pct}%")
        if rr < self.limits.min_net_rr:
            rejects.append(f"net RR {rr:.2f} below {self.limits.min_net_rr} after costs ({cost.total * 100:.2f}% round trip)")
        if c2r > self.limits.max_cost_to_reward:
            rejects.append(f"costs eat {c2r:.0%} of the reward (limit {self.limits.max_cost_to_reward:.0%})")
        if snap.phase in (MovePhase.ADVANCED, MovePhase.EXHAUSTED) and snap.phase_direction == d:
            rejects.append(f"move already {snap.phase.value}: refusing to chase")
        if snap.regime.primary in (Regime.EXCEPTIONAL, Regime.DISORDERLY, Regime.LOW_LIQUIDITY):
            rejects.append(f"regime {snap.regime.primary.value}: no new entries")
        if inst.status != "online":
            rejects.append(f"instrument status {inst.status}")
        if strat is not None and snap.regime.primary in strat.unfavorable and snap.regime.primary not in (Regime.EXCEPTIONAL, Regime.DISORDERLY, Regime.LOW_LIQUIDITY):
            rejects.append(f"regime {snap.regime.primary.value} unfavourable for {sig.strategy_id}")

        # ---- score components in [0, 1]
        macro = snap.mtf.htf_bias * d
        conf_groups = snap.mtf.independent_confirmations(d)
        liq = float(np.clip(1.0 - snap.spread_pct / max(self.limits.max_spread_pct, 1e-9), 0.0, 1.0))
        if snap.flow is not None:
            slip_pen = float(np.clip(min(snap.flow.book.depth_bid_05, snap.flow.book.depth_ask_05) / 5_000.0, 0.0, 1.0))
            liq = 0.6 * liq + 0.4 * slip_pen
        comp = {
            "signal": float(np.clip(sig.confidence, 0, 1)),
            "mtf": float(np.clip(0.5 * conf_groups / 3.0 + 0.5 * (macro + 1.0) / 2.0, 0, 1)),
            "momentum": self._momentum(snap, sig),
            "volume": float(np.clip((rvol - 0.8) / 1.7, 0, 1)) if np.isfinite(rvol) else 0.0,
            "liquidity": liq,
            "structure": float(np.clip(len(sig.features_used & {"structure", "zones", "swing", "fib", "pa", "donchian"}) / 3.0, 0, 1)),
            "rr": float(np.clip((rr - 1.0) / 2.0, 0, 1)),
            "regime": 1.0 if (strat is not None and snap.regime.primary in strat.favorable) else (0.5 if snap.regime.primary is not Regime.UNDETERMINED else 0.3),
        }
        comp["reliability"], note = self._reliability(sig.strategy_id, snap.regime.primary.value)
        score = 100.0 * sum(WEIGHTS[k] * comp[k] for k in WEIGHTS)

        # ---- portfolio overlap: same-direction exposure to a correlated asset
        penalty = 0.0
        for sym, pos in (positions or {}).items():
            if sym == sig.symbol:
                continue
            c = (corr or {}).get((sig.symbol, sym), (corr or {}).get((sym, sig.symbol), 0.0))
            if c >= self.limits.correlation_cluster_threshold and np.sign(pos.qty) == d:
                penalty = max(penalty, 15.0 * c)
        score = float(np.clip(score - penalty, 0.0, 100.0))
        return RankedOpportunity(sig, score, comp, rr, cost, cost_r, c2r, snap.phase, penalty, rejects, note)

    def rank_all(self, items: list[tuple[Signal, MarketSnapshot, Instrument]], positions: Mapping[str, Position] | None = None,
                 corr: Mapping[tuple[str, str], float] | None = None, fees: Mapping[str, tuple[float, float]] | None = None) -> list[RankedOpportunity]:
        out = [self.rank(s, snap, inst, positions, corr, (fees or {}).get(s.symbol)) for s, snap, inst in items]
        out.sort(key=lambda o: (o.accepted, o.score), reverse=True)
        return out
