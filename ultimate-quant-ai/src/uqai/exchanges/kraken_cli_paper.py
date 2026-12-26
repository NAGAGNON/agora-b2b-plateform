"""KrakenCliPaperAdapter - a SIMULATED venue backed by the official Kraken CLI's paper account (spot, EUR).

Never presented as a real exchange connection. It sits behind the same ExchangeAdapter port as PaperExchange, so the Execution Engine, the Risk Engine
and the Decision Engine are unchanged. What differs, honestly:

* Fills come from the CLI's own simulator: market orders at the real best ask/bid plus the configured slippage, taker/maker fees from the workspace.
  Its simulator is simpler than ours (one book level, no partial fills, resting limits are only checked when the CLI is next called).
* The CLI has no stop orders. The engine's invariant "every managed position has a protective stop on the venue" is kept UNCHANGED: this adapter
  accepts the stop order and holds it as an EMULATED stop (risk/ghost_stop.py owns the rules). It is stored in SQLite before anything else, watched on
  every runtime cycle (signal or no signal), restored after a restart, journalled at every step, and it is never a real order.
* There is no client reference in the CLI: idempotency is kept here (write-ahead + the CLI's own sequence numbers). After an ambiguous outcome the
  adapter QUERIES the CLI history and never resends.

It cannot reach the live engine: it has no credential, no import of uqai.security, and all it can say to the CLI is what cli_runner allows.
"""
from __future__ import annotations

import copy
import itertools
import json
import re
import sqlite3
import time
from pathlib import Path
from typing import Any

import pandas as pd

from ..config import CliPaperConfig
from ..risk import ghost_stop as gs
from ..types import Fill, Instrument, Order, OrderStatus, OrderType, Side
from .base import (Capabilities, ExchangeAdapter, ExchangeError, ExchangeTimeout, Level, OrderRejected, PermissionReport, Ticker, TransientError)
from .cli_runner import CliRefused, CliRunner, fmt_num
from .paper import _order_dict, _order_from

_SEQ = re.compile(r"(\d+)$")


class _Store:
    """SQLite write-through store. `events` and `calls` are append-only (triggers refuse UPDATE and DELETE)."""

    def __init__(self, path: str | Path):
        self.db = sqlite3.connect(str(path), isolation_level=None, check_same_thread=False)
        self.db.execute("PRAGMA journal_mode=WAL")
        for t in ("orders", "fills", "ghost", "kv"):
            self.db.execute(f"CREATE TABLE IF NOT EXISTS {t} (k TEXT PRIMARY KEY, j TEXT NOT NULL)")
        for t in ("events", "calls"):
            self.db.execute(f"CREATE TABLE IF NOT EXISTS {t} (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, kind TEXT NOT NULL, j TEXT NOT NULL)")
            self.db.execute(f"CREATE TRIGGER IF NOT EXISTS {t}_no_update BEFORE UPDATE ON {t} BEGIN SELECT RAISE(ABORT, '{t} is append-only'); END")
            self.db.execute(f"CREATE TRIGGER IF NOT EXISTS {t}_no_delete BEFORE DELETE ON {t} BEGIN SELECT RAISE(ABORT, '{t} is append-only'); END")

    def put(self, table: str, key: str, obj: Any) -> None:
        self.db.execute(f"INSERT INTO {table}(k,j) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET j=excluded.j", (key, json.dumps(obj, default=str)))

    def all(self, table: str) -> dict[str, Any]:
        return {k: json.loads(j) for k, j in self.db.execute(f"SELECT k,j FROM {table}")}

    def get(self, table: str, key: str, default: Any = None) -> Any:
        r = self.db.execute(f"SELECT j FROM {table} WHERE k=?", (key,)).fetchone()
        return json.loads(r[0]) if r else default

    def append(self, table: str, ts: int, kind: str, obj: Any) -> None:
        self.db.execute(f"INSERT INTO {table}(ts,kind,j) VALUES(?,?,?)", (int(ts), kind, json.dumps(obj, default=str)))

    def rows(self, table: str, kind: str | None = None) -> list[dict[str, Any]]:
        q = f"SELECT id,ts,kind,j FROM {table}" + (" WHERE kind=?" if kind else "") + " ORDER BY id"
        return [{"id": i, "ts": ts, "kind": k, **json.loads(j)} for i, ts, k, j in self.db.execute(q, (kind,) if kind else ())]

    def close(self) -> None:
        self.db.close()


class KrakenCliPaperAdapter(ExchangeAdapter):
    caps = Capabilities(name="kraken-cli-paper", spot=True, order_types=frozenset({"market", "limit"}), conditional_orders=False, attached_close=False,
                        reduce_only=False, post_only=False, private_api=True, simulated=True, emulated_stops=True, client_order_ref="userref",
                        notes="SIMULATION via the official Kraken CLI paper account. Stops are EMULATED (not venue orders, no guarantee). Fills come from the CLI's "
                              "simplified simulator (top of book + flat slippage).")

    STATE_KEY = "paper_state_kraken_cli"      # runtime key-value slots, distinct from the internal PaperExchange so switching venue never mixes states
    FED_KEY = "paper_last_fed_kraken_cli"

    def __init__(self, runner: CliRunner, cfg: CliPaperConfig, instruments: list[Instrument], db_path: str | Path, *, data: ExchangeAdapter | None = None):
        self.runner, self.cfg, self.data = runner, cfg, data
        self.inst = {i.symbol: i for i in instruments}
        self.policy = gs.GhostPolicy(cfg.stop_slippage_bps, cfg.max_quote_age_s, cfg.safety_grace_s)
        self.store = _Store(db_path)
        runner._audit = self._audit_call
        self.now_ms = int(time.time() * 1000)
        self.quotes: dict[str, tuple[float, float, int]] = {}
        self.recs: dict[str, dict[str, Any]] = {}              # key -> {"order": Order, "kind": "cli"|"ghost", "state": "NEW"|"SENT"|"DONE", "seq_before": int, "cli_order_id": str|None}
        self.fills: list[Fill] = []
        self.ghosts: dict[str, gs.GhostStop] = {}
        self._pending_candle: list[str] = []
        self._ids = itertools.count(1)
        self.started = False
        self.last_monitor_ts = 0
        self._load()

    # ------------------------------------------------------------------ persistence / journal
    def _audit_call(self, rec: dict[str, Any]) -> None:
        self.store.append("calls", self.now_ms, "refused" if rec.get("refused") else "call", rec)

    def _event(self, kind: str, **kw: Any) -> None:
        self.store.append("events", self.now_ms, kind, {"emulated": kind.startswith("STOP_"), **kw})

    def _load(self) -> None:
        for k, r in self.store.all("orders").items():
            self.recs[k] = {**r, "order": _order_from(r["order"])}
        self.ghosts = {k: gs.GhostStop.from_dict(v) for k, v in self.store.all("ghost").items()}
        self.fills = [Fill(**(f | {"side": Side(f["side"])})) for f in self.store.all("fills").values()]
        self._ids = itertools.count(int(self.store.get("kv", "ids", 0)) + 1)
        self.last_monitor_ts = int(self.store.get("kv", "last_monitor_ts", 0))

    def _save_rec(self, key: str) -> None:
        r = self.recs[key]
        self.store.put("orders", key, {**{k: v for k, v in r.items() if k != "order"}, "order": _order_dict(r["order"])})

    def _save_ghost(self, g: gs.GhostStop) -> None:
        self.store.put("ghost", g.stop_id, g.to_dict())

    def _next_id(self) -> int:
        n = next(self._ids)
        self.store.put("kv", "ids", n)
        return n

    def _record_fill(self, f: Fill) -> None:
        self.fills.append(f)
        self.store.put("fills", f.trade_id or f"{f.order_id}-{len(self.fills)}", vars(f) | {"side": f.side.value})

    # ------------------------------------------------------------------ start
    async def start(self) -> list[str]:
        """Fail-closed start-up: verified binary and environment, pinned version, a paper workspace that matches the configuration. Idempotent."""
        notes = self.runner.verify()
        notes.append(await self.runner.check_version())
        ws = self.runner.home / ".config" / "kraken" / "workspaces" / self.cfg.workspace / "workspace.json"
        want = {"mode": "paper", "currency": self.cfg.currency, "capital": self.cfg.capital, "maker_fee_rate": self.cfg.maker_fee, "taker_fee_rate": self.cfg.taker_fee,
                "slippage_rate": self.cfg.slippage_rate}
        if not ws.exists():
            await self.runner.call(["workspace", "create", self.cfg.workspace, "--capital", fmt_num(self.cfg.capital), "--currency", self.cfg.currency, "--mode", "paper",
                                    "--maker-fee-rate", fmt_num(self.cfg.maker_fee), "--taker-fee-rate", fmt_num(self.cfg.taker_fee),
                                    "--slippage-rate", fmt_num(self.cfg.slippage_rate), "-o", "json"])
            self._event("WORKSPACE_CREATED", workspace=self.cfg.workspace, **want)
            notes.append(f"paper workspace {self.cfg.workspace!r} created")
        have = json.loads(ws.read_text(encoding="utf-8"))
        bad = []
        for k, v in want.items():
            h = have.get(k)
            ok = (str(h) == str(v)) if isinstance(v, str) else (h is not None and abs(float(h) - float(v)) < 1e-12)
            if not ok:
                bad.append(f"{k}: workspace has {h!r}, configuration says {v!r}")
        if have.get("mode") != "paper":
            raise CliRefused(f"workspace {self.cfg.workspace!r} is not a paper workspace: refusing to use it")
        if bad:
            raise CliRefused("the paper workspace does not match [cli_paper] (" + "; ".join(bad) + "). The CLI fixes these at creation and this bot is not allowed to reset "
                             "it: choose a new cli_paper.workspace name to start a fresh account.")
        notes.append(f"workspace {self.cfg.workspace!r}: paper, {self.cfg.currency}, capital {self.cfg.capital:g}, fees {self.cfg.maker_fee:.4%}/{self.cfg.taker_fee:.4%}, slippage {self.cfg.slippage_rate:.4%}")
        self.started = True
        armed = [g for g in self.ghosts.values() if g.state in (gs.ARMED, gs.TRIGGERED)]
        if armed:
            gap_s = (self.now_ms - self.last_monitor_ts) / 1000 if self.last_monitor_ts else 0.0
            self._event("STOP_RESTORED", n=len(armed), unmonitored_s=round(gap_s), stops=[gs.describe(g) for g in armed],
                        note="no emulated stop watched the market while the bot was not running; missed candles are replayed by the runtime on its first cycle")
            notes.append(f"{len(armed)} emulated stop(s) restored from disk (unmonitored for {gap_s:.0f}s while the bot was down)")
        return notes

    def _need_started(self) -> None:
        if not self.started:
            raise CliRefused("the Kraken CLI paper venue was not started (start() verifies the binary, the environment and the workspace)")

    # ------------------------------------------------------------------ simulation drivers (same names as PaperExchange: the runtime drives both alike)
    def set_time(self, ts_ms: int) -> None:
        self.now_ms = int(ts_ms)

    def set_quote(self, symbol: str, bid: float, ask: float, ts: int | None = None, **_: Any) -> None:
        self.quotes[symbol] = (bid, ask, ts or self.now_ms)

    def mark(self, symbol: str) -> float | None:
        q = self.quotes.get(symbol)
        return (q[0] + q[1]) / 2 if q else None

    def feed_candle(self, symbol: str, open_ms: int, o: float, h: float, l: float, c: float, v: float, tf_ms: int = 60_000) -> list[Fill]:
        """A CLOSED candle: emulated stops are checked against it (same rule as PaperExchange). The exit itself is executed by monitor()."""
        self.now_ms = max(self.now_ms, open_ms + tf_ms)
        for g in [g for g in self.ghosts.values() if g.symbol == symbol and g.state == gs.ARMED]:
            v_ = gs.observe_candle(g, open_ms, o, h, l, self.policy)
            if v_.action == "trigger":
                gs.mark_triggered(g, v_, open_ms + tf_ms)
                self._save_ghost(g)
                self._event("STOP_TRIGGERED", stop_id=g.stop_id, symbol=symbol, source="candle", trigger=g.trigger, reference=v_.ref, model_exit_px=v_.model_px, gap=v_.gap,
                            candle_open_ms=open_ms, ohlc=[o, h, l, c], reason=v_.reason)
        return []

    def to_state(self) -> dict[str, Any]:
        return {"venue": "kraken-cli-paper", "emulated_stops": [gs.describe(g) for g in self.ghosts.values() if g.state in (gs.ARMED, gs.TRIGGERED)]}

    def load_state(self, s: dict[str, Any]) -> None:             # the SQLite store is the source of truth (it survives a crash between two cycles)
        return None

    # ------------------------------------------------------------------ safety state
    def blind_symbols(self) -> list[str]:
        return sorted({g.symbol for g in self.ghosts.values() if g.state == gs.ARMED and g.blind_since_ts is not None})

    def protection_report(self) -> dict[str, Any]:
        """What the dashboard may say. It never claims a guarantee."""
        stops = [gs.describe(g) for g in self.ghosts.values() if g.state in (gs.ARMED, gs.TRIGGERED)]
        return {"kind": "EMULATED", "guaranteed": False, "stops": stops, "blind": self.blind_symbols(), "note": gs.HONESTY}

    # ------------------------------------------------------------------ the monitor: runs every runtime cycle, with or without a new signal
    async def monitor(self, now: int) -> list[str]:
        self._need_started()
        self.now_ms = max(self.now_ms, now)
        out: list[str] = []
        for g in list(self.ghosts.values()):
            if g.state == gs.ARMED:
                q = self.quotes.get(g.symbol)
                was_blind = g.blind_since_ts is not None
                v = gs.observe_quote(g, q[0] if q else None, q[1] if q else None, q[2] if q else None, now, self.policy)
                if v.action == "trigger":
                    gs.mark_triggered(g, v, now)
                    self._event("STOP_TRIGGERED", stop_id=g.stop_id, symbol=g.symbol, source="quote", trigger=g.trigger, reference=v.ref, model_exit_px=v.model_px, gap=v.gap, reason=v.reason)
                elif v.action == "safety_exit":
                    gs.mark_triggered(g, v, now)
                    self._event("STOP_SAFETY_EXIT", stop_id=g.stop_id, symbol=g.symbol, reason=v.reason, blind_since=g.blind_since_ts)
                    out.append(f"{g.symbol}: {v.reason}")
                elif v.action == "stale" and not was_blind:
                    self._event("STOP_BLIND", stop_id=g.stop_id, symbol=g.symbol, reason=v.reason, last_quote_ts=q[2] if q else None)
                    out.append(f"{g.symbol}: emulated stop is BLIND ({v.reason})")
                elif v.action == "hold" and was_blind:
                    self._event("STOP_BLIND_CLEARED", stop_id=g.stop_id, symbol=g.symbol)
                self._save_ghost(g)
        for g in list(self.ghosts.values()):
            if g.state == gs.TRIGGERED:
                out += await self._execute_ghost(g, now)
        if any(r["state"] == "SENT" or (r["kind"] == "cli" and not r["order"].status.terminal) for r in self.recs.values()):
            try:
                await self._sync_cli()
            except (TransientError, ExchangeTimeout) as e:
                out.append(f"CLI paper sync failed ({type(e).__name__}): will retry")
        self.last_monitor_ts = now
        self.store.put("kv", "last_monitor_ts", now)
        return out

    async def _execute_ghost(self, g: gs.GhostStop, now: int) -> list[str]:
        out: list[str] = []
        key = f"ghost:{g.stop_id}"
        inst = self.inst[g.symbol]
        if g.exec_unknown:                                      # a previous attempt timed out: resolve by QUERY, never by resending
            hist = await self.runner.call(["paper", "history", "--workspace", self.cfg.workspace, "-o", "json"])
            hit = self._match_trade(hist, g.symbol, g.side, g.exec_qty or g.qty, g.exec_seq_before)
            if hit is None:
                g.exec_unknown = False
                self._event("STOP_EXEC_RESOLVED", stop_id=g.stop_id, outcome="not_applied")
                self._save_ghost(g)
            else:
                self._finish_ghost(g, key, hit, now)
                return [f"{g.symbol}: emulated stop exit resolved by query (it HAD been executed)"]
        held = (await self.balances()).get(inst.base, 0.0)
        qty = inst.floor_qty(min(g.qty, held)) if g.is_sell else g.qty
        if qty <= 0 or qty < inst.min_qty - 1e-12:
            g.state = gs.CANCELED
            self._set_order(key, OrderStatus.CANCELED, "position already closed or below the minimum when the stop fired")
            self._event("STOP_CANCELED", stop_id=g.stop_id, reason="nothing left to sell", held=held)
            self._save_ghost(g)
            return [f"{g.symbol}: emulated stop fired but there is nothing to sell"]
        g.exec_attempts += 1
        g.exec_qty = qty
        g.exec_seq_before = await self._cli_seq()
        self._save_ghost(g)                                     # WRITE-AHEAD: the attempt exists on disk before the CLI is called
        argv = ["paper", "sell" if g.is_sell else "buy", g.symbol, fmt_num(qty), "--workspace", self.cfg.workspace, "-o", "json"]
        try:
            resp = await self.runner.call(argv)
        except ExchangeTimeout as e:
            g.exec_unknown = True
            self._save_ghost(g)
            self._event("STOP_EXEC_UNKNOWN", stop_id=g.stop_id, attempt=g.exec_attempts, error=str(e)[:160])
            return [f"{g.symbol}: emulated stop exit has an UNKNOWN outcome: will be resolved by query, not resent"]
        except OrderRejected as e:
            self._event("STOP_EXEC_REJECTED", stop_id=g.stop_id, attempt=g.exec_attempts, error=str(e)[:200])
            if g.exec_attempts >= 5:
                out.append(f"{g.symbol}: emulated stop exit refused {g.exec_attempts} times ({e}): needs attention")
            return out + [f"{g.symbol}: emulated stop exit refused by the CLI paper account: {e}"]
        self._finish_ghost(g, key, resp, now, qty)
        out.append(f"{g.symbol}: EMULATED stop executed in simulation at {g.model_exit_px:g} (modelled) / {self.recs[key]['order'].avg_price:g} (CLI fill)")
        return out

    def _finish_ghost(self, g: gs.GhostStop, key: str, resp: dict[str, Any], now: int, qty: float | None = None) -> None:
        price, fee, vol = float(resp["price"]), float(resp.get("fee", 0.0)), float(resp.get("volume", qty or g.qty))
        side = Side.SELL if g.is_sell else Side.BUY
        f = Fill(g.stop_id, g.symbol, side, vol, price, fee, now, "taker", str(resp.get("trade_id", f"{g.stop_id}-x")))
        self._record_fill(f)
        o = self.recs[key]["order"]
        o.filled_qty, o.avg_price, o.fee, o.updated_ts = vol, price, fee, now
        o.status = OrderStatus.FILLED
        self.recs[key]["state"] = "DONE"
        g.state, g.exec_unknown = gs.EXECUTED, False
        self._save_rec(key)
        self._save_ghost(g)
        delta_bps = (price / g.model_exit_px - 1) * 1e4 * (1 if g.is_sell else -1) if g.model_exit_px else None
        self._event("STOP_EXECUTED", stop_id=g.stop_id, symbol=g.symbol, source=g.trigger_source, trigger=g.trigger, reference=g.trigger_ref, model_exit_px=g.model_exit_px,
                    cli_fill_px=price, fee=fee, qty=vol, gap=g.gap, cli_vs_model_bps=delta_bps, trade_id=f.trade_id, cli_order_id=resp.get("order_id"),
                    note="CLI fill is the book of record; a better-than-model price means the market had recovered by the time the exit ran (a real stop would have filled at the model price)")

    def _set_order(self, key: str, status: OrderStatus, err: str | None = None) -> None:
        r = self.recs[key]
        r["order"].status, r["order"].updated_ts = status, self.now_ms
        if err:
            r["order"].error = err
        if status.terminal:
            r["state"] = "DONE"
        self._save_rec(key)

    # ------------------------------------------------------------------ CLI reads
    async def _cli_seq(self) -> int:
        hist = await self.runner.call(["paper", "history", "--workspace", self.cfg.workspace, "-o", "json"])
        orders = await self.runner.call(["paper", "orders", "--workspace", self.cfg.workspace, "-o", "json"])
        ids = [int(m.group(1)) for blob in (hist.get("trades", []), hist.get("cancelled", []), orders.get("open_orders", []))
               for x in blob for k in ("id", "order_id") if x.get(k) and (m := _SEQ.search(str(x[k])))]
        return max(ids, default=0)

    @staticmethod
    def _pair(symbol: str) -> str:
        return symbol.replace("/", "")

    def _match_trade(self, hist: dict[str, Any], symbol: str, side: str, qty: float, seq_before: int) -> dict[str, Any] | None:
        for t in hist.get("trades", []):
            m = _SEQ.search(str(t.get("id", "")))
            if m and int(m.group(1)) > seq_before and t.get("pair") == self._pair(symbol) and t.get("side") == side and abs(float(t["volume"]) - qty) <= max(qty * 1e-6, 1e-12):
                return {"price": t["price"], "fee": t.get("fee", 0.0), "volume": t["volume"], "trade_id": t["id"], "order_id": t.get("order_id")}
        return None

    def _liquidity(self, price: float, qty: float, fee: float) -> str:
        r = fee / (price * qty) if price * qty > 0 else 0.0
        return "maker" if abs(r - self.cfg.maker_fee) < abs(r - self.cfg.taker_fee) else "taker"

    async def _sync_cli(self) -> None:
        """Pick up what the CLI did on its own: resting limits that filled or were cancelled, and orders whose outcome we did not see."""
        hist = await self.runner.call(["paper", "history", "--workspace", self.cfg.workspace, "-o", "json"])
        known = {f.trade_id for f in self.fills}
        for key, r in self.recs.items():
            if r["kind"] != "cli" or r["order"].status.terminal:
                continue
            o = r["order"]
            if r["state"] == "SENT" and not r.get("cli_order_id"):
                hit = self._match_trade(hist, o.symbol, o.side.value, o.qty, r.get("seq_before", 0))
                if hit is None:
                    continue                                   # the history is read AFTER the process ended: nothing new means the CLI never applied it
                r["cli_order_id"] = hit["order_id"]
                o.exchange_id = hit["order_id"]
            for t in hist.get("trades", []):
                if t.get("order_id") == r.get("cli_order_id") and t.get("id") not in known:
                    px, vol, fee = float(t["price"]), float(t["volume"]), float(t.get("fee", 0.0))
                    self._record_fill(Fill(o.exchange_id or "", o.symbol, o.side, vol, px, fee, self.now_ms, self._liquidity(px, vol, fee), t["id"]))
                    o.avg_price = (o.avg_price * o.filled_qty + px * vol) / (o.filled_qty + vol)
                    o.filled_qty += vol
                    o.fee += fee
                    o.updated_ts = self.now_ms
                    o.status = OrderStatus.FILLED if o.remaining <= 1e-12 else OrderStatus.PARTIALLY_FILLED
                    known.add(t["id"])
            for c in hist.get("cancelled", []):
                if c.get("id") == r.get("cli_order_id") and not o.status.terminal:
                    o.status, o.updated_ts = OrderStatus.CANCELED, self.now_ms
            r["state"] = "DONE" if o.status.terminal else "SENT"
            self._save_rec(key)

    # ------------------------------------------------------------------ ExchangeAdapter: public (market data comes from our own public Kraken reader)
    async def server_time_ms(self) -> int:
        return self.now_ms

    async def instruments(self) -> list[Instrument]:
        return list(self.inst.values())

    async def tickers(self, symbols: list[str] | None = None) -> dict[str, Ticker]:
        if self.data is not None:
            return await self.data.tickers(symbols)
        return {s: Ticker(s, b, a, (a + b) / 2, 0.0, ts) for s, (b, a, ts) in self.quotes.items() if symbols is None or s in symbols}

    async def candles(self, symbol: str, tf: str, since_ms: int | None = None, limit: int | None = None) -> pd.DataFrame:
        if self.data is None:
            raise NotImplementedError("the CLI paper venue has no market data of its own")
        return await self.data.candles(symbol, tf, since_ms, limit)

    async def order_book(self, symbol: str, depth: int = 25) -> tuple[list[Level], list[Level], int]:
        if self.data is not None:
            return await self.data.order_book(symbol, depth)
        q = self.quotes.get(symbol)
        if q is None:
            raise TransientError(f"no quote for {symbol}")
        return [(q[0], 1e9)], [(q[1], 1e9)], q[2]

    async def recent_trades(self, symbol: str, since_ms: int | None = None) -> list[tuple[int, float, float, str]]:
        return await self.data.recent_trades(symbol, since_ms) if self.data is not None else []

    # ------------------------------------------------------------------ ExchangeAdapter: private
    async def balances(self) -> dict[str, float]:
        self._need_started()
        r = await self.runner.call(["workspace", "balance", self.cfg.workspace, "-o", "json"])
        return {a: float(v["total"]) for a, v in r.get("balances", {}).items() if abs(float(v["total"])) > 1e-12}

    def _view(self, key: str) -> Order:
        o = copy.copy(self.recs[key]["order"])
        if self.recs[key]["kind"] == "ghost":
            o.tif = "EMULATED"
        return o

    async def open_orders(self) -> list[Order]:
        self._need_started()
        return [self._view(k) for k, r in self.recs.items() if not r["order"].status.terminal]

    async def closed_orders(self, since_ms: int | None = None) -> list[Order]:
        self._need_started()
        return [self._view(k) for k, r in self.recs.items() if r["order"].status.terminal and (since_ms is None or r["order"].updated_ts >= since_ms)]

    def _lookup(self, order: Order) -> str | None:
        for k, r in self.recs.items():
            o = r["order"]
            if (order.exchange_id and o.exchange_id == order.exchange_id) or (order.userref is not None and o.userref == order.userref):
                return k
        return None

    async def find_order(self, order: Order) -> Order | None:
        """Resolve an UNKNOWN outcome by querying the CLI history. A record the CLI never applied is reported as unknown to the venue (None)."""
        self._need_started()
        k = self._lookup(order)
        if k is None:
            return None
        r = self.recs[k]
        if r["kind"] == "cli" and r["state"] == "SENT":
            await self._sync_cli()
            if r["state"] == "SENT" and not r.get("cli_order_id"):
                return None
        return self._view(k)

    async def my_trades(self, since_ms: int | None = None) -> list[Fill]:
        self._need_started()
        if any(r["kind"] == "cli" and not r["order"].status.terminal for r in self.recs.values()):
            await self._sync_cli()
        return [f for f in self.fills if since_ms is None or f.ts >= since_ms]

    async def check_permissions(self) -> PermissionReport:
        return PermissionReport(ok_read=True, can_trade=True, can_withdraw=False,
                                details=["SIMULATION: official Kraken CLI paper account (no key, no real account, no live path)", "protective stops are EMULATED, not venue orders: no guarantee in real conditions"])

    async def fee_schedule(self, symbols: list[str]) -> dict[str, tuple[float, float]]:
        return {s: (self.cfg.maker_fee, self.cfg.taker_fee) for s in symbols if s in self.inst}

    def _validate(self, order: Order, inst: Instrument) -> None:
        if inst.status not in ("online", "post_only"):
            raise OrderRejected(f"EOrder:Trading unavailable ({inst.status})")
        if order.qty <= 0 or abs(inst.floor_qty(order.qty) - order.qty) > max(inst.lot_step, 1e-12) * 1e-6:
            raise OrderRejected("EOrder:Invalid volume (precision)")
        if order.qty + 1e-12 < inst.min_qty:
            raise OrderRejected("EOrder:Order minimum not met")
        for px in (order.price, order.stop_price):
            if px is not None and inst.tick_size > 0 and abs(inst.round_price(px) - px) > inst.tick_size * 1e-6:
                raise OrderRejected("EOrder:Invalid price (precision)")
        ref = order.price or order.stop_price or (self.mark(order.symbol) or 0)
        if ref and order.qty * ref < inst.min_notional - 1e-9:
            raise OrderRejected("EOrder:Order minimum not met (cost)")
        if order.userref is None:
            raise OrderRejected("userref is mandatory (idempotency reference)")
        if order.type is OrderType.LIMIT and order.price is None:
            raise OrderRejected("EOrder:Invalid price")
        if order.post_only or order.reduce_only or order.leverage > 1.0:
            raise OrderRejected("post-only, reduce-only and leverage do not exist on the CLI paper account")

    def _by_userref(self, userref: int | None) -> str | None:
        return next((k for k, r in self.recs.items() if userref is not None and r["order"].userref == userref), None)

    async def place_order(self, order: Order, instrument: Instrument, validate_only: bool = False) -> Order:
        self._need_started()
        inst = self.inst[order.symbol]
        self._validate(order, inst)
        if order.type in (OrderType.TAKE_PROFIT, OrderType.TAKE_PROFIT_LIMIT, OrderType.STOP_LOSS_LIMIT):
            raise OrderRejected(f"{order.type.value} orders do not exist on the CLI paper account (market, limit and the EMULATED stop-loss only)")
        dup = self._by_userref(order.userref)
        if dup is not None and not validate_only:                        # the same reference is never executed twice
            o = self.recs[dup]["order"]
            order.exchange_id, order.status, order.filled_qty, order.avg_price, order.fee = o.exchange_id, o.status, o.filled_qty, o.avg_price, o.fee
            return order
        if order.type is OrderType.STOP_LOSS:
            return self._arm_ghost(order, inst, validate_only)
        if order.purpose == "entry" and self.blind_symbols():
            raise OrderRejected("an emulated stop is blind (no fresh price): new entries are blocked until every protective stop is watched again")
        if validate_only:
            return order
        seq_before = await self._cli_seq()                               # a READ: if it fails nothing was sent
        n = self._next_id()
        key = f"cli:{n}"
        o = copy.copy(order)
        o.created_ts = o.updated_ts = self.now_ms
        o.status = OrderStatus.SUBMITTING
        self.recs[key] = {"order": o, "kind": "cli", "state": "SENT", "seq_before": seq_before, "cli_order_id": None}
        self._save_rec(key)                                              # WRITE-AHEAD: on disk before the CLI is called
        argv = ["paper", order.side.value, order.symbol, fmt_num(order.qty), "--workspace", self.cfg.workspace, "-o", "json"]
        argv += ["--type", "limit", "--price", fmt_num(order.price)] if order.type is OrderType.LIMIT else []
        try:
            resp = await self.runner.call(argv)
        except OrderRejected as e:
            self._set_order(key, OrderStatus.REJECTED, str(e))
            raise
        except ExchangeTimeout:
            o.status = OrderStatus.UNKNOWN                               # outcome unknown: the engine resolves it with find_order(); nothing is resent here
            self._save_rec(key)
            raise
        act = str(resp.get("action", ""))
        o.exchange_id = resp.get("order_id")
        self.recs[key]["cli_order_id"] = o.exchange_id
        if act.endswith("filled"):
            px, vol, fee = float(resp["price"]), float(resp["volume"]), float(resp.get("fee", 0.0))
            self._record_fill(Fill(o.exchange_id, o.symbol, o.side, vol, px, fee, self.now_ms, "taker", str(resp["trade_id"])))
            o.filled_qty, o.avg_price, o.fee, o.status = vol, px, fee, OrderStatus.FILLED
            self.recs[key]["state"] = "DONE"
        elif act.endswith("placed"):
            o.status = OrderStatus.OPEN
            self.recs[key]["state"] = "SENT"
        else:
            self.recs[key]["state"] = "SENT"
            o.status = OrderStatus.UNKNOWN
            self._save_rec(key)
            raise ExchangeTimeout(f"unrecognised CLI paper answer {act!r}: outcome treated as UNKNOWN, resolved by query")
        self._save_rec(key)
        order.exchange_id, order.status, order.filled_qty, order.avg_price, order.fee = o.exchange_id, o.status, o.filled_qty, o.avg_price, o.fee
        order.created_ts = order.updated_ts = o.created_ts
        return order

    def _arm_ghost(self, order: Order, inst: Instrument, validate_only: bool) -> Order:
        q = self.quotes.get(order.symbol)
        fresh = q is not None and (self.now_ms - q[2]) / 1000.0 <= self.policy.max_quote_age_s
        ok, why = gs.validate_new_stop(order.side.value, order.stop_price or 0.0, q[0] if q and fresh else None, q[1] if q and fresh else None, inst.tick_size)
        if not ok:
            raise OrderRejected(f"emulated stop refused: {why}")
        if validate_only:
            return order
        n = self._next_id()
        stop_id = f"G-{n:06d}"
        g = gs.GhostStop(stop_id=stop_id, client_id=order.client_id, symbol=order.symbol, side=order.side.value, qty=order.qty, trigger=float(order.stop_price),
                         created_ts=self.now_ms, userref=order.userref, strategy_id=order.strategy_id, parent_id=order.parent_id, last_seen_ts=self.now_ms)
        o = copy.copy(order)
        o.exchange_id, o.status, o.created_ts, o.updated_ts = stop_id, OrderStatus.OPEN, self.now_ms, self.now_ms
        key = f"ghost:{stop_id}"
        self.recs[key] = {"order": o, "kind": "ghost", "state": "SENT", "seq_before": 0, "cli_order_id": None}
        self.ghosts[stop_id] = g
        self._save_rec(key)
        self._save_ghost(g)
        self._event("STOP_ARMED", stop_id=stop_id, symbol=order.symbol, trigger=g.trigger, qty=g.qty, bid=q[0] if q else None, ask=q[1] if q else None, userref=order.userref,
                    note=gs.HONESTY)
        order.exchange_id, order.status, order.created_ts, order.updated_ts = stop_id, OrderStatus.OPEN, self.now_ms, self.now_ms
        return order

    async def cancel_order(self, order: Order) -> bool:
        self._need_started()
        k = self._lookup(order)
        if k is None:
            return False
        r = self.recs[k]
        if r["order"].status.terminal:
            return False
        if r["kind"] == "ghost":
            g = self.ghosts[r["order"].exchange_id]
            if g.state != gs.ARMED:
                return False
            g.state = gs.CANCELED
            self._set_order(k, OrderStatus.CANCELED)
            self._save_ghost(g)
            self._event("STOP_CANCELED", stop_id=g.stop_id, symbol=g.symbol, reason="cancelled by the execution engine")
            return True
        try:
            await self.runner.call(["paper", "cancel", r["cli_order_id"], "--workspace", self.cfg.workspace, "-o", "json"])
        except OrderRejected:
            await self._sync_cli()                                       # it filled (or was cancelled) in the meantime: the ledger converges on the CLI's truth
            return False
        self._set_order(k, OrderStatus.CANCELED)
        return True

    async def cancel_all(self, symbol: str | None = None) -> int:
        n = 0
        for k, r in list(self.recs.items()):
            o = r["order"]
            if not o.status.terminal and (symbol is None or o.symbol == symbol) and await self.cancel_order(o):
                n += 1
        return n

    async def aclose(self) -> None:
        self.store.close()
