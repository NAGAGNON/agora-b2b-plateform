"""Shadow ("virtual") outcome learning: what would every strategy idea have done after costs, whether or not the bot took it?

Why: with few or no positions the bot learns nothing from its own trades. Every distinct idea (one per strategy / symbol / direction / candle) is stored with the reason it was
taken or refused, then judged later on the REAL closed candles that follow, with the same causal and pessimistic rules as the brain arena (`outcomes.triple_barrier`: entry at the next
open, stop wins ties, gaps exit at the open, round-trip costs subtracted). Nothing here engages capital, opens a position, changes a limit or a decision: it only writes results.

The summary is descriptive. It never changes a setting by itself; a filter that looks too strict is a hypothesis for the validation pipeline, not an automatic change.
"""
from __future__ import annotations

import json
from typing import Any, Mapping

import numpy as np
import pandas as pd

from .data.db import Database
from .outcomes import triple_barrier
from .timeframes import index_ms, tf_ms
from .learning.stats import MIN_BLOCKS, MIN_WINDOW_IDEAS, MIN_WINDOWS_TESTABLE, N_WINDOWS, block_lower_mean
from .types import Action, Decision, Signal

MIN_N = 30                     # fewer judged ideas than this: no conclusion is drawn
EDGE = 0.05                    # mean net R beyond which a group is called better / worse than neutral

# (keyword in the reject text, plain-French label). First match wins; order matters.
_CATEGORIES: tuple[tuple[str, str], ...] = (
    ("DEFENSIVE", "mode defensif"), ("kill switch", "arret d'urgence"), ("account state uncertain", "etat du compte incertain"),
    ("data quality", "qualite des donnees"), ("blackout", "annonce economique"), ("spread", "spread trop large"),
    ("net RR", "gain/risque trop faible apres couts"), ("costs eat", "couts trop eleves"), ("refusing to chase", "mouvement deja avance"),
    ("unfavourable", "regime defavorable"), ("regime", "regime defavorable"), ("contradictory", "signaux contradictoires"),
    ("brains", "avis des cerveaux"), ("below", "score ou esperance trop bas"), ("no proven edge", "avantage non prouve"),
    ("cooldown", "delai apres un trade"), ("flip-flop", "anti-aller-retour"), ("entries on", "limite quotidienne"), ("slot", "plus de place"),
    ("short not available", "vente a decouvert indisponible"), ("strategy", "strategie suspendue ou sans budget"), ("execution", "refus a l'execution"),
)


def classify(text: str) -> str:
    for key, label in _CATEGORIES:
        if key in text:
            return label
    return "autre"


class ShadowLearner:
    def __init__(self, db: Database):
        self.db = db

    # ------------------------------------------------------------------ record
    def record(self, signal_id: int, s: Signal, regime: str, cost_frac: float, decision: Decision | None) -> bool:
        """Store one idea (idempotent per strategy/symbol/direction/tf/candle). Returns True when a new row was created."""
        if not s.targets or s.risk_per_unit <= 0:
            return False
        taken = bool(decision is not None and decision.action in (Action.LONG, Action.SHORT) and decision.strategy_id == s.strategy_id and decision.signal is not None
                     and int(decision.signal.direction.value) == int(s.direction.value))
        reason = ""
        if not taken and decision is not None:
            mine = [r for r in decision.rejects if r.startswith(f"{s.strategy_id} ")]
            reason = (mine or decision.rejects or ["une autre idee a ete preferee ou aucun motif enregistre"])[0]
        category = "pris" if taken else classify(reason.replace(s.strategy_id, ""))
        bucket = int(s.ts // tf_ms(s.timeframe))
        hb = int(s.tags.get("max_bars", 48))
        before = self.db.one("SELECT COUNT(*) AS n FROM shadow_outcomes")["n"]
        self.db.execute("INSERT OR IGNORE INTO shadow_outcomes(signal_id, ts, bucket, strategy, symbol, direction, tf, regime, entry, stop, target, horizon_bars, cost_frac,"
                        " limit_entry, taken, category, reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (signal_id, s.ts, bucket, s.strategy_id, s.symbol, int(s.direction.value), s.timeframe, regime, s.entry_ref, s.stop, s.targets[0], hb, cost_frac,
                         int(s.prefers_limit), int(taken), category, reason[:400]))
        return self.db.one("SELECT COUNT(*) AS n FROM shadow_outcomes")["n"] > before

    # ------------------------------------------------------------------ resolve
    def resolve(self, symbol: str, candles: Mapping[str, pd.DataFrame], now_ms: int) -> int:
        """Judge the open ideas of `symbol` against CLOSED candles that follow each one. `candles[tf]` must hold closed candles only."""
        n = 0
        for row in self.db.query("SELECT * FROM shadow_outcomes WHERE resolved=0 AND symbol=? AND ts<=?", (symbol, now_ms)):
            df = candles.get(row["tf"])
            if df is None or len(df) == 0:
                continue
            op = index_ms(df.index)
            fwd = df.iloc[np.searchsorted(op, row["ts"], side="left"):]
            fwd = fwd[(index_ms(fwd.index) + tf_ms(row["tf"])) <= now_ms]
            out = triple_barrier(fwd, row["direction"], row["entry"], row["stop"], row["target"], row["horizon_bars"], row["cost_frac"], limit=bool(row["limit_entry"]))
            if not out.resolved:
                continue
            self.db.execute("UPDATE shadow_outcomes SET resolved=1, filled=?, r_net=?, exit_reason=?, bars=?, resolved_ts=? WHERE id=?",
                            (int(out.filled), out.r_net if out.filled else None, out.reason, out.bars, now_ms, row["id"]))
            if out.filled and row["signal_id"]:
                self.db.execute("UPDATE signals SET outcome_r=? WHERE id=?", (out.r_net, row["signal_id"]))
            n += 1
        return n

    # ------------------------------------------------------------------ summary
    @staticmethod
    def _stats(rs: list[float]) -> dict[str, Any]:
        n = len(rs)
        if n == 0:
            return {"n": 0, "mean_r": None, "win_rate": None, "sum_r": 0.0, "verdict": "aucune donnee"}
        m = float(np.mean(rs))
        out = {"n": n, "mean_r": round(m, 3), "win_rate": round(float(np.mean([r > 0 for r in rs])), 3), "sum_r": round(float(np.sum(rs)), 2)}
        if n < MIN_N:
            out["verdict"] = f"pas assez d'idees jugees ({n} sur {MIN_N} minimum)"
        elif m > EDGE:
            out["verdict"] = "aurait gagne en moyenne apres frais (a verifier, aucun reglage change seul)"
        elif m < -EDGE:
            out["verdict"] = "aurait perdu en moyenne apres frais"
        else:
            out["verdict"] = "environ neutre apres frais"
        return out

    def summary(self) -> dict[str, Any]:
        rows = self.db.query("SELECT strategy, category, taken, filled, r_net, exit_reason, resolved FROM shadow_outcomes")
        total, resolved = len(rows), [r for r in rows if r["resolved"]]
        judged = [r for r in resolved if r["filled"] and r["r_net"] is not None]

        def grp(key: str, sel: list[Any]) -> dict[str, dict[str, Any]]:
            groups: dict[str, list[float]] = {}
            for r in sel:
                groups.setdefault(str(r[key]), []).append(float(r["r_net"]))
            return {k: self._stats(v) for k, v in sorted(groups.items(), key=lambda kv: -len(kv[1]))}

        return {"ideas_recorded": total, "ideas_resolved": len(resolved), "ideas_judged": len(judged),
                "not_filled": sum(1 for r in resolved if not r["filled"]), "pending": total - len(resolved),
                "taken": self._stats([float(r["r_net"]) for r in judged if r["taken"]]),
                "refused": self._stats([float(r["r_net"]) for r in judged if not r["taken"]]),
                "by_category": grp("category", [r for r in judged if not r["taken"]]),
                "by_strategy": grp("strategy", judged),
                "note": "Descriptif : un resultat n'est pas une preuve. Aucun reglage n'est modifie automatiquement ; une piste doit passer la validation hors echantillon."}

    def evidence(self, strategy: str, since_ts: int, now_ms: int, alpha: float = 0.025, min_days: int = 14) -> dict[str, Any]:
        """Do the virtual ideas of `strategy`, judged AFTER `since_ts` (a suspension), justify putting it back on probation? Deliberately demanding, because virtual
        results are not trades: enough judged ideas (MIN_N), spread over `min_days` days and MIN_BLOCKS distinct days, a positive mean net R whose cautious
        lower bound (whole-day blocks) is above zero, and a positive mean in every one of N_WINDOWS consecutive windows that holds enough ideas (at least two
        must). Anything less returns ok=False with the unmet conditions listed. The result only ever allows a return to PROBATION (paper, small risk)."""
        rows = self.db.query("SELECT ts, r_net FROM shadow_outcomes WHERE strategy=? AND resolved=1 AND filled=1 AND r_net IS NOT NULL AND ts>=? ORDER BY ts", (strategy, int(since_ts)))
        ts = np.array([int(r["ts"]) for r in rows], np.int64)
        r = np.array([float(x["r_net"]) for x in rows])
        out: dict[str, Any] = {"ok": False, "n": len(rows), "reasons": []}
        if len(rows) < MIN_N:
            out["reasons"].append(f"{len(rows)}/{MIN_N} virtual ideas judged since the suspension")
            return out
        span_days = (int(ts.max()) - int(ts.min())) / 86_400_000
        st = block_lower_mean(r, ts, alpha)
        out.update(mean=st["mean"], lo=st["lo"], blocks=st["blocks"], span_days=round(span_days, 1))
        if span_days < min_days:
            out["reasons"].append(f"only {span_days:.1f} days of ideas (need {min_days})")
        if st["blocks"] < MIN_BLOCKS:
            out["reasons"].append(f"ideas on {st['blocks']} distinct days (need {MIN_BLOCKS})")
        if not (st["lo"] is not None and st["lo"] > 0):
            out["reasons"].append(f"lower bound {st['lo']:+.3f} R is not above zero")
        edges = np.linspace(int(ts.min()), int(ts.max()) + 1, N_WINDOWS + 1)
        wins = []
        for w in range(N_WINDOWS):
            m = (ts >= edges[w]) & (ts < edges[w + 1])
            wins.append({"n": int(m.sum()), "mean": float(r[m].mean()) if m.any() else None, "testable": int(m.sum()) >= MIN_WINDOW_IDEAS})
        out["windows"] = wins
        testable = [w for w in wins if w["testable"]]
        if len(testable) < MIN_WINDOWS_TESTABLE or any(w["mean"] <= 0 for w in testable):
            out["reasons"].append("not positive in every successive window (or too few windows hold enough ideas)")
        out["ok"] = not out["reasons"]
        out["summary"] = f"{len(rows)} virtual ideas over {span_days:.0f} days average {st['mean']:+.2f}R net of costs (lower bound {st['lo']:+.2f}R), positive in every window"
        return out

    def publish(self, now_ms: int) -> None:
        self.db.kv_set("shadow_summary", {"ts": now_ms, **self.summary()})
