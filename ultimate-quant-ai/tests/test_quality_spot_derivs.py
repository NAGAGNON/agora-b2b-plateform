"""Execution quality (pure functions), the spot feasibility check, derivative gates, liquidation watch and funding."""
from __future__ import annotations

import math

import pytest

from tests.conftest import BTC, ETH, PERP, mk
from uqai.config import CostConfig, LiveConfig, RiskLimits
from uqai.exchanges.base import Capabilities
from uqai.execution.derivatives import accrue_funding, eligibility, liquidation_watch
from uqai.execution.quality import ExecutionLog, chased_too_far, plan_entry, pre_trade, tca
from uqai.execution.spot import SpotEngine, feasibility, summarize_trades
from uqai.portfolio import Portfolio
from uqai.types import Fill, Mode, OrderStatus, OrderType, Position, Side

NOW = 1_700_000_000_000
LIM = RiskLimits()
deep_asks = [(45_010.0 + i * 5, 1.0) for i in range(10)]
deep_bids = [(44_990.0 - i * 5, 1.0) for i in range(10)]


# ---------------------------------------------------------------- pre_trade
def test_pre_trade_accepts_a_healthy_book():
    pt = pre_trade(deep_bids, deep_asks, NOW - 1000, NOW, Side.BUY, 0.01, LIM)
    assert pt.ok and not pt.reasons
    assert pt.fillable == pytest.approx(1.0)
    assert pt.spread_pct == pytest.approx(20 / 45_000 * 100)


@pytest.mark.parametrize("bids,asks,why", [
    ([], deep_asks, "empty"),
    (deep_bids, [], "empty"),
    ([(45_020.0, 1.0)], [(45_010.0, 1.0)], "crossed"),
])
def test_pre_trade_refuses_broken_books(bids, asks, why):
    pt = pre_trade(bids, asks, NOW, NOW, Side.BUY, 0.01, LIM)
    assert not pt.ok and why in pt.reasons[0]


def test_pre_trade_refuses_stale_wide_and_thin():
    stale = pre_trade(deep_bids, deep_asks, NOW - 60_000, NOW, Side.BUY, 0.01, LIM)
    assert not stale.ok and any("old" in r for r in stale.reasons)

    wide = pre_trade([(44_000.0, 5.0)], [(46_000.0, 5.0)], NOW, NOW, Side.BUY, 0.01, LIM)
    assert not wide.ok and any("spread" in r for r in wide.reasons)

    thin = pre_trade(deep_bids, [(45_010.0, 0.001)], NOW, NOW, Side.BUY, 0.01, LIM)
    assert not thin.ok and any("absorbs only" in r for r in thin.reasons)

    big = pre_trade(deep_bids, deep_asks, NOW, NOW, Side.BUY, 4.0, LIM)       # 4 of 10 BTC visible: moves the price
    assert not big.ok and any("visible depth" in r for r in big.reasons)


def test_pre_trade_slippage_grows_with_size_and_uses_the_right_side():
    small = pre_trade(deep_bids, deep_asks, NOW, NOW, Side.BUY, 0.01, LIM)
    larger = pre_trade(deep_bids, deep_asks, NOW, NOW, Side.BUY, 2.0, LIM)
    assert larger.est_slippage_bps > small.est_slippage_bps
    sell = pre_trade(deep_bids, deep_asks, NOW, NOW, Side.SELL, 0.01, LIM)
    assert sell.est_avg_price == pytest.approx(44_990.0) and small.est_avg_price == pytest.approx(45_010.0)


# ---------------------------------------------------------------- plan_entry
CAPS = Capabilities(name="x", order_types=frozenset({"market", "limit"}), post_only=True)


def test_plan_entry_passive_rests_inside_the_zone():
    p = plan_entry(passive=True, side=Side.BUY, bid=100.0, ask=100.2, est_slippage_bps=1, caps=CAPS, limits=LIM, zone=(98.0, 99.5))
    assert p.type is OrderType.LIMIT and p.price == 99.5 and p.post_only and p.ttl_s > 15
    s = plan_entry(passive=True, side=Side.SELL, bid=100.0, ask=100.2, est_slippage_bps=1, caps=CAPS, limits=LIM, zone=(100.8, 102.0))
    assert s.price == 100.8


def test_plan_entry_urgent_market_when_cheap_and_capped_limit_when_expensive():
    cheap = plan_entry(passive=False, side=Side.BUY, bid=100.0, ask=100.1, est_slippage_bps=3, caps=CAPS, limits=LIM)
    assert cheap.type is OrderType.MARKET and cheap.price is None
    dear = plan_entry(passive=False, side=Side.BUY, bid=100.0, ask=100.1, est_slippage_bps=30, caps=CAPS, limits=LIM, max_chase_bps=15)
    assert dear.type is OrderType.LIMIT and dear.price == pytest.approx(100.1 * 1.0015)
    dear_s = plan_entry(passive=False, side=Side.SELL, bid=100.0, ask=100.1, est_slippage_bps=30, caps=CAPS, limits=LIM, max_chase_bps=15)
    assert dear_s.price == pytest.approx(100.0 * 0.9985)


def test_chased_too_far_signs():
    assert chased_too_far(Side.BUY, 100.0, 100.5, 15) == pytest.approx(50.0)       # market ran away from a buyer
    assert chased_too_far(Side.BUY, 100.0, 99.5, 15) == pytest.approx(-50.0)       # price improved
    assert chased_too_far(Side.SELL, 100.0, 99.5, 15) == pytest.approx(50.0)


# ---------------------------------------------------------------- TCA + log
def _filled(side=Side.BUY, qty=1.0, filled=1.0, avg=100.2, fee=0.4):
    o = mk(side=side, qty=qty)
    o.filled_qty, o.avg_price, o.fee, o.status = filled, avg, fee, OrderStatus.FILLED
    return o


def test_tca_slippage_is_positive_when_it_costs_us():
    assert tca(_filled(Side.BUY, avg=100.2), 100.0, 120).slippage_bps == pytest.approx(20.0)
    assert tca(_filled(Side.SELL, avg=99.8), 100.0, 120).slippage_bps == pytest.approx(20.0)
    assert tca(_filled(Side.BUY, avg=99.9), 100.0, 120).slippage_bps == pytest.approx(-10.0)
    unfilled = _filled(filled=0.0, avg=0.0)
    t = tca(unfilled, 100.0, 50)
    assert math.isnan(t.slippage_bps) and t.fill_ratio == 0.0


def test_execution_log_needs_evidence_before_it_overrides_the_cost_model(db):
    log = ExecutionLog(db)
    assert log.recent_slippage_bps() is None
    for i in range(4):
        log.record(tca(_filled(avg=100.0 + i * 0.1), 100.0, 10), NOW + i)
    assert log.recent_slippage_bps() is None                                   # 4 < min_n
    o = _filled(avg=100.4)
    log.record(tca(o, 100.0, 10), NOW + 10)
    p75 = log.recent_slippage_bps()
    assert p75 is not None and 10.0 <= p75 <= 40.0                              # p75 of {0,10,20,30,40}
    assert log.recent_slippage_bps(symbol="ETH/EUR") is None
    s = log.summary()
    assert s["n"] == 5 and s["fees"] == pytest.approx(2.0)


# ---------------------------------------------------------------- spot feasibility at 300 EUR
def test_feasibility_small_account_refuses_thin_stops_and_accepts_wide_ones():
    cost = CostConfig()
    thin = feasibility(BTC, 45_000.0, 0.5, 300.0, LIM, cost)
    assert not thin.ok and "costs" in thin.reasons[0]                         # ~1% round trip against a 0.5% stop
    ok = feasibility(BTC, 45_000.0, 4.0, 300.0, LIM, cost)
    assert ok.ok and 0 < ok.notional_at_risk_budget <= 300 * LIM.max_exposure_per_asset_pct / 100
    assert ok.min_equity < 300.0


def test_feasibility_states_the_equity_it_would_need():
    f = feasibility(BTC, 45_000.0, 4.0, 40.0, LIM, CostConfig())               # 0.25% of 40 EUR is 10 cents of risk
    assert not f.ok and f.min_equity > 40.0 and "needs about" in f.reasons[0]


def test_feasibility_rejects_non_spot():
    assert not feasibility(PERP, 45_000.0, 4.0, 300.0, LIM, CostConfig()).ok


# ---------------------------------------------------------------- spot engine
def _book(db, **kw):
    pf = Portfolio(db, mode=Mode.PAPER)
    return pf


def _fill(pf, order, price, ts, qty=None):
    q = qty or order.qty
    f = Fill(order.client_id, order.symbol, order.side, q, price, q * price * 0.004, ts, "taker", f"tr-{order.client_id}-{ts}")
    pf.apply_fill(f, order)


def test_spot_engine_holdings_and_net_performance(db):
    pf = Portfolio(db, mode=Mode.PAPER)
    eng = SpotEngine(pf, db, {BTC.symbol: BTC, ETH.symbol: ETH, PERP.symbol: PERP})
    assert eng.holdings() == [] and eng.net_performance()["trades"] == 0
    buy = mk(qty=0.002, strategy_id="trend_following")
    pf.register_intent(buy.client_id, {"stop": 44_000.0, "targets": [47_000.0], "strategy": "trend_following", "risk_amt": 0.5, "initial_stop": 44_000.0})
    _fill(pf, buy, 45_000.0, NOW)
    pf.update_marks({BTC.symbol: 45_500.0})
    h = eng.holdings()
    assert len(h) == 1 and h[0]["asset"] == "BTC" and h[0]["value"] == pytest.approx(0.002 * 45_500.0)
    assert h[0]["unrealized"] == pytest.approx(0.002 * 500.0)
    sell = mk(side=Side.SELL, qty=0.002)
    _fill(pf, sell, 46_000.0, NOW + 3_600_000)
    perf = eng.net_performance()
    assert perf["trades"] == 1 and perf["fees"] > 0
    assert perf["net_pnl"] == pytest.approx(0.002 * 1000.0 - perf["fees"])
    assert eng.holdings() == []


def test_summarize_trades_handles_all_losses_and_empty():
    assert summarize_trades([])["trades"] == 0
    rows = [dict(pnl=-1.0, fees=0.1, r_mult=-1.0, exploratory=0, strategy="a"), dict(pnl=-2.0, fees=0.1, r_mult=-1.5, exploratory=1, strategy="b")]
    s = summarize_trades(rows)
    assert s["profit_factor"] == 0.0 and s["win_rate"] == 0.0 and s["exploratory"] == 1 and s["by_strategy"] == {"a": -1.0, "b": -2.0}
    assert summarize_trades([dict(pnl=2.0, fees=0.0, r_mult=1.0, exploratory=0, strategy="a")])["profit_factor"] == math.inf


# ---------------------------------------------------------------- derivatives eligibility
SIM = Capabilities(name="paper", perpetual=True, simulated=True, private_api=True)
KRAKEN_SPOT = Capabilities(name="kraken", private_api=True)
PERP_VENUE = Capabilities(name="futures-venue", perpetual=True, private_api=True)


def test_paper_derivatives_allowed_on_simulator_only():
    assert eligibility(Mode.PAPER, LiveConfig(), SIM).allowed
    e = eligibility(Mode.PAPER, LiveConfig(), KRAKEN_SPOT)
    assert not e.allowed and "no derivative market" in e.blockers[0]
    assert eligibility(Mode.BACKTEST, LiveConfig(), KRAKEN_SPOT).paper_only


def test_live_derivatives_are_blocked_by_default_and_list_every_blocker():
    e = eligibility(Mode.LIVE_DERIVATIVES, LiveConfig(), KRAKEN_SPOT)
    assert not e.allowed
    text = " | ".join(e.blockers)
    for needle in ("disabled in the configuration", "legal for you", "spot only", "explicit human authorisation", "withdrawal", "statistical validation"):
        assert needle in text


def test_live_derivatives_need_every_gate_open():
    live = LiveConfig(derivatives_enabled=True, derivatives_jurisdiction_confirmed=True)
    full = dict(authorised=True, validated_strategies=1, key_cannot_withdraw=True)
    assert eligibility(Mode.LIVE_DERIVATIVES, live, PERP_VENUE, **full).allowed
    for k, v in (("authorised", False), ("validated_strategies", 0), ("key_cannot_withdraw", False)):
        assert not eligibility(Mode.LIVE_DERIVATIVES, live, PERP_VENUE, **{**full, k: v}).allowed
    assert not eligibility(Mode.LIVE_DERIVATIVES, LiveConfig(derivatives_enabled=True), PERP_VENUE, **full).allowed       # jurisdiction unconfirmed
    assert not eligibility(Mode.LIVE_DERIVATIVES, live, SIM, **full).allowed                                              # a simulator is not live
    assert not eligibility(Mode.LIVE_SPOT, live, PERP_VENUE, **full).allowed                                              # wrong mode


# ---------------------------------------------------------------- liquidation watch
def _perp_pf(db, qty, avg, stop, liq, mark):
    pf = Portfolio(db, mode=Mode.PAPER)
    pf.positions[PERP.symbol] = Position(PERP.symbol, qty, avg, NOW, stop=stop, strategy_id="t", liquidation_price=liq, leverage=2.0, managed=True)
    pf.marks[PERP.symbol] = mark
    return pf


def test_liquidation_watch_quiet_when_cushion_is_wide(db):
    pf = _perp_pf(db, 0.01, 45_000.0, 44_000.0, 30_000.0, 45_000.0)             # liq 15 stop-distances away
    assert liquidation_watch(pf, {PERP.symbol: PERP}, LIM) == []


def test_liquidation_watch_reduces_then_closes_as_cushion_erodes(db):
    mid = _perp_pf(db, 0.01, 45_000.0, 44_000.0, 43_000.0, 45_000.0)             # 2.0 stop-distances: below 0.7*3=2.1 -> reduce
    a = liquidation_watch(mid, {PERP.symbol: PERP}, LIM)
    assert len(a) == 1 and a[0].kind == "reduce"
    near = _perp_pf(db, 0.01, 45_000.0, 44_000.0, 43_800.0, 45_000.0)            # 1.2 stop-distances (< 1.5) -> close
    assert liquidation_watch(near, {PERP.symbol: PERP}, LIM)[0].kind == "close"
    crossed = _perp_pf(db, 0.01, 45_000.0, 44_000.0, 45_100.0, 45_000.0)         # price already through the liquidation level
    assert liquidation_watch(crossed, {PERP.symbol: PERP}, LIM)[0].kind == "close"


def test_liquidation_watch_short_side_and_unmanaged(db):
    short = _perp_pf(db, -0.01, 45_000.0, 46_000.0, 47_000.0, 45_000.0)          # liquidation 2.0 stop-distances above
    assert liquidation_watch(short, {PERP.symbol: PERP}, LIM)[0].kind == "reduce"
    short.positions[PERP.symbol].managed = False
    assert liquidation_watch(short, {PERP.symbol: PERP}, LIM) == []               # we never touch positions the human opened


def test_liquidation_watch_ignores_spot(db):
    pf = Portfolio(db, mode=Mode.PAPER)
    pf.positions[BTC.symbol] = Position(BTC.symbol, 0.01, 45_000.0, NOW, stop=44_000.0, strategy_id="t", liquidation_price=1.0)
    pf.marks[BTC.symbol] = 45_000.0
    assert liquidation_watch(pf, {BTC.symbol: BTC}, LIM) == []


# ---------------------------------------------------------------- funding
async def _run(px, pf, order, inst):
    """Place on the simulator and book the resulting fills in the ledger (the same path the engine uses)."""
    placed = await px.place_order(order, inst)
    for f in await px.my_trades(0):
        if f.order_id == placed.exchange_id:
            pf.apply_fill(f, order)


async def test_funding_is_booked_on_the_trade_and_comes_from_supplied_rates(db, px):
    pf = Portfolio(db, mode=Mode.PAPER)
    pf.instruments = {PERP.symbol: PERP}
    opener = mk(PERP.symbol, Side.BUY, qty=0.01, leverage=2.0)
    opener.strategy_id = "t"
    await _run(px, pf, opener, PERP)
    pos = pf.positions[PERP.symbol]
    mark = px.mark(PERP.symbol)
    pf.update_marks({PERP.symbol: mark})
    cash_before = px.bal["EUR"]
    paid1 = accrue_funding(pf, px, {PERP.symbol: 0.0001, "ETH/EUR": 0.0001})       # ETH: no position, so no payment is invented for it
    paid2 = accrue_funding(pf, px, {PERP.symbol: 0.0001})
    assert set(paid1) == {PERP.symbol}
    assert paid1[PERP.symbol] == pytest.approx(-0.01 * mark * 0.0001)               # a long pays when the rate is positive
    assert px.bal["EUR"] == pytest.approx(cash_before + paid1[PERP.symbol] + paid2[PERP.symbol])
    assert pf.extra[PERP.symbol]["funding"] == pytest.approx(paid1[PERP.symbol] + paid2[PERP.symbol])
    closer = mk(PERP.symbol, Side.SELL, qty=0.01, reduce_only=True)
    await _run(px, pf, closer, PERP)
    assert PERP.symbol not in pf.positions
    t = db.query("SELECT * FROM trades")[-1]
    expected = t["qty"] * (t["exit_px"] - pos.avg_price) - t["fees"] + paid1[PERP.symbol] + paid2[PERP.symbol]
    assert t["pnl"] == pytest.approx(expected)                                     # price leg - fees + funding, nothing else
    assert PERP.symbol not in pf.extra


def test_add_funding_ignores_symbols_without_a_position(db):
    pf = Portfolio(db, mode=Mode.PAPER)
    pf.add_funding("BTC-PERP", -1.0)
    assert "BTC-PERP" not in pf.extra
