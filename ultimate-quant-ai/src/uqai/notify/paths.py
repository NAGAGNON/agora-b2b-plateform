"""Emplacements des fichiers du systeme de notifications (dans le dossier de donnees du robot). Le jeton Telegram n'est PAS dans une base : fichier a part, 0600."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from ..config import Config
from ..ops.paths import paths


@dataclass(frozen=True)
class NotifyPaths:
    root: Path
    db: Path                # notify.db : file d'envoi, historique, preferences, curseurs (lisible par le tableau de bord ; aucun secret dedans)
    token: Path             # telegram.token : jeton du bot (jamais lu par le tableau de bord)
    chat: Path              # telegram.json : destinataire autorise (jamais lu par le tableau de bord)
    lock: Path


def notify_paths(cfg: Config) -> NotifyPaths:
    r = paths(cfg).root
    return NotifyPaths(r, r / "notify.db", r / "telegram.token", r / "telegram.json", r / "notify.lock")
