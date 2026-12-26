"""Strategy Portfolio Allocator.

Decides which strategies may trade, with which share of the risk budget, based on NET results (after
fees, spread, slippage, funding) expressed in R-multiples. Principles:

* A strategy starts in PROBATION: it may only trade in PAPER, with a small exploratory risk, to collect
  evidence. It becomes VALIDATED only by passing every gate in `ValidationConfig` (out-of-sample trades,
  paper trades, net expectancy, profit factor, bootstrap probability of a positive edge, drawdown).
* PROBATION strategies are SUSPENDED when their own paper trades prove harmful (see `probation_failure`: the thresholds are the ones that already
  suspend a VALIDATED strategy, never new ones). A strategy suspended from probation may go back to PROBATION (never to VALIDATED) only on fresh evidence from
  its virtual ideas (see `ShadowLearner.evidence`), after a minimum delay; every move is a Transition that the cycle journals.
* VALIDATED strategies are SUSPENDED when a rolling window degrades. Re-validation needs FRESH evidence
  collected after the suspension - old good trades cannot reactivate it.
* The budget multiplier is capped at 1.0 (the configured base risk). A winning streak never raises risk.
* Small samples are shrunk towards a pessimistic prior, and per-regime adjustments are ignored until the
  regime sample is large enough.
* Strategies that fire on the same information are clustered; a cluster counts as ONE independent opinion.
"""
from __future__ import annotations

from collections import deque
from dataclasses import asdict, dataclass, field
from typing import Any, Iterable, Sequence

import numpy as np
import pandas as pd

from .config import ValidationConfig
from .types import StrategyState

REACTIVATION_MIN_DAYS = 14                 # a strategy suspended from probation waits at least this long before its virtual ideas can bring it back
SOURCES = ("oos", "paper", "live")        # 'oos' = walk-forward out-of-sample backtest trades; in-sample results never enter here


@dataclass
class TradeStat:
    strategy: str
    r_net: float                    # result in R after ALL costs
    ts: int
    regime: str = ""
    source: str = "paper"
    symbol: str = ""
    exploratory: bool = False


@dataclass
class Perf:
    n: int = 0
    mean_r: float = 0.0
    shrunk_mean_r: float = 0.0
    std_r: float = 0.0
    win_rate: float = 0.0
    profit_factor: float = 0.0
    max_dd_r: float = 0.0
    total_r: float = 0.0
    prob_positive: float = 0.5      # bootstrap P(mean > 0); 0.5 = unknown

    def as_dict(self) -> dict[str, float]:
        return {k: (float(v) if np.isfinite(v) else None) for k, v in asdict(self).items()}  # type: ignore[misc]


def compute_perf(rs: Sequence[float], prior_mean: float = -0.05, prior_n: int = 20, n_boot: int = 2000, seed: int = 7) -> Perf:
    a = np.asarray(list(rs), dtype=float)
    a = a[np.isfinite(a)]
    n = len(a)
    if n == 0:
        return Perf(shrunk_mean_r=prior_mean)
    mean = float(a.mean())
    gains, losses = float(a[a > 0].sum()), float(-a[a < 0].sum())
    pf = gains / losses if losses > 0 else (float("inf") if gains > 0 else 0.0)
    eq = np.cumsum(a)
    dd = float(np.max(np.maximum.accumulate(np.concatenate([[0.0], eq])) - np.concatenate([[0.0], eq])))
    pp = 0.5
    if n >= 8:
        rng = np.random.default_rng(seed)
        means = a[rng.integers(0, n, size=(n_boot, n))].mean(axis=1)
        pp = float((means > 0).mean())
    return Perf(n, mean, (n * mean + prior_n * prior_mean) / (n + prior_n), float(a.std(ddof=1)) if n > 1 else 0.0,
                float((a > 0).mean()), pf, dd, float(a.sum()), pp)


@dataclass
class Transition:
    ts: int
    strategy: str
    old: StrategyState
    new: StrategyState
    reason: str
    metrics: dict[str, Any] = field(default_factory=dict)


@dataclass
class StrategyRecord:
    state: StrategyState = StrategyState.PROBATION
    since_ts: int = 0
    suspended_ts: int = 0
    reason: str = "new strategy: collecting evidence"
    missing: list[str] = field(default_factory=list)
    suspended_from: str = ""                # state value the strategy was in when it was suspended ("probation" / "validated")


class StrategyAllocator:
    MIN_REGIME_N = 15

    def __init__(self, families: dict[str, str], vcfg: ValidationConfig | None = None, base_risk_pct: float = 0.25,
                 prior_mean_r: float = -0.05, prior_n: int = 20, prior_p_win: float = 0.35, enabled: dict[str, bool] | None = None):
        self.vcfg = vcfg or ValidationConfig()
        self.base_risk_pct = base_risk_pct
        self.prior_mean_r, self.prior_n, self.prior_p_win = prior_mean_r, prior_n, prior_p_win
        self.families = dict(families)
        self.rec: dict[str, StrategyRecord] = {sid: StrategyRecord() for sid in families}
        self.trades: dict[str, list[TradeStat]] = {sid: [] for sid in families}
        self.signal_log: dict[str, deque[tuple[tuple[str, int], int]]] = {sid: deque(maxlen=4000) for sid in families}
        self.transitions: list[Transition] = []
        for sid, on in (enabled or {}).items():
            if not on and sid in self.rec:
                self.rec[sid] = StrategyRecord(StrategyState.DISABLED, 0, 0, "switched off in configuration")

    # ------------------------------------------------------------------ evidence
    def add_trades(self, trades: Iterable[TradeStat]) -> None:
        for t in trades:
            if t.strategy in self.trades:
                if t.source not in SOURCES:
                    raise ValueError(f"unknown evidence source {t.source!r}: in-sample backtests must not feed the allocator")
                self.trades[t.strategy].append(t)

    def record_signal(self, sid: str, symbol: str, ts: int, direction: int, bucket_ms: int = 900_000) -> None:
        if sid in self.signal_log:
            self.signal_log[sid].append(((symbol, ts // bucket_ms), direction))

    def perf(self, sid: str, regime: str | None = None, sources: Sequence[str] | None = None, since_ts: int | None = None, last: int | None = None) -> Perf:
        ts_ = [t for t in self.trades.get(sid, []) if (regime is None or t.regime == regime) and (sources is None or t.source in sources)
               and (since_ts is None or t.ts > since_ts)]
        ts_.sort(key=lambda t: t.ts)
        if last:
            ts_ = ts_[-last:]
        return compute_perf([t.r_net for t in ts_], self.prior_mean_r, self.prior_n)

    # ------------------------------------------------------------------ state machine
    def gates(self, sid: str, since_ts: int | None = None) -> dict[str, tuple[bool, str]]:
        v = self.vcfg
        oos, paper = self.perf(sid, sources=("oos",), since_ts=since_ts), self.perf(sid, sources=("paper", "live"), since_ts=since_ts)
        allp = self.perf(sid, sources=SOURCES, since_ts=since_ts)
        return {
            "oos_trades": (oos.n >= v.min_oos_trades, f"{oos.n}/{v.min_oos_trades} out-of-sample trades"),
            "paper_trades": (paper.n >= v.min_paper_trades, f"{paper.n}/{v.min_paper_trades} paper/live trades"),
            "net_expectancy": (allp.shrunk_mean_r >= v.min_net_expectancy_r, f"shrunk net expectancy {allp.shrunk_mean_r:+.3f}R (need >= {v.min_net_expectancy_r})"),
            "profit_factor": (allp.profit_factor >= v.min_profit_factor, f"profit factor {allp.profit_factor:.2f} (need >= {v.min_profit_factor})"),
            "prob_positive": (allp.prob_positive >= v.min_prob_positive, f"P(edge>0) {allp.prob_positive:.2f} (need >= {v.min_prob_positive})"),
            "drawdown": (allp.max_dd_r <= v.max_drawdown_r, f"max drawdown {allp.max_dd_r:.1f}R (limit {v.max_drawdown_r})"),
        }

    def set_data_availability(self, available: set[str], requires: dict[str, tuple[str, ...]], ts: int = 0) -> None:
        """Strategies whose real data feed is missing are DISABLED (never fed with fabricated data)."""
        for sid, rec in self.rec.items():
            miss = [r for r in requires.get(sid, ()) if r not in available]
            rec.missing = miss
            if miss and rec.state is not StrategyState.DISABLED:
                self._move(sid, StrategyState.DISABLED, ts, f"required data unavailable: {', '.join(miss)}")
            elif not miss and rec.state is StrategyState.DISABLED and "required data" in rec.reason:
                self._move(sid, StrategyState.PROBATION, ts, "required data available again: back to probation (evidence kept, validation redone)")

    def probation_failure(self, sid: str) -> tuple[str, dict[str, Any]] | None:
        """Why a strategy in PROBATION must be suspended, or None. Judged on ITS OWN closed paper trades since it entered probation, and only with the numbers that
        already suspend a validated strategy (`ValidationConfig`): nothing new was invented.
          1. drawdown: the cumulative net R fell by more than `max_drawdown_r` (8 R) from its peak, whatever the number of trades;
          2. average: at least `min_paper_trades` (30) trades AND an average net R at or below `degrade_expectancy_r` (-0.15 R);
          3. drift: at least `min_paper_trades` trades, an average below zero AND a Page-Hinkley alarm on the stream (the results turned down, they did not just start low).
        An average of -0.15 R over 30 trades is NOT statistically significant: suspension is the cautious, reversible direction, and re-entry needs fresh evidence."""
        rec = self.rec[sid]
        rs = [t.r_net for t in sorted((t for t in self.trades.get(sid, []) if t.source in ("paper", "live") and t.ts > rec.since_ts), key=lambda t: t.ts)]
        if not rs:
            return None
        pf = compute_perf(rs, self.prior_mean_r, self.prior_n)
        if pf.max_dd_r > self.vcfg.max_drawdown_r:
            return f"drawdown {pf.max_dd_r:.1f}R above the {self.vcfg.max_drawdown_r}R limit over {pf.n} paper trades", pf.as_dict()
        if pf.n >= self.vcfg.min_paper_trades:
            if pf.mean_r <= self.vcfg.degrade_expectancy_r:
                return f"{pf.n} paper trades average {pf.mean_r:+.2f}R (suspension level {self.vcfg.degrade_expectancy_r}R)", pf.as_dict()
            from .learning.drift import concept_drift
            d = concept_drift(rs)
            if d["alarm"] and pf.mean_r < 0:
                return f"{pf.n} paper trades average {pf.mean_r:+.2f}R and their results turned down (Page-Hinkley alarm at trade {d['alarm_index']})", {**pf.as_dict(), "alarm_index": d["alarm_index"]}
        return None

    def suspended_from_probation(self) -> list[str]:
        return [sid for sid, r in self.rec.items() if r.state is StrategyState.SUSPENDED and r.suspended_from == StrategyState.PROBATION.value]

    def review(self, ts: int, shadow_evidence: dict[str, dict[str, Any]] | None = None) -> list[Transition]:
        out: list[Transition] = []
        for sid, rec in self.rec.items():
            n0 = len(self.transitions)
            if rec.state is StrategyState.PROBATION:
                g = self.gates(sid)
                if all(ok for ok, _ in g.values()):
                    self._move(sid, StrategyState.VALIDATED, ts, "all validation gates passed", {k: m for k, (_, m) in g.items()})
                else:
                    why = self.probation_failure(sid)
                    if why is not None:
                        self._move(sid, StrategyState.SUSPENDED, ts, f"probation suspended: {why[0]}", why[1])
            elif rec.state is StrategyState.VALIDATED:
                recent = self.perf(sid, sources=("paper", "live"), last=self.vcfg.degrade_window)
                allp = self.perf(sid, sources=SOURCES)
                if recent.n >= self.vcfg.degrade_window and recent.mean_r < self.vcfg.degrade_expectancy_r:
                    self._move(sid, StrategyState.SUSPENDED, ts, f"degraded: last {recent.n} trades average {recent.mean_r:+.2f}R", recent.as_dict())
                elif allp.max_dd_r > self.vcfg.max_drawdown_r:
                    self._move(sid, StrategyState.SUSPENDED, ts, f"drawdown {allp.max_dd_r:.1f}R above limit {self.vcfg.max_drawdown_r}R", allp.as_dict())
            elif rec.state is StrategyState.SUSPENDED:
                g = self.gates(sid, since_ts=rec.suspended_ts)           # FRESH evidence only
                gates_needed = {k: v for k, v in g.items() if k != "oos_trades"}
                ev = (shadow_evidence or {}).get(sid)
                if all(ok for ok, _ in gates_needed.values()):
                    self._move(sid, StrategyState.VALIDATED, ts, "re-validated on evidence collected after the suspension", {k: m for k, (_, m) in g.items()})
                elif (rec.suspended_from == StrategyState.PROBATION.value and ev is not None and ev.get("ok")
                      and ts - rec.suspended_ts >= REACTIVATION_MIN_DAYS * 86_400_000):
                    self._move(sid, StrategyState.PROBATION, ts, f"probation resumed: {ev.get('summary', 'virtual ideas positive after costs')} (back to paper probation, never straight to validated)", ev)
            out.extend(self.transitions[n0:])
        return out

    def _move(self, sid: str, new: StrategyState, ts: int, reason: str, metrics: dict[str, Any] | None = None) -> None:
        rec = self.rec[sid]
        self.transitions.append(Transition(ts, sid, rec.state, new, reason, metrics or {}))
        if new is StrategyState.SUSPENDED:
            rec.suspended_ts, rec.suspended_from = ts, rec.state.value
        rec.state, rec.since_ts, rec.reason = new, ts, reason

    def force_state(self, sid: str, new: StrategyState, ts: int, reason: str) -> None:
        """Operator override (audited by the caller). Cannot be called by learning/ML code (architecture test)."""
        self._move(sid, new, ts, f"operator: {reason}")

    def state(self, sid: str) -> StrategyState:
        return self.rec[sid].state

    # ------------------------------------------------------------------ budget & probabilities
    def budget(self, sid: str, regime: str | None = None, live: bool = False) -> float:
        """Multiplier of the base risk, always within [0, 1]. Never increased by a few good trades."""
        st = self.rec[sid].state
        if st in (StrategyState.DISABLED, StrategyState.SUSPENDED):
            return 0.0
        if st is StrategyState.PROBATION:
            return 0.0 if live else min(1.0, self.vcfg.explore_risk_pct / self.base_risk_pct)
        p = self.perf(sid, sources=SOURCES)
        m = float(np.clip(0.5 + 2.5 * p.shrunk_mean_r, 0.25, 1.0))
        if regime is not None:
            pr = self.perf(sid, regime=regime, sources=SOURCES)
            if pr.n >= self.MIN_REGIME_N:
                if pr.shrunk_mean_r < 0:
                    m *= 0.0 if pr.prob_positive < 0.2 else 0.5
                elif pr.shrunk_mean_r > p.shrunk_mean_r:
                    m = min(1.0, m * 1.1)
        return float(np.clip(m * self.cluster_scale(sid), 0.0, 1.0))

    def p_win(self, sid: str, regime: str | None = None) -> tuple[float, int]:
        """Shrunk probability that a trade of this strategy ends net-positive, plus the sample behind it (Beta prior)."""
        rs = [t for t in self.trades.get(sid, []) if (regime is None or t.regime == regime)]
        if regime is not None and len(rs) < self.MIN_REGIME_N:
            rs = self.trades.get(sid, [])
        wins = sum(1 for t in rs if t.r_net > 0)
        n = len(rs)
        return (wins + self.prior_p_win * self.prior_n) / (n + self.prior_n), n

    def edge_known(self, sid: str, regime: str | None = None) -> bool:
        return self.rec[sid].state is StrategyState.VALIDATED and self.p_win(sid, regime)[1] >= self.vcfg.min_paper_trades

    # ------------------------------------------------------------------ correlation clusters
    def signal_correlation(self) -> pd.DataFrame:
        sids = [s for s in self.signal_log if self.signal_log[s]]
        if len(sids) < 2:
            return pd.DataFrame(index=sids, columns=sids, dtype=float)
        frames = {}
        for s in sids:
            d: dict[tuple[str, int], int] = {}
            for k, dirn in self.signal_log[s]:
                d[k] = dirn
            frames[s] = pd.Series(d)
        m = pd.DataFrame(frames).fillna(0.0)
        return m.corr().fillna(0.0)

    def clusters(self, signal_corr: float = 0.70) -> list[set[str]]:
        """Groups of strategies that count as ONE independent opinion: same declared information family, or
        empirically co-firing (signal correlation >= threshold). Grouping can only merge, never split, as evidence grows."""
        sids = list(self.rec)
        parent = {s: s for s in sids}

        def find(x: str) -> str:
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        corr = self.signal_correlation()
        for i, a in enumerate(sids):
            for b in sids[i + 1:]:
                same_family = bool(self.families.get(a)) and self.families.get(a) == self.families.get(b)
                c = float(corr.loc[a, b]) if a in corr.index and b in corr.columns else 0.0
                if same_family or c >= signal_corr:
                    parent[find(a)] = find(b)
        groups: dict[str, set[str]] = {}
        for s in sids:
            groups.setdefault(find(s), set()).add(s)
        return list(groups.values())

    def cluster_scale(self, sid: str) -> float:
        k = sum(1 for s in next((c for c in self.clusters() if sid in c), {sid}) if self.rec[s].state is StrategyState.VALIDATED)
        return 1.0 / np.sqrt(max(1, k))

    def independent_count(self, sids: Iterable[str]) -> int:
        """How many INDEPENDENT opinions do these strategies amount to (clusters, not heads)."""
        cl = self.clusters()
        return len({next((i for i, c in enumerate(cl) if s in c), f"solo:{s}") for s in sids})

    # ------------------------------------------------------------------ reporting / persistence
    def snapshot(self, regime: str | None = None) -> list[dict[str, Any]]:
        rows = []
        for sid, rec in self.rec.items():
            allp, paper = self.perf(sid, sources=SOURCES), self.perf(sid, sources=("paper", "live"))
            g = self.gates(sid)
            rows.append({"strategy": sid, "state": rec.state.value, "reason": rec.reason, "since_ts": rec.since_ts, "missing_data": rec.missing,
                         "budget_paper": self.budget(sid, regime, live=False), "budget_live": self.budget(sid, regime, live=True),
                         "perf_all": allp.as_dict(), "perf_paper_live": paper.as_dict(), "gates": {k: {"ok": ok, "detail": m} for k, (ok, m) in g.items()}})
        return rows

    def to_dict(self) -> dict[str, Any]:
        return {"rec": {s: {"state": r.state.value, "since_ts": r.since_ts, "suspended_ts": r.suspended_ts, "reason": r.reason, "missing": r.missing, "suspended_from": r.suspended_from} for s, r in self.rec.items()},
                "trades": {s: [asdict(t) for t in ts_] for s, ts_ in self.trades.items()}}

    def load_dict(self, d: dict[str, Any]) -> None:
        for s, r in d.get("rec", {}).items():
            if s in self.rec:
                self.rec[s] = StrategyRecord(StrategyState(r["state"]), r["since_ts"], r["suspended_ts"], r["reason"], r.get("missing", []), r.get("suspended_from", ""))
        for s, ts_ in d.get("trades", {}).items():
            if s in self.trades:
                self.trades[s] = [TradeStat(**t) for t in ts_]
