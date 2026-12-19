"""FlowProvider: REST-polled order-book + tape statistics. Real exchange data is replaced by a scripted book; what is verified is the HANDLING
(freshness, inconsistent books, partial failures, audit trail, effect on strategy availability), not any predictive value of the statistics."""
from __future__ import annotations

import pytest

from tests.test_cycle_backtest import CHEAP
from tests.test_runtime import SYMS, WARM, Bot, ReplayData, data  # noqa: F401 - `data` is a fixture
from uqai.config import Config
from uqai.exchanges.paper import PaperExchange
from uqai.risk.killswitch import KillSwitch
from uqai.analysis.orderflow import FlowSummary
from uqai.cycle import build_stack
from uqai.data.db import Database
from uqai.ops.flow import FlowProvider, describe
from uqai.ops.runtime import MarketFeed, Runtime
from uqai.types import Mode


class ScriptedBook:
    def __init__(self, clock):
        self.clock, self.fail, self.crossed = clock, set(), set()

    async def order_book(self, symbol, depth=25):
        if symbol in self.fail:
            raise ConnectionError("book endpoint down")
        if symbol in self.crossed:
            return [(101.0, 5.0)], [(100.0, 5.0)], self.clock()
        bids = [(100.0 - 0.01 * (i + 1), 20.0 + i) for i in range(depth)]       # heavier bid side
        asks = [(100.0 + 0.01 * (i + 1), 5.0 + i) for i in range(depth)]
        return bids, asks, self.clock()

    async def recent_trades(self, symbol, since_ms=None):
        now = self.clock()
        return [(now - 10_000 * i, 100.0, 1.0, "b" if i % 3 else "s") for i in range(1, 25)]       # 2/3 aggressive buys


@pytest.fixture
def clock():
    box = {"now": 1_700_000_000_000}
    f = lambda: box["now"]                                                       # noqa: E731
    f.box = box
    return f


async def test_fresh_summary_carries_its_age_and_reflects_the_book_and_tape(clock):
    fp = FlowProvider(ScriptedBook(clock))
    await fp.refresh(["BTC/EUR"], clock())
    f = fp("BTC/EUR", clock())
    assert isinstance(f, FlowSummary) and f.age_s == 0.0
    assert f.book.consistent and f.obi_mean > 0.3, "bid side is heavier"
    assert f.flow_300s.buy_ratio > 0.55 and f.flow_300s.n >= 20
    assert fp("ETH/EUR", clock()) is None, "never polled: nothing to offer"
    assert fp("BTC/EUR", clock() + 60_000).age_s == pytest.approx(60.0)


async def test_stale_flow_is_withheld_never_reused(clock):
    fp = FlowProvider(ScriptedBook(clock), max_age_s=120)
    await fp.refresh(["BTC/EUR"], clock())
    assert fp("BTC/EUR", clock() + 119_000) is not None
    assert fp("BTC/EUR", clock() + 121_000) is None
    assert fp("BTC/EUR", clock() - 5_000) is None, "a clock that went backwards must not yield a 'negative age' sample"


async def test_inconsistent_book_is_withheld_and_drops_the_previous_sample(clock):
    book = ScriptedBook(clock)
    fp = FlowProvider(book)
    await fp.refresh(["BTC/EUR"], clock())
    assert fp("BTC/EUR", clock()) is not None
    book.crossed.add("BTC/EUR")
    clock.box["now"] += 60_000
    await fp.refresh(["BTC/EUR"], clock())
    assert fp("BTC/EUR", clock()) is None
    assert "inconsistent" in fp.errors["BTC/EUR"]


async def test_one_failing_symbol_does_not_stop_the_others_and_recovers(clock):
    book = ScriptedBook(clock)
    book.fail.add("BTC/EUR")
    fp = FlowProvider(book)
    await fp.refresh(["BTC/EUR", "ETH/EUR"], clock())
    assert fp("BTC/EUR", clock()) is None and "ConnectionError" in fp.errors["BTC/EUR"]
    assert fp("ETH/EUR", clock()) is not None
    book.fail.clear()
    clock.box["now"] += 60_000
    await fp.refresh(["BTC/EUR", "ETH/EUR"], clock())
    assert fp("BTC/EUR", clock()) is not None and "BTC/EUR" not in fp.errors


async def test_every_used_sample_is_logged_for_reconstruction(clock):
    db = Database(":memory:")
    fp = FlowProvider(ScriptedBook(clock), db)
    for _ in range(3):
        await fp.refresh(["BTC/EUR"], clock())
        clock.box["now"] += 60_000
    rows = db.query("SELECT * FROM flow_log WHERE symbol='BTC/EUR' ORDER BY ts")
    assert len(rows) == 3 and rows[0]["obi5"] > 0 and 0.5 < rows[0]["buy_ratio"] <= 1.0
    db.close()


def test_describe_is_plain_data_or_none(clock):
    assert describe(None, "BTC/EUR", clock()) is None
    fp = FlowProvider(ScriptedBook(clock))
    assert describe(fp, "BTC/EUR", clock()) == {"available": False, "error": None}


# ------------------------------------------------------------------------------------------ effect on the running bot
class FlowBot(Bot):
    def __init__(self, tmp_path, rd, flow):
        self.cfg, self.rd = Config(), rd
        self.db = Database(tmp_path / "bot.db")
        self.kill = KillSwitch(tmp_path / "KILL", self.db)
        self.px = PaperExchange(list(CHEAP.values()), cash=300.0, seed=1)
        self.stack = build_stack(self.cfg, self.db, self.px, CHEAP, mode=Mode.PAPER, kill=self.kill, clock=lambda: rd.now, now_ms=rd.now, symbols=SYMS, stat_source="paper", flow=flow)
        self.rt = Runtime(self.cfg, self.db, Mode.PAPER, self.stack, MarketFeed(rd, SYMS), SYMS, self.kill, paper=self.px, clock=lambda: rd.now, flow=flow)


def order_flow_row(bot):
    return next(r for r in bot.rt.stack.allocator.snapshot(None) if r["strategy"] == "order_flow")


async def test_order_flow_strategy_is_unblocked_only_while_real_flow_data_is_fresh(tmp_path, data):         # noqa: F811
    rd = ReplayData(data)
    rd.now = WARM
    book = ScriptedBook(lambda: rd.now)
    flow = FlowProvider(book, max_age_s=100)
    bot = FlowBot(tmp_path, rd, flow)
    assert await bot.rt.start()
    await bot.tick(2)
    assert order_flow_row(bot)["state"] != "DISABLED", order_flow_row(bot)["reason"]
    view = bot.rt.view(rd.now)
    assert view["markets"]["BTC/EUR"]["flow"]["available"] is True
    book.fail.update(SYMS)                                                       # the book endpoint goes down: after max_age the data is stale
    await bot.tick(3)
    row = order_flow_row(bot)
    assert row["state"] == "DISABLED" and "book" in row["reason"], row
    assert bot.rt.view(rd.now)["markets"]["BTC/EUR"]["flow"]["available"] is False
    bot.db.close()


async def test_a_dead_flow_endpoint_never_breaks_the_trading_cycle(tmp_path, data):                         # noqa: F811
    rd = ReplayData(data)
    rd.now = WARM
    book = ScriptedBook(lambda: rd.now)
    book.fail.update(SYMS)
    bot = FlowBot(tmp_path, rd, FlowProvider(book))
    assert await bot.rt.start()
    r = await bot.tick(3)
    assert set(r["decisions"]) == set(SYMS) and bot.rt.health.consecutive_errors == 0
    bot.db.close()
