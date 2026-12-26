"""Runtime: the loop that ties data feed, engines and housekeeping together.

Everything runs against a deterministic REPLAY of synthetic candles (no network). That proves the orchestration: restart recovery, kill switch,
pause flag, survival of feed outages and cycle errors, and the refusal to start live with an unsafe key. It says nothing about market edge.
"""
from __future__ import annotations

import asyncio
import dataclasses

import pytest

from tests.conftest import BTC, ETH
from tests.test_cycle_backtest import CHEAP, START, _hot
from uqai.config import Config
from uqai.cycle import build_stack
from uqai.data.db import Database
from uqai.exchanges.base import PermissionReport, Ticker
from uqai.exchanges.paper import PaperExchange
from uqai.ops.runtime import MarketFeed, Runtime
from uqai.risk.engine import OrderIntent
from uqai.risk.killswitch import KillSwitch
from uqai.timeframes import index_ms
from uqai.types import Action, Mode

SYMS = ["BTC/EUR", "ETH/EUR"]
BAR = 300_000
WARM = START + 2800 * BAR                       # > 210 hourly bars of history before the first step


class ReplayData:
    """A public-data source that only knows candles up to `now` (the still-forming candle is included on purpose: the feed must drop it)."""

    def __init__(self, candles):
        self.c, self.now, self.fail, self.qv = candles, 0, False, 5_000_000.0

    async def candles(self, symbol, tf, since_ms=None, limit=None):
        if self.fail:
            raise ConnectionError("simulated data outage")
        df = self.c[symbol][tf]
        out = df[index_ms(df.index) <= self.now]
        return out.iloc[-limit:] if limit else out

    async def tickers(self, symbols):
        if self.fail:
            raise ConnectionError("simulated data outage")
        out = {}
        for s in symbols:
            df = self.c[s]["5m"]
            d = df[index_ms(df.index) + BAR <= self.now]
            px = float(d["close"].iloc[-1])
            out[s] = Ticker(s, px * 0.9997, px * 1.0003, px, self.qv, self.now, open_24h=px)
        return out


@pytest.fixture(scope="module")
def data():
    return {"BTC/EUR": _hot(21, 3600, 30_000.0), "ETH/EUR": _hot(22, 3600, 2_000.0)}


class Bot:
    """One 'process': db file + kill flag on disk, everything else rebuilt from scratch, exactly like a restart."""

    def __init__(self, tmp_path, rd, cfg=None, mode=Mode.PAPER, px=None, cash=300.0):
        self.cfg = cfg or Config()
        self.rd = rd
        self.db = Database(tmp_path / "bot.db")
        self.kill = KillSwitch(tmp_path / "KILL", self.db)
        self.px = px or PaperExchange(list(CHEAP.values()), cash=cash, seed=1)
        self.stack = build_stack(self.cfg, self.db, self.px, CHEAP, mode=mode, kill=self.kill, clock=lambda: rd.now, now_ms=rd.now, symbols=SYMS, stat_source="paper")
        self.rt = Runtime(self.cfg, self.db, mode, self.stack, MarketFeed(rd, SYMS), SYMS, self.kill, paper=self.px, clock=lambda: rd.now)

    async def tick(self, n=1, advance=BAR):
        out = None
        for _ in range(n):
            self.rd.now += advance
            out = await self.rt.step()
        return out


async def open_position(bot: Bot):
    """Enter through the real risk + execution path so the position carries a venue-side stop."""
    st = bot.stack
    q = (await bot.rt.feed.quotes(["BTC/EUR"]))["BTC/EUR"]
    now = bot.rd.now
    it = OrderIntent(ts=now, symbol="BTC/EUR", instrument=BTC, direction=1, entry_price=q.ask, stop=q.ask * 0.97, targets=(q.ask * 1.06,), strategy_id="trend_following",
                     spread_pct=0.06, data_age_s=1.0)
    acct = st.portfolio.account_for(BTC.market_type, st.risk.limits, st.risk.derivatives_allowed, now)
    v = st.risk.size_and_validate(it, acct)
    assert v.approved, v.reasons
    res = await st.engine.submit_entry(it, v)
    assert res.ok, res.reason
    return res


@pytest.fixture
async def bot(tmp_path, data):
    rd = ReplayData(data)
    rd.now = WARM
    b = Bot(tmp_path, rd)
    assert await b.rt.start()
    yield b
    b.db.close()


# --------------------------------------------------------------------------- a normal paper run
async def test_paper_cycle_runs_persists_and_reports(bot):
    r = await bot.tick(3)
    assert set(r["decisions"]) == set(SYMS)
    assert all(a in {x.value for x in Action} for a in r["decisions"].values())
    hb = bot.db.kv_get("runtime.heartbeat")
    assert hb["cycles"] == 3 and hb["mode"] == "PAPER"
    st = bot.rt.status()
    assert st["ready"] and st["mode"] == "PAPER" and st["health"]["cycles"] == 3 and st["health"]["consecutive_errors"] == 0
    assert st["account"]["certain"] and st["account"]["equity"] == pytest.approx(300.0)
    assert st["kill_switch"] is None and st["risk_limits_fingerprint"] == bot.cfg.risk.fingerprint()
    assert bot.db.kv_get("paper_state") and bot.db.kv_get("paper_last_fed")
    assert bot.rt.feed.fetch_count > 0 and not bot.rt.feed.errors


async def test_feed_never_exposes_the_forming_candle(bot):
    await bot.tick(1, advance=BAR // 2)                       # half way through a 5m candle
    for s in SYMS:
        for tf, df in bot.rt.feed.cache[s].items():
            assert len(df) > 0
            assert int(index_ms(df.index)[-1]) + {"5m": 300_000, "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000}[tf] <= bot.rd.now


async def test_refetches_only_when_a_new_bar_can_exist(bot):
    await bot.tick(1)
    n = bot.rt.feed.fetch_count
    bot.rd.now += 10_000                                      # 10 s later: no new 5m bar can have closed
    await bot.rt.step()
    assert bot.rt.feed.fetch_count == n


# --------------------------------------------------------------------------- restart recovery
async def test_restart_restores_account_and_leaves_the_stop_on_the_venue(tmp_path, data):
    rd = ReplayData(data)
    rd.now = WARM
    a = Bot(tmp_path, rd)
    assert await a.rt.start()
    await a.tick(2)
    await open_position(a)
    await a.tick(2)
    pos = a.stack.portfolio.positions["BTC/EUR"]
    qty, stop = pos.qty, pos.stop
    equity_before = a.stack.portfolio.account(rd.now).equity
    await a.rt.stop("test")                                    # graceful stop
    assert a.db.kv_get("paper_state")
    stops = [o for o in await a.px.open_orders() if o.purpose == "stop"] if hasattr(a.px, "open_orders") else []
    assert len(stops) == 1 and stops[0].stop_price == pytest.approx(stop)            # stopping the bot did NOT remove the protection
    a.db.close()

    rd.now += 2 * BAR                                          # the process is down for a few minutes
    b = Bot(tmp_path, rd)                                      # brand-new objects, same files
    assert await b.rt.start()
    pos2 = b.stack.portfolio.positions["BTC/EUR"]
    assert pos2.managed and pos2.qty == pytest.approx(qty) and pos2.stop == pytest.approx(stop)
    acct = b.stack.portfolio.account(rd.now)
    assert acct.certain
    assert acct.equity == pytest.approx(equity_before, rel=0.02)
    assert len([o for o in await b.px.open_orders() if o.purpose == "stop"]) == 1       # no duplicate protection
    await b.tick(2)
    assert b.rt.status()["account"]["certain"] and b.stack.portfolio.positions["BTC/EUR"].managed
    b.db.close()


async def test_restart_with_no_saved_state_starts_cold_and_cautious(tmp_path, data):
    rd = ReplayData(data)
    rd.now = WARM
    b = Bot(tmp_path, rd)
    assert await b.rt.start()
    assert b.stack.adaptive.mode.value == "CONSERVATIVE"           # a fresh process earns NORMAL, it does not start there
    b.db.close()


# --------------------------------------------------------------------------- safety controls
async def test_kill_switch_is_visible_blocks_entries_and_alerts(bot):
    await bot.tick(1)
    bot.kill.trigger("test", actor="operator", policy="block_only")
    r = await bot.tick(1)
    assert all(a not in ("LONG", "SHORT") for a in r["decisions"].values())
    st = bot.rt.status()
    assert st["kill_switch"]["reason"] == "test" and st["kill_switch"]["policy"] == "block_only"
    assert any(a["level"] == "critical" and "KILL SWITCH" in a["msg"] for a in st["alerts"])
    n = len([a for a in bot.rt.alerts if "KILL SWITCH" in a["msg"]])
    await bot.tick(2)
    assert len([a for a in bot.rt.alerts if "KILL SWITCH" in a["msg"]]) == n          # alerted once, not on every cycle


async def test_pause_flag_blocks_new_entries_only(bot):
    await open_position(bot)
    bot.db.kv_set("control.entries_paused", True)
    r = await bot.tick(2)
    assert bot.stack.cycle.entries_paused
    assert all(a not in ("LONG", "SHORT") for a in r["decisions"].values())
    assert bot.stack.portfolio.positions["BTC/EUR"].managed                 # the open position is still managed
    bot.db.kv_set("control.entries_paused", False)
    await bot.tick(1)
    assert not bot.stack.cycle.entries_paused


async def test_research_mode_never_enters(tmp_path, data):
    rd = ReplayData(data)
    rd.now = WARM
    b = Bot(tmp_path, rd, mode=Mode.RESEARCH)
    assert await b.rt.start()
    r = await b.tick(3)
    assert b.stack.cycle.entries_paused
    assert all(a not in ("LONG", "SHORT") for a in r["decisions"].values())
    assert b.db.one("SELECT COUNT(*) n FROM orders")["n"] == 0
    b.db.close()


# --------------------------------------------------------------------------- failures
async def test_data_outage_does_not_crash_and_never_enters(bot):
    await bot.tick(2)
    bot.rd.fail = True
    r = await bot.tick(3, advance=6 * 3_600_000)                  # 18 h without any data
    assert all(a not in ("LONG", "SHORT") for a in r["decisions"].values())
    st = bot.rt.status()
    assert st["health"]["feed_errors"]                           # the outage is reported
    bot.rd.fail = False
    r = await bot.tick(1)
    assert not bot.rt.feed.errors                                 # and recovers by itself


async def test_loop_survives_cycle_errors_stops_on_request_and_alerts(tmp_path, data):
    rd = ReplayData(data)
    rd.now = WARM
    cfg = dataclasses.replace(Config(), runtime=dataclasses.replace(Config().runtime, cycle_s=0.01))
    b = Bot(tmp_path, rd, cfg=cfg)
    b.rt.backoff_base_s, b.rt.backoff_max_s = 0.01, 0.02
    real = b.rt.step
    calls = {"n": 0}

    async def flaky():
        calls["n"] += 1
        if calls["n"] <= 2:
            raise RuntimeError("boom")
        rd.now += BAR
        return await real()
    b.rt.step = flaky
    await b.rt.run(max_cycles=4)
    assert calls["n"] == 4 and b.rt.health.cycles == 2           # two failures, two good cycles
    assert b.rt.health.consecutive_errors == 0
    assert any(a["level"] == "error" and "cycle failed" in a["msg"] for a in b.rt.alerts)
    assert b.rt.stop_event.is_set()                              # run() ended with a graceful stop
    b.db.close()


async def test_stop_request_ends_the_loop(tmp_path, data):
    rd = ReplayData(data)
    rd.now = WARM
    cfg = dataclasses.replace(Config(), runtime=dataclasses.replace(Config().runtime, cycle_s=30.0))
    b = Bot(tmp_path, rd, cfg=cfg)
    task = asyncio.create_task(b.rt.run())
    await asyncio.sleep(1.0)
    b.rt.stop_event.set()
    await asyncio.wait_for(task, timeout=20)                     # does not sit out the 30 s cycle sleep
    assert b.db.one("SELECT COUNT(*) n FROM audit WHERE action='stop'")["n"] == 1
    b.db.close()


# --------------------------------------------------------------------------- live gating
class _WithdrawKey(PaperExchange):
    async def check_permissions(self):
        return PermissionReport(ok_read=True, can_trade=True, can_withdraw=True, details=["key has withdrawal rights"])


class _UnknownKey(PaperExchange):
    async def check_permissions(self):
        return PermissionReport(ok_read=True, can_trade=True, can_withdraw=None, details=["could not determine"])


@pytest.mark.parametrize("cls", [_WithdrawKey, _UnknownKey])
async def test_live_refuses_to_start_with_an_unsafe_or_unverifiable_key(tmp_path, data, cls):
    rd = ReplayData(data)
    rd.now = WARM
    px = cls(list(CHEAP.values()), cash=300.0, seed=1)
    b = Bot(tmp_path, rd, mode=Mode.LIVE_SPOT, px=px)
    ok = await b.rt.start()
    assert not ok and not b.rt.ready
    assert any(a["level"] == "error" and "preflight failed" in a["msg"] for a in b.rt.alerts)
    with pytest.raises(RuntimeError):
        await b.rt.run()
    assert b.db.one("SELECT COUNT(*) n FROM orders")["n"] == 0
    b.db.close()


# --------------------------------------------------------------------------- dynamic universe (scanner wired into the loop)
async def test_universe_widens_analysis_and_never_drops_a_held_symbol(tmp_path):
    import dataclasses as dc
    from uqai.ops.universe import UniverseManager
    sol = dc.replace(ETH, symbol="SOL/EUR", native="SOLEUR", base="SOL")
    xrp = dc.replace(ETH, symbol="XRP/EUR", native="XRPEUR", base="XRP", tick_size=0.00001, min_qty=1.0)
    insts = {**CHEAP, "SOL/EUR": sol, "XRP/EUR": xrp}
    data = {"BTC/EUR": _hot(21, 3600, 30_000.0), "ETH/EUR": _hot(22, 3600, 2_000.0), "SOL/EUR": _hot(23, 3600, 100.0), "XRP/EUR": _hot(24, 3600, 0.5)}
    rd = ReplayData(data)
    rd.now = WARM
    base = Config()
    cfg = dc.replace(base, universe=dc.replace(base.universe, min_history_candles_1h=100, new_listing_quarantine_days=1, watchlist=("BTC/EUR",), max_deep_symbols=2, min_quote_volume_24h=1.0))   # ~10 days of synthetic history: this test is about widening, not about the 14-day quarantine (tests/test_scanner.py)
    rd.qv = 5_000_000.0
    db = Database(tmp_path / "bot.db")
    kill = KillSwitch(tmp_path / "KILL", db)
    px = PaperExchange(list(insts.values()), cash=300.0, seed=1)
    stack = build_stack(cfg, db, px, insts, mode=Mode.PAPER, kill=kill, clock=lambda: rd.now, now_ms=rd.now, symbols=["BTC/EUR"], stat_source="paper")
    um = UniverseManager(cfg.universe, cfg.ind, insts, rd, lambda: rd.now, watchlist=["BTC/EUR"], per_cycle=8, min_score=0.0)
    rt = Runtime(cfg, db, Mode.PAPER, stack, MarketFeed(rd, ["BTC/EUR"]), ["BTC/EUR"], kill, paper=px, clock=lambda: rd.now, universe=um)
    assert await rt.start()
    for _ in range(2):
        rd.now += BAR
        await rt.step()
    st = rt.status()
    assert "BTC/EUR" in st["active_symbols"] and 1 < len(st["active_symbols"]) <= 3        # watchlist + at most max_deep scanner picks
    for s in st["active_symbols"]:
        assert s in stack.cycle.analyzers and s in rt.feed.cache and rt.feed.cache[s]       # every analysed symbol really has an analyzer and data
    d = um.describe(rd.now)
    assert d["eligible"] == 4 and d["scanned"] >= 3 and d["top"]
    # a symbol that falls off the shortlist is still watched while a position is open on it
    extra = [s for s in st["active_symbols"] if s != "BTC/EUR"][0]
    um.watchlist = ["BTC/EUR"]
    um.results.pop(extra, None)
    q = (await rd.tickers([extra]))[extra]
    it = OrderIntent(ts=rd.now, symbol=extra, instrument=insts[extra], direction=1, entry_price=q.ask, stop=q.ask * 0.97, targets=(q.ask * 1.06,), strategy_id="trend_following",
                     spread_pct=0.06, data_age_s=1.0)
    acct = stack.portfolio.account_for(insts[extra].market_type, stack.risk.limits, stack.risk.derivatives_allowed, rd.now)
    v = stack.risk.size_and_validate(it, acct)
    if v.approved:
        assert (await stack.engine.submit_entry(it, v)).ok
        rd.now += BAR
        await rt.step()
        assert extra in rt.status()["active_symbols"]
    db.close()


# --------------------------------------------------------------------------- published snapshot (what the separate dashboard process reads)
async def test_status_and_view_are_published_as_plain_json(bot):
    import json
    await open_position(bot)
    await bot.tick(2)
    st = bot.db.kv_get("runtime.status")
    vw = bot.db.kv_get("runtime.view")
    json.dumps(st), json.dumps(vw)                                          # round-trips as plain JSON
    assert st["mode"] == "PAPER" and st["account"]["positions"] == 1
    p = vw["positions"][0]
    assert p["symbol"] == "BTC/EUR" and p["side"] == "LONG" and p["stop"] and p["managed"] and p["strategy"] == "trend_following"
    assert set(vw["markets"]) == set(SYMS) and all("regime" in m and "htf_bias" in m for m in vw["markets"].values())
    assert isinstance(vw["strategies"], list) and vw["strategies"] and vw["adaptive"]["mode"] in ("CONSERVATIVE", "NORMAL", "HIGH_OPPORTUNITY", "DEFENSIVE")
    assert bot.db.kv_get("runtime.alerts") is not None


async def test_a_broken_view_never_stops_trading(bot, monkeypatch):
    await bot.tick(1)
    monkeypatch.setattr(bot.rt, "view", lambda now: 1 / 0)
    r = await bot.tick(1)
    assert r["decisions"] and bot.rt.health.consecutive_errors == 0


async def test_charts_and_equity_curve_are_published(bot):
    await bot.tick(3, advance=BAR)
    c = bot.db.kv_get("candles:BTC/EUR")
    assert c["15m"] and len(c["15m"][0]) == 6 and c["15m"][-1][0] + 900_000 <= bot.rd.now          # closed candles only
    eq = bot.db.kv_get("runtime.equity")
    assert eq and eq[0][1] == pytest.approx(300.0)
    n = len(eq)
    await bot.tick(1, advance=60_000)                                                                 # 1 min later: not sampled again
    assert len(bot.db.kv_get("runtime.equity")) == n
    await bot.tick(1, advance=5 * 60_000)
    assert len(bot.db.kv_get("runtime.equity")) == n + 1
