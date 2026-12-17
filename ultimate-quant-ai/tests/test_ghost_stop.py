"""The emulated ("ghost") stop rules, as pure functions, and their consistency with the internal PaperExchange.

The point of these tests is also negative: nothing here may let the stop look like a guaranteed protection.
"""
from __future__ import annotations

import pytest

from tests.conftest import BTC
from uqai.exchanges.paper import PaperExchange
from uqai.risk import ghost_stop as gs
from uqai.types import Order, OrderType, Side

T0 = 1_700_000_000_000
POL = gs.GhostPolicy()


def stop(side="sell", trigger=44_000.0, created=T0, qty=0.002) -> gs.GhostStop:
    return gs.GhostStop(stop_id="G-000001", client_id="c1-stop", symbol="BTC/EUR", side=side, qty=qty, trigger=trigger, created_ts=created, userref=7)


# ------------------------------------------------------------------ arming
def test_arming_refuses_a_stop_on_the_wrong_side_or_without_a_quote():
    assert gs.validate_new_stop("sell", 44_000.0, 44_990.0, 45_010.0, 0.1)[0]
    assert not gs.validate_new_stop("sell", 45_000.0, 44_990.0, 45_010.0, 0.1)[0]           # at/above the bid: it would fire at once
    assert not gs.validate_new_stop("buy", 45_000.0, 44_990.0, 45_010.0, 0.1)[0]            # a buy stop below the ask
    assert not gs.validate_new_stop("sell", 44_000.0, None, None, 0.1)[0]                    # never armed blind
    assert not gs.validate_new_stop("sell", 0.0, 44_990.0, 45_010.0, 0.1)[0]


# ------------------------------------------------------------------ triggering on a quote, gap, priority
def test_quote_trigger_uses_the_stop_level_and_pays_the_stop_slippage():
    g = stop()
    assert gs.observe_quote(g, 44_500.0, 44_520.0, T0, T0, POL).action == "hold"
    v = gs.observe_quote(g, 44_000.0, 44_020.0, T0 + 1000, T0 + 1000, POL)
    assert v.action == "trigger" and v.ref == 44_000.0 and not v.gap
    assert v.model_px == pytest.approx(44_000.0 * (1 - 0.0012))


def test_quote_gap_through_the_stop_is_paid_at_the_gapped_price_not_at_the_stop():
    g = stop()
    v = gs.observe_quote(g, 43_000.0, 43_020.0, T0, T0, POL)
    assert v.action == "trigger" and v.gap and v.ref == 43_000.0
    assert v.model_px == pytest.approx(43_000.0 * (1 - 0.0012)) and v.model_px < 44_000.0


def test_candle_trigger_and_gap_follow_the_same_rule_as_the_internal_paper_exchange():
    for o, h, l, c in [(45_000.0, 45_050.0, 43_900.0, 44_100.0),            # touches through the stop
                       (43_000.0, 43_500.0, 42_500.0, 43_200.0)]:           # opens below it: gap
        px = PaperExchange([BTC], cash=300.0, seed=1)
        px.set_time(T0)
        px.set_quote("BTC/EUR", 44_990.0, 45_010.0)
        order = Order(client_id="c1", symbol="BTC/EUR", side=Side.SELL, type=OrderType.STOP_LOSS, qty=0.002, stop_price=44_000.0, userref=9, purpose="stop")
        px.bal["BTC"] = 0.002
        import asyncio
        asyncio.run(px.place_order(order, BTC))
        fills = px.feed_candle("BTC/EUR", T0, o, h, l, c, 10.0)
        g = stop(created=T0)
        v = gs.observe_candle(g, T0, o, h, l, POL)
        assert v.action == "trigger" and fills
        assert v.model_px == pytest.approx(fills[0].price), (o, h, l)           # same inputs -> same modelled exit price, to the cent


def test_a_candle_that_opened_before_the_stop_existed_cannot_trigger_it():
    g = stop(created=T0 + 60_000)
    assert gs.observe_candle(g, T0, 45_000.0, 45_050.0, 43_000.0, POL).action == "none"


def test_a_candle_that_does_not_reach_the_stop_holds():
    assert gs.observe_candle(stop(), T0, 45_000.0, 45_050.0, 44_100.0, POL).action == "hold"


def test_a_buy_stop_protecting_a_short_mirrors_the_rule():
    g = stop(side="buy", trigger=46_000.0)
    v = gs.observe_quote(g, 46_050.0, 46_070.0, T0, T0, POL)
    assert v.action == "trigger" and v.gap and v.model_px == pytest.approx(46_070.0 * (1 + 0.0012))


# ------------------------------------------------------------------ safety state
def test_a_stale_quote_makes_the_stop_blind_explicitly_then_forces_a_safe_exit():
    g = stop()
    v1 = gs.observe_quote(g, 45_000.0, 45_010.0, T0, T0 + 120_000, POL)              # quote is 120 s old (> 90 s)
    assert v1.action == "stale" and g.blind_since_ts == T0 + 120_000 and "BLIND" in v1.reason
    assert gs.observe_quote(g, None, None, None, T0 + 200_000, POL).action == "stale"      # still blind, grace not elapsed
    v2 = gs.observe_quote(g, None, None, None, T0 + 120_000 + 300_000, POL)
    assert v2.action == "safety_exit" and v2.source == "safety"


def test_a_fresh_quote_clears_the_blind_state():
    g = stop()
    gs.observe_quote(g, None, None, None, T0, POL)
    assert g.blind_since_ts is not None
    assert gs.observe_quote(g, 45_000.0, 45_010.0, T0 + 10_000, T0 + 10_000, POL).action == "hold"
    assert g.blind_since_ts is None


def test_a_blind_stop_that_meanwhile_crossed_is_detected_as_a_trigger_when_data_returns():
    g = stop()
    gs.observe_quote(g, None, None, None, T0, POL)
    v = gs.observe_quote(g, 43_500.0, 43_520.0, T0 + 20_000, T0 + 20_000, POL)
    assert v.action == "trigger" and v.gap


def test_a_finished_stop_is_never_re_evaluated():
    g = stop()
    v = gs.observe_quote(g, 43_000.0, 43_020.0, T0, T0, POL)
    gs.mark_triggered(g, v, T0)
    assert g.state == gs.TRIGGERED
    assert gs.observe_quote(g, 43_000.0, 43_020.0, T0 + 1, T0 + 1, POL).action == "none"
    assert gs.observe_candle(g, T0, 45_000.0, 45_000.0, 40_000.0, POL).action == "none"


# ------------------------------------------------------------------ honesty: no false sense of protection
def test_the_description_never_claims_a_guarantee():
    d = gs.describe(stop())
    assert d["kind"] == "EMULATED" and d["guaranteed"] is False
    assert "no guarantee" in gs.HONESTY and "not a venue order" in gs.HONESTY
    assert "protected" not in str(d).lower().replace("protective", "")


def test_the_pure_module_cannot_reach_an_exchange():
    import uqai.risk.ghost_stop as m
    assert not any(w in m.__dict__ for w in ("ExchangeAdapter", "CliRunner", "Order", "asyncio", "subprocess"))
