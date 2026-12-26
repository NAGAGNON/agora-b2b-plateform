"""Versioned registry for anything the learning loop may change: strategy parameters, models.

Life cycle:  candidate -> challenger (passed offline tests) -> paper_champion (beat the champion in paper) -> live_champion (a HUMAN said yes)
             any state -> degraded (drift) | rejected | retired.   `rollback` re-installs the previous champion of the same scope.

Hard rules enforced here, not by convention:
* a payload may not touch risk limits, leverage, kill switch, credentials or margin (forbidden keys are refused, at any nesting depth);
* strategy-parameter payloads may only use parameters the strategy itself declares as tunable;
* nothing becomes `live_champion` without `human_confirmed=True`, and every transition is written to the audit trail.
"""
from __future__ import annotations

import json
import time
from dataclasses import replace
from typing import Any, Callable

from ..config import Config
from ..data.db import Database

FORBIDDEN_FRAGMENTS = ("risk", "leverage", "limit", "kill", "halt", "drawdown", "loss", "margin", "withdraw", "secret", "api", "credential", "password", "token", "live_gate")
STATUSES = ("candidate", "challenger", "paper_champion", "live_champion", "degraded", "rejected", "retired")
CHAMPION = ("paper_champion", "live_champion")


class ForbiddenChange(ValueError):
    pass


def _walk_keys(x: Any):
    if isinstance(x, dict):
        for k, v in x.items():
            yield str(k)
            yield from _walk_keys(v)
    elif isinstance(x, (list, tuple)):
        for v in x:
            yield from _walk_keys(v)


def guard_payload(kind: str, name: str, payload: dict[str, Any], allowed: dict[str, set[str]] | None = None) -> None:
    for k in _walk_keys(payload):
        low = k.lower()
        if any(f in low for f in FORBIDDEN_FRAGMENTS):
            raise ForbiddenChange(f"'{k}' touches a protected area: the learning loop may never change it")
    if kind == "strategy_params":
        if allowed is None:
            raise ForbiddenChange("no allow-list given for strategy parameters")
        ok = allowed.get(name)
        if ok is None:
            raise ForbiddenChange(f"unknown strategy {name!r}")
        bad = [k for k in payload if k not in ok]
        if bad:
            raise ForbiddenChange(f"{name}: parameters {bad} are not declared tunable (allowed: {sorted(ok)})")


def tunable_params(strategies: dict[str, Any]) -> dict[str, set[str]]:
    """Strategy id -> parameters the learning loop may propose changes to: numeric defaults the strategy declares, plus its signal timeframe."""
    out: dict[str, set[str]] = {}
    for sid, st in strategies.items():
        keys = {k for k, v in getattr(st, "default_params", {}).items() if isinstance(v, (int, float)) and not isinstance(v, bool)}
        out[sid] = keys | {"signal_tf"}
    return out


class Registry:
    def __init__(self, db: Database, clock: Callable[[], int] | None = None):
        self.db = db
        self.clock = clock or (lambda: int(time.time() * 1000))

    def _audit(self, action: str, detail: dict[str, Any], actor: str = "learning") -> None:
        self.db.execute("INSERT INTO audit(ts, actor, action, detail) VALUES (?,?,?,?)", (self.clock(), actor, action, json.dumps(detail, default=str)))

    def register(self, kind: str, name: str, payload: dict[str, Any], metrics: dict[str, Any] | None = None, *, parent: int | None = None, status: str = "candidate",
                 note: str = "", allowed: dict[str, set[str]] | None = None) -> int:
        guard_payload(kind, name, payload, allowed)
        if status not in STATUSES:
            raise ValueError(status)
        v = (self.db.one("SELECT MAX(version) v FROM registry WHERE kind=? AND name=?", (kind, name)) or {}).get("v") or 0
        rid = self.db.execute("INSERT INTO registry(kind,name,version,status,payload,metrics,created_ts,parent,note) VALUES (?,?,?,?,?,?,?,?,?)",
                              (kind, name, v + 1, status, json.dumps(payload, default=str), json.dumps(metrics or {}, default=str), self.clock(), parent, note))
        self._audit("registry.register", {"id": rid, "kind": kind, "name": name, "version": v + 1, "status": status})
        return int(rid)

    def get(self, rid: int) -> dict[str, Any]:
        r = self.db.one("SELECT * FROM registry WHERE id=?", (rid,))
        if r is None:
            raise KeyError(rid)
        r["payload"], r["metrics"] = json.loads(r["payload"] or "{}"), json.loads(r["metrics"] or "{}")
        return r

    def set_status(self, rid: int, status: str, note: str = "", actor: str = "learning") -> None:
        old = self.get(rid)["status"]
        self.db.execute("UPDATE registry SET status=?, note=? WHERE id=?", (status, note or "", rid))
        self._audit("registry.status", {"id": rid, "from": old, "to": status, "note": note}, actor)

    def current(self, kind: str, name: str, scope: str) -> dict[str, Any] | None:
        """Champion for `scope` ('paper' | 'live'). Live trading only ever sees live champions; paper sees the paper champion, else the live one."""
        order = ("live_champion",) if scope == "live" else ("paper_champion", "live_champion")
        for st in order:
            r = self.db.one("SELECT id FROM registry WHERE kind=? AND name=? AND status=? ORDER BY version DESC LIMIT 1", (kind, name, st))
            if r:
                return self.get(r["id"])
        return None

    def promote_to_challenger(self, rid: int, evidence: dict[str, Any]) -> None:
        self.set_status(rid, "challenger", json.dumps(evidence, default=str)[:500])

    def promote_to_paper(self, rid: int, evidence: dict[str, Any]) -> int | None:
        row = self.get(rid)
        if row["status"] != "challenger":
            raise ValueError("only a challenger can be promoted to paper champion")
        prev = self.db.one("SELECT id FROM registry WHERE kind=? AND name=? AND status='paper_champion'", (row["kind"], row["name"]))
        if prev:
            self.set_status(prev["id"], "retired", f"replaced by {rid}")
        self.set_status(rid, "paper_champion", json.dumps(evidence, default=str)[:500])
        return prev["id"] if prev else None

    def promote_to_live(self, rid: int, *, human_confirmed: bool, who: str = "") -> None:
        if not human_confirmed:
            raise PermissionError("live promotion requires an explicit human confirmation")
        row = self.get(rid)
        if row["status"] != "paper_champion":
            raise ValueError("only a paper champion can go live: it must have run in paper first")
        prev = self.db.one("SELECT id FROM registry WHERE kind=? AND name=? AND status='live_champion'", (row["kind"], row["name"]))
        if prev:
            self.set_status(prev["id"], "retired", f"replaced by {rid}", actor=who or "human")
        self.set_status(rid, "live_champion", "human confirmed", actor=who or "human")

    def rollback(self, kind: str, name: str, scope: str, actor: str = "human") -> int | None:
        """Retire the current champion of `scope` and re-install the most recent retired one before it. Returns the restored id (None: nothing to restore, scope left empty)."""
        st = "live_champion" if scope == "live" else "paper_champion"
        cur = self.db.one("SELECT id, version FROM registry WHERE kind=? AND name=? AND status=?", (kind, name, st))
        if cur is None:
            return None
        self.set_status(cur["id"], "degraded", "rolled back", actor)
        prev = self.db.one("SELECT id FROM registry WHERE kind=? AND name=? AND status='retired' AND version<? ORDER BY version DESC LIMIT 1", (kind, name, cur["version"]))
        if prev:
            self.set_status(prev["id"], st, "restored by rollback", actor)
            return int(prev["id"])
        return None

    def history(self, kind: str | None = None, name: str | None = None) -> list[dict[str, Any]]:
        q, p = "SELECT id, kind, name, version, status, created_ts, parent, note FROM registry WHERE 1=1", []
        if kind:
            q, p = q + " AND kind=?", p + [kind]
        if name:
            q, p = q + " AND name=?", p + [name]
        return self.db.query(q + " ORDER BY created_ts, id", p)


def apply_champions(cfg: Config, reg: Registry, scope: str) -> Config:
    """Config with the champions' strategy parameters applied for `scope`. Risk limits are not even looked at: they live in `cfg.risk`, untouched."""
    over = {k: dict(v) for k, v in cfg.strategies.items()}
    rows = reg.db.query("SELECT DISTINCT name FROM registry WHERE kind='strategy_params'")
    for r in rows:
        cur = reg.current("strategy_params", r["name"], scope)
        if cur:
            over.setdefault(r["name"], {}).update(cur["payload"])
    return replace(cfg, strategies=over)
