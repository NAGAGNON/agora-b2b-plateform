"""The command line: offline behaviour only (no exchange, no network). Real-data research is exercised by hand and documented in the test report."""
from __future__ import annotations

import json
import multiprocessing
import os
import time
from pathlib import Path

import pytest

from uqai import cli
from uqai.config import Config, load_config
from uqai.ops.lock import AlreadyRunning, ProcessLock
from uqai.ops.templates import render_default_toml


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.delenv("UQAI_CONFIG", raising=False)
    monkeypatch.delenv("UQAI_VAULT_PASSPHRASE", raising=False)
    monkeypatch.chdir(tmp_path)
    assert cli.main(["init"]) == 0
    toml = (tmp_path / "config" / "uqai.toml").read_text().replace('data_dir = "var"', f'data_dir = "{tmp_path / "var"}"')
    (tmp_path / "config" / "uqai.toml").write_text(toml)
    return tmp_path


def run(*argv: str) -> int:
    return cli.main(list(argv))


def test_generated_config_round_trips_to_the_defaults(tmp_path):
    p = tmp_path / "c.toml"
    p.write_text(render_default_toml())
    loaded = load_config(p)
    d = Config()
    for sec in ("risk", "ind", "universe", "costs", "adaptive", "validation", "news", "live", "runtime"):
        assert getattr(loaded, sec) == getattr(d, sec), sec
    assert loaded.risk.fingerprint() == d.risk.fingerprint()
    assert loaded.live.spot_enabled is False and loaded.live.derivatives_enabled is False


def test_init_never_overwrites_without_force(home, capsys):
    cfgfile = home / "config" / "uqai.toml"
    cfgfile.write_text(cfgfile.read_text() + "\n# my note\n")
    assert run("init") == 0
    assert "# my note" in cfgfile.read_text()
    assert run("init", "--force") == 0
    assert "# my note" not in cfgfile.read_text()


def test_bad_config_is_a_clean_error_not_a_traceback(home, capsys):
    bad = home / "bad.toml"
    bad.write_text("[risk]\nrisk_per_trade_pct = 50\n")
    assert run("--config", str(bad), "status") == 2
    assert "configuration problem" in capsys.readouterr().err
    bad.write_text("[nonsense]\na = 1\n")
    assert run("--config", str(bad), "status") == 2


def test_pause_kill_status_and_audit(home, capsys):
    base = ["--config", str(home / "config" / "uqai.toml")]
    assert run(*base, "pause") == 0
    assert run(*base, "kill", "trigger", "--reason", "x") == 2                      # reason too short: refused
    assert run(*base, "kill", "trigger", "--reason", "test stop", "--policy", "cancel_entries") == 0
    capsys.readouterr()
    assert run(*base, "status") == 0
    text = capsys.readouterr().out
    assert "ACTIF - test stop" in text and "cancel_entries" in text and "Entrees suspendues : True" in text
    assert (home / "var" / "KILL").exists()
    from uqai.data.db import Database
    db = Database(home / "var" / "uqai.db")
    actions = [r["action"] for r in db.query("SELECT action FROM audit")]
    db.close()
    assert "control.pause" in actions and "kill.trigger" in actions


def test_kill_reset_needs_a_note_and_a_typed_confirmation(home, monkeypatch, capsys):
    base = ["--config", str(home / "config" / "uqai.toml")]
    run(*base, "kill", "trigger", "--reason", "test stop")
    assert run(*base, "kill", "reset", "--note", "ok") == 2                          # note too short
    monkeypatch.setattr("builtins.input", lambda *_: "yes")
    assert run(*base, "kill", "reset", "--note", "checked the account by hand") == 2  # not the word RESET
    assert (home / "var" / "KILL").exists()
    monkeypatch.setattr("builtins.input", lambda *_: "RESET")
    assert run(*base, "kill", "reset", "--note", "checked the account by hand") == 0
    assert not (home / "var" / "KILL").exists()


def test_live_arming_needs_the_config_switch_and_a_typed_phrase(home, capsys):
    base = ["--config", str(home / "config" / "uqai.toml")]
    assert run(*base, "live", "request") == 2                                        # spot_enabled = false
    cfgfile = home / "config" / "uqai.toml"
    cfgfile.write_text(cfgfile.read_text().replace("spot_enabled = false", "spot_enabled = true"))
    capsys.readouterr()
    assert run(*base, "live", "request") == 0
    phrase = [l for l in capsys.readouterr().out.splitlines() if "uqai live confirm" in l][0].split('"')[1]
    assert phrase.startswith("ACTIVER LE TRADING REEL LIVE_SPOT ")
    assert run(*base, "live", "confirm", "ACTIVER LE TRADING REEL LIVE_SPOT 000000") == 1   # wrong code
    capsys.readouterr()
    assert run(*base, "live", "status") == 0
    assert '"armed": false' in capsys.readouterr().out
    assert run(*base, "live", "confirm", phrase) == 0
    capsys.readouterr()
    run(*base, "live", "status")
    assert '"armed": true' in capsys.readouterr().out
    assert run(*base, "live", "revoke") == 0
    capsys.readouterr()
    run(*base, "live", "status")
    assert '"armed": false' in capsys.readouterr().out


def test_live_run_refuses_without_the_switch_and_never_prompts_for_secrets_as_arguments(home):
    base = ["--config", str(home / "config" / "uqai.toml")]
    assert run(*base, "run", "--mode", "live-spot") == 2                             # no tty / passphrase -> clean refusal
    parser = cli.build_parser()
    for sub in ("keys", "token", "run", "live"):
        for act in parser._subparsers._group_actions[0].choices[sub]._actions:
            assert "passphrase" not in " ".join(act.option_strings), "a secret must never be a command-line argument"


def test_backtest_job_protocol_and_validation(home, monkeypatch):
    base = ["--config", str(home / "config" / "uqai.toml")]
    assert run(*base, "backtest", "--name", "../evil") == 2
    assert run(*base, "backtest", "--name", "ok1", "--days", "5") == 2               # too short to warm the indicators up
    assert run(*base, "backtest", "--name", "ok2", "--symbols", "BTC/EUR; rm") == 2

    async def boom(*a, **k):
        raise RuntimeError("venue unreachable")
    monkeypatch.setattr(cli, "_research_inputs", boom)
    assert run(*base, "backtest", "--name", "failing", "--days", "30") == 1
    job = json.loads((home / "var" / "backtests" / "failing.json").read_text())
    assert job["status"] == "failed" and "venue unreachable" in job["error"]
    assert job["pid"] == os.getpid() and job["finished"] >= job["started"] and job["params"]["days"] == 30
    assert not list((home / "var" / "backtests").glob("*.tmp")), "the write must be atomic"


def test_backup_and_restore_round_trip(home, capsys):
    base = ["--config", str(home / "config" / "uqai.toml")]
    run(*base, "pause")
    dest = home / "b.db"
    assert run(*base, "backup", "--dest", str(dest)) == 0 and dest.exists()
    run(*base, "resume")
    assert run(*base, "restore", str(dest)) == 0
    assert list((home / "var").glob("uqai.before-restore-*.db")), "the current database must be kept before being replaced"
    capsys.readouterr()
    run(*base, "status")
    assert "Entrees suspendues : True" in capsys.readouterr().out                    # the restored state
    assert run(*base, "restore", str(home / "missing.db")) == 2


def test_restoring_a_backup_never_resurrects_a_live_authorisation(home, capsys):
    from uqai.config import LiveConfig
    from uqai.data.db import Database
    from uqai.security import LiveAuthorization
    from uqai.types import Mode
    base = ["--config", str(home / "config" / "uqai.toml")]
    run(*base, "pause")
    db = Database(home / "var" / "uqai.db")
    auth = LiveAuthorization(db, LiveConfig(spot_enabled=True))
    ok, _ = auth.confirm(auth.request(Mode.LIVE_SPOT))
    assert ok and auth.status()["armed"]
    db.close()
    dest = home / "armed.db"
    assert run(*base, "backup", "--dest", str(dest)) == 0                          # the backup contains an ARMED authorisation
    assert run(*base, "restore", str(dest)) == 0
    db = Database(home / "var" / "uqai.db")
    assert LiveAuthorization(db, LiveConfig(spot_enabled=True)).status()["armed"] is False
    assert "live.authorization.revoked" in [r["action"] for r in db.query("SELECT action FROM audit")]
    db.close()


def test_serve_refuses_remote_binding_and_missing_token(home):
    base = ["--config", str(home / "config" / "uqai.toml")]
    assert run(*base, "serve", "--host", "0.0.0.0") == 2
    assert run(*base, "serve") == 2                                                  # no token created yet


def test_token_is_shown_once_and_only_its_hash_is_stored(home, capsys):
    base = ["--config", str(home / "config" / "uqai.toml")]
    assert run(*base, "token") == 0
    tok = [l for l in capsys.readouterr().out.splitlines() if len(l) > 30][0].strip()
    stored = (home / "var" / "api_token.sha256").read_text()
    assert tok not in stored and len(stored.strip()) >= 32


# ------------------------------------------------------------------------------------------------------ process lock
def _hold(path: str, ready, release):
    with ProcessLock(path):
        ready.set()
        release.wait(20)


def test_lock_refuses_a_second_holder_and_frees_itself_when_the_owner_dies(tmp_path):
    path = tmp_path / "bot.lock"
    ctx = multiprocessing.get_context("fork")
    ready, release = ctx.Event(), ctx.Event()
    proc = ctx.Process(target=_hold, args=(str(path), ready, release))
    proc.start()
    try:
        assert ready.wait(10)
        with pytest.raises(AlreadyRunning) as e:
            ProcessLock(path).acquire()
        assert str(proc.pid) in str(e.value)
    finally:
        proc.kill()                                        # a crash, not a clean release
        proc.join()
    with ProcessLock(path):                                # no stale lock survives the crash
        pass
    lock = ProcessLock(path).acquire()
    lock.release()
    lock.release()                                         # idempotent


def test_health_exit_code_follows_the_heartbeat(home):
    from uqai.data.db import Database
    base = ["--config", str(home / "config" / "uqai.toml")]
    assert run(*base, "health") == 1                                           # never started
    for age_s, expected in ((5, 0), (60 * 10, 1)):
        db = Database(home / "var" / "uqai.db")
        db.kv_set("runtime.heartbeat", {"ts": cli.now_ms() - age_s * 1000, "cycles": 3, "mode": "PAPER"})
        db.close()
        assert run(*base, "health") == expected


def test_shadow_command_reads_only_and_reports_plainly(home, capsys):
    base = ["--config", str(home / "config" / "uqai.toml")]
    assert run(*base, "shadow") == 0
    text = capsys.readouterr().out
    assert "Idees enregistrees : 0" in text and "Aucun reglage" in text
    from uqai.data.db import Database
    db = Database(home / "var" / "uqai.db")
    assert db.one("SELECT COUNT(*) AS n FROM shadow_outcomes")["n"] == 0          # reading creates nothing
    db.close()
