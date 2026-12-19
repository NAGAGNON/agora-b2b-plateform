"""The forward test: one `step()` per closed 4h bar, a simulated 300 EUR account, a SQLite journal of everything.

What it is NOT: it has no connection to the execution engine, the risk engine, the keys or any private endpoint.  Prices, candles and order books are
read from the public Kraken API; fills are simulated by walking the real order book.  Signals come from the same `backtest.horizon.signals` function
that produced the historical study, so the code that was studied is the code that runs.
"""
from __future__ import annotations

import json
import math
import sqlite3
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from ..backtest import horizon as hz
from .kraken_public import MarketData
from .spec import Spec

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS steps (bar_open INTEGER PRIMARY KEY, ran_at INTEGER NOT NULL, status TEXT NOT NULL, delay_s INTEGER, summary TEXT);
CREATE TABLE IF NOT EXISTS signals (id INTEGER PRIMARY KEY AUTOINCREMENT, bar_open INTEGER NOT NULL, sym TEXT NOT NULL, strength REAL, decision TEXT NOT NULL, reason TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS trades (id INTEGER PRIMARY KEY AUTOINCREMENT, sym TEXT NOT NULL, signal_bar INTEGER NOT NULL, entry_ts INTEGER NOT NULL, qty REAL NOT NULL,
  entry_ref REAL NOT NULL, entry_price REAL NOT NULL, entry_spread REAL, entry_slip REAL, entry_fee REAL NOT NULL, entry_cost REAL NOT NULL,
  exit_ts INTEGER, exit_ref REAL, exit_price REAL, exit_slip REAL, exit_fee REAL, exit_proceeds REAL, pnl_net REAL, ret_net REAL, hold_bars INTEGER,
  exit_reason TEXT, status TEXT NOT NULL, reason_entry TEXT);
CREATE TABLE IF NOT EXISTS equity (bar_open INTEGER PRIMARY KEY, ts INTEGER NOT NULL, cash REAL, positions_value REAL, equity REAL, exposure REAL, peak REAL, drawdown REAL, open_positions INTEGER);
CREATE TABLE IF NOT EXISTS prices (bar_open INTEGER NOT NULL, sym TEXT NOT NULL, close REAL NOT NULL, PRIMARY KEY (bar_open, sym));
CREATE TABLE IF NOT EXISTS quality (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, bar_open INTEGER, sym TEXT, kind TEXT NOT NULL, detail TEXT);
CREATE TABLE IF NOT EXISTS errors (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, bar_open INTEGER, sym TEXT, kind TEXT NOT NULL, detail TEXT);
CREATE TABLE IF NOT EXISTS regimes (day TEXT PRIMARY KEY, label TEXT NOT NULL, changed INTEGER NOT NULL);
"""


class SpecChanged(RuntimeError):
    """The frozen specification no longer matches the one recorded when the test started."""


def _walk(levels: list[tuple[float, float]], qty: float) -> tuple[float, float] | None:
    """(average price, quantity filled) walking the book for `qty`; None if the visible book cannot fill it."""
    left, cost = qty, 0.0
    for p, v in levels:
        take = min(left, v)
        cost += take * p
        left -= take
        if left <= 1e-12:
            return cost / qty, qty
    return None


@dataclass
class StepResult:
    status: str
    bar_open: int
    entries: int = 0
    exits: int = 0
    signals: int = 0
    notes: list[str] = field(default_factory=list)


class ForwardTest:
    def __init__(self, db_path: Path, spec: Spec, market: MarketData):
        self.spec, self.market = spec, market
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(db_path, timeout=30)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)

    # ------------------------------------------------------------------ meta
    def _get(self, k: str, default: str | None = None) -> str | None:
        r = self.db.execute("SELECT v FROM meta WHERE k=?", (k,)).fetchone()
        return r["v"] if r else default

    def _set(self, k: str, v: str) -> None:
        self.db.execute("INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", (k, v))

    @property
    def started(self) -> bool:
        return self._get("spec_digest") is not None

    def verify_spec(self) -> None:
        rec = self._get("spec_digest")
        if rec is None:
            raise RuntimeError("the forward test has not been initialised")
        if rec != self.spec.digest:
            raise SpecChanged(f"the frozen specification changed (recorded {rec[:12]}, file {self.spec.digest[:12]}): the run is stopped, nothing was executed")

    def init(self, now: float | None = None) -> dict[str, Any]:
        """Start the clock: resolve the Kraken pairs once, record the spec digest, the start and the end date.  Cannot be run twice."""
        if self.started:
            raise RuntimeError("already initialised; the specification and the pair map are frozen")
        now = int(now if now is not None else time.time())
        pairs = self.market.asset_pairs()
        want = {b: f"{'XBT' if b == 'BTC' else b}/{self.spec['quote']}" for b in self.spec["universe_bases"]}
        by_ws = {p.get("wsname"): (k, p) for k, p in pairs.items() if p.get("status", "online") == "online"}
        universe, excluded = {}, {}
        for base, ws in want.items():
            hit = by_ws.get(ws)
            if not hit:
                excluded[base] = "no online EUR pair on Kraken"
                continue
            k, p = hit
            universe[f"{base}/{self.spec['quote']}"] = {"pair": p["altname"], "key": k, "lot_decimals": int(p["lot_decimals"]), "ordermin": float(p.get("ordermin") or 0), "costmin": float(p.get("costmin") or 0)}
        if len(universe) < 10:
            raise RuntimeError(f"only {len(universe)} pairs resolved on Kraken; refusing to start")
        self._set("spec_digest", self.spec.digest)
        self._set("spec_id", self.spec.id)
        self._set("spec_json", json.dumps(self.spec.raw, sort_keys=True, ensure_ascii=False))
        self._set("started_at", str(now))
        self._set("ends_at", str(now + int(self.spec["duration_days"]) * 86400))
        self._set("universe", json.dumps(universe, sort_keys=True))
        self._set("excluded", json.dumps(excluded, sort_keys=True))
        self._set("cash", repr(float(self.spec["capital_eur"])))
        self._set("peak", repr(float(self.spec["capital_eur"])))
        self.db.commit()
        return {"universe": len(universe), "excluded": excluded, "ends_at": now + int(self.spec["duration_days"]) * 86400}

    @property
    def universe(self) -> dict[str, dict[str, Any]]:
        return json.loads(self._get("universe", "{}") or "{}")

    # ------------------------------------------------------------------ journal helpers
    def _quality(self, ts: int, bar: int | None, sym: str | None, kind: str, detail: str = "") -> None:
        self.db.execute("INSERT INTO quality(ts,bar_open,sym,kind,detail) VALUES(?,?,?,?,?)", (ts, bar, sym, kind, detail))

    def _error(self, ts: int, bar: int | None, sym: str | None, kind: str, detail: str = "") -> None:
        self.db.execute("INSERT INTO errors(ts,bar_open,sym,kind,detail) VALUES(?,?,?,?,?)", (ts, bar, sym, kind, detail))

    def _signal(self, bar: int, sym: str, strength: float | None, decision: str, reason: str, detail: dict[str, Any] | None = None) -> None:
        self.db.execute("INSERT INTO signals(bar_open,sym,strength,decision,reason,detail) VALUES(?,?,?,?,?,?)", (bar, sym, strength, decision, reason, json.dumps(detail or {}, sort_keys=True)))

    # ------------------------------------------------------------------ data
    def _bars(self, sym: str, info: dict[str, Any], last_open: int, now: int) -> tuple[hz.Asset | None, str | None]:
        """Closed 4h bars of one symbol on a gap-free grid ending at the last closed bar, or (None, reason).  A bar with no trade is flat, as in the study."""
        bs = self.spec.bar_s
        try:
            rows = self.market.ohlc(info["pair"], bs // 60)
        except Exception as e:                                                                  # noqa: BLE001 - recorded, the symbol is skipped
            return None, f"ohlc_error: {e}"
        rows = [r for r in rows if r[0] <= last_open]                                           # drops the bar still in progress
        if len(rows) < self.spec.breakout_bars + 2:
            return None, f"history_too_short ({len(rows)} bars)"
        df = pd.DataFrame(rows, columns=["t", "open", "high", "low", "close", "volume"])
        df.index = pd.to_datetime(df["t"], unit="s", utc=True)
        lag = int((last_open - rows[-1][0]) // bs)
        if lag > int(self.spec["execution"]["max_missing_recent_bars"]):
            return None, f"stale: last closed bar is {lag} bars old"
        a = hz.make_asset(sym, "4h", df)
        if lag:                                                                                  # up to 2 recent bars with no trade: flat at the last close
            idx = pd.date_range(a.idx[-1] + pd.Timedelta(seconds=bs), periods=lag, freq=pd.Timedelta(seconds=bs))
            c = a.c[-1]
            a = hz.Asset(sym, "4h", a.idx.append(idx), np.r_[a.o, np.full(lag, c)], np.r_[a.h, np.full(lag, c)], np.r_[a.l, np.full(lag, c)], np.r_[a.c, np.full(lag, c)], a.filled + lag)
        recent = a.filled / max(a.n, 1)
        if recent > 0.05:
            return None, f"too_many_missing_bars ({recent:.1%})"
        return a, None

    # ------------------------------------------------------------------ the step
    def step(self, now: float | None = None) -> StepResult:
        self.verify_spec()
        now = int(now if now is not None else time.time())
        bs = self.spec.bar_s
        last_open = (now // bs) * bs - bs                                                       # open time of the last CLOSED bar
        if now > int(self._get("ends_at") or 0):
            return StepResult("finished", last_open, notes=["the 6 months are over: run `uqai forward final`"])
        if self.db.execute("SELECT 1 FROM steps WHERE bar_open=?", (last_open,)).fetchone():
            return StepResult("already_done", last_open)
        delay = now - (last_open + bs)
        late = delay > int(self.spec["execution"]["max_step_delay_minutes"]) * 60
        res = StepResult("late" if late else "ok", last_open)
        if late:
            self._error(now, last_open, None, "step_late", f"{delay // 60} min after the bar closed: new entries for this bar are skipped, exits are still made")
        uni = self.universe
        tick: dict[str, dict[str, float]] = {}
        try:
            tick = self.market.tickers([v["pair"] for v in uni.values()])
        except Exception as e:                                                                  # noqa: BLE001
            self._error(now, last_open, None, "ticker_error", str(e))
        key_of = {v["key"]: s for s, v in uni.items()} | {v["pair"]: s for s, v in uni.items()}
        tick_by_sym = {key_of[k]: t for k, t in tick.items() if k in key_of}

        assets: dict[str, hz.Asset] = {}
        for sym, info in uni.items():
            a, why = self._bars(sym, info, last_open, now)
            if a is None:
                self._quality(now, last_open, sym, "no_data", why or "")
                continue
            t = tick_by_sym.get(sym)
            if t and abs(a.c[-1] / t["last"] - 1) > float(self.spec["execution"]["max_price_gap_vs_ticker"]):
                self._quality(now, last_open, sym, "price_mismatch", f"bar close {a.c[-1]} vs ticker {t['last']}")
                continue
            assets[sym] = a
            self.db.execute("INSERT OR REPLACE INTO prices(bar_open,sym,close) VALUES(?,?,?)", (last_open, sym, float(a.c[-1])))

        # 1) exits first (a position closes even if the signal data of its symbol is bad, as long as its book can be read)
        for tr in self.db.execute("SELECT * FROM trades WHERE status='open'").fetchall():
            held = (last_open - tr["signal_bar"]) // bs
            if held >= self.spec.hold_bars:
                if self._exit(tr, last_open, now, held):
                    res.exits += 1

        # 2) signals
        cands: list[tuple[float, str, float]] = []
        for sym, a in assets.items():
            entry, _ = hz.signals("breakout", {"N": float(self.spec["breakout_days"])}, a, hz.Ind(a), None)
            if bool(entry[-1]):
                hh = float(pd.Series(a.h).rolling(self.spec.breakout_bars).max().shift(1).iloc[-1])
                cands.append((float(a.c[-1] / hh - 1), sym, float(a.c[-1])))
        res.signals = len(cands)
        cands.sort(reverse=True)
        for strength, sym, ref in cands:
            if late:
                self._signal(last_open, sym, strength, "skipped", "missed_stale_step", {"delay_s": delay})
                continue
            ok, reason, detail = self._enter(sym, strength, last_open, now)
            self._signal(last_open, sym, strength, "entered" if ok else "rejected", reason, detail)
            res.entries += int(ok)

        # 3) mark, record equity, regime
        eq = self._mark(last_open, now, assets)
        self._regime(now)
        self.db.execute("INSERT INTO steps(bar_open,ran_at,status,delay_s,summary) VALUES(?,?,?,?,?)",
                        (last_open, now, res.status, delay, json.dumps({"assets_ok": len(assets), "assets": len(uni), "signals": res.signals, "entries": res.entries, "exits": res.exits, "equity": eq}, sort_keys=True)))
        self.db.commit()
        return res

    # ------------------------------------------------------------------ simulated fills
    def _equity_now(self) -> tuple[float, float]:
        cash = float(self._get("cash") or 0)
        val = 0.0
        for tr in self.db.execute("SELECT sym, qty FROM trades WHERE status='open'").fetchall():
            r = self.db.execute("SELECT close FROM prices WHERE sym=? ORDER BY bar_open DESC LIMIT 1", (tr["sym"],)).fetchone()
            val += tr["qty"] * (r["close"] if r else 0.0)
        return cash, cash + val

    def _enter(self, sym: str, strength: float, bar: int, now: int) -> tuple[bool, str, dict[str, Any]]:
        sp, info = self.spec, self.universe[sym]
        if self.db.execute("SELECT 1 FROM trades WHERE sym=? AND status='open'", (sym,)).fetchone():
            return False, "already_in_position", {}
        n_open = self.db.execute("SELECT COUNT(*) c FROM trades WHERE status='open'").fetchone()["c"]
        cash, equity = self._equity_now()
        slot = float(sp["slot_fraction"]) * equity
        if n_open >= int(sp["max_positions"]):
            return False, "rejected_max_positions", {"open": n_open}
        invested = equity - cash
        if (invested + slot) / equity > float(sp["max_exposure"]) + 1e-9:
            return False, "rejected_exposure_cap", {"exposure_after": (invested + slot) / equity}
        try:
            book = self.market.depth(info["pair"], int(sp["execution"]["depth_levels"]))
        except Exception as e:                                                                  # noqa: BLE001
            self._error(now, bar, sym, "depth_error", str(e))
            return False, "rejected_book_unavailable", {"error": str(e)}
        if not book["asks"] or not book["bids"]:
            return False, "rejected_empty_book", {}
        ask0, bid0 = book["asks"][0][0], book["bids"][0][0]
        spread = (ask0 - bid0) / ((ask0 + bid0) / 2)
        if spread > float(sp["execution"]["max_spread"]):
            return False, "rejected_spread", {"spread": spread}
        fee = float(sp["fees"]["taker"])
        step = 10 ** -info["lot_decimals"]
        qty = math.floor(slot / (ask0 * (1 + fee)) / step) * step
        if qty < info["ordermin"] or qty * ask0 < info["costmin"]:
            return False, "rejected_below_min_order", {"qty": qty, "ordermin": info["ordermin"], "costmin": info["costmin"]}
        fill = _walk(book["asks"], qty)
        if fill is None:
            return False, "rejected_depth_insufficient", {"qty": qty}
        avg, _ = fill
        cost = avg * qty
        fee_eur = cost * fee
        if cost + fee_eur > cash + 1e-9:
            return False, "rejected_cash", {"need": cost + fee_eur, "cash": cash}
        self._set("cash", repr(cash - cost - fee_eur))
        self.db.execute("INSERT INTO trades(sym,signal_bar,entry_ts,qty,entry_ref,entry_price,entry_spread,entry_slip,entry_fee,entry_cost,status,reason_entry) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                        (sym, bar, now, qty, ask0, avg, spread, avg / ask0 - 1, fee_eur, cost, "open", f"close above the 20-day high, strength {strength:.4f}"))
        return True, "entered", {"qty": qty, "avg": avg, "ask": ask0, "spread": spread, "slippage": avg / ask0 - 1, "fee_eur": fee_eur}

    def _exit(self, tr: sqlite3.Row, bar: int, now: int, held: int) -> bool:
        info, fee = self.universe[tr["sym"]], float(self.spec["fees"]["taker"])
        try:
            book = self.market.depth(info["pair"], int(self.spec["execution"]["depth_levels"]))
        except Exception as e:                                                                  # noqa: BLE001
            self._error(now, bar, tr["sym"], "exit_depth_error", str(e))
            return False
        fill = _walk(book["bids"], tr["qty"]) if book["bids"] else None
        if fill is None:
            self._error(now, bar, tr["sym"], "exit_depth_insufficient", f"cannot sell {tr['qty']} on the visible book; retried at the next bar")
            return False
        avg, _ = fill
        ref = book["bids"][0][0]
        proceeds = avg * tr["qty"]
        fee_eur = proceeds * fee
        pnl = proceeds - fee_eur - tr["entry_cost"] - tr["entry_fee"]
        ret = pnl / (tr["entry_cost"] + tr["entry_fee"])
        self.db.execute("UPDATE trades SET exit_ts=?,exit_ref=?,exit_price=?,exit_slip=?,exit_fee=?,exit_proceeds=?,pnl_net=?,ret_net=?,hold_bars=?,exit_reason=?,status='closed' WHERE id=?",
                        (now, ref, avg, 1 - avg / ref, fee_eur, proceeds, pnl, ret, held, "time_exit_5d" + ("_delayed" if held > self.spec.hold_bars else ""), tr["id"]))
        self._set("cash", repr(float(self._get("cash") or 0) + proceeds - fee_eur))
        return True

    # ------------------------------------------------------------------ marks
    def _mark(self, bar: int, now: int, assets: dict[str, hz.Asset]) -> float:
        cash, equity = self._equity_now()
        pos = equity - cash
        peak = max(float(self._get("peak") or equity), equity)
        self._set("peak", repr(peak))
        n_open = self.db.execute("SELECT COUNT(*) c FROM trades WHERE status='open'").fetchone()["c"]
        self.db.execute("INSERT OR REPLACE INTO equity(bar_open,ts,cash,positions_value,equity,exposure,peak,drawdown,open_positions) VALUES(?,?,?,?,?,?,?,?,?)",
                        (bar, now, cash, pos, equity, pos / equity if equity else 0.0, peak, equity / peak - 1, n_open))
        return equity

    def _regime(self, now: int) -> None:
        day = time.strftime("%Y-%m-%d", time.gmtime(now))
        if self.db.execute("SELECT 1 FROM regimes WHERE day=?", (day,)).fetchone():
            return
        try:
            info = self.universe.get("BTC/EUR")
            rows = self.market.ohlc(info["pair"], 1440)
            rows = [r for r in rows if r[0] < (now // 86400) * 86400]
            c = pd.Series([r[4] for r in rows], index=pd.to_datetime([r[0] for r in rows], unit="s", utc=True))
            days = c.index.append(pd.DatetimeIndex([pd.Timestamp(day, tz="UTC")]))
            label = str(hz.btc_regimes(c, days).iloc[-1])
        except Exception as e:                                                                  # noqa: BLE001
            self._error(now, None, "BTC/EUR", "regime_error", str(e))
            return
        prev = self.db.execute("SELECT label FROM regimes ORDER BY day DESC LIMIT 1").fetchone()
        self.db.execute("INSERT INTO regimes(day,label,changed) VALUES(?,?,?)", (day, label, int(prev is not None and prev["label"] != label)))
