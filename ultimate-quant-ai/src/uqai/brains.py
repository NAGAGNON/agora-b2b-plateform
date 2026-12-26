"""Brain Arena: four trading "brains" compared permanently, per market regime.

technical  - structure / price action / SMC / mean reversion strategies
momentum   - momentum and volatility-expansion strategies (price + volume acceleration)
orderflow  - order-book / trade-flow / liquidation strategies (needs real flow data)
quant      - statistical / derivatives-positioning strategies and the ML signal-quality model

Every cycle each brain states its view (direction + strength). The view is recorded as a SHADOW call whether
or not any order is placed, then resolved on later closed candles with the shared stop/target/time barrier
(`outcomes.triple_barrier`, costs included). Per-brain and per-regime results decide how much each brain is
listened to.

Brains are NOT independent when they read the same information. Two corrections are applied:
  * inside a brain, strategies of one information family count once (max, not sum);
  * across brains, those whose calls are strongly correlated are merged into a cluster whose weight is the
    MAX of its members, not the sum - agreeing with a copy of yourself is not a second confirmation.
Until a brain has enough resolved calls its weight is a neutral prior and `evidence=False`: the consensus may
inform ranking but must never be the reason a trade is allowed.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Iterable, Mapping

import numpy as np
import pandas as pd

from .allocator import compute_perf
from .data.db import Database
from .outcomes import triple_barrier
from .strategies.base import Strategy
from .timeframes import index_ms, tf_ms
from .types import Signal

BRAINS = ("technical", "momentum", "orderflow", "quant")
MIN_BRAIN_N = 30                # resolved calls needed before a brain's own record outweighs the neutral prior
MIN_REGIME_N = 20
PRIOR_WEIGHT = 0.25


@dataclass
class BrainView:
    brain: str
    direction: int = 0
    strength: float = 0.0
    signals: list[Signal] = field(default_factory=list)
    families: list[str] = field(default_factory=list)

    @property
    def best(self) -> Signal | None:
        pool = [s for s in self.signals if int(s.direction.value) == self.direction]
        return max(pool, key=lambda s: s.confidence, default=None)


@dataclass
class Consensus:
    direction: int
    score: float                        # -1..1, weight-normalised
    independent_agree: int              # number of independent clusters agreeing with `direction`
    dissent: bool
    weights: dict[str, float]
    evidence: dict[str, bool]
    detail: list[str] = field(default_factory=list)

    @property
    def informative(self) -> bool:
        """True only when at least one agreeing cluster has a proven record in this regime."""
        return self.direction != 0 and any(self.evidence.values())


def _family(sig: Signal, strategies: Mapping[str, Strategy]) -> str:
    st = strategies.get(sig.strategy_id)
    return (st.family if st is not None and st.family else sig.strategy_id)


def brain_views(signals: Iterable[Signal], strategies: Mapping[str, Strategy]) -> dict[str, BrainView]:
    """One view per brain. Inside a brain every information family casts ONE vote (strongest long minus strongest short)."""
    by_brain: dict[str, list[Signal]] = {b: [] for b in BRAINS}
    for s in signals:
        by_brain.setdefault(s.brain, []).append(s)
    out: dict[str, BrainView] = {}
    for brain, sigs in by_brain.items():
        families: dict[str, list[Signal]] = {}
        for s in sigs:
            families.setdefault(_family(s, strategies), []).append(s)
        votes: dict[str, float] = {}
        for fam, ss in families.items():
            longs = max((s.confidence for s in ss if s.direction.value > 0), default=0.0)
            shorts = max((s.confidence for s in ss if s.direction.value < 0), default=0.0)
            votes[fam] = longs - shorts
        net = sum(votes.values())
        active = sum(1 for v in votes.values() if abs(v) > 0)
        if abs(net) < 0.1:
            out[brain] = BrainView(brain, 0, 0.0, sigs, sorted(votes))
        else:
            out[brain] = BrainView(brain, 1 if net > 0 else -1, float(np.clip(abs(net) / np.sqrt(max(1, active)), 0.0, 1.0)), sigs, sorted(votes))
    return out


class BrainArena:
    def __init__(self, db: Database | None = None, corr_merge: float = 0.80, bucket_ms: int = 900_000):
        self.db = db or Database(":memory:")
        self.corr_merge, self.bucket_ms = corr_merge, bucket_ms
        self.cache_every = 0                 # 0 = always recompute. A running cycle sets ~20: clusters / weights move slowly, a bootstrap per cycle adds nothing
        self._ver = 0
        self._cache: dict[Any, tuple[int, Any]] = {}

    def _cached(self, key: Any, fn):
        hit = self._cache.get(key)
        if self.cache_every > 0 and hit is not None and self._ver - hit[0] < self.cache_every:
            return hit[1]
        val = fn()
        self._cache[key] = (self._ver, val)
        return val

    # ------------------------------------------------------------------ shadow calls
    def record(self, ts: int, symbol: str, view: BrainView, regime: str, cost_frac: float, horizon_bars: int | None = None) -> bool:
        """Store the brain's call (idempotent per symbol/brain/ts/tf). Returns False when the brain had no opinion."""
        sig = view.best
        if view.direction == 0 or sig is None:
            return False
        hb = horizon_bars or int(sig.tags.get("max_bars", 48))
        self.db.execute("INSERT OR IGNORE INTO arena_calls(ts, symbol, brain, direction, strength, regime, tf, horizon_bars, entry_px, stop_px, target_px, cost_frac, limit_entry)"
                        " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (ts, symbol, view.brain, view.direction, view.strength, regime, sig.timeframe, hb, sig.entry_ref, sig.stop, sig.targets[0], cost_frac, int(sig.prefers_limit)))
        self._ver += 1
        return True

    def resolve(self, symbol: str, candles: Mapping[str, pd.DataFrame], now_ms: int) -> int:
        """Resolve open calls of `symbol` against closed candles after each call. `candles[tf]` must hold CLOSED candles only."""
        n = 0
        for row in self.db.query("SELECT * FROM arena_calls WHERE resolved=0 AND symbol=? AND ts<=?", (symbol, now_ms)):
            df = candles.get(row["tf"])
            if df is None or len(df) == 0:
                continue
            op = index_ms(df.index)
            fwd = df.iloc[np.searchsorted(op, row["ts"], side="left"):]
            fwd = fwd[(index_ms(fwd.index) + tf_ms(row["tf"])) <= now_ms]
            out = triple_barrier(fwd, row["direction"], row["entry_px"], row["stop_px"], row["target_px"], row["horizon_bars"], row["cost_frac"], limit=bool(row["limit_entry"]))
            if out.resolved:
                self.db.execute("UPDATE arena_calls SET resolved=1, r_net=?, reason=? WHERE id=?", (out.r_net if out.filled else None, out.reason, row["id"]))
                n += 1
        if n:
            self._ver += 1
        return n

    # ------------------------------------------------------------------ statistics
    def results(self, brain: str, regime: str | None = None) -> list[float]:
        q, p = "SELECT r_net FROM arena_calls WHERE resolved=1 AND r_net IS NOT NULL AND brain=?", [brain]
        if regime:
            q, p = q + " AND regime=?", p + [regime]
        return [r["r_net"] for r in self.db.query(q + " ORDER BY ts", p)]

    def stats(self, brain: str, regime: str | None = None):
        return compute_perf(self.results(brain, regime))

    def weights(self, regime: str) -> tuple[dict[str, float], dict[str, bool]]:
        return self._cached(("w", regime), lambda: self._weights(regime))

    def _weights(self, regime: str) -> tuple[dict[str, float], dict[str, bool]]:
        w, ev = {}, {}
        for b in BRAINS:
            allp, reg = self.stats(b), self.stats(b, regime)
            use = reg if reg.n >= MIN_REGIME_N else allp
            if use.n < MIN_BRAIN_N:
                w[b], ev[b] = PRIOR_WEIGHT, False
            else:
                w[b] = float(np.clip(0.5 + 2.5 * use.shrunk_mean_r, 0.0, 1.0)) if use.prob_positive >= 0.5 else 0.0
                ev[b] = bool(use.shrunk_mean_r > 0 and use.prob_positive >= 0.8)
        return w, ev

    def direction_correlation(self) -> pd.DataFrame:
        rows = self.db.query("SELECT brain, symbol, ts, direction FROM arena_calls")
        if not rows:
            return pd.DataFrame(index=list(BRAINS), columns=list(BRAINS), dtype=float)
        df = pd.DataFrame(rows)
        df["bucket"] = df["ts"] // self.bucket_ms
        piv = df.pivot_table(index=["symbol", "bucket"], columns="brain", values="direction", aggfunc="last").reindex(columns=list(BRAINS)).fillna(0.0)
        return piv.corr().fillna(0.0)

    def clusters(self) -> list[set[str]]:
        return self._cached("clusters", self._clusters)

    def _clusters(self) -> list[set[str]]:
        corr = self.direction_correlation()
        parent = {b: b for b in BRAINS}

        def find(x: str) -> str:
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        for i, a in enumerate(BRAINS):
            for b in BRAINS[i + 1:]:
                if a in corr.index and b in corr.columns and float(corr.loc[a, b]) >= self.corr_merge:
                    parent[find(a)] = find(b)
        g: dict[str, set[str]] = {}
        for b in BRAINS:
            g.setdefault(find(b), set()).add(b)
        return list(g.values())

    # ------------------------------------------------------------------ consensus
    def consensus(self, views: Mapping[str, BrainView], regime: str) -> Consensus:
        w, ev = self.weights(regime)
        num = den = 0.0
        votes: list[tuple[int, float, bool, set[str]]] = []
        detail: list[str] = []
        for cl in self.clusters():
            members = [m for m in cl if m in views]
            if not members:
                continue
            wc = max(w[m] for m in members)                                         # merged brains: max, never the sum
            opinion = sum(w[m] * views[m].direction * views[m].strength for m in members) / max(sum(w[m] for m in members), 1e-9)
            num += wc * opinion
            den += wc
            votes.append((int(np.sign(opinion)) if abs(opinion) >= 0.15 else 0, wc, any(ev[m] for m in members), cl))
            detail.append(f"{'+'.join(sorted(cl))}: opinion {opinion:+.2f} weight {wc:.2f}{'' if any(ev[m] for m in members) else ' (no proven record)'}")
        score = float(num / den) if den > 0 else 0.0
        direction = 1 if score >= 0.15 else (-1 if score <= -0.15 else 0)
        agree = sum(1 for d, _w, _e, _c in votes if d == direction and d != 0)
        # an opposing cluster counts as dissent unless its record is proven bad (weight 0): unknown brains are not silenced
        dissent = any(d == -direction and wc >= 0.2 for d, wc, _e, _c in votes) if direction != 0 else any(d != 0 and wc >= 0.2 for d, wc, *_ in votes)
        ev_flags = {b: ev[b] and views.get(b, BrainView(b)).direction == direction and direction != 0 for b in BRAINS}
        return Consensus(direction, score, agree, dissent, w, ev_flags, detail)

    def leaderboard(self, regime: str | None = None) -> list[dict[str, Any]]:
        w, ev = self.weights(regime or "")
        rows = []
        for b in BRAINS:
            p = self.stats(b, regime)
            rows.append({"brain": b, "n": p.n, "expectancy_r": p.mean_r, "shrunk_r": p.shrunk_mean_r, "win_rate": p.win_rate, "profit_factor": p.profit_factor,
                         "prob_positive": p.prob_positive, "weight": w[b], "proven": ev[b]})
        return sorted(rows, key=lambda r: r["shrunk_r"], reverse=True)

    def best_brain(self, regime: str) -> str | None:
        top = [r for r in self.leaderboard(regime) if r["proven"]]
        return top[0]["brain"] if top else None
