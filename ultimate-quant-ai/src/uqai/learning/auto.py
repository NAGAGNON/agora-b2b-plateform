"""Autonomous learning loop (PAPER ONLY).

What already existed: the robot reviews its closed trades, names the recurring mistake and records a hypothesis ("widen the stop", "wait for the
pull-back", ...). Nobody tested those hypotheses, so nothing ever changed. This module closes the loop, with no human in it:

    hypothesis --(holdout test, bootstrap, net of costs)--> challenger
    challenger --(forward test on data that did not exist when it was made)--> paper champion
    paper champion --(its own trades go bad)--> automatic rollback to the previous champion

Hard walls, enforced here and in `registry.guard_payload`:
- it only ever exists in PAPER (the constructor refuses anything else);
- it can only touch parameters a strategy itself declares tunable: never a risk limit, a stop rule of the Risk Engine, a kill switch or a key;
- it never calls `promote_to_live` (that needs a human, always);
- every action is audited and visible in the registry, and every promotion can be undone by rollback.

It judges on what the robot can see (a few days of candles per timeframe), so most hypotheses will stay "inconclusive" for a long time. That is
the correct answer when the evidence is thin: it keeps waiting instead of guessing.
"""
from __future__ import annotations

import json
from collections.abc import Callable, Mapping
from typing import Any

import pandas as pd

from ..data.db import Database
from ..types import Instrument
from .drift import concept_drift
from .engine import LearningEngine
from .virtual import ShadowCandidates
from .watch import DriftWatch, log_event

MIN_TRADES_TO_JUDGE = 30          # a champion is judged on at least this many of its OWN closed trades
ROLLBACK_BELOW_R = -0.15          # average net R per trade under which a champion is withdrawn
MAX_TESTS_PER_STEP = 3
MIN_VALIDATION_IDEAS = 30         # stricter than the engine default (20): more evidence before a hypothesis can even become a challenger
ADOPT_COOLDOWN_MS = 7 * 86_400_000   # at most one adoption per strategy per week: the more you test, the likelier one passes by luck


class AutoLearner:
    def __init__(self, learning: LearningEngine, db: Database, clock: Callable[[], int], *, scope: str = "paper"):
        if scope != "paper":
            raise PermissionError("the autonomous learner is paper-only; a live change always needs a human")
        self.learning, self.db, self.clock, self.scope = learning, db, clock, scope
        self.watch = DriftWatch(db, clock)                                  # alarms that can only freeze an adoption (never loosen, never trade)
        self.virtual = ShadowCandidates(learning)                           # refused-idea evidence -> hypotheses (never a direct change)

    # ------------------------------------------------------------------ 1. test what the robot proposed
    def _test(self, instruments: Mapping[str, Instrument], candles: Mapping[str, Mapping[str, pd.DataFrame]]) -> dict[str, Any]:
        out: dict[str, Any] = {}
        for hid, res in self.learning.test_pending(instruments, candles, limit=MAX_TESTS_PER_STEP, min_n=MIN_VALIDATION_IDEAS).items():
            out[str(hid)] = {k: res.get(k) for k in ("verdict", "reason", "change", "n_base", "n_var", "diff_r", "diff_lo95")}
        return out

    # ------------------------------------------------------------------ 2. challengers vs champion on unseen data
    def _forward(self, instruments: Mapping[str, Instrument], candles: Mapping[str, Mapping[str, pd.DataFrame]]) -> tuple[dict[str, Any], set[str]]:
        out: dict[str, Any] = {}
        changed: set[str] = set()
        adopted: dict[str, int] = dict(self.db.kv_get("autolearn_adopted") or {})
        for r in self.db.query("SELECT id, name FROM registry WHERE kind='strategy_params' AND status='challenger' ORDER BY id"):
            if self.clock() - int(adopted.get(str(r["name"]), 0)) < ADOPT_COOLDOWN_MS:
                out[str(r["id"])] = {"verdict": "cooldown", "reason": "this strategy already changed parameters in the last 7 days; waiting before another change"}
                continue
            why = self.watch.frozen(str(r["name"]))
            if why:                                                            # an alarm is active: the challenger waits (no look is spent), and the wait is journalled once
                out[str(r["id"])] = {"verdict": "frozen", "reason": why}
                seen = list(self.db.kv_get("learning.frozen_logged") or [])
                key = f"{r['id']}|{why[:40]}"
                if key not in seen:
                    log_event(self.db, self.clock(), "adoption_blocked", str(r["name"]), "warn", {"registry_id": int(r["id"]), "reason": why})
                    self.db.kv_set("learning.frozen_logged", (seen + [key])[-50:])
                continue
            try:
                res = self.learning.forward_test(int(r["id"]), instruments, candles)
            except Exception as e:                                          # noqa: BLE001 - one bad challenger must not stop the others
                out[str(r["id"])] = {"verdict": "error", "reason": f"{type(e).__name__}: {e}"}
                continue
            out[str(r["id"])] = {k: res.get(k) for k in ("verdict", "reason", "n_champion", "n_challenger", "diff_r", "diff_lo95")}
            if res.get("verdict") == "promoted_to_paper":
                changed.add(str(r["name"]))
                adopted[str(r["name"])] = self.clock()
                self.db.kv_set("autolearn_adopted", adopted)
        return out, changed

    # ------------------------------------------------------------------ 3. withdraw a champion whose own trades go bad
    def _watch_champions(self) -> tuple[dict[str, Any], set[str]]:
        out: dict[str, Any] = {}
        changed: set[str] = set()
        for r in self.db.query("SELECT id, name, created_ts FROM registry WHERE kind='strategy_params' AND status='paper_champion'"):
            sid = str(r["name"])
            promo = self.db.one("SELECT MAX(ts) t FROM audit WHERE action='registry.status' AND detail LIKE ? AND detail LIKE ?",
                                (f'%"id": {int(r["id"])},%', '%"to": "paper_champion"%'))
            since = int((promo or {}).get("t") or r["created_ts"] or 0)           # judged only on trades taken AFTER it became the champion
            rs = [float(x["r_mult"]) for x in self.db.query(
                "SELECT r_mult FROM trades WHERE strategy=? AND exit_ts>=? AND r_mult IS NOT NULL ORDER BY exit_ts", (sid, since))]
            info: dict[str, Any] = {"trades_since_promotion": len(rs)}
            if len(rs) >= MIN_TRADES_TO_JUDGE:
                mean = sum(rs) / len(rs)
                drift = concept_drift(rs)
                info.update(mean_r=round(mean, 4), drift_alarm=bool(drift.get("alarm")))
                if mean < ROLLBACK_BELOW_R:
                    restored = self.learning.registry.rollback("strategy_params", sid, "paper", actor="auto")
                    self.learning.note_rollback(int(r["id"]))                    # the withdrawn change is closed in the ledger: it cannot come straight back
                    info.update(action="rolled_back", restored=restored)
                    changed.add(sid)
            out[sid] = info
        return out, changed

    # ------------------------------------------------------------------ the whole step
    def step(self, instruments: Mapping[str, Instrument], candles: Mapping[str, Mapping[str, pd.DataFrame]]) -> dict[str, Any]:
        """Blocking (CPU-bound): the runtime calls it in a worker thread. Returns the report; `report["changed"]` lists strategies whose champion changed."""
        report: dict[str, Any] = {"ts": self.clock(), "scope": self.scope}
        changed: set[str] = set()
        report["drift"] = self.watch.run(candles)                           # alarms first: they decide whether a challenger may be adopted in this very step
        try:
            report["shadow_candidates"] = self.virtual.scan()
        except Exception as e:                                              # noqa: BLE001
            report["shadow_candidates"] = {"error": f"{type(e).__name__}: {e}"}
        try:
            report["tested"] = self._test(instruments, candles)
        except Exception as e:                                              # noqa: BLE001
            report["tested"] = {"error": f"{type(e).__name__}: {e}"}
        fwd, ch1 = self._forward(instruments, candles)
        report["forward"] = fwd
        watch, ch2 = self._watch_champions()
        report["champions"] = watch
        changed |= ch1 | ch2
        report["changed"] = sorted(changed)
        self.db.execute("INSERT INTO audit(ts, actor, action, detail) VALUES (?,?,?,?)", (self.clock(), "auto-learner", "step", json.dumps(report, default=str)[:4000]))
        self.db.kv_set("autolearn_report", report)
        return report
