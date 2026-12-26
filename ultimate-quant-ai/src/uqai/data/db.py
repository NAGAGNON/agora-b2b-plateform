"""SQLite persistence (WAL). One file holds candles, the trading journal, orders, trades, registry and audit trail.

Why SQLite and not PostgreSQL for V1: a single-user bot on one machine gains nothing from a database server, and a
server is one more thing that can be down at 3 am. Everything goes through this class, so moving to PostgreSQL /
TimescaleDB later only means re-implementing `Database` (documented in docs/ARCHITECTURE.md).
"""
from __future__ import annotations

import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Iterable

import pandas as pd

from ..timeframes import index_ms, make_frame

SCHEMA = """
PRAGMA journal_mode=WAL;
PRAGMA synchronous=FULL;
CREATE TABLE IF NOT EXISTS candles(exchange TEXT, symbol TEXT, tf TEXT, ts INTEGER, o REAL, h REAL, l REAL, c REAL, v REAL,
    PRIMARY KEY(exchange, symbol, tf, ts)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS counters(name TEXT PRIMARY KEY, value INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS decisions(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, symbol TEXT, action TEXT NOT NULL, strategy TEXT,
    score REAL, p_est REAL, expectancy_r REAL, cost_r REAL, mode TEXT, adaptive_mode TEXT, risk_mode TEXT, regime TEXT, justification TEXT,
    invalidation TEXT, rejects TEXT, inputs TEXT, order_ids TEXT, exploratory INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_dec_ts ON decisions(ts);
CREATE TABLE IF NOT EXISTS learning_events(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, kind TEXT NOT NULL, subject TEXT, severity TEXT, detail TEXT);
CREATE INDEX IF NOT EXISTS ix_learning_events_ts ON learning_events(ts);
CREATE TABLE IF NOT EXISTS shadow_outcomes(id INTEGER PRIMARY KEY AUTOINCREMENT, signal_id INTEGER, ts INTEGER NOT NULL, bucket INTEGER, strategy TEXT, symbol TEXT,
    direction INTEGER, tf TEXT, regime TEXT, entry REAL, stop REAL, target REAL, horizon_bars INTEGER, cost_frac REAL, limit_entry INTEGER DEFAULT 0,
    taken INTEGER DEFAULT 0, category TEXT, reason TEXT, resolved INTEGER DEFAULT 0, filled INTEGER, r_net REAL, exit_reason TEXT, bars INTEGER, resolved_ts INTEGER,
    UNIQUE(strategy, symbol, direction, tf, bucket));
CREATE INDEX IF NOT EXISTS ix_shadow_open ON shadow_outcomes(resolved, symbol);
CREATE TABLE IF NOT EXISTS signals(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, strategy TEXT, symbol TEXT, direction INTEGER, tf TEXT,
    entry REAL, stop REAL, targets TEXT, confidence REAL, brain TEXT, features TEXT, regime TEXT, outcome_r REAL, meta TEXT);
CREATE INDEX IF NOT EXISTS ix_sig_ts ON signals(ts);
CREATE TABLE IF NOT EXISTS orders(client_id TEXT PRIMARY KEY, userref INTEGER UNIQUE, symbol TEXT, side TEXT, type TEXT, qty REAL, price REAL,
    stop_price REAL, status TEXT, exchange_id TEXT, filled_qty REAL, avg_price REAL, fee REAL, created_ts INTEGER, updated_ts INTEGER, strategy TEXT,
    purpose TEXT, parent_id TEXT, attached_stop REAL, error TEXT, mode TEXT, reduce_only INTEGER DEFAULT 0, post_only INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_ord_status ON orders(status);
CREATE TABLE IF NOT EXISTS fills(trade_id TEXT PRIMARY KEY, order_id TEXT, symbol TEXT, side TEXT, qty REAL, price REAL, fee REAL, ts INTEGER, liquidity TEXT);
CREATE TABLE IF NOT EXISTS trades(id INTEGER PRIMARY KEY AUTOINCREMENT, symbol TEXT, strategy TEXT, side TEXT, entry_ts INTEGER, exit_ts INTEGER,
    entry_px REAL, exit_px REAL, qty REAL, pnl REAL, fees REAL, r_mult REAL, risk_amt REAL, regime TEXT, mode TEXT, exploratory INTEGER DEFAULT 0,
    mae REAL, mfe REAL, exit_reason TEXT, signal_ts INTEGER, tf TEXT, meta TEXT);
CREATE INDEX IF NOT EXISTS ix_tr_exit ON trades(exit_ts);
CREATE TABLE IF NOT EXISTS mode_changes(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, kind TEXT, old TEXT, new TEXT, reason TEXT, metrics TEXT);
CREATE TABLE IF NOT EXISTS risk_events(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, level TEXT, kind TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS news(id TEXT PRIMARY KEY, source TEXT, published_ts INTEGER, fetched_ts INTEGER, title TEXT, category TEXT, assets TEXT,
    reliability REAL, impact REAL, summary TEXT, url TEXT);
CREATE TABLE IF NOT EXISTS registry(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, name TEXT, version INTEGER, status TEXT, payload TEXT, metrics TEXT,
    created_ts INTEGER, parent INTEGER, note TEXT);
CREATE INDEX IF NOT EXISTS ix_reg ON registry(kind, name, status);
CREATE TABLE IF NOT EXISTS hypotheses(id INTEGER PRIMARY KEY AUTOINCREMENT, created_ts INTEGER, source TEXT, strategy TEXT, statement TEXT, change TEXT,
    status TEXT, result TEXT, updated_ts INTEGER);
CREATE TABLE IF NOT EXISTS errors_log(id INTEGER PRIMARY KEY AUTOINCREMENT, trade_id INTEGER, ts INTEGER, kind TEXT, strategy TEXT, regime TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS hypothesis_ledger(fingerprint TEXT PRIMARY KEY, strategy TEXT, change TEXT, kind TEXT, last_hid INTEGER, status TEXT, first_ts INTEGER,
    last_proposed_ts INTEGER, n_proposed INTEGER DEFAULT 0, n_tests INTEGER DEFAULT 0, n_inconclusive INTEGER DEFAULT 0, last_tested_ts INTEGER,
    next_test_ts INTEGER DEFAULT 0, closed_ts INTEGER, retest_after_ts INTEGER, trades_at_close INTEGER, note TEXT);
CREATE INDEX IF NOT EXISTS ix_ledger_hid ON hypothesis_ledger(last_hid);
CREATE TABLE IF NOT EXISTS hypothesis_tests(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, fingerprint TEXT, hid INTEGER, phase TEXT, verdict TEXT, alpha REAL, family INTEGER);
CREATE INDEX IF NOT EXISTS ix_hyp_tests_ts ON hypothesis_tests(ts);
CREATE TABLE IF NOT EXISTS arena_calls(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, symbol TEXT, brain TEXT, direction INTEGER, strength REAL,
    regime TEXT, tf TEXT, horizon_bars INTEGER, entry_px REAL, stop_px REAL, target_px REAL, cost_frac REAL, limit_entry INTEGER DEFAULT 0,
    r_net REAL, reason TEXT, resolved INTEGER DEFAULT 0, UNIQUE(symbol, brain, ts, tf));
CREATE INDEX IF NOT EXISTS ix_arena ON arena_calls(resolved, ts);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, actor TEXT, action TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS flow_log(ts INTEGER, symbol TEXT, obi5 REAL, ofi REAL, cvd_slope REAL, buy_ratio REAL, spread_pct REAL, depth05 REAL,
    PRIMARY KEY(symbol, ts)) WITHOUT ROWID;
"""


class Database:
    def __init__(self, path: str | Path = ":memory:"):
        self.path = str(path)
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.conn = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None)
        self.conn.row_factory = sqlite3.Row
        with self._lock:
            self.conn.executescript(SCHEMA)

    # ------------------------------------------------------------------ primitives
    def execute(self, sql: str, params: Iterable[Any] = ()) -> int:
        with self._lock:
            cur = self.conn.execute(sql, tuple(params))
            return cur.lastrowid or 0

    def executemany(self, sql: str, rows: Iterable[Iterable[Any]]) -> None:
        with self._lock:
            self.conn.execute("BEGIN")
            try:
                self.conn.executemany(sql, [tuple(r) for r in rows])
                self.conn.execute("COMMIT")
            except Exception:
                self.conn.execute("ROLLBACK")
                raise

    def query(self, sql: str, params: Iterable[Any] = ()) -> list[dict[str, Any]]:
        with self._lock:
            return [dict(r) for r in self.conn.execute(sql, tuple(params)).fetchall()]

    def one(self, sql: str, params: Iterable[Any] = ()) -> dict[str, Any] | None:
        r = self.query(sql, params)
        return r[0] if r else None

    # ------------------------------------------------------------------ kv / counters
    def kv_set(self, key: str, value: Any) -> None:
        self.execute("INSERT INTO kv(k,v,ts) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, ts=excluded.ts",
                     (key, json.dumps(value, default=str), int(time.time() * 1000)))

    def kv_get(self, key: str, default: Any = None) -> Any:
        r = self.one("SELECT v FROM kv WHERE k=?", (key,))
        return json.loads(r["v"]) if r else default

    def next_counter(self, name: str, start: int = 1) -> int:
        """Atomic monotonically increasing counter (used for exchange `userref`, which must fit an int32)."""
        with self._lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                r = self.conn.execute("SELECT value FROM counters WHERE name=?", (name,)).fetchone()
                v = (r["value"] + 1) if r else start
                self.conn.execute("INSERT INTO counters(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value", (name, v))
                self.conn.execute("COMMIT")
                return v
            except Exception:
                self.conn.execute("ROLLBACK")
                raise

    def audit(self, actor: str, action: str, detail: Any = None) -> None:
        self.execute("INSERT INTO audit(ts,actor,action,detail) VALUES(?,?,?,?)", (int(time.time() * 1000), actor, action, json.dumps(detail, default=str)))

    # ------------------------------------------------------------------ ops
    def backup(self, dest: str | Path) -> Path:
        dest = Path(dest)
        dest.parent.mkdir(parents=True, exist_ok=True)
        with self._lock:
            out = sqlite3.connect(str(dest))
            try:
                self.conn.backup(out)
            finally:
                out.close()
        return dest

    def integrity_ok(self) -> bool:
        return self.query("PRAGMA integrity_check")[0]["integrity_check"] == "ok"

    def close(self) -> None:
        with self._lock:
            self.conn.close()


class CandleStore:
    def __init__(self, db: Database):
        self.db = db

    def save(self, exchange: str, symbol: str, tf: str, df: pd.DataFrame) -> int:
        if df.empty:
            return 0
        ts = index_ms(df.index)
        rows = [(exchange, symbol, tf, int(t), float(o), float(h), float(l), float(c), float(v))
                for t, o, h, l, c, v in zip(ts, df["open"], df["high"], df["low"], df["close"], df["volume"])]
        self.db.executemany("INSERT OR REPLACE INTO candles(exchange,symbol,tf,ts,o,h,l,c,v) VALUES(?,?,?,?,?,?,?,?,?)", rows)
        return len(rows)

    def load(self, exchange: str, symbol: str, tf: str, start_ms: int | None = None, end_ms: int | None = None) -> pd.DataFrame:
        q = "SELECT ts,o,h,l,c,v FROM candles WHERE exchange=? AND symbol=? AND tf=?"
        p: list[Any] = [exchange, symbol, tf]
        if start_ms is not None:
            q += " AND ts>=?"
            p.append(start_ms)
        if end_ms is not None:
            q += " AND ts<?"
            p.append(end_ms)
        q += " ORDER BY ts"
        return make_frame([tuple(r.values()) for r in self.db.query(q, p)])

    def latest_ts(self, exchange: str, symbol: str, tf: str) -> int | None:
        r = self.db.one("SELECT MAX(ts) m FROM candles WHERE exchange=? AND symbol=? AND tf=?", (exchange, symbol, tf))
        return r["m"] if r and r["m"] is not None else None
