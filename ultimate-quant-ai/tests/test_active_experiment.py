"""The « more active » parallel PAPER simulation is a pre-registered copy of the default configuration that relaxes exactly
two ranking-stage cost filters and separates its data directory and port. These tests pin that: nothing else may differ,
and nothing in it can reach real money."""
from __future__ import annotations

import dataclasses
from pathlib import Path

from uqai.config import Config, load_config

FILE = Path(__file__).resolve().parents[1] / "config" / "uqai_active_paper.toml"

ALLOWED_DIFF = {
    "risk.min_net_rr": (1.5, 1.0),
    "risk.max_cost_to_reward": (0.35, 0.55),
    "runtime.data_dir": ("var", "var_active"),
    "runtime.api_port": (8787, 8797),
}


def _diff() -> dict[str, tuple]:
    base, exp = Config(), load_config(FILE)
    out = {}
    for sec in ("risk", "ind", "universe", "costs", "adaptive", "validation", "news", "live", "runtime", "cli_paper", "notify"):
        a, b = dataclasses.asdict(getattr(base, sec)), dataclasses.asdict(getattr(exp, sec))
        for k in a:
            if a[k] != b[k]:
                out[f"{sec}.{k}"] = (a[k], b[k])
    if base.strategies != exp.strategies:
        out["strategies"] = (base.strategies, exp.strategies)
    return out


def test_active_config_differs_from_defaults_in_exactly_the_four_pre_registered_keys():
    assert _diff() == ALLOWED_DIFF


def test_no_safety_limit_and_no_real_money_switch_is_changed():
    exp = load_config(FILE)
    base = Config()
    assert exp.risk.max_cost_to_risk == base.risk.max_cost_to_risk       # the Risk Engine's own cost/stop gate is untouched
    for k in ("risk_per_trade_pct", "risk_ordinary_cap_pct", "risk_hard_cap_pct", "max_open_risk_pct", "max_positions", "max_leverage",
              "daily_loss_limit_pct", "weekly_loss_limit_pct", "drawdown_review_pct", "drawdown_halt_pct", "max_data_age_s",
              "max_spread_pct", "max_slippage_pct", "extreme_vol_atr_pct", "min_order_notional_eur"):
        assert getattr(exp.risk, k) == getattr(base.risk, k), k
    assert exp.live.spot_enabled is False and exp.live.derivatives_enabled is False
    assert exp.runtime.starting_equity_paper == 300.0


def test_active_run_cannot_share_state_or_ports_with_the_main_bot():
    exp, base = load_config(FILE), Config()
    assert exp.runtime.data_dir != base.runtime.data_dir
    assert exp.runtime.api_port != base.runtime.api_port


def test_the_two_relaxed_filters_are_only_enforced_at_ranking_not_by_the_risk_engine():
    root = Path(__file__).resolve().parents[1] / "src" / "uqai"
    for name in ("min_net_rr", "max_cost_to_reward"):
        users = {str(p.relative_to(root)) for p in root.rglob("*.py")
                 if name in p.read_text(encoding="utf-8") and p.name != "config.py" and "backtest" not in p.parts}
        assert users == {"ranking.py"}, (name, users)


def test_file_declares_itself_pre_registered_paper_only():
    head = FILE.read_text(encoding="utf-8")[:1200]
    assert "ARGENT FICTIF UNIQUEMENT" in head and "FIGEES" in head
