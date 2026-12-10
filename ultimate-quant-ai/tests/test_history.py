"""Historical download + validation: what is accepted into a backtest, and what is refused instead of silently patched."""
from __future__ import annotations

from types import SimpleNamespace

import pandas as pd
import pytest

from tests.test_cycle_backtest import START, _hot
from uqai.data.db import Database
from uqai.data.history import analyse, build_timeframes, download_5m, load_timeframes
from uqai.timeframes import index_ms

H4 = 4 * 3_600_000


@pytest.fixture(scope="module")
def clean():
    return _hot(3, 3600, 100.0)["5m"]                                           # 12.5 days of 5m candles, aligned


def test_clean_series_is_usable(clean):
    rep = analyse("fake", "BTC/EUR", clean)
    assert rep.usable and rep.rows == len(clean) and rep.gaps == 0 and rep.missing_bars == 0 and not rep.problems
    assert rep.first_ms == int(index_ms(clean.index)[0]) and rep.last_ms == int(index_ms(clean.index)[-1])


def test_empty_series_is_refused():
    rep = analyse("fake", "BTC/EUR", pd.DataFrame())
    assert not rep.usable and "no candles" in rep.problems[0]


def test_a_few_holes_are_counted_but_many_are_a_problem(clean):
    few = clean.drop(clean.index[[100, 101, 500]])
    rep = analyse("fake", "BTC/EUR", few)
    assert rep.gaps == 2 and rep.missing_bars == 3 and rep.usable            # 0.08 %: quiet-market holes are tolerated and REPORTED
    many = clean.drop(clean.index[1000:1200])                                # 200 consecutive bars gone (> 2 %)
    rep = analyse("fake", "BTC/EUR", many)
    assert rep.missing_bars == 200 and not rep.usable and any("holes" in p for p in rep.problems)


def test_malformed_candles_are_reported_not_repaired(clean):
    bad = clean.copy()
    bad.iloc[50, bad.columns.get_loc("high")] = bad.iloc[50]["low"] - 1.0   # high below low: impossible
    rep = analyse("fake", "BTC/EUR", bad)
    assert not rep.usable and rep.problems
    assert bad.iloc[50]["high"] < bad.iloc[50]["low"], "the data must not have been modified"


def test_higher_timeframes_are_exact_aggregates_of_the_5m_bars(clean):
    tfs = build_timeframes(clean)
    assert set(tfs) == {"5m", "15m", "1h", "4h"}
    first = clean.iloc[:3]
    b = tfs["15m"].iloc[0]
    assert b["open"] == first["open"].iloc[0] and b["close"] == first["close"].iloc[-1]
    assert b["high"] == first["high"].max() and b["low"] == first["low"].min() and b["volume"] == pytest.approx(first["volume"].sum())
    assert tfs["1h"]["volume"].sum() <= clean["volume"].sum() + 1e-6          # nothing invented; an incomplete last bar may be dropped


async def test_download_is_aligned_to_complete_4h_bars_and_stored(clean, tmp_path):
    ms = index_ms(clean.index)
    calls = []

    async def candles_range(symbol, tf, start_ms, end_ms):
        calls.append((symbol, tf, start_ms, end_ms))
        return clean                                                         # deliberately returns MORE than asked: the function must cut it

    ad = SimpleNamespace(caps=SimpleNamespace(name="fake"), candles_range=candles_range)
    end = int(ms[-1]) + 5 * 60_000 + 1_234                                   # "now", not on any boundary
    db = Database(tmp_path / "h.db")
    df, rep = await download_5m(ad, "BTC/EUR", 5, db, end_ms=end)
    boundary = end - end % H4
    assert calls == [("BTC/EUR", "5m", boundary - 5 * 86_400_000, boundary)]
    got = index_ms(df.index)
    assert got.min() >= boundary - 5 * 86_400_000 and got.max() < boundary, "only bars inside the window, ending on a COMPLETE 4h boundary"
    assert rep.stored == len(df) > 0 and rep.usable
    again = load_timeframes(db, "fake", "BTC/EUR")
    assert len(again["5m"]) == len(df) and {"15m", "1h", "4h"} <= set(again)
    db.close()


# ---------------------------------------------------------------------------------------------------------------------- V2: no-trade bars
def _bars(opens_min: list[int]) -> "pd.DataFrame":
    import pandas as pd
    idx = pd.to_datetime([1_700_000_000_000 - (1_700_000_000_000 % 300_000) + m * 60_000 for m in opens_min], unit="ms", utc=True)
    px = [100.0 + i for i in range(len(idx))]
    return pd.DataFrame({"open": px, "high": [p + 1 for p in px], "low": [p - 1 for p in px], "close": px, "volume": [1.0] * len(idx)}, index=idx)


def test_fill_no_trade_bars_makes_flat_zero_volume_bars_and_counts_them():
    from uqai.data.history import active_share, fill_no_trade_bars
    df = _bars([0, 5, 20, 25])                                   # slots 10 and 15 are missing
    assert active_share(df) == 4 / 6
    out, n = fill_no_trade_bars(df)
    assert n == 2 and len(out) == 6
    gap = out.iloc[2:4]
    assert (gap["volume"] == 0).all()
    assert (gap["open"] == gap["high"]).all() and (gap["high"] == gap["low"]).all() and (gap["low"] == gap["close"]).all()
    assert (gap["close"] == df["close"].iloc[1]).all()           # last traded price carried, never a new price
    assert active_share(out) == 1.0


def test_fill_no_trade_bars_leaves_long_outages_as_holes():
    from uqai.data.history import fill_no_trade_bars
    df = _bars([0, 5, 5 + 5 * 50])                                # 49 slots missing: longer than the 36-slot limit
    out, n = fill_no_trade_bars(df, max_run_bars=36)
    assert n == 0 and len(out) == 3                               # real outage: stays visible to the quality checks
    out2, n2 = fill_no_trade_bars(df, max_run_bars=60)
    assert n2 == 49 and len(out2) == 52
