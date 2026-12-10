"""Secrets, API access and the human gate in front of real money.

* Vault: API keys live in ONE encrypted file (scrypt-derived key + Fernet/AES). Never in git, never in the frontend, never in logs.
  A passphrase is needed to unlock it; it is read from the terminal or the UQAI_VAULT_PASSPHRASE variable of the process that runs the bot.
* Redaction: every log line passes through a filter that masks registered secret values and common key patterns.
* API token: the supervision API only accepts a bearer token; only its SHA-256 is stored. Repeated failures are rate limited.
* LiveAuthorization: real trading is armed by a human typing a one-time phrase that embeds a fresh code. It expires, can be revoked
  at any time, and nothing in the strategy / model / learning code has a path to it.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import time
from pathlib import Path
from typing import Any, Callable

from cryptography.fernet import Fernet, InvalidToken

from .config import LiveConfig
from .data.db import Database
from .types import Mode

SCRYPT = {"n": 2 ** 15, "r": 8, "p": 1}


class VaultError(Exception):
    pass


def _derive(passphrase: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return base64.urlsafe_b64encode(hashlib.scrypt(passphrase.encode(), salt=salt, n=n, r=r, p=p, maxmem=128 * 1024 * 1024, dklen=32))


class Vault:
    """Encrypted key/value store for exchange credentials. Values are strings; names are not secret (they are stored in the clear)."""

    def __init__(self, path: str | Path):
        self.path = Path(path)
        self._key: bytes | None = None
        self._salt: bytes | None = None
        self._kdf: dict[str, int] = dict(SCRYPT)
        self._data: dict[str, str] = {}
        self._names: list[str] = []

    @property
    def exists(self) -> bool:
        return self.path.exists()

    def init(self, passphrase: str) -> None:
        if self.exists:
            raise VaultError("a vault already exists here: refusing to overwrite it")
        if len(passphrase) < 10:
            raise VaultError("passphrase too short (10 characters minimum)")
        self._salt = os.urandom(16)
        self._key = _derive(passphrase, self._salt, **self._kdf)
        self._data = {}
        self._save()

    def unlock(self, passphrase: str) -> None:
        try:
            blob = json.loads(self.path.read_text())
            kdf = blob["kdf"]
            salt = base64.b64decode(blob["salt"])
            key = _derive(passphrase, salt, kdf["n"], kdf["r"], kdf["p"])
            data = json.loads(Fernet(key).decrypt(blob["token"].encode()))
        except (OSError, KeyError, ValueError):
            raise VaultError("vault unreadable or corrupt") from None
        except InvalidToken:
            raise VaultError("wrong passphrase") from None
        self._key, self._salt, self._kdf, self._data = key, salt, kdf, data
        self._names = sorted(data)

    def _require(self) -> None:
        if self._key is None:
            raise VaultError("vault is locked")

    def _save(self) -> None:
        self._require()
        blob = {"version": 1, "kdf": self._kdf, "salt": base64.b64encode(self._salt or b"").decode(), "names": sorted(self._data),
                "token": Fernet(self._key).encrypt(json.dumps(self._data).encode()).decode()}      # type: ignore[arg-type]
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(json.dumps(blob))
        os.replace(tmp, self.path)
        os.chmod(self.path, 0o600)

    def set(self, name: str, value: str) -> None:
        self._require()
        self._data[name] = value
        register_secret(value)
        self._save()

    def get(self, name: str) -> str:
        self._require()
        if name not in self._data:
            raise VaultError(f"no secret named {name!r}")
        register_secret(self._data[name])
        return self._data[name]

    def delete(self, name: str) -> None:
        self._require()
        self._data.pop(name, None)
        self._save()

    def names(self) -> list[str]:
        if self._key is not None:
            return sorted(self._data)
        try:
            return list(json.loads(self.path.read_text()).get("names", []))
        except (OSError, ValueError):
            return []


# ------------------------------------------------------------------------------------------ redaction
_SECRETS: set[str] = set()
_PATTERNS = (
    re.compile(r"(?i)(api[_-]?key|api[_-]?secret|secret|passphrase|password|token|authorization|api-sign|api-key)(\"?\s*[:=]\s*\"?)(bearer\s+)?([A-Za-z0-9+/=_\-.]{8,})"),
    re.compile(r"(?i)(bearer\s+)([A-Za-z0-9+/=_\-.]{16,})"),
)


def register_secret(value: str) -> None:
    if value and len(value) >= 6:
        _SECRETS.add(value)


def redact(text: str) -> str:
    for s in sorted(_SECRETS, key=len, reverse=True):
        text = text.replace(s, "***")
    text = _PATTERNS[0].sub(lambda m: f"{m.group(1)}{m.group(2)}***", text)
    return _PATTERNS[1].sub(lambda m: f"{m.group(1)}***", text)


class RedactingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        try:
            record.msg = redact(record.getMessage())
            record.args = ()
        except Exception:                                   # noqa: BLE001 - a logging problem must never break trading
            record.msg = "<unprintable log record>"
            record.args = ()
        return True


def install_log_redaction() -> None:
    f = RedactingFilter()
    root = logging.getLogger()
    root.addFilter(f)
    for h in root.handlers:
        h.addFilter(f)


# ------------------------------------------------------------------------------------------ API token
class ApiAuth:
    def __init__(self, token_file: str | Path, max_failures: int = 5, window_s: float = 60.0, clock: Callable[[], float] = time.time):
        self.file = Path(token_file)
        self.max_failures, self.window_s, self.clock = max_failures, window_s, clock
        self._fails: dict[str, list[float]] = {}

    def create_token(self) -> str:
        """Returns the token ONCE; only its hash is kept."""
        token = secrets.token_urlsafe(32)
        self.file.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(self.file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(hashlib.sha256(token.encode()).hexdigest())
        register_secret(token)
        return token

    def _locked(self, who: str) -> bool:
        now = self.clock()
        self._fails[who] = [t for t in self._fails.get(who, []) if now - t < self.window_s]
        return len(self._fails[who]) >= self.max_failures

    def verify(self, token: str | None, who: str = "?") -> tuple[bool, str]:
        if self._locked(who):
            return False, "too many failed attempts: wait a minute"
        try:
            expected = self.file.read_text().strip()
        except OSError:
            return False, "no API token configured: run `uqai token`"
        if token and hmac.compare_digest(hashlib.sha256(token.encode()).hexdigest(), expected):
            return True, ""
        self._fails.setdefault(who, []).append(self.clock())
        return False, "invalid token"


# ------------------------------------------------------------------------------------------ human gate for live trading
CHALLENGE_TTL_S = 300


class LiveAuthorization:
    """Arming real trading is a two-step, typed-phrase act:  request() -> a phrase containing a fresh code;  confirm(phrase) -> armed for `authorization_ttl_h`.
    `gate()` is the callable the execution engine consults before every real order."""

    KEY, CHALLENGE = "live.authorization", "live.challenge"

    def __init__(self, db: Database, live: LiveConfig, clock: Callable[[], int] | None = None):
        self.db, self.live = db, live
        self.clock = clock or (lambda: int(time.time() * 1000))

    def request(self, mode: Mode, who: str = "owner") -> str:
        if not mode.is_live:
            raise ValueError("only a live mode can be authorised")
        code = f"{secrets.randbelow(10 ** 6):06d}"
        phrase = f"ACTIVER LE TRADING REEL {mode.value} {code}"
        self.db.kv_set(self.CHALLENGE, {"phrase": phrase, "mode": mode.value, "expires": self.clock() + CHALLENGE_TTL_S * 1000})
        self.db.audit(who, "live.authorization.requested", {"mode": mode.value})
        return phrase

    def confirm(self, typed: str, who: str = "owner") -> tuple[bool, str]:
        ch = self.db.kv_get(self.CHALLENGE)
        if not ch:
            return False, "no pending request: ask for a phrase first"
        if self.clock() > ch["expires"]:
            self.db.kv_set(self.CHALLENGE, None)
            return False, "the phrase expired: ask for a new one"
        if not hmac.compare_digest(typed.strip().encode(), ch["phrase"].encode()):
            self.db.audit(who, "live.authorization.refused", {"reason": "phrase mismatch"})
            return False, "the typed phrase does not match"
        ttl = int(self.live.authorization_ttl_h * 3_600_000)
        self.db.kv_set(self.KEY, {"mode": ch["mode"], "granted": self.clock(), "expires": self.clock() + ttl, "by": who})
        self.db.kv_set(self.CHALLENGE, None)
        self.db.audit(who, "live.authorization.granted", {"mode": ch["mode"], "ttl_h": self.live.authorization_ttl_h})
        return True, f"real trading armed for {self.live.authorization_ttl_h:g} h in {ch['mode']}"

    def revoke(self, who: str = "owner") -> None:
        self.db.kv_set(self.KEY, None)
        self.db.kv_set(self.CHALLENGE, None)
        self.db.audit(who, "live.authorization.revoked", {})

    def status(self) -> dict[str, Any]:
        a = self.db.kv_get(self.KEY)
        if not a or self.clock() > a["expires"]:
            return {"armed": False, "mode": None, "expires": None}
        return {"armed": True, "mode": a["mode"], "expires": a["expires"], "by": a.get("by")}

    def gate_for(self, mode: Mode) -> Callable[[], tuple[bool, str]]:
        def gate() -> tuple[bool, str]:
            st = self.status()
            if mode is Mode.LIVE_SPOT and not self.live.spot_enabled:
                return False, "live spot is disabled in the configuration ([live] spot_enabled = false)"
            if mode is Mode.LIVE_DERIVATIVES and not self.live.derivatives_enabled:
                return False, "live derivatives are disabled in the configuration"
            if not st["armed"]:
                return False, "real trading is not armed (or the authorisation expired): a human must authorise it"
            if st["mode"] != mode.value:
                return False, f"the authorisation was granted for {st['mode']}, not {mode.value}"
            return True, "authorised"
        return gate
