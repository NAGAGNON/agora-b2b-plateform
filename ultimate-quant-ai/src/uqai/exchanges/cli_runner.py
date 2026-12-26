"""The ONLY door between this bot and the official Kraken CLI, and it opens onto the paper account only.

Why this module exists: the CLI is one binary that can also place REAL orders, withdraw and transfer. Its own documentation says that with no
workspace selected `kraken order buy` places a real order, without any confirmation. So the protection cannot be left to the CLI. It is built here,
in four independent layers (each one is covered by tests/test_kraken_cli_paper.py):

  1. ALLOWLIST    Every command line is rebuilt from a closed list of verbs, flags and value patterns. `order`, `futures`, `funding`, `withdraw`, `auth`,
                  `earn`, `subaccount`, `ws`, `workspace promote|reset`, `--mode live`, `--real-account`, `--api-key`... cannot be expressed: the code
                  raises CliRefused before any process exists. A forbidden word anywhere in the arguments is refused too (defence in depth).
  2. ENVIRONMENT  The child process gets a hand-built environment: a dedicated HOME, no KRAKEN_* variable, no inherited secret. If the parent
                  environment holds anything that looks like a Kraken credential the bot refuses to start (fail closed), it does not silently strip it.
  3. NO CREDENTIAL ANYWHERE REACHABLE   At start the dedicated HOME is scanned: any stored key, token or sign-in refuses the start. The bot has
                  no code path to the vault (tests/test_architecture.py forbids importing uqai.security from here).
  4. PINNED BINARY   An absolute path, a pinned SHA-256 and a pinned version. Another file, or another version, is refused.

Every call (accepted, failed or refused) is appended to an audit table: argument line, exit code, duration, SHA-256 of what came back.
Nothing in this module reads a secret, writes outside its HOME, or retries a write: an ambiguous outcome is reported, never resent.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import re
import time
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

from .base import AuthError, ExchangeError, ExchangeTimeout, OrderRejected, RateLimited, TransientError


class CliRefused(RuntimeError):
    """A command, flag, environment or file was refused by the safety layers. This is a safety stop, never a transient error."""


# ------------------------------------------------------------------------------------------------ layer 1: the allowlist
FORBIDDEN_TOKENS = frozenset({
    "order", "futures", "funding", "withdraw", "withdrawal", "wallet-transfer", "deposit", "auth", "earn", "subaccount", "ws", "websocket", "streamd", "record",
    "session", "recipe", "playground", "promote", "reset", "setup", "live", "tape", "lab", "explain",
    "--real-account", "--api-key", "--api-secret", "--otp", "--fee-rates-from", "--api-url", "--futures-url", "--ws-public-url", "--ws-auth-url", "--ws-l3-url",
    "--danger-accept-invalid-certs", "--danger-allow-any-url-host", "--validate", "--yes",
})

_SYMBOL = re.compile(r"^[A-Z0-9]{2,12}/[A-Z]{3,4}$")
_NUM = re.compile(r"^\d{1,12}(\.\d{1,14})?$")
_NAME = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
_ID = re.compile(r"^PAPER-\d{1,12}$")
_PAIRS = re.compile(r"^[A-Z0-9]{2,12}/[A-Z]{3,4}(,[A-Z0-9]{2,12}/[A-Z]{3,4}){0,63}$")
_PAPER = re.compile(r"^paper$")
_EUR = re.compile(r"^EUR$")
_TYPE = re.compile(r"^(market|limit)$")

# verb -> (positional patterns, flags {flag: value pattern or None}, workspace flag required)
_SPECS: dict[tuple[str, ...], tuple[tuple[re.Pattern, ...], dict[str, re.Pattern | None], bool]] = {
    ("ticker",): ((_SYMBOL,), {}, False),
    ("workspace", "status"): ((_NAME,), {}, False),
    ("workspace", "balance"): ((_NAME,), {}, False),
    ("workspace", "create"): ((_NAME,), {"--capital": _NUM, "--currency": _EUR, "--mode": _PAPER, "--maker-fee-rate": _NUM, "--taker-fee-rate": _NUM,
                                         "--slippage-rate": _NUM, "--allow-pairs": _PAIRS}, False),
    ("paper", "buy"): ((_SYMBOL, _NUM), {"--type": _TYPE, "--price": _NUM}, True),
    ("paper", "sell"): ((_SYMBOL, _NUM), {"--type": _TYPE, "--price": _NUM}, True),
    ("paper", "orders"): ((), {}, True),
    ("paper", "history"): ((), {}, True),
    ("paper", "cancel"): ((_ID,), {}, True),
    ("paper", "cancel-all"): ((), {}, True),
}
_COMMON_FLAGS: dict[str, re.Pattern | None] = {"-o": re.compile(r"^json$"), "--workspace": _NAME, "--no-update-check": None}
WRITE_VERBS = frozenset({("paper", "buy"), ("paper", "sell"), ("paper", "cancel"), ("paper", "cancel-all"), ("workspace", "create")})


def fmt_num(x: float) -> str:
    """A plain decimal (never scientific notation) with up to 12 decimals, as the allowlist pattern requires."""
    if x != x or x < 0 or x > 1e12:
        raise CliRefused(f"number {x!r} is not an acceptable order parameter")
    s = f"{x:.12f}".rstrip("0").rstrip(".")
    return s or "0"


def validate_argv(argv: Sequence[str]) -> tuple[tuple[str, ...], list[str]]:
    """Return (verb, argv) when every token is allowed; raise CliRefused otherwise. The returned list is what is actually executed."""
    toks = [str(a) for a in argv]
    bad = [t for t in toks if t in FORBIDDEN_TOKENS]
    if bad:
        raise CliRefused(f"forbidden token(s) {bad}: the bot talks to the CLI's PAPER account only")
    verb = next((v for v in sorted(_SPECS, key=len, reverse=True) if tuple(toks[:len(v)]) == v), None)
    if verb is None:
        raise CliRefused(f"command {' '.join(toks[:2])!r} is not on the allowlist")
    pos_pat, flag_pat, ws_required = _SPECS[verb]
    flags = {**_COMMON_FLAGS, **flag_pat}
    rest = toks[len(verb):]
    positionals: list[str] = []
    seen: dict[str, str | None] = {}
    i = 0
    while i < len(rest):
        t = rest[i]
        if t.startswith("-"):
            if t not in flags:
                raise CliRefused(f"flag {t!r} is not allowed for `{' '.join(verb)}`")
            pat = flags[t]
            if pat is None:
                seen[t] = None
                i += 1
            else:
                if i + 1 >= len(rest) or not pat.match(rest[i + 1]):
                    raise CliRefused(f"flag {t!r} needs a value matching {pat.pattern!r}")
                seen[t] = rest[i + 1]
                i += 2
        else:
            positionals.append(t)
            i += 1
    if len(positionals) != len(pos_pat) or not all(p.match(a) for p, a in zip(pos_pat, positionals)):
        raise CliRefused(f"arguments of `{' '.join(verb)}` do not match the allowed patterns")
    if seen.get("-o") != "json":
        raise CliRefused("`-o json` is mandatory (structured output only)")
    if ws_required and "--workspace" not in seen:
        raise CliRefused("`--workspace <name>` must be explicit on every paper command: no dependence on the shell's KRAKEN_WORKSPACE")
    if verb == ("workspace", "create") and seen.get("--mode") != "paper":
        raise CliRefused("a workspace can only be created with --mode paper")
    if verb in (("paper", "buy"), ("paper", "sell")):
        t = seen.get("--type", "market")
        if (t == "limit") != ("--price" in seen):
            raise CliRefused("a limit order needs --price and a market order must not have one")
    return verb, [*verb, *rest]


# ------------------------------------------------------------------------------------------------ layer 2/3: environment and files
_NET_PASSTHROUGH = ("HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "all_proxy", "no_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR",
                    "CURL_CA_BUNDLE", "REQUESTS_CA_BUNDLE")
_CRED_NAME = re.compile(r"(KEY|SECRET|OTP|TOKEN|PASSWORD|PASSPHRASE)", re.I)
_CRED_CONTENT = re.compile(r"(api[_-]?key|api[_-]?secret|private[_-]?key|access[_-]?token|refresh[_-]?token|sign[_-]?in|credential|otp)", re.I)


def parent_environment_problems(environ: Mapping[str, str]) -> list[str]:
    return [f"{k} is set in the environment" for k in environ if k.upper().startswith("KRAKEN_") and _CRED_NAME.search(k)]


def home_credential_problems(home: Path) -> list[str]:
    out: list[str] = []
    if not home.exists():
        return out
    for f in home.rglob("*"):
        if not f.is_file() or f.stat().st_size > 2_000_000:
            continue
        name = f.name.lower()
        try:
            text = f.read_text(encoding="utf-8", errors="ignore") if f.suffix in ("", ".toml", ".json", ".jsonl", ".env", ".txt", ".yaml", ".yml") else ""
        except OSError:
            continue
        if "credential" in name or name in (".env", "secrets.toml") or (text and _CRED_CONTENT.search(text)):
            out.append(str(f.relative_to(home)))
    return out


def fingerprint(path: str | Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


class CliRunner:
    def __init__(self, binary: str, sha256: str, version: str, home: str | Path, *, timeout_s: float = 15.0, audit: Callable[[dict[str, Any]], None] | None = None,
                 environ: Mapping[str, str] | None = None):
        self.binary, self.sha256, self.version = binary, sha256.lower().strip(), version
        self.home, self.timeout_s, self._audit = Path(home), float(timeout_s), audit
        self._environ = dict(os.environ if environ is None else environ)
        self.verified = False

    # -------------------------------------------------------------------------------- start-up verification (synchronous, fail closed)
    def verify(self) -> list[str]:
        notes: list[str] = []
        if not self.binary or not os.path.isabs(self.binary):
            raise CliRefused("cli_paper.binary must be the ABSOLUTE path of the kraken binary you installed (it is never searched on PATH)")
        b = Path(self.binary)
        if not b.is_file() or not os.access(b, os.X_OK):
            raise CliRefused(f"{self.binary} is not an executable file")
        if not re.fullmatch(r"[0-9a-f]{64}", self.sha256):
            raise CliRefused("cli_paper.binary_sha256 must be the pinned SHA-256 of the binary (run `sha256sum <binary>` once you trust that file)")
        actual = fingerprint(b)
        if actual != self.sha256:
            raise CliRefused(f"the binary's SHA-256 ({actual[:16]}...) is not the pinned one ({self.sha256[:16]}...): refusing to run it")
        notes.append(f"binary pinned: sha256 {actual[:16]}...")
        probs = parent_environment_problems(self._environ)
        if probs:
            raise CliRefused("a Kraken credential is present in the environment (" + "; ".join(probs) + "): unset it. The paper bot never needs a key, and refuses to start next to one.")
        self.home.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(self.home, 0o700)
        except OSError:
            pass
        found = home_credential_problems(self.home)
        if found:
            raise CliRefused(f"credential-like content in the CLI's dedicated HOME ({', '.join(found[:5])}): remove it, the paper bot refuses to start next to a key")
        notes.append("dedicated HOME holds no credential")
        self.verified = True
        return notes

    def child_env(self) -> dict[str, str]:
        e = {"PATH": "/usr/bin:/bin", "HOME": str(self.home), "XDG_CONFIG_HOME": str(self.home / ".config"), "XDG_DATA_HOME": str(self.home / ".local" / "share"),
             "XDG_CACHE_HOME": str(self.home / ".cache"), "KRAKEN_NO_UPDATE_CHECK": "1", "KRAKEN_NO_ATTRIBUTION": "1", "LANG": "C.UTF-8"}
        for k in _NET_PASSTHROUGH:
            if k in self._environ:
                e[k] = self._environ[k]
        return e

    async def check_version(self) -> str:
        """`kraken --version` through the same scrubbed environment (this one call is the only one outside the allowlist, and has no argument)."""
        out = await self._spawn(["--version"], raw=True)
        if out.strip() != f"kraken {self.version}":
            raise CliRefused(f"unexpected CLI version {out.strip()!r}; pinned {self.version!r}")
        return out.strip()

    # -------------------------------------------------------------------------------- calls
    async def call(self, argv: Sequence[str]) -> Any:
        if not self.verified:
            raise CliRefused("the runner was not verified (call verify() first): nothing is executed")
        try:
            verb, args = validate_argv(argv)
        except CliRefused as e:
            self._log({"argv": " ".join(map(str, argv))[:300], "rc": None, "refused": str(e)[:300], "ms": 0.0})
            raise
        return await self._spawn(args, write=verb in WRITE_VERBS)

    async def _spawn(self, args: list[str], *, write: bool = False, raw: bool = False) -> Any:
        t0 = time.perf_counter()
        line = " ".join(args)
        proc = await asyncio.create_subprocess_exec(self.binary, *args, stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                                                    env=self.child_env(), cwd=str(self.home))
        try:
            out, _err = await asyncio.wait_for(proc.communicate(), timeout=self.timeout_s)
        except asyncio.TimeoutError:
            proc.kill()
            await proc.wait()
            self._log({"argv": line, "rc": None, "timeout": True, "ms": (time.perf_counter() - t0) * 1000})
            raise ExchangeTimeout(f"kraken CLI timed out after {self.timeout_s:g}s ({args[0]} {args[1] if len(args) > 1 else ''}): outcome UNKNOWN") from None
        except BaseException:
            proc.kill()
            await proc.wait()
            raise
        text = out.decode("utf-8", "replace")
        rec = {"argv": line, "rc": proc.returncode, "ms": (time.perf_counter() - t0) * 1000, "out_sha256": hashlib.sha256(out).hexdigest(), "out_len": len(out)}
        if raw:
            self._log(rec)
            if proc.returncode != 0:
                raise ExchangeError(f"kraken CLI exited with {proc.returncode}")
            return text
        try:
            data = json.loads(text) if text.strip() else None
        except ValueError:
            self._log({**rec, "error": "invalid_json"})
            raise (ExchangeTimeout if write else TransientError)(f"kraken CLI returned invalid JSON (rc {proc.returncode})") from None
        if proc.returncode == 0 and not (isinstance(data, dict) and "error" in data and len(data) <= 3):
            self._log(rec)
            return data
        cat = str(data.get("error", "")) if isinstance(data, dict) else ""
        msg = str(data.get("message", "")) if isinstance(data, dict) else text[:200]
        self._log({**rec, "error": cat or "unknown", "message": msg[:200]})
        if cat == "validation":
            raise OrderRejected(msg, "validation")
        if cat == "auth":
            raise AuthError("the CLI asked for credentials: the bot never supplies any (paper only)")
        if cat == "rate_limit":
            raise RateLimited(msg)
        if write:
            raise ExchangeTimeout(f"kraken CLI write failed with an unclassified error ({cat or proc.returncode}): outcome UNKNOWN, will be resolved by query, never resent")
        raise TransientError(f"kraken CLI read failed ({cat or proc.returncode}): {msg[:120]}")

    def _log(self, rec: dict[str, Any]) -> None:
        if self._audit is not None:
            try:
                self._audit(rec)
            except Exception:                                                                           # noqa: BLE001 - the audit sink must never break trading
                pass
