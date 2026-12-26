"""LiveDerivs: background refresh, no blocking, never serves stale numbers, never created for a real-money mode."""
from __future__ import annotations

import asyncio

import numpy as np
import pandas as pd
import pytest

from uqai.ops.derivfeed import LiveDerivs

H = 3_600_000
T0 = 1_700_000_000_000 // H * H


class StubFutures:
    def __init__(self, hours=800, fail=False, delay=0.0):
        self.hours, self.fail, self.delay, self.calls, self.closed = hours, fail, delay, 0, False

    async def perps(self):
        return {"PF_XBTUSD": {}, "PF_SOLUSD": {}}

    def _idx(self):
        return pd.to_datetime(T0 + np.arange(self.hours) * H, unit="ms", utc=True)

    async def funding_history(self, sym):
        self.calls += 1
        if self.delay:
            await asyncio.sleep(self.delay)
        if self.fail:
            raise RuntimeError("boom")
        return pd.DataFrame({"rate": 0.01, "rel": 1e-5 * np.sin(np.arange(self.hours) / 7)}, index=self._idx())

    async def analytics(self, sym, kind, since_s, to_s, interval_s=3600, max_pages=30):
        i = self._idx()
        if kind == "open-interest":
            c = 1000 + np.arange(self.hours, dtype=float)
            return pd.DataFrame({"o": c, "h": c, "l": c, "c": c}, index=i)
        return pd.DataFrame({"v": 100.0 + (np.arange(self.hours) % 5)}, index=i)

    async def aclose(self):
        self.closed = True


NOW = T0 + 800 * H + 10 * 60_000


async def test_refresh_runs_in_the_background_and_then_serves_causal_stats():
    c = StubFutures(delay=0.05)
    d = LiveDerivs(c, refresh_s=1800)
    assert d("BTC/EUR", NOW) is None                         # nothing yet: nothing invented
    assert d.kick(["BTC/EUR", "SOL/EUR", "NOPE/EUR"], NOW) is True
    assert d.kick(["BTC/EUR"], NOW) is False                 # one refresh at a time; the caller never waits
    await d._task
    st = d("BTC/EUR", NOW)
    assert st is not None and st.open_interest is not None and st.funding_rate is not None
    assert d("NOPE/EUR", NOW) is None                        # no Kraken perpetual -> no data, no guess
    assert d.status(NOW)["symbols"] == ["BTC/EUR", "SOL/EUR"]
    assert d.kick(["BTC/EUR", "SOL/EUR"], NOW + 60_000) is False      # not due yet
    await d.aclose()
    assert c.closed


async def test_a_failing_endpoint_is_counted_not_raised_and_old_numbers_are_not_served_forever():
    ok = StubFutures()
    d = LiveDerivs(ok, refresh_s=600)
    d.kick(["BTC/EUR"], NOW)
    await d._task
    assert d("BTC/EUR", NOW) is not None
    # three refresh periods without a successful refresh: the hook goes silent
    assert d("BTC/EUR", NOW + 3 * 600_000 + 1) is None
    bad = LiveDerivs(StubFutures(fail=True), refresh_s=600)
    bad.kick(["BTC/EUR"], NOW)
    await bad._task                                          # must not raise
    assert bad.errors == 1 and "boom" in bad.last_error
    assert bad("BTC/EUR", NOW) is None


async def test_a_timeout_is_an_error_not_a_hang():
    d = LiveDerivs(StubFutures(delay=5.0), timeout_s=0.05)
    d.kick(["BTC/EUR"], NOW)
    await d._task
    assert d.errors == 1 and d.last_ok_ms == 0


# ---------------------------------------------------------------------------------------------------- wiring through the real factory
import dataclasses as dc                                      # noqa: E402
from types import SimpleNamespace                             # noqa: E402

from tests.test_factory import StubPublic, cfg_in, stubs      # noqa: E402,F401  (stubs: autouse fixture replacing the exchange clients)
from uqai.ops import factory                                  # noqa: E402
from uqai.ops.factory import build_runtime                    # noqa: E402
from uqai.types import Mode                                   # noqa: E402


class KrakenNamed(StubPublic):
    caps = SimpleNamespace(name="kraken")                     # looks like Kraken to the factory; still no network (stub)


async def _paper_rt(tmp_path, monkeypatch, **runtime):
    monkeypatch.setattr(factory, "public_adapter", lambda name, timeout_s=15.0: KrakenNamed({}))
    base = cfg_in(tmp_path)
    c = dc.replace(base, runtime=dc.replace(base.runtime, use_websocket=False, **runtime))
    return await build_runtime(c, Mode.PAPER, scan=False)


async def test_paper_runtime_gets_the_derivatives_hook_and_closes_it(tmp_path, monkeypatch):
    rt = await _paper_rt(tmp_path, monkeypatch)
    assert isinstance(rt.derivs, LiveDerivs)
    assert rt.stack.cycle.derivs is rt.derivs                 # the same object the cycle calls for every snapshot
    assert rt.status()["health"]["derivs"]["symbols"] == []   # nothing fetched yet, and nothing invented
    await rt.stop("test")
    rt.db.close()


async def test_the_feed_can_be_switched_off(tmp_path, monkeypatch):
    rt = await _paper_rt(tmp_path, monkeypatch, use_derivs_data=False)
    assert rt.derivs is None and rt.stack.cycle.derivs is None
    await rt.stop("test")
    rt.db.close()
