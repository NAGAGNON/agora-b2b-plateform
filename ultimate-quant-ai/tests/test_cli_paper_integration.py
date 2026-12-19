"""The Kraken CLI paper venue inside the real Execution Engine, the factory and the runtime (fake CLI binary, no network, no key).

What is proven here: the engine's invariant (every position has a protective stop on the venue) is KEPT UNCHANGED and satisfied by an EMULATED stop; the
stop is watched without any signal; a restart keeps it; the factory refuses any live mode with this venue before anything is opened.
"""
from __future__ import annotations

import dataclasses as dc

import pytest

from tests.conftest import BTC
from tests.test_execution import enter, rig
from tests.test_factory import StubPublic, cfg_in, make_vault, stubs  # noqa: F401  (stubs: autouse fixture)
from tests.test_kraken_cli_paper import T0, Env, started
from uqai.exchanges.kraken_cli_paper import KrakenCliPaperAdapter
from uqai.ops import factory
from uqai.ops.factory import StartupRefused, build_runtime
from uqai.risk import ghost_stop as gs
from uqai.types import Mode, OrderType


@pytest.fixture
def env(tmp_path) -> Env:
    e = Env(tmp_path / "cli")
    e.market("BTCEUR", 44_990.0, 45_010.0)
    e.market("ETHEUR", 2_999.0, 3_001.0)
    return e


def cli_cfg(tmp_path, env: Env, **runtime):
    base = cfg_in(tmp_path / "data")
    return dc.replace(base, runtime=dc.replace(base.runtime, paper_venue="kraken-cli", **runtime), cli_paper=env.cfg)


# ====================================================================== 4. the factory refuses every live mode with this venue, before anything is opened
@pytest.mark.parametrize("mode", [Mode.LIVE_SPOT, Mode.LIVE_DERIVATIVES, Mode.BACKTEST])
async def test_factory_refuses_live_modes_with_the_cli_paper_venue_and_starts_no_process(tmp_path, env, mode, monkeypatch):
    import asyncio

    async def boom(*a, **k):
        raise AssertionError("a subprocess was started")

    monkeypatch.setattr(asyncio, "create_subprocess_exec", boom)
    cfg = cli_cfg(tmp_path, env)
    cfg = dc.replace(cfg, live=dc.replace(cfg.live, spot_enabled=True, derivatives_enabled=True))
    make_vault(tmp_path / "data")
    with pytest.raises(StartupRefused):
        await build_runtime(cfg, mode, passphrase="correct horse battery")
    assert env.calls() == [] and factory.KrakenAdapter.made == []                    # no live adapter was ever built, the vault was never opened for it


async def test_the_refusal_message_names_the_reason(tmp_path, env):
    with pytest.raises(StartupRefused, match="SIMULATION venue"):
        await build_runtime(cli_cfg(tmp_path, env), Mode.LIVE_SPOT, passphrase="x")


async def test_paper_with_the_cli_venue_assembles_and_exposes_an_honest_status(tmp_path, env):
    rt = await build_runtime(cli_cfg(tmp_path, env), Mode.PAPER, symbols=["BTC/EUR"], scan=False)
    try:
        assert isinstance(rt.paper, KrakenCliPaperAdapter) and rt.adapter is None
        st = rt.status()["paper_venue"]
        assert st["venue"] == "kraken-cli-paper" and st["simulated"] is True
        assert st["protection"]["kind"] == "EMULATED" and st["protection"]["guaranteed"] is False
    finally:
        await rt.stop("test")


async def test_a_wrong_pin_or_a_key_in_the_environment_refuses_the_start(tmp_path, env, monkeypatch):
    bad = dc.replace(env.cfg, binary_sha256="0" * 64)
    cfg = dc.replace(cli_cfg(tmp_path, env), cli_paper=bad)
    with pytest.raises(StartupRefused, match="refused to start"):
        await build_runtime(cfg, Mode.PAPER, symbols=["BTC/EUR"], scan=False)
    monkeypatch.setenv("KRAKEN_API_KEY", "x")
    with pytest.raises(StartupRefused, match="credential"):
        await build_runtime(cli_cfg(tmp_path, env), Mode.PAPER, symbols=["BTC/EUR"], scan=False)
    assert env.calls() == []


def test_the_internal_venue_stays_the_default_and_the_config_validates():
    from uqai.config import Config
    assert Config().runtime.paper_venue == "internal"
    with pytest.raises(Exception, match="paper_venue"):
        dc.replace(Config().runtime, paper_venue="live").validate()


# ====================================================================== the unchanged engine invariant, satisfied by an emulated stop
async def test_the_engine_places_the_mandatory_stop_which_the_venue_holds_as_emulated(tmp_path, env):
    ad = await started(env)
    r = rig(tmp_path, ex=ad)
    res, v, it = await enter(r)
    assert res.ok, res
    await r.eng.reconcile()
    pos = r.pf.positions["BTC/EUR"]
    assert pos.qty > 0
    stops = [o for o in await ad.open_orders() if o.type is OrderType.STOP_LOSS]
    assert len(stops) == 1 and stops[0].exchange_id.startswith("G-") and stops[0].tif == "EMULATED"
    assert stops[0].stop_price == pytest.approx(44_100.0) and stops[0].qty == pytest.approx(pos.qty)
    assert not [c for c in env.calls() if "stop" in c.lower()]                                 # the CLI was never asked for a stop
    await ad.aclose()


async def test_a_breach_is_exited_without_any_signal_and_the_engine_ledger_converges(tmp_path, env):
    ad = await started(env)
    r = rig(tmp_path, ex=ad)
    res, v, it = await enter(r)
    assert res.ok
    await r.eng.reconcile()
    qty = r.pf.positions["BTC/EUR"].qty
    env.market("BTCEUR", 44_050.0, 44_070.0)
    ad.set_time(T0 + 120_000)
    ad.set_quote("BTC/EUR", 44_050.0, 44_070.0, ts=T0 + 120_000)
    alerts = await ad.monitor(T0 + 120_000)                                                    # what the runtime does every cycle, signal or not
    assert any("EMULATED stop executed" in a for a in alerts)
    await r.eng.reconcile()
    assert "BTC/EUR" not in r.pf.positions
    sells = [t for t in ad.fills if t.side.value == "sell"]
    assert len(sells) == 1 and sells[0].qty == pytest.approx(qty)
    assert [e["kind"] for e in ad.store.rows("events")].count("STOP_EXECUTED") == 1
    await ad.aclose()


async def test_when_the_market_falls_through_the_stop_before_it_can_be_armed_the_engine_flattens_instead_of_leaving_the_position_bare(tmp_path, env):
    ad = await started(env)
    r = rig(tmp_path, ex=ad)
    await r.eng.reconcile()
    orig = ad.place_order

    async def wrapped(order, inst, validate_only=False):
        res = await orig(order, inst, validate_only)
        if order.purpose == "entry" and not validate_only:
            ad.quotes["BTC/EUR"] = (44_000.0, 44_020.0, ad.now_ms)              # the market drops right after the fill, below the planned stop
        return res

    ad.place_order = wrapped
    res, v, it = await enter(r, stop=44_100.0)
    assert res.ok
    assert "BTC/EUR" in r.pf.positions and ad.ghosts == {}                         # the adapter refused to arm a stop that would fire at once ("not below the bid")
    acts = await r.eng._ensure_protection()                                        # the engine's own protection pass: invariant UNCHANGED
    assert any("already beyond the stop" in a or "flattened" in a for a in acts), acts
    await r.eng.reconcile()
    assert "BTC/EUR" not in r.pf.positions and "BTC" not in await ad.balances()
    assert len(env.writes()) == 2 and env.writes()[1].startswith("paper sell")
    await ad.aclose()


async def test_restart_with_a_position_keeps_the_stop_and_the_engine_sees_a_consistent_account(tmp_path, env):
    ad = await started(env)
    r = rig(tmp_path, ex=ad)
    res, v, it = await enter(r)
    assert res.ok
    await r.eng.reconcile()
    await ad.aclose()
    ad2 = env.adapter()
    ad2.set_time(T0 + 60_000)
    ad2.set_quote("BTC/EUR", 44_990.0, 45_010.0, ts=T0 + 60_000)
    ad2.set_quote("ETH/EUR", 2_999.0, 3_001.0, ts=T0 + 60_000)
    await ad2.start()
    r2 = rig(tmp_path, ex=ad2, db=r.db)
    await r2.eng.startup()
    acct = r2.pf.account(ad2.now_ms)
    assert acct.certain, acct.certain_reason
    assert [o.stop_price for o in await ad2.open_orders() if o.type is OrderType.STOP_LOSS] == [44_100.0]
    await ad2.aclose()


async def test_a_holding_created_behind_the_bots_back_is_adopted_unmanaged_and_never_given_an_emulated_stop(tmp_path, env):
    ad = await started(env)
    r = rig(tmp_path, ex=ad)
    await r.eng.reconcile()
    await ad.runner.call(["paper", "buy", "BTC/EUR", "0.002", "--workspace", env.cfg.workspace, "-o", "json"])      # somebody trades the CLI account directly
    for _ in range(3):
        await r.eng.reconcile()
    pos = r.pf.positions["BTC/EUR"]                                                 # not ignored: it is in the account, valued and counted in the exposure
    assert pos.qty == pytest.approx(0.002) and not pos.managed
    assert ad.ghosts == {} and [o for o in await ad.open_orders()] == []            # same rule as the internal venue: what the bot did not open, it does not protect
    assert r.pf.account(ad.now_ms).certain
    await ad.aclose()


# ====================================================================== the runtime watches the stops on every cycle, independently of signals
async def test_the_runtime_watches_emulated_stops_each_cycle_and_a_monitor_failure_is_loud(tmp_path, env):
    from tests.test_kraken_cli_paper import buy, stop_order
    rt = await build_runtime(cli_cfg(tmp_path, env), Mode.PAPER, symbols=["BTC/EUR"], scan=False)
    try:
        ad = rt.paper
        ad.set_time(T0)
        ad.set_quote("BTC/EUR", 44_990.0, 45_010.0, ts=T0)
        await ad.place_order(buy(0.002), BTC)
        await ad.place_order(stop_order(0.002, ref=2, trigger=44_000.0), BTC)
        env.market("BTCEUR", 43_990.0, 44_010.0)
        ad.set_time(T0 + 30_000)
        ad.set_quote("BTC/EUR", 43_990.0, 44_010.0, ts=T0 + 30_000)
        await rt._watch_emulated_stops(T0 + 30_000)                               # no strategy, no signal: only the runtime's watch
        assert any(a["msg"].startswith("emulated stop:") and "EMULATED stop executed" in a["msg"] for a in rt.alerts)
        assert "BTC" not in await ad.balances()

        async def broken(now):
            raise RuntimeError("boom")

        ad.monitor = broken
        await rt._watch_emulated_stops(T0 + 60_000)
        last = rt.alerts[-1]
        assert last["level"] == "error" and "NOT being watched" in last["msg"]
        assert "emulated_stop_monitor_failed" in [r["action"] for r in rt.db.query("SELECT action FROM audit")]
    finally:
        await rt.stop("test")
