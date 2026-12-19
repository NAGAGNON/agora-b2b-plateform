"""Long-horizon research engine: causality, cost accounting, and the two statistical controls (no invented edge on noise, a planted edge is found)."""
from __future__ import annotations

import math

import numpy as np
import pandas as pd
import pytest

from uqai.backtest import horizon as hz


def synth_asset(sym: str, n: int, seed: int, phi: float = 0.0, vol: float = 0.03, tf: str = "1d") -> hz.Asset:
    rng = np.random.default_rng(seed)
    r = np.zeros(n)
    eps = rng.normal(0, vol, n)
    for i in range(1, n):
        r[i] = phi * r[i - 1] + eps[i]
    c = 100 * np.exp(np.cumsum(r))
    o = np.r_[100.0, c[:-1]]
    wick = np.abs(rng.normal(0, vol / 2, n))
    h, l = np.maximum(o, c) * (1 + wick), np.minimum(o, c) * (1 - wick)
    idx = pd.date_range("2020-01-01", periods=n, freq=pd.Timedelta(milliseconds=hz.STEP_MS[tf]), tz="UTC")
    return hz.Asset(sym, tf, idx, o, h, l, c)


def test_signals_never_use_a_later_bar():
    a = synth_asset("X", 600, 1)
    full = {fam: hz.signals(fam, ps[0], a, hz.Ind(a), None) for fam, ps in hz.FAMILIES.items() if fam != "momentum_xs"}
    cut = 400
    b = hz.Asset("X", "1d", a.idx[:cut], a.o[:cut], a.h[:cut], a.l[:cut], a.c[:cut])
    for fam, (entry, ex) in full.items():
        e2, x2 = hz.signals(fam, hz.FAMILIES[fam][0], b, hz.Ind(b), None)
        assert np.array_equal(entry[:cut], e2), fam
        assert np.array_equal(ex[:cut], x2), fam


def test_a_trade_enters_at_the_next_open_and_pays_both_sides():
    a = synth_asset("X", 50, 2)
    entry = np.zeros(50, bool)
    entry[10] = True
    sm = hz.simulate(a, entry, np.zeros(50, bool), hold_bars=5, cap_bars=None, cost_side=0.005)
    assert list(sm.e) == [11] and list(sm.x) == [16]
    expected = a.o[16] * 0.995 / (a.o[11] * 1.005) - 1
    assert sm.net[0] == pytest.approx(expected)
    assert math.expm1(sm.lr.sum()) == pytest.approx(expected)                  # the per-bar series reproduces the trade exactly
    assert sm.lr[:11].sum() == 0 and sm.lr[16:].sum() == 0                      # flat outside the trade


def test_no_overlapping_positions_and_incomplete_trade_is_marked_at_the_last_price():
    a = synth_asset("X", 40, 3)
    entry = np.zeros(40, bool)
    entry[[5, 6, 7, 30]] = True
    sm = hz.simulate(a, entry, np.zeros(40, bool), hold_bars=10, cap_bars=None)
    assert list(sm.e) == [6, 31]                       # signals at 6 and 7 are ignored while in position
    assert list(sm.x) == [16, 40]                      # the trade still open at the end is closed at the last close, not dropped


def test_stop_fills_at_the_open_when_the_bar_gaps_through_it():
    a = synth_asset("X", 30, 4)
    a.o[:], a.h[:], a.l[:], a.c[:] = 100.0, 101.0, 99.0, 100.0
    a.o[8], a.h[8], a.l[8], a.c[8] = 80.0, 81.0, 79.0, 80.0                     # gap down far below any stop
    entry = np.zeros(30, bool)
    entry[4] = True
    sig = np.full(30, 0.02)
    sm = hz.simulate(a, entry, np.zeros(30, bool), hold_bars=20, cap_bars=None, cost_side=0.0, stop_k=2.0, sigd=sig)
    assert sm.stopped[0] and sm.x[0] == 9
    assert sm.net[0] == pytest.approx(80.0 * (1 - hz.STOP_SLIP) / 100.0 - 1)    # filled at the gapped open, not at the stop level


def _grid(n_assets: int, phi: float, seed: int) -> hz.Grid:
    assets = {f"A{i}": synth_asset(f"A{i}", 2500, seed + i, phi=phi, vol=0.035) for i in range(n_assets)}
    return hz.run_grid({"1d": assets}, workers=1)


def test_pure_noise_does_not_produce_a_significant_strategy():
    g = _grid(6, 0.0, 100)
    res = hz.bootstrap_tests(g.alpha(), B=300, seed=5)
    assert (res["p_fwer"] < 0.05).sum() == 0
    assert res["mean"].mean() < 0                                               # costs make a random rule lose on average


def test_a_planted_momentum_edge_is_detected_and_adjusted_for_the_whole_grid():
    g = _grid(6, 0.30, 200)
    res = hz.bootstrap_tests(g.alpha(), B=300, seed=5)
    best = int(res["t"].to_numpy().argmax())
    assert res["p_fwer"].iloc[best] < 0.05
    assert g.meta["family"].iloc[best] in {"trend_following", "momentum_ts", "breakout", "momentum_xs"}


def test_walk_forward_never_trains_on_the_test_window():
    g = _grid(4, 0.0, 300)
    a = g.alpha()
    fl = hz.folds(g.days, "2024-01-01", 6)
    seen = []

    def spy(train: np.ndarray, elig: np.ndarray) -> int:
        seen.append(train.shape[1])
        return 0

    out = hz.walk_forward(a, np.ones(a.shape[0], bool), fl, select=spy)
    for (tr_end, s, e), n_train in zip([f for f in fl if f[0] >= 250], seen):
        assert n_train == tr_end == s                                           # training stops exactly where testing starts
    assert not np.isnan(out["oos_alpha"][fl[0][1]])


def test_shuffling_destroys_serial_structure_but_keeps_bar_shapes():
    a = synth_asset("X", 3000, 9, phi=0.4)
    b = hz.shuffle_asset(a, np.random.default_rng(1))
    ra, rb = np.diff(np.log(a.c)), np.diff(np.log(b.c))
    assert abs(np.corrcoef(ra[1:], ra[:-1])[0, 1]) > 0.3
    assert abs(np.corrcoef(rb[1:], rb[:-1])[0, 1]) < 0.08
    assert np.all(b.h >= np.maximum(b.o, b.c) - 1e-9) and np.all(b.l <= np.minimum(b.o, b.c) + 1e-9)


def test_regime_labels_use_only_the_past():
    days = pd.date_range("2019-01-01", periods=900, freq="D", tz="UTC")
    px = pd.Series(100 * np.exp(np.cumsum(np.random.default_rng(3).normal(0, 0.02, 900))), index=days)
    lab = hz.btc_regimes(px, days)
    px2 = px.copy()
    px2.iloc[700:] *= 10                                                        # change the future
    lab2 = hz.btc_regimes(px2, days)
    assert (lab.iloc[:701] == lab2.iloc[:701]).all()                            # labels up to day 700 (which only sees day 699) are unchanged


@pytest.mark.parametrize("tf", ["8h", "12h", "1d"])
def test_resampling_aggregates_complete_groups_only(tf):
    a = synth_asset("X", 100, 5, tf="4h")
    a2 = hz.Asset(a.sym, "4h", a.idx[3:], a.o[3:], a.h[3:], a.l[3:], a.c[3:])        # starts mid-day on purpose
    b = hz.resample_asset(a2, tf)
    k = hz.STEP_MS[tf] // hz.STEP_MS["4h"]
    assert (b.idx.as_unit("ms").asi8 % hz.STEP_MS[tf] == 0).all()                    # aligned on the coarser grid
    i = int(np.flatnonzero(a2.idx == b.idx[1])[0])
    assert b.o[1] == a2.o[i] and b.c[1] == a2.c[i + k - 1]
    assert b.h[1] == a2.h[i:i + k].max() and b.l[1] == a2.l[i:i + k].min()
    assert len(b.idx) * k <= a2.n


def test_joint_shuffle_keeps_cross_asset_correlation_and_destroys_serial_structure():
    rng = np.random.default_rng(0)
    n = 4000
    common = rng.normal(0, 0.02, n)
    assets = {}
    for i, phi in enumerate((0.35, 0.35)):
        a = synth_asset(f"A{i}", n, 40 + i, phi=phi, vol=0.01)
        r = np.diff(np.log(a.c), prepend=np.log(a.o[0])) + common                      # add a shared market factor
        c = a.o[0] * np.exp(np.cumsum(r))
        o = np.r_[a.o[0], c[:-1]]
        assets[f"A{i}"] = hz.Asset(f"A{i}", "1d", a.idx, o, np.maximum(o, c) * 1.001, np.minimum(o, c) * 0.999, c)
    sh = hz.shuffle_panel(assets, np.random.default_rng(3))
    ret = lambda x: np.diff(np.log(x.c))
    cr_before = np.corrcoef(ret(assets["A0"]), ret(assets["A1"]))[0, 1]
    cr_after = np.corrcoef(ret(sh["A0"]), ret(sh["A1"]))[0, 1]
    assert cr_before > 0.5 and abs(cr_after - cr_before) < 0.05                          # same-moment bars stay together
    r0 = ret(sh["A0"])
    assert abs(np.corrcoef(r0[1:], r0[:-1])[0, 1]) < 0.06
    assert np.all(sh["A0"].h >= np.maximum(sh["A0"].o, sh["A0"].c) - 1e-9)


def test_study_pipeline_runs_end_to_end_and_finds_no_edge_in_noise(tmp_path):
    from uqai.backtest.horizon_study import StudyConfig, run_study, write_study

    candles = {}
    for i in range(8):
        a = synth_asset(f"S{i}", 6 * 365 * 6, 500 + i, tf="4h", vol=0.01)
        df = pd.DataFrame({"open": a.o, "high": a.h, "low": a.l, "close": a.c, "volume": 1.0}, index=a.idx)
        candles[f"S{i}/EUR"] = {"4h": df}
        for tf in ("8h", "12h", "1d"):
            b = hz.resample_asset(a, tf)
            candles[f"S{i}/EUR"][tf] = pd.DataFrame({"open": b.o, "high": b.h, "low": b.l, "close": b.c, "volume": 1.0}, index=b.idx)
    cfg = StudyConfig(dev_end="2024-01-01", wf_first_test="2023-01-01", boot_b=200, robustness=False, null_seeds=0, workers=1)
    st = run_study(candles, cfg)
    R = st.report
    assert R["setup"]["configs"] == 704 or R["setup"]["configs"] > 100
    assert R["screening"]["alpha"]["fwer_below_5pct"] == 0                           # pure noise: nothing survives the multiple-testing correction
    assert "walk_forward" in R and "family_test" in st.tables
    write_study(st, tmp_path)
    assert (tmp_path / "report.json").exists() and (tmp_path / "tables" / "configs.csv").exists()
