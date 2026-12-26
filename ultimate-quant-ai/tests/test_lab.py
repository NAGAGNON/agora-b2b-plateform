"""Laboratoire (papier) : assouplit seulement les freins de FREQUENCE de la decision ; aucune limite du Risk Engine ne change ; refuse avec le reel."""
from __future__ import annotations

import dataclasses

import pytest

from uqai.config import Config, ConfigError, LabConfig, RiskLimits, load_config
from uqai.decision import DecisionEngine
from uqai.allocator import StrategyAllocator


def _toml(tmp_path, body: str):
    p = tmp_path / "c.toml"
    p.write_text(body)
    return p


def test_lab_is_off_by_default_and_parsed_from_the_file(tmp_path):
    assert Config().lab.enabled is False
    cfg = load_config(_toml(tmp_path, "[lab]\nenabled = true\nmin_score = 40\n"))
    assert cfg.lab.enabled and cfg.lab.min_score == 40.0


def test_lab_refuses_real_trading_and_bad_values(tmp_path):
    for live in ("spot_enabled", "derivatives_enabled"):
        with pytest.raises(ConfigError, match="PAPER only"):
            load_config(_toml(tmp_path, f"[lab]\nenabled = true\n[live]\n{live} = true\n"))
    with pytest.raises(ConfigError):
        load_config(_toml(tmp_path, "[lab]\nenabled = true\nmin_score = 150\n"))
    with pytest.raises(ConfigError):
        load_config(_toml(tmp_path, "[lab]\nenabled = true\nmax_entries_per_symbol_day = 0\n"))


def test_lab_never_touches_a_risk_limit_or_the_stale_data_protection():
    names = {f.name for f in dataclasses.fields(LabConfig)}
    assert names == {"enabled", "min_score", "cooldown_after_loss_s", "cooldown_after_win_s", "max_entries_per_symbol_day", "skip_expectancy_gate"}
    assert not [n for n in names if "risk" in n or "loss_limit" in n or "drawdown" in n or "stale" in n or "position" in n]
    lim = RiskLimits()
    assert Config().risk.fingerprint() == lim.fingerprint()


def test_decision_engine_takes_the_lab_brakes_only_when_enabled():
    cfg = Config()
    alloc = StrategyAllocator({}, cfg.validation)
    off = DecisionEngine(cfg.risk, cfg.validation, alloc, {}, lab=cfg.lab)
    assert off.lab is None and off.cd_loss == 3600.0 and off.max_entries_day == 3
    on = DecisionEngine(cfg.risk, cfg.validation, alloc, {}, lab=dataclasses.replace(cfg.lab, enabled=True))
    assert on.lab is not None and on.cd_loss == 120.0 and on.cd_win == 60.0 and on.max_entries_day == 30


# ---------------------------------------------------------------- behaviour (same fixtures as the decision tests)
from tests.test_decision import ctx, engine, opp  # noqa: E402
from tests.helpers import NOW  # noqa: E402
from uqai.types import Action, AdaptiveMode, Mode  # noqa: E402


def _lab_engine(**kw):
    eng, alloc = engine(lab=dataclasses.replace(LabConfig(), enabled=True, **kw))
    return eng, alloc


def test_lab_lets_through_a_modest_score_the_normal_mode_refuses():
    plain, alloc = engine()
    o = opp(alloc=alloc)
    o.score = 50.0
    assert plain.decide("BTC/EUR", [o], None, ctx(am=AdaptiveMode.NORMAL)).action is Action.NO_TRADE
    lab, alloc2 = _lab_engine()
    o2 = opp(alloc=alloc2)
    o2.score = 50.0
    d = lab.decide("BTC/EUR", [o2], None, ctx(am=AdaptiveMode.NORMAL))
    assert d.action is Action.LONG and d.meta.get("lab") is True


def test_lab_shortens_cooldowns_and_raises_the_daily_cap():
    lab, alloc = _lab_engine()
    o = opp(alloc=alloc)
    lab.register_exit("BTC/EUR", NOW - 10 * 60_000, 1, -1.0)                 # a loss 10 min ago: the normal bot waits an hour, the lab 2 minutes
    assert lab.decide("BTC/EUR", [o], None, ctx()).action is Action.LONG
    lab.register_exit("BTC/EUR", NOW - 30_000, 1, -1.0)                      # 30 s ago: still blocked
    assert any("cooldown" in r for r in lab.decide("BTC/EUR", [o], None, ctx()).rejects)
    lab.last_exit.clear()
    for _ in range(5):
        lab.register_entry("BTC/EUR", NOW)
    assert lab.decide("BTC/EUR", [o], None, ctx()).action is Action.LONG      # 5 entries today: the normal cap is 3


def test_lab_never_helps_in_live_modes_and_defensive_still_blocks():
    lab, alloc = _lab_engine()
    o = opp(alloc=alloc)
    live = lab.decide("BTC/EUR", [o], None, ctx(mode=Mode.LIVE_SPOT))
    assert live.action is Action.NO_TRADE and not live.meta.get("lab")       # real money: unproven strategies are refused, whatever the lab says
    d = lab.decide("BTC/EUR", [o], None, ctx(am=AdaptiveMode.DEFENSIVE))
    assert d.action is Action.NO_TRADE and any("DEFENSIVE" in r for r in d.rejects)
