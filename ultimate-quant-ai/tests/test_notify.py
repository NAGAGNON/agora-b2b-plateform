"""Notifications Telegram : événements (confirmés / déduits), file d'envoi, doublons, redémarrages, erreurs réseau, protection des secrets.

AUCUN message réel n'est envoyé ici : Telegram est remplacé par un faux serveur (httpx.MockTransport). Ces tests prouvent la logique du système ; ils ne prouvent PAS qu'un message arrive
sur un vrai téléphone (cela exige un vrai bot : voir docs/NOTIFICATIONS.md, « Premier message »). Les bases du robot sont fabriquées par les tests (données SYNTHÉTIQUES)."""
from __future__ import annotations

import dataclasses as dc
import json
import re
import sqlite3
import stat
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import httpx
import pytest

from uqai.config import Config, NotifyConfig
from uqai.data.db import Database
from uqai.notify import categories as cat
from uqai.notify import render as rd
from uqai.notify import telegram as tg
from uqai.notify.collect import Collector
from uqai.notify.paths import notify_paths
from uqai.notify.reader import TradingReader
from uqai.notify.safety import scrub
from uqai.notify.store import DashboardAccess, NotifyStore
from uqai.notify.worker import AlreadyRunning, Notifier, acquire_lock

PARIS = ZoneInfo("Europe/Paris")
TOKEN = "123456789:AAH-fake_Token_for_tests_0123456789abcdef"
CHAT = 424242
T0 = int(datetime(2027, 3, 10, 10, 0, tzinfo=PARIS).timestamp() * 1000)        # 10:00 heure locale : avant l'heure du bilan
MIN = 60_000


class Clock:
    def __init__(self, t: int = T0):
        self.t = t

    def __call__(self) -> int:
        return self.t

    def advance(self, s: float) -> None:
        self.t += int(s * 1000)


async def nosleep(_: float) -> None:
    return None


# ---------------------------------------------------------------------------------------------------------------- faux Telegram
class FakeTelegram:
    """File de réponses scriptées ; par défaut, un succès. Enregistre chaque requête (méthode + charge utile)."""

    def __init__(self) -> None:
        self.script: list[Any] = []
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.next_id = 100
        self.updates: list[dict[str, Any]] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        method = request.url.path.rsplit("/", 1)[-1]
        payload = json.loads(request.content or b"{}")
        self.calls.append((method, payload))
        if method == "sendMessage" and self.script:
            item = self.script.pop(0)
            if isinstance(item, Exception):
                raise item
            status, body = item
            return httpx.Response(status, json=body)
        if method == "sendMessage":
            self.next_id += 1
            return httpx.Response(200, json={"ok": True, "result": {"message_id": self.next_id}})
        if method == "getMe":
            return httpx.Response(200, json={"ok": True, "result": {"id": 1, "username": "uqai_test_bot"}})
        if method == "getChat":
            return httpx.Response(200, json={"ok": True, "result": {"id": payload.get("chat_id")}})
        if method == "getUpdates":
            ups, self.updates = self.updates, []
            return httpx.Response(200, json={"ok": True, "result": ups})
        return httpx.Response(404, json={"ok": False, "description": "unknown"})

    def client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=httpx.MockTransport(self.handler))

    @property
    def sent(self) -> list[dict[str, Any]]:
        return [p for m, p in self.calls if m == "sendMessage"]


# ---------------------------------------------------------------------------------------------------------------- banc d'essai
class Rig:
    def __init__(self, tmp: Path, *, chat: bool = True, **notify_kw: Any):
        base = Config()
        n = dc.replace(NotifyConfig(), min_interval_s=0.0, retry_schedule_s=(30.0, 120.0, 600.0), **notify_kw)
        self.cfg = dc.replace(base, runtime=dc.replace(base.runtime, data_dir=str(tmp)), notify=n)
        self.np = notify_paths(self.cfg)
        self.trade_db_path = tmp / "uqai.db"
        self.db = Database(self.trade_db_path)
        self.clock = Clock()
        self.fake = FakeTelegram()
        self.store = NotifyStore(self.np.db)
        self.reader = TradingReader(self.trade_db_path)
        self.channel = tg.TelegramChannel(TOKEN, CHAT if chat else None, client=self.fake.client())
        self.notifier = self.make_notifier()

    def make_notifier(self, channel: Any = "default") -> Notifier:
        ch = self.channel if channel == "default" else channel
        return Notifier(self.cfg, self.store, self.reader, ch, clock=self.clock, sleep=nosleep)

    # ---- ecriture dans la base DU ROBOT (synthetique)
    def heartbeat(self, age_s: float = 5.0, **status: Any) -> None:
        now = self.clock()
        self.db.kv_set("runtime.heartbeat", {"ts": now - int(age_s * 1000), "cycles": 10, "mode": "PAPER"})
        st = {"mode": "PAPER", "now": now, "health": {"consecutive_errors": 0}, "account": {"equity": 301.0, "day_start_equity": 300.0, "drawdown_pct": 0.4, "positions": 1},
              "paper_venue": {"venue": "paper", "simulated": True, "protection": {"kind": "SIMULATED", "blind": [], "stops": []}}}
        st.update(status)
        self.db.kv_set("runtime.status", st)

    def order(self, cid: str, purpose: str = "entry", status: str = "FILLED", symbol: str = "BTC/EUR", qty: float = 0.001, stop: float | None = 79000.0, error: str | None = None,
              ts: int | None = None) -> None:
        ts = ts or self.clock()
        self.db.execute("INSERT INTO orders(client_id,userref,symbol,side,type,qty,price,status,filled_qty,avg_price,fee,created_ts,updated_ts,strategy,purpose,attached_stop,error,mode) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (cid, abs(hash(cid)) % 2_000_000_000, symbol, "buy", "market", qty, 80000.0, status, qty if status == "FILLED" else 0.0, 80000.0, 0.2, ts, ts, "breakout_long",
                         purpose, stop, error, "PAPER"))

    def fill(self, tid: str, order_id: str, qty: float = 0.001, price: float = 80000.0, symbol: str = "BTC/EUR", ts: int | None = None) -> None:
        self.db.execute("INSERT INTO fills(trade_id,order_id,symbol,side,qty,price,fee,ts,liquidity) VALUES (?,?,?,?,?,?,?,?,?)",
                        (tid, order_id, symbol, "buy", qty, price, 0.2, ts or self.clock(), "taker"))

    def trade(self, pnl: float = 1.5, reason: str = "target", symbol: str = "BTC/EUR", exit_ts: int | None = None) -> int:
        xt = exit_ts or self.clock()
        return self.db.execute("INSERT INTO trades(symbol,strategy,side,entry_ts,exit_ts,entry_px,exit_px,qty,pnl,fees,r_mult,risk_amt,regime,mode,exit_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                               (symbol, "breakout_long", "long", xt - 3_600_000, xt, 80000.0, 80500.0, 0.001, pnl, 0.4, 1.2, 1.0, "trend_up", "PAPER", reason))

    def risk_event(self, level: str = "HALT", kind: str = "drawdown", detail: str = "drawdown 10 %") -> None:
        self.db.execute("INSERT INTO risk_events(ts,level,kind,detail) VALUES (?,?,?,?)", (self.clock(), level, kind, detail))

    def alerts(self, *items: tuple[str, str]) -> None:
        self.db.kv_set("runtime.alerts", [{"ts": self.clock() + i, "level": lv, "msg": m} for i, (lv, m) in enumerate(items)])

    def decisions(self, n: int, action: str = "NO_TRADE") -> None:
        for i in range(n):
            self.db.execute("INSERT INTO decisions(ts,symbol,action,mode) VALUES (?,?,?,?)", (self.clock() - i * 1000, "BTC/EUR", action, "PAPER"))

    # ---- lecture de notify.db
    def rows(self, **where: str) -> list[dict[str, Any]]:
        q = "SELECT * FROM outbox" + (" WHERE " + " AND ".join(f"{k}=?" for k in where) if where else "") + " ORDER BY id"
        return self.store.query(q, tuple(where.values()))

    async def tick(self, advance_s: float = 0.0) -> dict[str, int]:
        self.clock.advance(advance_s)
        return await self.notifier.tick()

    async def alive_tick(self, advance_s: float = 0.0, **status: Any) -> dict[str, int]:
        """Avance le temps PUIS republie un battement de cœur frais : le robot est vivant, seul le temps passe."""
        self.clock.advance(advance_s)
        self.heartbeat(age_s=0, **status)
        return await self.notifier.tick()

    def close(self) -> None:
        self.store.close()
        self.db.close()


@pytest.fixture
def rig(tmp_path):
    r = Rig(tmp_path)
    r.heartbeat()
    yield r
    r.close()


async def baseline(r: Rig) -> None:
    """Premier tour : fixe les curseurs à la fin de l'historique existant (ne notifie rien)."""
    await r.tick()
    r.fake.calls.clear()


# =============================================================================================================== curseurs / redémarrage / doublons
async def test_first_start_does_not_replay_history(tmp_path):
    r = Rig(tmp_path)
    r.heartbeat()
    r.order("old", "entry"); r.fill("f-old", "old"); r.trade(); r.risk_event(); r.alerts(("error", "old trouble"))
    out = await r.tick()
    assert out["enqueued"] == 0 and r.rows() == [] and r.fake.sent == []
    r.close()


async def test_new_events_after_the_baseline_are_notified_exactly_once(rig):
    await baseline(rig)
    rig.order("o1", "entry"); rig.fill("f1", "o1")
    await rig.tick(1)
    await rig.tick(1)
    await rig.tick(1)
    assert len(rig.fake.sent) == 1 and len(rig.rows(category="position_ouverte")) == 1


async def test_restart_keeps_cursors_and_never_resends_the_history(tmp_path):
    r = Rig(tmp_path)
    r.heartbeat()
    await baseline(r)
    r.order("o1", "entry"); r.fill("f1", "o1"); r.trade(reason="target")
    await r.tick(1)
    assert len(r.fake.sent) == 2
    # redémarrage complet : nouvelle base notify (même fichier), nouveau lecteur, nouveau notifier
    r.store.close()
    r.store = NotifyStore(r.np.db)
    r.notifier = r.make_notifier()
    r.fake.calls.clear()
    await r.tick(5)
    await r.tick(5)
    assert r.fake.sent == [] and len(r.rows()) == 2
    r.order("o2", "entry"); r.fill("f2", "o2")
    await r.tick(5)
    assert len(r.fake.sent) == 1
    r.close()


async def test_a_duplicate_event_never_produces_two_rows_or_two_messages(rig):
    await baseline(rig)
    rig.order("o1", "entry"); rig.fill("f1", "o1")
    await rig.tick(1)
    rig.store.set_cursor("fills", 0)                   # le curseur est perdu / remis à zéro : la clé de déduplication protège
    await rig.tick(1)
    assert len(rig.rows(category="position_ouverte")) == 1 and len(rig.fake.sent) == 1


async def test_cursors_advance_atomically_with_the_queue(rig):
    await baseline(rig)
    rig.order("o1", "entry"); rig.fill("f1", "o1")
    rows, cur = rig.notifier.collector.collect(rig.clock())
    assert rows and cur["fills"] >= 1
    assert rig.store.cursor("fills") != str(cur["fills"])          # collecter ne consomme rien : seul apply() avance les curseurs, dans la même transaction que la file
    rig.store.apply(rows, cur, rig.clock())
    assert rig.store.cursor("fills") == str(cur["fills"]) and len(rig.rows()) == 1


# =============================================================================================================== événements CONFIRMÉS : trading simulé
async def test_position_opened_is_confirmed_and_says_simulation_and_stop_kind(rig):
    await baseline(rig)
    rig.order("o1", "entry", stop=79000.0); rig.fill("f1", "o1", qty=0.002, price=80100.0)
    await rig.tick(1)
    (m,) = rig.rows(category="position_ouverte")
    assert m["kind"] == "confirme" and m["status"] == "sent"
    assert "BTC/EUR" in m["body"] and "SIMULATION" in m["body"] and "aucun argent réel" in m["body"] and "confirmé par le robot" in m["body"]
    assert "79 000,00 €" in m["body"] and "simulé" in m["body"]


async def test_emulated_venue_says_stop_is_emulated_without_guarantee(tmp_path):
    r = Rig(tmp_path)
    r.heartbeat(paper_venue={"venue": "kraken-cli-paper", "simulated": True, "protection": {"kind": "EMULATED", "blind": [], "stops": []}})
    await baseline(r)
    r.order("o1", "entry"); r.fill("f1", "o1")
    await r.tick(1)
    body = r.rows(category="position_ouverte")[0]["body"]
    assert "ÉMULÉ" in body and "aucune garantie" in body.lower() and "Kraken CLI paper" in body
    r.close()


async def test_no_position_notification_without_a_confirmed_fill(rig):
    """Jamais de notification de trade qui n'a pas eu lieu : un ordre créé, rejeté, annulé, ou une décision LONG ne sont pas une position ouverte."""
    await baseline(rig)
    rig.order("o-new", "entry", status="NEW")
    rig.order("o-canc", "entry", status="CANCELED")
    rig.decisions(3, "LONG")
    rig.db.execute("INSERT INTO signals(ts,strategy,symbol,direction) VALUES (?,?,?,?)", (rig.clock(), "breakout_long", "BTC/EUR", 1))
    await rig.tick(1)
    assert rig.rows(category="position_ouverte") == [] and rig.fake.sent == []


async def test_exit_fills_do_not_create_an_opened_notification(rig):
    await baseline(rig)
    rig.order("x1", "exit"); rig.fill("fx", "x1")
    rig.order("s1", "stop"); rig.fill("fs", "s1")
    rig.db.execute("INSERT INTO fills(trade_id,order_id,symbol,side,qty,price,fee,ts,liquidity) VALUES ('late','o9#late','BTC/EUR','buy',1,1,0,?,'taker')", (rig.clock(),))
    await rig.tick(1)
    assert rig.rows() == []


async def test_partial_fills_of_one_order_make_one_message(rig):
    await baseline(rig)
    rig.order("o1", "entry", status="PARTIALLY_FILLED", qty=0.002)
    rig.fill("f1", "o1", qty=0.0005); rig.fill("f2", "o1", qty=0.0005)
    await rig.tick(1)
    (m,) = rig.rows(category="position_ouverte")
    assert "Exécution partielle possible" in m["body"] and "0,001" in m["body"]


async def test_closed_position_and_stop_trigger_are_distinct_and_net_of_fees(rig):
    await baseline(rig)
    rig.trade(pnl=2.5, reason="target")
    rig.trade(pnl=-1.0, reason="stop")
    await rig.tick(1)
    closed, stop = rig.rows(category="position_cloturee")[0], rig.rows(category="stop_declenche")[0]
    assert "+2,50 €" in closed["body"] and "après frais" in closed["body"] and closed["kind"] == "confirme"
    assert "Stop déclenché" in stop["title"] and "-1,00 €" in stop["body"]


async def test_emulated_stop_trigger_warns_about_the_exit_price(tmp_path):
    r = Rig(tmp_path)
    r.heartbeat(paper_venue={"venue": "kraken-cli-paper", "simulated": True, "protection": {"kind": "EMULATED", "blind": [], "stops": []}})
    await baseline(r)
    r.trade(pnl=-1.0, reason="stop")
    await r.tick(1)
    assert "peut être pire" in r.rows(category="stop_declenche")[0]["body"]
    r.close()


async def test_rejected_order_is_reported_once_with_the_venues_reason(rig):
    await baseline(rig)
    rig.order("rj1", "entry", status="REJECTED", error="rejected: EOrder:Insufficient funds")
    await rig.tick(1)
    await rig.tick(1)
    (m,) = rig.rows(category="ordre_rejete")
    assert "Insufficient funds" in m["body"] and m["kind"] == "confirme"


async def test_risk_halt_is_a_critical_confirmed_event_but_warnings_are_not(rig):
    await baseline(rig)
    rig.risk_event("WARN", "execution_error", "BTC rejected")
    rig.risk_event("HALT", "drawdown", "drawdown 10.2 % >= 10 %")
    await rig.tick(1)
    (m,) = rig.rows(category="erreur_critique")
    assert m["severity"] == "critical" and "HALT" in m["body"] and "10.2" in m["body"]


async def test_robot_alerts_critical_monitor_failure_grouping_and_cycle_errors(rig):
    await baseline(rig)
    rig.alerts(("info", "closed BTC/EUR"), ("warn", "news polling failed"), ("critical", "KILL SWITCH ACTIVE: test"), ("error", "preflight failed: BLOCK x"),
               ("error", "emulated stop monitor failed (OSError: x): protective stops are NOT being watched this cycle"), ("error", "cycle failed (2 in a row): boom"),
               ("error", "operator command a failed"), ("error", "operator command b failed"), ("error", "operator command c failed"))
    await rig.tick(1)
    assert len(rig.rows(category="echec_surveillance")) == 1
    crit = rig.rows(category="erreur_critique")
    assert len(crit) == 4                                              # 3 individuelles + 1 regroupement
    assert any("autres alertes graves" in c["body"] for c in crit)
    assert not any("cycle failed" in c["body"] for c in rig.rows())  # traité par l'épisode « connexion », jamais un message par cycle
    assert not any("news polling" in c["body"] for c in rig.rows())


# =============================================================================================================== événements DÉDUITS / épisodes
async def test_unexpected_stop_is_detected_from_outside_and_labelled_deduced(rig):
    await baseline(rig)
    rig.heartbeat(age_s=0)                                              # dernier signe de vie à t
    rig.clock.advance(600)                                              # puis 10 min de silence, aucune trace d'arrêt demandé
    await rig.tick()
    (m,) = rig.rows(category="arret_robot")
    assert m["kind"] == "deduit" and m["severity"] == "critical" and "ARRÊT INATTENDU" in m["title"] and "DÉDUITE" in m["body"]
    await rig.tick(60)
    await rig.tick(60)
    assert len(rig.rows(category="arret_robot")) == 1               # un seul message pour tout l'arrêt


async def test_requested_stop_is_not_reported_as_unexpected(rig):
    await baseline(rig)
    rig.heartbeat(age_s=0)
    rig.db.execute("INSERT INTO audit(ts,actor,action,detail) VALUES (?,?,?,?)", (rig.clock() + 1000, "runtime", "stop", json.dumps({"reason": "requested"})))
    rig.clock.advance(600)
    await rig.tick()
    (m,) = rig.rows(category="arret_robot")
    assert m["kind"] == "confirme" and m["severity"] == "info" and "arrêt demandé" in m["title"] and "INATTENDU" not in m["title"]


async def test_recovery_is_reported_and_a_second_outage_is_a_new_event(rig):
    await baseline(rig)
    rig.heartbeat(age_s=0)
    rig.clock.advance(600)
    await rig.tick()
    rig.heartbeat(age_s=1)
    await rig.tick(1)
    assert [m["title"] for m in rig.rows(category="arret_robot")][-1].startswith("🟢") and len(rig.rows(category="arret_robot")) == 2
    rig.heartbeat(age_s=0)
    rig.clock.advance(900)
    await rig.tick()
    assert len(rig.rows(category="arret_robot")) == 3


async def test_a_robot_already_stopped_at_first_start_is_not_news(tmp_path):
    r = Rig(tmp_path)
    r.heartbeat(age_s=86_400)
    await r.tick()
    await r.tick(60)
    assert r.rows() == []
    r.close()


async def test_the_dead_man_check_does_not_depend_on_the_robot_process(rig):
    """Le robot est MORT (aucune écriture) : le message part quand même, parce que seul le notifier, un autre processus, observe le battement de cœur."""
    await baseline(rig)
    rig.heartbeat(age_s=0)
    rig.clock.advance(rig.notifier.collector.down_limit_s + 30)
    await rig.tick()
    assert len(rig.fake.sent) == 1 and "ARRÊT INATTENDU" in rig.fake.sent[0]["text"]


async def test_stale_data_needs_to_last_then_recovers(rig):
    await baseline(rig)
    rig.db.kv_set("runtime.view", {"ts": rig.clock(), "markets": {"BTC/EUR": {"data_ok": True}, "ETH/EUR": {"data_ok": False}}})
    await rig.alive_tick(1)
    assert rig.rows(category="donnees_perimees") == []                  # pas encore assez long
    await rig.alive_tick(100)
    assert rig.rows(category="donnees_perimees") == []
    await rig.alive_tick(100)                                           # 200 s > 180 s
    (m,) = rig.rows(category="donnees_perimees")
    assert m["kind"] == "deduit" and "ETH/EUR" in m["body"] and "DÉDUITE" in m["body"] and "BTC/EUR" not in m["body"].split("concernés :")[1].split("\n")[0]
    rig.db.kv_set("runtime.view", {"ts": rig.clock(), "markets": {"ETH/EUR": {"data_ok": True}}})
    await rig.alive_tick(30)
    assert len(rig.rows(category="donnees_perimees")) == 2 and "de nouveau utilisables" in rig.rows(category="donnees_perimees")[1]["title"]


async def test_connection_loss_uses_the_robots_own_error_counter(rig):
    await baseline(rig)
    rig.heartbeat(age_s=0, health={"consecutive_errors": 2})
    await rig.tick(1)
    assert rig.rows(category="connexion_perdue") == []
    rig.heartbeat(age_s=0, health={"consecutive_errors": 4, "last_error": "TimeoutError: kraken"})
    await rig.tick(1)
    await rig.tick(1)
    (m,) = rig.rows(category="connexion_perdue")
    assert m["kind"] == "confirme" and "4 cycles" in m["body"] and "TimeoutError" in m["body"]
    rig.heartbeat(age_s=0, health={"consecutive_errors": 0})
    await rig.tick(1)
    assert "Connexion rétablie" in rig.rows(category="connexion_perdue")[-1]["title"]


async def test_blind_emulated_stop_alert_and_recovery(tmp_path):
    r = Rig(tmp_path)
    emu = lambda blind: {"venue": "kraken-cli-paper", "simulated": True, "protection": {"kind": "EMULATED", "blind": blind, "stops": []}}   # noqa: E731
    r.heartbeat(paper_venue=emu([]))
    await baseline(r)
    r.heartbeat(age_s=0, paper_venue=emu(["ETH/EUR"]))
    await r.tick(1)
    await r.tick(1)
    (m,) = r.rows(category="stop_aveugle")
    assert "AVEUGLE" in m["title"] and "ETH/EUR" in m["body"] and "pas une protection garantie" in m["body"] and m["kind"] == "confirme"
    r.heartbeat(age_s=0, paper_venue=emu([]))
    await r.tick(1)
    assert "de nouveau surveillé" in r.rows(category="stop_aveugle")[-1]["title"]
    r.close()


async def test_held_states_do_not_flap_while_the_robot_is_down(rig):
    await baseline(rig)
    rig.db.kv_set("runtime.view", {"markets": {"ETH/EUR": {"data_ok": False}}})
    await rig.alive_tick(1)
    await rig.alive_tick(200)
    assert len(rig.rows(category="donnees_perimees")) == 1
    rig.db.kv_set("runtime.view", {"markets": {"ETH/EUR": {"data_ok": True}}})            # le robot s'arrête (plus de battement) : l'état des marchés est inconnu, pas « rétabli »
    rig.clock.advance(1000)
    await rig.tick()
    assert len(rig.rows(category="donnees_perimees")) == 1 and len(rig.rows(category="arret_robot")) == 1


# =============================================================================================================== bilan quotidien
async def test_daily_report_sent_once_after_the_hour_with_real_numbers(rig):
    await baseline(rig)
    rig.clock.t = int(datetime(2027, 3, 10, 21, 30, tzinfo=PARIS).timestamp() * 1000)
    rig.heartbeat(age_s=5, account={"equity": 303.0, "day_start_equity": 300.0, "drawdown_pct": 0.8, "positions": 1})
    rig.trade(pnl=2.0, exit_ts=rig.clock() - 3600_000)
    rig.trade(pnl=-0.5, reason="stop", exit_ts=rig.clock() - 1800_000)
    rig.order("e1", "entry", ts=rig.clock() - 7200_000); rig.fill("fe1", "e1", ts=rig.clock() - 7200_000)
    rig.decisions(10, "NO_TRADE"); rig.decisions(2, "LONG")
    await rig.tick()
    await rig.tick(60)
    (m,) = rig.rows(category="bilan_quotidien")
    b = m["body"]
    assert "10/03/2027" in b and "2 (1 gagnantes, 1 perdantes)" in b and "+1,50 €" in b and "303,00 €" in b and "+3,00 €" in b and "Drawdown actuel : 0,80 %" in b
    assert "12 au total" in b and "10 « pas de transaction" in b and "Plus longue période sans transaction" in b and "SIMULÉS" in b
    assert len([x for x in rig.fake.sent if "Bilan quotidien" in x["text"]]) == 1                       # un seul bilan envoyé, malgré deux tours


async def test_daily_report_waits_for_its_hour_and_is_not_repeated_after_restart(tmp_path):
    r = Rig(tmp_path)
    r.heartbeat()
    await baseline(r)
    await r.tick(60)
    assert r.rows(category="bilan_quotidien") == []                       # 10:00 < 21:00
    r.clock.t = int(datetime(2027, 3, 10, 21, 5, tzinfo=PARIS).timestamp() * 1000)
    r.heartbeat()
    await r.tick()
    r.store.close(); r.store = NotifyStore(r.np.db); r.notifier = r.make_notifier()
    r.heartbeat()
    await r.tick(120)
    assert len(r.rows(category="bilan_quotidien")) == 1
    r.clock.t += 86_400_000
    r.heartbeat()
    await r.tick()
    assert len(r.rows(category="bilan_quotidien")) == 2                   # le lendemain : un nouveau bilan
    r.close()


async def test_daily_report_flags_a_stopped_robot_instead_of_inventing_numbers(rig):
    await baseline(rig)
    rig.heartbeat(age_s=0)
    rig.clock.t = int(datetime(2027, 3, 10, 22, 0, tzinfo=PARIS).timestamp() * 1000)
    await rig.tick()
    b = rig.rows(category="bilan_quotidien")[0]["body"]
    assert "ne publie plus" in b and "dernier cycle connu" in b and "sur le jour)" not in b


# =============================================================================================================== préférences / historique
async def test_disabled_category_is_kept_in_history_but_never_sent(rig):
    await baseline(rig)
    rig.store.execute("INSERT INTO prefs(category, enabled, updated_ts) VALUES ('position_ouverte', 0, ?)", (rig.clock(),))
    rig.order("o1", "entry"); rig.fill("f1", "o1"); rig.trade()
    await rig.tick(1)
    (m,) = rig.rows(category="position_ouverte")
    assert m["status"] == "suppressed" and "désactivée" in __import__("uqai.notify.store", fromlist=["STATUS_FR"]).STATUS_FR["suppressed"]
    assert len(rig.fake.sent) == 1 and "clôturée" in rig.fake.sent[0]["text"]


# =============================================================================================================== livraison : réseau, retries, ambiguïté
async def test_message_content_and_single_authorised_recipient(rig):
    await baseline(rig)
    rig.trade()
    await rig.tick(1)
    (p,) = rig.fake.sent
    assert p["chat_id"] == CHAT and p["disable_web_page_preview"] is True and TOKEN not in p["text"] and "Position simulée clôturée" in p["text"]
    sent = rig.rows()[0]
    assert sent["status"] == "sent" and sent["remote_id"] == "101" and sent["attempts"] == 1


async def test_network_error_is_retried_on_the_schedule_then_delivered(rig):
    await baseline(rig)
    rig.fake.script = [httpx.ConnectError("down"), httpx.ConnectTimeout("slow")]
    rig.trade()
    await rig.tick(1)
    (m,) = rig.rows()
    assert m["status"] == "pending" and m["attempts"] == 1 and "réseau indisponible" in m["last_error"]
    await rig.tick(10)                                                 # trop tôt (30 s)
    assert rig.rows()[0]["attempts"] == 1
    await rig.tick(25)                                                 # 2e tentative : échoue encore
    assert rig.rows()[0]["attempts"] == 2 and rig.rows()[0]["status"] == "pending"
    await rig.tick(60)                                                 # < 120 s
    assert rig.rows()[0]["attempts"] == 2
    await rig.tick(70)                                                 # 3e tentative : réussit
    m = rig.rows()[0]
    assert m["status"] == "sent" and m["attempts"] == 3 and m["last_error"] is None and len(rig.fake.sent) == 3


async def test_rate_limit_retry_after_is_honoured(rig):
    await baseline(rig)
    rig.fake.script = [(429, {"ok": False, "description": "Too Many Requests", "parameters": {"retry_after": 90}})]
    rig.trade()
    await rig.tick(1)
    assert rig.rows()[0]["status"] == "pending"
    await rig.tick(45)
    assert rig.rows()[0]["attempts"] == 1                              # 90 s demandées par Telegram, pas 30
    await rig.tick(50)
    assert rig.rows()[0]["status"] == "sent"


async def test_server_errors_are_retried_then_marked_not_sent_after_the_last_attempt(rig):
    await baseline(rig)
    rig.fake.script = [(502, {"ok": False})] * 10
    rig.trade()
    for _ in range(12):
        await rig.alive_tick(700)
    (m,) = rig.rows()
    assert m["status"] == "dead" and m["attempts"] == 4 and "HTTP 502" in m["last_error"]       # 1 essai + 3 renvois (calendrier de ce test)
    assert "NON ENVOYÉE" in __import__("uqai.notify.store", fromlist=["STATUS_FR"]).STATUS_FR["dead"]


async def test_ambiguous_timeout_on_a_noncritical_message_is_not_resent(rig):
    await baseline(rig)
    rig.fake.script = [httpx.ReadTimeout("no answer")]
    rig.trade()
    await rig.alive_tick(1)
    await rig.alive_tick(1000)
    (m,) = rig.rows()
    assert m["status"] == "uncertain" and m["ambiguous"] == 1 and len(rig.fake.sent) == 1 and "ignore si le message est arrivé" in m["last_error"]


async def test_ambiguous_timeout_on_a_critical_alert_is_resent_and_flagged(rig):
    await baseline(rig)
    rig.fake.script = [httpx.ReadTimeout("no answer")]
    rig.risk_event()
    await rig.tick(1)
    await rig.tick(40)
    (m,) = rig.rows()
    assert m["status"] == "sent" and m["ambiguous"] == 1 and len(rig.fake.sent) == 2


async def test_invalid_token_pauses_the_queue_without_burning_attempts_then_recovers(rig):
    await baseline(rig)
    rig.fake.script = [(401, {"ok": False, "description": "Unauthorized"})]
    rig.trade()
    await rig.tick(1)
    (m,) = rig.rows()
    assert m["status"] == "pending" and m["attempts"] == 0 and "jeton refusé" in m["last_error"]
    await rig.tick(30)
    assert len(rig.fake.sent) == 1                                      # file en pause : on n'insiste pas
    await rig.tick(300)
    assert rig.rows()[0]["status"] == "sent"


async def test_old_messages_expire_instead_of_arriving_hours_late(tmp_path):
    r = Rig(tmp_path)
    r.heartbeat()
    await baseline(r)
    r.trade()
    r.notifier.channel = None                                           # rien ne peut partir
    await r.alive_tick(1)
    await r.alive_tick(7 * 3600)
    (m,) = r.rows()
    assert m["status"] == "expired" and "trop ancienne" in m["last_error"]
    r.close()


async def test_critical_alerts_go_first_and_live_longer(rig):
    await baseline(rig)
    rig.trade(); rig.trade(reason="stop")
    rig.risk_event()
    await rig.tick(1)
    assert "Erreur critique" in rig.fake.sent[0]["text"]
    assert cat.BY_ID["erreur_critique"].critical and not cat.BY_ID["position_ouverte"].critical


async def test_interrupted_send_on_restart_critical_resent_noncritical_marked_uncertain(rig):
    await baseline(rig)
    rig.store.enqueue_direct({"dedupe_key": "a", "category": "erreur_critique", "kind": "confirme", "severity": "critical", "title": "T", "body": "B", "event_ts": rig.clock()}, rig.clock())
    rig.store.enqueue_direct({"dedupe_key": "b", "category": "position_cloturee", "kind": "confirme", "severity": "info", "title": "T", "body": "B", "event_ts": rig.clock()}, rig.clock())
    rig.store.execute("UPDATE outbox SET status='sending', attempts=1")
    rig.notifier = rig.make_notifier()                                  # processus redémarré
    await rig.tick(1)
    by = {m["dedupe_key"]: m for m in rig.rows()}
    assert by["a"]["status"] == "sent" and by["a"]["ambiguous"] == 1
    assert by["b"]["status"] == "uncertain" and "doublon" in by["b"]["last_error"]
    assert len(rig.fake.sent) == 1


async def test_no_channel_configured_keeps_events_visible_and_reports_it(tmp_path):
    r = Rig(tmp_path, chat=False)
    r.heartbeat()
    r.notifier = r.make_notifier(channel=None)
    await baseline(r)
    r.trade()
    await r.tick(1)
    assert r.rows()[0]["status"] == "pending" and r.fake.sent == []
    st = r.store.kv_get("notifier")
    assert st["channel"]["configured"] is False and "uqai notify setup" in st["channel"]["detail"]
    r.close()


async def test_unreadable_trading_database_does_not_crash_or_invent_events(tmp_path):
    r = Rig(tmp_path)
    r.trade_db_path.unlink()                                            # la base du robot disparaît
    r.reader = TradingReader(r.trade_db_path)
    r.notifier = r.make_notifier()
    out = await r.tick()
    assert out == {"collected": 0, "enqueued": 0, "sent": 0} and r.store.kv_get("notifier")["ts"] == r.clock()
    r.store.close()


async def test_notifier_loop_survives_an_internal_error(rig):
    import asyncio
    boom = {"n": 0}
    orig = rig.notifier.collector.collect

    def flaky(now):
        boom["n"] += 1
        if boom["n"] == 1:
            raise RuntimeError("bug interne avec le secret " + TOKEN)
        return orig(now)

    rig.notifier.collector.collect = flaky
    stop = asyncio.Event()
    rig.cfg = dc.replace(rig.cfg, notify=dc.replace(rig.cfg.notify, poll_s=1.0))
    rig.notifier.cfg = rig.cfg
    task = asyncio.create_task(rig.notifier.run(stop))
    await asyncio.sleep(1.6)
    stop.set()
    await task
    assert boom["n"] >= 2 and TOKEN not in rig.notifier.last_error


def test_only_one_notifier_instance_can_run(tmp_path):
    lock = acquire_lock(tmp_path / "n.lock")
    with pytest.raises(AlreadyRunning):
        acquire_lock(tmp_path / "n.lock")
    lock.close()
    acquire_lock(tmp_path / "n.lock").close()


# =============================================================================================================== test d'envoi demandé par le tableau de bord
async def test_dashboard_test_request_is_sent_by_the_notifier_even_if_categories_are_off(rig):
    await baseline(rig)
    for c in cat.CATEGORIES:
        rig.store.execute("INSERT INTO prefs(category,enabled,updated_ts) VALUES (?,0,?)", (c.id, rig.clock()))
    DashboardAccess(rig.np.db).request_test(rig.clock())
    await rig.tick(1)
    assert len(rig.fake.sent) == 1 and "Test de notification" in rig.fake.sent[0]["text"]
    t = rig.store.query("SELECT * FROM test_requests")[0]
    assert t["status"] == "queued" and t["outbox_id"] and rig.rows(category="test")[0]["status"] == "sent"


async def test_test_request_without_telegram_fails_visibly(tmp_path):
    r = Rig(tmp_path, chat=False)
    r.notifier = r.make_notifier(channel=None)
    r.heartbeat()
    DashboardAccess(r.np.db).request_test(r.clock())
    await r.tick(1)
    t = r.store.query("SELECT * FROM test_requests")[0]
    assert t["status"] == "failed" and "uqai notify setup" in t["note"]
    r.close()


# =============================================================================================================== protection des secrets
def test_scrub_masks_a_token_glued_to_bot_without_a_slash():
    assert TOKEN not in scrub(f"bot{TOKEN}") and TOKEN not in scrub(f"x{TOKEN}y") and TOKEN not in scrub(f"id:{TOKEN}")


def test_scrub_masks_tokens_urls_keys_and_known_secrets():
    s = scrub(f"POST https://api.telegram.org/bot{TOKEN}/sendMessage failed; api_key=ABCD1234 secret: hunter2 {'a' * 60} {'f' * 64} chat {CHAT}", secrets=[str(CHAT)])
    assert TOKEN not in s and "123456789:" not in s and "bot[masqué]" in s and "ABCD1234" not in s and "hunter2" not in s and "a" * 40 not in s and "f" * 40 not in s and str(CHAT) not in s
    assert scrub(scrub(s)) == scrub(s)


async def test_a_telegram_error_echoing_the_token_never_reaches_history_or_logs(rig, caplog):
    await baseline(rig)
    rig.fake.script = [(400, {"ok": False, "description": f"Bad Request: bot{TOKEN} chat {CHAT} api_key=SEKRET99"})]
    rig.trade()
    with caplog.at_level("DEBUG"):
        await rig.tick(1)
    dump = json.dumps(rig.store.query("SELECT * FROM outbox") + rig.store.query("SELECT * FROM kv") + rig.store.query("SELECT * FROM cursors"), default=str) + caplog.text
    assert TOKEN not in dump and "SEKRET99" not in dump and str(CHAT) not in dump.replace(str(T0), "")


async def test_alert_and_error_text_with_secret_shapes_is_masked_in_messages(rig):
    await baseline(rig)
    rig.alerts(("critical", f"auth failed key={'K' * 60} secret=topsecret {'0' * 64}"))
    rig.order("rj", "entry", status="REJECTED", error="EAPI:Invalid key api_key: SHHH")
    await rig.tick(1)
    text = json.dumps(rig.rows(), ensure_ascii=False)
    assert "topsecret" not in text and "SHHH" not in text and "K" * 40 not in text and "0" * 40 not in text and rd_mask() in text


def rd_mask() -> str:
    from uqai.notify.safety import MASK
    return MASK


def test_notify_db_and_status_hold_no_token_or_recipient(tmp_path):
    r = Rig(tmp_path)
    r.heartbeat()
    import asyncio
    asyncio.run(r.tick())
    dump = json.dumps([x for t in ("outbox", "prefs", "cursors", "kv", "test_requests") for x in r.store.query(f"SELECT * FROM {t}")], default=str)
    assert TOKEN not in dump and "AAH-fake" not in dump and f'"chat_id": {CHAT}' not in dump
    assert "recipient" in json.dumps(r.store.kv_get("notifier")["channel"]) and str(CHAT) not in json.dumps(r.store.kv_get("notifier"))
    r.close()


def test_token_and_chat_files_are_private_and_loose_permissions_are_refused(tmp_path):
    np_ = notify_paths(dc.replace(Config(), runtime=dc.replace(Config().runtime, data_dir=str(tmp_path))))
    tg.save_token(np_.token, TOKEN)
    tg.save_chat(np_.chat, CHAT, "Moi")
    for f in (np_.token, np_.chat):
        assert stat.S_IMODE(f.stat().st_mode) == 0o600
    assert tg.load_token(np_.token) == TOKEN and tg.load_chat(np_.chat)["chat_id"] == CHAT
    np_.token.chmod(0o644)
    with pytest.raises(tg.TelegramError, match="chmod 600"):
        tg.load_token(np_.token)
    assert TOKEN not in np_.db.parent.joinpath("x").name


def test_token_is_never_placed_in_a_database_by_the_notify_code():
    src = "".join(p.read_text() for p in (Path(__file__).resolve().parents[1] / "src" / "uqai" / "notify").glob("*.py"))
    assert not re.search(r"kv_set\([^)]*token", src, re.I) and not re.search(r"INSERT[^\n]*token", src, re.I)


# =============================================================================================================== accès du tableau de bord à notify.db
def test_dashboard_access_can_write_only_prefs_and_test_requests(tmp_path):
    r = Rig(tmp_path)
    r.store.apply([{"dedupe_key": "k", "category": "ordre_rejete", "kind": "confirme", "severity": "warn", "title": "t", "body": "b", "event_ts": 1}], {"fills": 7}, T0)
    acc = DashboardAccess(r.np.db)
    acc.set_pref("ordre_rejete", False)
    assert acc.enabled_map()["ordre_rejete"] is False
    acc.set_pref("ordre_rejete", True)
    assert acc.request_test(T0) >= 1
    c = acc._connect(True)
    forbidden = ["INSERT INTO outbox(dedupe_key,category,kind,severity,title,body,event_ts,created_ts,status) VALUES ('x','x','x','x','x','x',1,1,'pending')", "UPDATE outbox SET status='sent'",
                 "DELETE FROM outbox", "UPDATE cursors SET value='0'", "INSERT INTO cursors(name,value) VALUES ('z','1')", "DELETE FROM prefs", "UPDATE test_requests SET status='done'",
                 "DELETE FROM test_requests", "INSERT INTO kv(k,v,ts) VALUES ('notifier','{}',1)", "DROP TABLE outbox", "CREATE TABLE evil(x)", "ALTER TABLE outbox ADD COLUMN x TEXT",
                 f"ATTACH DATABASE '{tmp_path / 'x.db'}' AS x", "PRAGMA journal_mode=DELETE", "CREATE TRIGGER t AFTER INSERT ON prefs BEGIN DELETE FROM outbox; END",
                 "CREATE VIEW v AS SELECT * FROM outbox", "VACUUM"]
    for sql in forbidden:
        with pytest.raises(sqlite3.DatabaseError):
            c.execute(sql)
    c.close()
    assert r.store.cursor("fills") == "7" and len(r.rows()) == 1 and r.rows()[0]["status"] == "pending"
    r.close()


def test_dashboard_read_connection_cannot_write_at_all(tmp_path):
    r = Rig(tmp_path)
    acc = DashboardAccess(r.np.db)
    c = acc._connect(False)
    with pytest.raises(sqlite3.OperationalError):
        c.execute("INSERT INTO prefs(category,enabled,updated_ts) VALUES ('x',1,1)")
    c.close()
    r.close()


def test_dashboard_set_pref_validates_category_server_side_and_test_requests_are_limited(tmp_path):
    r = Rig(tmp_path)
    acc = DashboardAccess(r.np.db)
    for bad in ("", "nope", "outbox; DROP TABLE prefs", "test"):
        with pytest.raises(ValueError):
            acc.set_pref(bad, False)
    acc.request_test(T0)
    with pytest.raises(ValueError, match="en attente"):
        acc.request_test(T0 + 5 * MIN)
    r.store.execute("UPDATE test_requests SET status='queued'")
    with pytest.raises(ValueError, match="par minute"):
        acc.request_test(T0 + 10_000)
    ids = []
    for i in range(1, 5):
        ids.append(acc.request_test(T0 + i * 2 * MIN)); r.store.execute("UPDATE test_requests SET status='queued'")
    with pytest.raises(ValueError, match="5 tests par heure"):
        acc.request_test(T0 + 11 * MIN)
    r.close()


def test_dashboard_access_to_a_missing_database_is_explicit(tmp_path):
    from uqai.notify.store import NotifyUnavailable
    acc = DashboardAccess(tmp_path / "absent.db")
    for fn in (lambda: acc.query("SELECT 1"), lambda: acc.set_pref("ordre_rejete", True), lambda: acc.request_test(T0)):
        with pytest.raises(NotifyUnavailable, match="uqai notify setup"):
            fn()
    assert not (tmp_path / "absent.db").exists()                       # le tableau de bord ne crée jamais notify.db


# =============================================================================================================== Telegram : appairage, état, destinataire
async def test_pairing_accepts_only_the_code_in_a_private_chat_and_ignores_everyone_else():
    fake = FakeTelegram()
    ch = tg.TelegramChannel(TOKEN, None, client=fake.client())
    code = tg.new_pairing_code()
    assert re.fullmatch(r"UQAI-[A-Z2-9]{8}", code)
    fake.updates = []
    me = await ch.verify_token()
    assert me["username"] == "uqai_test_bot"
    stale = {"update_id": 1, "message": {"chat": {"id": 7, "type": "private"}, "text": code}}      # écrit AVANT l'appairage : ignoré
    group = {"update_id": 3, "message": {"chat": {"id": -99, "type": "group", "title": "g"}, "text": code}}
    stranger = {"update_id": 4, "message": {"chat": {"id": 8, "type": "private", "first_name": "Intrus"}, "text": "UQAI-WRONG123"}}
    good = {"update_id": 5, "message": {"chat": {"id": CHAT, "type": "private", "first_name": "Moi"}, "text": f" {code.lower()} "}}
    calls = {"n": 0}
    base = fake.handler

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("getUpdates"):
            calls["n"] += 1
            if calls["n"] == 1:
                return httpx.Response(200, json={"ok": True, "result": [stale]})
            if calls["n"] == 2:
                return httpx.Response(200, json={"ok": True, "result": [group, stranger]})
            return httpx.Response(200, json={"ok": True, "result": [good]})
        return base(request)

    ch.client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    chat_id, name = await ch.pair(code, timeout_s=30)
    assert chat_id == CHAT and name == "Moi" and ch.chat_id == CHAT


async def test_pairing_times_out_with_a_clear_message():
    fake = FakeTelegram()
    ch = tg.TelegramChannel(TOKEN, None, client=fake.client())
    with pytest.raises(tg.TelegramError, match="code non reçu"):
        await ch.pair("UQAI-AAAAAAAA", timeout_s=0.05)


async def test_status_reports_invalid_token_missing_recipient_and_ok():
    ok = tg.TelegramChannel(TOKEN, CHAT, client=FakeTelegram().client())
    st = await ok.status()
    assert st.connected and st.bot_username == "uqai_test_bot" and st.recipient_hint == "•••4242" and str(CHAT) not in json.dumps(st.__dict__)
    none = await tg.TelegramChannel(TOKEN, None, client=FakeTelegram().client()).status()
    assert not none.connected and "uqai notify setup" in none.detail
    bad = httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(401, json={"ok": False, "description": "Unauthorized"})))
    st = await tg.TelegramChannel(TOKEN, CHAT, client=bad).status()
    assert not st.connected and "Jeton refusé" in st.detail
    down = httpx.AsyncClient(transport=httpx.MockTransport(lambda r: (_ for _ in ()).throw(httpx.ConnectError("x"))))
    st = await tg.TelegramChannel(TOKEN, CHAT, client=down).status()
    assert not st.connected and "injoignable" in st.detail and TOKEN not in st.detail


async def test_send_without_a_paired_recipient_is_refused_not_broadcast():
    fake = FakeTelegram()
    r = await tg.TelegramChannel(TOKEN, None, client=fake.client()).send("hello")
    assert not r.ok and r.permanent and fake.sent == []


# =============================================================================================================== rendu
def test_render_never_claims_simulation_when_the_environment_is_unknown_or_real():
    assert rd.env_label({})[1] is False and "inconnu" in rd.env_label({})[0]
    assert rd.env_label({"mode": "LIVE_SPOT"}) == ("TRADING RÉEL", False, False)
    assert rd.env_label({"mode": "PAPER", "paper_venue": {"protection": {"kind": "EMULATED"}}})[2] is True
    title, body = rd.position_closed({"symbol": "BTC/EUR", "pnl": 1.0, "fees": 0.1, "side": "long"}, PARIS, rd.env_label({}), False)
    assert "aucun argent réel" not in body


def test_formatting_helpers():
    assert rd.num(1234.5) == "1 234,50" and rd.money(79000, "BTC/EUR") == "79 000,00 €" and rd.qty(0.00120000) == "0,0012" and rd.duration(3_700_000) == "1 h 1 min"
    assert rd.fmt_ts(T0, PARIS) == "10/03 10:00" and rd.num("x") == "?"


def test_every_category_has_a_label_group_and_description():
    assert len(cat.CATEGORIES) == len({c.id for c in cat.CATEGORIES}) == 11
    for c in cat.CATEGORIES:
        assert c.label and c.description and c.group in cat.GROUPS
    assert {c.id for c in cat.CATEGORIES if c.critical} == {"arret_robot", "erreur_critique", "donnees_perimees", "connexion_perdue", "stop_aveugle", "echec_surveillance"}
    assert cat.TEST not in cat.BY_ID


def test_config_notify_section_loads_and_validates(tmp_path):
    from uqai.config import ConfigError, load_config
    f = tmp_path / "c.toml"
    f.write_text('[notify]\nreport_hour = 20\ntimezone = "UTC"\nretry_schedule_s = [10, 60]\n')
    c = load_config(f)
    assert c.notify.report_hour == 20 and c.notify.retry_schedule_s == (10, 60)
    f.write_text("[notify]\nreport_hour = 30\n")
    with pytest.raises(ConfigError):
        load_config(f)
    f.write_text("[notify]\ntelegram_token = 'x'\n")                      # aucun secret dans la configuration : la clé n'existe pas
    with pytest.raises(ConfigError, match="unknown key"):
        load_config(f)
    assert not any("token" in x.name or "chat" in x.name for x in dc.fields(NotifyConfig))


# =============================================================================================================== lecture seule de la base du robot
async def test_the_notifier_never_writes_to_the_trading_database(rig):
    def snap() -> dict:
        return {t["name"]: rig.db.query(f"SELECT * FROM {t['name']}") for t in rig.db.query("SELECT name FROM sqlite_master WHERE type='table'")}

    rig.order("o0", "entry"); rig.fill("f0", "o0")
    await rig.tick()
    before = snap()
    rig.order("o1", "entry"); rig.fill("f1", "o1"); rig.trade(); rig.risk_event()
    before = snap()
    await rig.tick(1)
    await rig.tick(1)
    assert snap() == before
    with pytest.raises(Exception):
        rig.reader.query("INSERT INTO audit(ts,actor,action,detail) VALUES (1,'x','y','z')")


async def test_collector_only_reads_known_tables_with_select(rig):
    src = (Path(__file__).resolve().parents[1] / "src" / "uqai" / "notify" / "collect.py").read_text()
    assert not re.search(r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b", src.replace("INSERT OR IGNORE", ""))
