"""Page Notifications du tableau de bord : lecture de notify.db, deux routes d'écriture bornées, aucune fuite de secret, base de trading intacte.

Les bases sont fabriquées par ces tests (données SYNTHÉTIQUES)."""
from __future__ import annotations

import json
import re

import pytest

from tests.test_dashboard import STATIC, TOKEN, Env, _snapshot, now_ms
from uqai.notify import categories as cat
from uqai.notify.paths import notify_paths
from uqai.notify.store import DashboardAccess, NotifyStore
from uqai.ops.paths import paths

H = {"X-UQAI-Action": "1"}
SECRET_TOKEN = "123456789:AAH-fake_Token_for_tests_0123456789abcdef"


@pytest.fixture
def env(tmp_path):
    e = Env(tmp_path)
    yield e
    e.db.close()


def init_notify(env: Env, *, alive: bool = True, channel: dict | None = None) -> NotifyStore:
    st = NotifyStore(notify_paths(env.cfg).db)
    now = now_ms()
    st.kv_set("notifier", {"ts": now - (5_000 if alive else 3_600_000), "channel": channel or {"configured": True, "connected": True, "detail": "Connecté", "bot_username": "uqai_test_bot",
                                                                                                "recipient": "•••4242"}, "last_error": "", "paused_until": None})
    return st


def seed(st: NotifyStore) -> None:
    now = now_ms()
    base = {"severity": "info", "event_ts": now}
    st.enqueue_direct({**base, "dedupe_key": "a", "category": "position_ouverte", "kind": "confirme", "title": "🔵 Nouvelle position", "body": "BTC/EUR achat\nSource : confirmé"}, now - 5000)
    st.enqueue_direct({**base, "dedupe_key": "b", "category": "arret_robot", "kind": "deduit", "severity": "critical", "title": "🔴 Arrêt", "body": "x"}, now - 4000)
    st.enqueue_direct({**base, "dedupe_key": "c", "category": "ordre_rejete", "kind": "confirme", "title": "t", "body": "b"}, now - 3000, status="suppressed")
    st.execute("UPDATE outbox SET status='sent', sent_ts=?, remote_id='9' WHERE dedupe_key='a'", (now,))
    st.execute("UPDATE outbox SET status='dead', attempts=7, last_error='HTTP 502' WHERE dedupe_key='b'")


def post(env: Env, path: str, body: dict | None = None, headers: dict | None = None):
    return env.login().post(path, json=body or {}, headers=headers if headers is not None else H)


# ------------------------------------------------------------------------------------------------------------ accès
@pytest.mark.parametrize("method,path", [("get", "/api/d/notifications"), ("post", "/api/d/notifications/prefs"), ("post", "/api/d/notifications/test")])
def test_notification_routes_require_a_session(env, method, path):
    r = getattr(env.client, method)(path, **({"json": {"category": "ordre_rejete", "enabled": False}, "headers": H} if method == "post" else {}))
    assert r.status_code == 401


def test_not_initialised_is_explicit_and_nothing_is_created(env):
    d = env.data("/api/d/notifications")
    assert d["data"]["available"] is False and "uqai notify setup" in d["data"]["reason"] and len(d["data"]["categories"]) == len(cat.CATEGORIES)
    assert all(c["enabled"] for c in d["data"]["categories"])
    r = post(env, "/api/d/notifications/prefs", {"category": "ordre_rejete", "enabled": False})
    assert r.status_code == 503 and "uqai notify setup" in r.json()["detail"]
    assert post(env, "/api/d/notifications/test").status_code == 503
    assert not notify_paths(env.cfg).db.exists()                          # le tableau de bord ne crée jamais notify.db


def test_page_data_shape_labels_and_counts(env):
    st = init_notify(env)
    seed(st)
    d = env.data("/api/d/notifications")["data"]
    assert d["available"] and d["notifier"]["alive"] is True and d["channel"]["connected"] is True and d["channel"]["recipient"] == "•••4242"
    h = {x["category"]: x for x in d["history"]}
    assert h["position_ouverte"]["kind_label"] == "confirmé" and h["position_ouverte"]["status_label"] == "envoyée"
    assert h["arret_robot"]["kind_label"] == "déduit" and "NON ENVOYÉE" in h["arret_robot"]["status_label"] and h["arret_robot"]["last_error"] == "HTTP 502"
    assert "désactivée" in h["ordre_rejete"]["status_label"]
    assert d["counts"] == {"sent": 1, "dead": 1, "suppressed": 1} and d["problems"] == 1
    assert {c["group_label"] for c in d["categories"]} == {"Sécurité", "Trading simulé", "Rapports"}
    assert next(c for c in d["categories"] if c["id"] == "stop_aveugle")["critical"] is True
    assert [x["id"] for x in d["history"]] == sorted((x["id"] for x in d["history"]), reverse=True)
    st.close()


def test_a_dead_notifier_process_is_shown_as_stopped_not_as_live(env):
    st = init_notify(env, alive=False)
    d = env.data("/api/d/notifications")
    assert d["data"]["notifier"]["alive"] is False and d["meta"]["notifier_alive"] is False
    st.close()


def test_responses_never_contain_the_token_the_chat_id_or_secret_shapes(env):
    st = init_notify(env)
    now = now_ms()
    st.enqueue_direct({"dedupe_key": "leak", "category": "erreur_critique", "kind": "confirme", "severity": "critical", "event_ts": now,
                       "title": f"bot{SECRET_TOKEN}", "body": f"api_key=SEKRET99 {'f' * 64} https://api.telegram.org/bot{SECRET_TOKEN}/sendMessage"}, now)
    st.execute("UPDATE outbox SET last_error=?", (f"leak {SECRET_TOKEN}",))
    notify_paths(env.cfg).token.write_text(SECRET_TOKEN)
    notify_paths(env.cfg).chat.write_text(json.dumps({"chat_id": 424242}))
    raw = env.login().get("/api/d/notifications").text + env.login().get("/api/d/settings").text + env.login().get("/api/d/journal").text
    assert SECRET_TOKEN not in raw and "SEKRET99" not in raw and "f" * 40 not in raw and "424242" not in raw and "chat_id" not in raw
    st.close()


# ------------------------------------------------------------------------------------------------------------ écritures bornées
def test_toggle_persists_in_notify_db_only_and_leaves_the_trading_db_untouched(env):
    st = init_notify(env)
    before = _snapshot(env.db)
    r = post(env, "/api/d/notifications/prefs", {"category": "bilan_quotidien", "enabled": False})
    assert r.status_code == 200 and r.json() == {"ok": True, "category": "bilan_quotidien", "enabled": False}
    assert st.enabled_map()["bilan_quotidien"] is False and st.enabled_map()["ordre_rejete"] is True
    assert next(c for c in env.data("/api/d/notifications")["data"]["categories"] if c["id"] == "bilan_quotidien")["enabled"] is False
    post(env, "/api/d/notifications/prefs", {"category": "bilan_quotidien", "enabled": True})
    assert st.enabled_map()["bilan_quotidien"] is True
    assert _snapshot(env.db) == before                                   # base de trading : strictement intacte
    log = (paths(env.cfg).root / "dashboard_access.log").read_text()
    assert '"notify_pref"' in log and "bilan_quotidien" in log and TOKEN not in log
    st.close()


@pytest.mark.parametrize("body,status", [({"category": "nope", "enabled": True}, 400), ({"category": "outbox", "enabled": True}, 400), ({"category": "test", "enabled": False}, 400),
                                          ({"category": "x" * 200, "enabled": True}, 422), ({"enabled": True}, 422), ({"category": "ordre_rejete"}, 422),
                                          ({"category": "ordre_rejete", "enabled": "peut-etre"}, 422), ({"category": "ordre_rejete'; DROP TABLE prefs;--", "enabled": True}, 400)])
def test_pref_route_validates_input_on_the_server(env, body, status):
    st = init_notify(env)
    assert post(env, "/api/d/notifications/prefs", body).status_code == status
    assert st.query("SELECT COUNT(*) c FROM prefs")[0]["c"] == 0 and st.query("SELECT COUNT(*) c FROM outbox")[0]["c"] == 0
    st.close()


def test_write_routes_refuse_requests_without_the_action_header_or_from_another_origin(env):
    st = init_notify(env)
    body = {"category": "ordre_rejete", "enabled": False}
    assert post(env, "/api/d/notifications/prefs", body, headers={}).status_code == 403
    assert post(env, "/api/d/notifications/prefs", body, headers={**H, "Origin": "https://evil.example"}).status_code == 403
    assert post(env, "/api/d/notifications/test", None, headers={}).status_code == 403
    assert post(env, "/api/d/notifications/test", None, headers={**H, "Origin": "http://evil.example"}).status_code == 403
    assert post(env, "/api/d/notifications/prefs", body, headers={**H, "Origin": "http://testserver"}).status_code == 200
    r = env.login().post("/api/d/notifications/prefs", data="category=ordre_rejete&enabled=0", headers={**H, "Content-Type": "application/x-www-form-urlencoded"})
    assert r.status_code == 422                                            # un formulaire inter-sites ne passe pas : JSON obligatoire
    st.close()


def test_write_verbs_other_than_post_are_refused(env):
    env.login()
    for path in ("/api/d/notifications", "/api/d/notifications/prefs", "/api/d/notifications/test"):
        for verb in ("put", "patch", "delete"):
            assert getattr(env.client, verb)(path, headers=H).status_code == 405
    assert env.client.get("/api/d/notifications/prefs").status_code == 405


def test_test_request_is_only_a_request_never_a_send_and_is_rate_limited(env):
    st = init_notify(env)
    r = post(env, "/api/d/notifications/test")
    assert r.status_code == 200 and r.json()["request_id"] == 1 and "jamais ce tableau de bord" in r.json()["note"]
    rows = st.query("SELECT * FROM test_requests")
    assert len(rows) == 1 and rows[0]["status"] == "pending" and rows[0]["outbox_id"] is None
    assert st.query("SELECT COUNT(*) c FROM outbox")[0]["c"] == 0           # rien n'est envoyé ni même mis en file par le tableau de bord
    again = post(env, "/api/d/notifications/test")
    assert again.status_code == 429 and "déjà en attente" in again.json()["detail"]
    assert env.data("/api/d/notifications")["data"]["last_test"]["status"] == "pending"
    st.close()


def test_write_routes_are_throttled(env):
    st = init_notify(env)
    codes = [post(env, "/api/d/notifications/prefs", {"category": "ordre_rejete", "enabled": i % 2 == 0}).status_code for i in range(35)]
    assert codes[:30] == [200] * 30 and set(codes[30:]) == {429}
    st.close()


def test_dashboard_write_path_cannot_touch_the_outbox_cursors_or_notifier_state(env):
    st = init_notify(env)
    seed(st)
    st.set_cursor("fills", 12)
    before = (st.query("SELECT * FROM outbox"), st.query("SELECT * FROM cursors"), st.query("SELECT * FROM kv"))
    post(env, "/api/d/notifications/prefs", {"category": "stop_declenche", "enabled": False})
    post(env, "/api/d/notifications/test")
    assert (st.query("SELECT * FROM outbox"), st.query("SELECT * FROM cursors"), st.query("SELECT * FROM kv")) == before
    st.close()


# ------------------------------------------------------------------------------------------------------------ interface
def test_frontend_page_is_registered_and_can_only_post_the_two_notification_calls():
    js = (STATIC / "app.js").read_text()
    assert "id: 'notifications'" in js and "pageNotifications" in js
    assert set(re.findall(r"post\('(/api/d/[\w/]+)'", js)) == {"/api/d/notifications/test", "/api/d/notifications/prefs"}
    assert "X-UQAI-Action" in js and 'style="' not in js
    for word in ("telegram.token", "chat_id", "bot_token", "api_key"):
        assert word not in js
    assert "Acheter" not in js and "Vendre" not in js


def test_service_units_hide_the_telegram_files_from_the_dashboard_and_the_vault_from_both():
    from pathlib import Path
    d = Path(STATIC.parents[3]) / "deploy" / "systemd"
    dash, note = (d / "uqai-dashboard.service").read_text(), (d / "uqai-notify.service").read_text()
    assert "telegram.token" in dash and "telegram.json" in dash and "secrets.enc" in dash
    assert "secrets.enc" in note and "ExecStart=/opt/uqai/venv/bin/uqai notify run" in note and "Restart=always" in note
    assert "NoNewPrivileges=true" in note and "CapabilityBoundingSet=" in note


def test_dashboard_access_class_is_the_only_writer_it_uses(env):
    src = (STATIC.parents[0] / "dashboard.py").read_text()
    assert "sqlite3.connect" in src                                       # Source (lecture seule base du robot)
    assert re.findall(r"notify_paths\(cfg\)\.(\w+)", src) == ["db"]                  # le seul fichier de notification que le tableau de bord désigne : notify.db
    assert not re.search(r"^\s*(from|import)\s.*(telegram|worker|collect)", src, re.M)
    assert isinstance(DashboardAccess(notify_paths(env.cfg).db), DashboardAccess)
