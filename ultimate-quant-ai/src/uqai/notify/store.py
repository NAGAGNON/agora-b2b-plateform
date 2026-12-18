"""`notify.db` : la SEULE base ecrite par le systeme de notifications.

Contenu : file d'envoi + historique (`outbox`), preferences par categorie (`prefs`), curseurs de lecture de la base du robot (`cursors`), petit etat (`kv`) et demandes de test
(`test_requests`).  Aucun secret : ni jeton, ni identifiant de conversation.

Deux portes d'entree, de droits differents :
  * `NotifyStore`      -- le processus `uqai notify` (proprietaire). Droits complets sur SA base.
  * `DashboardAccess`  -- le tableau de bord. Lecture de tout ; ECRITURE UNIQUEMENT sur `prefs` (insertion/mise a jour) et `test_requests` (insertion), imposee par un
                          *autorisateur SQLite* (pas par la bonne volonte du code) : toute autre ecriture, tout DDL, ATTACH ou PRAGMA est refuse par SQLite lui-meme.
"""
from __future__ import annotations

import json
import sqlite3
import threading
import time
from collections.abc import Iterable
from pathlib import Path
from typing import Any
from urllib.parse import quote

from . import categories as cat

SCHEMA = """
CREATE TABLE IF NOT EXISTS outbox(
    id INTEGER PRIMARY KEY AUTOINCREMENT, dedupe_key TEXT NOT NULL UNIQUE, category TEXT NOT NULL, kind TEXT NOT NULL, severity TEXT NOT NULL,
    title TEXT NOT NULL, body TEXT NOT NULL, event_ts INTEGER NOT NULL, created_ts INTEGER NOT NULL, status TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, next_attempt_ts INTEGER NOT NULL DEFAULT 0, last_error TEXT, sent_ts INTEGER, remote_id TEXT,
    ambiguous INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_outbox_status ON outbox(status, next_attempt_ts);
CREATE INDEX IF NOT EXISTS ix_outbox_created ON outbox(created_ts);
CREATE TABLE IF NOT EXISTS prefs(category TEXT PRIMARY KEY, enabled INTEGER NOT NULL, updated_ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS cursors(name TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS test_requests(id INTEGER PRIMARY KEY AUTOINCREMENT, created_ts INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', outbox_id INTEGER, note TEXT);
"""

# statuts de l'historique
PENDING, SENDING, SENT = "pending", "sending", "sent"
DEAD, UNCERTAIN, EXPIRED, SUPPRESSED = "dead", "uncertain", "expired", "suppressed"
FINAL_NOT_SENT = (DEAD, UNCERTAIN, EXPIRED)
STATUS_FR = {PENDING: "en attente", SENDING: "envoi en cours", SENT: "envoyée", DEAD: "NON ENVOYÉE (échecs répétés)", UNCERTAIN: "envoi incertain (non renvoyée)",
             EXPIRED: "NON ENVOYÉE (trop ancienne)", SUPPRESSED: "catégorie désactivée (non envoyée)"}


class NotifyUnavailable(Exception):
    """notify.db absente ou illisible."""


def _now() -> int:
    return int(time.time() * 1000)


class NotifyStore:
    def __init__(self, path: str | Path):
        self.path = str(path)
        if self.path != ":memory:":
            Path(self.path).parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.conn = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None, timeout=5.0)
        self.conn.row_factory = sqlite3.Row
        with self._lock:
            if self.path != ":memory:":
                self.conn.execute("PRAGMA journal_mode=WAL")
            self.conn.execute("PRAGMA synchronous=NORMAL")
            self.conn.executescript(SCHEMA)
        if self.path != ":memory:":
            try:
                Path(self.path).chmod(0o600)
            except OSError:
                pass

    # ------------------------------------------------------------------ primitives
    def query(self, sql: str, args: Iterable[Any] = ()) -> list[dict[str, Any]]:
        with self._lock:
            return [dict(r) for r in self.conn.execute(sql, tuple(args)).fetchall()]

    def one(self, sql: str, args: Iterable[Any] = ()) -> dict[str, Any] | None:
        r = self.query(sql, args)
        return r[0] if r else None

    def execute(self, sql: str, args: Iterable[Any] = ()) -> int:
        with self._lock:
            return self.conn.execute(sql, tuple(args)).lastrowid or 0

    def close(self) -> None:
        with self._lock:
            self.conn.close()

    # ------------------------------------------------------------------ kv / cursors
    def kv_set(self, key: str, value: Any, now: int | None = None) -> None:
        self.execute("INSERT INTO kv(k,v,ts) VALUES(?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, ts=excluded.ts", (key, json.dumps(value, default=str), now or _now()))

    def kv_get(self, key: str, default: Any = None) -> Any:
        r = self.one("SELECT v FROM kv WHERE k=?", (key,))
        return json.loads(r["v"]) if r else default

    def cursor(self, name: str) -> str | None:
        r = self.one("SELECT value FROM cursors WHERE name=?", (name,))
        return r["value"] if r else None

    def set_cursor(self, name: str, value: Any) -> None:
        self.execute("INSERT INTO cursors(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value", (name, str(value)))

    # ------------------------------------------------------------------ preferences
    def enabled_map(self) -> dict[str, bool]:
        m = cat.default_enabled()
        for r in self.query("SELECT category, enabled FROM prefs"):
            if r["category"] in m:
                m[r["category"]] = bool(r["enabled"])
        return m

    # ------------------------------------------------------------------ enqueue (atomique avec les curseurs)
    def apply(self, rows: list[dict[str, Any]], cursors: dict[str, Any], now: int) -> int:
        """Insere les evenements ET avance les curseurs dans UNE transaction : un plantage au milieu ne perd rien et ne rejoue rien.
        La cle de deduplication (UNIQUE) est une seconde ceinture : un meme evenement ne produit jamais deux lignes."""
        enabled = self.enabled_map()
        added = 0
        with self._lock:
            self.conn.execute("BEGIN IMMEDIATE")
            try:
                for r in rows:
                    status = PENDING if enabled.get(r["category"], True) else SUPPRESSED
                    cur = self.conn.execute(
                        "INSERT OR IGNORE INTO outbox(dedupe_key, category, kind, severity, title, body, event_ts, created_ts, status) VALUES (?,?,?,?,?,?,?,?,?)",
                        (r["dedupe_key"], r["category"], r["kind"], r["severity"], r["title"], r["body"], r["event_ts"], now, status))
                    added += cur.rowcount
                for k, v in cursors.items():
                    self.conn.execute("INSERT INTO cursors(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value", (k, str(v)))
                self.conn.execute("COMMIT")
            except Exception:
                self.conn.execute("ROLLBACK")
                raise
        return added

    def enqueue_direct(self, r: dict[str, Any], now: int, status: str = PENDING) -> int:
        """Pour les messages qui ne passent pas par les preferences (test)."""
        return self.execute(
            "INSERT OR IGNORE INTO outbox(dedupe_key, category, kind, severity, title, body, event_ts, created_ts, status) VALUES (?,?,?,?,?,?,?,?,?)",
            (r["dedupe_key"], r["category"], r["kind"], r["severity"], r["title"], r["body"], r["event_ts"], now, status))

    # ------------------------------------------------------------------ livraison
    def due(self, now: int, limit: int) -> list[dict[str, Any]]:
        """Les messages a envoyer maintenant : alertes de securite d'abord, puis les plus anciens."""
        crit = ",".join(f"'{c.id}'" for c in cat.CATEGORIES if c.critical)
        return self.query(f"SELECT * FROM outbox WHERE status=? AND next_attempt_ts<=? ORDER BY (category IN ({crit}) OR category='{cat.TEST}') DESC, created_ts, id LIMIT ?",
                          (PENDING, now, limit))

    def mark_sending(self, oid: int) -> None:
        self.execute("UPDATE outbox SET status=?, attempts=attempts+1 WHERE id=? AND status=?", (SENDING, oid, PENDING))

    def mark_sent(self, oid: int, now: int, remote_id: str | None, ambiguous: bool = False) -> None:
        self.execute("UPDATE outbox SET status=?, sent_ts=?, remote_id=?, last_error=NULL, ambiguous=? WHERE id=?", (SENT, now, remote_id, int(ambiguous), oid))

    def mark_retry(self, oid: int, next_ts: int, error: str, ambiguous: bool = False) -> None:
        self.execute("UPDATE outbox SET status=?, next_attempt_ts=?, last_error=?, ambiguous=MAX(ambiguous, ?) WHERE id=?", (PENDING, next_ts, error, int(ambiguous), oid))

    def mark_final(self, oid: int, status: str, error: str, ambiguous: bool = False) -> None:
        self.execute("UPDATE outbox SET status=?, last_error=?, ambiguous=MAX(ambiguous, ?) WHERE id=?", (status, error, int(ambiguous), oid))

    def recover_interrupted(self) -> list[dict[str, Any]]:
        """Au redemarrage : un message reste 'sending' si le processus est mort PENDANT l'envoi. On ne sait pas si Telegram l'a recu. Le traitement (renvoi ou 'incertain') est
        decide par l'appelant selon la criticite ; ici on se contente de les rendre."""
        return self.query("SELECT * FROM outbox WHERE status=?", (SENDING,))

    # ------------------------------------------------------------------ lecture pour l'interface
    def history(self, limit: int = 100) -> list[dict[str, Any]]:
        return self.query("SELECT * FROM outbox ORDER BY id DESC LIMIT ?", (limit,))

    # ------------------------------------------------------------------ demandes de test
    def pending_tests(self) -> list[dict[str, Any]]:
        return self.query("SELECT * FROM test_requests WHERE status='pending' ORDER BY id")

    def finish_test(self, tid: int, status: str, outbox_id: int | None, note: str = "") -> None:
        self.execute("UPDATE test_requests SET status=?, outbox_id=?, note=? WHERE id=?", (status, outbox_id, note[:200], tid))


# ================================================================================================================ acces du tableau de bord
_RO_OK = {sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_FUNCTION, sqlite3.SQLITE_RECURSIVE}
_WRITABLE: dict[str, set[int]] = {"prefs": {sqlite3.SQLITE_INSERT, sqlite3.SQLITE_UPDATE}, "test_requests": {sqlite3.SQLITE_INSERT}}
_TXN_OK = {sqlite3.SQLITE_TRANSACTION, sqlite3.SQLITE_SAVEPOINT}


def _dashboard_authorizer(action: int, a1: str | None, a2: str | None, db: str | None, src: str | None) -> int:
    if action in _RO_OK or action in _TXN_OK:
        return sqlite3.SQLITE_OK
    if action in (sqlite3.SQLITE_INSERT, sqlite3.SQLITE_UPDATE, sqlite3.SQLITE_DELETE):
        return sqlite3.SQLITE_OK if action in _WRITABLE.get(a1 or "", set()) else sqlite3.SQLITE_DENY
    return sqlite3.SQLITE_DENY                                       # DDL, ATTACH, PRAGMA, triggers, vues... : refuses par SQLite


class DashboardAccess:
    """Ce que le tableau de bord peut faire de notify.db. Rien d'autre."""

    MIN_TEST_GAP_MS = 60_000
    MAX_TESTS_PER_HOUR = 5

    def __init__(self, path: str | Path):
        self.path = Path(path)

    def _connect(self, write: bool) -> sqlite3.Connection:
        if not self.path.exists():
            raise NotifyUnavailable("le système de notifications n'est pas initialisé (lancez `uqai notify setup`)")
        try:
            c = sqlite3.connect(f"file:{quote(str(self.path))}?mode={'rw' if write else 'ro'}", uri=True, timeout=3.0, isolation_level=None)
            c.row_factory = sqlite3.Row
            if write:
                c.set_authorizer(_dashboard_authorizer)
            else:
                c.execute("PRAGMA query_only=ON")
            return c
        except sqlite3.Error as e:
            raise NotifyUnavailable(f"notify.db illisible : {e}") from e

    def query(self, sql: str, args: Iterable[Any] = ()) -> list[dict[str, Any]]:
        c = self._connect(False)
        try:
            return [dict(r) for r in c.execute(sql, tuple(args)).fetchall()]
        except sqlite3.Error as e:
            raise NotifyUnavailable(f"lecture impossible : {e}") from e
        finally:
            c.close()

    def kv(self, key: str, default: Any = None) -> Any:
        r = self.query("SELECT v FROM kv WHERE k=?", (key,))
        if not r:
            return default
        try:
            return json.loads(r[0]["v"])
        except (ValueError, TypeError):
            return default

    def enabled_map(self) -> dict[str, bool]:
        m = cat.default_enabled()
        for r in self.query("SELECT category, enabled FROM prefs"):
            if r["category"] in m:
                m[r["category"]] = bool(r["enabled"])
        return m

    def set_pref(self, category: str, enabled: bool, now: int | None = None) -> None:
        if not cat.is_known(category):                                # validation cote serveur, independante de l'interface
            raise ValueError("catégorie inconnue")
        c = self._connect(True)
        try:
            c.execute("INSERT INTO prefs(category, enabled, updated_ts) VALUES(?,?,?) ON CONFLICT(category) DO UPDATE SET enabled=excluded.enabled, updated_ts=excluded.updated_ts",
                      (category, int(bool(enabled)), now or _now()))
        except sqlite3.Error as e:
            raise NotifyUnavailable(f"écriture refusée : {e}") from e
        finally:
            c.close()

    def request_test(self, now: int | None = None) -> int:
        """Cree UNE demande de test (jamais d'envoi ici : seul `uqai notify` parle a Telegram). Limite : 1 par minute, 5 par heure, 1 seule en attente."""
        now = now or _now()
        rows = self.query("SELECT created_ts, status FROM test_requests WHERE created_ts > ? ORDER BY id DESC", (now - 3_600_000,))
        if any(r["status"] == "pending" for r in rows):
            raise ValueError("une demande de test est déjà en attente")
        if rows and now - rows[0]["created_ts"] < self.MIN_TEST_GAP_MS:
            raise ValueError("un test par minute au maximum")
        if len(rows) >= self.MAX_TESTS_PER_HOUR:
            raise ValueError("5 tests par heure au maximum")
        c = self._connect(True)
        try:
            c.execute("INSERT INTO test_requests(created_ts, status) VALUES(?, 'pending')", (now,))
            return int(c.execute("SELECT last_insert_rowid()").fetchone()[0])
        except sqlite3.Error as e:
            raise NotifyUnavailable(f"écriture refusée : {e}") from e
        finally:
            c.close()
