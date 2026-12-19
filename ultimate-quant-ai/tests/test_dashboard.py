"""Tableau de bord personnel : lecture seule, authentification, fraîcheur des données, exactitude des chiffres, explications fidèles, isolation du moteur.

Les bases utilisées ici sont fabriquées par ces tests (positions, trades, décisions SYNTHÉTIQUES) : elles servent à vérifier que le tableau de bord affiche
exactement ce qui est écrit dans la base du robot, jamais à illustrer une performance."""
from __future__ import annotations

import ast
import dataclasses as dc
import hashlib
import json
import re
import subprocess
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from uqai.api import dashboard as dash
from uqai.api import explain_fr as fr
from uqai.api.dashboard import create_dashboard_app
from uqai.config import Config
from uqai.data.db import Database
from uqai.ops.paths import paths

TOKEN = "correct-horse-battery-staple"
ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "src" / "uqai" / "api" / "dashboard_static"
EMULATED_TEXT = "STOP ÉMULÉ — Aucune garantie de protection lorsque le robot est arrêté ou aveugle."
GET_ROUTES = ["/api/d/ping", "/api/d/overview", "/api/d/markets", "/api/d/decisions", "/api/d/positions", "/api/d/history", "/api/d/risk", "/api/d/journal", "/api/d/settings", "/api/d/chart"]


def now_ms() -> int:
    return int(time.time() * 1000)


def cfg_for(tmp_path: Path) -> Config:
    base = Config()
    return dc.replace(base, runtime=dc.replace(base.runtime, data_dir=str(tmp_path)))


def build_db(tmp_path: Path, *, age_s: float | None = 5.0, venue: str | None = "paper", trades: bool = True, positions: bool = True, errors: int = 0, ready: bool = True,
             kill: bool = False, fingerprint: str | None = None) -> Database:
    """Write into SQLite exactly the keys and tables the real runtime publishes (see ops/runtime.py)."""
    cfg = cfg_for(tmp_path)
    p = paths(cfg)
    p.root.mkdir(parents=True, exist_ok=True)
    db = Database(p.db)
    now = now_ms()
    if age_s is not None:
        db.kv_set("runtime.heartbeat", {"ts": now - int(age_s * 1000), "cycles": 42, "mode": "paper"})
    status = {"mode": "paper", "ready": ready, "running": True, "now": now, "entries_paused": False, "adaptive_mode": "CONSERVATIVE", "active_symbols": ["BTC/EUR", "ETH/EUR"],
              "risk_limits_fingerprint": fingerprint or cfg.risk.fingerprint(), "kill_switch": None,
              "health": {"cycles": 42, "consecutive_errors": errors, "last_error": "boom" if errors else None, "feed_errors": {}, "websocket": {"connected": True, "reconnects": 0, "last_message_age_s": 0.4, "fresh_quotes": 2, "valid_books": 2}},
              "account": {"equity": 302.0, "cash": 250.0, "certain": True, "positions": 2 if positions else 0, "drawdown_pct": 0.5, "peak_equity": 303.5, "day_start_equity": 300.0,
                          "week_start_equity": 300.0, "realized_day": 1.0, "realized_week": 1.5, "gross_exposure": 52.0 if positions else 0.0}}
    if venue == "cli":
        status["paper_venue"] = {"venue": "kraken-cli-paper", "simulated": True, "protection": {"kind": "EMULATED", "guaranteed": False, "blind": ["ETH/EUR"], "note": "x", "stops": [
            {"stop_id": "g1", "symbol": "BTC/EUR", "trigger": 79000.0, "qty": 0.0003, "state": "ARMED", "kind": "EMULATED", "blind": False, "guaranteed": False},
            {"stop_id": "g2", "symbol": "ETH/EUR", "trigger": 2500.0, "qty": 0.01, "state": "ARMED", "kind": "EMULATED", "blind": True, "guaranteed": False}]}}
    elif venue == "paper":
        status["paper_venue"] = {"venue": "paper", "simulated": True, "protection": {"kind": "SIMULATED", "guaranteed": False, "stops": [], "blind": []}}
    db.kv_set("runtime.status", status)
    view_positions = [
        {"symbol": "BTC/EUR", "side": "LONG", "qty": 0.0003, "entry": 82000.0, "mark": 83000.0, "stop": 79000.0, "targets": [], "strategy": "trend_pullback", "managed": True,
         "opened_ts": now - 3600_000, "unrealized": 0.30, "notional": 24.9, "fees": 0.06, "risk_amount": 0.9},
        {"symbol": "ETH/EUR", "side": "LONG", "qty": 0.01, "entry": 2600.0, "mark": 2590.0, "stop": 2500.0, "targets": [], "strategy": "breakout", "managed": True,
         "opened_ts": now - 7200_000, "unrealized": -0.10, "notional": 25.9, "fees": 0.06, "risk_amount": 1.0}] if positions else []
    db.kv_set("runtime.view", {"ts": now, "positions": view_positions, "adaptive": {"mode": "CONSERVATIVE", "since": now - 600_000},
                               "markets": {"BTC/EUR": {"regime": "trend_up", "regime_confidence": 0.8, "phase": "confirmation", "spread_pct": 0.02, "data_ok": True, "data_score": 1.0, "data_warnings": [], "price": 83000.0},
                                           "ETH/EUR": {"regime": "range", "regime_confidence": 0.6, "phase": "none", "spread_pct": 0.03, "data_ok": False, "data_score": 0.6, "data_warnings": ["4h: price jump"], "price": 2590.0}},
                               "opportunities": [{"symbol": "ETH/EUR", "strategy": "breakout", "direction": 1, "score": 0.6, "net_rr": 0.9, "accepted": False, "rejects": ["zzz regle inconnue"], "rationale": "x"}],
                               "strategies": [{"strategy": "breakout", "state": "ACTIVE", "reason": "ok", "missing_data": []}],
                               "universe": {"eligible": 3, "scanned": 5, "deep": ["BTC/EUR", "ETH/EUR"], "top": [{"symbol": "BTC/EUR", "score": 40.0, "phase": "none", "reasons": ["volume 0.6"], "excluded": None, "age_s": 60}, {"symbol": "ETH/EUR", "score": 30.0, "phase": "none", "reasons": [], "excluded": None, "age_s": 60}, {"symbol": "ADA/EUR", "score": 12.0, "phase": "none", "reasons": [], "excluded": None, "age_s": 60}], "excluded_sample": {"PEPE/EUR": "24h volume 10 < 500,000"}, "errors": {}, "last_refresh": now - 60_000},
                               "last_cycle": {"signals": 1, "skipped": 0, "notes": []}})
    db.kv_set("runtime.equity", [[now - (10 - i) * 3600_000, 300.0 + i * 0.2] for i in range(10)])
    db.kv_set("runtime.alerts", [{"ts": now - 5000, "level": "warn", "msg": "universe scan failed: Timeout"}])
    db.kv_set("candles:BTC/EUR", {"15m": [[now - (96 - i) * 900_000, 80000 + i * 30, 80100 + i * 30, 79900 + i * 30, 80000 + i * 31, 5.0] for i in range(96)]})
    # decisions: one that mixes a known and an unknown refusal, one plain NO_TRADE
    for sym, action, rej in (("ETH/EUR", "NO_TRADE", ["short not available on this instrument (spot)", "zzz regle inconnue"]), ("BTC/EUR", "NO_TRADE", [])):
        db.execute("INSERT INTO decisions(ts,symbol,action,strategy,score,p_est,expectancy_r,cost_r,mode,adaptive_mode,risk_mode,regime,justification,invalidation,rejects,inputs,order_ids) "
                   "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                   (now - 2000, sym, action, None, 0.0, None, None, None, "paper", "CONSERVATIVE", "NORMAL", "trend_up", "every candidate was rejected" if rej else "no strategy produced a signal", "",
                    json.dumps(rej), json.dumps({"price": 83000.0, "spread_pct": 0.02, "dq": 1.0, "phase": "confirmation", "mtf": {"micro": 0.1, "signal": 0.2, "macro": 0.6}, "regime_conf": 0.8}), "[]"))
    if trades:
        rows = [("BTC/EUR", "trend_pullback", "long", 80000.0, 81500.0, 0.0003, 0.40, 0.06, "take_profit"),
                ("ETH/EUR", "breakout", "long", 3000.0, 2940.0, 0.008, -0.55, 0.05, "stop"),
                ("XRP/EUR", "momentum", "long", 2.1, 2.16, 12.0, 0.65, 0.07, "time_exit")]
        for i, (sym, strat, side, e, x, q, pnl, fees, why) in enumerate(rows, 1):
            db.execute("INSERT INTO trades(symbol,strategy,side,entry_ts,exit_ts,entry_px,exit_px,qty,pnl,fees,r_mult,risk_amt,regime,mode,exit_reason) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                       (sym, strat, side, now - (10 - i) * 3600_000 * 24, now - (10 - i) * 3600_000 * 24 + 7200_000, e, x, q, pnl, fees, 0.5, 0.9, "trend_up", "paper", why))
            db.execute("INSERT INTO fills(trade_id,order_id,symbol,side,qty,price,fee,ts,liquidity) VALUES(?,?,?,?,?,?,?,?,?)", (i, f"o{i}", sym, "buy", q, e, fees / 2, now - (10 - i) * 3600_000 * 24, "taker"))
    db.execute("INSERT INTO risk_events(ts,level,kind,detail) VALUES(?,?,?,?)", (now - 3000, "warn", "stale_data", json.dumps({"symbol": "ETH/EUR"})))
    db.execute("INSERT INTO audit(ts,actor,action,detail) VALUES(?,?,?,?)", (now - 50_000, "runtime", "start", json.dumps({"mode": "paper"})))
    if kill:
        p.kill.write_text(json.dumps({"ts": now, "reason": "test", "actor": "t", "policy": "x"}))
    return db


class Env:
    def __init__(self, tmp_path: Path, **kw):
        self.tmp = tmp_path
        self.cfg = cfg_for(tmp_path)
        self.db = build_db(tmp_path, **kw)
        p = paths(self.cfg)
        p.token.write_text(hashlib.sha256(TOKEN.encode()).hexdigest())
        self.app = create_dashboard_app(self.cfg, allowed_hosts=["testserver"])
        self.client = TestClient(self.app)

    def login(self, client: TestClient | None = None) -> TestClient:
        c = client or self.client
        r = c.post("/auth/login", json={"token": TOKEN})
        assert r.status_code == 200, r.text
        return c

    def get(self, path: str, **params):
        r = self.login().get(path, params=params)
        return r

    def data(self, path: str, **params):
        r = self.get(path, **params)
        assert r.status_code == 200, (path, r.text)
        return r.json()


@pytest.fixture
def env(tmp_path):
    e = Env(tmp_path)
    yield e
    e.db.close()


def make_env(tmp_path, **kw) -> Env:
    return Env(tmp_path, **kw)


# --------------------------------------------------------------------------- authentification et accès
@pytest.mark.parametrize("path", GET_ROUTES)
def test_every_data_route_requires_a_session(env, path):
    assert env.client.get(path).status_code == 401
    assert env.client.get(path, headers={"Authorization": f"Bearer {TOKEN}"}).status_code == 401       # un jeton « Bearer » n'ouvre pas ce tableau de bord
    assert env.client.get(path, cookies={"uqai_session": "forge.forge"}).status_code == 401


def test_login_rejects_bad_token_and_accepts_the_real_one(env):
    assert env.client.post("/auth/login", json={"token": "wrong-token-123"}).status_code == 401
    assert env.client.post("/auth/login", json={"token": "x"}).status_code == 422                       # trop court : refusé avant toute comparaison
    r = env.client.post("/auth/login", json={"token": TOKEN})
    assert r.status_code == 200
    assert env.client.get("/auth/me").json() == {"authenticated": True}
    env.client.post("/auth/logout")
    assert env.client.get("/auth/me").json() == {"authenticated": False}


def test_login_without_a_configured_token_is_refused(tmp_path):
    e = make_env(tmp_path)
    paths(e.cfg).token.unlink()
    assert e.client.post("/auth/login", json={"token": TOKEN}).status_code == 503
    e.db.close()


def test_five_failures_lock_the_login_even_for_the_right_token(env):
    for _ in range(5):
        assert env.client.post("/auth/login", json={"token": "bad-token-12345"}).status_code == 401
    assert env.client.post("/auth/login", json={"token": TOKEN}).status_code == 429


def test_session_cookie_flags_and_secure_only_over_https(env):
    r = env.client.post("/auth/login", json={"token": TOKEN})
    c = r.headers["set-cookie"].lower()
    assert "httponly" in c and "samesite=strict" in c and "secure" not in c.replace("samesite", "")
    https = TestClient(env.app, base_url="https://testserver")
    c2 = https.post("/auth/login", json={"token": TOKEN}).headers["set-cookie"].lower()
    assert "secure" in c2 and "httponly" in c2
    assert "strict-transport-security" in https.get("/healthz").headers


def test_forwarded_proto_is_ignored_unless_the_proxy_is_trusted(tmp_path):
    e = make_env(tmp_path)
    h = {"x-forwarded-proto": "https"}
    assert "secure" not in e.client.post("/auth/login", json={"token": TOKEN}, headers=h).headers["set-cookie"].lower().replace("samesite", "")
    trusted = TestClient(create_dashboard_app(e.cfg, allowed_hosts=["testserver"], trust_proxy=True))
    assert "secure" in trusted.post("/auth/login", json={"token": TOKEN}, headers=h).headers["set-cookie"].lower()
    e.db.close()


def test_tampered_and_expired_sessions_are_rejected(tmp_path):
    e = make_env(tmp_path)
    e.login()
    ck = e.client.cookies.get("uqai_session")
    body, sig = ck.rsplit(".", 1)
    forged = TestClient(e.app)
    assert forged.get("/api/d/ping", cookies={"uqai_session": body + "." + ("0" * len(sig))}).status_code == 401
    short = TestClient(create_dashboard_app(e.cfg, allowed_hosts=["testserver"], session_ttl_s=-5))
    short.post("/auth/login", json={"token": TOKEN})
    assert short.get("/api/d/ping").status_code == 401
    e.db.close()


def test_host_header_allow_list(env):
    assert env.client.get("/healthz", headers={"host": "evil.example"}).status_code == 400


def test_security_headers_and_no_store(env):
    r = env.client.get("/")
    csp = r.headers["content-security-policy"]
    assert "script-src 'self'" in csp and "unsafe-inline" not in csp and "frame-ancestors 'none'" in csp
    assert r.headers["x-frame-options"] == "DENY" and r.headers["x-content-type-options"] == "nosniff"
    assert env.login().get("/api/d/ping").headers["cache-control"] == "no-store"


def test_access_log_records_logins_and_sensitive_reads_but_never_the_token(env):
    env.client.post("/auth/login", json={"token": "bad-token-12345"})
    env.login()
    env.client.get("/api/d/journal")
    env.client.get("/api/d/overview")
    log = (paths(env.cfg).root / "dashboard_access.log").read_text()
    events = [json.loads(x)["event"] for x in log.splitlines()]
    assert "login_fail" in events and "login_ok" in events and "read_sensitive" in events
    assert TOKEN not in log and "bad-token-12345" not in log and hashlib.sha256(TOKEN.encode()).hexdigest() not in log


# --------------------------------------------------------------------------- lecture seule
WRITE_ROUTES = {("POST", "/auth/login"), ("POST", "/auth/logout"), ("POST", "/api/d/notifications/prefs"), ("POST", "/api/d/notifications/test")}


def test_only_get_routes_exist_besides_login_logout_and_the_two_notification_routes(env):
    """La liste des routes d'écriture est EXACTE : tout ajout doit être décidé ici. Les deux routes de notification n'écrivent que dans notify.db (voir test_notify_dashboard)."""
    seen = set()
    for r in env.app.routes:
        methods = getattr(r, "methods", None) or set()
        for m in methods - {"GET", "HEAD"}:
            assert (m, r.path) in WRITE_ROUTES, (m, r.path)
            seen.add((m, r.path))
    assert seen == WRITE_ROUTES


@pytest.mark.parametrize("path", GET_ROUTES)
def test_write_verbs_are_refused_on_data_routes(env, path):
    c = env.login()
    for verb in ("post", "put", "patch", "delete"):
        assert getattr(c, verb)(path).status_code == 405


def _snapshot(db: Database) -> dict:
    out = {}
    for row in db.query("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"):
        t = row["name"]
        out[t] = [tuple(r.values()) for r in db.query(f"SELECT * FROM {t}")]
    return out


def test_requests_never_write_to_the_bots_database_and_do_not_block_the_bot(env):
    before = _snapshot(env.db)
    for p in GET_ROUTES:
        env.data(p)
    env.data("/api/d/decisions", limit=1)
    env.data("/api/d/history", kind="fills")
    assert _snapshot(env.db) == before
    env.db.execute("INSERT INTO audit(ts,actor,action,detail) VALUES(?,?,?,?)", (now_ms(), "bot", "still-writes", "{}"))      # le robot peut écrire pendant que le tableau de bord lit
    assert env.db.query("SELECT COUNT(*) n FROM audit WHERE action='still-writes'")[0]["n"] == 1


def test_the_sources_connection_cannot_write(env):
    src = dash.Source(paths(env.cfg).db)
    with pytest.raises(dash.SourceError):
        src.query("INSERT INTO audit(ts,actor,action,detail) VALUES(1,'x','y','z')")
    with pytest.raises(dash.SourceError):
        src.query("DELETE FROM trades")
    assert src.one("SELECT COUNT(*) n FROM trades")["n"] == 3


# --------------------------------------------------------------------------- fraîcheur et états du robot
def test_live_state(env):
    j = env.data("/api/d/overview")
    assert j["meta"]["freshness"] == "live" and j["meta"]["bot_state"] == "actif"
    assert j["data"]["state"]["label"] == "Actif"


def test_stale_data_is_labelled_old_and_the_robot_stopped(tmp_path):
    e = make_env(tmp_path, age_s=7 * 86400)
    j = e.data("/api/d/overview")
    assert j["meta"]["freshness"] == "stale" and j["meta"]["bot_state"] == "arrete"
    assert j["data"]["state"]["label"] == "Arrêté" and "il y a" in j["meta"]["reason"]
    assert any("ne sont pas la situation actuelle" in n or "image de ce moment" in n or "dernier cycle" in n for n in j["data"]["notes"] + [j["data"]["activity"]["headline"]] + j["data"]["activity"]["lines"])
    assert e.data("/api/d/positions")["meta"]["freshness"] == "stale"                  # toutes les pages portent la même fraîcheur
    e.db.close()


def test_never_started_robot_is_unknown_not_live(tmp_path):
    e = make_env(tmp_path, age_s=None)
    j = e.data("/api/d/overview")
    assert j["meta"]["freshness"] == "unknown" and j["meta"]["bot_state"] == "inconnu"
    e.db.close()


def test_missing_database_gives_503_unavailable_and_no_numbers(tmp_path):
    cfg = cfg_for(tmp_path)
    paths(cfg).token.write_text(hashlib.sha256(TOKEN.encode()).hexdigest())
    c = TestClient(create_dashboard_app(cfg, allowed_hosts=["testserver"]))
    c.post("/auth/login", json={"token": TOKEN})
    ping = c.get("/api/d/ping")                                           # léger : l'en-tête doit pouvoir afficher « indisponible », il répond donc 200 avec cet état
    assert ping.status_code == 200 and ping.json()["meta"]["freshness"] == "unavailable" and ping.json()["meta"]["db_ok"] is False
    for p in GET_ROUTES[1:]:
        r = c.get(p)
        assert r.status_code == 503, p
        assert r.json()["meta"]["freshness"] == "unavailable" and r.json()["data"] is None


def test_corrupt_database_is_unavailable_not_a_crash(tmp_path):
    cfg = cfg_for(tmp_path)
    p = paths(cfg)
    p.root.mkdir(parents=True, exist_ok=True)
    p.db.write_bytes(b"this is not sqlite" * 50)
    p.token.write_text(hashlib.sha256(TOKEN.encode()).hexdigest())
    c = TestClient(create_dashboard_app(cfg, allowed_hosts=["testserver"]))
    c.post("/auth/login", json={"token": TOKEN})
    assert c.get("/api/d/overview").status_code == 503


@pytest.mark.parametrize("kw,state", [({"kill": True}, "urgence"), ({"errors": 4}, "erreur"), ({"ready": False}, "attente")])
def test_bot_state_classification(tmp_path, kw, state):
    e = make_env(tmp_path, **kw)
    assert e.data("/api/d/ping")["meta"]["bot_state"] == state
    e.db.close()


def test_pages_work_when_the_database_has_no_runtime_keys_at_all(tmp_path):
    cfg = cfg_for(tmp_path)
    p = paths(cfg)
    p.root.mkdir(parents=True, exist_ok=True)
    Database(p.db).close()
    p.token.write_text(hashlib.sha256(TOKEN.encode()).hexdigest())
    c = TestClient(create_dashboard_app(cfg, allowed_hosts=["testserver"]))
    c.post("/auth/login", json={"token": TOKEN})
    for path in GET_ROUTES:
        assert c.get(path).status_code == 200, path


# --------------------------------------------------------------------------- exactitude des chiffres
def test_trade_stats_match_a_hand_computation():
    rows = [{"pnl": 0.40, "fees": 0.06}, {"pnl": -0.55, "fees": 0.05}, {"pnl": 0.65, "fees": 0.07}]
    s = dash.trade_stats(rows)
    assert s["n"] == 3 and s["wins"] == 2 and s["losses"] == 1
    assert s["win_rate_pct"] == pytest.approx(66.7, abs=0.05)
    assert s["pnl_net"] == pytest.approx(0.50) and s["fees"] == pytest.approx(0.18)
    assert s["profit_factor"] == pytest.approx(1.05 / 0.55, abs=0.001)
    assert s["expectancy"] == pytest.approx(0.50 / 3, abs=1e-3)
    assert dash.trade_stats([])["win_rate_pct"] is None and dash.trade_stats([])["profit_factor"] is None


def test_drawdown_is_a_positive_percentage_from_the_running_peak():
    d = dash.drawdown_stats([[1, 100.0], [2, 110.0], [3, 99.0], [4, 105.0], [5, 108.0]])
    assert d["max_pct"] == pytest.approx(10.0, abs=0.01)              # 110 -> 99
    assert d["current_pct"] == pytest.approx((1 - 108 / 110) * 100, abs=0.01)
    assert dash.drawdown_stats([[1, 100.0], [2, 101.0]])["max_pct"] == 0.0


def test_overview_numbers_come_from_the_database(env):
    d = env.data("/api/d/overview")["data"]
    assert d["capital"]["start"] == env.cfg.runtime.starting_equity_paper == 300.0
    assert d["capital"]["equity"] == 302.0
    assert d["capital"]["pnl"] == pytest.approx(2.0) and d["capital"]["pnl_pct"] == pytest.approx(2 / 300 * 100, abs=0.01)
    assert d["positions_open"] == 2
    assert d["trades"]["n"] == 3 and d["trades"]["pnl_net"] == pytest.approx(0.50)
    assert d["drawdown"]["current_pct"] == 0.5
    assert len(d["equity_series"]) == 10 and d["equity_series"][-1][1] == pytest.approx(301.8)


def test_environment_is_paper_exchange_or_cli_paper_and_never_invented(tmp_path):
    a = make_env(tmp_path / "a", venue="paper")
    assert a.data("/api/d/overview")["data"]["environment"]["key"] == "paper_exchange" and a.data("/api/d/overview")["data"]["environment"]["inferred"] is False
    b = make_env(tmp_path / "b", venue="cli")
    assert b.data("/api/d/overview")["data"]["environment"]["key"] == "kraken_cli_paper"
    c = make_env(tmp_path / "c", venue=None)                            # ancienne base : environnement déduit, et dit comme tel
    env_c = c.data("/api/d/overview")["data"]["environment"]
    assert env_c["key"] == "paper_exchange" and env_c["inferred"] is True
    for x in (a, b, c):
        x.db.close()


def test_open_positions_and_their_stop_labels(tmp_path):
    cli = make_env(tmp_path / "cli", venue="cli")
    d = cli.data("/api/d/positions")["data"]
    assert d["stop_banner"].startswith(EMULATED_TEXT)
    by = {p["symbol"]: p for p in d["open"]}
    assert by["BTC/EUR"]["stop"]["kind"] == "EMULE" and by["BTC/EUR"]["stop"]["label"] == EMULATED_TEXT
    assert by["BTC/EUR"]["stop"]["guaranteed"] is False
    assert "AVEUGLE" in by["ETH/EUR"]["stop"]["label"] and by["ETH/EUR"]["stop"]["blind"] is True     # le robot est aveugle sur ETH : dit explicitement
    assert by["BTC/EUR"]["entry"] == 82000.0 and by["BTC/EUR"]["mark"] == 83000.0 and by["BTC/EUR"]["pnl"] == 0.30 and by["BTC/EUR"]["fees"] == 0.06
    assert by["BTC/EUR"]["held_s"] == pytest.approx(3600, abs=60)
    sim = make_env(tmp_path / "sim", venue="paper")
    d2 = sim.data("/api/d/positions")["data"]
    assert {p["stop"]["kind"] for p in d2["open"]} == {"SIMULE"} and all("STOP SIMULÉ" in p["stop"]["label"] and p["stop"]["guaranteed"] is False for p in d2["open"])
    assert EMULATED_TEXT not in json.dumps(d2)                         # la mention « émulé » ne s'applique qu'à la venue Kraken CLI Paper
    for x in (cli, sim):
        x.db.close()


def test_closed_trade_history_filters_and_totals(env):
    j = env.data("/api/d/history", kind="trades")["data"]
    assert j["total"] == 3 and {i["symbol"] for i in j["items"]} == {"BTC/EUR", "ETH/EUR", "XRP/EUR"}
    assert j["stats"]["pnl_net"] == pytest.approx(0.50)
    eth = env.data("/api/d/history", kind="trades", symbol="ETH/EUR")["data"]
    assert eth["total"] == 1 and eth["items"][0]["pnl"] == -0.55 and eth["items"][0]["stop_type"].startswith("non enregistré")      # la nature du stop n'est PAS inventée
    assert eth["items"][0]["invested"] == pytest.approx(3000.0 * 0.008)
    recent = env.data("/api/d/history", kind="trades", from_ts=now_ms() - int(7.5 * 86400_000))["data"]
    assert recent["total"] == 1                                                        # filtre par période
    page = env.data("/api/d/history", kind="trades", limit=2, offset=2)["data"]
    assert len(page["items"]) == 1
    fills = env.data("/api/d/history", kind="fills")["data"]
    assert fills["total"] == 3 and fills["items"][0]["value"] == pytest.approx(fills["items"][0]["qty"] * fills["items"][0]["price"])


def test_markets_statuses_and_prices_are_not_invented(env):
    items = {i["symbol"]: i for i in env.data("/api/d/markets")["data"]["items"]}
    assert items["BTC/EUR"]["price"] == 83000.0 and items["ETH/EUR"]["price"] == 2590.0
    assert items["ETH/EUR"]["status"] == "surveille" and items["ETH/EUR"]["signal"]["accepted"] is False       # analysé en détail, signal refusé
    assert items["ADA/EUR"]["status"] == "ignore" and items["ADA/EUR"]["price"] is None and "classement" in items["ADA/EUR"]["exclusion_reason"]
    assert items["PEPE/EUR"]["status"] == "exclu" and items["PEPE/EUR"]["price"] is None            # exclu : aucun prix inventé
    assert "volume" in items["PEPE/EUR"]["exclusion_reason"]
    assert items["BTC/EUR"]["status"] == "surveille" and items["BTC/EUR"]["spark"]


def test_risk_page_gauges_and_limits_match_config_and_flag_a_fingerprint_mismatch(tmp_path):
    e = make_env(tmp_path)
    d = e.data("/api/d/risk")["data"]
    g = {x["label"]: x for x in d["gauges"]}
    assert d["limits_match_bot"] is True
    sim = next(v for k, v in g.items() if k.startswith("Positions simultanées"))
    assert sim["value"] == 2 and sim["limit"] == e.cfg.risk.max_positions
    assert {p["symbol"] for p in d["per_position"]} == {"BTC/EUR", "ETH/EUR"}
    assert d["data_quality"]["markets"] and d["stops"]["kind"] == "SIMULE"
    e.db.close()
    other = make_env(tmp_path / "o", fingerprint="deadbeef")
    assert other.data("/api/d/risk")["data"]["limits_match_bot"] is False                      # limites affichées ≠ limites appliquées : signalé
    other.db.close()


def test_risk_page_for_cli_venue_reports_blind_stops(tmp_path):
    e = make_env(tmp_path, venue="cli")
    s = e.data("/api/d/risk")["data"]["stops"]
    assert s["kind"] == "EMULE" and s["blind"] == ["ETH/EUR"] and "Aucune garantie" in s["text"]
    e.db.close()


def test_settings_page_shows_the_four_modes_and_no_secret(env):
    d = env.data("/api/d/settings")["data"]
    assert [m["key"] for m in d["adaptive_modes"]] == ["CONSERVATIVE", "NORMAL", "HIGH_OPPORTUNITY", "DEFENSIVE"]
    assert [m["key"] for m in d["adaptive_modes"] if m["current"]] == ["CONSERVATIVE"]
    assert d["capital_sim"] == 300.0 and d["version"]
    assert "lecture seule" in d["readonly_note"] and "réel" in d["live_notice"]
    assert "Breakout Long" in d["strategies_note"]                                           # le test avant figé n'est pas exécuté par ce robot : dit explicitement


def test_journal_merges_sources_filters_and_searches(env):
    j = env.data("/api/d/journal", limit=100)["data"]
    kinds = {i["kind"] for i in j["items"]}
    assert {"demarrage", "securite", "connexion"} <= kinds and ({"sortie", "entree", "stop"} & kinds)       # « universe scan failed » = problème de connexion
    assert [i["ts"] for i in j["items"]] == sorted((i["ts"] for i in j["items"]), reverse=True)
    assert all(i["kind"] != "analyse" for i in j["items"])                                # les « aucune transaction » sont masqués par défaut
    with_an = env.data("/api/d/journal", limit=100, analysis=True)["data"]["items"]
    assert len(with_an) > len(j["items"])
    only = env.data("/api/d/journal", kinds="securite")["data"]["items"]
    assert only and all(i["kind"] == "securite" for i in only)
    hit = env.data("/api/d/journal", q="stale_data")["data"]["items"]
    assert hit and all("stale_data" in json.dumps(i, ensure_ascii=False).lower() for i in hit)
    assert env.data("/api/d/journal", level="error")["data"]["items"] == [] or all(i["level"] == "error" for i in env.data("/api/d/journal", level="error")["data"]["items"])


# --------------------------------------------------------------------------- explications en français : fidèles aux traces
def test_decision_explanations_come_from_the_trace_and_flag_what_is_missing(env):
    items = env.data("/api/d/decisions")["data"]["items"]
    eth = next(i for i in items if i["title"].startswith("ETH/EUR"))
    assert eth["final"] == "Aucune transaction" and eth["simulated"] is True
    kos = {k["raw"]: k for k in eth["ko"]}
    assert kos["short not available on this instrument (spot)"]["translated"] is True
    assert kos["zzz regle inconnue"]["translated"] is False and kos["zzz regle inconnue"]["fr"] == "zzz regle inconnue"      # jamais embelli ni deviné
    assert any("n'est pas enregistré" in m or "pas enregistré" in m for m in eth["missing"])
    assert eth["indicators"] and eth["summary"]
    btc = next(i for i in items if i["title"].startswith("BTC/EUR"))
    assert [k["raw"] for k in btc["ko"]] == ["no strategy produced a signal"] and btc["ko"][0]["translated"] is True and "Aucune stratégie" in btc["summary"]
    assert env.data("/api/d/decisions", symbol="ETH/EUR")["data"]["items"][0]["title"].startswith("ETH/EUR")
    assert env.data("/api/d/decisions", action="LONG")["data"]["items"] == []


def test_activity_narrative_is_built_from_real_state_and_lists_its_sources(env, tmp_path):
    a = env.data("/api/d/overview")["data"]["activity"]
    text = " ".join(a["lines"])
    assert "2 position" in text or "position" in text.lower()
    assert a["basis"] and all(b.startswith(("runtime.", "decisions", "trades")) for b in a["basis"])
    k = make_env(tmp_path / "k", kill=True)
    assert "urgence" in k.data("/api/d/overview")["data"]["activity"]["headline"].lower()
    k.db.close()


def test_universe_sentence_never_mixes_the_counters(env):
    """Régression : « surveille 8 marchés, dont 21 remplissent… » (balayage en cours) était incohérent."""
    lines = env.data("/api/d/overview")["data"]["activity"]["lines"]
    uni = [x for x in lines if x.startswith("Marchés :")]
    assert uni and "dont" not in uni[0] and "balayage" in uni[0]
    assert "3 remplissent" in uni[0] and "5 ont été examinés" in uni[0] and "terminé" in uni[0]


def test_reject_translation_table_keeps_unknown_text_verbatim():
    t = fr.reject_fr("totally new rule introduced tomorrow (x=1)")
    assert t["translated"] is False and t["fr"] == t["raw"] == "totally new rule introduced tomorrow (x=1)"
    k = fr.reject_fr("short not available on this instrument (spot)")
    assert k["translated"] is True and k["raw"] == "short not available on this instrument (spot)" and k["fr"] != k["raw"]


def test_alert_translation_flags_untranslated_text():
    assert fr.alert_fr("universe scan failed: Timeout")["translated"] is True
    u = fr.alert_fr("something the translator has never seen")
    assert u["translated"] is False and u["fr"] == u["raw"]


# --------------------------------------------------------------------------- secrets et isolation
def test_no_secret_token_or_vault_content_in_any_response_or_static_file(env):
    secret_hash = hashlib.sha256(TOKEN.encode()).hexdigest()
    vault = paths(env.cfg).vault
    vault.write_bytes(b"VAULT-CIPHERTEXT-DO-NOT-LEAK")
    blobs = [env.login().get(p).text for p in GET_ROUTES] + [env.client.get(x).text for x in ("/", "/manifest.webmanifest", "/sw.js", "/static/app.js", "/static/app.css", "/healthz")]
    for b in blobs:
        assert TOKEN not in b and secret_hash not in b and "VAULT-CIPHERTEXT" not in b
        assert not re.search(r"api[_-]?secret|private[_-]?key|BEGIN [A-Z ]*PRIVATE", b, re.I)
    assert env.client.get("/static/..%2Fsecrets.enc").status_code in (400, 404)
    assert env.client.get("/static/../../api_token.sha256").status_code in (400, 404)


def _imports(path: Path) -> set[str]:
    out = set()
    for n in ast.walk(ast.parse(path.read_text())):
        if isinstance(n, ast.Import):
            out |= {a.name for a in n.names}
        elif isinstance(n, ast.ImportFrom):
            base = ("." * n.level) + (n.module or "")
            out.add(base)
            out |= {f"{base}.{a.name}" for a in n.names}
    return out


FORBIDDEN = ("security", "execution", "exchanges", "risk", "portfolio", "decision", "strategies", "ops.runtime", "ops.factory", "learning", "backtest", "forward", "api.app")


def test_dashboard_code_imports_no_engine_exchange_risk_or_vault_code():
    for f in ("dashboard.py", "explain_fr.py"):
        imps = _imports(ROOT / "src" / "uqai" / "api" / f)
        bad = [i for i in imps if any(re.search(rf"(^|\.){re.escape(x)}(\.|$)", i.lstrip(".")) for x in FORBIDDEN)]
        assert not bad, (f, bad)


def test_nothing_else_in_the_package_imports_the_dashboard():
    for f in (ROOT / "src" / "uqai").rglob("*.py"):
        if f.name in ("dashboard.py", "explain_fr.py") and f.parent.name == "api":
            continue
        txt = f.read_text()
        assert "api.dashboard" not in txt and "api.explain_fr" not in txt and "from .dashboard" not in txt or f.name == "cli.py", f


def test_dashboard_never_calls_the_network_or_spawns_processes():
    src = (ROOT / "src" / "uqai" / "api" / "dashboard.py").read_text()
    assert not re.search(r"\b(httpx|requests|aiohttp|urllib\.request|socket|subprocess|os\.system|websockets)\b", src)


# --------------------------------------------------------------------------- interface : coquille, PWA, aucun bouton de trading
def test_shell_is_french_responsive_and_installable():
    html = (STATIC / "index.html").read_text()
    assert '<html lang="fr"' in html and 'name="viewport"' in html and "width=device-width" in html
    assert 'rel="manifest"' in html and "apple-touch-icon" in html and 'name="theme-color"' in html
    assert "<script>" not in html.replace("<script ", "<script>") or "src=" in html            # aucun script en ligne
    assert 'style="' not in html and not re.search(r"\son(click|load|error)=", html)
    m = json.loads((STATIC / "manifest.webmanifest").read_text())
    assert m["display"] == "standalone" and m["lang"] == "fr" and m["start_url"] and m["scope"] == "/"
    sizes = {i["sizes"] for i in m["icons"]}
    assert {"192x192", "512x512"} <= sizes
    for i in m["icons"]:
        assert (STATIC / Path(i["src"]).name).is_file(), i["src"]


def test_service_worker_never_caches_data_or_auth_routes():
    sw = (STATIC / "sw.js").read_text()
    assert "/api/" in sw and "/auth/" in sw and "return;" in sw                              # ces chemins sont exclus du cache
    shell = re.search(r"SHELL\s*=\s*\[(.*?)\]", sw, re.S).group(1)
    assert "/api" not in shell and "/auth" not in shell


def test_frontend_has_no_inline_style_no_eval_and_no_trading_or_control_calls():
    js = (STATIC / "app.js").read_text()
    assert 'style="' not in js and "eval(" not in js and "new Function" not in js and "document.write" not in js
    assert "/api/control" not in js and "/api/live" not in js and "/api/backtests" not in js
    methods = re.findall(r"method:\s*'(\w+)'", js)
    assert set(methods) == {"POST"} and len(methods) == 3                                    # connexion, déconnexion, et l'unique aide post() des notifications
    assert set(re.findall(r"post\('(/api/d/[\w/]+)'", js)) == {"/api/d/notifications/test", "/api/d/notifications/prefs"}      # rien d'autre n'est jamais posté
    assert re.findall(r"'/auth/(\w+)'", js) and set(re.findall(r"api\('/auth/(\w+)'", js)) <= {"login", "logout", "me"}
    for word in ("Acheter", "Vendre", "Retrait", "Retirer", "Activer le trading réel"):
        assert word not in js and word not in (STATIC / "index.html").read_text()
    css = (STATIC / "app.css").read_text()
    assert "@media (max-width:899px)" in css and "prefers-reduced-motion" in css


def test_frontend_escapes_with_a_single_helper():
    js = (STATIC / "app.js").read_text()
    assert "const esc = s => String(s ?? '').replace(/[&<>\"']/g" in js
    assert js.count("esc(") > 80                                           # chaque valeur issue de la base passe par esc() ; le vrai contrôle se fait en navigateur (test_browser_*)


def test_xss_payload_in_the_database_is_returned_as_data_only(tmp_path):
    e = make_env(tmp_path)
    e.db.kv_set("runtime.alerts", [{"ts": now_ms(), "level": "warn", "msg": "<img src=x onerror=alert(1)>"}])
    j = e.data("/api/d/risk")["data"]
    assert j["alerts"][0]["fr"] == "<img src=x onerror=alert(1)>" and j["alerts"][0]["translated"] is False
    e.db.close()


# --------------------------------------------------------------------------- commande et déploiement
def _cli(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, "-m", "uqai.cli", "dashboard", *args], capture_output=True, text=True, timeout=60, cwd=ROOT)


def test_cli_refuses_remote_binding_and_plain_http_remote_access():
    a = _cli("--host", "0.0.0.0")
    assert a.returncode != 0 and "--allow-remote" in (a.stdout + a.stderr)
    b = _cli("--host", "0.0.0.0", "--allow-remote")
    assert b.returncode != 0 and ("TLS" in (b.stdout + b.stderr) or "--trust-proxy" in (b.stdout + b.stderr))
    c = _cli("--ssl-certfile", "x.pem")
    assert c.returncode != 0


def test_systemd_unit_hides_the_key_vault_and_runs_the_dashboard_only():
    u = (ROOT / "deploy" / "systemd" / "uqai-dashboard.service").read_text()
    assert "ExecStart=/opt/uqai/venv/bin/uqai dashboard" in u and "InaccessiblePaths=/var/lib/uqai/secrets.enc" in u
    assert "NoNewPrivileges=true" in u and "ProtectSystem=strict" in u and "CapabilityBoundingSet=" in u



# ---------------------------------------------------------------- graphique annote (lecture seule, donnees reelles de la base uniquement)
def test_chart_returns_candles_emas_and_only_what_the_bot_recorded(env):
    now = now_ms()
    env.db.kv_set("overlays:BTC/EUR", {"ts": now, "zones": [{"tf": "15m", "kind": "ob_bull", "lo": 80500.0, "hi": 80700.0, "formed_ts": now - 20 * 900_000},
                                                            {"tf": "1h", "kind": "fvg_bear", "lo": 82000.0, "hi": 82200.0, "formed_ts": now - 5 * 3600_000}]})
    env.db.execute("INSERT INTO signals(ts, strategy, symbol, direction, tf, entry, stop, targets) VALUES (?,?,?,?,?,?,?,?)", (now - 3 * 900_000, "breakout", "BTC/EUR", 1, "15m", 81000.0, 80400.0, json.dumps([82200.0])))
    env.db.execute("INSERT INTO trades(symbol,strategy,side,entry_ts,exit_ts,entry_px,exit_px,qty,pnl,fees,r_mult,risk_amt,regime,mode,exit_reason,signal_ts) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                   ("BTC/EUR", "breakout", "long", now - 3 * 900_000, now - 900_000, 81000.0, 81900.0, 0.0003, 0.27, 0.06, 1.4, 0.2, "trend_up", "paper", "take_profit", now - 3 * 900_000))
    env.db.execute("CREATE TABLE IF NOT EXISTS shadow_outcomes(signal_id INTEGER, ts INTEGER, bucket INTEGER, strategy TEXT, symbol TEXT, direction INTEGER, tf TEXT, regime TEXT, entry REAL, stop REAL,"
                   " target REAL, horizon_bars INTEGER, cost_frac REAL, limit_entry INTEGER, taken INTEGER, category TEXT, reason TEXT, resolved INTEGER, filled INTEGER, r_net REAL, exit_reason TEXT, bars INTEGER, resolved_ts INTEGER)")
    env.db.execute("INSERT INTO shadow_outcomes(ts, strategy, symbol, direction, tf, entry, stop, target, taken, category, reason, resolved, filled, r_net, exit_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                   (now - 10 * 900_000, "momentum", "BTC/EUR", 1, "15m", 80300.0, 80000.0, 80900.0, 0, "couts trop eleves", "momentum LONG: costs eat 60%", 1, 1, -1.2, "stop"))
    d = env.data("/api/d/chart", symbol="BTC/EUR", tf="15m")["data"]
    assert len(d["candles"]) == 96 and len(d["ema20"]) == 96 and d["ema20"][0] is None and d["ema20"][-1] is not None
    assert [z["kind"] for z in d["zones"]] == ["ob_bull"]                              # only the zones of the requested timeframe
    assert len(d["positions"]) == 1 and d["positions"][0]["stop"] == 79000.0 and d["positions"][0]["side"] == "long"
    t = d["trades"][0]
    assert t["entry_px"] == 81000.0 and t["exit_px"] == 81900.0 and t["stop"] == 80400.0 and t["target"] == 82200.0 and t["r_mult"] == 1.4
    i = d["ideas"][0]
    assert i["taken"] is False and i["judged"] is True and i["r_net"] == -1.2 and i["category"] == "couts trop eleves"
    assert "BTC/EUR" in d["symbols"] and "pas une prévision" in d["note"]


def test_chart_without_any_data_is_empty_not_invented(env):
    d = env.data("/api/d/chart", symbol="ETH/EUR", tf="1h")["data"]
    assert d["candles"] == [] and d["zones"] == [] and d["trades"] == [] and d["ideas"] == []


def test_chart_validates_its_inputs(env):
    c = env.login()
    assert c.get("/api/d/chart", params={"symbol": "../etc/passwd"}).status_code == 422
    assert c.get("/api/d/chart", params={"symbol": "BTC/EUR", "tf": "1s"}).status_code == 422
    assert env.client.__class__(env.app).get("/api/d/chart").status_code == 401
