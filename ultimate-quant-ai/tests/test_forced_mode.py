"""`[adaptive] forced_mode = "high_opportunity"` pins the HIGH_OPPORTUNITY mode in PAPER only.
It never overrides DEFENSIVE, never touches a risk limit, and cannot be combined with real orders."""
from __future__ import annotations

import pytest

from tests.test_decision import H, adaptive, inp
from uqai.config import ConfigError, load_config
from uqai.types import AdaptiveMode


def test_forced_mode_is_off_by_default():
    a = adaptive()
    assert a.cfg.forced_mode == ""
    assert a.update(inp(2 * H, n_high_quality=0)).mode is AdaptiveMode.CONSERVATIVE


def test_forced_mode_pins_high_opportunity_at_once_and_says_why():
    a = adaptive(forced_mode="high_opportunity")
    d = a.update(inp(1000, n_high_quality=0))                         # no dwell wait, even though nothing measured justifies it
    assert d.mode is AdaptiveMode.HIGH_OPPORTUNITY and d.changed
    assert "impose par la configuration" in d.reasons[0] and "CONSERVATIVE" in d.reasons[0]      # the measured verdict stays visible in the journal


def test_forced_mode_never_exceeds_the_risk_caps_or_lowers_the_bar_below_normal():
    a = adaptive(forced_mode="high_opportunity")
    p = a.update(inp(1000)).policy
    normal = a.policy(AdaptiveMode.NORMAL)
    assert p.risk_scale <= 1.0 and p.risk_scale == normal.risk_scale
    assert p.min_score >= normal.min_score
    assert p.max_positions == a.limits.max_positions                   # the hard cap of the risk limits, never more
    assert p.allow_new_entries


@pytest.mark.parametrize("kw", [dict(drawdown_pct=5.5), dict(daily_loss_frac=0.7), dict(consecutive_losses=4), dict(vol_pctile=0.99),
                                dict(exceptional_share=0.4), dict(data_quality=0.3), dict(risk_halt=True)])
def test_protection_always_beats_a_forced_mode(kw):
    a = adaptive(forced_mode="high_opportunity")
    a.update(inp(1000))
    d = a.update(inp(2000, **kw))
    assert d.mode is AdaptiveMode.DEFENSIVE and not d.policy.allow_new_entries and d.policy.risk_scale == 0.0 and d.policy.max_positions == 0


def test_leaving_defensive_still_needs_dwell_and_real_calm_then_the_forced_mode_returns():
    a = adaptive(forced_mode="high_opportunity")
    a.update(inp(1000))
    a.update(inp(10 * H, drawdown_pct=6.0))
    assert a.mode is AdaptiveMode.DEFENSIVE
    assert a.update(inp(10 * H + 10 * 60_000)).mode is AdaptiveMode.DEFENSIVE                  # dwell not elapsed
    assert a.update(inp(12 * H, drawdown_pct=4.5)).mode is AdaptiveMode.DEFENSIVE              # not clearly calm
    assert a.update(inp(13 * H, drawdown_pct=3.0)).mode is AdaptiveMode.HIGH_OPPORTUNITY


def _toml(tmp_path, body: str):
    p = tmp_path / "c.toml"
    p.write_text(body, encoding="utf-8")
    return p


def test_config_accepts_the_forced_mode_in_paper(tmp_path):
    cfg = load_config(_toml(tmp_path, '[adaptive]\nforced_mode = "high_opportunity"\n'))
    assert cfg.adaptive.forced_mode == "high_opportunity" and cfg.live.spot_enabled is False


def test_config_rejects_unknown_values_and_any_combination_with_real_orders(tmp_path):
    with pytest.raises(ConfigError, match="forced_mode"):
        load_config(_toml(tmp_path, '[adaptive]\nforced_mode = "normal"\n'))
    with pytest.raises(ConfigError, match="PAPER only"):
        load_config(_toml(tmp_path, '[adaptive]\nforced_mode = "high_opportunity"\n[live]\nspot_enabled = true\n'))
    with pytest.raises(ConfigError, match="PAPER only"):
        load_config(_toml(tmp_path, '[adaptive]\nforced_mode = "high_opportunity"\n[live]\nderivatives_enabled = true\n'))


def test_disabling_the_volatility_trigger_is_paper_only(tmp_path):
    cfg = load_config(_toml(tmp_path, "[adaptive]\nvol_extreme_pctile = 1.01\n"))
    assert cfg.adaptive.vol_extreme_pctile == 1.01                                   # paper: allowed, explicit, journaled as a config value
    for live in ("spot_enabled", "derivatives_enabled"):
        with pytest.raises(ConfigError, match="PAPER only"):
            load_config(_toml(tmp_path, f"[adaptive]\nvol_extreme_pctile = 1.01\n[live]\n{live} = true\n"))
    assert load_config(_toml(tmp_path, "[adaptive]\nvol_extreme_pctile = 0.9\n[live]\nspot_enabled = true\n")).adaptive.vol_extreme_pctile == 0.9
