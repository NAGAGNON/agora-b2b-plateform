"""Le processus de notification : lire (lecture seule) -> ranger dans la file -> envoyer. Une seule instance a la fois (verrou de fichier : deux instances produiraient des doublons)."""
from __future__ import annotations

import asyncio
import fcntl
import logging
import time
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import IO, Any

from ..config import Config
from . import categories as cat
from . import render as rd
from .channel import Channel
from .collect import Collector
from .reader import TradingReader
from .safety import scrub
from .store import DEAD, EXPIRED, NotifyStore, UNCERTAIN

log = logging.getLogger("uqai.notify")


class AlreadyRunning(Exception):
    """Une autre instance de `uqai notify` tourne deja."""


def acquire_lock(path: Path) -> IO[str]:
    path.parent.mkdir(parents=True, exist_ok=True)
    f = open(path, "a+", encoding="utf-8")                                   # noqa: SIM115 - le verrou vit tant que le fichier reste ouvert
    try:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        f.close()
        raise AlreadyRunning("une autre instance de `uqai notify` tourne déjà") from None
    return f


def _now() -> int:
    return int(time.time() * 1000)


class Notifier:
    def __init__(self, cfg: Config, store: NotifyStore, reader: TradingReader, channel: Channel | None, clock: Callable[[], int] | None = None,
                 sleep: Callable[[float], Awaitable[None]] | None = None):
        self.cfg, self.store, self.reader, self.channel = cfg, store, reader, channel
        self.clock, self.sleep = clock or _now, sleep or asyncio.sleep
        self.collector = Collector(reader, store, cfg)
        self.tz = rd.tz_of(cfg.notify.timezone)
        self._recovered = False
        self._blocked_until = 0
        self._chan_status: dict[str, Any] = {"configured": channel is not None, "connected": False, "detail": "aucun canal configuré : lancez `uqai notify setup`"}
        self._chan_checked = 0
        self.last_error = ""

    # ------------------------------------------------------------------ demarrage : messages interrompus
    def recover(self, now: int) -> int:
        n = 0
        for o in self.store.recover_interrupted():
            n += 1
            if cat.BY_ID.get(o["category"]) and cat.BY_ID[o["category"]].critical or o["category"] == cat.TEST:
                self.store.mark_retry(o["id"], now, "envoi interrompu par un arrêt : renvoi (un doublon est possible)", ambiguous=True)
            else:
                self.store.mark_final(o["id"], UNCERTAIN, "envoi interrompu par un arrêt : on ignore si Telegram l'a reçu ; non renvoyé pour éviter un doublon", ambiguous=True)
        return n

    # ------------------------------------------------------------------ un tour
    async def tick(self) -> dict[str, int]:
        now = self.clock()
        if not self._recovered:
            self.recover(now)
            self._recovered = True
        rows, cursors = self.collector.collect(now)
        added = self.store.apply(rows, cursors, now) if (rows or cursors) else 0
        self._test_requests(now)
        sent = await self._deliver(now)
        await self._publish(now)
        return {"collected": len(rows), "enqueued": added, "sent": sent}

    def _test_requests(self, now: int) -> None:
        for t in self.store.pending_tests():
            if self.channel is None:
                self.store.finish_test(t["id"], "failed", None, "Telegram n'est pas configuré (`uqai notify setup`)")
                continue
            title, body = rd.test_message(self.tz, now)
            oid = self.store.enqueue_direct({"dedupe_key": f"test:{t['id']}", "category": cat.TEST, "kind": "confirme", "severity": "info", "title": title, "body": body, "event_ts": now}, now)
            self.store.finish_test(t["id"], "queued", oid or None)

    async def _deliver(self, now: int) -> int:
        sent = 0
        n = self.cfg.notify
        if self.channel is None or now < self._blocked_until:
            self._expire(now)
            return 0
        for o in self.store.due(now, n.max_per_tick):
            if self._expire_one(o, now):
                continue
            c = cat.BY_ID.get(o["category"])
            critical = bool(c and c.critical) or o["category"] == cat.TEST
            text = scrub(f"{o['title']}\n\n{o['body']}")
            self.store.mark_sending(o["id"])
            try:
                res = await self.channel.send(text)
            except Exception as e:                                           # noqa: BLE001 - un canal defaillant ne doit jamais tuer le notifier
                self.store.mark_retry(o["id"], now + int(n.retry_schedule_s[0] * 1000), scrub(f"erreur interne du canal : {type(e).__name__}"), ambiguous=True)
                continue
            attempts = (self.store.one("SELECT attempts FROM outbox WHERE id=?", (o["id"],)) or {}).get("attempts", 1)
            if res.ok:
                self.store.mark_sent(o["id"], self.clock(), res.remote_id, ambiguous=bool(o.get("ambiguous")))
                sent += 1
                if n.min_interval_s > 0:
                    await self.sleep(n.min_interval_s)
            elif res.permanent:                                              # configuration a corriger : on ne brule pas les tentatives, on met la file en pause
                self.store.execute("UPDATE outbox SET attempts=MAX(attempts-1,0) WHERE id=?", (o["id"],))
                self.store.mark_retry(o["id"], now + 300_000, res.error)
                self._blocked_until = now + 300_000
                break
            elif res.ambiguous and not critical:
                self.store.mark_final(o["id"], UNCERTAIN, f"{res.error} — on ignore si le message est arrivé ; non renvoyé pour éviter un doublon", ambiguous=True)
            elif res.retryable and attempts <= len(n.retry_schedule_s):
                delay = max(n.retry_schedule_s[attempts - 1], res.retry_after_s or 0.0)
                self.store.mark_retry(o["id"], now + int(delay * 1000), res.error, ambiguous=res.ambiguous)
                if res.retry_after_s:
                    self._blocked_until = now + int(res.retry_after_s * 1000)
                    break
            else:
                self.store.mark_final(o["id"], DEAD, res.error or "échec définitif")
        self._expire(now)
        return sent

    def _expire_one(self, o: dict[str, Any], now: int) -> bool:
        c = cat.BY_ID.get(o["category"])
        limit_h = self.cfg.notify.critical_max_age_h if (c and c.critical) else self.cfg.notify.max_age_h
        if now - o["created_ts"] > limit_h * 3_600_000:
            self.store.mark_final(o["id"], EXPIRED, f"plus de {limit_h:g} h d'attente : trop ancienne pour être encore utile (dernière erreur : {o.get('last_error') or 'aucune'})")
            return True
        return False

    def _expire(self, now: int) -> None:
        for o in self.store.query("SELECT * FROM outbox WHERE status='pending' AND ? - created_ts > ?", (now, int(self.cfg.notify.max_age_h * 3_600_000))):
            self._expire_one(o, now)

    # ------------------------------------------------------------------ etat publie pour l'interface
    async def _publish(self, now: int) -> None:
        if self.channel is not None and now - self._chan_checked >= 60_000:
            self._chan_checked = now
            try:
                st = await self.channel.status()
                self._chan_status = {"configured": st.configured, "connected": st.connected, "detail": st.detail, "bot_username": st.bot_username, "recipient": st.recipient_hint}
            except Exception as e:                                           # noqa: BLE001
                self._chan_status = {"configured": True, "connected": False, "detail": scrub(f"état du canal indisponible ({type(e).__name__})")}
        self.store.kv_set("notifier", {"ts": now, "channel": self._chan_status, "name": getattr(self.channel, "name", None), "last_error": self.last_error,
                                       "paused_until": self._blocked_until or None}, now)

    # ------------------------------------------------------------------ boucle
    async def run(self, stop: asyncio.Event) -> None:
        while not stop.is_set():
            try:
                await self.tick()
                self.last_error = ""
            except Exception as e:                                           # noqa: BLE001 - une erreur de lecture ou de logique ne doit jamais arreter la surveillance
                self.last_error = scrub(f"{type(e).__name__}: {e}")[:200]
                log.warning("notify tick failed: %s", self.last_error)
            try:
                await asyncio.wait_for(stop.wait(), timeout=self.cfg.notify.poll_s)
            except asyncio.TimeoutError:
                pass
