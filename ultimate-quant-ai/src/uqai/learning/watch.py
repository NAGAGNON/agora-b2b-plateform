"""Drift alarms of the learning loop, wired to something real, and the journal of everything the learning loop decides about its own health.

Three alarms, all of them only able to make the robot MORE cautious (they never loosen anything, never touch a risk limit, never place an order):

* FEATURE drift: has the market itself changed shape? Population Stability Index of three plain 5-minute features (log return, range, log volume) between a
  reference period and the last days, per asset (levels 0.10 watch / 0.25 alert, those of `drift.py`). A "market-wide" alert (at least half of the examined
  assets alerting) freezes the ADOPTION of challengers: the statistics that approve a change assume the market it is tested on looks like the one it will meet.
* CONCEPT drift: Page-Hinkley on the net R of a strategy's own closed trades (>= 30). An alarm freezes the adoption of challengers for that strategy.
* CALIBRATION drift: Brier score of the probability the decision engine STATED when it took a trade against what happened, recent vs reference. An alarm freezes
  adoptions too. It needs >= 50 recent trades, so on a young robot it will honestly say "not enough data" for a long time.

A freeze blocks only the promotion of a challenger. Testing, shadow ideas and trading go on. Every raise, every clear and every blocked adoption is written to
`learning_events` (one row per transition, not one per cycle).
"""
from __future__ import annotations

import json
from collections.abc import Callable, Mapping
from typing import Any

import numpy as np
import pandas as pd

from ..data.db import Database
from .drift import calibration_drift, concept_drift, psi

DAY_MS = 86_400_000
RECENT_DAYS = 7                  # the "current" period of the feature comparison; everything before it is the reference
MIN_BARS = 30                    # per period (psi() itself returns NaN below this)
FEATURES = ("log_return", "range_pct", "log_volume")
WATCH, ALERT = 0.10, 0.25        # PSI levels (drift.py)
MIN_TRADES_CONCEPT = 30          # a strategy's own closed trades before a concept alarm counts (the same number as the champion rollback)
MIN_CALIBRATION = 50             # recent stated-probability/outcome pairs (calibration_drift's own minimum)
ACTIVE_KEY = "learning.alerts_active"


def log_event(db: Database, ts: int, kind: str, subject: str, severity: str, detail: Mapping[str, Any]) -> None:
    db.execute("INSERT INTO learning_events(ts, kind, subject, severity, detail) VALUES (?,?,?,?,?)", (int(ts), kind, subject, severity, json.dumps(detail, default=str)[:2000]))


def recent_events(db: Database, limit: int = 30) -> list[dict[str, Any]]:
    rows = db.query("SELECT ts, kind, subject, severity, detail FROM learning_events ORDER BY id DESC LIMIT ?", (int(limit),))
    return [{**r, "detail": json.loads(r["detail"] or "{}")} for r in rows]


def _features(df: pd.DataFrame) -> pd.DataFrame:
    c = df["close"].astype(float)
    return pd.DataFrame({"log_return": np.log(c / c.shift(1)), "range_pct": (df["high"] - df["low"]).astype(float) / c,
                         "log_volume": np.log1p(df["volume"].astype(float))}).replace([np.inf, -np.inf], np.nan).dropna()


class DriftWatch:
    def __init__(self, db: Database, clock: Callable[[], int]):
        self.db, self.clock = db, clock
        self.active: dict[str, int] = dict(db.kv_get(ACTIVE_KEY) or {})          # alert key -> since_ts (persisted: a restart neither forgets nor re-announces)
        self.freeze_global = "feature:market" in self.active
        self.freeze_strategy: dict[str, str] = {}
        self.last: dict[str, Any] = {}

    # ------------------------------------------------------------------ bookkeeping
    def _set(self, key: str, on: bool, kind: str, subject: str, detail: Mapping[str, Any]) -> None:
        was = key in self.active
        if on and not was:
            self.active[key] = self.clock()
            log_event(self.db, self.clock(), f"{kind}_alert_raised", subject, "warn", detail)
        elif not on and was:
            since = self.active.pop(key)
            log_event(self.db, self.clock(), f"{kind}_alert_cleared", subject, "info", {**detail, "was_active_since": since})

    # ------------------------------------------------------------------ 1. the market changed shape
    def feature_check(self, candles: Mapping[str, Mapping[str, pd.DataFrame]]) -> dict[str, Any]:
        out: dict[str, Any] = {}
        examined = alerting = 0
        for sym, tfs in candles.items():
            df = tfs.get("5m")
            if df is None or len(df) < 2 * MIN_BARS:
                continue
            f = _features(df)
            cut = f.index[-1] - pd.Timedelta(days=RECENT_DAYS)
            ref, cur = f[f.index <= cut], f[f.index > cut]
            if len(ref) < MIN_BARS or len(cur) < MIN_BARS:
                continue
            vals = {k: psi(ref[k].to_numpy(float), cur[k].to_numpy(float)) for k in FEATURES}
            vals = {k: (None if np.isnan(v) else round(float(v), 4)) for k, v in vals.items()}
            worst = max((v for v in vals.values() if v is not None), default=None)
            if worst is None:
                continue
            examined += 1
            hit = worst >= ALERT
            alerting += int(hit)
            out[sym] = {"psi": vals, "level": "alert" if hit else ("watch" if worst >= WATCH else "ok")}
            self._set(f"feature:{sym}", hit, "feature_drift", sym, {"psi": vals})
        wide = examined >= 2 and alerting * 2 >= examined
        self._set("feature:market", wide, "feature_drift", "market-wide", {"alerting": alerting, "examined": examined})
        self.freeze_global = "feature:market" in self.active
        return {"examined": examined, "alerting": alerting, "market_wide": wide, "assets": out}

    # ------------------------------------------------------------------ 2. a strategy's own results turned
    def concept_check(self) -> dict[str, Any]:
        out: dict[str, Any] = {}
        for r in self.db.query("SELECT DISTINCT strategy FROM trades WHERE r_mult IS NOT NULL"):
            sid = str(r["strategy"])
            rs = [float(x["r_mult"]) for x in self.db.query("SELECT r_mult FROM trades WHERE strategy=? AND r_mult IS NOT NULL ORDER BY exit_ts", (sid,))]
            if len(rs) < MIN_TRADES_CONCEPT:
                out[sid] = {"n": len(rs), "alarm": False, "note": f"{len(rs)}/{MIN_TRADES_CONCEPT} trades"}
                continue
            d = concept_drift(rs)
            out[sid] = {"n": len(rs), "alarm": bool(d["alarm"]), "mean_r": d["mean_r"], "alarm_index": d["alarm_index"]}
            self._set(f"concept:{sid}", bool(d["alarm"]), "concept_drift", sid, out[sid])
            if d["alarm"]:
                self.freeze_strategy[sid] = f"concept drift: the net R of its own trades dropped (Page-Hinkley alarm at trade {d['alarm_index']} of {len(rs)})"
        for sid in [s for s in self.freeze_strategy if f"concept:{s}" not in self.active]:
            self.freeze_strategy.pop(sid)
        return out

    # ------------------------------------------------------------------ 3. the stated probabilities stopped matching what happens
    def calibration_check(self) -> dict[str, Any]:
        rows = self.db.query("SELECT t.exit_ts ts, t.r_mult r, (SELECT d.p_est FROM decisions d WHERE d.symbol=t.symbol AND d.strategy=t.strategy AND d.action IN ('LONG','SHORT')"
                             " AND d.ts<=t.entry_ts ORDER BY d.ts DESC LIMIT 1) p FROM trades t WHERE t.r_mult IS NOT NULL ORDER BY t.exit_ts")
        pairs = [(float(r["p"]), int(float(r["r"]) > 0)) for r in rows if r["p"] is not None and 0.0 <= float(r["p"]) <= 1.0]
        n = len(pairs)
        cut = int(n * 0.6)
        if n - cut < MIN_CALIBRATION or cut < MIN_CALIBRATION:
            self._set("calibration", False, "calibration_drift", "decision engine", {})
            return {"pairs": n, "alarm": False, "note": f"{n} stated-probability/outcome pairs; need {MIN_CALIBRATION} in the reference part and {MIN_CALIBRATION} in the recent part"}
        ref, cur = pairs[:cut], pairs[cut:]
        ref_brier = float(np.mean([(p - y) ** 2 for p, y in ref]))
        d = calibration_drift([p for p, _ in cur], [y for _, y in cur], ref_brier)
        self._set("calibration", bool(d["drifted"]), "calibration_drift", "decision engine", {k: d.get(k) for k in ("brier", "ece", "n")} | {"reference_brier": ref_brier})
        return {"pairs": n, "alarm": bool(d["drifted"]), "reference_brier": ref_brier, **{k: d.get(k) for k in ("brier", "ece", "n")}}

    # ------------------------------------------------------------------ all of it
    def run(self, candles: Mapping[str, Mapping[str, pd.DataFrame]]) -> dict[str, Any]:
        rep: dict[str, Any] = {}
        for name, fn in (("feature", lambda: self.feature_check(candles)), ("concept", self.concept_check), ("calibration", self.calibration_check)):
            try:
                rep[name] = fn()
            except Exception as e:                                                    # noqa: BLE001 - an alarm that fails must not stop learning, and must say so
                rep[name] = {"error": f"{type(e).__name__}: {e}"}
        self.db.kv_set(ACTIVE_KEY, self.active)
        rep["active"] = sorted(self.active)
        self.last = rep
        return rep

    def frozen(self, strategy: str) -> str | None:
        """Why the adoption of a challenger of `strategy` must wait (None = nothing in the way)."""
        if self.freeze_global:
            return "market-wide feature drift: the data the test used no longer looks like the market now"
        if "calibration" in self.active:
            return "calibration drift: the probabilities the robot states no longer match what happens"
        return self.freeze_strategy.get(strategy)
