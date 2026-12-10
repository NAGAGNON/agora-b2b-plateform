"""Factory: every way a mode can be refused, and what a successful assembly looks like. Offline: exchanges are stubs."""
from __future__ import annotations

import dataclasses as dc
import logging

import pytest

from tests.conftest import BTC, ETH
from tests.test_cycle_backtest import CHEAP
from tests.test_runtime import ReplayData
from uqai.config import Config, ConfigError
from uqai.exchanges.base import PermissionReport
from uqai.exchanges.paper import PaperExchange
from uqai.ops import factory
from uqai.ops.factory import KRAKEN_KEY, KRAKEN_SECRET, StartupRefused, build_runtime, paths
from uqai.security import Vault
from uqai.types import Mode

PASS = "correct horse battery"


def cfg_in(tmp_path, **live) -> Config:
    base = Config()
    return dc.replace(base, runtime=dc.replace(base.runtime, data_dir=str(tmp_path), exchange="kraken"), live=dc.replace(base.live, **live))


class StubPublic(ReplayData):
    closed = 0

    async def instruments(self):
        return list(CHEAP.values()) + [dc.replace(ETH, symbol="LTC/EUR", native="LTCEUR", base="LTC", status="cancel_only")]

    async def aclose(self):
        StubPublic.closed += 1


class FakeKraken(PaperExchange):
    made: list = []

    def __init__(self, key=None, secret=None, **kw):
        super().__init__(list(CHEAP.values()), cash=300.0, seed=1)
        self.key, self.secret = key, secret
        FakeKraken.made.append(self)

    async def instruments(self):
        return list(CHEAP.values())

    async def check_permissions(self):
        return PermissionReport(ok_read=True, can_trade=True, can_withdraw=False, details=["fake kraken key: no withdrawal"])


@pytest.fixture(autouse=True)
def stubs(monkeypatch):
    FakeKraken.made.clear()
    monkeypatch.setattr(factory, "public_adapter", lambda name, timeout_s=15.0: StubPublic({}))
    monkeypatch.setattr(factory, "KrakenAdapter", FakeKraken)


def make_vault(tmp_path):
    v = Vault(paths(cfg_in(tmp_path)).vault)
    v.init(PASS)
    v.set(KRAKEN_KEY, "KEYKEYKEY-1234567890")
    v.set(KRAKEN_SECRET, "SECRETSECRET-abcdefghij")


async def test_backtest_and_derivatives_modes_are_refused(tmp_path):
    for m in (Mode.BACKTEST, Mode.LIVE_DERIVATIVES):
        with pytest.raises(StartupRefused):
            await build_runtime(cfg_in(tmp_path, derivatives_enabled=True), m)


@pytest.mark.parametrize("why,kw,setup", [
    ("switch off", {}, "vault"),
    ("no passphrase", {"spot_enabled": True}, "vault-nopass"),
    ("no vault", {"spot_enabled": True}, "novault"),
])
async def test_live_spot_refusals(tmp_path, monkeypatch, why, kw, setup):
    monkeypatch.delenv("UQAI_VAULT_PASSPHRASE", raising=False)
    if setup.startswith("vault"):
        make_vault(tmp_path)
    with pytest.raises(StartupRefused):
        await build_runtime(cfg_in(tmp_path, **kw), Mode.LIVE_SPOT, passphrase=None if setup == "vault-nopass" else PASS)
    assert not FakeKraken.made or why == "switch off"       # the key is not even read when the switch is off or the vault is missing


async def test_live_spot_only_on_kraken(tmp_path):
    make_vault(tmp_path)
    c = cfg_in(tmp_path, spot_enabled=True)
    c = dc.replace(c, runtime=dc.replace(c.runtime, exchange="bitvavo"))
    with pytest.raises(StartupRefused, match="only implemented for Kraken"):
        await build_runtime(c, Mode.LIVE_SPOT, passphrase=PASS)


async def test_wrong_vault_passphrase_is_refused(tmp_path):
    make_vault(tmp_path)
    from uqai.security import VaultError
    with pytest.raises(VaultError):
        await build_runtime(cfg_in(tmp_path, spot_enabled=True), Mode.LIVE_SPOT, passphrase="not the passphrase")


async def test_live_spot_assembly_uses_vault_key_and_gates_orders(tmp_path, caplog):
    make_vault(tmp_path)
    rt = await build_runtime(cfg_in(tmp_path, spot_enabled=True), Mode.LIVE_SPOT, passphrase=PASS, scan=False)
    k = FakeKraken.made[-1]
    assert (k.key, k.secret) == ("KEYKEYKEY-1234567890", "SECRETSECRET-abcdefghij")
    assert rt.paper is None and rt.live_auth is not None
    ok, why = rt.stack.engine.gate()
    assert not ok and why                                     # configured + keyed is NOT enough: no human authorisation yet
    with caplog.at_level(logging.DEBUG):
        logging.getLogger("uqai").warning("connecting with KEYKEYKEY-1234567890 and SECRETSECRET-abcdefghij")
    assert "KEYKEYKEY-1234567890" not in caplog.text and "SECRETSECRET-abcdefghij" not in caplog.text     # registered secrets never reach the logs
    assert await rt.start()                                   # preflight passes: key is read+trade, provably no withdraw
    rt.db.close()


async def test_paper_assembly_filters_unavailable_symbols_and_closes_clients(tmp_path):
    base = cfg_in(tmp_path)
    c = dc.replace(base, universe=dc.replace(base.universe, watchlist=("BTC/EUR", "LTC/EUR", "DOGE/EUR", "ETH/EUR")))
    rt = await build_runtime(c, Mode.PAPER, scan=False)
    assert rt.symbols == ["BTC/EUR", "ETH/EUR"]               # LTC is cancel_only, DOGE does not exist: neither is analysed
    assert rt.paper is not None and rt.mode is Mode.PAPER and rt.universe is None and rt.live_auth is None
    assert rt.stack.engine.gate is None
    n = StubPublic.closed
    await rt.stop("test")
    assert StubPublic.closed == n + 1                          # the market-data client is released on shutdown
    rt.db.close()


async def test_empty_watchlist_is_refused(tmp_path):
    base = cfg_in(tmp_path)
    c = dc.replace(base, universe=dc.replace(base.universe, watchlist=("NOPE/EUR",)))
    with pytest.raises(StartupRefused, match="watchlist"):
        await build_runtime(c, Mode.PAPER)


@pytest.mark.parametrize("kw, why", [
    ({"timeframes": ("5m", "15m", "4h")}, "1h"),                   # 1h is required by the analyzer
    ({"timeframes": ("5m", "1h", "4h")}, "15m"),
    ({"timeframes": ("15m", "1h", "7m")}, "unknown timeframes"),
    ({"timeframes": ("15m", "1h", "1h")}, "duplicates"),
    ({"candles_per_tf": 100}, "candles_per_tf"),
    ({"candles_per_tf": 5000}, "candles_per_tf"),
    ({"order_timeout_s": 0.1}, "order_timeout_s"),
    ({"cycle_s": 1}, "cycle_s"),
])
def test_runtime_settings_are_validated(kw, why):
    with pytest.raises(ConfigError, match=why):
        dc.replace(Config().runtime, **kw).validate()
    Config().runtime.validate()                                      # the defaults are valid


async def test_runtime_settings_reach_the_feed_and_the_adapter(tmp_path):
    base = cfg_in(tmp_path)
    c = dc.replace(base, runtime=dc.replace(base.runtime, timeframes=("15m", "1h"), candles_per_tf=300, order_timeout_s=9.0))
    rt = await build_runtime(c, Mode.PAPER, scan=False)
    assert rt.feed.tfs == ("15m", "1h") and rt.feed.limit == 300     # the settings are not decoration
    await rt.stop("test")
    rt.db.close()
