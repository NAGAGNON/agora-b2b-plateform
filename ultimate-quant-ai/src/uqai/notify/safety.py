"""Garde-fou anti-secret : rien qui ressemble a un jeton, une cle ou un mot de passe ne sort dans un message, un journal ou l'historique."""
from __future__ import annotations

import re
from collections.abc import Iterable

MASK = "[masqué]"
_PATTERNS = (
    re.compile(r"(?<!\d)\d{6,}:[A-Za-z0-9_-]{25,}"),                                           # jeton de bot Telegram (meme colle a "bot", comme dans l'URL de l'API)
    re.compile(r"/bot[^/\s]{10,}/?"),                                                        # URL de l'API Telegram contenant le jeton
    re.compile(r"\b[A-Fa-f0-9]{40,}\b"),                                                     # empreintes / cles hexadecimales longues
    re.compile(r"\b[A-Za-z0-9+/=_-]{48,}\b"),                                                # cles base64 / secrets longs
    re.compile(r"(?i)(api[-_ ]?(?:key|secret)|passphrase|private[-_ ]?key|secret|bearer)\s*[:=]\s*\S+"),
)


def scrub(text: str, secrets: Iterable[str] = ()) -> str:
    """Masque les secrets connus (jeton, destinataire) et tout motif de secret. Idempotent."""
    out = str(text)
    for s in secrets:
        if s and len(s) >= 4:
            out = out.replace(s, MASK)
    for rx in _PATTERNS:
        out = rx.sub(MASK, out)
    return out


def looks_secret(text: str) -> bool:
    return any(rx.search(text) for rx in _PATTERNS)
