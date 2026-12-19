"""Long candle memory: keeps what the robot saw, grows daily, never invents a candle, never lets a short 5m history corrupt a simulation."""
from __future__ import annotations

import asyncio
import types

import pandas as pd
import pytest

from tests.conftest import BTC
from tests.test_cli import home, run   # noqa: F401  (fixture + helper)
from tests.test_runtime import bot, data   # noqa: F401
from uqai.backtest.research import collect_signals
from uqai.config import Config, ConfigError, RuntimeConfig
from uqai.data.db import CandleStore, Database
from uqai.data.history import build_timeframes
from uqai.data.memory import DAY_MS, CandleMemory
from uqai.synthetic import gen_candles
from uqai.timeframes import index_ms

T0 = 1_700_000_000_000
H = 3_600_000


def frames(days, start=T0, seed=3):
    df5 = gen_candles(n=int(days * 288), tf="5m", start_ms=start, seed=seed, vol=0.002)
    return build_timeframes(df5, ("15m", "1h", "4h"))


def mem(db=None, keep=60.0):
    return CandleMemory(db or Database(":memory:"), "kraken", keep)


def test_record_keeps_every_closed_candle_once_and_only_writes_what_is_new():
    m = mem()
    f = frames(12)
    assert m.record("BTC/EUR", f) > 0
    n1 = m.db.one("SELECT COUNT(*) n FROM candles")["n"]
    assert m.record("BTC/EUR", f) <= 4                                          # same data: only the last bar of each timeframe is rewritten
    assert m.db.one("SELECT COUNT(*) n FROM candles")["n"] == n1                # nothing duplicated
    longer = frames(13)
    m.record("BTC/EUR", longer)
    assert m.db.one("SELECT COUNT(*) n FROM candles WHERE tf='5m'")["n"] == len(longer["5m"])      # it simply grew


def test_frames_returns_only_symbols_with_enough_history_and_says_why_not():
    m = mem()
    m.record("BTC/EUR", frames(25))
    m.record("ETH/EUR", frames(3))                                              # far too short for the indicators
    out, notes = m.frames(["BTC/EUR", "ETH/EUR", "SOL/EUR"], T0 + 25 * DAY_MS, days=10)
    assert list(out) == ["BTC/EUR"] and "ETH/EUR" in notes["skipped"] and "SOL/EUR" in notes["skipped"]
    assert set(out["BTC/EUR"]) == {"5m", "15m", "1h", "4h"} and notes["days_5m"]["BTC/EUR"] > 10


def test_frames_does_not_invent_or_look_ahead():
    m = mem()
    f = frames(25)
    m.record("BTC/EUR", f)
    out, _ = m.frames(["BTC/EUR"], T0 + 25 * DAY_MS, days=10)
    got = out["BTC/EUR"]["5m"]
    assert set(index_ms(got.index)) <= set(index_ms(f["5m"].index))             # every candle returned was really stored
    assert (got.loc[got.index[0]:]["close"].to_numpy() == f["5m"].loc[got.index[0]:]["close"].to_numpy()).all()


def test_older_history_from_another_venue_is_stitched_before_our_own_first_candle_and_the_seam_is_reported():
    m = mem()
    old = frames(40, start=T0)                                                   # 40 days from another venue
    own_start = T0 + 30 * DAY_MS
    own = frames(10, start=own_start, seed=9)                                     # our own last 10 days
    for tf, df in old.items():
        m.store.save("coinbase", "BTC/EUR", tf, df)
    m.record("BTC/EUR", own)
    out, notes = m.frames(["BTC/EUR"], T0 + 40 * DAY_MS, days=30)
    five = out["BTC/EUR"]["5m"]
    ms = index_ms(five.index)
    assert notes["seams"]["BTC/EUR"]["venue"] == "coinbase" and notes["seams"]["BTC/EUR"]["seam_ms"] == own_start
    assert (ms[1:] > ms[:-1]).all()                                               # strictly increasing: no duplicate across the seam
    assert (ms[ms >= own_start] == index_ms(own["5m"].index)).all()               # from the seam on it is OUR data, untouched


def test_prune_removes_old_candles_only():
    m = mem(keep=30.0)
    m.record("BTC/EUR", frames(40))
    now = T0 + 40 * DAY_MS
    assert m.prune(now) > 0
    first = m.db.one("SELECT MIN(ts) t FROM candles")["t"]
    assert first >= now - 30 * DAY_MS


def test_backfill_stores_5m_and_the_derived_timeframes_under_the_source_venue():
    m = mem()
    f5 = frames(20)["5m"]

    class FakeVenue:
        caps = types.SimpleNamespace(name="coinbase")

        async def candles_range(self, symbol, tf, start, end):
            return f5[(index_ms(f5.index) >= start) & (index_ms(f5.index) < end)]
    r = asyncio.run(m.backfill(FakeVenue(), "BTC/EUR", 18, end_ms=T0 + 20 * DAY_MS))
    assert r["venue"] == "coinbase" and r["bars_5m"] > 4000 and not r["problems"]
    tfs = {x["tf"] for x in m.db.query("SELECT DISTINCT tf FROM candles WHERE exchange='coinbase'")}
    assert tfs == {"5m", "15m", "1h", "4h"}


def test_a_short_5m_history_is_never_judged_against_the_wrong_candles():
    """Regression: with 15m/1h going back 30 days but 5m only 3 days, steps before the 5m data started were resolved against the FIRST 5m candles."""
    f = frames(30)
    short5 = f["5m"].iloc[-3 * 288:]
    c = {"BTC/EUR": {**f, "5m": short5}}
    out = collect_signals(Config(), {"BTC/EUR": BTC}, c)
    first5 = int(index_ms(short5.index)[0])
    assert len(out) == 0 or int(out["ts"].min()) >= first5


# ------------------------------------------------------------------------------------------ inside the running robot
async def test_the_running_robot_remembers_closed_candles_and_a_memory_failure_never_stops_trading(bot):
    rt = bot.rt
    await bot.tick(3)
    cov = rt.memory.coverage(["BTC/EUR"])
    assert {r["tf"] for r in cov} == {"5m", "15m", "1h", "4h"} and all(r["venue"] == "kraken" for r in cov)
    last5 = max(r["last_ms"] for r in cov if r["tf"] == "5m")
    assert last5 + 5 * 60_000 <= bot.rd.now                                        # a candle that was still forming is never kept

    def boom(*a, **k):
        raise RuntimeError("disk full")
    rt.memory.record = boom
    assert (await bot.tick(2)) is not None                                          # trading carries on


# ------------------------------------------------------------------------------------------ config and CLI
def test_memory_settings_are_validated():
    assert RuntimeConfig().memory_enabled and RuntimeConfig().auto_learn_days == 30.0
    with pytest.raises(ConfigError):
        RuntimeConfig(memory_keep_days=30.0, auto_learn_days=30.0).validate()       # no room for the indicator warm-up
    with pytest.raises(ConfigError):
        RuntimeConfig(auto_learn_max_symbols=40).validate()


def test_memory_status_command_reads_only_and_reports_plainly(home, capsys):    # noqa: F811
    base = ["--config", str(home / "config" / "uqai.toml")]
    assert run(*base, "memory", "status") == 0
    assert "Memoire vide" in capsys.readouterr().out
    db = Database(home / "var" / "uqai.db")
    assert db.one("SELECT COUNT(*) n FROM candles")["n"] == 0                       # reading creates nothing
    db.close()


def test_memory_backfill_only_accepts_other_public_venues(home, capsys):     # noqa: F811
    base = ["--config", str(home / "config" / "uqai.toml")]
    from uqai import cli
    with pytest.raises(SystemExit):                                                 # kraken only serves ~2.5 days of 5m: not offered as a source
        cli.main([*base, "memory", "backfill", "--venue", "kraken"])
