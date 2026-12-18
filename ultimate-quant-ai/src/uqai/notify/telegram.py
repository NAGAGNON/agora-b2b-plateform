"""Canal Telegram (API Bot officielle, via httpx : aucune dependance en plus).

Securite :
  * le jeton est lu dans un fichier a part (0600) ou la variable UQAI_TELEGRAM_TOKEN ; jamais dans une base, jamais dans un journal, jamais dans un message d'erreur (toute exception
    est nettoyee : l'URL de l'API contient le jeton) ;
  * UN SEUL destinataire autorise (`telegram.json`), fixe par l'appairage : le systeme n'envoie qu'a ce chat_id et ignore tous les autres ;
  * l'appairage exige un code a usage unique, a envoyer au bot depuis le telephone ; toute autre conversation est ignoree.
"""
from __future__ import annotations

import asyncio
import json
import os
import secrets
import stat
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx

from .channel import ChannelStatus, SendResult
from .safety import scrub

import logging

# httpx / httpcore journalisent l'URL de CHAQUE requete au niveau INFO ; or l'URL de l'API Telegram contient le jeton. On les coupe a WARNING : le jeton ne doit jamais atteindre un journal.
for _name in ("httpx", "httpcore"):
    logging.getLogger(_name).setLevel(logging.WARNING)

API = "https://api.telegram.org"
TOKEN_ENV = "UQAI_TELEGRAM_TOKEN"
MAX_TEXT = 4000                                    # limite Telegram : 4096 caracteres


class TelegramError(Exception):
    """Erreur de configuration / d'appairage (message deja nettoye, sans secret)."""


def mask_chat(chat_id: int | str) -> str:
    s = str(chat_id).lstrip("-")
    return "•••" + s[-4:] if len(s) >= 4 else "•••"


# ================================================================================================================ fichiers de configuration (0600)
def _write_private(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    path.chmod(0o600)


def save_token(path: Path, token: str) -> None:
    _write_private(path, token.strip() + "\n")


def load_token(path: Path) -> str | None:
    env = os.environ.get(TOKEN_ENV, "").strip()
    if env:
        return env
    try:
        if path.stat().st_mode & (stat.S_IRWXG | stat.S_IRWXO):
            raise TelegramError(f"{path.name} est lisible par d'autres utilisateurs : faites `chmod 600` (le jeton donne le contrôle du bot)")
        t = path.read_text(encoding="utf-8").strip()
        return t or None
    except FileNotFoundError:
        return None


def save_chat(path: Path, chat_id: int, name: str = "") -> None:
    _write_private(path, json.dumps({"chat_id": int(chat_id), "name": name[:60], "paired_at": int(time.time() * 1000)}))


def load_chat(path: Path) -> dict[str, Any] | None:
    try:
        d = json.loads(path.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) and isinstance(d.get("chat_id"), int) else None
    except (FileNotFoundError, ValueError):
        return None


def new_pairing_code() -> str:
    return "UQAI-" + "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(8))


# ================================================================================================================ le canal
class TelegramChannel:
    name = "telegram"

    def __init__(self, token: str, chat_id: int | None = None, client: httpx.AsyncClient | None = None, base_url: str = API, timeout_s: float = 15.0):
        self._token, self.chat_id, self.base_url = token, chat_id, base_url.rstrip("/")
        self._own = client is None
        self.client = client or httpx.AsyncClient(timeout=httpx.Timeout(timeout_s, connect=10.0))
        self._me: dict[str, Any] | None = None

    def _clean(self, text: Any) -> str:
        return scrub(str(text), (self._token, str(self.chat_id) if self.chat_id else ""))[:300]

    async def aclose(self) -> None:
        if self._own:
            await self.client.aclose()

    async def _call(self, method: str, payload: dict[str, Any] | None = None, timeout: float | None = None) -> httpx.Response:
        return await self.client.post(f"{self.base_url}/bot{self._token}/{method}", json=payload or {}, **({"timeout": timeout} if timeout else {}))

    # ------------------------------------------------------------------ envoi
    async def send(self, text: str) -> SendResult:
        if self.chat_id is None:
            return SendResult(False, error="aucun destinataire autorisé (appairage non fait)", permanent=True)
        body = {"chat_id": self.chat_id, "text": text[:MAX_TEXT], "disable_web_page_preview": True}
        try:
            r = await self._call("sendMessage", body)
        except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout) as e:
            return SendResult(False, error=f"réseau indisponible ({type(e).__name__})", retryable=True)          # rien n'est parti : renvoi sans risque
        except (httpx.ReadTimeout, httpx.WriteTimeout, httpx.ReadError, httpx.RemoteProtocolError) as e:
            return SendResult(False, error=f"pas de réponse de Telegram ({type(e).__name__})", retryable=True, ambiguous=True)   # parti, issue inconnue
        except httpx.HTTPError as e:
            return SendResult(False, error=self._clean(f"erreur réseau : {type(e).__name__}"), retryable=True, ambiguous=True)
        return self._interpret(r)

    def _interpret(self, r: httpx.Response) -> SendResult:
        try:
            j = r.json()
        except ValueError:
            j = {}
        if r.status_code == 200 and j.get("ok"):
            return SendResult(True, remote_id=str((j.get("result") or {}).get("message_id", "")))
        desc = self._clean(j.get("description") or f"HTTP {r.status_code}")
        if r.status_code == 429:
            return SendResult(False, error=f"limite de débit Telegram : {desc}", retryable=True, retry_after_s=float((j.get("parameters") or {}).get("retry_after", 30)))
        if r.status_code == 401:
            return SendResult(False, error="jeton refusé par Telegram (révoqué ou erroné)", permanent=True)
        if r.status_code in (400, 403, 404):
            return SendResult(False, error=f"Telegram a refusé le message : {desc}", permanent=r.status_code in (403, 404) or "chat not found" in desc.lower())
        if r.status_code >= 500:
            return SendResult(False, error=f"Telegram indisponible (HTTP {r.status_code})", retryable=True)
        return SendResult(False, error=f"réponse inattendue : {desc}", retryable=False)

    # ------------------------------------------------------------------ etat
    async def status(self) -> ChannelStatus:
        hint = mask_chat(self.chat_id) if self.chat_id else None
        try:
            r = await self._call("getMe", timeout=10.0)
        except httpx.HTTPError as e:
            return ChannelStatus("telegram", True, False, f"Telegram injoignable ({type(e).__name__})", None, hint)
        if r.status_code == 401:
            return ChannelStatus("telegram", True, False, "Jeton refusé par Telegram : recréez-le avec @BotFather puis relancez `uqai notify setup`", None, hint)
        try:
            j = r.json()
        except ValueError:
            j = {}
        if r.status_code != 200 or not j.get("ok"):
            return ChannelStatus("telegram", True, False, f"Telegram répond une erreur (HTTP {r.status_code})", None, hint)
        user = (j.get("result") or {}).get("username")
        if self.chat_id is None:
            return ChannelStatus("telegram", True, False, "Bot valide, mais aucun destinataire appairé : lancez `uqai notify setup`", user, None)
        try:
            c = await self._call("getChat", {"chat_id": self.chat_id}, timeout=10.0)
            ok = c.status_code == 200 and c.json().get("ok")
        except (httpx.HTTPError, ValueError):
            return ChannelStatus("telegram", True, False, "Telegram injoignable pour vérifier le destinataire", user, hint)
        if not ok:
            return ChannelStatus("telegram", True, False, "Le destinataire n'est plus joignable (bot bloqué ou conversation supprimée) : refaites l'appairage", user, hint)
        return ChannelStatus("telegram", True, True, "Connecté", user, hint)

    # ------------------------------------------------------------------ appairage
    async def verify_token(self) -> dict[str, Any]:
        try:
            r = await self._call("getMe", timeout=15.0)
        except httpx.HTTPError as e:
            raise TelegramError(f"Telegram injoignable ({type(e).__name__}) : vérifiez la connexion Internet") from None
        if r.status_code == 401:
            raise TelegramError("jeton refusé par Telegram : copiez-le à nouveau depuis @BotFather")
        j = r.json() if r.status_code == 200 else {}
        if not j.get("ok"):
            raise TelegramError(f"réponse inattendue de Telegram (HTTP {r.status_code})")
        self._me = j["result"]
        return self._me

    async def pair(self, code: str, timeout_s: float = 180.0, on_wait: Callable[[], None] | None = None) -> tuple[int, str]:
        """Attend que `code` soit envoyé AU BOT, depuis le telephone ; retourne (chat_id, nom). Tout autre message ou conversation est ignore (et ne recoit aucune reponse)."""
        deadline = time.monotonic() + timeout_s
        offset: int | None = None
        try:                                                                  # on ignore tout ce qui a ete ecrit AVANT le debut de l'appairage
            r = await self._call("getUpdates", {"timeout": 0, "offset": -1})
            if r.status_code == 409:
                raise TelegramError("un webhook est configuré pour ce bot : supprimez-le (deleteWebhook) ou créez un nouveau bot pour les notifications")
            for u in (r.json().get("result") or []):
                offset = int(u["update_id"]) + 1
        except httpx.HTTPError as e:
            raise TelegramError(f"Telegram injoignable ({type(e).__name__})") from None
        while time.monotonic() < deadline:
            if on_wait:
                on_wait()
            try:
                r = await self._call("getUpdates", {"timeout": 20, "offset": offset, "allowed_updates": ["message"]}, timeout=35.0)
            except httpx.HTTPError:
                await asyncio.sleep(2.0)
                continue
            if r.status_code != 200:
                await asyncio.sleep(2.0)
                continue
            for u in (r.json().get("result") or []):
                offset = int(u["update_id"]) + 1
                m = u.get("message") or {}
                chat = m.get("chat") or {}
                if chat.get("type") == "private" and secrets.compare_digest(str(m.get("text", "")).strip().upper(), code.upper()):
                    name = " ".join(x for x in (chat.get("first_name"), chat.get("last_name")) if x) or str(chat.get("username") or "")
                    self.chat_id = int(chat["id"])
                    return self.chat_id, name
        raise TelegramError("code non reçu à temps : relancez `uqai notify setup` et envoyez le code au bot (dans une conversation privée)")
