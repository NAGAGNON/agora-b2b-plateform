"""The research pipeline (idea tables per signal timeframe -> fee scenarios -> verdicts).

Synthetic candles prove the PLUMBING (files written, errors isolated, scenarios re-priced from stored gross outcomes, no future data in the
tables); they say nothing about any edge.
"""
from __future__ import annotations

import dataclasses

import pandas as pd
import pytest

from tests.conftest import BTC, ETH
from uqai.backtest.costmodel import BASE_TIER, V1_PESSIMISTIC, WHAT_IF_LOW
from uqai.backtest.pipeline import build_report, load_candles, load_ideas, run_funnels
from uqai.config import Config
from uqai.data.db import CandleStore, Database
from uqai.synthetic import gen_candles

START = 1_700_000_100_000
VENUE = "unit"


def _hot5(seed: int, n: int, price0: float) -> pd.DataFrame:
    q = n // 4
    return gen_candles(n, "5m", seed=seed, price0=price0, start_ms=START,
                       regimes=[(q, 0.0004, 0.0028), (q, 0.0, 0.0022), (q, -0.0003, 0.0034), (n - 3 * q, 0.0004, 0.0025)])


@pytest.fixture(scope="module")
def store(tmp_path_factory):
    path = tmp_path_factory.mktemp("pipe") / "hist.db"
    db = Database(path)
    cs = CandleStore(db)
    cs.save(VENUE, "BTC/EUR", "5m", _hot5(21, 4000, 30_000.0))
    cs.save(VENUE, "ETH/EUR", "5m", _hot5(22, 4000, 2_000.0))
    db.close()
    return path


def test_load_candles_builds_every_timeframe_from_the_stored_5m(store):
    frames, added = load_candles(store, VENUE, "BTC/EUR")
    assert set(frames) >= {"5m", "15m", "1h", "4h"}
    assert added == 0                                            # the synthetic series has no holes
    assert len(frames["5m"]) == 4000
    assert len(frames["15m"]) < len(frames["5m"]) / 2


def test_missing_history_is_an_error_row_not_a_crash(store, tmp_path):
    ghost = dataclasses.replace(BTC, symbol="NOPE/EUR", base="NOPE")
    res, errors = run_funnels(Config(), {"NOPE/EUR": ghost}, store, VENUE, ("1h",), tmp_path / "out", jobs=1)
    assert res["1h"]["NOPE/EUR"] == -1
    assert "NOPE/EUR/1h" in errors and errors["NOPE/EUR/1h"]


def test_funnels_are_written_per_symbol_and_timeframe_and_reloadable(store, tmp_path):
    out = tmp_path / "out"
    inst = {"BTC/EUR": BTC, "ETH/EUR": ETH}
    res, errors = run_funnels(Config(), inst, store, VENUE, ("15m", "1h"), out, jobs=2)
    assert errors == {}
    assert sorted(p.name for p in out.glob("*.pkl")) == ["BTC_EUR__15m.pkl", "BTC_EUR__1h.pkl", "ETH_EUR__15m.pkl", "ETH_EUR__1h.pkl"]
    ideas = load_ideas(out)
    assert len(ideas) == sum(n for per in res.values() for n in per.values()) > 0
    assert set(ideas["tf_run"]) <= {"15m", "1h"}
    assert set(ideas["symbol"]) <= {"BTC/EUR", "ETH/EUR"}
    # a timeframe filter returns only that timeframe
    only1h = load_ideas(out, ("1h",))
    assert set(only1h["tf_run"]) == {"1h"} or only1h.empty
    # causality of the table itself: an idea is stamped at the close of the bar that produced it and resolves strictly afterwards
    done = ideas[ideas["resolved"]]
    assert (done["bars"] >= 1).all()


def test_strategy_filter_limits_the_table_to_those_strategies(store, tmp_path):
    out = tmp_path / "only"
    run_funnels(Config(), {"BTC/EUR": BTC}, store, VENUE, ("15m",), out, jobs=1, only=("breakout", "trend_following"))
    ideas = load_ideas(out)
    assert set(ideas["strategy"]) <= {"breakout", "trend_following"}


def test_report_reprices_the_same_ideas_under_each_fee_scenario(store, tmp_path):
    out = tmp_path / "rep"
    run_funnels(Config(), {"BTC/EUR": BTC, "ETH/EUR": ETH}, store, VENUE, ("15m", "1h"), out, jobs=2)
    ideas = load_ideas(out)
    rep = build_report(ideas, (V1_PESSIMISTIC, BASE_TIER, WHAT_IF_LOW), BASE_TIER)
    assert rep["ideas"] == len(ideas)
    assert rep["headline_scenario"] == BASE_TIER.name
    assert set(rep["scenarios"]) == {V1_PESSIMISTIC.name, BASE_TIER.name, WHAT_IF_LOW.name}
    for sc in rep["scenarios"].values():
        assert {"fees", "study", "assets", "tradable", "tradable_share", "directions"} <= set(sc)
        assert 0.0 <= sc["tradable_share"] <= 1.0
        # the tradable view is a RESTRICTION of the full population, never a loosening
        assert sum(r["n"] for r in sc["tradable"]) <= sum(r["n"] for r in sc["study"])
    # gross outcomes are stored once: cheaper fees can only improve the mean net R of the very same resolved ideas
    def mean_net(name):
        rows = rep["scenarios"][name]["study"]
        tot = sum(r["n"] * r["net_r"] for r in rows if r.get("n"))
        n = sum(r["n"] for r in rows if r.get("n"))
        return tot / n
    assert mean_net(WHAT_IF_LOW.name) >= mean_net(BASE_TIER.name) >= mean_net(V1_PESSIMISTIC.name) - 1e-9


def test_markdown_report_states_what_it_is_and_lists_every_scenario(store, tmp_path):
    from uqai.backtest.pipeline import report_markdown
    out = tmp_path / "md"
    run_funnels(Config(), {"BTC/EUR": BTC, "ETH/EUR": ETH}, store, VENUE, ("15m",), out, jobs=2)
    rep = build_report(load_ideas(out), (V1_PESSIMISTIC, BASE_TIER, WHAT_IF_LOW), BASE_TIER)
    md = report_markdown(rep)
    assert "historical candles, simulated" in md and "hypothetical" in md
    for sc in (V1_PESSIMISTIC, BASE_TIER, WHAT_IF_LOW):
        assert f"## Scenario `{sc.name}`" in md
    assert "(headline)" in md and "Per asset" in md and "Tradable subset" in md and "Long vs short" in md
    assert "NOT validated" in md                                # the best verdict is never presented as a validation


def test_research_commands_are_registered_in_the_cli():
    from uqai.cli import build_parser
    ap = build_parser()
    a = ap.parse_args(["research", "--dir", "x", "run", "--tfs", "1h,4h", "--through", "0.0005"])
    assert (a.cmd, a.action, a.tfs, a.through, a.dir) == ("research", "run", "1h,4h", 0.0005, "x")
    assert ap.parse_args(["research", "report"]).action == "report"
