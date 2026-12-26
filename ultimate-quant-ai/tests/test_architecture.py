"""Structural guarantees, checked on the source itself (not on behaviour): the rules that keep the Risk Engine, the secrets and the kill switch out of
reach of strategies, models and the learning code. A violation fails the build, so these cannot erode silently.
"""
from __future__ import annotations

import ast
import dataclasses
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src" / "uqai"


def imports_of(path: Path) -> set[str]:
    """Every `uqai.*` module a file imports (absolute dotted names), whatever the import style."""
    tree = ast.parse(path.read_text(encoding="utf-8"))
    pkg = list(path.relative_to(ROOT / "src").with_suffix("").parts[:-1])
    found: set[str] = set()
    for n in ast.walk(tree):
        if isinstance(n, ast.ImportFrom):
            base = ".".join(pkg[: len(pkg) - (n.level - 1)] + ([n.module] if n.module else [])) if n.level else (n.module or "")
            found.add(base)
            found.update(f"{base}.{a.name}" for a in n.names)
        elif isinstance(n, ast.Import):
            found.update(a.name for a in n.names)
    return {m for m in found if m == "uqai" or m.startswith("uqai.")}


def top(module: str) -> str:
    parts = module.split(".")
    return parts[1] if len(parts) > 1 else ""


def package_deps(package: str) -> dict[str, set[str]]:
    """{top-level uqai component imported: {files importing it}} for every file under src/uqai/<package> (or the single module <package>.py)."""
    files = list((SRC / package).rglob("*.py")) if (SRC / package).is_dir() else [SRC / f"{package}.py"]
    deps: dict[str, set[str]] = {}
    for f in files:
        for m in imports_of(f):
            deps.setdefault(top(m), set()).add(f.name)
    deps.pop(package, None)
    deps.pop("", None)
    return deps


def assert_only(package: str, allowed: set[str]) -> None:
    extra = {k: sorted(v) for k, v in package_deps(package).items() if k not in allowed}
    assert not extra, f"uqai.{package} may only depend on {sorted(allowed)}, but also imports {extra}"


def assert_none_of(package: str, forbidden: set[str]) -> None:
    hit = {k: sorted(v) for k, v in package_deps(package).items() if k in forbidden}
    assert not hit, f"uqai.{package} must not import {sorted(forbidden)}, but imports {hit}"


# --------------------------------------------------------------------------------------------------- the Risk Engine is independent
def test_risk_engine_depends_only_on_plain_data_and_money_math():
    assert_only("risk", {"config", "costs", "data", "derivs_math", "types"})


@pytest.mark.parametrize("package", ["strategies", "ml", "learning", "brains", "ranking", "decision", "allocator", "adaptive", "outcomes", "shadow"])
def test_nothing_that_thinks_can_reach_the_kill_switch_secrets_exchanges_or_execution(package):
    files = list((SRC / package).rglob("*.py")) if (SRC / package).is_dir() else [SRC / f"{package}.py"]
    forbidden = ("uqai.risk.killswitch", "uqai.security", "uqai.ops", "uqai.exchanges", "uqai.execution", "uqai.api")
    bad = [(f.name, m) for f in files for m in imports_of(f) if m.startswith(forbidden)]
    assert not bad, f"uqai.{package} reaches something it must never touch: {bad}"


# --------------------------------------------------------------------------------------------------- strategies only read market snapshots
def test_strategies_only_read_analysis_and_snapshots():
    assert_only("strategies", {"analysis", "snapshot", "types", "timeframes", "config"})


def test_models_and_learning_cannot_touch_exchanges_secrets_or_execution():
    assert_none_of("ml", {"exchanges", "execution", "security", "risk", "ops", "api"})
    assert_none_of("learning", {"exchanges", "execution", "security", "risk", "ops", "api"})


def test_analysis_is_pure():
    assert_only("analysis", {"config", "timeframes", "types"})


# --------------------------------------------------------------------------------------------------- secrets and exchange access
def test_only_the_composition_layer_and_the_cli_read_secrets():
    users = set()
    for f in SRC.rglob("*.py"):
        if any(m.startswith("uqai.security") for m in imports_of(f)):
            users.add(str(f.relative_to(SRC)))
    assert users == {"api/app.py", "cli.py", "ops/factory.py"}, f"unexpected importers of uqai.security: {users}"


def test_the_supervision_api_never_imports_exchange_strategy_or_execution_code():
    """The API process holds no exchange key and cannot place an order: it reads the shared database and writes control flags only."""
    assert_only("api", {"config", "data", "notify", "ops", "risk", "security", "types"})
    notify_imports = {m for f in (SRC / "api").rglob("*.py") for m in imports_of(f) if m.startswith("uqai.notify")}
    allowed_notify = ("uqai.notify.categories", "uqai.notify.paths", "uqai.notify.safety", "uqai.notify.store")
    assert all(m == "uqai.notify" or m.startswith(allowed_notify) for m in notify_imports), f"the API may only use notify categories/paths/safety/store, found {notify_imports}"
    assert not any("telegram" in m or "worker" in m or "collect" in m for m in notify_imports), "the dashboard must never reach the Telegram channel or the worker"
    api_ops = {m for f in (SRC / "api").rglob("*.py") for m in imports_of(f) if m.startswith("uqai.ops")}
    assert all(m == "uqai.ops" or m.startswith("uqai.ops.paths") for m in api_ops), f"the API may only use ops.paths, found {api_ops}"
    risk_imports = {m for f in (SRC / "api").rglob("*.py") for m in imports_of(f) if m.startswith("uqai.risk")}
    assert all(m == "uqai.risk" or m.startswith("uqai.risk.killswitch") for m in risk_imports), f"the API may only use the kill switch, found {risk_imports}"


def test_only_the_cli_and_ops_import_exchange_adapters():
    allowed = {"exchanges", "ops", "cli", "execution", "cycle", "backtest"}
    offenders = {}
    for f in SRC.rglob("*.py"):
        rel = f.relative_to(SRC)
        owner = rel.parts[0] if len(rel.parts) > 1 else rel.stem
        if owner in allowed:
            continue
        hit = {m for m in imports_of(f) if m.startswith("uqai.exchanges.kraken") or m.startswith("uqai.exchanges.public_venues")}
        if hit:
            offenders[str(rel)] = sorted(hit)
    assert not offenders, f"concrete exchange adapters imported outside the composition layer: {offenders}"


# --------------------------------------------------------------------------------------------------- limits cannot be edited at run time
def test_risk_limits_are_frozen_and_fingerprinted():
    from uqai.config import RiskLimits
    lim = RiskLimits()
    with pytest.raises(dataclasses.FrozenInstanceError):
        lim.max_leverage = 5.0                                  # type: ignore[misc]
    changed = dataclasses.replace(lim, max_leverage=2.0)
    assert changed.fingerprint() != lim.fingerprint(), "any change of a limit must be visible in the fingerprint shown on the dashboard"


def test_no_source_file_writes_to_risk_limits_outside_configuration_loading():
    offenders = []
    for f in SRC.rglob("*.py"):
        if f.name in ("config.py",):
            continue
        tree = ast.parse(f.read_text(encoding="utf-8"))
        for n in ast.walk(tree):
            if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr == "replace":
                if any(isinstance(a, ast.Attribute) and a.attr == "risk" for a in n.args[:1]):
                    offenders.append(f"{f.relative_to(SRC)}:{n.lineno}")
            if isinstance(n, ast.Assign):
                for t in n.targets:
                    if isinstance(t, ast.Attribute) and isinstance(t.value, ast.Attribute) and t.value.attr == "risk" and not (isinstance(t.value.value, ast.Name) and t.value.value.id == "self"):
                        offenders.append(f"{f.relative_to(SRC)}:{n.lineno}")
    assert not offenders, f"something rewrites risk limits at run time: {offenders}"


# --------------------------------------------------------------------------------------------------- repository hygiene
def test_no_typescript_files_in_the_bot_directory():
    """The surrounding repository type-checks every *.ts file: the dashboard's JavaScript must stay inline in its HTML."""
    skip = {".venv", "node_modules", "var", "__pycache__", ".pytest_cache"}
    ts = [p for p in ROOT.rglob("*") if p.suffix in (".ts", ".tsx") and not (set(p.relative_to(ROOT).parts) & skip)]
    assert not ts, ts


def test_no_secret_shaped_literals_in_the_source():
    import re
    pat = re.compile(r"""(?i)(api[_-]?(key|secret)|token|passw(or)?d|private[_-]?key)\s*[:=]\s*["'][A-Za-z0-9+/=_\-]{24,}["']""")
    hits = [f"{f.relative_to(ROOT)}:{i}" for f in list(SRC.rglob("*.py")) + list(SRC.rglob("*.html")) for i, line in enumerate(f.read_text(encoding="utf-8").splitlines(), 1) if pat.search(line)]
    assert not hits, f"possible hard-coded secret: {hits}"


def test_the_forward_test_depends_only_on_the_study_code():
    assert_only("forward", {"backtest"})
    assert_none_of("forward", {"exchanges", "execution", "security", "risk", "ops", "api", "cycle"})


# --------------------------------------------------------------------------------------------------- the Kraken CLI paper venue stays a simulation
CLI_FILES = ("exchanges/cli_runner.py", "exchanges/kraken_cli_paper.py")


def test_the_cli_paper_venue_has_no_way_to_a_real_account():
    """No vault/secrets, no live Kraken adapter, no public-venue clients: the only thing it can run is the allowlisted paper commands of the pinned CLI."""
    for rel in CLI_FILES:
        imps = imports_of(SRC / rel)
        bad = {m for m in imps if top(m) in {"security", "ops", "api", "cli", "cycle", "execution", "learning", "ml", "strategies"}
               or m.startswith(("uqai.exchanges.kraken.", "uqai.exchanges.public_venues", "uqai.exchanges.kraken_ws"))}
        assert not bad, f"{rel} imports {sorted(bad)}"
        assert {top(m) for m in imps} <= {"exchanges", "config", "risk", "types"}, f"{rel}: {sorted(imps)}"
    assert {m for m in imports_of(SRC / "exchanges/kraken_cli_paper.py") if top(m) == "risk"} <= {"uqai.risk", "uqai.risk.ghost_stop"}


def test_only_the_composition_layer_builds_the_cli_paper_venue():
    users = set()
    for f in SRC.rglob("*.py"):
        if f.relative_to(SRC).as_posix() in CLI_FILES:
            continue
        if any(m.startswith(("uqai.exchanges.cli_runner", "uqai.exchanges.kraken_cli_paper")) for m in imports_of(f)):
            users.add(f.relative_to(SRC).as_posix())
    assert users == {"ops/factory.py"}, users


def test_only_the_runner_can_start_a_process_and_only_through_the_allowlist():
    spawners = {f.relative_to(SRC).as_posix() for f in SRC.rglob("*.py") if "create_subprocess" in f.read_text(encoding="utf-8") or "subprocess." in f.read_text(encoding="utf-8")}
    assert "exchanges/kraken_cli_paper.py" not in spawners and "risk/ghost_stop.py" not in spawners
    text = (SRC / "exchanges/cli_runner.py").read_text(encoding="utf-8")
    assert text.count("create_subprocess_exec") == 1 and "shell=True" not in text and "os.system" not in text


def test_the_ghost_stop_rules_are_pure():
    assert {top(m) for m in imports_of(SRC / "risk/ghost_stop.py")} <= {"types"}


def test_the_frozen_forward_test_does_not_know_the_cli_venue():
    for f in (SRC / "forward").rglob("*.py"):
        assert not any("cli_runner" in m or "kraken_cli_paper" in m or "ghost_stop" in m for m in imports_of(f)), f
    assert not any(k in {"exchanges", "risk", "ops"} for k in package_deps("forward"))


# --------------------------------------------------------------------------------------------------- notifications : un processus separe, sans moteur, sans coffre, sans exchange
def test_the_notification_system_cannot_reach_the_engine_the_risk_engine_exchanges_or_the_vault():
    assert_only("notify", {"config", "ops", "notify"})
    ops = {m for f in (SRC / "notify").rglob("*.py") for m in imports_of(f) if m.startswith("uqai.ops")}
    assert all(m == "uqai.ops" or m.startswith("uqai.ops.paths") for m in ops), f"notify may only use ops.paths, found {ops}"


def test_only_the_notifier_side_touches_the_telegram_token():
    users = {str(f.relative_to(SRC)) for f in SRC.rglob("*.py") if any(m.startswith("uqai.notify.telegram") for m in imports_of(f))}
    assert users <= {"cli.py", "notify/worker.py"}, users
    token_files = {str(f.relative_to(SRC)) for f in SRC.rglob("*.py") if "telegram.token" in f.read_text() or "TOKEN_ENV" in f.read_text()}
    assert token_files <= {"notify/paths.py", "notify/telegram.py", "cli.py"}, token_files
