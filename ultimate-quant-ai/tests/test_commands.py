"""Operator commands: lifting a risk HALT, declaring deposits/withdrawals. They act inside the running bot, sent from another process."""
from __future__ import annotations

import json
import math

import pytest

from tests.test_runtime import bot, data  # noqa: F401 - fixtures
from uqai import cli
from uqai.data.db import Database
from uqai.ops import commands


def audit_actions(db):
    return [r["action"] for r in db.query("SELECT action FROM audit")]


def test_enqueue_validates_and_audits():
    db = Database(":memory:")
    with pytest.raises(commands.BadCommand):
        commands.enqueue(db, "format_disk", "cli", "a valid note")
    with pytest.raises(commands.BadCommand):
        commands.enqueue(db, "reset_halt", "cli", "no")                                   # note too short
    for bad in (0, math.nan, math.inf, True, "100", 10 ** 9, None):
        with pytest.raises(commands.BadCommand):
            commands.enqueue(db, "cash_flow", "cli", "a valid note", amount=bad)
    assert commands.pending(db) == []
    k = commands.enqueue(db, "cash_flow", "cli", "deposit by bank transfer", amount=-25.0)
    assert [x[0] for x in commands.pending(db)] == [k] and commands.pending(db)[0][1]["amount"] == -25.0
    assert "command.queued.cash_flow" in audit_actions(db)
    commands.discard(db, k)
    assert commands.pending(db) == []
    db.close()


async def force_drawdown_halt(bot):
    """Pretend the account once held 1000 (peak) so the current 300 is a 70 % drawdown, then let the real cycle latch it."""
    bot.stack.portfolio.track["peak"] = 1000.0
    await bot.tick(1)
    assert bot.stack.risk.latch and bot.stack.risk.latch["kind"] == "drawdown"


async def test_reset_without_rebase_relatches_because_the_drawdown_is_still_there(bot):
    await force_drawdown_halt(bot)
    commands.enqueue(bot.db, "reset_halt", "tester", "reviewed the account by hand")
    await bot.tick(1)
    assert not commands.pending(bot.db), "a command is applied exactly once"
    assert "risk_halt_reset" in audit_actions(bot.db)
    assert bot.stack.risk.latch and bot.stack.risk.latch["kind"] == "drawdown", "the drawdown is unchanged: the latch must come straight back"


async def test_reset_with_rebase_clears_the_halt_and_resets_the_high_water_mark(bot):
    await force_drawdown_halt(bot)
    commands.enqueue(bot.db, "reset_halt", "tester", "reviewed the account by hand", rebase_peak=True)
    await bot.tick(1)
    assert bot.stack.risk.latch is None
    assert bot.stack.portfolio.track["peak"] == pytest.approx(bot.stack.portfolio.equity, rel=1e-6)
    acts = audit_actions(bot.db)
    assert "risk_halt_reset" in acts and "peak_rebased" in acts
    assert any("reset the risk HALT" in a["msg"] for a in bot.rt.alerts) and bot.rt.health.consecutive_errors == 0
    await bot.tick(2)
    assert bot.stack.risk.latch is None, "stays clear once the baseline is honest"


async def test_declared_deposit_moves_the_baselines_so_it_is_neither_profit_nor_loss(bot):
    await bot.tick(1)
    before = dict(bot.stack.portfolio.track)
    commands.enqueue(bot.db, "cash_flow", "tester", "deposit from my bank", amount=100.0)
    await bot.tick(1)
    after = bot.stack.portfolio.track
    for k in ("day_start", "week_start", "peak"):
        assert after[k] == pytest.approx(before[k] + 100.0), k
    assert "cash_flow_declared" in audit_actions(bot.db)


async def test_a_failing_command_is_reported_discarded_and_never_stops_the_loop(bot):
    bot.db.kv_set(commands.PREFIX + "0000000000001.dead", {"op": "format_disk", "actor": "x", "note": "whatever"})
    bot.db.kv_set(commands.PREFIX + "0000000000002.beef", {"op": "cash_flow", "actor": "x", "note": "no amount here"})
    r = await bot.tick(1)
    assert r["decisions"] and not commands.pending(bot.db)
    errors = [a["msg"] for a in bot.rt.alerts if a["level"] == "error"]
    assert len(errors) == 2 and any("unknown operator command" in e for e in errors)
    assert "command.failed" in audit_actions(bot.db) and bot.rt.health.consecutive_errors == 0


# ------------------------------------------------------------------------------------------------ the command line
@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.delenv("UQAI_CONFIG", raising=False)
    monkeypatch.chdir(tmp_path)
    assert cli.main(["init"]) == 0
    f = tmp_path / "config" / "uqai.toml"
    f.write_text(f.read_text().replace('data_dir = "var"', f'data_dir = "{tmp_path / "var"}"'))
    return ["--config", str(f)], tmp_path


def queued(root):
    db = Database(root / "var" / "uqai.db")
    try:
        return commands.pending(db)
    finally:
        db.close()


def test_cli_halt_reset_needs_a_note_and_a_typed_confirmation(home, monkeypatch):
    base, root = home
    assert cli.main([*base, "halt-reset", "--note", "ok"]) == 2
    monkeypatch.setattr("builtins.input", lambda *_: "yes")
    assert cli.main([*base, "halt-reset", "--note", "I checked the account"]) == 2
    assert queued(root) == []
    monkeypatch.setattr("builtins.input", lambda *_: "RESET")
    assert cli.main([*base, "halt-reset", "--note", "I checked the account", "--rebase-peak"]) == 0
    (key, cmd), = queued(root)
    assert cmd["op"] == "reset_halt" and cmd["rebase_peak"] is True and cmd["actor"] == "cli"


def test_cli_cashflow_accepts_a_negative_amount_and_refuses_nonsense(home, monkeypatch):
    base, root = home
    monkeypatch.setattr("builtins.input", lambda *_: "OUI")
    assert cli.main([*base, "cashflow", "abc", "--note", "deposit by bank"]) == 2
    assert cli.main([*base, "cashflow", "0", "--note", "deposit by bank"]) == 2
    assert cli.main([*base, "cashflow", "-50", "--note", "withdrawal to my bank"]) == 0
    (key, cmd), = queued(root)
    assert cmd["op"] == "cash_flow" and cmd["amount"] == -50.0
    monkeypatch.setattr("builtins.input", lambda *_: "non")
    assert cli.main([*base, "cashflow", "10", "--note", "deposit by bank"]) == 2
    assert len(queued(root)) == 1
