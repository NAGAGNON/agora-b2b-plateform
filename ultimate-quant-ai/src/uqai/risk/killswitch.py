"""Kill switch.

The authority is a FLAG FILE, not a variable inside the trading process. That makes it:
  * triggerable from outside (`uqai kill`, the dashboard button, a cron job, `touch`) even if the bot is wedged;
  * persistent across restarts (a restarted bot comes back STILL killed until a human resets it);
  * fail-safe: an unreadable or corrupt flag counts as ACTIVE.
Strategies, models and the learning engine must never import this module (enforced by tests/test_architecture.py).

Policies (what the execution engine does when the switch is active):
  block_only     no new entries; resting protective stops stay (default: they are what protects the capital)
  cancel_entries also cancel pending ENTRY orders; stops stay
  flatten        cancel everything and close every position at market (paper/live alike)
"""
from __future__ import annotations

import json
import os
import time
from dataclasses import asdict, dataclass
from pathlib import Path

from ..data.db import Database

POLICIES = ("block_only", "cancel_entries", "flatten")


@dataclass
class KillState:
    ts: int
    reason: str
    actor: str
    policy: str
    corrupt: bool = False


class KillSwitch:
    def __init__(self, flag_path: str | Path, db: Database | None = None):
        self.path, self.db = Path(flag_path), db

    def state(self) -> KillState | None:
        try:
            if not self.path.exists():
                return None
            raw = self.path.read_text(encoding="utf-8")
        except OSError:
            return KillState(0, "kill flag unreadable: failing safe", "system", "block_only", corrupt=True)
        try:
            d = json.loads(raw)
            policy = d.get("policy", "block_only")
            return KillState(int(d.get("ts", 0)), str(d.get("reason", "")), str(d.get("actor", "")), policy if policy in POLICIES else "block_only")
        except (ValueError, TypeError, AttributeError):
            return KillState(0, "kill flag corrupt: failing safe", "system", "block_only", corrupt=True)

    @property
    def active(self) -> bool:
        return self.state() is not None

    def trigger(self, reason: str, actor: str = "operator", policy: str = "block_only") -> KillState:
        if policy not in POLICIES:
            raise ValueError(f"policy must be one of {POLICIES}")
        st = KillState(int(time.time() * 1000), reason, actor, policy)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(asdict(st)), encoding="utf-8")
        os.replace(tmp, self.path)                                  # atomic: never a half-written flag
        if self.db is not None:
            self.db.audit(actor, "kill_switch_triggered", {"reason": reason, "policy": policy})
        return st

    def reset(self, actor: str, note: str) -> bool:
        """Only a human action. Returns True if a flag was removed."""
        if not note.strip():
            raise ValueError("a note explaining why trading may resume is required")
        existed = self.path.exists()
        try:
            self.path.unlink()
        except FileNotFoundError:
            pass
        if self.db is not None:
            self.db.audit(actor, "kill_switch_reset", {"note": note, "existed": existed})
        return existed
