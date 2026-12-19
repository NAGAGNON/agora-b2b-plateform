"""Personal READ-ONLY dashboard (French).  A presentation layer, in its own process, independent of the trading engine.

What it can do:   read what the bot already writes into its shared SQLite database (opened with `mode=ro` + `PRAGMA query_only`) and show it.
What it cannot:   place, cancel or modify an order; touch the kill switch, the pause flag, the risk limits or the live authorisation; open the key vault; talk to an
                  exchange; read the Telegram token.  It registers GET routes plus the login/logout pair plus TWO notification routes (preferences, test request) whose only
                  write target is `notify.db` -- the bot's trading database stays read-only, and SQLite itself refuses any other write on notify.db (authorizer in
                  notify/store.py).  It imports none of the engine, execution, exchange, risk-engine or security code (tests/test_dashboard.py and
                  tests/test_architecture.py enforce it).  If this process crashes, the bot does not notice.
Honesty:          every payload carries `meta.freshness` (live / stale / unavailable) computed from the bot's heartbeat; an old value is never presented as current.
Access:           a session cookie obtained with the personal access token (`uqai token`), HttpOnly + SameSite=Strict (+ Secure over HTTPS), per-IP failure lock, Host
                  allow-list, strict CSP; logins and sensitive reads are appended to `dashboard_access.log` (never the token).
"""
from __future__ import annotations

import base64
import functools
import hashlib
import hmac
import json
import math
import os
import secrets
import sqlite3
import time
from dataclasses import asdict
from pathlib import Path
from typing import Any
from urllib.parse import quote

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, Field

from importlib import metadata as _metadata
from ..config import Config
from ..ops.paths import paths
from ..notify import categories as ncat
from ..notify.paths import notify_paths
from ..notify.safety import scrub as nscrub
from ..notify.store import STATUS_FR as NOTIFY_STATUS_FR, DashboardAccess, NotifyUnavailable
from . import explain_fr as fr

STATIC = Path(__file__).parent / "dashboard_static"
try:
    __version__ = _metadata.version("uqai")                                     # lue dans les métadonnées du paquet installé, jamais écrite en dur ici
except _metadata.PackageNotFoundError:
    __version__ = "inconnue (paquet non installé)"
DEFAULT_PORT = 8788
SESSION_COOKIE = "uqai_session"
SESSION_TTL_S = 12 * 3600
ACCESS_LOG_MAX = 5_000_000
SENSITIVE = ("/api/d/journal", "/api/d/settings", "/api/d/risk", "/api/d/notifications")
CRYPTO_NAMES = {
    "BTC": "Bitcoin", "ETH": "Ethereum", "SOL": "Solana", "XRP": "XRP", "DOGE": "Dogecoin", "ADA": "Cardano", "AVAX": "Avalanche", "LINK": "Chainlink", "DOT": "Polkadot",
    "LTC": "Litecoin", "TRX": "TRON", "BCH": "Bitcoin Cash", "XLM": "Stellar", "UNI": "Uniswap", "AAVE": "Aave", "ALGO": "Algorand", "NEAR": "NEAR Protocol", "HBAR": "Hedera",
    "SUI": "Sui", "ENA": "Ethena", "HYPE": "Hyperliquid", "ZEC": "Zcash", "STRK": "Starknet", "INJ": "Injective", "OP": "Optimism", "PEPE": "Pepe", "TAO": "Bittensor",
}
HEADERS = {
    "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; "
                               "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Permissions-Policy": "geolocation=(), camera=(), microphone=()",
}


class LoginBody(BaseModel):
    token: str = Field(min_length=8, max_length=200)


class PrefBody(BaseModel):
    category: str = Field(min_length=1, max_length=40)
    enabled: bool


def _now() -> int:
    return int(time.time() * 1000)


# ================================================================================================================ read-only access to the bot's database
class SourceError(Exception):
    """The bot's database is missing or unreadable."""


class Source:
    """Opens the shared SQLite file read-only for every call: no handle is held, nothing can be written, and a locked/corrupt file only raises SourceError."""

    def __init__(self, path: str | Path):
        self.path = Path(path)

    def _connect(self) -> sqlite3.Connection:
        if not self.path.exists():
            raise SourceError("base de données introuvable")
        try:
            c = sqlite3.connect(f"file:{quote(str(self.path))}?mode=ro", uri=True, timeout=2.0)
            c.row_factory = sqlite3.Row
            c.execute("PRAGMA query_only=ON")
            return c
        except sqlite3.Error as e:
            raise SourceError(f"base illisible : {e}") from e

    def query(self, sql: str, args: tuple[Any, ...] | list[Any] = ()) -> list[dict[str, Any]]:
        c = self._connect()
        try:
            return [dict(r) for r in c.execute(sql, list(args)).fetchall()]
        except sqlite3.Error as e:
            raise SourceError(f"lecture impossible : {e}") from e
        finally:
            c.close()

    def one(self, sql: str, args: tuple[Any, ...] | list[Any] = ()) -> dict[str, Any] | None:
        r = self.query(sql, args)
        return r[0] if r else None

    def kv_keys(self, prefix: str) -> list[str]:
        return [r["k"] for r in self.query("SELECT k FROM kv WHERE k LIKE ? ORDER BY k", (prefix.replace("%", "").replace("_", "") + "%",))]

    def kv(self, key: str, default: Any = None) -> Any:
        try:
            r = self.one("SELECT v FROM kv WHERE k=?", (key,))
        except SourceError:
            raise
        if not r:
            return default
        try:
            return json.loads(r["v"])
        except (ValueError, TypeError):
            return default

    def kv_ts(self, key: str) -> int | None:
        r = self.one("SELECT ts FROM kv WHERE k=?", (key,))
        return int(r["ts"]) if r else None

    def table_exists(self, name: str) -> bool:
        return bool(self.one("SELECT 1 x FROM sqlite_master WHERE type='table' AND name=?", (name,)))


def _json(v: Any) -> Any:
    if isinstance(v, str) and v[:1] in "[{":
        try:
            return json.loads(v)
        except ValueError:
            return v
    return v


def _num(x: Any) -> float | None:
    try:
        f = float(x)
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


# ================================================================================================================ bot state and freshness
STATE_FR = {"actif": "Actif", "attente": "En attente", "erreur": "En erreur", "arrete": "Arrêté", "urgence": "Arrêt d'urgence", "inconnu": "Inconnu"}


def compute_state(src: Source, cfg: Config, now: int | None = None) -> dict[str, Any]:
    now = now or _now()
    out: dict[str, Any] = {"now": now, "db_ok": False, "freshness": "unavailable", "bot_state": "inconnu", "age_s": None, "heartbeat_ts": None, "cycles": None, "mode": None,
                           "reason": None}
    try:
        hb = src.kv("runtime.heartbeat")
        st = src.kv("runtime.status") or {}
    except SourceError as e:
        out["reason"] = str(e)
        out["label"] = STATE_FR["inconnu"]
        return out
    out["db_ok"] = True
    p = paths(cfg)
    kill_file = p.kill.exists()
    out["kill_file_present"] = kill_file
    if not hb or not hb.get("ts"):
        out.update(freshness="unknown", bot_state="inconnu", reason="le robot n'a encore rien publié")
        out["label"] = STATE_FR["inconnu"]
        return out
    age = max(0.0, (now - int(hb["ts"])) / 1000)
    limit = max(3 * cfg.runtime.cycle_s, 180.0)
    alive = age < limit
    h = st.get("health") or {}
    ks = st.get("kill_switch")
    out.update(age_s=round(age, 1), heartbeat_ts=int(hb["ts"]), cycles=hb.get("cycles"), mode=hb.get("mode") or st.get("mode"), alive_limit_s=limit)
    out["freshness"] = "live" if alive else "stale"
    if not alive:
        state = "arrete"
        out["reason"] = f"dernier signe de vie il y a {fr.ago_fr(age)}"
    elif ks or kill_file:
        state, out["reason"] = "urgence", "arrêt d'urgence activé"
    elif (h.get("consecutive_errors") or 0) >= 3:
        state, out["reason"] = "erreur", f"{h.get('consecutive_errors')} erreurs de cycle de suite : {h.get('last_error') or '?'}"
    elif not st.get("ready", True) or st.get("entries_paused"):
        state, out["reason"] = "attente", "démarrage non terminé" if not st.get("ready", True) else "nouvelles entrées suspendues"
    else:
        state = "actif"
    out["bot_state"], out["label"] = state, STATE_FR[state]
    return out


def meta_of(state: dict[str, Any], extra: dict[str, Any] | None = None) -> dict[str, Any]:
    m = {k: state.get(k) for k in ("freshness", "bot_state", "label", "age_s", "heartbeat_ts", "now", "reason", "db_ok", "mode")}
    m["generated_at"] = _now()
    if extra:
        m.update(extra)
    return m


def environment(status: dict[str, Any]) -> dict[str, Any]:
    pv = status.get("paper_venue")
    mode = status.get("mode")
    real = mode in ("LIVE_SPOT", "LIVE_DERIVATIVES")
    if real:
        return {"key": "live", "label": "TRADING RÉEL", "simulated": False, "emulated_stops": False, "inferred": False}
    kind = ((pv or {}).get("protection") or {}).get("kind")
    name = (pv or {}).get("venue") or ""
    if kind == "EMULATED" or "cli" in str(name):
        return {"key": "kraken_cli_paper", "label": "Kraken CLI Paper", "simulated": True, "emulated_stops": True, "inferred": False}
    return {"key": "paper_exchange", "label": "PaperExchange (simulateur interne)", "simulated": True, "emulated_stops": False, "inferred": pv is None}


# ================================================================================================================ pure builders (also used by the tests)
def drawdown_stats(series: list[list[float]]) -> dict[str, Any]:
    """Drawdown = fall from the previous peak, as a POSITIVE percentage."""
    pk, mx, cur, mx_ts = -1.0, 0.0, 0.0, None
    for ts, eq in series:
        pk = max(pk, eq)
        d = (1.0 - eq / pk) * 100 if pk > 0 else 0.0
        cur = d
        if d > mx:
            mx, mx_ts = d, ts
    return {"max_pct": round(mx, 3), "max_ts": mx_ts, "current_pct": round(cur, 3), "points": len(series)}


def trade_stats(rows: list[dict[str, Any]]) -> dict[str, Any]:
    n = len(rows)
    pnl = [float(r.get("pnl") or 0.0) for r in rows]
    wins = [x for x in pnl if x > 0]
    losses = [x for x in pnl if x < 0]
    gp, gl = sum(wins), -sum(losses)
    return {"n": n, "wins": len(wins), "losses": len(losses), "win_rate_pct": round(len(wins) / n * 100, 1) if n else None, "pnl_net": round(sum(pnl), 4),
            "fees": round(sum(float(r.get("fees") or 0.0) for r in rows), 4), "profit_factor": (round(gp / gl, 3) if gl > 0 else None),
            "expectancy": round(sum(pnl) / n, 4) if n else None, "avg_win": round(gp / len(wins), 4) if wins else None, "avg_loss": round(-gl / len(losses), 4) if losses else None}


def downsample(series: list[list[float]], n: int = 400) -> list[list[float]]:
    if len(series) <= n:
        return series
    step = len(series) / n
    out = [series[int(i * step)] for i in range(n)]
    out[-1] = series[-1]
    return out


def candle_summary(cd: dict[str, Any] | None, now: int) -> dict[str, Any]:
    """24h change, sparkline and age from the candles the bot stored (1h series first, 15m as fallback). Nothing is invented: a missing series gives None."""
    out: dict[str, Any] = {"change_24h_pct": None, "change_basis": None, "spark": [], "last_close": None, "candle_age_s": None}
    if not cd:
        return out
    h1, m15 = cd.get("1h") or [], cd.get("15m") or []
    ser = h1 if len(h1) >= 2 else m15
    if not ser:
        return out
    out["last_close"] = _num(ser[-1][4])
    out["candle_age_s"] = round(max(0, now - int(ser[-1][0])) / 1000)
    out["spark"] = [round(float(c[4]), 8) for c in (h1[-48:] if len(h1) >= 2 else m15[-48:])]
    if len(h1) >= 25 and h1[-25][4]:
        out["change_24h_pct"] = round((h1[-1][4] / h1[-25][4] - 1) * 100, 3)
        out["change_basis"] = "24 h"
    elif len(h1) >= 2 and h1[0][4]:
        out["change_24h_pct"] = round((h1[-1][4] / h1[0][4] - 1) * 100, 3)
        out["change_basis"] = f"{len(h1) - 1} h (moins de 24 h de données)"
    elif len(m15) >= 2 and m15[0][4]:
        out["change_24h_pct"] = round((m15[-1][4] / m15[0][4] - 1) * 100, 3)
        out["change_basis"] = f"{round((m15[-1][0] - m15[0][0]) / 3600000)} h"
    return out


# ================================================================================================================ app
def create_dashboard_app(cfg: Config, db_path: str | Path | None = None, allowed_hosts: list[str] | None = None, trust_proxy: bool = False, session_ttl_s: int = SESSION_TTL_S) -> FastAPI:
    p = paths(cfg)
    src = Source(db_path or p.db)
    token_file = p.token
    secret = secrets.token_bytes(32)                                        # sessions die with this process: a restart logs everybody out
    access_log = p.root / "dashboard_access.log"
    fails: dict[str, list[float]] = {}
    app = FastAPI(title="ULTIMATE QUANT AI - tableau de bord (lecture seule)", docs_url=None, redoc_url=None, openapi_url=None)
    hosts = allowed_hosts or ["127.0.0.1", "localhost", "[::1]", "::1"]
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=hosts)
    app.state.source, app.state.cfg = src, cfg

    # ------------------------------------------------------------------ access log + tokens + sessions
    def client(request: Request) -> str:
        return request.client.host if request.client else "?"

    def alog(request: Request, event: str, **kw: Any) -> None:
        rec = {"ts": _now(), "event": event, "ip": client(request), "ua": (request.headers.get("user-agent") or "")[:90], "path": request.url.path, **kw}
        try:
            access_log.parent.mkdir(parents=True, exist_ok=True)
            if access_log.exists() and access_log.stat().st_size > ACCESS_LOG_MAX:
                access_log.replace(access_log.with_suffix(".log.1"))
            fd = os.open(access_log, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
            with os.fdopen(fd, "a", encoding="utf-8") as f:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        except OSError:
            pass                                                              # an unwritable log never opens or closes the door

    def locked(who: str) -> bool:
        now = time.time()
        fails[who] = [t for t in fails.get(who, []) if now - t < 60.0]
        return len(fails[who]) >= 5

    def sign(payload: bytes) -> str:
        return base64.urlsafe_b64encode(payload).decode().rstrip("=") + "." + hmac.new(secret, payload, hashlib.sha256).hexdigest()

    def make_session() -> str:
        return sign(json.dumps({"exp": int(time.time()) + session_ttl_s, "sid": secrets.token_hex(8)}).encode())

    def valid_session(cookie: str | None) -> bool:
        if not cookie or "." not in cookie:
            return False
        b, sig = cookie.rsplit(".", 1)
        try:
            payload = base64.urlsafe_b64decode(b + "=" * (-len(b) % 4))
            if not hmac.compare_digest(hmac.new(secret, payload, hashlib.sha256).hexdigest(), sig):
                return False
            return int(json.loads(payload)["exp"]) > time.time()
        except (ValueError, KeyError, TypeError):
            return False

    def secure_request(request: Request) -> bool:
        return request.url.scheme == "https" or (trust_proxy and request.headers.get("x-forwarded-proto") == "https")

    async def need_session(request: Request) -> str:
        if not valid_session(request.cookies.get(SESSION_COOKIE)):
            raise HTTPException(401, "authentification requise")
        if request.url.path in SENSITIVE:
            alog(request, "read_sensitive")
        return client(request)

    S = Depends(need_session)

    @app.middleware("http")
    async def headers_mw(request: Request, call_next):
        resp = await call_next(request)
        for k, v in HEADERS.items():
            resp.headers.setdefault(k, v)
        if request.url.path.startswith(("/api/", "/auth/")):
            resp.headers["Cache-Control"] = "no-store"
        if secure_request(request):
            resp.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
        return resp

    # ------------------------------------------------------------------ public: shell + auth
    def static_file(name: str, media: str | None = None) -> FileResponse:
        f = STATIC / name
        if not f.is_file():
            raise HTTPException(404)
        return FileResponse(f, media_type=media)

    @app.get("/")
    async def index():
        return static_file("index.html", "text/html")

    @app.get("/manifest.webmanifest")
    async def manifest():
        return static_file("manifest.webmanifest", "application/manifest+json")

    @app.get("/sw.js")
    async def sw():
        r = static_file("sw.js", "text/javascript")
        r.headers["Cache-Control"] = "no-cache"
        r.headers["Service-Worker-Allowed"] = "/"
        return r

    @app.get("/static/{name}")
    async def static_asset(name: str):
        if "/" in name or ".." in name or name.startswith("."):
            raise HTTPException(404)
        return static_file(name)

    @app.get("/healthz")
    async def healthz():
        return {"ok": True, "readonly": True}                               # about this web process only; the bot's health is in /api/d/ping (authenticated)

    @app.post("/auth/login")
    async def login(body: LoginBody, request: Request):
        who = client(request)
        if locked(who):
            alog(request, "login_locked")
            raise HTTPException(429, "trop d'essais : attendez une minute")
        try:
            expected = token_file.read_text().strip()
        except OSError:
            raise HTTPException(503, "aucun jeton configuré : lancez `uqai token`") from None
        if not hmac.compare_digest(hashlib.sha256(body.token.encode()).hexdigest(), expected):
            fails.setdefault(who, []).append(time.time())
            alog(request, "login_fail")
            raise HTTPException(401, "jeton invalide")
        alog(request, "login_ok")
        resp = JSONResponse({"ok": True})
        resp.set_cookie(SESSION_COOKIE, make_session(), max_age=session_ttl_s, httponly=True, samesite="strict", secure=secure_request(request), path="/")
        return resp

    @app.post("/auth/logout")
    async def logout(request: Request):
        alog(request, "logout")
        resp = JSONResponse({"ok": True})
        resp.delete_cookie(SESSION_COOKIE, path="/")
        return resp

    @app.get("/auth/me")
    async def me(request: Request):
        return {"authenticated": valid_session(request.cookies.get(SESSION_COOKIE))}

    # ------------------------------------------------------------------ helpers
    def guard(fn):
        """Run a builder; a missing/locked database becomes an explicit 'indisponible' answer, never stale numbers."""
        @functools.wraps(fn)
        def run(*a: Any, **k: Any):
            try:
                return fn(*a, **k)
            except SourceError as e:
                return JSONResponse({"meta": {"freshness": "unavailable", "bot_state": "inconnu", "label": "Inconnu", "reason": str(e), "db_ok": False, "generated_at": _now()}, "data": None},
                                    status_code=503)
        return run

    def decisions_rows(limit: int, symbol: str | None = None, action: str | None = None, before_id: int | None = None) -> list[dict[str, Any]]:
        q, a = "SELECT * FROM decisions WHERE 1=1", []
        if symbol:
            q, a = q + " AND symbol=?", a + [symbol]
        if action:
            q, a = q + " AND action=?", a + [action.upper()]
        if before_id:
            q, a = q + " AND id<?", a + [before_id]
        rows = src.query(q + " ORDER BY id DESC LIMIT ?", a + [limit])
        for r in rows:
            for k in ("rejects", "inputs", "order_ids"):
                r[k] = _json(r.get(k))
        return rows

    def stop_info(status: dict[str, Any], env: dict[str, Any], sym: str, stop: float | None) -> dict[str, Any]:
        if stop is None:
            return {"price": None, "kind": "AUCUN", "label": "Aucun stop enregistré", "guaranteed": False}
        if env["emulated_stops"]:
            ghosts = {g["symbol"]: g for g in (((status.get("paper_venue") or {}).get("protection") or {}).get("stops") or [])}
            g = ghosts.get(sym)
            blind = bool(g and g.get("blind"))
            return {"price": stop, "kind": "EMULE", "guaranteed": False, "blind": blind, "state": (g or {}).get("state"),
                    "label": "STOP ÉMULÉ — Aucune garantie de protection lorsque le robot est arrêté ou aveugle." + (" Le robot est actuellement AVEUGLE sur ce marché." if blind else "")}
        if env["key"] == "live":
            return {"price": stop, "kind": "PLATEFORME", "guaranteed": False, "label": "Stop placé chez la plateforme."}
        return {"price": stop, "kind": "SIMULE", "guaranteed": False,
                "label": "STOP SIMULÉ — ordre de plateforme simulé par le simulateur interne ; aucun vrai ordre n'existe chez Kraken et il n'est évalué que lorsque le robot tourne."}

    # ------------------------------------------------------------------ ping (light, polled by the header)
    @app.get("/api/d/ping")
    @guard
    def ping(_: str = S):
        st = compute_state(src, cfg)
        return {"meta": meta_of(st), "data": {"version": __version__}}

    # ------------------------------------------------------------------ page 1: overview
    @app.get("/api/d/overview")
    @guard
    def overview(_: str = S):
        now = _now()
        st = compute_state(src, cfg, now)
        status = src.kv("runtime.status") or {}
        view = src.kv("runtime.view") or {}
        eq = [[int(a), float(b)] for a, b in (src.kv("runtime.equity", []) or []) if _num(b) is not None]
        rows = src.query("SELECT symbol, pnl, fees, exit_ts, entry_ts FROM trades ORDER BY id") if src.table_exists("trades") else []
        ts_ = trade_stats(rows)
        acct = status.get("account") or {}
        start = float(cfg.runtime.starting_equity_paper)
        equity = _num(acct.get("equity"))
        env = environment(status)
        dd = drawdown_stats(eq)
        last_dec = decisions_rows(5)
        notes: list[str] = []
        if eq and abs(eq[0][1] - start) > 0.01:
            notes.append(f"Le premier point de la courbe de capital ({eq[0][1]:g} €) diffère du capital de départ configuré ({start:g} €).")
        if len(eq) >= 3999:
            notes.append("La courbe de capital ne conserve que les 4 000 derniers points : le drawdown maximal porte sur cette période.")
        if st["bot_state"] == "arrete":
            notes.append("Le robot est arrêté : ces valeurs sont celles de son dernier cycle, pas la situation actuelle.")
        stamps = [x for x in (st.get("heartbeat_ts"), last_dec[0]["ts"] if last_dec else None) if x]
        last_act = max(stamps) if stamps else None
        return {"meta": meta_of(st), "data": {
            "state": {"key": st["bot_state"], "label": st["label"], "reason": st.get("reason"), "cycles": st.get("cycles")},
            "environment": env, "mode": status.get("mode") or st.get("mode"), "mode_fr": fr.MODES.get(status.get("mode") or "", status.get("mode") or "inconnu"),
            "capital": {"start": start, "start_source": "configuration (runtime.starting_equity_paper)", "equity": equity, "cash": _num(acct.get("cash")),
                        "pnl": (round(equity - start, 4) if equity is not None else None), "pnl_pct": (round((equity / start - 1) * 100, 3) if equity is not None and start else None),
                        "realized_day": _num(acct.get("realized_day")), "realized_week": _num(acct.get("realized_week")), "certain": acct.get("certain")},
            "positions_open": acct.get("positions", len(view.get("positions") or [])), "trades": ts_,
            "drawdown": {"current_pct": _num(acct.get("drawdown_pct")), "max_pct": dd["max_pct"], "max_ts": dd["max_ts"], "basis_points": dd["points"]},
            "last_activity_ts": last_act, "equity_series": downsample(eq), "activity": fr.describe_activity(st, status, view, last_dec), "notes": notes,
            "decisions_recent": [fr.explain_decision(r) for r in last_dec[:3]]}}

    # ------------------------------------------------------------------ page 2: markets
    @app.get("/api/d/markets")
    @guard
    def markets(_: str = S):
        now = _now()
        st = compute_state(src, cfg, now)
        status = src.kv("runtime.status") or {}
        view = src.kv("runtime.view") or {}
        mk = view.get("markets") or {}
        uni = view.get("universe") or {}
        opps = view.get("opportunities") or []
        last_dec = {r["symbol"]: r["ts"] for r in src.query("SELECT symbol, MAX(ts) ts FROM decisions GROUP BY symbol")}
        deep = set(uni.get("deep") or []) | set(mk)
        top = {t["symbol"]: t for t in (uni.get("top") or [])}
        excl = uni.get("excluded_sample") or {}
        by_sym_opp: dict[str, list[dict[str, Any]]] = {}
        for o in opps:
            by_sym_opp.setdefault(o["symbol"], []).append(o)
        symbols = sorted(set(mk) | set(top) | set(excl) | set(status.get("active_symbols") or []) | deep)
        items = []
        for sym in symbols:
            base = sym.split("/")[0]
            m = mk.get(sym) or {}
            cd = src.kv(f"candles:{sym}") if (sym in deep) else None
            cs = candle_summary(cd, now)
            price = _num(m.get("price"))
            price_src = "dernier cycle du robot" if price is not None else None
            if price is None and cs["last_close"] is not None:
                price, price_src = cs["last_close"], "dernière bougie enregistrée"
            o_list = by_sym_opp.get(sym, [])
            accepted = any(o.get("accepted") for o in o_list)
            if sym in excl:
                status_key, reason = "exclu", str(excl[sym])
            elif accepted:
                status_key, reason = "opportunite", None
            elif sym in deep or m:
                status_key, reason = "surveille", None
            else:
                status_key, reason = "ignore", ("non retenu pour l'analyse détaillée (classement : " + str(top[sym]["score"]) + ")") if sym in top else "non retenu pour l'analyse détaillée"
            sig = None
            if o_list:
                sig = {"accepted": accepted, "count": len(o_list), "items": [{"strategy": fr.strategy_fr(o.get("strategy")), "direction": "vente" if (_num(o.get("direction")) or 1) < 0 else "achat",
                                                                             "accepted": o.get("accepted"), "score": o.get("score"), "rejects": [fr.reject_fr(x)["fr"] for x in (o.get("rejects") or [])[:2]]}
                                                                            for o in o_list[:3]]}
            items.append({"symbol": sym, "base": base, "name": CRYPTO_NAMES.get(base, base), "price": price, "price_source": price_src, "change_pct": cs["change_24h_pct"], "change_basis": cs["change_basis"],
                          "spark": cs["spark"], "candle_age_s": cs["candle_age_s"], "last_analysis_ts": last_dec.get(sym), "status": status_key, "exclusion_reason": reason, "signal": sig,
                          "regime": fr.regime_fr(m.get("regime")) if m.get("regime") else None, "phase": fr.phase_fr(m.get("phase")) if m.get("phase") else None,
                          "data_ok": m.get("data_ok"), "spread_pct": _num(m.get("spread_pct")), "news_blocked": m.get("news_blocked")})
        order = {"opportunite": 0, "surveille": 1, "ignore": 2, "exclu": 3}
        items.sort(key=lambda i: (order[i["status"]], i["symbol"]))
        counts: dict[str, int] = {}
        for i in items:
            counts[i["status"]] = counts.get(i["status"], 0) + 1
        return {"meta": meta_of(st, {"universe_refresh_ts": uni.get("last_refresh")}), "data": {"items": items, "counts": counts, "universe": {k: uni.get(k) for k in ("eligible", "scanned")},
                                                                                                   "note": "La liste des exclus est un échantillon publié par le robot (pas forcément tous les marchés exclus)."}}

    # ------------------------------------------------------------------ page 3: decisions
    @app.get("/api/d/decisions")
    @guard
    def decisions(limit: int = Query(40, ge=1, le=200), symbol: str | None = Query(None, max_length=20, pattern=r"^[A-Z0-9]{1,12}/[A-Z]{2,5}$"),
                  action: str | None = Query(None, max_length=10, pattern=r"^[A-Za-z_]+$"), before_id: int | None = Query(None, ge=1), _: str = S):
        st = compute_state(src, cfg)
        rows = decisions_rows(limit, symbol, action, before_id)
        syms = [r["symbol"] for r in src.query("SELECT DISTINCT symbol FROM decisions WHERE symbol IS NOT NULL ORDER BY symbol")]
        counts = {r["action"]: r["n"] for r in src.query("SELECT action, COUNT(*) n FROM decisions GROUP BY action")}
        return {"meta": meta_of(st), "data": {"items": [fr.explain_decision(r) for r in rows], "next_before_id": rows[-1]["id"] if len(rows) == limit else None,
                                              "symbols": syms, "counts": counts}}

    # ------------------------------------------------------------------ page 4: positions and transactions
    @app.get("/api/d/positions")
    @guard
    def positions(_: str = S):
        now = _now()
        st = compute_state(src, cfg, now)
        status = src.kv("runtime.status") or {}
        view = src.kv("runtime.view") or {}
        env = environment(status)
        out = []
        for p_ in view.get("positions") or []:
            sym = p_["symbol"]
            entry, mark, qty = _num(p_.get("entry")), _num(p_.get("mark")), _num(p_.get("qty")) or 0.0
            out.append({"symbol": sym, "side": "achat (long)" if p_.get("side") == "LONG" else "vente (short)", "entry": entry, "mark": mark, "qty": abs(qty), "notional": _num(p_.get("notional")),
                        "fees": _num(p_.get("fees")), "pnl": _num(p_.get("unrealized")), "opened_ts": p_.get("opened_ts"), "held_s": (now - p_["opened_ts"]) / 1000 if p_.get("opened_ts") else None,
                        "strategy": fr.strategy_fr(p_.get("strategy")), "managed": p_.get("managed", True), "stop": stop_info(status, env, sym, _num(p_.get("stop"))),
                        "targets": p_.get("targets") or [], "risk_amount": _num(p_.get("risk_amount")), "status": "ouverte" if p_.get("managed", True) else "créée à la main (non gérée)"})
        return {"meta": meta_of(st), "data": {"open": out, "environment": env, "stop_banner": (
            "STOP ÉMULÉ — Aucune garantie de protection lorsque le robot est arrêté ou aveugle." if env["emulated_stops"] else
            ("STOP SIMULÉ — aucun vrai ordre n'existe chez Kraken ; le simulateur n'évalue les stops que lorsque le robot tourne." if env["simulated"] else "Trading réel : stops chez la plateforme."))}}

    @app.get("/api/d/history")
    @guard
    def history(symbol: str | None = Query(None, max_length=20, pattern=r"^[A-Z0-9]{1,12}/[A-Z]{2,5}$"), from_ts: int | None = Query(None, ge=0), to_ts: int | None = Query(None, ge=0),
                kind: str = Query("trades", pattern=r"^(trades|fills)$"), limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0, le=100000), _: str = S):
        st = compute_state(src, cfg)
        tsf = "exit_ts" if kind == "trades" else "ts"
        q, a = f"SELECT * FROM {kind} WHERE 1=1", []
        if symbol:
            q, a = q + " AND symbol=?", a + [symbol]
        if from_ts is not None:
            q, a = q + f" AND {tsf}>=?", a + [from_ts]
        if to_ts is not None:
            q, a = q + f" AND {tsf}<=?", a + [to_ts]
        total = src.one(q.replace("SELECT *", "SELECT COUNT(*) n", 1), a)["n"]
        rows = src.query(q + f" ORDER BY {tsf} DESC LIMIT ? OFFSET ?", a + [limit, offset])
        allrows = src.query(q.replace("SELECT *", "SELECT pnl, fees", 1), a) if kind == "trades" else []
        items = []
        for r in rows:
            if kind == "trades":
                er = fr.exit_reason_fr(r.get("exit_reason"))
                items.append({"id": r["id"], "symbol": r["symbol"], "side": "achat (long)" if r["side"] == "long" else "vente (short)", "strategy": fr.strategy_fr(r["strategy"]), "entry_ts": r["entry_ts"],
                              "exit_ts": r["exit_ts"], "held_s": (r["exit_ts"] - r["entry_ts"]) / 1000 if r["exit_ts"] and r["entry_ts"] else None, "entry_px": r["entry_px"], "exit_px": r["exit_px"],
                              "qty": r["qty"], "invested": (r["entry_px"] or 0) * (r["qty"] or 0), "fees": r["fees"], "pnl": r["pnl"], "r_mult": r["r_mult"], "exit_reason": er,
                              "regime": fr.regime_fr(r["regime"]) if r.get("regime") else None, "mode": r["mode"], "simulated": r["mode"] not in ("LIVE_SPOT", "LIVE_DERIVATIVES"),
                              "stop_type": "non enregistré dans l'historique"})
            else:
                items.append({"trade_id": r["trade_id"], "symbol": r["symbol"], "side": "achat" if str(r["side"]).lower() == "buy" else "vente", "qty": r["qty"], "price": r["price"],
                              "fee": r["fee"], "ts": r["ts"], "liquidity": r.get("liquidity"), "value": (r["qty"] or 0) * (r["price"] or 0)})
        syms = [r["symbol"] for r in src.query(f"SELECT DISTINCT symbol FROM {kind} WHERE symbol IS NOT NULL ORDER BY symbol")]
        return {"meta": meta_of(st), "data": {"items": items, "total": total, "symbols": syms, "stats": trade_stats(allrows) if kind == "trades" else None}}

    # ------------------------------------------------------------------ chart: candles + what the bot did and saw (read-only)
    @app.get("/api/d/chart")
    @guard
    def chart(symbol: str = Query("BTC/EUR", max_length=20, pattern=r"^[A-Z0-9]{1,12}/[A-Z]{2,5}$"), tf: str = Query("15m", pattern=r"^(15m|1h)$"), _: str = S):
        now = _now()
        st = compute_state(src, cfg, now)
        cd = (src.kv(f"candles:{symbol}") or {}).get(tf) or []
        candles = [[int(c[0]), float(c[1]), float(c[2]), float(c[3]), float(c[4]), float(c[5])] for c in cd if len(c) >= 6 and all(isinstance(x, (int, float)) for x in c[:6])]
        t0 = candles[0][0] if candles else 0
        closes = [c[4] for c in candles]

        def ema(n: int) -> list[float | None]:
            out: list[float | None] = []
            k, e = 2.0 / (n + 1), None
            for i, v in enumerate(closes):
                e = v if e is None else v * k + e * (1 - k)
                out.append(round(e, 8) if i >= n - 1 else None)
            return out

        ov = src.kv(f"overlays:{symbol}") or {}
        zones = [z for z in (ov.get("zones") or []) if z.get("tf") == tf and _num(z.get("lo")) is not None and _num(z.get("hi")) is not None]
        view = src.kv("runtime.view") or {}
        positions = []
        for p_ in view.get("positions") or []:
            if p_.get("symbol") != symbol:
                continue
            positions.append({"side": "long" if p_.get("side") == "LONG" else "short", "entry": _num(p_.get("entry")), "mark": _num(p_.get("mark")), "stop": _num(p_.get("stop")),
                              "targets": [t for t in (p_.get("targets") or []) if _num(t) is not None], "opened_ts": p_.get("opened_ts"), "pnl": _num(p_.get("unrealized")),
                              "strategy": fr.strategy_fr(p_.get("strategy"))})
        trades = []
        for r in (src.query("SELECT * FROM trades WHERE symbol=? AND exit_ts>=? ORDER BY exit_ts DESC LIMIT 60", (symbol, t0)) if candles else []):
            sg = src.one("SELECT stop, targets FROM signals WHERE symbol=? AND strategy=? AND ts=? LIMIT 1", (symbol, r["strategy"], r["signal_ts"])) if r.get("signal_ts") else None
            try:
                tg = json.loads(sg["targets"]) if sg and sg.get("targets") else []
            except (TypeError, ValueError):
                tg = []
            trades.append({"id": r["id"], "side": r["side"], "entry_ts": r["entry_ts"], "exit_ts": r["exit_ts"], "entry_px": _num(r["entry_px"]), "exit_px": _num(r["exit_px"]),
                           "stop": _num(sg["stop"]) if sg else None, "target": _num(tg[0]) if tg else None, "pnl": _num(r["pnl"]), "r_mult": _num(r["r_mult"]),
                           "strategy": fr.strategy_fr(r["strategy"]), "exit_reason": fr.exit_reason_fr(r.get("exit_reason"))})
        ideas = []
        if candles and src.table_exists("shadow_outcomes"):
            for r in src.query("SELECT ts, strategy, direction, entry, stop, target, taken, category, reason, resolved, filled, r_net, exit_reason FROM shadow_outcomes "
                               "WHERE symbol=? AND tf=? AND ts>=? ORDER BY ts DESC LIMIT 80", (symbol, tf, t0)):
                ideas.append({"ts": r["ts"], "side": "long" if r["direction"] > 0 else "short", "entry": _num(r["entry"]), "stop": _num(r["stop"]), "target": _num(r["target"]),
                              "taken": bool(r["taken"]), "category": r["category"], "reason": (r["reason"] or "")[:200], "strategy": fr.strategy_fr(r["strategy"]),
                              "judged": bool(r["resolved"] and r["filled"]), "r_net": _num(r["r_net"]), "outcome": r["exit_reason"] if r["resolved"] else None})
        symbols = sorted({k.split(":", 1)[1] for k in (src.kv_keys("candles:"))}) or [symbol]
        return {"meta": meta_of(st), "data": {"symbol": symbol, "tf": tf, "candles": candles, "ema20": ema(20), "ema50": ema(50), "zones": zones, "zones_ts": ov.get("ts"),
                                              "positions": positions, "trades": trades, "ideas": ideas, "symbols": symbols,
                                              "note": "Les zones sont celles que l'analyse détient réellement à cet instant (aucune n'est dessinée par l'interface). Les idées refusées sont jugées après coup sur les vraies bougies, frais déduits : ce n'est pas une prévision."}}

    # ------------------------------------------------------------------ page 5: risk
    @app.get("/api/d/risk")
    @guard
    def risk(_: str = S):
        now = _now()
        st = compute_state(src, cfg, now)
        status = src.kv("runtime.status") or {}
        view = src.kv("runtime.view") or {}
        lim = asdict(cfg.risk)
        acct = status.get("account") or {}
        eq = _num(acct.get("equity")) or 0.0
        day0, wk0 = _num(acct.get("day_start_equity")) or eq, _num(acct.get("week_start_equity")) or eq
        positions_ = view.get("positions") or []
        open_risk = sum(_num(x.get("risk_amount")) or 0.0 for x in positions_)
        gross = _num(acct.get("gross_exposure")) or sum(_num(x.get("notional")) or 0.0 for x in positions_)
        day_pnl = (eq - day0) if eq and day0 else None
        week_pnl = (eq - wk0) if eq and wk0 else None

        def gauge(label: str, value: float | None, limit: float, unit: str, hint: str, higher_is_worse: bool = True) -> dict[str, Any]:
            return {"label": label, "value": value, "limit": limit, "unit": unit, "hint": hint, "ratio": (None if value is None or not limit else round(value / limit, 4))}

        gauges = [
            gauge("Exposition totale", (gross / eq * 100) if eq else None, lim["max_gross_exposure_pct"], "% du capital", "Part du capital engagée dans des positions."),
            gauge("Risque ouvert (perte si tous les stops sont touchés)", (open_risk / eq * 100) if eq else None, lim["max_open_risk_pct"], "% du capital", "Somme des pertes possibles jusqu'aux stops."),
            gauge("Perte du jour", (max(0.0, -day_pnl) / day0 * 100) if day_pnl is not None and day0 else None, lim["daily_loss_limit_pct"], "% du capital", "Au-delà, le robot arrête de prendre de nouvelles positions."),
            gauge("Perte de la semaine", (max(0.0, -week_pnl) / wk0 * 100) if week_pnl is not None and wk0 else None, lim["weekly_loss_limit_pct"], "% du capital", "Limite hebdomadaire."),
            gauge("Drawdown actuel (recul depuis le plus haut)", abs(_num(acct.get("drawdown_pct")) or 0.0), lim["drawdown_halt_pct"], "%",
                  f"Revue à {lim['drawdown_review_pct']:g} %, arrêt de sécurité à {lim['drawdown_halt_pct']:g} %."),
            gauge("Positions simultanées", float(len(positions_)), float(lim["max_positions"]), "positions", "Nombre maximal de positions ouvertes en même temps."),
        ]
        per_pos = [{"symbol": x["symbol"], "risk_amount": _num(x.get("risk_amount")), "risk_pct": ((_num(x.get("risk_amount")) or 0) / eq * 100) if eq else None,
                    "limit_pct": lim["risk_hard_cap_pct"]} for x in positions_]
        markets_q = []
        for sym, m in (view.get("markets") or {}).items():
            markets_q.append({"symbol": sym, "data_ok": m.get("data_ok"), "score": _num(m.get("data_score")), "warnings": m.get("data_warnings") or [], "spread_pct": _num(m.get("spread_pct")),
                              "news_blocked": m.get("news_blocked")})
        health = status.get("health") or {}
        ws = health.get("websocket") or {}
        env = environment(status)
        prot = (status.get("paper_venue") or {}).get("protection") or {}
        if env["emulated_stops"]:
            stops_state = {"kind": "EMULE", "watching": st["freshness"] == "live", "blind": prot.get("blind") or [], "n_stops": len(prot.get("stops") or []),
                           "text": ("Les stops émulés sont surveillés par le robot à chaque cycle, sur des prix échantillonnés. " if st["freshness"] == "live" else "Le robot est arrêté : AUCUN stop n'est surveillé en ce moment. ")
                                   + "Aucune garantie de protection lorsque le robot est arrêté ou aveugle."}
        else:
            stops_state = {"kind": "SIMULE", "watching": st["freshness"] == "live", "blind": [], "n_stops": sum(1 for x in positions_ if x.get("stop") is not None),
                           "text": ("Les stops simulés sont évalués par le simulateur à chaque cycle du robot. " if st["freshness"] == "live" else "Le robot est arrêté : le simulateur n'évalue plus les stops. ")
                                   + "Aucun vrai ordre n'existe chez Kraken."}
        if positions_ and any(x.get("stop") is None and x.get("managed", True) for x in positions_):
            stops_state["text"] += " ATTENTION : au moins une position gérée n'a pas de stop."
        refusals: dict[str, dict[str, Any]] = {}
        for r in decisions_rows(300):
            for t in (r.get("rejects") or []):
                tr = fr.reject_fr(str(t))
                k = tr["fr"][:160]
                refusals.setdefault(k, {"fr": tr["fr"], "raw": tr["raw"], "translated": tr["translated"], "count": 0, "last_ts": r["ts"]})["count"] += 1
        top_ref = sorted(refusals.values(), key=lambda x: -x["count"])[:12]
        events = src.query("SELECT * FROM risk_events ORDER BY id DESC LIMIT 50") if src.table_exists("risk_events") else []
        modes = src.query("SELECT * FROM mode_changes ORDER BY id DESC LIMIT 20") if src.table_exists("mode_changes") else []
        fp_bot, fp_here = status.get("risk_limits_fingerprint"), cfg.risk.fingerprint()
        return {"meta": meta_of(st), "data": {
            "gauges": gauges, "per_position": per_pos, "limits": lim, "limits_match_bot": (fp_bot == fp_here) if fp_bot else None, "fingerprint_bot": fp_bot, "fingerprint_dashboard": fp_here,
            "risk_mode": fr.RISK_MODES.get(str((decisions_rows(1) or [{}])[0].get("risk_mode") or ""), None), "adaptive": view.get("adaptive"),
            "kill_switch": status.get("kill_switch"), "kill_file_present": st.get("kill_file_present"), "stops": stops_state,
            "data_quality": {"markets": markets_q, "feed_errors": health.get("feed_errors") or {}, "websocket": {k: ws.get(k) for k in ("connected", "reconnects", "last_message_age_s", "fresh_quotes", "valid_books", "last_error")} if ws else None,
                             "max_data_age_s": lim["max_data_age_s"]},
            "alerts": [{"ts": a.get("ts"), "level": a.get("level"), **fr.alert_fr(str(a.get("msg", "")))} for a in (src.kv("runtime.alerts", []) or [])[-20:]][::-1],
            "events": [{"ts": e["ts"], "level": e["level"], "kind": e["kind"], "detail": _json(e["detail"])} for e in events], "mode_changes": [{**m_, "metrics": _json(m_.get("metrics"))} for m_ in modes],
            "top_refusals": top_ref, "refusals_basis": "300 dernières décisions"}}

    # ------------------------------------------------------------------ page 6: journal
    @app.get("/api/d/journal")
    @guard
    def journal(limit: int = Query(80, ge=1, le=300), kinds: str | None = Query(None, max_length=120, pattern=r"^[a-z_,]+$"), level: str | None = Query(None, pattern=r"^(info|warn|error|critical)$"),
                q: str | None = Query(None, max_length=60), before_ts: int | None = Query(None, ge=0), analysis: bool = Query(False), _: str = S):
        st = compute_state(src, cfg)
        ev: list[dict[str, Any]] = []

        def add(ts: Any, kind: str, lvl: str, title: str, detail: str = "", tech: Any = None, translated: bool = True) -> None:
            if ts is not None:
                ev.append({"ts": int(ts), "kind": kind, "level": lvl, "title": title, "detail": detail, "technical": tech, "translated": translated})

        for a in src.query("SELECT * FROM audit ORDER BY id DESC LIMIT 300") if src.table_exists("audit") else []:
            d = _json(a["detail"])
            act = a["action"]
            if a["actor"] == "runtime" and act == "start":
                add(a["ts"], "demarrage", "info", "Démarrage du robot", f"Mode {fr.MODES.get((d or {}).get('mode', ''), (d or {}).get('mode', '?'))}, {len((d or {}).get('symbols') or [])} marchés.", a)
            elif a["actor"] == "runtime" and act == "stop":
                add(a["ts"], "arret", "info", "Arrêt du robot", f"Motif : {(d or {}).get('reason', 'non précisé')}", a)
            elif act.endswith("failed"):
                add(a["ts"], "erreur", "error", "Une commande a échoué", str((d or {}).get("error", "")), a)
            elif str(a["actor"]).startswith("api:") or act.startswith(("live", "kill", "control")):
                add(a["ts"], "securite", "warn", f"Action de supervision : {act}", f"par {a['actor']}", a)
            else:
                add(a["ts"], "autre", "info", f"{a['actor']} : {act}", json.dumps(d, ensure_ascii=False)[:200] if d else "", a, translated=False)
        for r in src.query("SELECT * FROM risk_events ORDER BY id DESC LIMIT 200") if src.table_exists("risk_events") else []:
            add(r["ts"], "securite", "warn" if r["level"] in ("warn", "warning") else (r["level"] if r["level"] in ("error", "critical") else "info"), f"Événement de sécurité : {r['kind']}", str(r["detail"] or ""), r, False)
        for m in src.query("SELECT * FROM mode_changes ORDER BY id DESC LIMIT 100") if src.table_exists("mode_changes") else []:
            add(m["ts"], "mode", "info", f"Changement de mode ({m['kind']}) : {m['old']} → {m['new']}", str(m["reason"] or ""), m, False)
        for t in src.query("SELECT * FROM trades ORDER BY id DESC LIMIT 200") if src.table_exists("trades") else []:
            er = fr.exit_reason_fr(t["exit_reason"])
            add(t["entry_ts"], "entree", "info", f"Entrée simulée — {t['symbol']}", f"{'Achat' if t['side'] == 'long' else 'Vente'} de {t['qty']:g} à {t['entry_px']:g} € ({fr.strategy_fr(t['strategy'])}).", t)
            lvl = "warn" if (er["raw"] or "").lower().startswith("stop") else "info"
            add(t["exit_ts"], "stop" if lvl == "warn" else "sortie", lvl, f"{'Stop déclenché' if lvl == 'warn' else 'Sortie simulée'} — {t['symbol']}",
                f"Sortie à {t['exit_px']:g} € ; résultat {t['pnl']:+.2f} € (frais compris) ; motif : {er['fr']}.", t, er["translated"])
        for o in src.query("SELECT * FROM orders WHERE status IN ('REJECTED','ERROR','FAILED','EXPIRED','CANCELED','CANCELLED') ORDER BY created_ts DESC LIMIT 100") if src.table_exists("orders") else []:
            bad = o["status"] in ("REJECTED", "ERROR", "FAILED")
            add(o["updated_ts"] or o["created_ts"], "rejet" if bad else "ordre", "error" if bad else "info", f"Ordre {str(o['status']).lower()} — {o['symbol']}", str(o.get("error") or ""), o, False)
        for a in src.kv("runtime.alerts", []) or []:
            tr = fr.alert_fr(str(a.get("msg", "")))
            msg = tr["raw"].lower()
            kind = "alerte"
            if "stale" in msg or "data" in msg and "old" in msg:
                kind = "donnees"
            elif "emulated stop" in msg:
                kind = "stop"
            elif any(w in msg for w in ("feed", "connect", "websocket", "timeout", "scan failed", "polling failed")):
                kind = "connexion"
            elif msg.startswith("closed "):
                kind = "sortie"
            add(a.get("ts"), kind, str(a.get("level") or "info"), tr["fr"], "", a, tr["translated"])
        for d in decisions_rows(300 if analysis else 120):
            if d["action"] == "NO_TRADE" and not analysis:
                continue
            ex = fr.explain_decision(d)
            k = "analyse" if d["action"] == "NO_TRADE" else "decision"
            add(d["ts"], k, "info", ex["title"], ex["summary"], {"id": d["id"], "regime": d.get("regime"), "rejects": d.get("rejects")}, True)
        ev = [e for e in ev if (not kinds or e["kind"] in kinds.split(",")) and (not level or e["level"] == level) and (not before_ts or e["ts"] < before_ts)
              and (not q or q.lower() in (e["title"] + " " + e["detail"]).lower())]
        ev.sort(key=lambda e: e["ts"], reverse=True)
        page = ev[:limit]
        return {"meta": meta_of(st), "data": {"items": page, "next_before_ts": page[-1]["ts"] if len(ev) > limit and page else None,
                                              "kinds": ["demarrage", "arret", "analyse", "decision", "entree", "sortie", "stop", "rejet", "connexion", "donnees", "securite", "mode", "alerte", "erreur", "ordre", "autre"],
                                              "limits_note": "Les épisodes passés de données périmées ou de coupure ne sont journalisés que s'ils ont déclenché une alerte ; le robot ne tient pas d'historique dédié."}}

    # ------------------------------------------------------------------ page 8: notifications (the ONLY writes: notify.db preferences + a test request)
    nfy = DashboardAccess(notify_paths(cfg).db)
    writes: list[float] = []

    def same_origin(request: Request) -> None:
        """Defence in depth on top of SameSite=Strict + JSON-only bodies: an explicit action header, and an Origin that is this very host when the browser sends one."""
        if request.headers.get("x-uqai-action") != "1":
            raise HTTPException(403, "requête non autorisée")
        origin = request.headers.get("origin")
        if origin and origin.split("://", 1)[-1].rstrip("/") != (request.headers.get("host") or ""):
            raise HTTPException(403, "origine refusée")

    def throttle() -> None:
        now = time.time()
        writes[:] = [t for t in writes if now - t < 60.0]
        if len(writes) >= 30:
            raise HTTPException(429, "trop de modifications : attendez une minute")
        writes.append(now)

    @app.get("/api/d/notifications")
    @guard
    def notifications(_: str = S):
        now = _now()
        st = compute_state(src, cfg, now)
        cats = [{"id": c.id, "label": c.label, "group": c.group, "group_label": ncat.GROUPS[c.group], "critical": c.critical, "description": c.description} for c in ncat.CATEGORIES]
        base = {"available": False, "reason": None, "categories": cats, "history": [], "counts": {}, "problems": 0, "channel": None, "notifier": None, "last_test": None}
        try:
            hb = nfy.kv("notifier") or {}
            enabled = nfy.enabled_map()
            hist = nfy.query("SELECT id, category, kind, severity, title, body, event_ts, created_ts, status, attempts, last_error, sent_ts, ambiguous FROM outbox ORDER BY id DESC LIMIT 100")
            counts = {r["status"]: r["c"] for r in nfy.query("SELECT status, COUNT(*) c FROM outbox GROUP BY status")}
            problems = nfy.query("SELECT COUNT(*) c FROM outbox WHERE status IN ('dead','expired','uncertain') AND created_ts > ?", (now - 7 * 86_400_000,))[0]["c"]
            test = nfy.query("SELECT id, created_ts, status, outbox_id, note FROM test_requests ORDER BY id DESC LIMIT 1")
        except NotifyUnavailable as e:
            base["reason"] = str(e)
            for c in base["categories"]:
                c["enabled"] = True
            return {"meta": meta_of(st), "data": base}
        for c in cats:
            c["enabled"] = enabled.get(c["id"], True)
        label = {c.id: c.label for c in ncat.CATEGORIES} | {ncat.TEST: "Test"}
        for h in hist:
            h["category_label"] = label.get(h["category"], h["category"])
            h["kind_label"] = "confirmé" if h["kind"] == "confirme" else "déduit"
            h["status_label"] = NOTIFY_STATUS_FR.get(h["status"], h["status"])
            h["title"], h["body"], h["last_error"] = nscrub(h["title"]), nscrub(h["body"])[:700], nscrub(h["last_error"] or "")
            h["ambiguous"] = bool(h["ambiguous"])
        age = (now - int(hb["ts"])) / 1000 if hb.get("ts") else None
        alive = age is not None and age < 3 * cfg.notify.poll_s + 30
        notifier = {"alive": alive, "age_s": None if age is None else round(age, 1), "last_error": nscrub(str(hb.get("last_error") or "")),
                    "paused": bool(hb.get("paused_until") and int(hb["paused_until"]) > now)}
        data = {**base, "available": True, "categories": cats, "history": hist, "counts": counts, "problems": problems, "notifier": notifier, "channel": hb.get("channel"),
                "last_test": (test[0] if test else None), "test_min_gap_s": nfy.MIN_TEST_GAP_MS // 1000}
        return {"meta": meta_of(st, {"notifier_alive": alive}), "data": data}

    @app.post("/api/d/notifications/prefs")
    def notifications_pref(body: PrefBody, request: Request, ip: str = S):
        same_origin(request)
        if not ncat.is_known(body.category):
            raise HTTPException(400, "catégorie inconnue")
        throttle()
        try:
            nfy.set_pref(body.category, body.enabled)
        except NotifyUnavailable as e:
            raise HTTPException(503, str(e)) from None
        alog(request, "notify_pref", category=body.category, enabled=body.enabled)
        return {"ok": True, "category": body.category, "enabled": body.enabled}

    @app.post("/api/d/notifications/test")
    def notifications_test(request: Request, ip: str = S):
        same_origin(request)
        throttle()
        try:
            tid = nfy.request_test()
        except ValueError as e:
            raise HTTPException(429, str(e)) from None
        except NotifyUnavailable as e:
            raise HTTPException(503, str(e)) from None
        alog(request, "notify_test", request_id=tid)
        return {"ok": True, "request_id": tid, "note": "Demande enregistrée : le processus `uqai notify` enverra le message dans quelques secondes (jamais ce tableau de bord)."}

    # ------------------------------------------------------------------ page 7: settings and connections
    @app.get("/api/d/settings")
    @guard
    def settings(_: str = S):
        now = _now()
        st = compute_state(src, cfg, now)
        status = src.kv("runtime.status") or {}
        view = src.kv("runtime.view") or {}
        env = environment(status)
        health = status.get("health") or {}
        ws = health.get("websocket") or {}
        start = src.one("SELECT ts FROM audit WHERE actor='runtime' AND action='start' ORDER BY id DESC LIMIT 1") if src.table_exists("audit") else None
        cur = (view.get("adaptive") or {}).get("mode") or status.get("adaptive_mode")
        modes = [{"key": k, "label": v[0], "description": v[1], "current": k == cur} for k, v in fr.ADAPTIVE.items()]
        conns = []
        conns.append({"name": "Base de données du robot", "ok": st["db_ok"], "detail": "lecture seule" if st["db_ok"] else (st.get("reason") or "indisponible")})
        conns.append({"name": "Robot (signe de vie)", "ok": st["freshness"] == "live", "detail": (f"dernier cycle il y a {fr.ago_fr(st['age_s'])}" if st.get("age_s") is not None else "aucun signe de vie")})
        if ws:
            conns.append({"name": "Flux de prix en direct (WebSocket)", "ok": bool(ws.get("connected")) and st["freshness"] == "live",
                          "detail": f"{ws.get('fresh_quotes', '?')} cotations fraîches, {ws.get('reconnects', 0)} reconnexion(s)" + (f", dernière erreur : {ws['last_error']}" if ws.get("last_error") else "")})
        fe = health.get("feed_errors") or {}
        conns.append({"name": "Flux de données de marché (REST)", "ok": not fe, "detail": "aucune erreur" if not fe else f"erreurs sur {len(fe)} marché(s)"})
        nw = status.get("news")
        if nw is not None:
            conns.append({"name": "Actualités", "ok": not (nw or {}).get("last_error"), "detail": str((nw or {}).get("last_error") or "ok")})
        dv = health.get("derivs")
        if dv is not None:
            conns.append({"name": "Données dérivés (lecture seule)", "ok": not (dv or {}).get("last_error"), "detail": str((dv or {}).get("last_error") or f"{(dv or {}).get('refreshes', '?')} rafraîchissements")})
        strategies = [{"id": s["strategy"], "name": fr.strategy_fr(s["strategy"]), "state": s.get("state"), "reason": s.get("reason"), "missing_data": s.get("missing_data")} for s in (view.get("strategies") or [])]
        return {"meta": meta_of(st), "data": {
            "mode": status.get("mode"), "mode_fr": fr.MODES.get(status.get("mode") or "", status.get("mode") or "inconnu"), "environment": env, "capital_sim": float(cfg.runtime.starting_equity_paper),
            "strategies": strategies, "strategies_note": ("Le « Breakout Long figé » n'est pas exécuté par ce robot : il appartient à un test avant indépendant (module de recherche), non connecté au moteur. "
                                                         "Les stratégies ci-dessus sont celles du moteur multi-stratégies."),
            "connections": conns, "last_sync_ts": st.get("heartbeat_ts"), "version": __version__, "last_start_ts": start["ts"] if start else None, "adaptive_modes": modes,
            "adaptive_since": (view.get("adaptive") or {}).get("since"), "symbols": status.get("active_symbols") or [],
            "cycle_s": cfg.runtime.cycle_s, "risk_fingerprint": cfg.risk.fingerprint(),
            "readonly_note": "Ce tableau de bord est en lecture seule : aucun paramètre n'est modifiable ici. Les réglages se changent dans le fichier de configuration puis le robot est redémarré ; "
                             "chaque démarrage est journalisé. Les limites de risque ne peuvent être modifiées ni par une stratégie, ni par une IA, ni depuis cette interface.",
            "live_notice": "Le trading réel n'est ni activable ni demandable depuis cette interface."}}

    return app
