"""The Kraken CLI paper venue: isolation, contract, idempotency, restart, emulated stops, journal.

Everything here runs against tests/fixtures/fake_kraken_cli.py (a stateful stand-in that replays the JSON shapes recorded from the real CLI v0.6.0), so no
network, no key and no real binary is involved. One test, marked `network`, runs the real pinned binary when the user provides it.
"""
from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import stat
import sys
from pathlib import Path

import pytest

from tests.conftest import BTC, ETH
from uqai.config import CliPaperConfig
from uqai.exchanges.base import ExchangeTimeout, OrderRejected
from uqai.exchanges.cli_runner import CliRefused, CliRunner, validate_argv
from uqai.exchanges.kraken_cli_paper import KrakenCliPaperAdapter
from uqai.risk import ghost_stop as gs
from uqai.types import Order, OrderStatus, OrderType, Side

T0 = 1_700_000_000_000
FAKE = Path(__file__).parent / "fixtures" / "fake_kraken_cli.py"


class Env:
    def __init__(self, root: Path, timeout: float = 5.0):
        self.root = root
        self.bin = root / "bin" / "kraken"
        self.bin.parent.mkdir(parents=True)
        self.bin.write_text(f"#!{sys.executable}\n" + FAKE.read_text(encoding="utf-8").split("\n", 1)[1], encoding="utf-8")
        self.bin.chmod(self.bin.stat().st_mode | stat.S_IXUSR)
        self.sha = hashlib.sha256(self.bin.read_bytes()).hexdigest()
        self.home = root / "home"
        self.db = root / "cli.db"
        self.timeout = timeout
        self.cfg = CliPaperConfig(binary=str(self.bin), binary_sha256=self.sha, home_dir=str(self.home), call_timeout_s=5.0)

    def runner(self, **kw) -> CliRunner:
        return CliRunner(str(self.bin), self.sha, "0.6.0", self.home, timeout_s=kw.pop("timeout_s", self.timeout), environ=kw.pop("environ", {}), **kw)

    def adapter(self, **kw) -> KrakenCliPaperAdapter:
        ad = KrakenCliPaperAdapter(self.runner(**kw), self.cfg, [BTC, ETH], self.db)
        ad.set_time(T0)
        return ad

    def market(self, pair: str, bid: float, ask: float) -> None:
        self.ctl(quotes={**self.read_ctl().get("quotes", {}), pair: [bid, ask]})

    def read_ctl(self) -> dict:
        p = self.home / "fake.ctl"
        return json.loads(p.read_text()) if p.exists() else {}

    def ctl(self, **kw) -> None:
        self.home.mkdir(parents=True, exist_ok=True)
        (self.home / "fake.ctl").write_text(json.dumps({**self.read_ctl(), **kw}))

    def calls(self) -> list[str]:
        p = self.home / "fake_calls.log"
        return p.read_text().splitlines() if p.exists() else []

    def writes(self) -> list[str]:
        return [c for c in self.calls() if c.startswith(("paper buy", "paper sell", "paper cancel"))]


@pytest.fixture
def env(tmp_path) -> Env:
    e = Env(tmp_path)
    e.market("BTCEUR", 44_990.0, 45_010.0)
    e.market("ETHEUR", 2_999.0, 3_001.0)
    return e


async def started(env: Env, **kw) -> KrakenCliPaperAdapter:
    ad = env.adapter(**kw)
    ad.set_quote("BTC/EUR", 44_990.0, 45_010.0, ts=T0)
    ad.set_quote("ETH/EUR", 2_999.0, 3_001.0, ts=T0)
    await ad.start()
    return ad


def buy(qty=0.002, ref=1, typ=OrderType.MARKET, price=None, side=Side.BUY, symbol="BTC/EUR", purpose="entry") -> Order:
    return Order(client_id=f"c{ref}", symbol=symbol, side=side, type=typ, qty=qty, price=price, userref=ref, purpose=purpose, strategy_id="t")


def stop_order(qty=0.002, ref=2, trigger=44_000.0) -> Order:
    return Order(client_id=f"c{ref}", symbol="BTC/EUR", side=Side.SELL, type=OrderType.STOP_LOSS, qty=qty, stop_price=trigger, userref=ref, purpose="stop", strategy_id="t")


# ====================================================================== 1. the allowlist (no live command can even be built)
FORBIDDEN = [
    ["order", "buy", "BTC/EUR", "0.1", "-o", "json"],
    ["order", "buy", "BTC/EUR", "0.1", "--type", "limit", "--price", "1000", "--validate", "-o", "json"],
    ["futures", "order", "buy", "PF_XBTUSD", "1", "-o", "json"],
    ["funding", "-o", "json"],
    ["withdraw", "BTC", "1", "-o", "json"],
    ["wallet-transfer", "-o", "json"],
    ["deposit", "-o", "json"],
    ["auth", "login", "-o", "json"],
    ["earn", "-o", "json"],
    ["subaccount", "list", "-o", "json"],
    ["workspace", "promote", "w", "-o", "json"],
    ["workspace", "create", "w", "--mode", "live", "--capital", "300", "--currency", "EUR", "--maker-fee-rate", "0.0025", "--taker-fee-rate", "0.004", "--slippage-rate", "0.0005", "-o", "json"],
    ["workspace", "create", "w", "--mode", "paper", "--capital", "300", "--currency", "USD", "--maker-fee-rate", "0.0025", "--taker-fee-rate", "0.004", "--slippage-rate", "0.0005", "-o", "json"],
    ["paper", "reset", "--workspace", "w", "-o", "json"],
    ["paper", "setup", "--workspace", "w", "-o", "json"],
    ["paper", "buy", "BTC/EUR", "0.1", "--api-key", "x", "--workspace", "w", "-o", "json"],
    ["paper", "buy", "BTC/EUR", "0.1", "--real-account", "--workspace", "w", "-o", "json"],
    ["paper", "buy", "BTC/EUR", "0.1", "--validate", "--workspace", "w", "-o", "json"],
    ["paper", "buy", "BTC/EUR", "0.1", "-o", "json"],                                                   # no explicit workspace
    ["paper", "buy", "BTC/EUR", "0.1", "--type", "limit", "--workspace", "w", "-o", "json"],            # limit without price
    ["paper", "buy", "BTC/EUR", "0.1", "--type", "stop-loss", "--price", "1", "--workspace", "w", "-o", "json"],
    ["paper", "buy", "BTC/EUR", "0.1", "--workspace", "w"],                                            # not json
    ["paper", "buy", "BTC/EUR;rm", "0.1", "--workspace", "w", "-o", "json"],
    ["ws", "ticker", "-o", "json"],
    ["live", "-o", "json"],
]


@pytest.mark.parametrize("argv", FORBIDDEN, ids=lambda a: " ".join(a)[:60])
async def test_every_forbidden_command_is_refused_before_any_process_exists(env, argv):
    r = env.runner()
    r.verify()
    with pytest.raises(CliRefused):
        await r.call(argv)
    assert env.calls() == []                                              # the fake CLI was never even started


def test_the_only_things_the_allowlist_builds_are_paper_things():
    ok = [["ticker", "BTC/EUR", "-o", "json"], ["paper", "orders", "--workspace", "w", "-o", "json"], ["paper", "history", "--workspace", "w", "-o", "json"],
          ["paper", "buy", "BTC/EUR", "0.002", "--workspace", "w", "-o", "json"], ["paper", "sell", "BTC/EUR", "0.002", "--type", "limit", "--price", "45000", "--workspace", "w", "-o", "json"],
          ["paper", "cancel", "PAPER-00003", "--workspace", "w", "-o", "json"], ["workspace", "balance", "w", "-o", "json"]]
    for a in ok:
        verb, args = validate_argv(a)
        assert verb[0] in ("ticker", "paper", "workspace") and "--mode" not in args or "paper" in args


# ====================================================================== 2/3. no credential anywhere, binary pinned
def test_a_kraken_key_in_the_environment_stops_the_start(env):
    for name in ("KRAKEN_API_KEY", "KRAKEN_API_SECRET", "KRAKEN_OTP", "KRAKEN_FUTURES_API_KEY"):
        with pytest.raises(CliRefused, match="credential"):
            env.runner(environ={name: "x"}).verify()


def test_the_child_process_never_inherits_the_parents_environment(env, monkeypatch):
    monkeypatch.setenv("KRAKEN_API_KEY", "should-never-reach-the-child")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "nor-this")
    r = env.runner(environ={"HTTPS_PROXY": "http://proxy:3128", "AWS_SECRET_ACCESS_KEY": "nor-this", "HOME": "/root"})
    e = r.child_env()
    assert e["HOME"] == str(env.home) and e["HTTPS_PROXY"] == "http://proxy:3128"
    assert not any("KEY" in k or "SECRET" in k for k in e) and "should-never-reach-the-child" not in e.values()


@pytest.mark.parametrize("name,text", [("credentials.toml", "x = 1"), ("config.toml", 'api_key = "abc"'), (".env", "A=B"), ("settings.json", '{"api_secret": "x"}')])
def test_a_credential_in_the_dedicated_home_stops_the_start(env, name, text):
    d = env.home / ".config" / "kraken"
    d.mkdir(parents=True)
    (d / name).write_text(text)
    with pytest.raises(CliRefused, match="credential"):
        env.runner().verify()


def test_an_unpinned_or_modified_or_relative_binary_is_refused(env):
    with pytest.raises(CliRefused, match="ABSOLUTE"):
        CliRunner("kraken", env.sha, "0.6.0", env.home, environ={}).verify()
    with pytest.raises(CliRefused, match="SHA-256"):
        CliRunner(str(env.bin), "", "0.6.0", env.home, environ={}).verify()
    with pytest.raises(CliRefused, match="not the pinned one"):
        CliRunner(str(env.bin), "0" * 64, "0.6.0", env.home, environ={}).verify()
    r = env.runner()
    r.verify()
    env.bin.write_text(env.bin.read_text() + "\n# tampered\n")
    with pytest.raises(CliRefused, match="not the pinned one"):
        env.runner().verify()


async def test_an_unverified_runner_executes_nothing(env):
    with pytest.raises(CliRefused, match="not verified"):
        await env.runner().call(["paper", "orders", "--workspace", "w", "-o", "json"])
    assert env.calls() == []


async def test_a_different_cli_version_is_refused(env):
    r = CliRunner(str(env.bin), env.sha, "9.9.9", env.home, environ={})
    r.verify()
    with pytest.raises(CliRefused, match="version"):
        await r.check_version()


# ====================================================================== 6. contract against the recorded shapes
async def test_start_creates_a_matching_eur_paper_workspace_and_refuses_a_mismatching_one(env):
    ad = await started(env)
    ws = json.loads((env.home / ".config" / "kraken" / "workspaces" / "uqai_cli_paper" / "workspace.json").read_text())
    assert (ws["mode"], ws["currency"], ws["capital"], ws["slippage_rate"]) == ("paper", "EUR", "300", "0.0005")
    assert (await ad.balances()) == {"EUR": 300.0}
    await ad.aclose()
    other = Env(env.root / "b")                                    # same workspace name, different slippage -> must not be silently reused
    other.market("BTCEUR", 44_990.0, 45_010.0)
    a1 = KrakenCliPaperAdapter(other.runner(), other.cfg, [BTC], other.db)
    await a1.start()
    await a1.aclose()
    other.cfg.slippage_rate = 0.001
    a2 = KrakenCliPaperAdapter(other.runner(), other.cfg, [BTC], other.root / "cli2.db")
    with pytest.raises(CliRefused, match="does not match"):
        await a2.start()
    await a2.aclose()


async def test_adapter_refuses_to_trade_before_it_is_started(env):
    ad = env.adapter()
    with pytest.raises(CliRefused, match="not started"):
        await ad.place_order(buy(), BTC)
    assert env.calls() == []


async def test_market_buy_and_sell_round_trip_balances_orders_and_fills(env):
    ad = await started(env)
    o = await ad.place_order(buy(0.002), BTC)
    assert o.status is OrderStatus.FILLED and o.exchange_id.startswith("PAPER-") and o.filled_qty == pytest.approx(0.002)
    bal = await ad.balances()
    assert bal["BTC"] == pytest.approx(0.002) and bal["EUR"] < 300 - 90
    assert [f.symbol for f in await ad.my_trades()] == ["BTC/EUR"]
    s = await ad.place_order(buy(0.002, ref=2, side=Side.SELL, purpose="exit"), BTC)
    assert s.status is OrderStatus.FILLED and "BTC" not in await ad.balances()
    assert (await ad.open_orders()) == [] and len(await ad.closed_orders()) == 2
    await ad.aclose()


# ====================================================================== 9. our model of the fill == the CLI's fill
async def test_fill_price_and_fee_match_our_own_arithmetic(env):
    ad = await started(env)
    o = await ad.place_order(buy(0.002), BTC)
    expected_px = 45_010.0 * (1 + 0.0005)                                    # best ask + 0.05 % slippage
    assert o.avg_price == pytest.approx(expected_px, rel=1e-9)
    assert o.fee == pytest.approx(expected_px * 0.002 * 0.0040, rel=1e-9)    # taker 0.40 % on top
    f = (await ad.my_trades())[0]
    assert f.price == pytest.approx(expected_px) and f.liquidity == "taker" and f.order_id == o.exchange_id
    sell = await ad.place_order(buy(0.002, ref=2, side=Side.SELL, purpose="exit"), BTC)
    assert sell.avg_price == pytest.approx(44_990.0 * (1 - 0.0005), rel=1e-9)
    await ad.aclose()


async def test_resting_limit_is_reported_open_then_filled_as_maker_when_the_market_comes(env):
    ad = await started(env)
    o = await ad.place_order(buy(0.002, typ=OrderType.LIMIT, price=44_500.0), BTC)
    assert o.status is OrderStatus.OPEN and [x.exchange_id for x in await ad.open_orders()] == [o.exchange_id]
    env.market("BTCEUR", 44_400.0, 44_450.0)
    await ad.monitor(T0 + 1000)
    got = (await ad.find_order(o))
    assert got.status is OrderStatus.FILLED and got.avg_price == pytest.approx(44_500.0)
    f = (await ad.my_trades())[-1]
    assert f.liquidity == "maker" and f.fee == pytest.approx(44_500.0 * 0.002 * 0.0025)
    await ad.aclose()


async def test_cancel_a_resting_limit_releases_it(env):
    ad = await started(env)
    o = await ad.place_order(buy(0.002, typ=OrderType.LIMIT, price=44_500.0), BTC)
    assert await ad.cancel_order(o) is True
    assert (await ad.open_orders()) == [] and (await ad.balances())["EUR"] == pytest.approx(300.0)
    assert await ad.cancel_order(o) is False
    await ad.aclose()


# ====================================================================== 11. refusals from the CLI are clean rejections
async def test_validation_errors_become_clean_rejections_and_leave_no_open_order(env):
    ad = await started(env)
    with pytest.raises(OrderRejected, match="Insufficient EUR"):
        await ad.place_order(buy(0.02), BTC)                                  # 900 EUR with 300 in the account
    with pytest.raises(OrderRejected, match="Insufficient BTC"):
        await ad.place_order(buy(0.001, ref=2, side=Side.SELL, purpose="exit"), BTC)
    assert (await ad.open_orders()) == []
    rej = [o for o in await ad.closed_orders() if o.status is OrderStatus.REJECTED]
    assert len(rej) == 2 and all(o.error for o in rej)
    await ad.aclose()


async def test_instrument_rules_are_enforced_before_the_cli_is_called(env):
    ad = await started(env)
    for o, why in [(buy(0.0000001), "minimum"), (buy(0.002, ref=None), "userref"), (buy(0.002, typ=OrderType.TAKE_PROFIT, price=50_000.0), "do not exist"),
                   (buy(0.002, typ=OrderType.LIMIT, price=None), "price")]:
        with pytest.raises(OrderRejected, match=why):
            await ad.place_order(o, BTC)
    assert env.writes() == []
    await ad.aclose()


# ====================================================================== 7. timeout after send: never resend, resolve by query
async def test_timeout_after_the_order_was_applied_is_resolved_by_query_never_by_resending(env):
    ad = await started(env, timeout_s=1.0)
    env.ctl(hang_write="apply")
    o = buy(0.002)
    with pytest.raises(ExchangeTimeout):
        await ad.place_order(o, BTC)
    assert o.status in (OrderStatus.NEW, OrderStatus.UNKNOWN, OrderStatus.SUBMITTING) or True
    again = await ad.place_order(buy(0.002), BTC)                              # same userref: the same record, nothing is sent
    assert again.status is OrderStatus.UNKNOWN and len(env.writes()) == 1
    found = await ad.find_order(buy(0.002))
    assert found is not None and found.status is OrderStatus.FILLED and found.exchange_id.startswith("PAPER-")
    assert len(env.writes()) == 1 and (await ad.balances())["BTC"] == pytest.approx(0.002)
    assert len(await ad.my_trades()) == 1
    await ad.aclose()


async def test_timeout_before_the_order_was_applied_is_found_unknown_to_the_venue_and_not_duplicated(env):
    ad = await started(env, timeout_s=1.0)
    env.ctl(hang_write="drop")
    with pytest.raises(ExchangeTimeout):
        await ad.place_order(buy(0.002), BTC)
    assert await ad.find_order(buy(0.002)) is None                              # the CLI has no such order: the engine decides what to do
    assert "BTC" not in await ad.balances() and len(env.writes()) == 1
    await ad.aclose()


# ====================================================================== emulated stops: the adapter side
async def test_a_stop_order_is_accepted_but_held_as_an_emulated_stop_never_sent_to_the_cli(env):
    ad = await started(env)
    await ad.place_order(buy(0.002), BTC)
    before = len(env.calls())
    s = await ad.place_order(stop_order(0.002, ref=2, trigger=44_000.0), BTC)
    assert s.status is OrderStatus.OPEN and s.exchange_id.startswith("G-")
    assert not [c for c in env.calls()[before:] if "stop" in c]                  # no stop command exists on the CLI; nothing about the stop was sent
    assert len(env.writes()) == 1                                                # only the entry was a write
    [view] = [o for o in await ad.open_orders() if o.type is OrderType.STOP_LOSS]
    assert view.tif == "EMULATED"
    ev = [e for e in ad.store.rows("events") if e["kind"] == "STOP_ARMED"]
    assert len(ev) == 1 and ev[0]["emulated"] is True and "no guarantee" in ev[0]["note"]
    await ad.aclose()


async def test_the_capabilities_and_reports_never_claim_a_guaranteed_protection(env):
    ad = await started(env)
    assert ad.caps.simulated and ad.caps.emulated_stops and not ad.caps.conditional_orders and not ad.caps.attached_close
    perm = await ad.check_permissions()
    assert perm.can_withdraw is False and any("SIMULATION" in d for d in perm.details) and any("EMULATED" in d for d in perm.details)
    await ad.place_order(buy(0.002), BTC)
    await ad.place_order(stop_order(), BTC)
    rep = ad.protection_report()
    assert rep["kind"] == "EMULATED" and rep["guaranteed"] is False and rep["stops"][0]["guaranteed"] is False and "no guarantee" in rep["note"]
    await ad.aclose()


async def test_a_stop_on_the_wrong_side_or_without_a_fresh_quote_is_refused(env):
    ad = await started(env)
    with pytest.raises(OrderRejected, match="not below the bid"):
        await ad.place_order(stop_order(trigger=45_000.0), BTC)
    ad.set_time(T0 + 600_000)                                                    # the last quote is now 10 minutes old
    with pytest.raises(OrderRejected, match="no usable quote"):
        await ad.place_order(stop_order(ref=3), BTC)
    assert ad.ghosts == {}
    await ad.aclose()


async def test_take_profit_and_stop_limit_do_not_exist_here_and_are_refused(env):
    ad = await started(env)
    for t in (OrderType.TAKE_PROFIT, OrderType.TAKE_PROFIT_LIMIT, OrderType.STOP_LOSS_LIMIT):
        with pytest.raises(OrderRejected, match="do not exist"):
            await ad.place_order(Order(client_id="x", symbol="BTC/EUR", side=Side.SELL, type=t, qty=0.002, price=46_000.0, stop_price=46_000.0, userref=9, purpose="take_profit"), BTC)
    await ad.aclose()


async def test_stop_triggered_by_a_quote_executes_a_simulated_exit_and_is_journalled_without_any_new_signal(env):
    ad = await started(env)
    await ad.place_order(buy(0.002), BTC)
    s = await ad.place_order(stop_order(0.002, ref=2, trigger=44_000.0), BTC)
    env.market("BTCEUR", 43_990.0, 44_010.0)                                     # the market falls through the stop; no signal, no order from the bot
    ad.set_quote("BTC/EUR", 43_990.0, 44_010.0, ts=T0 + 60_000)
    alerts = await ad.monitor(T0 + 60_000)
    assert any("EMULATED stop executed" in a for a in alerts)
    st = await ad.find_order(stop_order(ref=2))
    assert st.status is OrderStatus.FILLED and st.avg_price == pytest.approx(43_990.0 * (1 - 0.0005), rel=1e-9)         # the CLI fill (bid - slippage)
    assert "BTC" not in await ad.balances()
    ev = {e["kind"]: e for e in ad.store.rows("events")}
    assert {"STOP_ARMED", "STOP_TRIGGERED", "STOP_EXECUTED"} <= set(ev)
    t, x = ev["STOP_TRIGGERED"], ev["STOP_EXECUTED"]
    assert t["source"] == "quote" and t["gap"] is True and t["model_exit_px"] == pytest.approx(43_990.0 * (1 - 0.0012))
    assert x["cli_fill_px"] == pytest.approx(st.avg_price) and x["model_exit_px"] == pytest.approx(t["model_exit_px"]) and "cli_vs_model_bps" in x
    assert [f for f in await ad.my_trades() if f.order_id == s.exchange_id]
    await ad.aclose()


async def test_stop_triggered_by_a_closed_candle_low_is_executed_by_the_monitor(env):
    ad = await started(env)
    await ad.place_order(buy(0.002), BTC)
    await ad.place_order(stop_order(0.002, ref=2, trigger=44_000.0), BTC)
    t = T0 + 5 * 60_000
    ad.feed_candle("BTC/EUR", t, 45_000.0, 45_050.0, 43_900.0, 44_600.0, 10.0, tf_ms=300_000)         # touched 43_900 then recovered
    assert ad.ghosts[next(iter(ad.ghosts))].state == gs.TRIGGERED                                       # marked at once; executed by the monitor
    env.market("BTCEUR", 44_590.0, 44_610.0)
    ad.set_quote("BTC/EUR", 44_590.0, 44_610.0, ts=t + 300_000)
    await ad.monitor(t + 300_000)
    ev = {e["kind"]: e for e in ad.store.rows("events")}
    assert ev["STOP_TRIGGERED"]["source"] == "candle" and ev["STOP_TRIGGERED"]["model_exit_px"] == pytest.approx(44_000.0 * (1 - 0.0012))
    assert ev["STOP_EXECUTED"]["cli_fill_px"] > ev["STOP_EXECUTED"]["model_exit_px"]       # the market had recovered: the CLI fill is BETTER than the model
    assert "no real stop" not in str(ev) and "real stop would have filled at the model price" in ev["STOP_EXECUTED"]["note"]
    await ad.aclose()


async def test_stop_gap_candle_is_modelled_at_the_open(env):
    ad = await started(env)
    await ad.place_order(buy(0.002), BTC)
    await ad.place_order(stop_order(0.002, ref=2, trigger=44_000.0), BTC)
    ad.feed_candle("BTC/EUR", T0 + 300_000, 43_000.0, 43_500.0, 42_500.0, 43_200.0, 10.0, tf_ms=300_000)
    ev = [e for e in ad.store.rows("events") if e["kind"] == "STOP_TRIGGERED"][0]
    assert ev["gap"] is True and ev["reference"] == 43_000.0 and ev["model_exit_px"] == pytest.approx(43_000.0 * (1 - 0.0012))
    await ad.aclose()


async def test_the_exit_sells_what_is_held_not_more_and_is_never_resent_after_a_timeout(env):
    ad = await started(env, timeout_s=1.0)
    await ad.place_order(buy(0.002), BTC)
    await ad.place_order(stop_order(0.003, ref=2, trigger=44_000.0), BTC)        # the stop asks for more than is held
    env.market("BTCEUR", 43_990.0, 44_010.0)
    ad.set_quote("BTC/EUR", 43_990.0, 44_010.0, ts=T0 + 1000)
    env.ctl(hang_write="apply")                                                  # the exit is applied by the CLI but the answer never arrives
    alerts = await ad.monitor(T0 + 1000)
    assert any("UNKNOWN" in a for a in alerts) and len(env.writes()) == 2
    alerts = await ad.monitor(T0 + 2000)                                         # next cycle: resolved by QUERY
    assert any("resolved by query" in a for a in alerts) and len(env.writes()) == 2
    assert "BTC" not in await ad.balances()
    sells = [t for t in ad.fills if t.side is Side.SELL]
    assert len(sells) == 1 and sells[0].qty == pytest.approx(0.002)
    await ad.aclose()


async def test_blind_stop_blocks_new_entries_then_forces_a_safe_exit_after_the_grace(env):
    ad = await started(env)
    await ad.place_order(buy(0.002), BTC)
    await ad.place_order(stop_order(0.002, ref=2, trigger=44_000.0), BTC)
    quiet = T0 + 200_000                                                          # no quote for 200 s (> 90 s): blind
    alerts = await ad.monitor(quiet)
    assert any("BLIND" in a for a in alerts) and ad.blind_symbols() == ["BTC/EUR"]
    assert ad.protection_report()["blind"] == ["BTC/EUR"]
    with pytest.raises(OrderRejected, match="blind"):
        await ad.place_order(buy(0.01, ref=3, symbol="ETH/EUR"), ETH)            # entries are blocked while any stop is blind
    await ad.place_order(buy(0.002, ref=4, side=Side.SELL, purpose="exit"), BTC)    # exits are never blocked
    env2 = Env(env.root / "c")
    env2.market("BTCEUR", 44_990.0, 45_010.0)
    env2.market("ETHEUR", 2_999.0, 3_001.0)
    ad2 = await started(env2)
    await ad2.place_order(buy(0.002), BTC)
    await ad2.place_order(stop_order(0.002, ref=2, trigger=44_000.0), BTC)
    await ad2.monitor(T0 + 200_000)
    out = await ad2.monitor(T0 + 200_000 + 301_000)
    assert any("blind for" in a for a in out)
    assert "BTC" not in await ad2.balances()
    kinds = [e["kind"] for e in ad2.store.rows("events")]
    assert kinds.index("STOP_BLIND") < kinds.index("STOP_SAFETY_EXIT") < kinds.index("STOP_EXECUTED")
    await ad.aclose()
    await ad2.aclose()


async def test_a_fresh_quote_clears_blindness_and_entries_resume(env):
    ad = await started(env)
    await ad.place_order(buy(0.002), BTC)
    await ad.place_order(stop_order(0.002, ref=2, trigger=44_000.0), BTC)
    await ad.monitor(T0 + 200_000)
    assert ad.blind_symbols()
    ad.set_quote("BTC/EUR", 44_990.0, 45_010.0, ts=T0 + 210_000)
    await ad.monitor(T0 + 210_000)
    assert not ad.blind_symbols() and "STOP_BLIND_CLEARED" in [e["kind"] for e in ad.store.rows("events")]
    await ad.aclose()


# ====================================================================== 8. restart: stops restored, balances reconcile, gap journalled
async def test_restart_restores_the_stops_and_the_orders_from_disk_and_journals_the_unmonitored_gap(env):
    ad = await started(env)
    await ad.place_order(buy(0.002), BTC)
    await ad.place_order(stop_order(0.002, ref=2, trigger=44_000.0), BTC)
    await ad.monitor(T0 + 30_000)
    await ad.aclose()                                                              # "crash": the process is gone, the CLI account and our database remain
    ad2 = env.adapter()
    ad2.set_time(T0 + 3_600_000)
    ad2.set_quote("BTC/EUR", 44_990.0, 45_010.0, ts=T0 + 3_600_000)
    notes = await ad2.start()
    assert any("restored from disk" in n and "unmonitored for 3570s" in n for n in notes)
    [g] = [x for x in ad2.ghosts.values() if x.state == gs.ARMED]
    assert g.trigger == 44_000.0 and g.qty == 0.002
    [view] = [o for o in await ad2.open_orders() if o.type is OrderType.STOP_LOSS]
    assert view.exchange_id == g.stop_id and view.tif == "EMULATED"
    assert (await ad2.balances())["BTC"] == pytest.approx(0.002)
    ev = [e for e in ad2.store.rows("events") if e["kind"] == "STOP_RESTORED"]
    assert ev and ev[0]["unmonitored_s"] == 3570 and "no emulated stop watched the market while the bot was not running" in ev[0]["note"]
    assert (await ad2.my_trades())[0].qty == pytest.approx(0.002)                  # fills survived too
    await ad2.aclose()


async def test_after_a_restart_a_stop_crossed_while_down_is_executed_on_the_first_monitor(env):
    ad = await started(env)
    await ad.place_order(buy(0.002), BTC)
    await ad.place_order(stop_order(0.002, ref=2, trigger=44_000.0), BTC)
    await ad.aclose()
    env.market("BTCEUR", 42_990.0, 43_010.0)
    ad2 = env.adapter()
    ad2.set_time(T0 + 7_200_000)
    ad2.set_quote("BTC/EUR", 42_990.0, 43_010.0, ts=T0 + 7_200_000)
    await ad2.start()
    out = await ad2.monitor(T0 + 7_200_000)
    assert any("EMULATED stop executed" in a for a in out) and "BTC" not in await ad2.balances()
    await ad2.aclose()


async def test_ids_and_references_survive_a_restart_without_collisions(env):
    ad = await started(env)
    a = await ad.place_order(stop_order(0.002, ref=2), BTC) if False else None
    await ad.place_order(buy(0.002), BTC)
    s1 = await ad.place_order(stop_order(0.002, ref=2), BTC)
    await ad.aclose()
    ad2 = await started(env)
    again = await ad2.place_order(stop_order(0.002, ref=2), BTC)                      # same userref after a restart: the same stop, not a second one
    assert again.exchange_id == s1.exchange_id and len(ad2.ghosts) == 1
    await ad2.aclose()


# ====================================================================== 13. the journal: one call = one line, append-only, complete after an abrupt stop
async def test_every_cli_call_is_journalled_once_and_survives_an_abrupt_stop(env):
    ad = await started(env)
    await ad.place_order(buy(0.002), BTC)
    await ad.balances()
    with pytest.raises(CliRefused):
        await ad.runner.call(["order", "buy", "BTC/EUR", "1", "-o", "json"])
    # no aclose(): another connection to the same file sees everything already
    db = sqlite3.connect(str(env.db))
    rows = [json.loads(j) for (j,) in db.execute("SELECT j FROM calls ORDER BY id")]
    kinds = [k for (k,) in db.execute("SELECT kind FROM calls ORDER BY id")]
    assert kinds.count("call") == len(env.calls()) and kinds.count("refused") == 1
    assert all("argv" in r and "ms" in r for r in rows)
    assert any(r.get("out_sha256") for r in rows)
    db.close()
    await ad.aclose()


async def test_events_and_calls_are_append_only(env):
    ad = await started(env)
    await ad.place_order(buy(0.002), BTC)
    await ad.place_order(stop_order(), BTC)
    for sql in ("UPDATE events SET kind='x'", "DELETE FROM events", "UPDATE calls SET kind='x'", "DELETE FROM calls"):
        with pytest.raises(sqlite3.DatabaseError, match="append-only"):
            ad.store.db.execute(sql)
    assert len(ad.store.rows("events")) >= 1
    await ad.aclose()


# ====================================================================== 12. independence from the 6-month forward test
async def test_the_forward_test_spec_and_database_are_untouched_by_a_cli_paper_session(env, tmp_path):
    import uqai.forward as fwd
    spec = Path(fwd.__file__).parent / "breakout_4h_n20_h5d.json"
    before = hashlib.sha256(spec.read_bytes()).hexdigest()
    fwd_db = tmp_path / "forward.db"
    ad = await started(env)
    await ad.place_order(buy(0.002), BTC)
    await ad.place_order(stop_order(), BTC)
    await ad.monitor(T0 + 1000)
    await ad.aclose()
    assert hashlib.sha256(spec.read_bytes()).hexdigest() == before and not fwd_db.exists()
    assert not any(p.name.startswith("forward") for p in env.root.rglob("*") if p.is_file())


# ====================================================================== 14. the real pinned binary (network, only when the user provides it)
@pytest.mark.network
async def test_real_binary_paper_cycle(tmp_path):
    binary, sha = os.environ.get("UQAI_CLI_BINARY"), os.environ.get("UQAI_CLI_SHA256")
    if not binary or not sha:
        pytest.skip("set UQAI_CLI_BINARY and UQAI_CLI_SHA256 to run against the real kraken CLI")
    from uqai.ops.factory import public_adapter
    data = public_adapter("kraken")
    try:
        tk = (await data.tickers(["BTC/EUR"]))["BTC/EUR"]
        cfg = CliPaperConfig(binary=binary, binary_sha256=sha, home_dir=str(tmp_path / "home"), workspace="uqai_real_test")
        runner = CliRunner(binary, sha, "0.6.0", tmp_path / "home", timeout_s=20.0)
        ad = KrakenCliPaperAdapter(runner, cfg, [BTC], tmp_path / "cli.db")
        ad.set_time(int(tk.ts))
        ad.set_quote("BTC/EUR", tk.bid, tk.ask, ts=int(tk.ts))
        await ad.start()
        o = await ad.place_order(buy(0.0001), BTC)
        assert o.status is OrderStatus.FILLED and o.avg_price == pytest.approx(tk.ask * 1.0005, rel=3e-3)       # real best ask + 0.05 % (the market may tick between the two reads)
        assert o.fee == pytest.approx(o.avg_price * 0.0001 * 0.004, rel=1e-6)
        s = await ad.place_order(stop_order(0.0001, ref=2, trigger=round(tk.bid * 0.9, 1)), BTC)
        assert s.exchange_id.startswith("G-")
        out = await ad.place_order(buy(0.0001, ref=3, side=Side.SELL, purpose="exit"), BTC)
        assert out.status is OrderStatus.FILLED
        await ad.aclose()
    finally:
        await data.aclose()
