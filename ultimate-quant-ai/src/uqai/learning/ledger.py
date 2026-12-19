"""Permanent ledger of the learning loop's hypotheses (paper only; it never touches a trading parameter by itself).

Why it exists. The first version of the loop kept one row per hypothesis and nothing else, which allowed three things the audit demonstrated:
* three inconclusive hypotheses were re-tested forever and the fourth never got its turn (queue starvation);
* a rejected hypothesis came back at the next cycle, so a change could be "re-tried" until a lucky draw let it through (multiple testing);
* every adoption was computed from the CURRENT value, so successive changes compounded without any bound.

What it records, in two tables that live in the same database as everything else (so a restart loses nothing):
* `hypothesis_ledger`: one row per *equivalent* hypothesis (same strategy, same change after rounding), whatever the number of times it was proposed. It
  holds the scheduling state of the test queue (when it was last tested, when it may be tested again) and the life-cycle (proposed, tested, rejected,
  expired, adopted, rolled back) together with the explicit date after which a retry is allowed;
* `hypothesis_tests`: one row per statistical test that produced an inference (a p-value-like verdict). Its count over a trailing window is the size of
  the family of tests the next one must be corrected for.

Nothing here lowers a threshold: every rule below can only delay or refuse a hypothesis, or make its bar higher.
"""
from __future__ import annotations

import json
import math
from collections.abc import Callable
from typing import Any

from ..data.db import Database
from .stats import look_alpha

DAY_MS = 86_400_000
ALPHA = 0.025                              # one-sided level of the original test (lower bound of a 95% interval); with a family of one test nothing changes
FAMILY_WINDOW_MS = 30 * DAY_MS             # tests older than this no longer count in the family
MAX_FAMILY = 20                            # beyond this the bar stays at ALPHA / 20 (still stricter than before); keeps the bootstrap computable
INCONCLUSIVE_BACKOFF_MS = DAY_MS           # a hypothesis without enough evidence is looked at again no sooner than this
MAX_FORWARD_LOOKS = 7                      # inference looks at ONE challenger in the forward test; after that it is withdrawn (its error budget is spent)
MAX_INCONCLUSIVE = 7                       # after this many "not enough evidence" looks it leaves the queue (status "expired", not "rejected")
REJECT_COOLDOWN_MS = 14 * DAY_MS           # explicit minimum delay before a closed hypothesis may be proposed again ...
RETRY_MIN_NEW_TRADES = 30                  # ... AND the strategy must have produced this many new trades since (the retry has to be justified by new evidence)
MAX_STEPS_FROM_DEFAULT = 2                 # a parameter may drift at most this many one-step changes away from the strategy's own default
STEP = 1.25                                # size of one step (the loop proposes x1.25 or x0.8)
ACTIVE = ("proposed", "testing", "accepted_challenger", "observation")
CLOSED = ("rejected", "expired", "rolled_back", "adopted")


def fingerprint(strategy: str, change: dict[str, Any]) -> str:
    """Two hypotheses are equivalent when they name the same strategy and the same change once numbers are rounded to two decimals."""
    norm = {str(k): (round(float(v), 2) if isinstance(v, (int, float)) and not isinstance(v, bool) else v) for k, v in sorted(change.items())}
    return f"{strategy}|{json.dumps(norm, sort_keys=True)}"


def steps_from_default(value: float, default: float) -> float:
    """How many one-step changes (x1.25 / x0.8) separate `value` from the strategy's own default (sign ignored)."""
    if value <= 0 or default <= 0:
        return math.inf
    return abs(math.log(value / default) / math.log(STEP))


class HypothesisLedger:
    def __init__(self, db: Database, clock: Callable[[], int]):
        self.db, self.clock = db, clock

    # ------------------------------------------------------------------ reading
    def get(self, fp: str) -> dict[str, Any] | None:
        return self.db.one("SELECT * FROM hypothesis_ledger WHERE fingerprint=?", (fp,))

    def trades_of(self, strategy: str) -> int:
        return int(self.db.one("SELECT COUNT(*) n FROM trades WHERE strategy=?", (strategy,))["n"])

    def family_size(self, now: int | None = None) -> int:
        """DISTINCT hypotheses that produced an inference in the trailing window. Repeated looks at the same hypothesis are not new hypotheses: they are
        corrected one by one (see `next_alpha`), so that a challenger that simply waits for more data does not raise the bar for every other idea."""
        now = self.clock() if now is None else now
        return int(self.db.one("SELECT COUNT(DISTINCT fingerprint) n FROM hypothesis_tests WHERE ts>=? AND alpha IS NOT NULL", (now - FAMILY_WINDOW_MS,))["n"])

    def looks(self, fp: str, phase: str) -> int:
        """Inference looks already taken at this hypothesis in this phase ('holdout' or 'forward'), whatever their age: a retry after a rejection is one more look."""
        return int(self.db.one("SELECT COUNT(*) n FROM hypothesis_tests WHERE fingerprint=? AND phase=? AND alpha IS NOT NULL", (fp, phase))["n"])

    def next_alpha(self, now: int | None = None, fp: str | None = None, phase: str = "holdout") -> tuple[float, int]:
        """Level the NEXT test must meet.
        * family: Bonferroni over the distinct hypotheses tested in the window (this one included), capped at MAX_FAMILY;
        * with `fp`, repeated looks: the k-th look at the same hypothesis in the same phase gets 1/(k(k+1)) of the family level, so all its looks together
          spend that level once (no 'look until it passes')."""
        now = self.clock() if now is None else now
        seen = fp is not None and self.db.one("SELECT 1 x FROM hypothesis_tests WHERE fingerprint=? AND ts>=? AND alpha IS NOT NULL", (fp, now - FAMILY_WINDOW_MS)) is not None
        m = min(self.family_size(now) + (0 if seen else 1), MAX_FAMILY)
        a = ALPHA / m
        if fp is not None:
            a = look_alpha(a, self.looks(fp, phase) + 1)
        return a, m

    # ------------------------------------------------------------------ the queue
    def due(self, limit: int, now: int | None = None) -> list[int]:
        """Ids of the hypotheses to test next. Never-tested first, then the one tested longest ago (a fair rotation); a hypothesis that was just found
        inconclusive is not due again before its back-off. Rows with no ledger entry (imported, or from an older version) count as never tested."""
        now = self.clock() if now is None else now
        rows = self.db.query("SELECT h.id FROM hypotheses h LEFT JOIN hypothesis_ledger l ON l.last_hid = h.id WHERE h.status='proposed' AND COALESCE(l.next_test_ts,0) <= ? "
                             "ORDER BY COALESCE(l.last_tested_ts,0), h.id LIMIT ?", (now, int(limit)))
        return [int(r["id"]) for r in rows]

    # ------------------------------------------------------------------ proposing
    def may_propose(self, fp: str, strategy: str, now: int | None = None) -> tuple[bool, str]:
        now = self.clock() if now is None else now
        row = self.get(fp)
        if row is None:
            return True, "new"
        if row["status"] in ACTIVE:
            return False, f"an equivalent hypothesis is already {row['status']}"
        if now < int(row["retest_after_ts"] or 0):
            return False, f"{row['status']} on {_day(row['closed_ts'])}: retry not allowed before {_day(row['retest_after_ts'])}"
        fresh = self.trades_of(strategy) - int(row["trades_at_close"] or 0)
        if fresh < RETRY_MIN_NEW_TRADES:
            return False, f"{row['status']}: a retry needs {RETRY_MIN_NEW_TRADES} new trades of the strategy, only {fresh} so far"
        return True, f"retry justified: delay elapsed and {fresh} new trades since it was {row['status']}"

    def register(self, fp: str, strategy: str, change: dict[str, Any], kind: str, hid: int, status: str) -> None:
        now = self.clock()
        if self.get(fp) is None:
            self.db.execute("INSERT INTO hypothesis_ledger(fingerprint, strategy, change, kind, last_hid, status, first_ts, last_proposed_ts, n_proposed) VALUES (?,?,?,?,?,?,?,?,1)",
                            (fp, strategy, json.dumps(change, sort_keys=True), kind, hid, status, now, now))
        else:                                                           # a justified retry: same row, history kept, queue state reset
            self.db.execute("UPDATE hypothesis_ledger SET last_hid=?, status=?, last_proposed_ts=?, n_proposed=n_proposed+1, n_inconclusive=0, next_test_ts=0, closed_ts=NULL,"
                            " retest_after_ts=NULL WHERE fingerprint=?", (hid, status, now, fp))

    # ------------------------------------------------------------------ testing
    def record_test(self, fp: str, hid: int | None, phase: str, verdict: str, alpha: float | None = None, family: int | None = None) -> None:
        now = self.clock()
        self.db.execute("INSERT INTO hypothesis_tests(ts, fingerprint, hid, phase, verdict, alpha, family) VALUES (?,?,?,?,?,?,?)", (now, fp, hid, phase, verdict, alpha, family))
        if self.get(fp) is not None:
            self.db.execute("UPDATE hypothesis_ledger SET n_tests=n_tests+?, last_tested_ts=? WHERE fingerprint=?", (1 if alpha is not None else 0, now, fp))

    def inconclusive(self, fp: str) -> bool:
        """Note a look without enough evidence: back off, and expire the hypothesis after too many. Returns True when it expired."""
        row = self.get(fp)
        if row is None:
            return False
        now = self.clock()
        n = int(row["n_inconclusive"] or 0) + 1
        self.db.execute("UPDATE hypothesis_ledger SET n_inconclusive=?, last_tested_ts=?, next_test_ts=? WHERE fingerprint=?", (n, now, now + INCONCLUSIVE_BACKOFF_MS, fp))
        if n >= MAX_INCONCLUSIVE:
            self.close(fp, "expired", f"{n} looks without enough evidence")
            return True
        return False

    # ------------------------------------------------------------------ life-cycle
    def close(self, fp: str, status: str, note: str = "") -> None:
        if status not in CLOSED:
            raise ValueError(status)
        row = self.get(fp)
        if row is None:
            return
        now = self.clock()
        self.db.execute("UPDATE hypothesis_ledger SET status=?, closed_ts=?, retest_after_ts=?, trades_at_close=?, note=? WHERE fingerprint=?",
                        (status, now, now + REJECT_COOLDOWN_MS, self.trades_of(str(row["strategy"])), note[:300], fp))

    def set_status(self, fp: str, status: str) -> None:
        self.db.execute("UPDATE hypothesis_ledger SET status=? WHERE fingerprint=?", (status, fp))

    # ------------------------------------------------------------------ rows from an older version: nothing may come back just because the ledger is new
    def backfill(self) -> int:
        n = 0
        for h in self.db.query("SELECT * FROM hypotheses ORDER BY id"):
            try:
                change = json.loads(h["change"] or "{}")
            except ValueError:
                continue
            if not change or not h["strategy"]:
                continue
            fp = fingerprint(str(h["strategy"]), change)
            kind = str(change["observe"]) if "observe" in change else ""
            st = str(h["status"] or "proposed")
            row = self.get(fp)
            if row is not None and int(row["last_hid"] or 0) >= int(h["id"]):
                continue
            ts = int(h["updated_ts"] or h["created_ts"] or 0)
            if row is None:
                self.db.execute("INSERT INTO hypothesis_ledger(fingerprint, strategy, change, kind, last_hid, status, first_ts, last_proposed_ts, n_proposed) VALUES (?,?,?,?,?,?,?,?,1)",
                                (fp, h["strategy"], json.dumps(change, sort_keys=True), kind, h["id"], st, int(h["created_ts"] or 0), int(h["created_ts"] or 0)))
            else:
                self.db.execute("UPDATE hypothesis_ledger SET last_hid=?, status=?, n_proposed=n_proposed+1 WHERE fingerprint=?", (h["id"], st, fp))
            if st in ("rejected", "expired"):
                closed_trades = int(self.db.one("SELECT COUNT(*) n FROM trades WHERE strategy=? AND exit_ts<=?", (h["strategy"], ts))["n"])
                self.db.execute("UPDATE hypothesis_ledger SET closed_ts=?, retest_after_ts=?, trades_at_close=? WHERE fingerprint=?", (ts, ts + REJECT_COOLDOWN_MS, closed_trades, fp))
            n += 1
        return n

    # ------------------------------------------------------------------ reporting
    def summary(self) -> dict[str, Any]:
        rows = self.db.query("SELECT status, COUNT(*) n FROM hypothesis_ledger GROUP BY status")
        nxt, fam = self.next_alpha()
        return {"equivalent_hypotheses": {r["status"]: r["n"] for r in rows}, "hypotheses_tested_in_window": self.family_size(), "next_test_level": nxt, "family_if_tested_now": fam,
                "waiting_for_retry": [{"strategy": r["strategy"], "change": r["change"], "status": r["status"], "retry_not_before": r["retest_after_ts"]}
                                      for r in self.db.query("SELECT strategy, change, status, retest_after_ts FROM hypothesis_ledger WHERE status IN ('rejected','expired','rolled_back','adopted') ORDER BY retest_after_ts LIMIT 20")]}


def _day(ts: Any) -> str:
    import time
    return time.strftime("%Y-%m-%d", time.gmtime(int(ts or 0) / 1000))
