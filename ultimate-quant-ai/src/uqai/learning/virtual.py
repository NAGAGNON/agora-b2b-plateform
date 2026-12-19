"""Virtual learning: turn what the refused ideas WOULD have done (`uqai shadow`) into hypotheses worth looking at, without ever acting on them.

What it does. A refused idea is judged later on the real candles, net of costs (`shadow_outcomes`). When a whole GROUP of refused ideas (one strategy, one
refusal reason) keeps winning after costs, that is a clue that the filter behind the refusal may be too strict. The clue becomes a hypothesis, and that is
ALL it becomes:

* it needs MIN_CASES judged ideas spread over MIN_BLOCKS distinct days (a handful of lucky days is not a group);
* the group's mean net R must be positive with a cautious lower bound (whole-day blocks, bootstrap AND Student-t, whichever is lower), at a level corrected for
  the number of groups examined (Bonferroni): screening 20 groups and keeping the best one would otherwise always find something;
* safety refusals (defensive mode, kill switch, uncertain account state, bad data, announcement blackout, daily limit, no free slot) are NEVER candidates:
  they protect the capital, and "they would have won" is exactly what a safety rule looks like in hindsight;
* a candidate that no strategy parameter can express (a cost filter, a regime filter, the brains' vote...) is recorded as an OBSERVATION for a human: the robot
  cannot change those filters, and nothing here tries to;
* a candidate a strategy parameter CAN express is queued as an ordinary hypothesis, and has to pass the same block-paired test on unseen data, the same
  correction for repeated looks and the same forward test as any idea of the robot's own. The period of the refused ideas is its generation window: it is
  excluded from the validation;
* at most MAX_NEW_PER_SCAN candidates per scan, and the ledger refuses an equivalent one while it is active or inside its retry delay.

Nothing here changes a setting, a limit, a decision or an order. It writes hypotheses and journal lines.
"""
from __future__ import annotations

import json
from typing import Any

import numpy as np

from .engine import LearningEngine
from .ledger import ALPHA, STEP, fingerprint
from .stats import MIN_BLOCKS, block_lower_mean
from .watch import log_event

MIN_CASES = 30                                   # judged refused ideas in the group (the same number as `uqai shadow` needs to draw any conclusion)
MAX_NEW_PER_SCAN = 2
SAFETY_CATEGORIES = frozenset({"mode defensif", "arret d'urgence", "etat du compte incertain", "qualite des donnees", "annonce economique", "limite quotidienne",
                               "plus de place", "vente a decouvert indisponible", "delai apres un trade", "anti-aller-retour", "refus a l'execution"})
# refusal reason -> (strategy parameter that expresses the same idea, factor applied to it). Only these can become a testable hypothesis.
PARAM_FOR_CATEGORY: dict[str, tuple[str, float]] = {"mouvement deja avance": ("max_dist_atr", STEP)}


class ShadowCandidates:
    def __init__(self, learning: LearningEngine):
        self.learning, self.db, self.clock = learning, learning.db, learning.clock

    def groups(self) -> list[dict[str, Any]]:
        rows = self.db.query("SELECT strategy, category, ts, resolved_ts, r_net FROM shadow_outcomes WHERE resolved=1 AND filled=1 AND taken=0 AND r_net IS NOT NULL")
        by: dict[tuple[str, str], list[dict[str, Any]]] = {}
        for r in rows:
            if str(r["category"]) in SAFETY_CATEGORIES:
                continue
            by.setdefault((str(r["strategy"]), str(r["category"])), []).append(r)
        out = []
        for (sid, cat), rs in by.items():
            ts = np.array([int(x["ts"]) for x in rs], np.int64)
            out.append({"strategy": sid, "category": cat, "n": len(rs), "ts": ts, "r": np.array([float(x["r_net"]) for x in rs]),
                        "from": int(ts.min()), "to": int(max(int(x["resolved_ts"] or x["ts"]) for x in rs)), "days": int(len(set(ts // 86_400_000)))})
        return out

    def scan(self) -> dict[str, Any]:
        eligible = [g for g in self.groups() if g["n"] >= MIN_CASES and g["days"] >= MIN_BLOCKS and g["strategy"] in self.learning._strategies]
        rep: dict[str, Any] = {"groups_examined": len(eligible), "created": [], "screened_out": 0}
        if not eligible:
            return rep
        alpha = ALPHA / len(eligible)                                                  # Bonferroni over the groups looked at
        rep["screening_level"] = alpha
        ranked = []
        for g in eligible:
            st = block_lower_mean(g["r"], g["ts"], alpha)
            g["mean"], g["lo"] = st["mean"], st["lo"]
            if st["lo"] is not None and st["lo"] > 0 and st["mean"] > 0:
                ranked.append(g)
            else:
                rep["screened_out"] += 1
        for g in sorted(ranked, key=lambda x: -x["lo"])[:MAX_NEW_PER_SCAN]:
            hid = self._record(g, alpha)
            if hid:
                rep["created"].append(hid)
        return rep

    def _record(self, g: dict[str, Any], alpha: float) -> int | None:
        sid, cat = g["strategy"], g["category"]
        evidence = {"category": cat, "n": g["n"], "days": g["days"], "mean_net_r": round(g["mean"], 4), "lower_bound": round(g["lo"], 4), "screening_level": alpha}
        change: dict[str, Any] | None = None
        note = ""
        if cat in PARAM_FOR_CATEGORY:
            key, factor = PARAM_FOR_CATEGORY[cat]
            default = self.learning._strategies[sid].default_params.get(key)
            if isinstance(default, (int, float)) and key in self.learning.allowed.get(sid, ()):
                cur = float(self.learning._current_params(sid).get(key, default))
                cand = {key: round(cur * factor, 2)}
                ok, why = self.learning._within_bounds(sid, cand)
                if ok and cand[key] != cur:
                    change = cand
                else:
                    note = why or "already in force"
        body = change or {"observe": f"shadow:{cat}"}
        fp = fingerprint(sid, body)
        allowed, _why = self.learning.ledger.may_propose(fp, sid)
        if not allowed:
            return None
        status = "proposed" if change else "observation"
        statement = (f"{sid}: {g['n']} ideas refused for '{cat}' would have averaged {g['mean']:+.2f} R net of costs over {g['days']} days "
                     f"(lower bound {g['lo']:+.2f} R at level {alpha:.4f}). " +
                     ("Candidate change, still to be validated on unseen data: " + json.dumps(change) if change else
                      "No strategy parameter expresses this filter: recorded for a human to review, never applied by the robot." + (f" [{note}]" if note else "")))
        hid = self.db.execute("INSERT INTO hypotheses(created_ts, source, strategy, statement, change, status, result, updated_ts) VALUES (?,?,?,?,?,?,?,?)",
                              (self.clock(), "shadow", sid, statement, json.dumps(body, sort_keys=True), status,
                               json.dumps({"generation": {"from": g["from"], "to": g["to"]}, "evidence": evidence}), self.clock()))
        self.learning.ledger.register(fp, sid, body, f"shadow:{cat}", hid, status)
        log_event(self.db, self.clock(), "hypothesis_candidate", sid, "info", {"hypothesis_id": hid, "status": status, "change": body, **evidence})
        return hid
