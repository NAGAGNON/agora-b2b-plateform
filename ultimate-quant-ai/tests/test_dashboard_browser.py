"""Le tableau de bord dans un vrai navigateur (Chromium) : rendu bureau + téléphone, états de fraîcheur, XSS, absence de contrôles de trading.

Ignoré proprement si Node, Playwright ou Chromium ne sont pas installés (c'est le cas de beaucoup de machines ; le détail est dans docs/TEST-REPORT.md)."""
from __future__ import annotations

import hashlib
import os
import shutil
import socket
import subprocess
import threading
import time
from pathlib import Path

import pytest
import uvicorn

from tests.test_dashboard import TOKEN, ROOT, build_db, cfg_for, now_ms
from uqai.api.dashboard import create_dashboard_app
from uqai.ops.paths import paths

SCRIPT = ROOT / "tests" / "dashboard_browser.js"


def _node_env() -> dict[str, str] | None:
    node, npm = shutil.which("node"), shutil.which("npm")
    if not node or not npm:
        return None
    env = dict(os.environ)
    try:
        root = subprocess.run([npm, "root", "-g"], capture_output=True, text=True, timeout=30).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return None
    env["NODE_PATH"] = root + os.pathsep + env.get("NODE_PATH", "")
    ok = subprocess.run([node, "-e", "require('playwright')"], env=env, capture_output=True, timeout=30)
    if ok.returncode != 0:
        return None
    chk = subprocess.run([node, "-e", "const {chromium}=require('playwright');chromium.launch().then(b=>b.close()).then(()=>process.exit(0),()=>process.exit(1))"], env=env, capture_output=True, timeout=60)
    return env if chk.returncode == 0 else None


NODE_ENV = _node_env()
pytestmark = pytest.mark.skipif(NODE_ENV is None, reason="Node + Playwright + Chromium indisponibles")


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Server:
    def __init__(self, tmp_path: Path, **kw):
        self.cfg = cfg_for(tmp_path)
        self.db = build_db(tmp_path, **kw)
        paths(self.cfg).token.write_text(hashlib.sha256(TOKEN.encode()).hexdigest())
        self.port = _free_port()
        app = create_dashboard_app(self.cfg, allowed_hosts=["127.0.0.1", "localhost"])
        self.server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=self.port, log_level="error"))
        self.thread = threading.Thread(target=self.server.run, daemon=True)

    def __enter__(self):
        self.thread.start()
        for _ in range(100):
            if self.server.started:
                return self
            time.sleep(0.05)
        raise RuntimeError("le serveur de test n'a pas démarré")

    def __exit__(self, *a):
        self.server.should_exit = True
        self.thread.join(timeout=10)
        self.db.close()


def run_browser(srv: Server, mode: str) -> subprocess.CompletedProcess:
    return subprocess.run(["node", str(SCRIPT), f"http://127.0.0.1:{srv.port}", TOKEN, mode], env=NODE_ENV, capture_output=True, text=True, timeout=240)


def test_browser_live_cli_paper_desktop_and_phone_with_xss_payloads(tmp_path):
    with Server(tmp_path, venue="cli") as srv:
        now = now_ms()
        # charges hostiles : un symbole, une alerte, un message de décision
        srv.db.kv_set("runtime.alerts", [{"ts": now, "level": "warn", "msg": "<img src=x onerror=window.__xss=1>"}])
        view = srv.db.kv_get("runtime.view")
        view["positions"][0]["symbol"] = "<img src=x onerror=window.__xss=1>"
        view["markets"]['<img src=x onerror="window.__xss=1">'] = {"regime": "<b data-pwn>", "price": 1.0, "data_ok": True}
        srv.db.kv_set("runtime.view", view)
        r = run_browser(srv, "live")
        assert r.returncode == 0, r.stdout + r.stderr


def test_browser_stale_robot_is_shown_as_old_data(tmp_path):
    with Server(tmp_path, age_s=3 * 86400) as srv:
        r = run_browser(srv, "stale")
        assert r.returncode == 0, r.stdout + r.stderr


def test_browser_connection_lost_is_shown_not_hidden(tmp_path):
    with Server(tmp_path) as srv:
        r = run_browser(srv, "offline")
        assert r.returncode == 0, r.stdout + r.stderr
