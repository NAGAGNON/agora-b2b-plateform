"""Catastrophe-stop study for the FROZEN Breakout Long hypothesis.  Research only: nothing here can place an order, read a key or touch the engine.

Question: the main engine requires a valid protective stop on every managed position, and the frozen strategy (docs/v2/FORWARD-TEST.md) has none.
Could a *catastrophe* stop (a wide stop that only exists to bound the loss) be added without destroying whatever the strategy is worth?

What is NOT done here, on purpose: the entry rule, the 5-day hold, the 4h bars, the 25 % exposure and the 5 % slots are never changed or optimised, and no
stop is "chosen" because it looks best.  The stop is the only thing that varies.  Every variant is evaluated on the SAME entry events, the SAME data and the
SAME cost assumptions as the study that produced the hypothesis (0.50 % per side = 0.40 % taker fee + 0.10 % half spread/slippage; a stop fill pays 0.20 % more).

Mechanics (all causal):
* the signal is read at the close of bar t, the trade enters at the OPEN of bar t+1 (as in horizon.simulate);
* a stop level is fixed at entry from information known at the close of bar t (ATR / range low) or from the entry price (percent);
* the stop is checked against the LOW of every bar from the entry bar on; if the bar OPENS below the stop the position is sold at the open (a gap), never
  at the stop level; the fill is then worsened by the stop slippage;  a trailing stop only moves up, from the closes already seen;
* portfolio: 5 % of current equity per position, at most 5 positions, entries ranked by breakout strength, an exited slot is reusable on the next bar.
"""
from __future__ import annotations

import hashlib
import json
import math
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from . import horizon as hz

CAP = 300.0
SLOT = 0.05
MAXPOS = 5
N_BARS = 120                      # 20 days of 4h bars
HOLD_BARS = 30                    # 5 days
CS = hz.COST_SIDE
STOP_SLIP = hz.STOP_SLIP
MIN_NOTIONAL = 5.0                # RiskLimits.min_order_notional_eur
ROUND_TRIP_COST = 2 * CS + STOP_SLIP
DEV_END = "2024-07-01"            # same held-out window as the study that produced the hypothesis
SPEC_PATH = Path(__file__).resolve().parents[1] / "forward" / "breakout_4h_n20_h5d.json"


# ================================================================================================================ stop variants
@dataclass(frozen=True)
class StopSpec:
    key: str
    kind: str                     # none | pct | atr | risk | range | trail
    p: float = 0.0
    label: str = ""
    family: str = ""


def variants() -> list[StopSpec]:
    """Every variant, defined BEFORE looking at any result.  `risk` stops are derived from the engine's own per-trade limits (not tuned): a 5 % slot
    that loses R % of equity at the stop has a stop distance of R/5 % minus the round-trip costs."""
    v = [StopSpec("none", "none", 0.0, "no stop (frozen strategy)", "baseline")]
    v += [StopSpec(f"pct{int(p * 1000):03d}", "pct", p, f"fixed {p:.1%}", "pct") for p in (0.05, 0.075, 0.10, 0.15, 0.20, 0.25, 0.30)]
    v += [StopSpec(f"atr{k:g}", "atr", k, f"{k:g} x daily ATR(14)", "atr") for k in (2, 3, 4, 5, 6, 8)]
    v += [StopSpec(f"risk{int(r * 100):03d}", "risk", r, f"risk budget {r:.2f}% of equity", "risk") for r in (0.25, 0.50, 0.75)]
    v += [StopSpec("range30", "range", 0.30, "20-day low (capped at 30 %)", "range")]
    v += [StopSpec(f"trail{k:g}", "trail", k, f"trailing {k:g} x daily ATR(14) from the highest close", "trail") for k in (3, 4, 5)]
    return v


PRE_REGISTERED = ("risk025", "risk050", "risk075")      # the three stops that follow from the engine's risk limits; everything else is sensitivity analysis


def risk_stop_fraction(r_pct: float) -> float:
    """Stop distance (fraction of the entry price) such that a SLOT-sized position loses r_pct % of equity at the stop, costs and stop slippage included."""
    return max(0.01, r_pct / 100.0 / SLOT - ROUND_TRIP_COST)


# ================================================================================================================ market panel
class Mkt:
    """All assets on one 4h time axis as arrays (A x T); NaN outside an asset's life."""

    def __init__(self, candles: dict[str, dict[str, pd.DataFrame]], bases: list[str], quote: str = "EUR"):
        assets: dict[str, hz.Asset] = {}
        for b in bases:
            sym = f"{b}/{quote}"
            df = candles.get(sym, {}).get("4h")
            if df is not None and len(df) > N_BARS + 60:
                assets[sym] = hz.make_asset(sym, "4h", df)
        self.panel = hz.Panel(assets)
        P = self.panel
        self.syms, self.T, self.idx = P.syms, P.T, P.idx
        A = len(self.syms)
        nan = lambda: np.full((A, self.T), np.nan)                                       # noqa: E731
        self.O, self.H, self.L, self.C, self.ATR, self.RLOW, self.STR = (nan() for _ in range(7))
        self.EV = np.zeros((A, self.T), bool)
        self.end = np.zeros(A, int)
        for i, s in enumerate(self.syms):
            a, o = assets[s], P.off[s]
            sl = slice(o, o + a.n)
            self.O[i, sl], self.H[i, sl], self.L[i, sl], self.C[i, sl] = a.o, a.h, a.l, a.c
            ind = hz.Ind(a)
            hh = ind.hh(N_BARS)
            with np.errstate(invalid="ignore"):
                self.EV[i, sl] = hz._evt(a.c > hh)
                self.STR[i, sl] = a.c / hh - 1
            self.RLOW[i, sl] = ind.ll(N_BARS)
            self.ATR[i, sl] = _daily_atr_causal(a)
            self.end[i] = o + a.n - 1
        self.Cf = pd.DataFrame(self.C.T).ffill().to_numpy().T                           # last known close (positions in a delisted asset are marked at it)
        days = self.idx.floor("D")
        self.day_last = np.flatnonzero(np.r_[days[1:] != days[:-1], True])               # last bar of every UTC day
        self.days = pd.DatetimeIndex(days[self.day_last])
        self.bh_daily = P.daily(P.bh_bar)
        self.entry_events = int(self.EV.sum())


def _daily_atr_causal(a: hz.Asset, win: int = 14) -> np.ndarray:
    """ATR of the last `win` COMPLETED UTC days, in price units, as known at every 4h bar of the following day (never uses the day in progress)."""
    s = pd.DataFrame({"h": a.h, "l": a.l, "c": a.c}, index=a.idx)
    d = s.resample("1D").agg({"h": "max", "l": "min", "c": "last"})
    pc = d["c"].shift(1)
    tr = np.maximum(d["h"] - d["l"], np.maximum((d["h"] - pc).abs(), (d["l"] - pc).abs()))
    atr = tr.rolling(win).mean().shift(1)
    return atr.reindex(a.idx.floor("D")).to_numpy()


def spec_digest() -> str:
    return hashlib.sha256(SPEC_PATH.read_bytes()).hexdigest()


def frozen_bases() -> list[str]:
    return list(json.loads(SPEC_PATH.read_text(encoding="utf-8"))["universe_bases"])


# ================================================================================================================ one trade, resolved
@dataclass
class Res:
    kind: str                     # "time" | "stop"
    bar: int                      # bar in which the exit happens (time: its OPEN; stop: the bar whose range contained the stop)
    px: float                     # raw exit price (before the side cost)
    gap: bool = False
    level: float = 0.0            # the stop level that was hit
    f0: float = 0.0               # initial stop distance as a fraction of the entry price (0 = no stop)


def initial_stop(m: Mkt, i: int, e: int, spec: StopSpec) -> float | None:
    """Stop level at entry, or None for 'no stop'.  NaN-safe: a variant that cannot compute its level returns NaN (the entry is then refused)."""
    pe = m.O[i, e]
    t = e - 1
    if spec.kind == "none":
        return None
    if spec.kind == "pct":
        return pe * (1 - spec.p)
    if spec.kind == "risk":
        return pe * (1 - risk_stop_fraction(spec.p))
    if spec.kind in ("atr", "trail"):
        a = m.ATR[i, t]
        return pe - min(spec.p * a, 0.5 * pe) if np.isfinite(a) and a > 0 else float("nan")
    if spec.kind == "range":
        lo = m.RLOW[i, t]
        return max(lo, pe * (1 - spec.p)) if np.isfinite(lo) and lo < pe else float("nan")
    raise ValueError(spec.kind)


def resolve(m: Mkt, i: int, e: int, spec: StopSpec) -> Res | None:
    """Follow one entry (asset i, entry at the open of bar e) to its exit.  Returns None when no valid stop can be computed (entry refused)."""
    s0 = initial_stop(m, i, e, spec)
    if s0 is not None and not np.isfinite(s0):
        return None
    end_i = int(m.end[i])
    x = min(e + HOLD_BARS, end_i + 1)
    pe = m.O[i, e]
    f0 = 0.0 if s0 is None else 1 - s0 / pe
    last = min(x, end_i + 1, m.T)
    if s0 is not None:
        s, hi = s0, pe
        for j in range(e, last):
            if m.L[i, j] <= s:
                o = m.O[i, j]
                gap = bool(np.isfinite(o) and o < s)
                fill = (min(o, s) if np.isfinite(o) else s) * (1 - STOP_SLIP)
                return Res("stop", j, fill, gap, s, f0)
            if spec.kind == "trail":
                hi = max(hi, m.C[i, j])
                a = m.ATR[i, j]
                if np.isfinite(a) and a > 0:
                    s = max(s, hi - spec.p * a)
    if x <= end_i and x < m.T:
        return Res("time", x, float(m.O[i, x]), False, 0.0, f0)
    return Res("time", min(x, m.T), float(m.Cf[i, min(x, m.T) - 1]), False, 0.0, f0)


def net_return(pe: float, r: Res) -> float:
    return r.px * (1 - CS) / (pe * (1 + CS)) - 1


# ================================================================================================================ unconstrained trades (one position per asset)
def free_trades(m: Mkt, spec: StopSpec) -> pd.DataFrame:
    rows = []
    for i, sym in enumerate(m.syms):
        busy = 0
        for t in np.flatnonzero(m.EV[i]):
            e = int(t) + 1
            if e >= m.T or e < busy or not np.isfinite(m.O[i, e]):
                continue
            r = resolve(m, i, e, spec)
            if r is None:
                continue
            pe = m.O[i, e]
            rows.append((sym, i, e, r.bar, pe, r.px, net_return(pe, r), r.kind == "stop", r.gap, r.f0, (r.level - r.px) / pe if r.kind == "stop" else 0.0, float(m.STR[i, t])))
            busy = r.bar + 1 if r.kind == "stop" else r.bar
    df = pd.DataFrame(rows, columns=["sym", "i", "e", "x", "pe", "px", "net", "stopped", "gap", "f0", "beyond", "strength"])
    df["entry_ts"] = m.idx[df["e"].to_numpy()] if len(df) else pd.DatetimeIndex([])
    return df


# ================================================================================================================ portfolio
@dataclass
class Run:
    spec: StopSpec
    mode: str
    daily: np.ndarray                 # daily net return of the equity curve (aligned with Mkt.days)
    eq: np.ndarray                    # equity at the close of every day
    exposure: np.ndarray              # share of equity invested at the close of every day
    trades: pd.DataFrame
    skipped: dict[str, int] = field(default_factory=dict)


def run_portfolio(m: Mkt, spec: StopSpec, mode: str = "frozen", risk_pct: float = 0.5, max_pos: int | None = None) -> Run:
    """mode 'frozen': the specification's sizing (5 % of equity, up to 5 positions).  mode 'engine': positions sized so that the loss at the stop equals
    `risk_pct` % of equity, with at most `max_pos` positions and a 1 % cap on the summed open risk (the engine's limits, applied as ANALYSIS: the strategy is not changed)."""
    A, T = m.O.shape
    pos: dict[int, dict[str, Any]] = {}
    cash = CAP
    eq_bar = np.full(T, CAP)
    inv_bar = np.zeros(T)
    trades: list[dict[str, Any]] = []
    skipped = {"no_stop_possible": 0, "below_min_notional": 0, "engine_open_risk_cap": 0, "cash": 0}
    cap_pos = MAXPOS if mode == "frozen" else (max_pos or min(3, int(1.0 // risk_pct)))
    eq_prev = CAP
    pending: dict[int, list[int]] = {}
    for i in range(A):
        for t in np.flatnonzero(m.EV[i]):
            pending.setdefault(int(t) + 1, []).append(i)

    def close(i: int, p: dict[str, Any], bar: int, raw_px: float, kind: str, gap: bool, level: float) -> None:
        nonlocal cash
        proceeds = p["qty"] * raw_px * (1 - CS)
        cash += proceeds
        trades.append({"sym": m.syms[i], "i": i, "e": p["e"], "x": bar, "pe": p["pe"], "px": raw_px, "notional": p["notional"], "pnl": proceeds - p["notional"],
                       "net": proceeds / p["notional"] - 1, "stopped": kind == "stop", "gap": gap, "f0": p["f0"], "beyond": ((level - raw_px) / p["pe"]) if kind == "stop" else 0.0,
                       "risk_eur": p["notional"] * (p["f0"] + ROUND_TRIP_COST) if p["f0"] > 0 else float("nan")})

    for t in range(T):
        for i in [i for i, p in pos.items() if p["res"].kind == "time" and p["res"].bar == t]:               # time exits at the open
            p = pos.pop(i)
            r = p["res"]
            close(i, p, t, r.px, "time", False, 0.0)
        for i in sorted(pending.get(t, ()), key=lambda k: -(m.STR[k, t - 1] if t > 0 and np.isfinite(m.STR[k, t - 1]) else -1)):      # entries at the open, strongest first
            if len(pos) >= cap_pos:
                break
            if i in pos or not np.isfinite(m.O[i, t]):
                continue
            r = resolve(m, i, t, spec)
            if r is None:
                skipped["no_stop_possible"] += 1                                     # the engine's invariant: no valid stop -> no entry
                continue
            if mode == "frozen":
                notional = SLOT * eq_prev
            else:
                if spec.kind == "none":
                    skipped["no_stop_possible"] += 1
                    continue
                notional = (risk_pct / 100.0) * eq_prev / (r.f0 + ROUND_TRIP_COST)
                open_risk = sum(p["notional"] * (p["f0"] + ROUND_TRIP_COST) for p in pos.values())
                if open_risk + notional * (r.f0 + ROUND_TRIP_COST) > 0.01 * eq_prev * (1 + 1e-9):
                    skipped["engine_open_risk_cap"] += 1
                    continue
                notional = min(notional, 0.5 * eq_prev)
            if notional < MIN_NOTIONAL:
                skipped["below_min_notional"] += 1
                continue
            if notional > cash:
                skipped["cash"] += 1
                continue
            pe = float(m.O[i, t])
            cash -= notional
            pos[i] = {"qty": notional / (pe * (1 + CS)), "notional": notional, "pe": pe, "e": t, "res": r, "f0": r.f0}
        for i in [i for i, p in pos.items() if p["res"].kind == "stop" and p["res"].bar == t]:                 # stops hit inside this bar
            p = pos.pop(i)
            r = p["res"]
            close(i, p, t, r.px, "stop", r.gap, r.level)
        inv = sum(p["qty"] * m.Cf[i, t] for i, p in pos.items())
        eq_bar[t] = cash + inv
        inv_bar[t] = inv / eq_bar[t] if eq_bar[t] > 0 else 0.0
        eq_prev = eq_bar[t]
    for i, p in list(pos.items()):                                                                              # data ends: mark out at the last close
        close(i, p, T - 1, float(m.Cf[i, T - 1]), "time", False, 0.0)
    pos.clear()
    eq_d = eq_bar[m.day_last]
    prev = np.r_[CAP, eq_d[:-1]]
    tr = pd.DataFrame(trades)
    if len(tr):
        tr["entry_ts"] = m.idx[tr["e"].to_numpy()]
    return Run(spec, mode, eq_d / prev - 1, eq_d, inv_bar[m.day_last], tr, skipped)


# ================================================================================================================ metrics
def window_slice(days: pd.DatetimeIndex, start: str | None, end: str | None) -> slice:
    a = 0 if start is None else int(days.searchsorted(pd.Timestamp(start, tz="UTC")))
    b = len(days) if end is None else int(days.searchsorted(pd.Timestamp(end, tz="UTC")))
    return slice(a, b)


def profit_factor(x: np.ndarray) -> float:
    w, l = x[x > 0].sum(), -x[x < 0].sum()
    return float(w / l) if l > 0 else float("inf")


def run_metrics(r: Run, days: pd.DatetimeIndex, sl: slice) -> dict[str, float]:
    d = r.daily[sl]
    p = hz.perf(d) if len(d) else {"net_return_pct": float("nan"), "max_dd_pct": float("nan"), "sharpe": float("nan"), "ann_pct": float("nan")}
    t = r.trades
    if len(t):
        ts = pd.DatetimeIndex(t["entry_ts"])
        a, b = days[sl.start] if sl.start < len(days) else days[-1], days[min(sl.stop, len(days)) - 1]
        t = t[(ts >= a) & (ts < b + pd.Timedelta(days=1))]
    n = len(t)
    pnl = t["pnl"].to_numpy() if n else np.array([])
    out = {"net_return_pct": p["net_return_pct"], "max_dd_pct": p["max_dd_pct"], "sharpe": p["sharpe"], "trades": n,
           "profit_factor": profit_factor(pnl) if n else float("nan"), "win_rate_pct": float((pnl > 0).mean() * 100) if n else float("nan"),
           "expectancy_pct": float(t["net"].mean() * 100) if n else float("nan"), "stop_rate_pct": float(t["stopped"].mean() * 100) if n else float("nan"),
           "gap_stops": int(t["gap"].sum()) if n else 0, "net_pnl_eur": float(pnl.sum()) if n else 0.0, "avg_exposure_pct": float(r.exposure[sl].mean() * 100) if len(d) else float("nan"),
           "worst_trade_pct": float(t["net"].min() * 100) if n else float("nan"), "worst_trade_eur": float(pnl.min()) if n else float("nan"),
           "worst_day_pct": float(d.min() * 100) if len(d) else float("nan"), "days_below_-1.5pct": int((d < -0.015).sum()) if len(d) else 0,
           "fees_and_costs_eur": float((t["notional"] * (2 * CS)).sum()) if n else 0.0}
    if n and out["gap_stops"] + int(t["stopped"].sum()) > 0:
        st = t[t["stopped"]]
        out["stop_beyond_level_mean_pct"] = float(st["beyond"].mean() * 100) if len(st) else 0.0
        out["stop_beyond_level_p95_pct"] = float(np.percentile(st["beyond"], 95) * 100) if len(st) else 0.0
    return out


def drawdown_events(daily: np.ndarray, levels: tuple[float, ...] = (0.05, 0.10)) -> dict[str, int]:
    """How many distinct drawdown episodes reached each level (the engine goes DEFENSIVE at 5 %, HALT at 10 %)."""
    eq = np.cumprod(1 + daily)
    dd = eq / np.maximum.accumulate(eq) - 1
    out = {}
    for lv in levels:
        below = dd <= -lv
        out[f"episodes_dd_{int(lv * 100)}pct"] = int((below & ~np.r_[False, below[:-1]]).sum())
    return out


# ================================================================================================================ the study
@dataclass
class Study:
    report: dict[str, Any] = field(default_factory=dict)
    tables: dict[str, pd.DataFrame] = field(default_factory=dict)


def _paired_tests(R: dict[str, Run], base: Run, keys: list[str], sl: slice, B: int, seed: int) -> pd.DataFrame:
    D = np.vstack([R[k].daily[sl] - base.daily[sl] for k in keys])
    imp = hz.bootstrap_tests(D, B=B, seed=seed)
    harm = hz.bootstrap_tests(-D, B=B, seed=seed)
    return pd.DataFrame({"mean_diff_bp_per_day": D.mean(1) * 1e4, "t_improve": imp["t"].to_numpy(), "p_improve_fwer": imp["p_fwer"].to_numpy(), "t_harm": harm["t"].to_numpy(),
                         "p_harm_fwer": harm["p_fwer"].to_numpy(), "p_harm_raw": harm["p"].to_numpy()}, index=keys)


def engine_compat(equity: float = CAP) -> pd.DataFrame:
    """Ask the REAL Risk Engine (read-only, unchanged, default limits) how many frozen-style positions it would accept for a given stop distance."""
    import tempfile

    from ..config import CostConfig, RiskLimits
    from ..data.db import Database
    from ..risk.engine import OrderIntent, RiskEngine
    from ..risk.killswitch import KillSwitch
    from ..types import AccountSnapshot, Instrument, Position

    rows = []
    with tempfile.TemporaryDirectory() as td:
        db = Database(":memory:")
        eng = RiskEngine(RiskLimits(), CostConfig(), db, KillSwitch(Path(td) / "KILL", db), False)
        for corr, f in [(c, f) for c in (True, False) for f in (0.03, 0.04, 0.05, risk_stop_fraction(0.25), 0.075, risk_stop_fraction(0.50), 0.10, 0.15, risk_stop_fraction(0.75), 0.20, 0.25, 0.30)]:
            positions: dict[str, Position] = {}
            marks: dict[str, float] = {}
            first: dict[str, Any] = {}
            n_ok = 0
            for k in range(6):
                sym = f"X{k}/EUR"
                inst = Instrument("kraken", sym, f"X{k}EUR", f"X{k}", "EUR", tick_size=0.0001, lot_step=1e-6, min_qty=1e-5, min_notional=0.5)
                entry = 100.0
                acct = AccountSnapshot(ts=0, equity=equity, cash=equity - sum(p.qty * p.avg_price for p in positions.values()), positions=dict(positions), marks=dict(marks),
                                       peak_equity=equity, day_start_equity=equity, week_start_equity=equity)
                it = OrderIntent(ts=0, symbol=sym, instrument=inst, direction=1, entry_price=entry, stop=entry * (1 - f), targets=(), strategy_id="breakout_frozen",
                                 spread_pct=0.10, data_age_s=1.0, correlated_open=k if corr else 0)
                v = eng.size_and_validate(it, acct)
                if k == 0:
                    first = {"approved": v.approved, "notional": v.notional, "notional_pct_equity": v.notional / equity * 100, "risk_pct": v.risk_pct, "binding": v.binding,
                             "reason": "; ".join(v.reasons)[:140]}
                if not v.approved:
                    last_reason = "; ".join(v.reasons)[:140]
                    break
                n_ok += 1
                positions[sym] = Position(sym, v.qty, entry, stop=entry * (1 - f), strategy_id="breakout_frozen", entry_risk=v.risk_money)
                marks[sym] = entry
            else:
                last_reason = ""
            rows.append({"all_positions_in_one_correlation_cluster": corr, "stop_pct": f * 100, "first_position_approved": first["approved"], "first_notional_eur": first["notional"], "first_notional_pct_equity": first["notional_pct_equity"],
                         "first_risk_pct": first["risk_pct"], "first_binding": first["binding"], "first_reason": first["reason"], "positions_accepted_in_a_row": n_ok,
                         "why_the_next_is_refused": last_reason})
    return pd.DataFrame(rows)


def run_study(candles: dict[str, dict[str, pd.DataFrame]], boot_b: int = 2000, seed: int = 7, log=lambda s: None) -> Study:
    st = Study()
    R_: dict[str, Any] = st.report
    specs = variants()
    by_key = {s.key: s for s in specs}
    bases = frozen_bases()
    m = Mkt(candles, bases)
    days = m.days
    first_day = int(np.argmax(m.panel.avail[m.day_last] >= 6))
    cut = int(days.searchsorted(pd.Timestamp(DEV_END, tz="UTC")))
    full, dev, ho = slice(first_day, len(days)), slice(first_day, cut), slice(cut, len(days))
    R_["setup"] = {"spec_sha256": spec_digest(), "assets": len(m.syms), "entry_events": m.entry_events, "first_day": str(days[first_day].date()), "dev_end": DEV_END,
                   "last_day": str(days[-1].date()), "dev_days": cut - first_day, "holdout_days": len(days) - cut, "variants": len(specs), "pre_registered": list(PRE_REGISTERED),
                   "cost_per_side_pct": CS * 100, "stop_extra_slippage_pct": STOP_SLIP * 100, "capital_eur": CAP, "slot_pct": SLOT * 100, "max_positions": MAXPOS, "hold_days": 5,
                   "venue_of_the_prices": "Bitvavo EUR candles (same dataset as docs/v2/HORIZONS-LONGS.md); the stop study does not use Kraken prices"}
    log(f"panel: {len(m.syms)} assets, {m.entry_events} entry events, {len(days)} days")

    # ------------------------------------------------------------------ runs
    runs: dict[str, Run] = {}
    for s in specs:
        runs[s.key] = run_portfolio(m, s, "frozen")
        log(f"portfolio {s.key}: trades={len(runs[s.key].trades)}")
    base = runs["none"]
    free = {s.key: free_trades(m, s) for s in specs}

    rows = []
    for s in specs:
        for lab, sl in (("full", full), ("dev", dev), ("holdout", ho)):
            mt = run_metrics(runs[s.key], days, sl)
            rows.append({"key": s.key, "label": s.label, "family": s.family, "param": s.p, "window": lab, **mt, **{k: v for k, v in drawdown_events(runs[s.key].daily[sl]).items()},
                         "skipped_no_stop": runs[s.key].skipped.get("no_stop_possible", 0)})
    st.tables["portfolio_metrics"] = pd.DataFrame(rows)

    # ------------------------------------------------------------------ trade level (unconstrained): the cleanest paired comparison
    trows = []
    fb = free["none"].set_index(["i", "e"])
    for s in specs:
        f = free[s.key]
        net = f["net"].to_numpy()
        pair = f.set_index(["i", "e"])["net"]
        both = pd.concat([fb["net"].rename("base"), pair.rename("var")], axis=1, join="inner")
        stopped = f["stopped"].to_numpy()
        base_of_stopped = fb.loc[f.index.map(lambda _: None).size and f[f["stopped"]].set_index(["i", "e"]).index.intersection(fb.index), "net"] if stopped.any() else pd.Series(dtype=float)
        trows.append({"key": s.key, "label": s.label, "n_trades": len(f), "mean_net_pct": net.mean() * 100, "median_net_pct": float(np.median(net)) * 100, "pf_trade_returns": profit_factor(net),
                      "win_rate_pct": float((net > 0).mean() * 100), "worst_pct": float(net.min() * 100), "p5_pct": float(np.percentile(net, 5) * 100),
                      "cvar5_pct": float(net[net <= np.percentile(net, 5)].mean() * 100), "stop_rate_pct": float(stopped.mean() * 100), "gap_share_of_stops_pct": float(f.loc[f["stopped"], "gap"].mean() * 100) if stopped.any() else 0.0,
                      "beyond_level_mean_pct": float(f.loc[f["stopped"], "beyond"].mean() * 100) if stopped.any() else 0.0, "beyond_level_p95_pct": float(np.percentile(f.loc[f["stopped"], "beyond"], 95) * 100) if stopped.any() else 0.0,
                      "paired_mean_diff_pct": float((both["var"] - both["base"]).mean() * 100) if len(both) else float("nan"),
                      "stopped_trades_baseline_outcome_mean_pct": float(base_of_stopped.mean() * 100) if len(base_of_stopped) else float("nan"),
                      "stopped_trades_baseline_win_share_pct": float((base_of_stopped > 0).mean() * 100) if len(base_of_stopped) else float("nan")})
    st.tables["trade_level"] = pd.DataFrame(trows)

    # ------------------------------------------------------------------ paired tests, FWER over all stop variants
    stop_keys = [s.key for s in specs if s.key != "none"]
    for lab, sl in (("full", full), ("dev", dev), ("holdout", ho)):
        t = _paired_tests(runs, base, stop_keys, sl, boot_b, seed)
        t.insert(0, "window", lab)
        st.tables[f"paired_{lab}"] = t.reset_index().rename(columns={"index": "key"})
    # trade-level paired test (cluster = entry day), one-sided harm and improvement, FWER over variants
    ent_day = {k: pd.DatetimeIndex(free[k]["entry_ts"]).floor("D") for k in free}
    all_days = pd.DatetimeIndex(sorted(set().union(*[set(v) for v in ent_day.values()])))
    X = np.zeros((len(stop_keys), len(all_days)))
    for r_i, k in enumerate(stop_keys):
        f, b = free[k].reset_index(drop=True), free["none"].reset_index(drop=True)
        mrg = f.merge(b, on=["i", "e"], suffixes=("_v", "_b"), how="inner")
        diff = (mrg["net_v"] - mrg["net_b"]).to_numpy()
        dd_ = pd.DatetimeIndex(mrg["entry_ts_v"]).floor("D")
        s_ = pd.Series(diff, index=dd_).groupby(level=0).sum()
        X[r_i, all_days.get_indexer(s_.index)] = s_.to_numpy()
    imp, harm = hz.bootstrap_tests(X, B=boot_b, seed=seed), hz.bootstrap_tests(-X, B=boot_b, seed=seed)
    st.tables["paired_trades"] = pd.DataFrame({"key": stop_keys, "sum_diff_pct_points": X.sum(1) * 100, "t_improve": imp["t"].to_numpy(), "p_improve_fwer": imp["p_fwer"].to_numpy(),
                                               "t_harm": harm["t"].to_numpy(), "p_harm_fwer": harm["p_fwer"].to_numpy(), "p_harm_raw": harm["p"].to_numpy()})

    # ------------------------------------------------------------------ regimes
    btc = candles["BTC/EUR"]["1d"]["close"].copy()
    btc.index = pd.DatetimeIndex(btc.index).tz_convert("UTC") if pd.DatetimeIndex(btc.index).tz is not None else pd.DatetimeIndex(btc.index).tz_localize("UTC")
    reg = hz.btc_regimes(btc, days)
    reg_rows = []
    keys_reg = ["none", *PRE_REGISTERED, "pct150", "atr4", "range30", "trail4"]
    for k in keys_reg:
        r = runs[k]
        for lab in sorted(set(reg.iloc[first_day:])):
            mask = (reg.to_numpy() == lab)
            mask[:first_day] = False
            d = r.daily[mask]
            t = r.trades
            if len(t):
                tr_reg = reg.reindex(pd.DatetimeIndex(t["entry_ts"]).floor("D")).to_numpy()
                t = t[tr_reg == lab]
            reg_rows.append({"key": k, "regime": lab, "days": int(mask.sum()), "mean_daily_bp": float(d.mean() * 1e4) if len(d) else float("nan"),
                             "compounded_pct": float((np.prod(1 + d) - 1) * 100) if len(d) else float("nan"), "trades": len(t),
                             "pf": profit_factor(t["pnl"].to_numpy()) if len(t) else float("nan"), "stop_rate_pct": float(t["stopped"].mean() * 100) if len(t) else float("nan"),
                             "expectancy_pct": float(t["net"].mean() * 100) if len(t) else float("nan")})
    st.tables["regimes"] = pd.DataFrame(reg_rows)

    # ------------------------------------------------------------------ walk-forward on the SELECTION procedure + random picks
    fl = hz.folds(days, "2022-01-01", 6)
    wf_rows = []
    D = np.vstack([runs[k].daily for k in stop_keys])
    rng = np.random.default_rng(11)
    picks, oos, oos_base, rand_ret = [], [], [], []
    for tr_end, a, b in fl:
        tr = D[:, first_day:tr_end]
        eq = np.cumprod(1 + tr, axis=1)
        dd = (eq / np.maximum.accumulate(eq, axis=1) - 1).min(1)
        score = (eq[:, -1] - 1) / np.maximum(-dd, 0.01)                          # pre-registered criterion: training return per unit of drawdown
        k = int(np.argmax(score))
        picks.append(stop_keys[k])
        oos.append(D[k, a:b])
        oos_base.append(base.daily[a:b])
        rr = np.array([np.prod(1 + D[rng.integers(0, len(stop_keys)), a:b]) - 1 for _ in range(400)])
        rand_ret.append(rr)
        wf_rows.append({"test_start": str(days[a].date()), "test_end": str(days[b - 1].date()), "picked": stop_keys[k], "train_score": float(score[k]),
                        "oos_return_pct": float((np.prod(1 + D[k, a:b]) - 1) * 100), "baseline_return_pct": float((np.prod(1 + base.daily[a:b]) - 1) * 100),
                        "random_pick_median_pct": float(np.median(rr) * 100)})
    st.tables["walk_forward_folds"] = pd.DataFrame(wf_rows)
    o, ob = np.concatenate(oos), np.concatenate(oos_base)
    R_["walk_forward"] = {"folds": len(fl), "criterion": "training net return / max(drawdown, 1 %)", "picks": picks, "oos_selected": hz.perf(o), "oos_baseline_no_stop": hz.perf(ob),
                          "oos_days": int(len(o)), "random_pick_median_return_pct_per_fold": float(np.median(np.concatenate(rand_ret)) * 100),
                          "paired_t_selected_minus_baseline": float((o - ob).mean() / (o - ob).std() * math.sqrt(len(o))) if (o - ob).std() > 0 else 0.0}

    # ------------------------------------------------------------------ sensitivity (family curves) and engine-sizing mode
    st.tables["engine_sizing"] = pd.DataFrame([
        {"stop": f"risk{int(rp * 100):03d}", "risk_pct": rp, "max_positions": mp, **{f"{lab}_{k}": v for lab, sl in (("full", full), ("holdout", ho)) for k, v in
                                                                          run_metrics(rr_, days, sl).items() if k in ("net_return_pct", "max_dd_pct", "trades", "profit_factor", "avg_exposure_pct", "net_pnl_eur")},
         "skipped": json.dumps(rr_.skipped)}
        for rp, mp in ((0.25, 3), (0.50, 2), (0.75, 1)) for rr_ in [run_portfolio(m, by_key[f"risk{int(rp * 100):03d}"], "engine", rp, mp)]])
    st.tables["engine_compat"] = engine_compat()

    # ------------------------------------------------------------------ summary numbers used by the report
    bm = st.tables["portfolio_metrics"]
    R_["baseline"] = {w: bm[(bm.key == "none") & (bm.window == w)].iloc[0].to_dict() for w in ("full", "dev", "holdout")}
    R_["buy_and_hold_equal_weight"] = {"full": hz.perf(m.bh_daily[full]), "dev": hz.perf(m.bh_daily[dev]), "holdout": hz.perf(m.bh_daily[ho])}
    R_["spec_unchanged"] = spec_digest() == R_["setup"]["spec_sha256"]
    st.runs = runs                                                                          # type: ignore[attr-defined]
    st.mkt = m                                                                              # type: ignore[attr-defined]
    return st


def save(st: Study, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    for name, df in st.tables.items():
        df.to_csv(out / f"{name}.csv", index=False, float_format="%.4f")
    (out / "report.json").write_text(json.dumps(st.report, indent=1, default=lambda o: None if (isinstance(o, float) and not math.isfinite(o)) else float(o) if isinstance(o, (np.floating, np.integer)) else str(o)), encoding="utf-8")


def main() -> None:                                                                          # python -m uqai.backtest.catastrophe [candles.pkl] [out_dir]
    import pickle
    import sys
    src = Path(sys.argv[1] if len(sys.argv) > 1 else "var/research/long/candles.pkl")
    out = Path(sys.argv[2] if len(sys.argv) > 2 else "docs/v2/data/stops")
    candles = pickle.loads(src.read_bytes())
    st = run_study(candles, log=lambda s: print(s, flush=True))
    save(st, out)
    print(f"saved to {out}")


if __name__ == "__main__":
    main()
