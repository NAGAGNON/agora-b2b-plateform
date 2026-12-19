"""Runtime: the long-running process that turns the engines into a bot.

One loop, same pipeline in every mode:   refresh market data -> (paper: advance the simulated venue) -> TradingCycle.step -> housekeeping.

* RESEARCH       analyses and journals decisions, never sends an order (the cycle runs with entries blocked).
* PAPER          real market data, simulated execution (PaperExchange) whose state survives restarts.
* LIVE_SPOT      real orders; refuses to start unless the key is provably unable to withdraw AND a human armed it (LiveAuthorization).
A restart never trusts memory: orders caught mid-flight become UNKNOWN and are resolved by query, then the account is reconciled with the
venue before any entry can happen. If the account state cannot be established, entries stay blocked.
"""
from __future__ import annotations

import asyncio
import logging
import signal
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Any, Callable, Mapping, Sequence

import enum
import math

import pandas as pd

from ..config import Config
from ..cycle import Quote, Stack, build_stack
from ..data.db import Database
from ..exchanges.base import ExchangeAdapter, Ticker
from ..exchanges.paper import PaperExchange
from ..data.memory import CandleMemory
from ..learning.auto import AutoLearner
from ..learning.engine import LearningEngine
from ..news import NewsEngine
from ..risk.killswitch import KillSwitch
from ..timeframes import closed_only, index_ms, tf_ms
from . import commands
from .flow import describe as describe_flow
from ..types import Instrument, Mode

log = logging.getLogger("uqai.runtime")
FEED_TFS = ("5m", "15m", "1h", "4h")
PAPER_STATE_KEY = "paper_state"
PAPER_FED_KEY = "paper_last_fed"


class MarketFeed:
    """Closed candles per symbol/timeframe from any adapter's public API, refetched only when a new bar can exist. Failures keep the last good data
    (the staleness check in the Analyzer then blocks entries once it is too old) and are counted for the health report."""

    def __init__(self, adapter: ExchangeAdapter, symbols: Sequence[str], tfs: Sequence[str] = FEED_TFS, limit: int = 720):
        self.adapter, self.symbols, self.tfs, self.limit = adapter, list(symbols), tuple(tfs), limit
        self.cache: dict[str, dict[str, pd.DataFrame]] = {s: {} for s in symbols}
        self.errors: dict[str, str] = {}
        self.fetch_count = 0

    def set_symbols(self, symbols: Sequence[str]) -> None:
        """The set of symbols under full analysis changes as the scanner re-ranks. Dropped symbols release their memory."""
        self.symbols = list(dict.fromkeys(symbols))
        for s in self.symbols:
            self.cache.setdefault(s, {})
        for s in [k for k in self.cache if k not in self.symbols]:
            del self.cache[s]

    def _due(self, symbol: str, tf: str, now_ms: int) -> bool:
        df = self.cache[symbol].get(tf)
        if df is None or len(df) == 0:
            return True
        return now_ms >= int(index_ms(df.index)[-1]) + 2 * tf_ms(tf)           # the bar after the last one we hold has closed

    async def refresh(self, now_ms: int) -> set[str]:
        changed: set[str] = set()
        for s in self.symbols:
            for tf in self.tfs:
                if not self._due(s, tf, now_ms):
                    continue
                try:
                    df = closed_only(await self.adapter.candles(s, tf, limit=self.limit), tf, now_ms)
                    self.fetch_count += 1
                except Exception as e:                                          # noqa: BLE001 - one bad call must not stop the loop
                    self.errors[f"{s}/{tf}"] = f"{type(e).__name__}: {e}"[:160]
                    continue
                self.errors.pop(f"{s}/{tf}", None)
                old = self.cache[s].get(tf)
                if len(df) and (old is None or len(old) == 0 or int(index_ms(df.index)[-1]) != int(index_ms(old.index)[-1])):
                    self.cache[s][tf] = df
                    changed.add(s)
        return changed

    async def quotes(self, symbols: Sequence[str]) -> dict[str, Ticker]:
        try:
            out = await self.adapter.tickers(list(symbols))
        except Exception as e:                                                  # noqa: BLE001
            self.errors["tickers"] = f"{type(e).__name__}: {e}"[:160]
            return {}
        self.errors.pop("tickers", None)
        return out


def jsonable(x: Any) -> Any:
    """Enums -> value, NaN/inf -> None, containers recursively. The dashboard reads this from another process, so it must be plain JSON."""
    if isinstance(x, enum.Enum):
        return x.value
    if isinstance(x, float):
        return x if math.isfinite(x) else None
    if isinstance(x, dict):
        return {str(k): jsonable(v) for k, v in x.items()}
    if isinstance(x, (list, tuple, set, frozenset)):
        return [jsonable(v) for v in x]
    if isinstance(x, (str, int, bool)) or x is None:
        return x
    return str(x)


@dataclass
class Health:
    started: int = 0
    cycles: int = 0
    last_cycle_ts: int = 0
    consecutive_errors: int = 0
    last_error: str = ""
    last_duration_ms: float = 0.0


class Runtime:
    def __init__(self, cfg: Config, db: Database, mode: Mode, stack: Stack, feed: MarketFeed, symbols: Sequence[str], kill: KillSwitch, *, paper: PaperExchange | None = None,
                 news: NewsEngine | None = None, learning: LearningEngine | None = None, clock: Callable[[], int] | None = None, adapter: ExchangeAdapter | None = None,
                 live_auth: Any = None, universe: Any = None, flow: Any = None):
        self.cfg, self.db, self.mode, self.stack, self.feed = cfg, db, mode, stack, feed
        self.flow = flow                                  # optional FlowProvider: real book + tape snapshots, refreshed once per cycle
        self.derivs: Any = None                           # optional LiveDerivs (PAPER / RESEARCH): refreshed in the background, never awaited by the cycle
        self.symbols, self.kill, self.paper, self.news, self.learning = list(symbols), kill, paper, news, learning
        self.universe = universe                         # optional UniverseManager: widens self.symbols (the always-watched base) at run time
        self.active: list[str] = list(symbols)
        self._last_eq = 0
        self.closers: list[Callable[[], Any]] = []        # extra async close hooks (e.g. the market-data client in paper mode)
        self.clock = clock or (lambda: int(time.time() * 1000))
        self.adapter, self.live_auth = adapter, live_auth
        self.health = Health(started=self.clock())
        self.stop_event = asyncio.Event()
        self.alerts: deque[dict[str, Any]] = deque(maxlen=200)
        self._last_modes: tuple[str, str] = ("", "")
        self._last_news_poll = 0
        self._last_learning = 0
        self._last_auto = 0
        self.memory: CandleMemory | None = CandleMemory(db, cfg.runtime.exchange, cfg.runtime.memory_keep_days) if cfg.runtime.memory_enabled else None
        self._last_prune = 0
        self.base_cfg = cfg                                # config BEFORE any learned champion was applied: what a rollback falls back to
        self.auto: AutoLearner | None = None
        self._auto_running = False
        self._last_backup = 0
        self.ready = False
        self.preflight_notes: list[str] = []
        self.backoff_base_s, self.backoff_max_s = 5.0, 300.0

    # ------------------------------------------------------------------ alerts
    def alert(self, level: str, msg: str) -> None:
        rec = {"ts": self.clock(), "level": level, "msg": msg}
        self.alerts.append(rec)
        (log.warning if level in ("warn", "error", "critical") else log.info)("ALERT[%s] %s", level, msg)
        try:
            self.db.kv_set("runtime.alerts", list(self.alerts)[-100:])
        except Exception:                                                       # noqa: BLE001
            pass

    # ------------------------------------------------------------------ start / stop
    async def start(self) -> bool:
        """Preflight + reconcile. Returns False (and stays unready) when the venue or key is not fit for this mode."""
        eng = self.stack.engine
        if self.paper is not None:
            self._restore_paper()
            await self._prime_paper()
        ok, notes = await eng.preflight(self.symbols)
        self.preflight_notes = notes
        if not ok:
            self.alert("error", "preflight failed: " + "; ".join(n for n in notes if n.startswith("BLOCK")))
            return False
        rep = await eng.startup()
        for a in rep.actions:
            self.alert("info", f"startup: {a}")
        if not rep.certain:
            self.alert("warn", "account state is not certain after startup: new entries stay blocked until reconciliation succeeds")
        self.db.kv_set("runtime.preflight_ok", self.clock())
        self.ready = True
        self.db.audit("runtime", "start", {"mode": self.mode.value, "symbols": self.symbols})
        return True

    async def _prime_paper(self) -> None:
        """The simulated venue has no order books after a (re)start. Give it the real market's quotes before the first reconciliation, otherwise a
        restored holding cannot be valued and the account would (rightly) be flagged uncertain. If no quote is available the flag simply stays."""
        px = self.paper
        assert px is not None
        now = self.clock()
        for s, t in (await self.feed.quotes(self.active)).items():
            if t.bid > 0 and t.ask >= t.bid:
                px.set_quote(s, t.bid, t.ask)
        px.set_time(max(now, px.now_ms))

    def _restore_paper(self) -> None:
        st = self.db.kv_get(getattr(self.paper, "STATE_KEY", PAPER_STATE_KEY))
        if st and self.paper is not None:
            self.paper.load_state(st)
            self.alert("info", "paper exchange state restored from the last run")

    def _persist_paper(self) -> None:
        if self.paper is not None:
            self.db.kv_set(getattr(self.paper, "STATE_KEY", PAPER_STATE_KEY), self.paper.to_state())

    async def stop(self, reason: str = "requested") -> None:
        """Graceful stop: persist state and release connections. Protective orders already resting on the venue are deliberately left in place."""
        self.stop_event.set()
        self._persist_paper()
        self.db.kv_set("allocator", self.stack.allocator.to_dict())
        self.db.audit("runtime", "stop", {"reason": reason})
        for closer in ([self.adapter.aclose] if self.adapter is not None else []) + self.closers:
            try:
                await closer()
            except Exception:                                                   # noqa: BLE001 - closing must never raise out of a shutdown
                pass

    # ------------------------------------------------------------------ one iteration
    async def step(self) -> dict[str, Any]:
        t0 = time.perf_counter()
        now = self.clock()
        cyc = self.stack.cycle
        await self._update_active(now)
        changed = await self.feed.refresh(now)
        tickers = await self.feed.quotes(self.active)
        for s in changed:
            if s in cyc.analyzers and s in self.feed.cache:
                cyc.analyzers[s].load(dict(self.feed.cache[s]))
                self._publish_candles(s)
        self._remember(changed)
        quotes: dict[str, Quote] = {}
        for s, t in tickers.items():
            if t.bid > 0 and t.ask >= t.bid:
                quotes[s] = Quote(t.bid, t.ask, t.ts or now)
                if self.news:
                    self.news.observe_price(s, now, (t.bid + t.ask) / 2)
        if self.paper is not None:
            self._advance_paper(now, quotes)
            await self._watch_emulated_stops(now)
        if self.flow is not None:
            await self.flow.refresh(self.active[:self.flow_symbols_cap()], now)
        if self.derivs is not None:
            self.derivs.kick(self.active[:self.flow_symbols_cap()], now)
        await self._news_housekeeping(now)
        self._apply_operator_commands(now)
        cyc.entries_paused = bool(self.db.kv_get("control.entries_paused", False)) or self.mode is Mode.RESEARCH
        rep = await cyc.step(now, quotes, symbols=self.active)
        self._after_cycle(rep, now)
        if self.paper is not None:
            self._persist_paper()
        await self._periodic(now)
        self.health.cycles += 1
        self.health.last_cycle_ts = now
        self.health.consecutive_errors = 0
        self.health.last_duration_ms = (time.perf_counter() - t0) * 1000
        self.db.kv_set("runtime.heartbeat", {"ts": now, "cycles": self.health.cycles, "mode": self.mode.value})
        try:                                                                    # the dashboard (a separate process) reads these; a bug here must never touch trading
            self.db.kv_set("runtime.status", jsonable(self.status()))
            self.db.kv_set("runtime.view", jsonable(self.view(now)))
            self.db.kv_set("runtime.alerts", list(self.alerts)[-100:])
            self._sample_equity(now, self.stack.portfolio.account(now).equity)
        except Exception:                                                       # noqa: BLE001
            log.exception("could not publish the status snapshot")
        return {"ts": now, "decisions": {d.symbol: d.action.value for d in rep.decisions}, "adaptive": rep.adaptive_mode, "risk": rep.risk_mode}

    def _apply_operator_commands(self, now: int) -> None:
        """Human-issued commands (see ops/commands.py). Each one is applied once, audited by the engine it touches, and reported."""
        for key, cmd in commands.pending(self.db):
            try:
                op, actor, note = cmd.get("op"), str(cmd.get("actor", "operator")), str(cmd.get("note", ""))
                if op == "reset_halt":
                    had = self.stack.risk.reset_latch(actor, note)
                    extra = ""
                    if cmd.get("rebase_peak"):
                        old = self.stack.portfolio.rebase_peak(actor, note)
                        extra = f"; equity high-water mark rebased from {old:.2f}"
                    self.alert("warn", f"operator {actor} reset the risk HALT (latch was {'set' if had else 'not set'}){extra}: {note}")
                elif op == "cash_flow":
                    amt = float(cmd["amount"])
                    self.stack.portfolio.declare_cash_flow(amt, actor, note)
                    self.alert("info", f"operator {actor} declared a {'deposit' if amt > 0 else 'withdrawal'} of {abs(amt):g}: {note}")
                else:
                    raise commands.BadCommand(f"unknown operator command {op!r}")
            except Exception as e:                                              # noqa: BLE001 - a bad command must never stop the trading loop
                self.alert("error", f"operator command {key} failed: {type(e).__name__}: {e}")
                self.db.audit("runtime", "command.failed", {"key": key, "error": f"{type(e).__name__}: {e}"})
            finally:
                commands.discard(self.db, key)

    def flow_symbols_cap(self) -> int:
        return max(4, self.cfg.universe.max_deep_symbols + 4)

    async def _update_active(self, now: int) -> None:
        """Symbols analysed this cycle = watchlist + open positions + the scanner's shortlist. A held symbol is never dropped, whatever the scan says."""
        held = [s for s, p in self.stack.portfolio.positions.items() if getattr(p, "qty", 0)]
        base = list(dict.fromkeys([*self.symbols, *held]))
        extra: list[str] = []
        if self.universe is not None:
            try:
                extra = await self.universe.step(now, always=base)
            except Exception as e:                                              # noqa: BLE001 - scanning problems never stop trading of the base set
                self.alert("warn", f"universe scan failed: {type(e).__name__}: {e}")
        self.active = list(dict.fromkeys([*base, *extra]))
        self.feed.set_symbols(self.active)
        ws_set = getattr(self.feed.adapter, "set_symbols", None)            # websocket overlay: follow the scanner's shortlist
        if ws_set is not None:
            await ws_set(self.active)
        cyc = self.stack.cycle
        insts = cyc.inst
        for s in self.active:
            if s not in cyc.analyzers and s in insts:
                from ..analyzer import Analyzer
                cyc.analyzers[s] = Analyzer(insts[s], self.cfg.ind, self.cfg.risk)

    def _publish_candles(self, symbol: str, bars: int = 150) -> None:
        """Recent closed candles for the dashboard charts (the dashboard is a separate process and has no market-data connection of its own)."""
        try:
            out = {}
            for tf in ("15m", "1h"):
                df = self.feed.cache.get(symbol, {}).get(tf)
                if df is not None and len(df):
                    d = df.tail(bars)
                    out[tf] = [[int(t), float(r.open), float(r.high), float(r.low), float(r.close), float(r.volume)] for t, r in zip(index_ms(d.index), d.itertuples())]
            self.db.kv_set(f"candles:{symbol}", out)
            self.db.kv_set(f"overlays:{symbol}", self._overlays(symbol))
        except Exception:                                                       # noqa: BLE001 - cosmetic data
            log.exception("could not publish candles for %s", symbol)

    def _overlays(self, symbol: str, per_tf: int = 8) -> dict[str, Any]:
        """The supply/demand, order-block and fair-value zones the analysis holds RIGHT NOW (read-only copy for the dashboard chart; nothing is invented here)."""
        snap = getattr(self.stack.cycle, "last_snapshots", {}).get(symbol)
        zones: list[dict[str, Any]] = []
        if snap is not None:
            for tf in ("15m", "1h"):
                v = snap.views.get(tf)
                if v is None:
                    continue
                fr, mid = v.frame, float(snap.price)
                act = [z for z in fr.zones if z.active_at(v.i)]
                act.sort(key=lambda z: abs((z.lo + z.hi) / 2 - mid))
                for z in act[:per_tf]:
                    zones.append({"tf": tf, "kind": z.kind, "lo": float(z.lo), "hi": float(z.hi), "formed_ts": int(fr.open_ms[min(max(int(z.formed), 0), len(fr.open_ms) - 1)])})
        return {"ts": int(time.time() * 1000), "zones": zones}

    def _sample_equity(self, now: int, equity: float) -> None:
        if now - self._last_eq < 300_000:
            return
        self._last_eq = now
        series = self.db.kv_get("runtime.equity", []) or []
        series.append([now, round(float(equity), 4)])
        self.db.kv_set("runtime.equity", series[-4000:])

    def _advance_paper(self, now: int, quotes: Mapping[str, Quote]) -> None:
        px = self.paper
        assert px is not None
        fed_key = getattr(px, "FED_KEY", PAPER_FED_KEY)
        fed: dict[str, int] = self.db.kv_get(fed_key, {}) or {}
        for s in self.active:
            df = self.feed.cache.get(s, {}).get("5m")
            if df is None or len(df) == 0:
                continue
            ms = index_ms(df.index)
            last = fed.get(s, int(ms[-min(len(ms), 2)]) - 1)                   # a first start replays only the most recent bars, not the whole history
            for i in range(len(df)):
                if int(ms[i]) > last:
                    r = df.iloc[i]
                    px.feed_candle(s, int(ms[i]), float(r["open"]), float(r["high"]), float(r["low"]), float(r["close"]), float(r["volume"]), tf_ms("5m"))
                    fed[s] = int(ms[i])
        self.db.kv_set(fed_key, fed)
        px.set_time(now)
        emulated = bool(getattr(getattr(px, "caps", None), "emulated_stops", False))
        for s, q in quotes.items():
            if emulated:
                px.set_quote(s, q.bid, q.ask, ts=q.ts)            # the real observation time: a stale quote must stay stale, it is what makes a stop "blind"
            else:
                px.set_quote(s, q.bid, q.ask)

    async def _watch_emulated_stops(self, now: int) -> None:
        """Venues whose protective stops are EMULATED (the Kraken CLI paper account) are watched here on EVERY cycle, with or without a new signal, and before
        the trading cycle so that a stop exit is executed before any new entry is considered. An error here is loud: it is a protection problem."""
        px = self.paper
        if px is None or not hasattr(px, "monitor"):
            return
        try:
            for a in await px.monitor(now):
                self.alert("warn", f"emulated stop: {a}")
        except Exception as e:                                                  # noqa: BLE001
            self.alert("error", f"emulated stop monitor failed ({type(e).__name__}: {e}): protective stops are NOT being watched this cycle")
            self.db.audit("runtime", "emulated_stop_monitor_failed", {"error": repr(e)})

    async def _news_housekeeping(self, now: int) -> None:
        n = self.news
        if n is None or not self.cfg.news.rss_feeds or now - self._last_news_poll < 300_000:
            return
        self._last_news_poll = now
        try:
            import httpx
            async with httpx.AsyncClient(follow_redirects=True) as c:
                await n.poll(c)
        except Exception as e:                                                  # noqa: BLE001
            self.alert("warn", f"news polling failed: {type(e).__name__}")

    def _after_cycle(self, rep: Any, now: int) -> None:
        modes = (rep.adaptive_mode, rep.risk_mode)
        if modes != self._last_modes:
            if self._last_modes != ("", ""):
                self.alert("warn" if rep.risk_mode in ("HALT", "DEFENSIVE") or rep.adaptive_mode == "DEFENSIVE" else "info",
                           f"mode change: adaptive {self._last_modes[0]} -> {rep.adaptive_mode}, risk {self._last_modes[1]} -> {rep.risk_mode}")
            self._last_modes = modes
        for c in rep.closed:
            self.alert("info", f"closed {c.symbol} {c.strategy_id}: {c.r_mult:+.2f}R ({c.pnl:+.2f}), {c.exit_reason}")
        for n in rep.notes:
            if "uncertain" in n.lower() or "mismatch" in n.lower() or "refus" in n.lower():
                self.alert("warn", n)
        if self.kill.active and not self.db.kv_get("runtime.kill_alerted"):
            st = self.kill.state()
            self.alert("critical", f"KILL SWITCH ACTIVE: {st.reason if st else '?'}")
            self.db.kv_set("runtime.kill_alerted", True)
        elif not self.kill.active:
            self.db.kv_set("runtime.kill_alerted", False)

    def _remember(self, changed: set[str]) -> None:
        """Keep the closed candles of the first `memory_symbols` watched symbols. A storage problem is logged, never allowed to disturb trading."""
        if self.memory is None:
            return
        try:
            keep = set(self.symbols[: self.cfg.runtime.memory_symbols])
            for s in changed:
                if s in keep and s in self.feed.cache:
                    self.memory.record(s, self.feed.cache[s])
            now = self.clock()
            if now - self._last_prune >= 24 * 3_600_000:
                self._last_prune = now
                self.memory.prune(now)
        except Exception as e:                                                      # noqa: BLE001
            log.warning("candle memory failed: %s: %s", type(e).__name__, e)

    async def _auto_learn(self) -> None:
        """Paper-only self-improvement: test the robot's own correction ideas, adopt what survives unseen data, withdraw what goes bad. Never touches a risk limit."""
        try:
            if self.auto is None:
                self.auto = AutoLearner(self.learning, self.db, self.clock, scope="paper")       # raises for anything but paper
            insts = dict(self.stack.cycle.inst)
            rt = self.cfg.runtime
            candles: dict[str, dict[str, Any]] = {}
            if self.memory is not None:                                             # months of remembered candles, not just the 720 the feed holds
                mem, _ = self.memory.frames([s for s in self.symbols if s in insts], self.clock(), rt.auto_learn_days, rt.auto_learn_max_symbols)
                candles = {s: fr for s, fr in mem.items() if s in insts}
            if not candles:                                                         # nothing remembered yet: fall back to what the feed holds
                candles = {s: dict(tfs) for s, tfs in list(self.feed.cache.items())[: rt.auto_learn_max_symbols] if s in insts and all(t in tfs for t in ("5m", "15m", "1h"))}
            if not candles:
                return
            report = await asyncio.to_thread(self.auto.step, insts, candles)
            if report["changed"]:
                self._reload_champions(report["changed"])
                self.alert("info", f"auto-learning changed the parameters of {', '.join(report['changed'])} (paper only; see the registry)")
        except Exception as e:                                                      # noqa: BLE001 - learning problems never touch trading
            self.alert("warn", f"auto-learning step failed: {type(e).__name__}: {e}")
        finally:
            self._auto_running = False

    def _post_fetch(self, symbol: str, tf: str, from_ts_ms: int, n_bars: int) -> Any:
        """Closed candles that followed a position's exit, from the robot's own memory (None when it cannot cover that moment: the review then says 'unknown')."""
        if self.memory is None:
            return None
        return self.memory.after(symbol, tf, from_ts_ms, n_bars, self.clock())

    def _reload_champions(self, sids: Sequence[str]) -> None:
        """Rebuild the changed strategies in place (the decision engine, ranker and cycle share the same dict). Only strategy parameters; risk limits are in cfg.risk and not read here."""
        from ..learning.registry import apply_champions
        from ..strategies.library import build_strategies
        fresh = build_strategies(apply_champions(self.base_cfg, self.learning.registry, "paper").strategies)
        for sid in sids:
            if sid in fresh and sid in self.stack.strategies:
                self.stack.strategies[sid] = fresh[sid]

    async def _periodic(self, now: int) -> None:
        if self.learning and now - self._last_learning >= 3_600_000:
            self._last_learning = now
            try:
                reviews = self.learning.review_new_trades(post_fetch=self._post_fetch)
                if reviews:
                    self.learning.propose()
            except Exception as e:                                              # noqa: BLE001 - learning problems never touch trading
                self.alert("warn", f"learning job failed: {type(e).__name__}: {e}")
        if (self.learning and self.cfg.runtime.auto_learn and not self.mode.is_live and not self._auto_running
                and now - self._last_auto >= self.cfg.runtime.auto_learn_every_s * 1000):
            self._last_auto = now
            self._auto_running = True
            asyncio.get_running_loop().create_task(self._auto_learn())
        if now - self._last_backup >= 6 * 3_600_000:
            self._last_backup = now
            try:
                from pathlib import Path
                d = Path(self.cfg.runtime.data_dir) / "backups"
                d.mkdir(parents=True, exist_ok=True)
                self.db.backup(d / f"uqai-{time.strftime('%Y%m%d-%H%M%S', time.gmtime(now / 1000))}.db")
                for old in sorted(d.glob("uqai-*.db"))[:-28]:                   # keep one week of 6-hourly copies
                    old.unlink()
            except Exception as e:                                              # noqa: BLE001
                self.alert("warn", f"backup failed: {type(e).__name__}: {e}")

    # ------------------------------------------------------------------ main loop
    async def run(self, max_cycles: int | None = None) -> None:
        if not self.ready and not await self.start():
            raise RuntimeError("the runtime did not pass its start-up checks: " + "; ".join(self.preflight_notes[-3:]))
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            try:
                loop.add_signal_handler(sig, self.stop_event.set)
            except (NotImplementedError, RuntimeError):
                pass
        backoff = 0.0
        n = 0
        while not self.stop_event.is_set():
            try:
                await self.step()
                backoff = 0.0
            except Exception as e:                                              # noqa: BLE001 - the loop must survive anything a single cycle throws
                self.health.consecutive_errors += 1
                self.health.last_error = f"{type(e).__name__}: {e}"[:300]
                backoff = min(self.backoff_max_s, max(self.backoff_base_s, backoff * 2))
                log.exception("cycle failed")
                self.alert("error" if self.health.consecutive_errors < 5 else "critical", f"cycle failed ({self.health.consecutive_errors} in a row): {self.health.last_error}")
            n += 1
            if max_cycles is not None and n >= max_cycles:
                break
            try:
                await asyncio.wait_for(self.stop_event.wait(), timeout=self._wait_s(backoff))
            except asyncio.TimeoutError:
                pass
        await self.stop("loop ended")

    def _wait_s(self, backoff: float) -> float:
        """Seconds to sleep before the next cycle: the regular period, cut short so a cycle also runs just after the fastest timeframe's next candle closes."""
        base = max(self.cfg.runtime.cycle_s, backoff)
        rt = self.cfg.runtime
        if backoff > 0 or not rt.wake_on_bar_close:
            return base
        fastest = min(tf_ms(t) for t in rt.timeframes)
        now = self.clock()
        to_close = ((now // fastest + 1) * fastest + int(rt.bar_close_grace_s * 1000) - now) / 1000.0
        return min(base, max(1.0, to_close))

    # ------------------------------------------------------------------ views for the API / CLI
    def view(self, now: int) -> dict[str, Any]:
        """What the supervision dashboard shows besides the status: positions, per-market analysis, ranked opportunities, strategies, universe."""
        cyc, pf = self.stack.cycle, self.stack.portfolio
        acct = pf.account(now)
        positions = []
        for sym, p in acct.positions.items():
            mark = acct.marks.get(sym, p.avg_price)
            positions.append({"symbol": sym, "side": "LONG" if p.qty > 0 else "SHORT", "qty": p.qty, "entry": p.avg_price, "mark": mark, "stop": p.stop, "targets": list(p.targets),
                              "strategy": p.strategy_id, "managed": p.managed, "opened_ts": p.opened_ts, "unrealized": p.unrealized(mark), "notional": p.notional(mark),
                              "fees": p.fees_paid, "risk_amount": p.entry_risk, "leverage": p.leverage, "timeframe": p.timeframe})
        markets = {}
        for sym, snap in cyc.last_snapshots.items():
            rg = snap.regime
            markets[sym] = {"regime": rg.primary if rg else None, "regime_confidence": rg.confidence if rg else None, "phase": snap.phase, "phase_direction": snap.phase_direction,
                            "htf_bias": snap.mtf.htf_bias, "signal_bias": snap.mtf.signal_bias, "micro_bias": snap.mtf.micro_bias, "divergences": snap.mtf.divergences,
                            "spread_pct": snap.spread_pct, "data_ok": not snap.dq.blocks_entries, "data_score": snap.dq.score, "data_warnings": list(snap.dq.warnings)[:3],
                            "news_blocked": snap.news_blocked, "price": acct.marks.get(sym), "flow": describe_flow(self.flow, sym, now)}
        opps = [{"symbol": o.signal.symbol, "strategy": o.signal.strategy_id, "direction": o.signal.direction, "tf": o.signal.timeframe, "score": o.score, "net_rr": o.net_rr,
                 "cost_r": o.cost_r, "phase": o.phase, "accepted": o.accepted, "rejects": o.rejects[:3], "rationale": o.signal.rationale[:160]} for o in cyc.last_ranked[:20]]
        rg0 = next((m["regime"] for m in markets.values() if m["regime"]), None)
        return {"ts": now, "positions": positions, "markets": markets, "opportunities": opps,
                "strategies": self.stack.allocator.snapshot(getattr(rg0, "value", None)),
                "adaptive": {"mode": self.stack.adaptive.mode.value, "since": self.stack.adaptive.since},
                "universe": self.universe.describe(now) if self.universe is not None else None,
                "last_cycle": {"signals": getattr(cyc.last_report, "n_signals", 0), "skipped": getattr(cyc.last_report, "skipped", {}), "notes": getattr(cyc.last_report, "notes", [])[:10]}}

    def status(self) -> dict[str, Any]:
        now = self.clock()
        pf = self.stack.portfolio
        acct = pf.account(now)
        ks = self.kill.state()
        return {
            "mode": self.mode.value, "ready": self.ready, "running": not self.stop_event.is_set(), "now": now,
            "health": {"cycles": self.health.cycles, "last_cycle_ts": self.health.last_cycle_ts, "consecutive_errors": self.health.consecutive_errors,
                       "last_error": self.health.last_error, "last_duration_ms": round(self.health.last_duration_ms, 1), "feed_errors": dict(self.feed.errors),
                       "websocket": (self.feed.adapter.ws_status() if hasattr(self.feed.adapter, "ws_status") else None),
                       "derivs": (self.derivs.status(self.clock()) if self.derivs is not None else None)},
            "kill_switch": None if ks is None else {"reason": ks.reason, "actor": ks.actor, "policy": ks.policy, "ts": ks.ts, "corrupt": ks.corrupt},
            "entries_paused": bool(self.db.kv_get("control.entries_paused", False)),
            "adaptive_mode": self.stack.adaptive.mode.value, "active_symbols": list(self.active),
            "risk_limits_fingerprint": self.cfg.risk.fingerprint() if hasattr(self.cfg.risk, "fingerprint") else None,
            "account": {"equity": acct.equity, "cash": acct.cash, "certain": acct.certain, "positions": len(acct.positions), "drawdown_pct": round(acct.drawdown * 100, 3), "peak_equity": acct.peak_equity,
                        "day_start_equity": acct.day_start_equity, "week_start_equity": acct.week_start_equity, "realized_day": acct.realized_pnl_day,
                        "realized_week": acct.realized_pnl_week, "open_orders": acct.open_orders, "gross_exposure": acct.gross_exposure()},
            "live": self.live_auth.status() if self.live_auth else {"armed": False},
            "paper_venue": (None if self.paper is None else {"venue": getattr(getattr(self.paper, "caps", None), "name", "paper"), "simulated": True,
                                                              "protection": (self.paper.protection_report() if hasattr(self.paper, "protection_report") else None)}),
            "news": self.news.status(now) if self.news else None,
            "alerts": list(self.alerts)[-20:],
        }
