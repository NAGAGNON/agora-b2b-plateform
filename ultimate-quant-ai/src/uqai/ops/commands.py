"""Operator commands that must act INSIDE the running bot (its in-memory risk latch and equity baselines), sent by another process.

The CLI (or the API) cannot touch the bot's objects, and editing the database underneath a running bot would be overwritten by it. So a command is
written as a small row in the shared database and the bot applies it at the start of its next cycle, then deletes it. Every command is audited with
who asked and why, and a command that fails is reported as an alert instead of being retried blindly.

Dependency-free on purpose (only the database): the API process may import it.
"""
from __future__ import annotations

import math
import secrets
import time
from typing import Any

from ..data.db import Database

PREFIX = "cmd."
OPS = ("reset_halt", "cash_flow")
MAX_CASH_FLOW = 10_000_000.0


class BadCommand(ValueError):
    pass


def enqueue(db: Database, op: str, actor: str, note: str, **args: Any) -> str:
    if op not in OPS:
        raise BadCommand(f"unknown operator command {op!r}")
    if len(note.strip()) < 5:
        raise BadCommand("a note of at least 5 characters is required (it goes to the audit trail)")
    if op == "cash_flow":
        amount = args.get("amount")
        if not isinstance(amount, (int, float)) or isinstance(amount, bool) or not math.isfinite(amount) or amount == 0 or abs(amount) > MAX_CASH_FLOW:
            raise BadCommand("amount must be a non-zero finite number (positive = deposit, negative = withdrawal)")
    key = f"{PREFIX}{int(time.time() * 1000):013d}.{secrets.token_hex(4)}"
    db.kv_set(key, {"op": op, "actor": actor, "note": note.strip(), **args})
    db.audit(actor, f"command.queued.{op}", {"key": key, "note": note.strip(), **args})
    return key


def pending(db: Database) -> list[tuple[str, dict[str, Any]]]:
    return [(r["k"], db.kv_get(r["k"]) or {}) for r in db.query("SELECT k FROM kv WHERE k LIKE ? ORDER BY k", (PREFIX + "%",))]


def discard(db: Database, key: str) -> None:
    db.execute("DELETE FROM kv WHERE k=?", (key,))
