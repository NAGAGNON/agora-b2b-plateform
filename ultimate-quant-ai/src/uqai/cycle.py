"""TradingCycle: ONE code path from market data to orders, shared by live trading, paper trading and the backtester.

    tick (fills, stops, reconcile) -> snapshots -> strategies -> brains/arena -> ranking -> adaptive mode -> decisions
    -> position management -> Risk Engine sizing -> Execution Engine -> journal

Strategies only emit signals; the Decision Engine proposes; the Risk Engine sizes and may refuse; the Execution Engine
places orders. Nothing in this file can loosen a risk limit, and the only thing it does with the kill switch is read it.
Backtests differ from live trading only by what feeds the exchange adapter (a candle replay instead of a real venue).
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from statistics import median
from typing import Any, Callable, Mapping, Sequence

import numpy as np

from .adaptive import AdaptiveEngine, AdaptiveInputs
from .allocator import StrategyAllocator, TradeStat
from .analyzer import Analyzer
from .brains import BrainArena, Consensus, brain_views
from .config import Config
from .costs import estimate_round_trip
from .data.db import Database
from .decision import DecisionContext, DecisionEngine
from .exchanges.base import ExchangeAdapter
from .execution.engine import ExecutionEngine
from .journal import Journal
from .learning.watch import log_event
from .shadow import ShadowLearner
from .portfolio import ClosedTrade, Portfolio, correlated_open, correlation_matrix
from .ranking import OpportunityRanker, RankedOpportunity
from .risk.engine import OrderIntent, RiskEngine
from .risk.killswitch import KillSwitch
from .snapshot import DerivStats, MarketSnapshot
from .strategies.base import Strategy
from .strategies.library import build_strategies
from .types import Action, Decision, Instrument, MarketType, Mode, RiskMode, Signal, StrategyState


@dataclass(frozen=True)
class Quote:
    bid: float
    ask: float
    ts: int

    @property
    def mid(self) -> float:
        return (self.bid + self.ask) / 2

    @property
    def spread_pct(self) -> float:
        return (self.ask - self.bid) / self.mid * 100 if self.mid > 0 else float("nan")


@dataclass
class CycleReport:
    ts: int
    adaptive_mode: str = ""
    risk_mode: str = ""
    decisions: list[Decision] = field(default_factory=list)
    entries: list[str] = field(default_factory=list)
    exits: list[str] = field(default_factory=list)
    closed: list[ClosedTrade] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    n_signals: int = 0
    skipped: dict[str, str] = field(default_factory=dict)       # symbol -> why it was not analysed


class TradingCycle:
    def __init__(self, *, cfg: Config, db: Database, instruments: Mapping[str, Instrument], engine: ExecutionEngine, portfolio: Portfolio, risk: RiskEngine,
                 strategies: Mapping[str, Strategy], allocator: StrategyAllocator, arena: BrainArena, adaptive: AdaptiveEngine, decision: DecisionEngine,
                 ranker: OpportunityRanker, analyzers: dict[str, Analyzer], journal: Journal, mode: Mode, stat_source: str | None = "paper",
                 fixed_risk_scale: float | None = None, persist: bool = True, check_staleness: bool = True,
                 news_blocked: Callable[[str, int], bool] | None = None, derivs: Callable[[str, int], DerivStats | None] | None = None,
                 flow: Callable[[str, int], Any] | None = None, quality: Callable[[Signal, MarketSnapshot, float], float | None] | None = None):
        self.cfg, self.db, self.inst = cfg, db, dict(instruments)
        self.quality = quality                          # validated signal-quality model (veto only); None = not deployed
        self.engine, self.pf, self.risk = engine, portfolio, risk
        self.strategies, self.allocator, self.arena, self.adaptive = strategies, allocator, arena, adaptive
        self.decision, self.ranker, self.analyzers, self.journal = decision, ranker, analyzers, journal
        self.shadow = ShadowLearner(db)                  # judges every idea after the fact (read-only on decisions; never engages capital)
        self._shadow_pub = 0
        self.mode, self.stat_source, self.fixed_risk_scale = mode, stat_source, fixed_risk_scale
        self.persist, self.check_staleness = persist, check_staleness
        self.news_blocked, self.derivs, self.flow = news_blocked, derivs, flow
        self.corr: dict[tuple[str, str], float] = {}
        self._corr_ts = 0
        self._review_ts = 0
        self.last_snapshots: dict[str, MarketSnapshot] = {}
        self.last_ranked: list[RankedOpportunity] = []
        self.last_report: CycleReport | None = None
        self.on_trade_closed: list[Callable[[ClosedTrade], None]] = []
        self.flatten_requested = False
        self.entries_paused = False
        engine.on_closed.append(self._on_closed)

    # ------------------------------------------------------------------ callbacks
    def _on_closed(self, ct: ClosedTrade) -> None:
        self.decision.register_exit(ct.symbol, ct.exit_ts, ct.direction, ct.r_mult)
        if self.stat_source and not ct.estimated:
            self.allocator.add_trades([TradeStat(ct.strategy_id, ct.r_mult, ct.exit_ts, ct.regime or "", self.stat_source, ct.symbol, ct.exploratory)])
        for cb in self.on_trade_closed:
            cb(ct)

    # ------------------------------------------------------------------ helpers
    def shortable(self) -> frozenset[str]:
        if not self.risk.derivatives_allowed:
            return frozenset()
        return frozenset(s for s, i in self.inst.items() if i.market_type.is_derivative)

    def _refresh_corr(self, now: int, symbols: Sequence[str]) -> None:
        if now - self._corr_ts < 3_600_000 and self.corr:
            return
        closes = {s: c for s in symbols if (c := self.analyzers[s].closes("1h", now)) is not None and len(c) > 60}
        self.corr = correlation_matrix(closes)
        self._corr_ts = now

    def _adaptive_inputs(self, now: int, snaps: dict[str, MarketSnapshot], ranked: list[RankedOpportunity], acct, risk_mode: RiskMode) -> AdaptiveInputs:
        cfg = self.cfg.adaptive
        pct = [p for s in snaps if (p := self.analyzers[s].atr_pctile_1h(now)) is not None]
        good = {o.signal.symbol for o in ranked if o.accepted and o.score >= cfg.high_quality_score}
        spreads = [s.spread_pct for s in snaps.values()]
        cand = sorted(good)
        pair_corr = [abs(self.corr.get((a, b), self.corr.get((b, a), np.nan))) for i, a in enumerate(cand) for b in cand[i + 1:]]
        pair_corr = [c for c in pair_corr if np.isfinite(c)]
        rows = self.db.query("SELECT r_mult FROM trades WHERE mode=? ORDER BY id DESC LIMIT ?", (self.mode.value, cfg.rolling_trades))
        rs = [float(r["r_mult"] or 0.0) for r in rows]
        streak = 0
        for r in rs:
            if r < 0:
                streak += 1
            else:
                break
        acc = [o for o in ranked if o.accepted]
        day_loss, _ = self.risk.loss_pct(acct)
        exceptional = sum(1 for s in snaps.values() if s.regime.primary.value in ("EXCEPTIONAL", "DISORDERLY", "LOW_LIQUIDITY"))
        return AdaptiveInputs(
            ts=now, vol_pctile=float(median(pct)) if pct else None, n_high_quality=len(good), median_spread_pct=float(median(spreads)) if spreads else 0.0,
            avg_corr=float(np.mean(pair_corr)) if pair_corr else None, recent_expectancy_r=float(np.mean(rs)) if rs else None, recent_trades=len(rs),
            consecutive_losses=streak, drawdown_pct=acct.drawdown * 100, daily_loss_frac=day_loss / max(self.cfg.risk.daily_loss_limit_pct, 1e-9),
            data_quality=min((s.dq.score for s in snaps.values()), default=1.0), exceptional_share=exceptional / max(len(snaps), 1),
            cost_to_move=float(median(o.cost_to_reward for o in acc)) if acc else None, risk_halt=risk_mode is RiskMode.HALT)

    def _intent(self, d: Decision, snap: MarketSnapshot, q: Quote, now: int, acct) -> OrderIntent:
        sig, inst = d.signal, self.inst[d.symbol]
        assert sig is not None
        dirn = int(sig.direction.value)
        passive = sig.prefers_limit
        if passive:
            entry = min(q.bid, sig.entry_high) if dirn > 0 else max(q.ask, sig.entry_low)
        else:
            entry = q.ask if dirn > 0 else q.bid
        scale = self.fixed_risk_scale if self.fixed_risk_scale is not None else float(d.meta.get("risk_scale", 0.0))
        return OrderIntent(
            ts=now, symbol=d.symbol, instrument=inst, direction=dirn, entry_price=float(entry), stop=float(sig.stop), targets=tuple(sig.targets), strategy_id=sig.strategy_id,
            passive=passive, risk_scale=scale, spread_pct=snap.spread_pct, data_age_s=max(0.0, (now - q.ts) / 1000.0),
            atr_pct_1h=self.analyzers[d.symbol].atr_pct_1h(now), exploratory=d.exploratory, leverage=1.0, fees=self.engine.fees.get(d.symbol),
            expected_slippage_bps=self.engine.log.recent_slippage_bps(d.symbol), funding_rate=snap.derivs.funding_rate if snap.derivs else None,
            correlated_open=correlated_open(d.symbol, dirn, acct.positions, self.corr, self.cfg.risk.correlation_cluster_threshold),
            pending_entries=self.engine.pending_entries())

    # ------------------------------------------------------------------ one cycle
    async def step(self, now: int, quotes: Mapping[str, Quote], symbols: Sequence[str] | None = None) -> CycleReport:
        rep = CycleReport(now)
        want = [s for s in (symbols if symbols is not None else self.analyzers) if s in self.analyzers]
        for s in want:
            if s not in quotes:
                rep.skipped[s] = "no quote"
        syms = [s for s in want if s in quotes]
        self.pf.update_marks({s: q.mid for s, q in quotes.items()})

        tick = await self.engine.tick()
        rep.closed += tick.closed
        rep.notes += tick.actions
        acct = self.pf.account(now)
        risk_mode = self.risk.assess_mode(acct, now)
        rep.risk_mode = risk_mode.value
        kill = bool(self.engine.kill and self.engine.kill.active) or self.entries_paused     # a pause blocks NEW entries only; management of open positions continues

        # ---- 1. analysis (closed candles only)
        snaps: dict[str, MarketSnapshot] = {}
        for s in syms:
            q = quotes[s]
            snap = self.analyzers[s].snapshot(now, spread_pct=q.spread_pct, check_staleness=self.check_staleness,
                                              news_blocked=bool(self.news_blocked and self.news_blocked(s, now)),
                                              derivs=self.derivs(s, now) if self.derivs else None, flow=self.flow(s, now) if self.flow else None)
            if snap is None:
                rep.skipped[s] = "not enough closed candles on the required timeframes"
            else:
                snaps[s] = snap
        self.last_snapshots = snaps
        if snaps:
            avail = set.union(*(sn.available_data() for sn in snaps.values()))
            self.allocator.set_data_availability(avail, {sid: st.requires for sid, st in self.strategies.items()}, now)
        self._refresh_corr(now, list(snaps))

        # ---- 2. strategies -> signals (+ shadow calls of the four brains)
        signals: dict[str, list[Signal]] = {}
        consensus: dict[str, Consensus] = {}
        items: list[tuple[Signal, MarketSnapshot, Instrument]] = []
        costs: dict[str, float] = {}
        for s, snap in snaps.items():
            sigs = [x for st in self.strategies.values() for x in st.evaluate(snap)]
            signals[s] = sigs
            rep.n_signals += len(sigs)
            cost_frac = estimate_round_trip(self.inst[s], snap.spread_pct, self.cfg.costs).total
            costs[s] = cost_frac
            for x in sigs:
                self.allocator.record_signal(x.strategy_id, s, now, int(x.direction.value))
                if self.quality is not None:
                    pm = self.quality(x, snap, cost_frac)
                    if pm is not None:
                        x.tags["p_model"] = float(pm)
                items.append((x, snap, self.inst[s]))
            views = brain_views(sigs, self.strategies)
            regime = snap.regime.primary.value
            for bv in views.values():
                self.arena.record(now, s, bv, regime, cost_frac)
            closed = {tf: c for tf in self.analyzers[s].frames if (c := self.analyzers[s].closed(tf, now)) is not None}
            self.arena.resolve(s, closed, now)
            try:
                self.shadow.resolve(s, closed, now)
            except Exception as e:           # learning must never break trading
                rep.notes.append(f"shadow resolve {s}: {type(e).__name__}")
            consensus[s] = self.arena.consensus(views, regime)

        # ---- 3. ranking and adaptive mode
        ranked = self.ranker.rank_all(items, acct.positions, self.corr, self.engine.fees)
        self.last_ranked = ranked
        adec = self.adaptive.update(self._adaptive_inputs(now, snaps, ranked, acct, risk_mode))
        rep.adaptive_mode = adec.mode.value

        # ---- 4. decisions
        ctx = DecisionContext(now, self.mode, adec.policy, risk_mode, acct, kill_switch=kill, flatten=self.flatten_requested, shortable=self.shortable(), corr=self.corr)
        decisions = self.decision.decide_cycle(ranked, consensus, ctx, symbols=list(snaps))
        by_sym = {d.symbol: d for d in decisions}

        # ---- 5. open positions: management comes first (a position is never abandoned for a new idea)
        for sym, pos in list(acct.positions.items()):
            snap = snaps.get(sym)
            if snap is None or not pos.managed:
                continue
            m = self.decision.manage(pos, snap, ctx)
            entry_dec = by_sym.get(sym)
            if entry_dec is not None and entry_dec.action is Action.CLOSE:      # opposing validated signal while holding the other side
                m = entry_dec
            by_sym[sym] = m
            res = None
            if m.action is Action.CLOSE:
                res = await self.engine.close_position(sym, m.justification, 1.0, code="exit")
            elif m.action is Action.REDUCE:
                res = await self.engine.close_position(sym, m.justification, float(m.meta.get("fraction", 0.5)), code="reduce", new_stop=m.meta.get("new_stop"),
                                                       new_targets=tuple(m.meta["new_targets"]) if m.meta.get("new_targets") else None)
            elif m.meta.get("new_stop") is not None:
                res = await self.engine.move_stop(sym, float(m.meta["new_stop"]))
            if res is not None:
                m.meta["execution"] = {"ok": res.ok, "status": res.status, "reason": res.reason}
                if res.order is not None:
                    m.meta["order_id"] = res.order.client_id
                if m.action in (Action.CLOSE, Action.REDUCE) and res.ok:
                    rep.exits.append(sym)
                for ct in res.closed:
                    rep.closed.append(ct)

        # ---- 6. entries, best first; each one is sized by the Risk Engine and can still be refused
        entries = sorted([d for d in by_sym.values() if d.action in (Action.LONG, Action.SHORT) and d.signal is not None], key=lambda d: d.score, reverse=True)
        order_ids: dict[str, list[str]] = {}
        for d in entries:
            snap, q = snaps[d.symbol], quotes[d.symbol]
            acct = self.pf.account(now)
            intent = self._intent(d, snap, q, now, acct)
            verdict = self.risk.size_and_validate(intent, acct, opportunity_eligible=False)        # HIGH_OPPORTUNITY never lifts risk above base
            d.meta["risk"] = {"approved": verdict.approved, "text": verdict.explain(), "qty": verdict.qty, "risk_pct": verdict.risk_pct, "mode": verdict.mode.value}
            if not verdict.approved:
                d.meta["downgraded"], d.action = d.action.value, Action.NO_TRADE
                d.rejects += [f"risk: {r}" for r in verdict.reasons]
                continue
            sig = d.signal
            res = await self.engine.submit_entry(intent, verdict, sig, zone=(sig.entry_low, sig.entry_high) if sig.prefers_limit else None)
            d.meta["execution"] = {"ok": res.ok, "status": res.status, "reason": res.reason}
            if res.ok and res.order is not None:
                order_ids.setdefault(d.symbol, []).append(res.order.client_id)
                rep.entries.append(d.symbol)
                self.decision.register_entry(d.symbol, now)
            else:
                d.meta["downgraded"], d.action = d.action.value, Action.NO_TRADE
                d.rejects.append(f"execution: {res.reason}")

        # ---- 7. journal everything (including NO_TRADE)
        for d in by_sym.values():
            sn = snaps.get(d.symbol)
            inputs = {}
            if sn is not None:
                inputs = {"price": sn.price, "spread_pct": sn.spread_pct, "dq": sn.dq.score, "phase": sn.phase.value, "mtf": sn.mtf.group_bias, "regime_conf": sn.regime.confidence,
                          "data": sorted(sn.available_data())}
            self.journal.decision(d, adaptive_mode=adec.mode.value, risk_mode=risk_mode.value, regime=sn.regime.primary.value if sn else "", inputs=inputs,
                                  order_ids=order_ids.get(d.symbol))
        for s, sigs in signals.items():
            for x in sigs:
                sid = self.journal.signal(x, snaps[s].regime.primary.value)
                try:
                    self.shadow.record(sid, x, snaps[s].regime.primary.value, costs.get(s, 0.0), by_sym.get(s))
                except Exception as e:
                    rep.notes.append(f"shadow record {s}: {type(e).__name__}")
        rep.decisions = list(by_sym.values())

        # ---- 8. slow loops
        if now - self._review_ts >= 3_600_000:
            self._review_ts = now
            evidence = {sid: self.shadow.evidence(sid, self.allocator.rec[sid].suspended_ts, now) for sid in self.allocator.suspended_from_probation()}
            for t in self.allocator.review(now, shadow_evidence=evidence):
                self.db.audit("allocator", "transition", {"strategy": t.strategy, "from": t.old.value, "to": t.new.value, "reason": t.reason})
                if t.reason.startswith("probation "):                        # suspension / resumption of a probation strategy: also in the learning journal
                    log_event(self.db, now, "strategy_suspended" if t.new.value == "SUSPENDED" else "strategy_reactivated", t.strategy,
                              "warn" if t.new.value == "SUSPENDED" else "info", {"from": t.old.value, "to": t.new.value, "reason": t.reason, "metrics": t.metrics})
        if self.persist:
            self.db.kv_set("decision_state", self.decision.state())
            if now - self._shadow_pub >= 600_000:
                self._shadow_pub = now
                try:
                    self.shadow.publish(now)
                except Exception as e:
                    rep.notes.append(f"shadow publish: {type(e).__name__}")
            self.db.kv_set("allocator", self.allocator.to_dict())
        self.last_report = rep
        return rep


# ====================================================================== wiring
@dataclass
class Stack:
    cycle: TradingCycle
    engine: ExecutionEngine
    portfolio: Portfolio
    risk: RiskEngine
    allocator: StrategyAllocator
    arena: BrainArena
    adaptive: AdaptiveEngine
    decision: DecisionEngine
    strategies: dict[str, Strategy]
    journal: Journal


def build_stack(cfg: Config, db: Database, adapter: ExchangeAdapter, instruments: Mapping[str, Instrument], *, mode: Mode, kill: KillSwitch | None = None,
                clock: Callable[[], int] | None = None, now_ms: int = 0, live_gate: Callable[[], tuple[bool, str]] | None = None, stat_source: str | None = "paper",
                fixed_risk_scale: float | None = None, persist: bool = True, check_staleness: bool = True, derivatives_allowed: bool = False,
                symbols: Sequence[str] | None = None, record_no_trade: bool = True, **hooks: Any) -> Stack:
    strategies = build_strategies(cfg.strategies)
    allocator = StrategyAllocator({sid: (s.family or sid) for sid, s in strategies.items()}, cfg.validation, base_risk_pct=cfg.risk.risk_per_trade_pct,
                                  enabled={sid: cfg.strategies.get(sid, {}).get("enabled", True) for sid in strategies})
    if persist:
        saved = db.kv_get("allocator")
        if saved:
            allocator.load_dict(saved)
    arena = BrainArena(db)
    arena.cache_every = 20
    adaptive = AdaptiveEngine(cfg.adaptive, cfg.risk, cfg.validation, db if persist else None, now_ms)
    decision = DecisionEngine(cfg.risk, cfg.validation, allocator, strategies, lab=cfg.lab)
    if persist:
        decision.load_state(db.kv_get("decision_state") or {})
    ranker = OpportunityRanker(cfg.risk, cfg.costs, strategies, allocator)
    portfolio = Portfolio(db, mode=mode)
    risk = RiskEngine(cfg.risk, cfg.costs, db, kill, derivatives_allowed=derivatives_allowed)
    engine = ExecutionEngine(adapter, db, portfolio, risk, kill, instruments, mode=mode, runtime=cfg.runtime, clock=clock, live_gate=live_gate)
    wanted = list(symbols) if symbols is not None else [s for s in cfg.universe.watchlist if s in instruments]
    analyzers = {s: Analyzer(instruments[s], cfg.ind, cfg.risk) for s in wanted if s in instruments}
    journal = Journal(db, record_no_trade)
    cycle = TradingCycle(cfg=cfg, db=db, instruments=instruments, engine=engine, portfolio=portfolio, risk=risk, strategies=strategies, allocator=allocator, arena=arena,
                         adaptive=adaptive, decision=decision, ranker=ranker, analyzers=analyzers, journal=journal, mode=mode, stat_source=stat_source,
                         fixed_risk_scale=fixed_risk_scale, persist=persist, check_staleness=check_staleness, **hooks)
    return Stack(cycle, engine, portfolio, risk, allocator, arena, adaptive, decision, strategies, journal)
