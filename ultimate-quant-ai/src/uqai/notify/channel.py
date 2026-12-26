"""Interface d'un canal de notification. Telegram est le premier ; un canal push (Web Push) pourra s'ajouter plus tard SANS toucher au reste : il suffit d'implementer `Channel`."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


@dataclass
class SendResult:
    ok: bool
    remote_id: str | None = None
    error: str = ""
    retryable: bool = False                    # une nouvelle tentative a-t-elle un sens ?
    retry_after_s: float | None = None         # delai impose par le service (ex. Telegram 429)
    ambiguous: bool = False                    # la requete est partie mais on ignore si le message est arrive : un renvoi peut creer un doublon
    permanent: bool = False                    # le canal est inutilisable tant qu'on n'a pas reconfigure (jeton invalide, destinataire bloque...)


@dataclass
class ChannelStatus:
    name: str
    configured: bool
    connected: bool
    detail: str = ""                           # phrase francaise pour l'interface
    bot_username: str | None = None
    recipient_hint: str | None = None          # destinataire MASQUE (ex. "•••4821")


class Channel(Protocol):
    name: str

    async def send(self, text: str) -> SendResult: ...
    async def status(self) -> ChannelStatus: ...
    async def aclose(self) -> None: ...
