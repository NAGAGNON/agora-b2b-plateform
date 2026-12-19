"""Backtester: replays closed candles through the SAME TradingCycle, Risk Engine and Execution Engine that run live.

Only the exchange adapter differs (a PaperExchange fed candle by candle). Consequences:
* the backtest obeys every risk limit, cost gate, cooldown and kill rule of the real system;
* orders are placed at decision time and can only be matched by LATER candles (no look-ahead);
* stops trigger on lows/highs, gap through to the open, pay stop slippage, and win ties against targets (pessimistic);
* fees, spread, slippage are charged by the simulator; funding is NOT simulated unless real rates are supplied.

Limits that matter when reading a result (they are copied into `BacktestResult.caveats`):
* no historical order-book depth: market-order slippage is a fixed model, not measured;
* order-flow, liquidation, funding and open-interest strategies are inactive without real historical data for them;
* every strategy is traded at the base risk when `fixed_risk_scale=1.0` (what-if "if it were already validated").
"""
from __future__ import annotations

import asyncio
import re
from collections import Counter
from dataclasses import dataclass, field
from typing import Any, Mapping

import numpy as np
import pandas as pd

from ..config import Config
from ..cycle import Quote, Stack, build_stack
from ..data.db import Database
from ..shadow import ShadowLearner
from ..exchanges.paper import PaperExchange
from ..timeframes import index_ms, tf_ms
from ..types import Instrument, MarketType, Mode
from .metrics import summarize

WARMUP_BARS = {"15m": 80, "1h": 210}


def first_tradable_ms(candles: Mapping[str, Mapping[str, pd.DataFrame]], symbols: list[str] | None = None) -> int | None:
    """First instant at which every symbol has enough closed 15m and 1h history for its indicators (None if the history is too short)."""
    syms = symbols or list(candles)
    if not all(len(candles[s].get(tf, ())) > WARMUP_BARS[tf] for s in syms for tf in WARMUP_BARS):
        return None
    return max(int(index_ms(candles[s][tf].index)[WARMUP_BARS[tf]]) + tf_ms(tf) for s in syms for tf in WARMUP_BARS)


@dataclass
class BacktestConfig:
    start_equity: float = 300.0
    step_tf: str = "15m"                    # a decision is taken at every close of this timeframe
    fill_tf: str = "5m"                     # resting orders are matched against candles of this timeframe
    spread_bps: float = 6.0
    slippage_bps: float = 4.0
    stop_slippage_bps: float = 12.0
    fee_override: tuple[float, float] | None = None
    fixed_risk_scale: float | None = 1.0
    strategies: frozenset[str] | None = None
    params: dict[str, dict[str, Any]] | None = None
    record_no_trade: bool = False
    synthetic: bool = False
    seed: int = 1
    start_ms: int | None = None
    end_ms: int | None = None
    flatten_at_end: bool = True
    outage: tuple[int, int] | None = None   # venue unreachable between these instants (stress test)
    derivatives: bool = False               # allow derivative instruments (paper simulator)
    label: str = ""


@dataclass
class BacktestResult:
    label: str
    metrics: dict[str, Any]
    trades: list[dict[str, Any]]
    equity_ts: list[int]
    equity: list[float]
    caveats: list[str]
    violations: list[str]
    n_steps: int
    n_decisions: dict[str, int]
    span: tuple[int, int]
    config: BacktestConfig
    strategy_states: dict[str, str] = field(default_factory=dict)
    reject_reasons: dict[str, int] = field(default_factory=dict)      # why decisions were NO_TRADE (numbers masked), most common first
    n_signals: int = 0
    shadow: dict[str, Any] = field(default_factory=dict)              # what every idea (taken or refused) would have done after costs: see uqai.shadow

    def r_multiples(self) -> list[float]:
        return [float(t["r_mult"] or 0.0) for t in self.trades]


class Backtester:
    def __init__(self, cfg: Config, instruments: Mapping[str, Instrument], bcfg: BacktestConfig | None = None):
        self.cfg, self.instruments, self.bcfg = cfg, dict(instruments), bcfg or BacktestConfig()

    # ------------------------------------------------------------------ public
    def run(self, candles: Mapping[str, Mapping[str, pd.DataFrame]]) -> BacktestResult:
        return asyncio.run(self.run_async(candles))

    async def run_async(self, candles: Mapping[str, Mapping[str, pd.DataFrame]]) -> BacktestResult:
        b = self.bcfg
        symbols = [s for s in candles if s in self.instruments]
        if not symbols:
            raise ValueError("no candles for any known instrument")
        for s in symbols:
            for tf in ("15m", "1h", b.fill_tf):
                if tf not in candles[s] or len(candles[s][tf]) == 0:
                    raise ValueError(f"{s}: timeframe {tf} is required for a backtest")
        db = Database(":memory:")
        try:
            return await self._run(db, candles, symbols)
        finally:
            db.close()

    # ------------------------------------------------------------------ implementation
    async def _run(self, db: Database, candles: Mapping[str, Mapping[str, pd.DataFrame]], symbols: list[str]) -> BacktestResult:
        b = self.bcfg
        insts = {s: self.instruments[s] for s in symbols}
        px = PaperExchange(list(insts.values()), cash=b.start_equity, seed=b.seed, spread_bps=b.spread_bps, slippage_bps=b.slippage_bps,
                           stop_slippage_bps=b.stop_slippage_bps, fee_override=b.fee_override)
        cfg = self.cfg
        if b.strategies is not None or b.params:
            overrides = {k: dict(v) for k, v in cfg.strategies.items()}
            for sid, p in (b.params or {}).items():
                overrides.setdefault(sid, {}).update(p)
            if b.strategies is not None:
                from ..strategies.library import ALL
                for cls in ALL:
                    if cls.id not in b.strategies:
                        overrides.setdefault(cls.id, {})["enabled"] = False
            import dataclasses
            cfg = dataclasses.replace(cfg, strategies=overrides)
        stack: Stack = build_stack(cfg, db, px, insts, mode=Mode.BACKTEST, kill=None, clock=lambda: px.now_ms, stat_source=None, fixed_risk_scale=b.fixed_risk_scale,
                                   persist=False, check_staleness=True, derivatives_allowed=b.derivatives, symbols=symbols, record_no_trade=b.record_no_trade)
        cyc = stack.cycle
        for s in symbols:
            cyc.analyzers[s].load({tf: df for tf, df in candles[s].items()})

        fill_ms, step_ms = tf_ms(b.fill_tf), tf_ms(b.step_tf)
        series = {s: candles[s][b.fill_tf] for s in symbols}
        opens = {s: index_ms(series[s].index) for s in symbols}
        arrays = {s: series[s][["open", "high", "low", "close", "volume"]].to_numpy(float) for s in symbols}
        pos_of = {s: {int(t): i for i, t in enumerate(opens[s])} for s in symbols}
        timeline = sorted(set().union(*(set(map(int, o)) for o in opens.values())))
        first_ready = first_tradable_ms(candles, symbols)
        if first_ready is None:
            raise ValueError("not enough history to warm the indicators up (need > 210 1h candles and > 80 15m candles)")
        start = max(first_ready, b.start_ms or 0)
        end = b.end_ms or (timeline[-1] + fill_ms)

        eq_ts: list[int] = []
        eq: list[float] = []
        violations: list[str] = []
        n_steps = 0
        counts: dict[str, int] = {}
        reasons: Counter[str] = Counter()
        n_signals = 0
        first_now = None
        await stack.engine.startup()
        for t in timeline:
            now = t + fill_ms
            if now > end:
                break
            for s in symbols:
                i = pos_of[s].get(t)
                if i is not None:
                    o, h, l, c, v = arrays[s][i]
                    px.feed_candle(s, t, o, h, l, c, v, fill_ms)
            px.faults["disconnect"] = bool(b.outage and b.outage[0] <= now < b.outage[1])
            if now < start or now % step_ms != 0:
                continue
            quotes = {s: Quote(px.books[s].bid, px.books[s].ask, px.books[s].ts) for s in symbols if s in px.books}
            rep = await cyc.step(now, quotes)
            first_now = first_now or now
            n_steps += 1
            n_signals += rep.n_signals
            for d in rep.decisions:
                counts[d.action.value] = counts.get(d.action.value, 0) + 1
                for why in d.rejects:
                    reasons[re.sub(r"[-+]?\d+(\.\d+)?", "#", why.split(":", 1)[-1] if why.startswith(("risk:", "execution:")) else why)[:140]] += 1
            if rep.risk_mode == "HALT" and rep.entries:
                violations.append(f"{now}: entries opened while the Risk Engine was in HALT: {rep.entries}")
            if not px.faults["disconnect"]:
                for sym, pos in stack.portfolio.positions.items():
                    if pos.managed and pos.stop is None:
                        violations.append(f"{now}: managed position {sym} has no stop")
            eq_ts.append(now)
            eq.append(px.equity({s: px.mark(s) for s in symbols}))
        if n_steps == 0:
            raise ValueError("the backtest executed no decision step: the candles are shorter than the warm-up, or their timestamps are not aligned to the "
                             f"{b.step_tf} grid (exchange candles open on exact multiples of the timeframe)")
        last_now = px.now_ms
        px.faults["disconnect"] = False
        if b.flatten_at_end and first_now is not None:
            quotes = {s: Quote(px.books[s].bid, px.books[s].ask, px.books[s].ts) for s in symbols if s in px.books}
            stack.portfolio.update_marks({s: q.mid for s, q in quotes.items()})
            await stack.engine.tick(reconcile=True)
            for sym in list(stack.portfolio.positions):
                await stack.engine.close_position(sym, "end of backtest", 1.0, code="end")
            await stack.engine.tick(reconcile=True)
            eq_ts.append(last_now)
            eq.append(px.equity({s: px.mark(s) for s in symbols}))
        rows = db.query("SELECT * FROM trades ORDER BY id")
        mt = {s: i.market_type.name for s, i in insts.items()}
        metrics = summarize(rows, eq_ts, eq, b.start_equity, mt)
        metrics["fees_total_simulator"] = float(px.fees_total)
        metrics["liquidations"] = int(px.liquidations)
        metrics["open_positions_left"] = len(stack.portfolio.positions)
        caveats = self._caveats(symbols, insts, stack)
        return BacktestResult(b.label, metrics, rows, eq_ts, eq, caveats, violations, n_steps, counts, (first_now or 0, last_now), b,
                              {sid: stack.allocator.state(sid).value for sid in stack.strategies}, dict(reasons.most_common(15)), n_signals,
                              ShadowLearner(db).summary())

    def _caveats(self, symbols: list[str], insts: Mapping[str, Instrument], stack: Stack) -> list[str]:
        b = self.bcfg
        c = ["no historical order-book depth: market-order slippage is a fixed model (%.1f bps), not measured" % b.slippage_bps,
             "order-flow / liquidation / funding / open-interest strategies are inactive: no real historical data for them was supplied"]
        if b.fixed_risk_scale is not None:
            c.append(f"every strategy trades at risk scale {b.fixed_risk_scale:g} (a what-if as if validated); R-multiples are unaffected, money results are not a promise")
        if b.synthetic:
            c.insert(0, "SYNTHETIC DATA: this run only proves the plumbing works. It says nothing about any strategy's edge")
        if any(i.market_type.is_derivative for i in insts.values()):
            c.append("derivatives: funding payments are not simulated in a backtest")
        c.append("results are in-sample for the strategy designs; they are not out-of-sample evidence (see walk-forward)")
        return c
