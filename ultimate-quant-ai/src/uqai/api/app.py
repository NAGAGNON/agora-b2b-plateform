"""Supervision API + dashboard host. A SEPARATE process from the trading loop.

It reads what the bot publishes into the shared SQLite database (status, view, alerts, candles, equity) and the tables the bot writes (decisions, trades,
orders, ...). It writes only: control flags (pause/resume), the kill-switch file, the live-authorisation records and backtest jobs. It never holds an
exchange key and never talks to an exchange. Because the kill switch is a file the engine checks on every cycle, the emergency stop keeps working even if
the bot process is hung (and `flatten` is carried out by the bot as soon as its loop turns again).

Every route except /healthz and the static page needs `Authorization: Bearer <token>`. Failed attempts are rate-limited per client.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import sys
import time
from dataclasses import asdict
from pathlib import Path
from typing import Any, Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field

from ..config import Config
from ..data.db import Database
from ..ops.paths import paths
from ..risk.killswitch import POLICIES, KillSwitch
from ..security import ApiAuth, LiveAuthorization, install_log_redaction
from ..types import Mode

STATIC = Path(__file__).parent / "static"
NAME_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
HEADERS = {
    "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; "
                               "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store",
}


class KillBody(BaseModel):
    reason: str = Field(min_length=3, max_length=300)
    policy: Literal["block_only", "cancel_entries", "flatten"] = "block_only"


class ResetBody(BaseModel):
    note: str = Field(min_length=5, max_length=300)
    confirm: Literal["RESET"]


class LiveRequestBody(BaseModel):
    mode: Literal["LIVE_SPOT"] = "LIVE_SPOT"          # LIVE_DERIVATIVES is not offered: no derivatives venue adapter exists in this version


class LiveConfirmBody(BaseModel):
    typed: str = Field(min_length=10, max_length=200)


MIN_BACKTEST_DAYS = 14        # the indicators need ~9 days of 1h candles before the first decision


class BacktestBody(BaseModel):
    days: int = Field(default=60, ge=MIN_BACKTEST_DAYS, le=365)
    maker_fee: float = Field(default=0.0025, ge=0.0, le=0.01)
    taker_fee: float = Field(default=0.0040, ge=0.0, le=0.01)
    symbols: list[str] = Field(default_factory=list, max_length=10)


def _now() -> int:
    return int(time.time() * 1000)


def create_app(cfg: Config, cfg_path: str | None = None, db: Database | None = None) -> FastAPI:
    install_log_redaction()
    p = paths(cfg)
    p.root.mkdir(parents=True, exist_ok=True)
    db = db or Database(p.db)
    kill = KillSwitch(p.kill, db)
    auth = ApiAuth(p.token)
    live = LiveAuthorization(db, cfg.live)
    app = FastAPI(title="ULTIMATE QUANT AI - supervision", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.db, app.state.kill, app.state.auth, app.state.live, app.state.cfg = db, kill, auth, live, cfg
    bt_dir = p.root / "backtests"

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        resp = await call_next(request)
        for k, v in HEADERS.items():
            resp.headers.setdefault(k, v)
        return resp

    def who(request: Request) -> str:
        return request.client.host if request.client else "?"

    async def need_auth(request: Request) -> str:
        h = request.headers.get("authorization", "")
        tok = h[7:].strip() if h.lower().startswith("bearer ") else None
        ok, why = auth.verify(tok, who(request))
        if not ok:
            raise HTTPException(429 if "too many" in why else 401, why, headers={"WWW-Authenticate": "Bearer"})
        return who(request)

    A = Depends(need_auth)

    def audit(actor: str, action: str, detail: dict[str, Any]) -> None:
        db.audit(f"api:{actor}", action, detail)

    # ------------------------------------------------------------------ helpers over the published state
    def heartbeat() -> dict[str, Any]:
        hb = db.kv_get("runtime.heartbeat") or {}
        age = (_now() - hb["ts"]) / 1000 if hb.get("ts") else None
        limit = max(3 * cfg.runtime.cycle_s, 180.0)
        return {"alive": bool(age is not None and age < limit), "age_s": age, "cycles": hb.get("cycles", 0), "mode": hb.get("mode")}

    def kill_state() -> dict[str, Any] | None:
        s = kill.state()                                       # read from the flag file itself, not from what the bot last reported
        return None if s is None else {"reason": s.reason, "actor": s.actor, "policy": s.policy, "ts": s.ts, "corrupt": s.corrupt}

    def status_doc() -> dict[str, Any]:
        st = db.kv_get("runtime.status") or {}
        st["bot"] = heartbeat()
        st["kill_switch"] = kill_state()
        st["live"] = live.status()
        st["entries_paused"] = bool(db.kv_get("control.entries_paused", False))
        st["config_live"] = {"spot_enabled": cfg.live.spot_enabled, "derivatives_enabled": cfg.live.derivatives_enabled}
        return st

    # ------------------------------------------------------------------ public
    @app.get("/healthz")
    async def healthz():
        hb = heartbeat()
        return JSONResponse({"ok": hb["alive"], "bot": hb, "kill_switch_active": kill.active}, status_code=200 if hb["alive"] else 503)

    @app.get("/")
    async def index():
        return FileResponse(STATIC / "index.html", media_type="text/html")

    # ------------------------------------------------------------------ read
    @app.get("/api/status")
    async def status(_: str = A):
        return status_doc()

    @app.get("/api/view")
    async def view(_: str = A):
        return db.kv_get("runtime.view") or {}

    @app.get("/api/alerts")
    async def alerts(_: str = A):
        return db.kv_get("runtime.alerts") or []

    @app.get("/api/equity")
    async def equity(_: str = A):
        return db.kv_get("runtime.equity") or []

    @app.get("/api/candles")
    async def candles(symbol: str = Query(max_length=20, pattern=r"^[A-Z0-9]{2,10}/[A-Z]{2,5}$"), tf: Literal["15m", "1h"] = "15m", _: str = A):
        return (db.kv_get(f"candles:{symbol}") or {}).get(tf, [])

    @app.get("/api/decisions")
    async def decisions(limit: int = Query(100, ge=1, le=500), symbol: str | None = Query(None, max_length=20), action: str | None = Query(None, max_length=12), _: str = A):
        q, a = "SELECT * FROM decisions WHERE 1=1", []
        if symbol:
            q, a = q + " AND symbol=?", a + [symbol]
        if action:
            q, a = q + " AND action=?", a + [action.upper()]
        rows = db.query(q + " ORDER BY id DESC LIMIT ?", a + [limit])
        for r in rows:
            for k in ("rejects", "inputs", "order_ids"):
                try:
                    r[k] = json.loads(r[k]) if r.get(k) else None
                except ValueError:
                    pass
        return rows

    @app.get("/api/trades")
    async def trades(limit: int = Query(100, ge=1, le=500), _: str = A):
        return db.query("SELECT * FROM trades ORDER BY id DESC LIMIT ?", [limit])

    @app.get("/api/performance")
    async def performance(_: str = A):
        rows = db.query("SELECT symbol, strategy, pnl, fees, r_mult, regime, mode, exit_ts FROM trades")
        def agg(key: str) -> dict[str, Any]:
            out: dict[str, dict[str, float]] = {}
            for r in rows:
                o = out.setdefault(str(r[key]), {"trades": 0, "pnl": 0.0, "fees": 0.0, "wins": 0, "sum_r": 0.0})
                o["trades"] += 1; o["pnl"] += r["pnl"] or 0.0; o["fees"] += r["fees"] or 0.0; o["wins"] += 1 if (r["pnl"] or 0) > 0 else 0; o["sum_r"] += r["r_mult"] or 0.0
            for o in out.values():
                o["win_rate"] = o["wins"] / o["trades"] if o["trades"] else 0.0
                o["expectancy_r"] = o["sum_r"] / o["trades"] if o["trades"] else 0.0
            return out
        day, week, month = 86_400_000, 7 * 86_400_000, 30 * 86_400_000
        now = _now()
        def pnl_since(ms: int) -> float:
            return sum((r["pnl"] or 0.0) for r in rows if (r["exit_ts"] or 0) >= now - ms)
        return {"n_trades": len(rows), "pnl_total": sum((r["pnl"] or 0.0) for r in rows), "fees_total": sum((r["fees"] or 0.0) for r in rows),
                "pnl_24h": pnl_since(day), "pnl_7d": pnl_since(week), "pnl_30d": pnl_since(month),
                "by_strategy": agg("strategy"), "by_symbol": agg("symbol"), "by_regime": agg("regime"), "by_mode": agg("mode")}

    @app.get("/api/orders")
    async def orders(limit: int = Query(100, ge=1, le=500), status: str | None = Query(None, max_length=16), _: str = A):
        if status:
            return db.query("SELECT * FROM orders WHERE status=? ORDER BY created_ts DESC LIMIT ?", [status.upper(), limit])
        return db.query("SELECT * FROM orders ORDER BY created_ts DESC LIMIT ?", [limit])

    @app.get("/api/risk")
    async def risk(_: str = A):
        return {"limits": asdict(cfg.risk), "fingerprint": cfg.risk.fingerprint(), "status": db.kv_get("runtime.status") or {}, "kill_switch": kill_state(),
                "events": db.query("SELECT * FROM risk_events ORDER BY id DESC LIMIT 50"), "mode_changes": db.query("SELECT * FROM mode_changes ORDER BY id DESC LIMIT 50")}

    @app.get("/api/strategies")
    async def strategies(_: str = A):
        return (db.kv_get("runtime.view") or {}).get("strategies", [])

    def _safe(sql: str) -> list[dict[str, Any]]:
        try:
            return db.query(sql)
        except Exception:                                    # noqa: BLE001 - a table the robot has not created yet (older database): empty, not an error
            return []

    @app.get("/api/learning")
    async def learning(_: str = A):
        return {"events": _safe("SELECT ts, kind, subject, severity, detail FROM learning_events ORDER BY id DESC LIMIT 60"),
                "ledger": _safe("SELECT strategy, change, kind, status, n_proposed, n_tests, n_inconclusive, last_tested_ts, closed_ts, retest_after_ts, note FROM hypothesis_ledger ORDER BY first_ts DESC LIMIT 40"),
                "registry": db.query("SELECT id, kind, name, version, status, created_ts, note, metrics FROM registry ORDER BY id DESC LIMIT 60"),
                "hypotheses": db.query("SELECT * FROM hypotheses ORDER BY id DESC LIMIT 40"),
                "errors": db.query("SELECT kind, COUNT(*) n FROM errors_log GROUP BY kind ORDER BY n DESC"),
                "recent_errors": db.query("SELECT * FROM errors_log ORDER BY id DESC LIMIT 30"),
                "brains": db.query("SELECT brain, COUNT(*) calls, AVG(r_net) mean_r FROM arena_calls WHERE resolved=1 GROUP BY brain"),
                "quality_model": "deployed" if db.one("SELECT 1 x FROM registry WHERE kind='model' AND name='quality' AND status IN ('paper_champion','live_champion')") else "not deployed (no model has proven out-of-sample utility)"}

    @app.get("/api/news")
    async def news(_: str = A):
        return {"items": db.query("SELECT id, source, published_ts, title, category, assets, reliability, impact, summary FROM news ORDER BY published_ts DESC LIMIT 50"),
                "status": (db.kv_get("runtime.status") or {}).get("news")}

    @app.get("/api/audit")
    async def audit_log(limit: int = Query(100, ge=1, le=500), _: str = A):
        return db.query("SELECT * FROM audit ORDER BY id DESC LIMIT ?", [limit])

    @app.get("/api/config")
    async def config(_: str = A):
        d = asdict(cfg)
        d["runtime"] = {k: v for k, v in d["runtime"].items() if k != "data_dir"}
        return {"config": d, "editable": "Edit the TOML file and restart the bot. Risk limits cannot be changed from the dashboard or by any strategy/model."}

    # ------------------------------------------------------------------ control
    @app.post("/api/control/pause")
    async def pause(who_: str = A):
        db.kv_set("control.entries_paused", True)
        audit(who_, "pause_entries", {})
        return {"entries_paused": True}

    @app.post("/api/control/resume")
    async def resume(who_: str = A):
        if kill.active:
            raise HTTPException(409, "the kill switch is active: reset it first (resuming entries does not reset it)")
        db.kv_set("control.entries_paused", False)
        audit(who_, "resume_entries", {})
        return {"entries_paused": False}

    @app.post("/api/control/kill")
    async def trigger_kill(body: KillBody, who_: str = A):
        assert body.policy in POLICIES
        st = kill.trigger(body.reason, actor=f"api:{who_}", policy=body.policy)
        return {"kill_switch": {"reason": st.reason, "policy": st.policy, "ts": st.ts}}

    @app.post("/api/control/kill/reset")
    async def reset_kill(body: ResetBody, who_: str = A):
        ok = kill.reset(actor=f"api:{who_}", note=body.note)
        if not ok:
            raise HTTPException(409, "the kill switch was not active")
        return {"kill_switch": None}

    @app.post("/api/live/request")
    async def live_request(body: LiveRequestBody, who_: str = A):
        if not cfg.live.spot_enabled:
            raise HTTPException(409, "live spot trading is disabled in the configuration ([live] spot_enabled = false)")
        phrase = live.request(Mode(body.mode), who=who_)
        audit(who_, "live_request", {"mode": body.mode})
        return {"phrase": phrase, "valid_for_s": 300, "instructions": "Type this phrase exactly to arm real trading. The bot must also be running in live mode."}

    @app.post("/api/live/confirm")
    async def live_confirm(body: LiveConfirmBody, who_: str = A):
        ok, msg = live.confirm(body.typed, who=who_)
        if not ok:
            raise HTTPException(400, msg)
        return {"armed": True, "detail": msg, "live": live.status()}

    @app.post("/api/live/revoke")
    async def live_revoke(who_: str = A):
        live.revoke(who=who_)
        return {"armed": False}

    # ------------------------------------------------------------------ backtests (run as a separate process: never blocks or touches the bot)
    def job_files() -> list[Path]:
        return sorted(bt_dir.glob("*.json"), key=lambda f: f.stat().st_mtime, reverse=True)

    def job_doc(f: Path) -> dict[str, Any]:
        try:
            d = json.loads(f.read_text())
        except (OSError, ValueError):
            return {"name": f.stem, "status": "failed", "error": "unreadable job file"}
        if d.get("status") == "running" and d.get("pid"):
            try:
                os.kill(int(d["pid"]), 0)
            except OSError:
                d["status"], d["error"] = "failed", "the backtest process ended without writing a result"
        return d

    @app.get("/api/backtests")
    async def list_backtests(_: str = A):
        out = []
        for f in job_files()[:30]:
            d = job_doc(f)
            out.append({k: d.get(k) for k in ("name", "status", "started", "finished", "params", "error")} | {"summary": (d.get("result") or {}).get("metrics")})
        return out

    @app.get("/api/backtests/{name}")
    async def get_backtest(name: str, _: str = A):
        f = bt_dir / f"{name}.json"
        if not NAME_RE.match(name) or not f.exists():
            raise HTTPException(404, "no such backtest")
        return job_doc(f)

    @app.post("/api/backtests")
    async def start_backtest(body: BacktestBody, who_: str = A):
        if any(job_doc(f).get("status") == "running" for f in job_files()[:10]):
            raise HTTPException(409, "a backtest is already running")
        for s in body.symbols:
            if not re.match(r"^[A-Z0-9]{2,10}/[A-Z]{2,5}$", s):
                raise HTTPException(422, f"invalid symbol {s!r}")
        bt_dir.mkdir(parents=True, exist_ok=True)
        name = time.strftime("bt-%Y%m%d-%H%M%S", time.gmtime())
        cmd = [sys.executable, "-m", "uqai.cli"] + (["--config", cfg_path] if cfg_path else []) + ["backtest", "--name", name, "--days", str(body.days),
               "--maker-fee", str(body.maker_fee), "--taker-fee", str(body.taker_fee)] + (["--symbols", *body.symbols] if body.symbols else [])
        log = open(bt_dir / f"{name}.log", "ab")
        subprocess.Popen(cmd, stdout=log, stderr=log, stdin=subprocess.DEVNULL, start_new_session=True)
        audit(who_, "start_backtest", {"name": name, "days": body.days})
        return {"name": name, "status": "starting"}

    # ------------------------------------------------------------------ metrics / push
    @app.get("/metrics", response_class=PlainTextResponse)
    async def metrics(_: str = A):
        st = status_doc()
        acct = st.get("account") or {}
        hb = st["bot"]
        lines = []
        def g(name: str, val: Any, help_: str) -> None:
            if val is None:
                return
            lines.extend([f"# HELP uqai_{name} {help_}", f"# TYPE uqai_{name} gauge", f"uqai_{name} {float(val)}"])
        g("bot_alive", 1 if hb["alive"] else 0, "1 if the trading loop published a heartbeat recently")
        g("heartbeat_age_seconds", hb["age_s"], "seconds since the last cycle")
        g("cycles_total", hb["cycles"], "cycles executed by the running process")
        g("equity", acct.get("equity"), "account equity (quote currency)")
        g("drawdown_pct", acct.get("drawdown_pct"), "drawdown from peak equity, percent")
        g("open_positions", acct.get("positions"), "number of open positions")
        g("account_certain", None if acct.get("certain") is None else int(bool(acct["certain"])), "1 if the account state is reconciled")
        g("kill_switch_active", 1 if st.get("kill_switch") else 0, "1 if the kill switch is active")
        g("entries_paused", 1 if st.get("entries_paused") else 0, "1 if new entries are paused")
        g("consecutive_errors", (st.get("health") or {}).get("consecutive_errors"), "consecutive failed cycles")
        g("live_armed", 1 if (st.get("live") or {}).get("armed") else 0, "1 if real trading is currently authorised")
        return "\n".join(lines) + "\n"

    @app.websocket("/ws")
    async def ws(sock: WebSocket):
        await sock.accept()
        try:
            first = json.loads(await asyncio.wait_for(sock.receive_text(), timeout=5))
            ok, why = auth.verify(first.get("token"), sock.client.host if sock.client else "?")
            if not ok:
                await sock.send_text(json.dumps({"error": why}))
                await sock.close(code=4401)
                return
            while True:
                await sock.send_text(json.dumps({"status": status_doc(), "view": db.kv_get("runtime.view") or {}, "alerts": (db.kv_get("runtime.alerts") or [])[-20:]}, default=str))
                await asyncio.sleep(2.0)
        except (WebSocketDisconnect, asyncio.TimeoutError, ValueError, RuntimeError):
            try:
                await sock.close()
            except Exception:                                                   # noqa: BLE001
                pass

    return app
