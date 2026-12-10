"""Data layer: quality engine, SQLite store, counters, backup."""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from uqai.data.db import CandleStore, Database
from uqai.data.quality import check_book, check_candles, compare_prices, timeframe_consistency
from uqai.synthetic import gen_candles
from uqai.timeframes import index_ms, tf_ms

NOW = 1_700_000_000_000 + 400 * 60_000


def good(n=300):
    return gen_candles(n, "1m", start_ms=NOW - n * 60_000, seed=2)


def test_clean_data_passes():
    r = check_candles(good(), "1m", NOW)
    assert r.ok and r.score > 0.9 and not r.critical


def test_stale_feed_blocks():
    r = check_candles(good(), "1m", NOW + 10 * 60_000)
    assert not r.ok and any("stale" in c for c in r.critical)


def test_future_candle_and_gaps_and_duplicates_and_bad_ohlc():
    df = good()
    assert any("future" in c for c in check_candles(df, "1m", NOW - 30 * 60_000).critical)
    gap = df.drop(df.index[-40])
    assert any("missing" in c for c in check_candles(gap, "1m", NOW).critical)
    dup = pd.concat([df, df.iloc[[-1]]])
    assert any("duplicate" in c for c in check_candles(dup, "1m", NOW).critical)
    bad = df.copy()
    bad.iloc[-5, bad.columns.get_loc("high")] = bad["low"].iloc[-5] - 1
    assert any("inconsistent OHLC" in c for c in check_candles(bad, "1m", NOW).critical)
    neg = df.copy()
    neg.iloc[-3, neg.columns.get_loc("close")] = -1
    assert any("non-positive" in c for c in check_candles(neg, "1m", NOW).critical)


def test_price_spike_nan_and_too_short():
    df = good()
    spike = df.copy()
    spike.iloc[-4, spike.columns.get_loc("close")] *= 1.4
    assert any("jump" in c for c in check_candles(spike, "1m", NOW).critical)
    nan = df.copy()
    nan.iloc[-2, 0] = np.nan
    assert any("NaN" in c for c in check_candles(nan, "1m", NOW).critical)
    assert any("candles (<" in c for c in check_candles(df.iloc[:20], "1m", NOW).critical)


def test_book_and_cross_venue_and_timeframe_desync():
    assert check_book(True, "", 1.0, 5.0, 0.05, 0.3).ok
    assert not check_book(False, "crossed book", 1.0, 5.0, 0.05, 0.3).ok
    assert not check_book(True, "", 20.0, 5.0, 0.05, 0.3).ok
    assert check_book(True, "", 1.0, 5.0, 0.9, 0.3).score < 1.0                       # wide spread only lowers the score
    ok = compare_prices({"a": 100.0, "b": 100.1, "c": 99.95})
    assert ok.ok and ok.max_dev_bps < 20
    bad = compare_prices({"a": 100.0, "b": 100.1, "c": 106.0})
    assert not bad.ok and bad.outlier == "c"
    f = {"1m": good(), "5m": good().assign(close=lambda d: d["close"] * 1.05)}
    assert not timeframe_consistency(f).ok


def test_store_roundtrip_is_idempotent_and_ms_exact(db):
    cs = CandleStore(db)
    df = good(50)
    assert cs.save("kraken", "BTC/EUR", "1m", df) == 50
    cs.save("kraken", "BTC/EUR", "1m", df)                                            # re-save: upsert, no duplicates
    back = cs.load("kraken", "BTC/EUR", "1m")
    assert len(back) == 50
    assert (index_ms(back.index) == index_ms(df.index)).all()
    np.testing.assert_allclose(back["close"].to_numpy(), df["close"].to_numpy())
    assert cs.latest_ts("kraken", "BTC/EUR", "1m") == int(index_ms(df.index)[-1])
    part = cs.load("kraken", "BTC/EUR", "1m", start_ms=int(index_ms(df.index)[10]), end_ms=int(index_ms(df.index)[20]))
    assert len(part) == 10
    assert cs.load("kraken", "ETH/EUR", "1m").empty


def test_kv_counter_audit_backup_and_persistence(tmp_path):
    p = tmp_path / "a.db"
    d = Database(p)
    d.kv_set("state", {"mode": "PAPER", "x": [1, 2]})
    assert d.kv_get("state") == {"mode": "PAPER", "x": [1, 2]} and d.kv_get("nope", 5) == 5
    assert [d.next_counter("userref") for _ in range(3)] == [1, 2, 3]
    d.audit("operator", "live.authorize", {"ttl": 1})
    assert d.query("SELECT action FROM audit")[0]["action"] == "live.authorize"
    b = d.backup(tmp_path / "bk" / "b.db")
    d.close()
    d2 = Database(p)                                                                  # restart: state and counters survive
    assert d2.kv_get("state")["mode"] == "PAPER" and d2.next_counter("userref") == 4
    d3 = Database(b)
    assert d3.kv_get("state")["mode"] == "PAPER" and d3.integrity_ok()
