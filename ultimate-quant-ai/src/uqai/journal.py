"""Trading Journal: every decision - including NO_TRADE - with the information that existed at that instant.

Rows are written at decision time from objects that already hold only as-of data; nothing here is ever back-filled with later
information. Post-trade analysis lives in the learning engine (`errors_log`) and is linked by trade id, never edited into the
decision row. `explain()` rebuilds the reasoning of one decision.
"""
from __future__ import annotations

import json
from typing import Any

from .data.db import Database
from .types import Action, Decision, Signal


def _j(x: Any) -> str:
    return json.dumps(x, default=str, separators=(",", ":"))


class Journal:
    def __init__(self, db: Database, record_no_trade: bool = True):
        self.db, self.record_no_trade = db, record_no_trade

    def decision(self, d: Decision, *, adaptive_mode: str = "", risk_mode: str = "", regime: str = "", inputs: dict[str, Any] | None = None,
                 order_ids: list[str] | None = None) -> int | None:
        if d.action is Action.NO_TRADE and not self.record_no_trade:
            return None
        return self.db.execute(
            "INSERT INTO decisions(ts, symbol, action, strategy, score, p_est, expectancy_r, cost_r, mode, adaptive_mode, risk_mode, regime, justification, invalidation, rejects, inputs, order_ids, exploratory)"
            " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (d.ts, d.symbol, d.action.value, d.strategy_id, d.score, d.p_est, d.expectancy_r, d.cost_r, d.mode, adaptive_mode, risk_mode, regime, d.justification, d.invalidation,
             _j(d.rejects), _j({**(inputs or {}), "meta": d.meta}), _j(order_ids or []), int(d.exploratory)))

    def signal(self, s: Signal, regime: str) -> int:
        return self.db.execute(
            "INSERT INTO signals(ts, strategy, symbol, direction, tf, entry, stop, targets, confidence, brain, features, regime, outcome_r, meta) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (s.ts, s.strategy_id, s.symbol, int(s.direction.value), s.timeframe, s.entry_ref, s.stop, _j(list(s.targets)), s.confidence, s.brain, _j(sorted(s.features_used)),
             regime, None, _j({"rationale": s.rationale, "invalidation": s.invalidation, "dq": s.data_quality, "tags": s.tags, "limit": s.prefers_limit})))

    def recent(self, limit: int = 100, symbol: str | None = None, actions: tuple[str, ...] | None = None) -> list[dict[str, Any]]:
        q, p = "SELECT * FROM decisions WHERE 1=1", []
        if symbol:
            q, p = q + " AND symbol=?", p + [symbol]
        if actions:
            q, p = q + f" AND action IN ({','.join('?' * len(actions))})", p + list(actions)
        rows = self.db.query(q + " ORDER BY id DESC LIMIT ?", p + [limit])
        for r in rows:
            for k in ("rejects", "inputs", "order_ids"):
                try:
                    r[k] = json.loads(r[k]) if r[k] else None
                except (TypeError, ValueError):
                    pass
        return rows

    def explain(self, decision_id: int) -> dict[str, Any] | None:
        r = self.db.one("SELECT * FROM decisions WHERE id=?", (decision_id,))
        if r is None:
            return None
        for k in ("rejects", "inputs", "order_ids"):
            r[k] = json.loads(r[k]) if r[k] else None
        r["orders"] = [self.db.one("SELECT * FROM orders WHERE client_id=?", (cid,)) for cid in (r["order_ids"] or [])]
        r["fills"] = [f for cid in (r["order_ids"] or []) for f in self.db.query("SELECT * FROM fills WHERE order_id=?", (cid,))]
        return r

    def counts(self, since_ts: int = 0) -> dict[str, int]:
        return {r["action"]: r["n"] for r in self.db.query("SELECT action, COUNT(*) n FROM decisions WHERE ts>=? GROUP BY action", (since_ts,))}
