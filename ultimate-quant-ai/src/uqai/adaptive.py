"""Adaptive Trading Engine: decides HOW ACTIVE the bot should be, from measurable inputs only.

CONSERVATIVE  uncertain / quiet / expensive markets: fewer trades, half risk, higher bar, accepting no position at all.
NORMAL        ordinary opportunities: validated strategies, a few positions, base risk.
HIGH_OPPORTUNITY  several good, liquid, non-redundant opportunities: scan faster and wider, allow the full position
              budget. It does NOT lower the quality bar and does NOT raise risk per trade above the base.
DEFENSIVE     losses, extreme volatility, anomalies or bad data: no new entries, protect what is open.

The risk engine has its own independent mode and hard limits; nothing here can loosen them. Every change is
logged with its reasons and the metrics that caused it. Escalation to DEFENSIVE is immediate; every other change
respects a minimum dwell time so the bot does not flap between modes.
"""
from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field

from .config import AdaptiveConfig, RiskLimits, ValidationConfig
from .data.db import Database
from .types import AdaptiveMode


@dataclass(frozen=True)
class ModePolicy:
    scan_interval_s: float
    deep_symbols: int
    max_positions: int
    risk_scale: float            # multiplies the base risk; always <= 1.0
    min_score: float             # ranking score required to enter
    allow_new_entries: bool


@dataclass
class AdaptiveInputs:
    ts: int
    vol_pctile: float | None = None            # median 1h ATR percentile over the analysed symbols (0..1)
    n_high_quality: int = 0                    # accepted opportunities scoring >= high_quality_score
    median_spread_pct: float = 0.0
    avg_corr: float | None = None              # average pairwise return correlation among candidates
    recent_expectancy_r: float | None = None   # mean net R of the last closed trades (paper/live)
    recent_trades: int = 0
    consecutive_losses: int = 0
    drawdown_pct: float = 0.0
    daily_loss_frac: float = 0.0               # share of the daily loss limit already used (0..1)
    data_quality: float = 1.0                  # worst data-quality score among analysed symbols
    exceptional_share: float = 0.0             # share of symbols in EXCEPTIONAL / DISORDERLY / LOW_LIQUIDITY regimes
    cost_to_move: float | None = None          # median round-trip cost / median expected move
    risk_halt: bool = False


@dataclass
class AdaptiveDecision:
    mode: AdaptiveMode
    previous: AdaptiveMode
    changed: bool
    reasons: list[str]
    policy: ModePolicy
    metrics: dict[str, float | None] = field(default_factory=dict)


class AdaptiveEngine:
    def __init__(self, cfg: AdaptiveConfig, limits: RiskLimits, vcfg: ValidationConfig | None = None, db: Database | None = None, now_ms: int = 0):
        self.cfg, self.limits, self.vcfg, self.db = cfg, limits, vcfg or ValidationConfig(), db
        self.mode, self.since = AdaptiveMode.CONSERVATIVE, now_ms        # boot cautiously: earn NORMAL
        if db is not None:
            saved = db.kv_get("adaptive_state")
            if saved:
                self.mode, self.since = AdaptiveMode(saved["mode"]), saved["since"]
        self.last: AdaptiveDecision | None = None

    # ------------------------------------------------------------------ policy per mode (hard caps come from RiskLimits)
    def policy(self, mode: AdaptiveMode | None = None) -> ModePolicy:
        m, cap = mode or self.mode, self.limits.max_positions
        if m is AdaptiveMode.DEFENSIVE:
            return ModePolicy(120.0, 3, 0, 0.0, 101.0, False)
        if m is AdaptiveMode.CONSERVATIVE:
            return ModePolicy(120.0, 4, min(1, cap), 0.5, 70.0, True)
        if m is AdaptiveMode.NORMAL:
            return ModePolicy(60.0, 6, min(2, cap), 1.0, 60.0, True)
        return ModePolicy(30.0, 12, cap, 1.0, 60.0, True)                 # HIGH_OPPORTUNITY: wider and faster, never looser

    # ------------------------------------------------------------------ evaluation
    def _defensive_reasons(self, i: AdaptiveInputs) -> list[str]:
        c, why = self.cfg, []
        if i.risk_halt:
            why.append("risk engine in HALT")
        if i.drawdown_pct >= c.dd_defensive_pct:
            why.append(f"drawdown {i.drawdown_pct:.1f}% >= {c.dd_defensive_pct}%")
        if i.daily_loss_frac >= c.daily_loss_defensive_frac:
            why.append(f"{i.daily_loss_frac:.0%} of the daily loss limit used")
        if i.consecutive_losses >= c.consecutive_loss_defensive:
            why.append(f"{i.consecutive_losses} consecutive losses")
        if i.vol_pctile is not None and i.vol_pctile >= c.vol_extreme_pctile:
            why.append(f"market volatility at the {i.vol_pctile:.0%} percentile")
        if i.exceptional_share >= 0.30:
            why.append(f"{i.exceptional_share:.0%} of symbols in exceptional/disorderly/illiquid regimes")
        if i.data_quality < 0.5:
            why.append(f"data quality {i.data_quality:.2f}")
        if i.recent_expectancy_r is not None and i.recent_trades >= max(8, c.rolling_trades // 2) and i.recent_expectancy_r < self.vcfg.degrade_expectancy_r:
            why.append(f"last {i.recent_trades} trades average {i.recent_expectancy_r:+.2f}R")
        return why

    def evaluate(self, i: AdaptiveInputs) -> tuple[AdaptiveMode, list[str]]:
        c = self.cfg
        d = self._defensive_reasons(i)
        if d:
            return AdaptiveMode.DEFENSIVE, d
        spread_ok = i.median_spread_pct <= c.max_median_spread_pct
        cost_ok = i.cost_to_move is None or i.cost_to_move <= c.cost_to_move_max
        perf_ok = i.recent_expectancy_r is None or i.recent_expectancy_r >= 0.0 or i.recent_trades < 8
        calm = i.vol_pctile is None or i.vol_pctile < c.vol_high_pctile
        diverse = i.avg_corr is None or i.avg_corr <= c.max_avg_corr_for_high_opp
        if i.n_high_quality >= c.min_high_quality_for_high_opp and spread_ok and cost_ok and perf_ok and diverse:
            return AdaptiveMode.HIGH_OPPORTUNITY, [f"{i.n_high_quality} high-quality, liquid, non-redundant opportunities"]
        if i.n_high_quality >= c.min_high_quality_for_normal and spread_ok and cost_ok:
            return AdaptiveMode.NORMAL, [f"{i.n_high_quality} high-quality opportunity(ies)"]
        why = []
        if i.n_high_quality < c.min_high_quality_for_normal:
            why.append("no high-quality opportunity")
        if not spread_ok:
            why.append(f"median spread {i.median_spread_pct:.2f}% > {c.max_median_spread_pct}%")
        if not cost_ok:
            why.append(f"costs are {i.cost_to_move:.0%} of the expected move")
        if not calm:
            why.append("elevated volatility")
        return AdaptiveMode.CONSERVATIVE, why or ["default"]

    def update(self, i: AdaptiveInputs) -> AdaptiveDecision:
        target, reasons = self.evaluate(i)
        forced = self.cfg.forced_mode == "high_opportunity" and target is not AdaptiveMode.DEFENSIVE      # protection always wins over a pinned mode
        if forced:
            reasons = [f"mode HIGH_OPPORTUNITY impose par la configuration (paper) ; criteres mesures : {target.value} ({'; '.join(reasons)})"]
            target = AdaptiveMode.HIGH_OPPORTUNITY
        prev, changed = self.mode, False
        dwell_ok = (i.ts - self.since) / 1000.0 >= self.cfg.min_dwell_s or (forced and self.mode is not AdaptiveMode.DEFENSIVE)
        if target is not self.mode:
            escalate = target is AdaptiveMode.DEFENSIVE
            leaving_def = self.mode is AdaptiveMode.DEFENSIVE
            calm_enough = (not leaving_def) or (i.drawdown_pct < 0.8 * self.cfg.dd_defensive_pct and i.daily_loss_frac < 0.8 * self.cfg.daily_loss_defensive_frac)
            if escalate or (dwell_ok and calm_enough):
                self.mode, self.since, changed = target, i.ts, True
            else:
                reasons = reasons + [f"change to {target.value} deferred (minimum dwell / hysteresis)"]
        m = {k: v for k, v in asdict(i).items() if k != "ts"}
        dec = AdaptiveDecision(self.mode, prev, changed, reasons, self.policy(), m)
        if changed and self.db is not None:
            self.db.execute("INSERT INTO mode_changes(ts, kind, old, new, reason, metrics) VALUES (?,?,?,?,?,?)",
                            (i.ts, "adaptive", prev.value, self.mode.value, "; ".join(reasons), json.dumps(m, default=str)))
        if self.db is not None:
            self.db.kv_set("adaptive_state", {"mode": self.mode.value, "since": self.since})
        self.last = dec
        return dec
