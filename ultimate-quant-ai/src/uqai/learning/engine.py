"""Learning engine: review trades -> find recurring mistakes -> propose a change -> test it out-of-sample -> challenger -> paper champion -> (human) live.

What it can change: ONLY strategy parameters that the strategy declares tunable (see registry.tunable_params) and, through the model
registry, the signal-quality model. What it can never touch: risk limits, leverage, kill switch, credentials, execution safeguards.
A change that merely sounds plausible is worth nothing; every proposal is tested on data it was not derived from.
"""
from __future__ import annotations

import dataclasses
import json
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Callable, Mapping

import numpy as np
import pandas as pd

from ..backtest.research import collect_signals
from ..config import Config
from ..data.db import Database
from ..strategies.library import build_strategies
from ..types import Instrument
from .ledger import ALPHA, MAX_FORWARD_LOOKS, MAX_STEPS_FROM_DEFAULT, STEP, HypothesisLedger, fingerprint, steps_from_default
from .registry import ForbiddenChange, Registry, guard_payload, tunable_params
from .review import ERROR_KINDS, POST_BARS, TradeReview, after_exit, review_trade, window_ms
from .stats import DAY_MS, block_length_ms, decide, paired_block_test, prepare
from .watch import recent_events

LAST_REVIEWED = "learning.last_trade_id"
PENDING_REVIEWS = "learning.pending_reviews"                           # ids of trades whose post-exit window is not complete yet (persisted: a restart loses none)
PostFetch = Callable[[str, str, int, int], "pd.DataFrame | None"]     # (symbol, tf, from_ts_ms, n_bars) -> closed candles from the exit on; None = no data can ever be had


def _boot_diff(a: np.ndarray, b: np.ndarray, n: int | None = None, seed: int = 11, alpha: float = ALPHA) -> tuple[float, float, float]:
    """mean(b) - mean(a) with its one-sided lower bound at level `alpha` (unpaired bootstrap). Returns (diff, lower_bound, p_positive).
    alpha=0.025 is the original 95% interval; a smaller alpha (a family of several tests) draws more resamples so that the tail is still estimated."""
    n = int(n or max(2000, min(40_000, round(50 / alpha))))
    rng = np.random.default_rng(seed)
    parts = []
    for done in range(0, n, 2000):                                   # chunks keep memory small; the first chunk is the historical 2000-draw computation
        k = min(2000, n - done)
        parts.append(rng.choice(b, (k, len(b)), replace=True).mean(axis=1) - rng.choice(a, (k, len(a)), replace=True).mean(axis=1))
    diffs = np.concatenate(parts)
    return float(b.mean() - a.mean()), float(np.percentile(diffs, 100 * alpha)), float((diffs > 0).mean())


class LearningEngine:
    def __init__(self, db: Database, cfg: Config, registry: Registry | None = None, clock: Callable[[], int] | None = None):
        self.db, self.cfg = db, cfg
        self.clock = clock or (lambda: int(time.time() * 1000))
        self.registry = registry or Registry(db, self.clock)
        self._strategies = build_strategies(cfg.strategies)
        self.allowed = tunable_params(self._strategies)
        self.ledger = HypothesisLedger(db, self.clock)
        self.ledger.backfill()                                      # hypotheses written by an older version get their ledger entry: nothing returns just because the ledger is new

    # ------------------------------------------------------------------ 1. review
    def review_new_trades(self, post_fetch: PostFetch | None = None, post_bars: int = POST_BARS) -> list[TradeReview]:
        """Review the closed trades not reviewed yet. With `post_fetch`, a trade is reviewed only once the candles that followed its exit are complete (or can
        never be had): exits are judged on what happened AFTER them, and a half-finished window would only ever say "no error". A trade that has to wait is
        kept in a persisted pending list; it never holds back the trades that can already be reviewed."""
        last = int(self.db.kv_get(LAST_REVIEWED, 0) or 0)
        pending = [int(x) for x in (self.db.kv_get(PENDING_REVIEWS) or [])]
        rows = self.db.query("SELECT * FROM trades WHERE id>? ORDER BY id", (last,))
        if pending:
            rows = self.db.query(f"SELECT * FROM trades WHERE id IN ({','.join('?' * len(pending))}) ORDER BY id", pending) + rows
        now = self.clock()
        still: list[int] = []
        out: list[TradeReview] = []
        for t in rows:
            last = max(last, int(t["id"]))
            if json.loads(t.get("meta") or "{}").get("estimated"):
                continue                                              # closed outside the bot with a guessed price: nothing reliable to learn from
            dec = self.db.one("SELECT * FROM decisions WHERE symbol=? AND strategy=? AND action IN ('LONG','SHORT') AND ts<=? ORDER BY ts DESC LIMIT 1",
                              (t["symbol"], t["strategy"], t["entry_ts"]))
            st = self._strategies.get(t["strategy"])
            post = None
            if post_fetch is not None:
                post = post_fetch(t["symbol"], str(t.get("tf") or ""), int(t["exit_ts"]), post_bars)
                if post is not None:
                    have = after_exit(post, int(t["exit_ts"]))
                    if len(have if have is not None else []) < post_bars and now < int(t["exit_ts"]) + window_ms(t.get("tf"), post_bars):
                        still.append(int(t["id"]))                      # the window after the exit is still being written: judge it when it is complete
                        continue
            rv = review_trade(t, dec, post, unfavorable=frozenset(r.value for r in (st.unfavorable if st else ())),
                              family_breakout=bool(st and "breakout" in st.id), post_bars=post_bars)
            for kind in rv.errors:
                self.db.execute("INSERT INTO errors_log(trade_id, ts, kind, strategy, regime, detail) VALUES (?,?,?,?,?,?)",
                                (t["id"], t["exit_ts"], kind, t["strategy"], t["regime"], json.dumps({"r": rv.r_mult, "process": rv.process_score, "quadrant": rv.quadrant})))
            out.append(rv)
        self.db.kv_set(LAST_REVIEWED, last)
        self.db.kv_set(PENDING_REVIEWS, still)
        return out

    def decision_quality_summary(self, since_ts: int = 0) -> dict[str, Any]:
        """How often were good decisions followed by bad outcomes (variance) and weak decisions by good ones (luck)? Derived from the stored errors/trades."""
        rows = self.db.query("SELECT detail FROM errors_log WHERE ts>=?", (since_ts,))
        q = Counter(json.loads(r["detail"]).get("quadrant") for r in rows)
        return {"errors_by_quadrant": dict(q)}

    # ------------------------------------------------------------------ 2. recurring errors -> hypotheses
    def recurring_errors(self, since_ts: int = 0, min_count: int = 5, min_share: float = 0.15) -> list[dict[str, Any]]:
        trades = {r["strategy"]: r["n"] for r in self.db.query("SELECT strategy, COUNT(*) n FROM trades WHERE exit_ts>=? GROUP BY strategy", (since_ts,))}
        out = []
        for r in self.db.query("SELECT strategy, kind, COUNT(*) n FROM errors_log WHERE ts>=? GROUP BY strategy, kind", (since_ts,)):
            tot = trades.get(r["strategy"], 0)
            if r["n"] >= min_count and tot and r["n"] / tot >= min_share:
                out.append({"strategy": r["strategy"], "kind": r["kind"], "count": r["n"], "share": r["n"] / tot, "trades": tot})
        return sorted(out, key=lambda x: -x["share"])

    def _current_params(self, sid: str) -> dict[str, Any]:
        st = self._strategies[sid]
        return {**st.default_params, **self.cfg.strategies.get(sid, {})}

    def _within_bounds(self, sid: str, change: dict[str, Any]) -> tuple[bool, str]:
        """A parameter may sit at most MAX_STEPS_FROM_DEFAULT one-step changes away from the strategy's OWN default, whatever champions were adopted in
        between: successive adoptions cannot compound. A timeframe may move at most one notch slower than the default one."""
        st = self._strategies[sid]
        for k, v in change.items():
            if k == "signal_tf":
                nxt = {"5m": "15m", "15m": "1h", "1h": "4h"}.get(st.signal_tf)
                if v not in {st.signal_tf, nxt}:
                    return False, f"signal_tf {v} is more than one notch from the default {st.signal_tf}"
                continue
            default = st.default_params.get(k)
            if not isinstance(default, (int, float)) or isinstance(default, bool):
                return False, f"{k} has no numeric default to measure a drift against"
            steps = steps_from_default(float(v), float(default))
            if steps > MAX_STEPS_FROM_DEFAULT + 0.05:                 # 0.05: the proposals are rounded to two decimals
                return False, f"{k}={v} is {steps:.1f} steps from its default {default} (limit {MAX_STEPS_FROM_DEFAULT})"
        return True, ""

    def propose(self, since_ts: int = 0, **kw: Any) -> list[int]:
        """Turn recurring errors into hypotheses, once. An equivalent hypothesis (same strategy, same change) is proposed again only if the ledger allows it:
        never while one is active, and after a rejection/expiry/rollback only once the explicit delay has passed AND the strategy produced new trades."""
        ids = []
        for e in self.recurring_errors(since_ts, **kw):
            sid, kind = e["strategy"], e["kind"]
            if sid not in self._strategies:
                continue
            P = self._current_params(sid)
            change: dict[str, Any] | None = None
            if kind == "stop_too_tight" and "stop_atr" in P:
                change = {"stop_atr": round(float(P["stop_atr"]) * STEP, 2)}
            elif kind == "late_entry" and "max_dist_atr" in P:
                change = {"max_dist_atr": round(float(P["max_dist_atr"]) / STEP, 2)}
            elif kind == "costs_decided_it":
                cur = P.get("signal_tf") or self._strategies[sid].signal_tf
                nxt = {"5m": "15m", "15m": "1h", "1h": "4h"}.get(cur)
                change = {"signal_tf": nxt} if nxt else None
            note = ""
            if change is not None:
                if all(P.get(k) == v for k, v in change.items()):
                    change = None                                      # already the value in force: nothing to test
                else:
                    ok, note = self._within_bounds(sid, change)
                    if not ok:
                        change = None                                  # the drift budget is spent: recorded as an observation, never as a further change
            statement = f"{sid}: '{kind}' on {e['share']:.0%} of its trades ({e['count']}/{e['trades']}) - {ERROR_KINDS.get(kind, kind)}" + (f" [no change proposed: {note}]" if note else "")
            body = change or {"observe": kind}
            fp = fingerprint(sid, body)
            allowed, _why = self.ledger.may_propose(fp, sid)
            if not allowed or (self.ledger.get(fp) is None and self.db.one("SELECT id FROM hypotheses WHERE strategy=? AND change=? AND status IN ('proposed','testing','accepted_challenger','observation')",
                                                                          (sid, json.dumps(body, sort_keys=True)))):
                continue
            status = "proposed" if change else "observation"          # no tunable parameter addresses it: record, do not pretend
            gen = self._own_generation(sid, kind, self.clock())
            hid = self.db.execute("INSERT INTO hypotheses(created_ts, source, strategy, statement, change, status, result, updated_ts) VALUES (?,?,?,?,?,?,?,?)",
                                  (self.clock(), "own_trades", sid, statement, json.dumps(body, sort_keys=True), status,
                                   json.dumps({"generation": gen}) if gen else "{}", self.clock()))
            self.ledger.register(fp, sid, body, kind, hid, status)
            ids.append(hid)
        return ids

    def _own_generation(self, sid: str, kind: str, upto_ts: int) -> dict[str, int] | None:
        """The period the hypothesis was GENERATED from: from the first entry to the last exit of the trades that carried this error (all the strategy's trades
        when the kind is unknown), up to the moment the hypothesis was written. Nothing inside it may be used to judge the hypothesis."""
        if kind and kind not in ("unknown", "external"):
            row = self.db.one("SELECT MIN(t.entry_ts) a, MAX(t.exit_ts) b FROM errors_log e JOIN trades t ON t.id=e.trade_id WHERE e.strategy=? AND e.kind=? AND t.exit_ts<=?",
                              (sid, kind, upto_ts))
        else:
            row = self.db.one("SELECT MIN(entry_ts) a, MAX(exit_ts) b FROM trades WHERE strategy=? AND exit_ts<=?", (sid, upto_ts))
        if not row or row["a"] is None or row["b"] is None:
            return None
        return {"from": int(row["a"]), "to": int(row["b"])}

    def _generation_of(self, h: Mapping[str, Any], fp: str) -> dict[str, int] | None:
        """Generation window of a stored hypothesis: the one written when it was proposed; for older rows, rebuilt from the same trades. External ideas come
        from data the robot never saw: no window."""
        try:
            g = (json.loads(h.get("result") or "{}") or {}).get("generation")
        except ValueError:
            g = None
        if g:
            return {"from": int(g["from"]), "to": int(g["to"])}
        if str(h.get("source") or "").startswith("external"):
            return None
        row = self.ledger.get(fp)
        return self._own_generation(str(h["strategy"]), str(row["kind"]) if row else "", int(h["created_ts"]))

    # ------------------------------------------------------------------ 3. external ideas (other traders): data in, hypotheses out
    def import_external(self, path: str | Path, source: str | None = None) -> list[int]:
        """Read hypotheses from a JSON file the USER supplies (a public strategy write-up, an exported statement, their own notes):
        [{"strategy": "trend_following", "statement": "...", "change": {"stop_atr": 2.0}}]. Nothing is scraped, nothing is copied blindly: each entry
        must name a tunable parameter, is stored as `proposed`, and must pass the same out-of-sample test as the bot's own ideas."""
        items = json.loads(Path(path).read_text())
        ids = []
        for it in items:
            sid, change = it["strategy"], dict(it["change"])
            fp = fingerprint(sid, change)
            row = self.ledger.get(fp)
            if row is not None and row["status"] in ("proposed", "testing", "accepted_challenger", "observation") and row["last_hid"]:
                ids.append(int(row["last_hid"]))                  # an equivalent idea is already in the queue: one test, not two
                continue
            try:
                guard_payload("strategy_params", sid, change, self.allowed)
            except ForbiddenChange as e:
                ids.append(self.db.execute("INSERT INTO hypotheses(created_ts, source, strategy, statement, change, status, result, updated_ts) VALUES (?,?,?,?,?,?,?,?)",
                                           (self.clock(), f"external:{source or Path(path).name}", sid, it.get("statement", ""), json.dumps(change, sort_keys=True), "rejected",
                                            json.dumps({"reason": str(e)}), self.clock())))
                continue
            ok, _why = self.ledger.may_propose(fp, sid)
            if not ok and row is not None:
                continue                                          # closed and not yet allowed back (delay / new trades): the same rule as for the robot's own ideas
            hid = self.db.execute("INSERT INTO hypotheses(created_ts, source, strategy, statement, change, status, result, updated_ts) VALUES (?,?,?,?,?,?,?,?)",
                                  (self.clock(), f"external:{source or Path(path).name}", sid, it.get("statement", ""), json.dumps(change, sort_keys=True), "proposed", "{}", self.clock()))
            self.ledger.register(fp, sid, change, "external", hid, "proposed")
            ids.append(hid)
        return ids

    # ------------------------------------------------------------------ 4. out-of-sample test of a hypothesis
    def _signals(self, cfg: Config, instruments: Mapping[str, Instrument], candles: Mapping[str, Mapping[str, pd.DataFrame]], sid: str, start_ms: int | None = None) -> pd.DataFrame:
        return collect_signals(cfg, instruments, candles, strategies=frozenset({sid}), start_ms=start_ms)

    def _with(self, sid: str, change: dict[str, Any]) -> Config:
        over = {k: dict(v) for k, v in self.cfg.strategies.items()}
        over.setdefault(sid, {}).update(change)
        return dataclasses.replace(self.cfg, strategies=over)

    @staticmethod
    def _validation_slice(base: pd.DataFrame, var: pd.DataFrame, gen: dict[str, int] | None) -> tuple[pd.DataFrame, pd.DataFrame]:
        """Keep only ideas that were NOT used to build the hypothesis.
        * With a generation window (the trades whose errors suggested it): every idea whose life [ts, end_ts] touches that window, padded by one block on each
          side (so that nothing that grew out of it leaks in), is removed. Older AND newer data both remain: they are unseen by the generator.
        * Without one (an external idea, or no trade behind it): the historical rule, the first 60% of the period is ignored."""
        if gen is not None:
            pad = block_length_ms(base, var)
            lo, hi = int(gen["from"]) - pad, int(gen["to"]) + pad
            keep = lambda f: f[(f["end_ts"] < lo) | (f["ts"] > hi)].reset_index(drop=True)                  # noqa: E731
            return keep(base), keep(var)
        split = int(base["ts"].min() + 0.6 * (base["ts"].max() - base["ts"].min()))
        return base[base["ts"] >= split].reset_index(drop=True), var[var["ts"] >= split].reset_index(drop=True)

    def test_hypothesis(self, hid: int, instruments: Mapping[str, Instrument], candles: Mapping[str, Mapping[str, pd.DataFrame]], discovery_frac: float = 0.6, min_n: int = 20) -> dict[str, Any]:
        h = self.db.one("SELECT * FROM hypotheses WHERE id=?", (hid,))
        if h is None:
            raise KeyError(hid)
        change = json.loads(h["change"])
        if "observe" in change:
            raise ValueError("an observation has no testable change")
        sid = h["strategy"]
        guard_payload("strategy_params", sid, change, self.allowed)
        fp = fingerprint(sid, change)
        if self.ledger.get(fp) is None:                                       # imported by hand or written by an older version: it still gets one ledger entry
            self.ledger.register(fp, sid, change, "unknown", hid, "testing")
        self.ledger.set_status(fp, "testing")
        self.db.execute("UPDATE hypotheses SET status='testing', updated_ts=? WHERE id=?", (self.clock(), hid))
        alpha, family = self.ledger.next_alpha(fp=fp, phase="holdout")       # the bar rises with the distinct hypotheses tested in 30 days AND with the looks already taken at this one
        base = self._signals(self.cfg, instruments, candles, sid)
        var = self._signals(self._with(sid, change), instruments, candles, sid)
        gen = self._generation_of(h, fp)
        res: dict[str, Any] = {"change": change, "n_base_total": len(base), "n_var_total": len(var), "generation": gen}
        if len(base) == 0 or len(var) == 0:
            res.update(verdict="rejected", reason="one of the variants produced no ideas")
        else:
            b, v = self._validation_slice(prepare(base), prepare(var), gen)
            res.update(n_base=len(b), n_var=len(v), mean_base=float(b["r_net"].mean()) if len(b) else None, mean_var=float(v["r_net"].mean()) if len(v) else None)
            stats = paired_block_test(b, v, alpha)
            verdict, reason = decide(stats, min_n)
            res.update({k: stats.get(k) for k in ("n_blocks", "blocks_with_ideas", "block_ms", "diff_per_block", "diff_lo", "p_better", "windows", "windows_testable", "windows_all_positive",
                                                  "per_asset_diff_r", "assets", "asset_robust", "stress", "stress_diff_r", "stress_mean_challenger", "stress_positive", "data_end_ts") if k in stats})
            res.update(diff_r=stats.get("diff_per_idea"), diff_lo95=stats.get("diff_lo"), alpha=alpha, family=family, look=self.ledger.looks(fp, "holdout") + 1, verdict=verdict, reason=reason,
                       method="paired time-block bootstrap + Student-t, successive windows, leave-one-asset-out, cost stress")
        status = {"accepted": "accepted_challenger", "rejected": "rejected", "inconclusive": "proposed"}[res["verdict"]]
        inferred = res["verdict"] in ("accepted", "rejected") and res.get("diff_lo") is not None          # a look is spent only when an interval decided something
        self.ledger.record_test(fp, hid, "holdout", res["verdict"], alpha if inferred else None, family if inferred else None)
        if res["verdict"] == "accepted":
            merged = {**self.cfg.strategies.get(sid, {}), **change}
            res["registry_id"] = self.registry.register("strategy_params", sid, merged, {**{k: res[k] for k in ("diff_r", "diff_lo95", "p_better", "n_base", "n_var")},
                                                                                        "fingerprint": fp, "hypothesis_id": hid, "alpha": alpha,
                                                                                        "selection_data_end": res.get("data_end_ts") or self.clock()}, status="challenger",
                                                        note=h["statement"][:200], allowed=self.allowed)
            self.ledger.set_status(fp, "accepted_challenger")
        elif res["verdict"] == "rejected":
            self.ledger.close(fp, "rejected", str(res.get("reason", ""))[:200])
        elif self.ledger.inconclusive(fp):                                    # too many looks without enough evidence: it leaves the queue (explicitly "expired", not "rejected")
            status = "expired"
            res["reason"] = str(res.get("reason", "")) + f"; expired after repeated looks without enough evidence (retry allowed later, with new trades)"
        else:
            self.ledger.set_status(fp, "proposed")
        self.db.execute("UPDATE hypotheses SET status=?, result=?, updated_ts=? WHERE id=?", (status, json.dumps(res, default=str), self.clock(), hid))
        return res

    def test_pending(self, instruments: Mapping[str, Instrument], candles: Mapping[str, Mapping[str, pd.DataFrame]], limit: int = 5, min_n: int = 20) -> dict[int, dict[str, Any]]:
        out = {}
        for hid in self.ledger.due(limit):                                    # never-tested first, then least recently tested; an inconclusive one waits out its back-off
            out[hid] = self.test_hypothesis(hid, instruments, candles, min_n=min_n)
        return out

    # ------------------------------------------------------------------ 5. forward test: challenger vs champion on data AFTER the challenger existed
    def forward_test(self, rid: int, instruments: Mapping[str, Instrument], candles: Mapping[str, Mapping[str, pd.DataFrame]], min_n: int = 30) -> dict[str, Any]:
        row = self.registry.get(rid)
        if row["status"] != "challenger" or row["kind"] != "strategy_params":
            raise ValueError("forward test applies to strategy-parameter challengers")
        sid = row["name"]
        metrics = row.get("metrics") or {}
        fp, hid = str(metrics.get("fingerprint") or f"registry:{rid}"), metrics.get("hypothesis_id")
        # FINAL validation = data that did not exist when the challenger was chosen: it starts after the challenger was created AND after the last data the selection saw
        since = max(int(row["created_ts"]), int(metrics.get("selection_data_end") or 0))
        champ = self.registry.current("strategy_params", sid, "paper")
        base_cfg = dataclasses.replace(self.cfg, strategies={**self.cfg.strategies, sid: {**self.cfg.strategies.get(sid, {}), **(champ["payload"] if champ else {})}})
        chal_cfg = dataclasses.replace(self.cfg, strategies={**self.cfg.strategies, sid: {**self.cfg.strategies.get(sid, {}), **row["payload"]}})
        b = prepare(self._signals(base_cfg, instruments, candles, sid, start_ms=since))
        c = prepare(self._signals(chal_cfg, instruments, candles, sid, start_ms=since))
        b, c = b[b["ts"] >= since].reset_index(drop=True), c[c["ts"] >= since].reset_index(drop=True)      # nothing from the selection period can slip in
        res: dict[str, Any] = {"since": since, "n_champion": len(b), "n_challenger": len(c)}
        if len(b) < min_n or len(c) < min_n:
            res.update(verdict="wait", reason=f"{len(b)}/{len(c)} ideas since the challenger was created; need {min_n} each")
            return res
        alpha, family = self.ledger.next_alpha(fp=fp, phase="forward")         # same family correction as the first test, and each further look at THIS challenger spends less
        look = self.ledger.looks(fp, "forward") + 1
        stats = paired_block_test(b, c, alpha)
        verdict, why = decide(stats, min_n)
        res.update(diff_r=stats.get("diff_per_idea"), diff_lo95=stats.get("diff_lo"), p_better=stats.get("p_better"), mean_challenger=stats.get("mean_challenger"),
                   alpha=alpha, family=family, look=look, windows_testable=stats.get("windows_testable"), blocks_with_ideas=stats.get("blocks_with_ideas"),
                   stress_positive=stats.get("stress_positive"), asset_robust=stats.get("asset_robust"), missing=stats["missing"], reason=why)
        inferred = not stats["missing"] and stats.get("diff_lo") is not None
        if verdict == "accepted":
            res["verdict"] = "promoted_to_paper"
            self.registry.promote_to_paper(rid, res)
        elif inferred and float(stats["diff_per_idea"]) < 0 and float(stats["p_better"]) < 0.1:
            res["verdict"] = "rejected"
            self.registry.set_status(rid, "rejected", "worse than the champion in forward test")
        elif inferred and look >= MAX_FORWARD_LOOKS:
            res.update(verdict="rejected", reason=f"{look} forward looks without a demonstrable improvement: the challenger is withdrawn")
            self.registry.set_status(rid, "rejected", res["reason"])
        else:
            res["verdict"] = "wait"
        self.ledger.record_test(fp, int(hid) if hid else None, "forward", res["verdict"], alpha if inferred else None, family if inferred else None)
        if res["verdict"] == "promoted_to_paper":
            self.ledger.close(fp, "adopted", f"registry {rid}")               # adopted: the same change is not proposed again for the explicit delay
            if hid:
                self.db.execute("UPDATE hypotheses SET status='adopted', updated_ts=? WHERE id=?", (self.clock(), int(hid)))
        elif res["verdict"] == "rejected":
            self.ledger.close(fp, "rejected", str(res.get("reason") or "worse than the champion in forward test")[:200])
            if hid:
                self.db.execute("UPDATE hypotheses SET status='rejected', updated_ts=? WHERE id=?", (self.clock(), int(hid)))
        return res

    def note_rollback(self, rid: int) -> None:
        """A champion was withdrawn because its own trades went bad: the change it carried is closed for the explicit delay (and needs new trades to come back)."""
        row = self.registry.get(rid)
        fp = (row.get("metrics") or {}).get("fingerprint")
        if fp:
            self.ledger.close(str(fp), "rolled_back", f"registry {rid} withdrawn after its own trades went bad")
            hid = (row.get("metrics") or {}).get("hypothesis_id")
            if hid:
                self.db.execute("UPDATE hypotheses SET status='rejected', updated_ts=? WHERE id=?", (self.clock(), int(hid)))

    # ------------------------------------------------------------------ dashboard
    def summary(self) -> dict[str, Any]:
        hyp = Counter(r["status"] for r in self.db.query("SELECT status FROM hypotheses"))
        errs = {r["kind"]: r["n"] for r in self.db.query("SELECT kind, COUNT(*) n FROM errors_log GROUP BY kind ORDER BY n DESC")}
        return {"hypotheses": dict(hyp), "ledger": self.ledger.summary(), "events": recent_events(self.db, 30), "errors": errs, "registry": self.registry.history()[-20:], "recurring": self.recurring_errors(),
                "tunable": {k: sorted(v) for k, v in self.allowed.items() if len(v) > 1 or True}}
