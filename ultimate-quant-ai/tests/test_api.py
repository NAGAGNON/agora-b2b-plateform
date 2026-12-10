"""Supervision API: auth, read endpoints over the state the real runtime publishes, and the controls (which must work without the bot)."""
from __future__ import annotations

import dataclasses as dc
import json
import re
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from tests.test_runtime import BAR, WARM, Bot, ReplayData, open_position
from uqai.api import app as api_app
from uqai.api.app import create_app
from uqai.config import Config
from uqai.ops.factory import paths
from uqai.security import ApiAuth
from uqai.types import Mode


def cfg_for(tmp_path, **live) -> Config:
    base = Config()
    return dc.replace(base, runtime=dc.replace(base.runtime, data_dir=str(tmp_path)), live=dc.replace(base.live, **live))


@pytest.fixture
async def env(tmp_path, data_fixture):
    rd = ReplayData(data_fixture)
    rd.now = WARM
    bot = Bot(tmp_path, rd)
    assert await bot.rt.start()
    await open_position(bot)
    await bot.tick(3)
    cfg = cfg_for(tmp_path)
    token = ApiAuth(paths(cfg).token).create_token()
    app = create_app(cfg, db=bot.db)
    app.state.auth.max_failures = 10_000          # the sweep tests fire many bad requests on purpose; the lockout has its own test
    client = TestClient(app)
    yield type("Env", (), {"bot": bot, "client": client, "token": token, "H": {"Authorization": f"Bearer {token}"}, "cfg": cfg, "tmp": tmp_path, "app": app})
    bot.db.close()


@pytest.fixture(scope="module")
def data_fixture():
    from tests.test_cycle_backtest import _hot
    return {"BTC/EUR": _hot(21, 3600, 30_000.0), "ETH/EUR": _hot(22, 3600, 2_000.0)}


# --------------------------------------------------------------------------- auth & hygiene
async def test_every_api_route_needs_a_valid_token(env):
    c = env.client
    for path in ("/api/status", "/api/view", "/api/decisions", "/api/trades", "/api/risk", "/api/config", "/metrics", "/api/backtests"):
        assert c.get(path).status_code == 401, path
        assert c.get(path, headers={"Authorization": "Bearer nope"}).status_code == 401, path
    for path in ("/api/control/pause", "/api/control/kill", "/api/live/request", "/api/backtests"):
        assert c.post(path, json={}).status_code == 401, path
    assert c.get("/api/status", headers=env.H).status_code == 200
    assert c.get("/healthz").status_code in (200, 503)           # public, but reveals nothing beyond liveness
    assert c.get("/").status_code == 200


async def test_repeated_bad_tokens_lock_the_client_out(env):
    env.app.state.auth.max_failures = 5
    for _ in range(5):
        assert env.client.get("/api/status", headers={"Authorization": "Bearer wrong"}).status_code == 401
    r = env.client.get("/api/status", headers=env.H)
    assert r.status_code == 429                                  # even the right token waits out the window


async def test_security_headers_and_no_open_docs(env):
    r = env.client.get("/")
    assert "frame-ancestors 'none'" in r.headers["content-security-policy"] and r.headers["x-frame-options"] == "DENY" and r.headers["x-content-type-options"] == "nosniff"
    assert env.client.get("/docs").status_code == 404 and env.client.get("/openapi.json").status_code == 404
    assert "innerHTML" not in Path(api_app.STATIC / "index.html").read_text()          # all dynamic text goes through textContent / text nodes


async def test_healthz_reflects_the_heartbeat(env):
    assert env.client.get("/healthz").status_code == 503                               # replayed clock is years in the past: the bot looks stale
    env.bot.db.kv_set("runtime.heartbeat", {"ts": int(time.time() * 1000), "cycles": 9, "mode": "PAPER"})
    r = env.client.get("/healthz")
    assert r.status_code == 200 and r.json()["ok"] is True


# --------------------------------------------------------------------------- reads
async def test_read_endpoints_serve_what_the_runtime_published(env):
    g = lambda p: env.client.get(p, headers=env.H)
    st = g("/api/status").json()
    assert st["mode"] == "PAPER" and st["account"]["positions"] == 1 and st["kill_switch"] is None and st["live"]["armed"] is False and st["bot"]["cycles"] == 3
    v = g("/api/view").json()
    assert v["positions"][0]["symbol"] == "BTC/EUR" and v["positions"][0]["stop"] and set(v["markets"]) == {"BTC/EUR", "ETH/EUR"}
    c = g("/api/candles?symbol=BTC/EUR&tf=15m").json()
    assert c and len(c[0]) == 6
    assert g("/api/candles?symbol=..%2F..%2Fetc&tf=15m").status_code == 422             # symbol is validated, never used as a path or key unchecked
    assert g("/api/candles?symbol=BTC/EUR&tf=1d").status_code == 422
    assert g("/api/equity").json()
    d = g("/api/decisions?limit=5").json()
    assert 0 < len(d) <= 5 and {"action", "symbol", "ts"} <= set(d[0])
    assert g("/api/decisions?limit=9999").status_code == 422
    assert isinstance(g("/api/orders").json(), list) and g("/api/orders?status=FILLED").json()
    assert isinstance(g("/api/trades").json(), list)
    perf = g("/api/performance").json()
    assert {"n_trades", "pnl_total", "by_strategy", "by_symbol", "by_regime"} <= set(perf)
    risk = g("/api/risk").json()
    assert risk["fingerprint"] == env.cfg.risk.fingerprint() and risk["limits"]["daily_loss_limit_pct"] == 1.5
    assert g("/api/strategies").json()
    L = g("/api/learning").json()
    assert "not deployed" in L["quality_model"] and "registry" in L
    assert "items" in g("/api/news").json() and isinstance(g("/api/audit").json(), list)
    cfgd = g("/api/config").json()
    assert "data_dir" not in cfgd["config"]["runtime"]


async def test_metrics_in_prometheus_text(env):
    t = env.client.get("/metrics", headers=env.H).text
    for name in ("uqai_bot_alive", "uqai_equity", "uqai_open_positions", "uqai_kill_switch_active", "uqai_account_certain", "uqai_live_armed"):
        assert re.search(rf"^{name} [0-9.e+-]+$", t, re.M), name
    assert re.search(r"^uqai_open_positions 1\.0$", t, re.M)


async def test_websocket_requires_the_token_as_first_message(env):
    with env.client.websocket_connect("/ws") as ws:
        ws.send_text(json.dumps({"token": "wrong"}))
        assert "error" in json.loads(ws.receive_text())
    with env.client.websocket_connect("/ws") as ws:
        ws.send_text(json.dumps({"token": env.token}))
        msg = json.loads(ws.receive_text())
        assert msg["status"]["mode"] == "PAPER" and msg["view"]["positions"] and "alerts" in msg


# --------------------------------------------------------------------------- controls
async def test_emergency_stop_works_without_the_bot_and_the_bot_obeys(env):
    c, H = env.client, env.H
    assert c.post("/api/control/kill", headers=H, json={"reason": "ab"}).status_code == 422            # a real reason is required
    assert c.post("/api/control/kill", headers=H, json={"reason": "test stop", "policy": "explode"}).status_code == 422
    r = c.post("/api/control/kill", headers=H, json={"reason": "manual test", "policy": "block_only"})
    assert r.status_code == 200
    assert (env.tmp / "KILL").exists()                                                                  # a file: independent of the trading process
    st = c.get("/api/status", headers=H).json()
    assert st["kill_switch"]["reason"] == "manual test" and st["kill_switch"]["actor"].startswith("api:")
    out = await env.bot.tick(1)                                                                         # the engine reads the same flag
    assert all(a not in ("LONG", "SHORT") for a in out["decisions"].values())
    assert env.bot.rt.status()["kill_switch"]["reason"] == "manual test"
    assert c.post("/api/control/resume", headers=H).status_code == 409                                  # resuming entries does not lift the stop
    assert c.post("/api/control/kill/reset", headers=H, json={"note": "checked everything", "confirm": "yes"}).status_code == 422
    assert c.post("/api/control/kill/reset", headers=H, json={"note": "checked everything", "confirm": "RESET"}).status_code == 200
    assert not (env.tmp / "KILL").exists()
    assert c.post("/api/control/kill/reset", headers=H, json={"note": "again again", "confirm": "RESET"}).status_code == 409
    acts = [r["action"] for r in c.get("/api/audit?limit=50", headers=H).json()]
    assert "kill_switch_triggered" in acts


async def test_pause_and_resume_are_flags_the_bot_reads_and_are_audited(env):
    c, H = env.client, env.H
    assert c.post("/api/control/pause", headers=H).json() == {"entries_paused": True}
    out = await env.bot.tick(1)
    assert env.bot.stack.cycle.entries_paused and all(a not in ("LONG", "SHORT") for a in out["decisions"].values())
    assert c.get("/api/status", headers=H).json()["entries_paused"] is True
    assert c.post("/api/control/resume", headers=H).json() == {"entries_paused": False}
    await env.bot.tick(1)
    assert not env.bot.stack.cycle.entries_paused
    assert [r for r in c.get("/api/audit?limit=20", headers=H).json() if r["action"] in ("pause_entries", "resume_entries")]


async def test_live_authorisation_needs_config_switch_and_the_exact_typed_phrase(env, tmp_path):
    c, H = env.client, env.H
    assert c.post("/api/live/request", headers=H, json={"mode": "LIVE_SPOT"}).status_code == 409      # config switch is off
    assert c.post("/api/live/request", headers=H, json={"mode": "LIVE_DERIVATIVES"}).status_code == 422  # not offered at all
    app2 = create_app(cfg_for(env.tmp, spot_enabled=True), db=env.bot.db)
    c2 = TestClient(app2)
    r = c2.post("/api/live/request", headers=H, json={"mode": "LIVE_SPOT"})
    assert r.status_code == 200
    phrase = r.json()["phrase"]
    assert phrase.startswith("ACTIVER LE TRADING REEL LIVE_SPOT")
    assert c2.post("/api/live/confirm", headers=H, json={"typed": phrase.lower()}).status_code == 400  # exact match only
    assert c2.get("/api/status", headers=H).json()["live"]["armed"] is False
    ok = c2.post("/api/live/confirm", headers=H, json={"typed": phrase})
    assert ok.status_code == 200 and ok.json()["live"]["armed"] is True
    assert c2.post("/api/live/confirm", headers=H, json={"typed": phrase}).status_code == 400          # single use
    assert c2.post("/api/live/revoke", headers=H).json() == {"armed": False}
    assert c2.get("/api/status", headers=H).json()["live"]["armed"] is False


# --------------------------------------------------------------------------- backtest jobs
async def test_backtest_jobs_validate_input_and_never_use_a_shell(env, monkeypatch):
    c, H = env.client, env.H
    for bad in ({"days": 1}, {"days": 9999}, {"maker_fee": 0.5}, {"symbols": ["BTC/EUR; rm -rf /"]}, {"symbols": ["../../x"]}):
        assert c.post("/api/backtests", headers=H, json=bad).status_code == 422, bad
    seen = {}

    class FakeProc:
        def __init__(self, cmd, **kw):
            seen["cmd"], seen["kw"] = cmd, kw
    monkeypatch.setattr(api_app.subprocess, "Popen", FakeProc)
    r = c.post("/api/backtests", headers=H, json={"days": 30, "maker_fee": 0.001, "taker_fee": 0.002, "symbols": ["BTC/EUR"]})
    assert r.status_code == 200 and re.match(r"^bt-\d{8}-\d{6}$", r.json()["name"])
    cmd = seen["cmd"]
    assert isinstance(cmd, list) and "shell" not in seen["kw"] and cmd[1:3] == ["-m", "uqai.cli"] and "--days" in cmd and "30" in cmd and "BTC/EUR" in cmd


async def test_backtest_results_are_listed_and_a_dead_job_is_reported_failed(env):
    bt = env.tmp / "backtests"
    bt.mkdir(exist_ok=True)
    (bt / "bt-done.json").write_text(json.dumps({"name": "bt-done", "status": "done", "started": 1, "finished": 2, "params": {"days": 30},
                                                 "result": {"metrics": {"trades": 3, "net_pnl": 1.5}, "caveats": ["x"]}}))
    (bt / "bt-dead.json").write_text(json.dumps({"name": "bt-dead", "status": "running", "started": 1, "pid": 2_999_999}))
    lst = {b["name"]: b for b in env.client.get("/api/backtests", headers=env.H).json()}
    assert lst["bt-done"]["summary"]["trades"] == 3 and lst["bt-dead"]["status"] == "failed"
    assert env.client.get("/api/backtests/bt-done", headers=env.H).json()["result"]["caveats"] == ["x"]
    for bad in ("..%2F..%2Fetc%2Fpasswd", "nope", "a" * 80):
        assert env.client.get(f"/api/backtests/{bad}", headers=env.H).status_code == 404
