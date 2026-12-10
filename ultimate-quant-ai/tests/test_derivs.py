"""Derivatives data layer: Kraken Futures public series -> causal DerivStats (no network: httpx mock transport)."""
from __future__ import annotations

import json

import httpx
import numpy as np
import pandas as pd
import pytest

from uqai.data.derivs import DerivHistory, DerivSeries, perp_symbol
from uqai.exchanges.kraken_futures import KrakenFuturesData, _frame

H = 3600
T0 = 1_700_000_000 - (1_700_000_000 % H)          # an hour boundary, in seconds


def test_perp_symbol_maps_known_perps_only():
    known = {"PF_XBTUSD", "PF_SOLUSD"}
    assert perp_symbol("BTC/EUR", known) == "PF_XBTUSD"          # BTC is XBT on Kraken Futures
    assert perp_symbol("SOL/EUR", known) == "PF_SOLUSD"
    assert perp_symbol("HYPE/EUR", known) is None                # no perp -> no guess
    assert perp_symbol("ETH/EUR", set()) is None


def test_frame_parsers():
    ts = [T0, T0 + H]
    oi = _frame("open-interest", ts, [[["1", "3", "0.5", "2"], ["2", "4", "1", "3"]]])
    assert list(oi.columns) == ["o", "h", "l", "c"] and oi["c"].tolist() == [2.0, 3.0]
    liq = _frame("liquidation-volume", ts, [["0.5", "7"]])
    assert list(liq.columns) == ["v"] and liq["v"].tolist() == [0.5, 7.0]          # ONE series: no long/short split is published
    ls = _frame("long-short-info", ts, [{"longCount": [1, 2], "shortCount": [3, 4], "longPercent": ["25", "33"], "shortPercent": ["75", "67"], "ratio": ["0.3", "0.5"]}])
    assert ls["longCount"].tolist() == [1.0, 2.0]
    assert str(oi.index.tz) == "UTC"


def _series(n_hours: int = 24 * 40, spike_at: int | None = None) -> DerivSeries:
    idx = pd.to_datetime([T0 + i * H for i in range(n_hours)], unit="s", utc=True)
    rel = np.sin(np.arange(n_hours) / 10.0) * 1e-5
    funding = pd.DataFrame({"rate": rel * 100, "rel": rel}, index=idx)
    c = 1000.0 + np.arange(n_hours, dtype=float)
    oi = pd.DataFrame({"o": c, "h": c, "l": c, "c": c}, index=idx)
    v = np.full(n_hours, 1.0)
    if spike_at is not None:
        v[spike_at] = 50.0
    liq = pd.DataFrame({"v": v}, index=idx)
    return DerivSeries(funding=funding, oi=oi, liq=liq, perp="PF_TESTUSD")


def test_stats_at_is_causal_for_open_interest():
    h = DerivHistory({"X/EUR": _series()})
    k = 100
    # exactly when bar k closes (bar_ts + 1h) its value is usable; one millisecond earlier it is not
    ready = (T0 + (k + 1) * H) * 1000
    assert h.stats_at("X/EUR", ready).open_interest == pytest.approx(1000.0 + k)
    assert h.stats_at("X/EUR", ready - 1).open_interest == pytest.approx(1000.0 + k - 1)
    assert h.stats_at("X/EUR", ready).oi_change_1h_pct == pytest.approx(100.0 * (1000.0 + k) / (1000.0 + k - 1) - 100.0)


def test_funding_uses_only_rates_at_least_an_hour_old_and_scales_to_8h():
    s = _series()
    h = DerivHistory({"X/EUR": s})
    k = 600
    now = (T0 + k * H) * 1000
    st = h.stats_at("X/EUR", now)
    assert st.funding_rate == pytest.approx(float(s.funding["rel"].iloc[k - 1]) * 8.0)      # point k is NOT yet usable at the instant it is stamped
    assert 0.0 <= st.funding_pctile <= 1.0


def test_liquidation_spike_against_trailing_median_and_never_future():
    h = DerivHistory({"X/EUR": _series(spike_at=500)})
    before = h.stats_at("X/EUR", (T0 + 500 * H) * 1000)                  # the spiking hour has not closed yet
    after = h.stats_at("X/EUR", (T0 + 501 * H) * 1000)
    assert before.liq_long_usd_15m == pytest.approx(1.0)
    assert after.liq_long_usd_15m == pytest.approx(50.0) and after.liq_baseline_usd_15m == pytest.approx(1.0)
    assert after.liq_window_min == 60                                      # honest bucket width, whatever the field names say
    assert after.liq_long_usd_15m == after.liq_short_usd_15m               # no side published: both carry the total


def test_unknown_symbol_and_short_history_give_none_not_invented_values():
    h = DerivHistory({"X/EUR": _series(n_hours=20)})
    assert h.stats_at("NOPE/EUR", T0 * 1000) is None
    st = h.stats_at("X/EUR", (T0 + 19 * H) * 1000)
    assert st.funding_pctile is None                                       # fewer than 48 points of history
    assert st.liq_baseline_usd_15m is None                                     # fewer than 24 buckets


def _mock_client(handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


async def test_analytics_pages_through_more_and_keeps_order():
    calls: list[dict] = []

    def handler(req: httpx.Request) -> httpx.Response:
        q = dict(req.url.params)
        calls.append(q)
        since = int(q["since"])
        if since == T0:
            body = {"result": {"timestamp": [T0, T0 + H], "data": ["1", "2"], "more": True}}
        else:
            body = {"result": {"timestamp": [T0 + 2 * H], "data": ["3"], "more": False}}
        return httpx.Response(200, json=body)

    c = KrakenFuturesData(_mock_client(handler), rate=1000, burst=1000)
    df = await c.analytics("PF_XBTUSD", "liquidation-volume", T0, T0 + 10 * H)
    assert df["v"].tolist() == [1.0, 2.0, 3.0] and len(calls) == 2
    assert int(calls[1]["since"]) == T0 + 2 * H                              # continues after the last point, no gap and no overlap
    with pytest.raises(ValueError):
        await c.analytics("PF_XBTUSD", "bogus", T0, T0 + H)


async def test_funding_history_parse_and_perps_filter():
    def handler(req: httpx.Request) -> httpx.Response:
        if "historicalfundingrates" in req.url.path:
            return httpx.Response(200, json={"rates": [{"timestamp": "2026-01-01T00:00:00.000Z", "fundingRate": 0.5, "relativeFundingRate": 1e-5},
                                                       {"timestamp": "2026-01-01T01:00:00.000Z", "fundingRate": -0.2, "relativeFundingRate": -4e-6}]})
        return httpx.Response(200, json={"instruments": [{"symbol": "PF_XBTUSD", "tradeable": True}, {"symbol": "PI_XBTUSD", "tradeable": True},
                                                         {"symbol": "PF_OLDUSD", "tradeable": False}]})

    c = KrakenFuturesData(_mock_client(handler), rate=1000, burst=1000)
    f = await c.funding_history("PF_XBTUSD")
    assert f["rel"].tolist() == [1e-5, -4e-6] and f.index.is_monotonic_increasing
    assert set(await c.perps()) == {"PF_XBTUSD"}
    json.dumps(f["rel"].tolist())
