"""Decision Engine: the single authority that turns ranked opportunities into LONG / SHORT / CLOSE / REDUCE / HOLD /
NO_TRADE. Deterministic and explainable: every NO_TRADE lists the gates that stopped it.

Gate order for an entry (first failure wins, all failures are recorded when cheap to evaluate):
  halt / kill switch -> adaptive mode allows entries -> account state certain -> strategy state (live needs VALIDATED)
  -> contradictions -> brain consensus -> score vs mode threshold -> expectancy after costs -> cooldown / anti-flip
  -> position slots.
The decision engine proposes; the Risk Engine still validates and sizes. It never sees an exchange or a key.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from typing import Mapping

import numpy as np

from .adaptive import ModePolicy
from .allocator import StrategyAllocator
from .brains import Consensus
from .config import LabConfig, RiskLimits, ValidationConfig
from .costs import breakeven_p, expected_r
from .ranking import RankedOpportunity
from .risk.rules import stop_only_tightens
from .snapshot import MarketSnapshot
from .strategies.base import Strategy
from .types import AccountSnapshot, Action, Decision, Direction, Mode, MovePhase, Position, RiskMode, StrategyState

DAY_MS = 86_400_000


@dataclass
class DecisionContext:
    ts: int
    mode: Mode
    policy: ModePolicy
    risk_mode: RiskMode
    account: AccountSnapshot
    kill_switch: bool = False
    flatten: bool = False                          # operator asked to close everything
    shortable: frozenset[str] = frozenset()        # symbols that can actually be sold short (spot cannot)
    corr: Mapping[tuple[str, str], float] = field(default_factory=dict)


class DecisionEngine:
    def __init__(self, limits: RiskLimits, vcfg: ValidationConfig, allocator: StrategyAllocator, strategies: Mapping[str, Strategy], *,
                 min_ev_r: float = 0.05, cooldown_after_loss_s: float = 3600.0, cooldown_after_win_s: float = 900.0,
                 max_entries_per_symbol_day: int = 3, margin: float = 15.0, flip_extra_score: float = 15.0, lab: LabConfig | None = None):
        self.limits, self.vcfg, self.allocator, self.strategies = limits, vcfg, allocator, strategies
        self.lab = lab if (lab is not None and lab.enabled) else None          # paper laboratory: frequency brakes only, never a risk limit
        if self.lab is not None:
            cooldown_after_loss_s, cooldown_after_win_s = self.lab.cooldown_after_loss_s, self.lab.cooldown_after_win_s
            max_entries_per_symbol_day = self.lab.max_entries_per_symbol_day
        self.min_ev_r, self.cd_loss, self.cd_win = min_ev_r, cooldown_after_loss_s, cooldown_after_win_s
        self.max_entries_day, self.margin, self.flip_extra = max_entries_per_symbol_day, margin, flip_extra_score
        self.last_exit: dict[str, tuple[int, int, float]] = {}            # symbol -> (ts, direction, result_r)
        self.entries: dict[tuple[str, int], int] = defaultdict(int)       # (symbol, day) -> count

    # ------------------------------------------------------------------ memory
    def register_exit(self, symbol: str, ts: int, direction: int, result_r: float) -> None:
        self.last_exit[symbol] = (ts, direction, result_r)

    def register_entry(self, symbol: str, ts: int) -> None:
        self.entries[(symbol, ts // DAY_MS)] += 1

    def state(self) -> dict:
        return {"last_exit": {k: list(v) for k, v in self.last_exit.items()}, "entries": {f"{s}|{d}": n for (s, d), n in self.entries.items()}}

    def load_state(self, d: dict) -> None:
        self.last_exit = {k: (int(v[0]), int(v[1]), float(v[2])) for k, v in d.get("last_exit", {}).items()}
        self.entries = defaultdict(int, {(k.rsplit("|", 1)[0], int(k.rsplit("|", 1)[1])): n for k, n in d.get("entries", {}).items()})

    # ------------------------------------------------------------------ entry decision for one symbol
    def decide(self, symbol: str, ranked: list[RankedOpportunity], consensus: Consensus | None, ctx: DecisionContext) -> Decision:
        mine = [o for o in ranked if o.signal.symbol == symbol]
        base = Decision(ctx.ts, symbol, Action.NO_TRADE, mode=ctx.mode.value)
        base.meta["policy"] = {"min_score": ctx.policy.min_score, "risk_scale": ctx.policy.risk_scale}
        pos = ctx.account.positions.get(symbol)

        if ctx.kill_switch or ctx.risk_mode is RiskMode.HALT:
            base.rejects.append("kill switch / risk HALT: no new entries")
            return base
        if not mine:
            base.justification = "no strategy produced a signal"
            return base
        base.meta["candidates"] = [o.explain() for o in mine]
        if not ctx.policy.allow_new_entries:
            base.rejects.append("adaptive mode DEFENSIVE: new entries suspended")
        if not ctx.account.certain:
            base.rejects.append(f"account state uncertain: {ctx.account.certain_reason or 'not reconciled'}")
        if ctx.risk_mode is RiskMode.DEFENSIVE and ctx.policy.risk_scale <= 0:
            base.rejects.append("risk mode DEFENSIVE")
        if base.rejects:
            return base

        live = ctx.mode.is_live
        usable: list[RankedOpportunity] = []
        for o in mine:
            sid, why = o.signal.strategy_id, []
            if not o.accepted:
                why.append("ranking: " + "; ".join(o.rejects))
            st = self.allocator.state(sid) if sid in self.allocator.rec else StrategyState.PROBATION
            if st in (StrategyState.SUSPENDED, StrategyState.DISABLED):
                why.append(f"strategy {st.value}")
            elif live and st is not StrategyState.VALIDATED:
                why.append("strategy not validated: real money needs a validated strategy")
            elif self.allocator.budget(sid, o.signal.tags.get("regime"), live=live) <= 0 and sid in self.allocator.rec:
                why.append("strategy risk budget is zero")
            if int(o.signal.direction.value) < 0 and symbol not in ctx.shortable and pos is None:
                why.append("short not available on this instrument (spot)")
            if why:
                base.rejects.append(f"{sid} {o.signal.direction.name}: " + " | ".join(why))
            else:
                usable.append(o)
        if not usable:
            base.justification = "every candidate was rejected"
            return base

        best = max(usable, key=lambda o: o.score)
        d = int(best.signal.direction.value)

        # ---- contradictions: any opposing candidate of comparable strength (even a rejected / unusable one) is evidence
        opp = [o for o in mine if int(o.signal.direction.value) == -d and o.score >= best.score - self.margin and o.signal.data_quality > 0.5]
        if opp:
            base.rejects.append(f"contradictory signals: {best.signal.strategy_id} {best.signal.direction.name} {best.score:.0f} vs "
                                f"{opp[0].signal.strategy_id} {opp[0].signal.direction.name} {opp[0].score:.0f}")
            return base

        # ---- brain consensus: informs, never authorises
        score = best.score
        need = ctx.policy.min_score
        if self.lab is not None and not live:
            need = min(need, self.lab.min_score)
            base.meta["lab"] = True
        if consensus is not None:
            base.meta["consensus"] = {"direction": consensus.direction, "score": consensus.score, "agree": consensus.independent_agree, "dissent": consensus.dissent,
                                      "informative": consensus.informative, "detail": consensus.detail}
            if consensus.direction == -d:
                if any(consensus.evidence.values()):
                    base.rejects.append("brains with a proven record in this regime oppose the trade")
                    return base
                need += 10.0
                base.meta["consensus_note"] = "brains lean the other way (no proven record): higher bar"
            elif consensus.direction == 0 and consensus.dissent:
                need += 5.0
                base.meta["consensus_note"] = "brains disagree: slightly higher bar"
            elif consensus.direction == d and consensus.informative:
                score = min(100.0, score + 5.0)
        if score < need:
            base.rejects.append(f"score {score:.0f} below {need:.0f} required in this mode")
            return base

        # ---- expectancy after costs
        sig, sid = best.signal, best.signal.strategy_id
        regime = sig.tags.get("regime")
        p, n = self.allocator.p_win(sid, regime) if sid in self.allocator.rec else (0.35, 0)
        p_model = sig.tags.get("p_model")
        if p_model is not None:                     # a validated quality model may only LOWER the probability used here: it is a veto, never a booster
            base.meta["p_model"] = float(p_model)
            p = min(p, float(p_model))
        reward_r = sig.rr(0)
        ev = expected_r(p, reward_r, best.cost_r)
        st = self.allocator.state(sid) if sid in self.allocator.rec else StrategyState.PROBATION
        known = sid in self.allocator.rec and self.allocator.edge_known(sid, regime)
        exploratory = (st is StrategyState.PROBATION) or not known
        base.meta.update({"p_win": p, "n": n, "reward_r": reward_r, "breakeven_p": breakeven_p(reward_r, best.cost_r)})
        if exploratory and live:
            base.rejects.append("no proven edge for this strategy/regime: real money refused")
            return base
        lab_skip = self.lab is not None and self.lab.skip_expectancy_gate and not live
        if lab_skip and not exploratory and ev < self.min_ev_r:
            exploratory = True                       # laboratory: judged by the shadow/forward record, traded at the reduced exploratory risk
            base.meta["lab_ev_skipped"] = round(float(ev), 3)
        if not exploratory and ev < self.min_ev_r:
            base.rejects.append(f"expectancy after costs {ev:+.2f}R below {self.min_ev_r:+.2f}R (p {p:.2f}, reward {reward_r:.1f}R, costs {best.cost_r:.2f}R)")
            return base

        # ---- cooldown / anti flip-flop / daily cap
        last = self.last_exit.get(symbol)
        if last:
            lts, ldir, lres = last
            wait = self.cd_loss if lres < 0 else self.cd_win
            if ctx.ts - lts < wait * 1000:
                base.rejects.append(f"cooldown after a {'losing' if lres < 0 else 'winning'} exit ({(ctx.ts - lts) / 60000:.0f} of {wait / 60:.0f} min)")
                return base
            if ldir == -d and ctx.ts - lts < 2 * wait * 1000 and score < need + self.flip_extra:
                base.rejects.append("anti flip-flop: reversing a recent position needs a clearly higher score")
                return base
        if self.entries[(symbol, ctx.ts // DAY_MS)] >= self.max_entries_day:
            base.rejects.append(f"already {self.max_entries_day} entries on {symbol} today")
            return base

        # ---- existing position
        if pos is not None:
            if np.sign(pos.qty) == d:
                base.action, base.justification = Action.HOLD, "already positioned in this direction: no pyramiding"
                return base
            if score >= need + 10.0:
                base.action, base.signal, base.strategy_id, base.score = Action.CLOSE, sig, sid, score
                base.justification = f"opposing validated signal ({sid}, score {score:.0f}) while holding the other side"
                return base
            base.rejects.append("opposing signal not strong enough to close the position")
            return base

        slots = min(ctx.policy.max_positions, self.limits.max_positions) - len(ctx.account.positions)
        if slots <= 0:
            base.rejects.append(f"no free position slot ({len(ctx.account.positions)} open, mode allows {min(ctx.policy.max_positions, self.limits.max_positions)})")
            return base

        scale = ctx.policy.risk_scale * (self.allocator.budget(sid, regime, live=live) if sid in self.allocator.rec else 0.0)
        base.action = Action.LONG if d > 0 else Action.SHORT
        base.signal, base.strategy_id, base.score, base.p_est, base.expectancy_r, base.cost_r = sig, sid, score, p, ev, best.cost_r
        base.exploratory, base.invalidation = exploratory, sig.invalidation
        if "lab_ev_skipped" in base.meta:           # a trade only the laboratory lets through never risks more than an exploratory one
            scale = min(scale, self.vcfg.explore_risk_pct / max(1e-9, self.limits.risk_per_trade_pct))
        base.meta["risk_scale"] = float(np.clip(scale, 0.0, 1.0))
        base.meta["rank"] = best.explain()
        base.justification = (f"{sid}: {sig.rationale}. Score {score:.0f}, net RR {best.net_rr:.2f}, costs {best.cost_r:.2f}R, "
                              f"{'EXPLORATORY (paper evidence collection)' if exploratory else f'expectancy {ev:+.2f}R'}")
        return base

    # ------------------------------------------------------------------ whole cycle
    def decide_cycle(self, ranked: list[RankedOpportunity], consensus: Mapping[str, Consensus], ctx: DecisionContext,
                     symbols: list[str] | None = None) -> list[Decision]:
        syms = symbols or sorted({o.signal.symbol for o in ranked})
        out = [self.decide(s, ranked, consensus.get(s), ctx) for s in syms]
        entries = sorted([x for x in out if x.action in (Action.LONG, Action.SHORT)], key=lambda x: x.score, reverse=True)
        slots = min(ctx.policy.max_positions, self.limits.max_positions) - len(ctx.account.positions)
        taken: list[Decision] = []
        for e in entries:
            reason = None
            if len(taken) >= slots:
                reason = "outranked: no free position slot"
            else:
                for t in taken:
                    c = ctx.corr.get((e.symbol, t.symbol), ctx.corr.get((t.symbol, e.symbol), 0.0))
                    if c >= self.limits.correlation_cluster_threshold and e.action is t.action:
                        reason = f"outranked by {t.symbol} (correlation {c:.2f}: same bet twice)"
                        break
                if reason is None:
                    held_same = [s for s, p in ctx.account.positions.items() if np.sign(p.qty) == (1 if e.action is Action.LONG else -1)
                                 and ctx.corr.get((e.symbol, s), ctx.corr.get((s, e.symbol), 0.0)) >= self.limits.correlation_cluster_threshold]
                    if len(held_same) >= self.limits.max_correlated_positions:
                        reason = f"already {len(held_same)} correlated positions open"
            if reason:
                e.action, e.meta["downgraded"] = Action.NO_TRADE, e.action.value
                e.rejects.append(reason)
            else:
                taken.append(e)
        return out

    # ------------------------------------------------------------------ open positions
    def manage(self, pos: Position, snap: MarketSnapshot, ctx: DecisionContext) -> Decision:
        d = 1 if pos.qty > 0 else -1
        price = snap.price
        dec = Decision(ctx.ts, pos.symbol, Action.HOLD, strategy_id=pos.strategy_id, mode="manage")
        strat = self.strategies.get(pos.strategy_id)
        init = pos.initial_stop if pos.initial_stop is not None else pos.stop
        risk_u = abs(pos.avg_price - init) if init is not None else float("nan")
        r_now = (price - pos.avg_price) * d / risk_u if risk_u and np.isfinite(risk_u) and risk_u > 0 else float("nan")
        dec.meta["r_now"] = r_now
        atr = float(snap.v(pos.timeframe).atr) if snap.v(pos.timeframe) is not None else float("nan")

        def close(why: str) -> Decision:
            dec.action, dec.justification = Action.CLOSE, why
            return dec

        if ctx.flatten:
            return close("operator requested flatten")
        if pos.stop is not None and ((d > 0 and price <= pos.stop) or (d < 0 and price >= pos.stop)):
            return close("stop level breached on the latest closed price: exiting at market (the resting stop should have triggered)")
        if strat is not None:
            why = strat.exit_check(d, snap)
            if why:
                return close(f"strategy invalidation: {why}")
            held_bars = (ctx.ts - pos.opened_ts) / 1000.0 / {"5m": 300, "15m": 900, "1h": 3600, "4h": 14400}.get(pos.timeframe, 900)
            if held_bars >= strat.max_bars_in_trade:
                return close(f"time stop: {held_bars:.0f} bars >= {strat.max_bars_in_trade}")
        if snap.phase is MovePhase.EXHAUSTED and snap.phase_direction == d and np.isfinite(r_now) and r_now >= 1.0:
            return close("move exhausted while in profit: banking it")
        if pos.targets and ((d > 0 and price >= pos.targets[0]) or (d < 0 and price <= pos.targets[0])):
            if len(pos.targets) > 1:
                dec.action, dec.justification = Action.REDUCE, "first target reached: taking half, stop to breakeven, letting the rest run"
                dec.meta.update({"fraction": 0.5, "new_targets": tuple(pos.targets[1:]), "new_stop": self._breakeven(pos, d, risk_u)})
                return dec
            return close("final target reached")
        # trailing: only ever tighten
        new_stop = None
        if np.isfinite(r_now):
            be = self._breakeven(pos, d, risk_u)
            if r_now >= 2.0 and np.isfinite(atr):
                trail = price - d * 1.5 * atr
                new_stop = max(trail, be) if d > 0 else min(trail, be)
            elif r_now >= 1.0 or (ctx.policy.risk_scale == 0.0 and r_now >= 0.5):
                new_stop = be
        if new_stop is not None:
            ok, why = stop_only_tightens(d, pos.stop, float(new_stop), price)
            if ok and (pos.stop is None or new_stop != pos.stop):
                dec.meta["new_stop"], dec.justification = float(new_stop), f"trailing: {why}"
                return dec
        dec.justification = "hold: thesis intact"
        return dec

    @staticmethod
    def _breakeven(pos: Position, d: int, risk_u: float) -> float:
        buffer = 0.05 * risk_u if np.isfinite(risk_u) else 0.0
        return pos.avg_price + d * buffer
