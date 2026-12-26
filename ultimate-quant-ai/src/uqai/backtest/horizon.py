"""Long-horizon (4h / 8h / 12h / 1d) strategy research engine.  Research only: nothing here can place an order or touch a key.

Design rules (the point of this module is to NOT fool ourselves):
* Causality: a signal is computed from bars that are CLOSED at bar t; the trade enters at the OPEN of bar t+1 and exits at an OPEN (time exit, signal
  exit) or intrabar at a stop price (a gap through the stop fills at the open, not at the stop).  Nothing uses a later bar.
* Costs are paid on every entry and exit (fee + half-spread + slippage, one number per side, `cost_side`), and a stop adds extra slippage.
* Long only: this is what a spot account can do.  A strategy that needs shorts is not testable here and is not pretended to be.
* One position per asset and strategy, no pyramiding.  The portfolio is an equal weight over the assets that exist at that time; idle capital earns 0.
* The benchmark is NOT zero.  Crypto drifted up for years, so any long-only rule looks good by merely being invested.  Each configuration is therefore
  compared with a passive holding of the SAME average exposure (alpha = strategy - exposure * buy&hold), the only fair way to ask "did the timing add value?".
* Many configurations are tested, so a p-value for one of them means nothing: `bootstrap_tests` returns FWER-adjusted p-values (max-t over the whole grid,
  Westfall-Young / White's Reality Check) and Benjamini-Hochberg q-values.  `shuffled_null` re-runs the identical pipeline on data whose time structure was
  destroyed to measure how often the pipeline invents an edge from nothing.
"""
from __future__ import annotations

import math
import multiprocessing as mp
from dataclasses import dataclass, field
from typing import Any, Callable

import numpy as np
import pandas as pd

BPD = {"4h": 6, "8h": 3, "12h": 2, "1d": 1}                         # bars per day
STEP_MS = {"4h": 14_400_000, "8h": 28_800_000, "12h": 43_200_000, "1d": 86_400_000}
HOLD_DAYS = (1, 2, 3, 5, 10, 20, 40)
COST_SIDE = 0.0050                                                   # 0.40 % taker fee + 0.10 % half-spread/slippage, per side (1.0 % round trip)
STOP_SLIP = 0.002                                                    # extra slippage when a stop fills
MIN_XS_ASSETS = 6

FAMILIES: dict[str, list[dict[str, float]]] = {
    "trend_following": [{"F": 5, "S": 20}, {"F": 10, "S": 50}, {"F": 20, "S": 100}],
    "breakout": [{"N": 10}, {"N": 20}, {"N": 55}],
    "pullback": [{"T": 50, "k": 1.0}, {"T": 50, "k": 1.5}, {"T": 100, "k": 1.0}, {"T": 100, "k": 1.5}],
    "swing": [{"N": 5}, {"N": 10}],
    "momentum_ts": [{"M": 10}, {"M": 30}, {"M": 90}],
    "momentum_xs": [{"M": 10}, {"M": 30}, {"M": 90}],
    "mean_reversion": [{"L": 10, "k": 2.0}, {"L": 10, "k": 2.5}, {"L": 20, "k": 2.0}, {"L": 20, "k": 2.5}],
}
CAP_DAYS = {"pullback": 20, "swing": 20, "mean_reversion": 20}       # a dip trade that has not worked after 20 days is closed


# ====================================================================================================================== data
@dataclass
class Asset:
    sym: str
    tf: str
    idx: pd.DatetimeIndex
    o: np.ndarray
    h: np.ndarray
    l: np.ndarray
    c: np.ndarray
    filled: int = 0

    @property
    def n(self) -> int:
        return len(self.c)

    @property
    def o_ext(self) -> np.ndarray:
        """Opens plus a last element = last close, so the final bar has a defined 'next open'."""
        return np.append(self.o, self.c[-1])


def make_asset(sym: str, tf: str, df: pd.DataFrame) -> Asset:
    """Candles -> arrays on a gap-free grid.  A bar with no trade (the venue omits it) is a flat bar at the previous close: no trade means no price change."""
    full = pd.date_range(df.index[0], df.index[-1], freq=pd.Timedelta(milliseconds=STEP_MS[tf]))
    d = df.reindex(full)
    missing = d["close"].isna()
    c = d["close"].ffill()
    return Asset(sym, tf, full, d["open"].fillna(c).to_numpy(float), d["high"].fillna(c).to_numpy(float), d["low"].fillna(c).to_numpy(float),
                 c.to_numpy(float), int(missing.sum()))


def resample_asset(a: Asset, tf: str) -> Asset:
    """Aggregate a finer asset into a coarser timeframe (open of the first bar, highest high, lowest low, close of the last), keeping only COMPLETE groups.
    Used by the null experiment so that the 4h, 8h, 12h and 1d views of a shuffled market stay consistent with each other."""
    k = STEP_MS[tf] // STEP_MS[a.tf]
    ms = a.idx.as_unit("ms").asi8
    aligned = np.flatnonzero(ms % STEP_MS[tf] == 0)
    if len(aligned) == 0:
        raise ValueError("no bar aligned on the coarser grid")
    start = int(aligned[0])
    ng = (a.n - start) // k
    if ng <= 0:
        raise ValueError("not enough bars")
    sl = slice(start, start + ng * k)
    o, h, l, c = (x[sl].reshape(ng, k) for x in (a.o, a.h, a.l, a.c))
    return Asset(a.sym, tf, a.idx[sl][::k], o[:, 0].copy(), h.max(1), l.min(1), c[:, -1].copy(), 0)


class Ind:
    """Cached causal indicators of one asset.  Every rolling window ends at the current (closed) bar."""

    def __init__(self, a: Asset):
        self.a, self._c = a, {}

    def _get(self, key: tuple, fn: Callable[[], np.ndarray]) -> np.ndarray:
        if key not in self._c:
            self._c[key] = fn()
        return self._c[key]

    def sma(self, w: int) -> np.ndarray:
        return self._get(("sma", w), lambda: pd.Series(self.a.c).rolling(w).mean().to_numpy())

    def std(self, w: int) -> np.ndarray:
        return self._get(("std", w), lambda: pd.Series(self.a.c).rolling(w).std().to_numpy())

    def ema(self, w: int) -> np.ndarray:
        return self._get(("ema", w), lambda: pd.Series(self.a.c).ewm(span=w, adjust=False, min_periods=w).mean().to_numpy())

    def hh(self, w: int) -> np.ndarray:           # highest high of the previous w bars (excludes the current bar)
        return self._get(("hh", w), lambda: pd.Series(self.a.h).rolling(w).max().shift(1).to_numpy())

    def ll(self, w: int) -> np.ndarray:           # lowest low of the previous w bars (excludes the current bar)
        return self._get(("ll", w), lambda: pd.Series(self.a.l).rolling(w).min().shift(1).to_numpy())

    def llinc(self, w: int) -> np.ndarray:        # lowest low of the last w bars INCLUDING the current one
        return self._get(("llinc", w), lambda: pd.Series(self.a.l).rolling(w).min().to_numpy())

    def ret(self, w: int) -> np.ndarray:
        return self._get(("ret", w), lambda: (pd.Series(self.a.c) / pd.Series(self.a.c).shift(w) - 1).to_numpy())

    def sigd(self) -> np.ndarray:                 # daily volatility estimate (30 days of bar log returns, scaled to a day)
        bpd = BPD[self.a.tf]
        return self._get(("sigd",), lambda: (np.log(pd.Series(self.a.c) / pd.Series(self.a.c).shift(1)).rolling(30 * bpd).std() * math.sqrt(bpd)).to_numpy())


def _evt(state: np.ndarray) -> np.ndarray:
    s = np.asarray(state, bool)
    e = s.copy()
    e[1:] &= ~s[:-1]
    e[0] = False
    return e


# ====================================================================================================================== panel
class Panel:
    """All assets of one timeframe on a common time axis (an asset only exists from its first bar)."""

    def __init__(self, assets: dict[str, Asset]):
        self.assets = assets
        self.tf = next(iter(assets.values())).tf
        start = min(a.idx[0] for a in assets.values())
        end = max(a.idx[-1] for a in assets.values())
        self.idx = pd.date_range(start, end, freq=pd.Timedelta(milliseconds=STEP_MS[self.tf]))
        self.T = len(self.idx)
        self.off = {s: int(self.idx.get_loc(a.idx[0])) for s, a in assets.items()}
        self.syms = list(assets)
        self.avail = np.zeros(self.T, float)                       # number of assets alive at each bar
        bh = np.zeros(self.T)
        for s, a in assets.items():
            o = self.off[s]
            self.avail[o:o + a.n] += 1
            oe = a.o_ext
            bh[o:o + a.n] += oe[1:] / oe[:-1] - 1
        self.nav = np.maximum(self.avail, 1)
        self.bh_bar = bh / self.nav
        days = self.idx.floor("D")
        self.day_start = np.flatnonzero(np.r_[True, days[1:] != days[:-1]])
        self.days = pd.DatetimeIndex(days[self.day_start])
        self.day_id = np.cumsum(np.r_[0, (days[1:] != days[:-1]).astype(int)])
        self.day_epoch = self.days.as_unit("s").asi8 // 86400                 # UTC day number of each panel day

    def daily(self, bar_ret: np.ndarray) -> np.ndarray:
        return np.expm1(np.add.reduceat(np.log1p(np.clip(bar_ret, -0.999, None)), self.day_start))

    def xs_rank(self, M: int) -> dict[str, np.ndarray]:
        """Percentile rank (0..1) of the M-day return among the assets alive at that bar, per asset (NaN if fewer than MIN_XS_ASSETS are alive)."""
        w = M * BPD[self.tf]
        df = pd.DataFrame({s: pd.Series(a.c, index=a.idx).reindex(self.idx) for s, a in self.assets.items()})
        r = df / df.shift(w) - 1
        rk = r.rank(axis=1, pct=True)
        rk[r.notna().sum(axis=1) < MIN_XS_ASSETS] = np.nan
        return {s: rk[s].to_numpy()[self.off[s]:self.off[s] + self.assets[s].n] for s in self.syms}


# ====================================================================================================================== signals
def signals(fam: str, p: dict[str, float], a: Asset, ind: Ind, xs_rank: np.ndarray | None) -> tuple[np.ndarray, np.ndarray]:
    """(entry event at the close of bar t, exit signal at the close of bar t).  Both NaN-safe: a missing indicator is 'no signal'."""
    bpd, c = BPD[a.tf], a.c
    d = lambda days: max(2, int(round(days * bpd)))                                                        # noqa: E731 - days -> bars
    if fam == "trend_following":
        state = ind.ema(d(p["F"])) > ind.ema(d(p["S"]))
        return _evt(state), ~state
    if fam == "breakout":
        n = d(p["N"])
        return _evt(c > ind.hh(n)), c < ind.ll(max(2, n // 2))
    if fam in ("pullback", "mean_reversion"):
        L = d(20 if fam == "pullback" else p["L"])
        z = (c - ind.sma(L)) / ind.std(L)
        cond = z <= -p["k"]
        if fam == "pullback":
            cond = cond & (c > ind.sma(d(p["T"])))
        return _evt(cond), z >= 0
    if fam == "swing":
        n = d(p["N"])
        lowest = ind.llinc(n)
        prev_low_was_n_low = np.r_[False, a.l[:-1] <= lowest[:-1]]
        cond = prev_low_was_n_low & (c > np.r_[np.inf, a.h[:-1]]) & (c > ind.sma(d(50)))
        return cond, c < ind.ll(max(2, n // 2))
    if fam == "momentum_ts":
        state = ind.ret(d(p["M"])) > 0
        return _evt(state), ~state
    if fam == "momentum_xs":
        assert xs_rank is not None
        state = xs_rank >= 0.7
        return _evt(state), ~(xs_rank >= 0.5)
    raise ValueError(f"unknown family {fam!r}")


# ====================================================================================================================== simulation
@dataclass
class Sim:
    lr: np.ndarray                   # per-bar log return of the position (0 when flat), costs included
    e: np.ndarray                    # entry bar
    x: np.ndarray                    # exit bar (the position is held during bars e .. x-1)
    net: np.ndarray                  # net trade return
    gross: np.ndarray                # trade return before costs
    stopped: np.ndarray


def simulate(a: Asset, entry: np.ndarray, exit_sig: np.ndarray, hold_bars: int | None, cap_bars: int | None, cost_side: float = COST_SIDE,
             stop_k: float | None = None, sigd: np.ndarray | None = None) -> Sim:
    n, oe = a.n, a.o_ext
    lr_all = np.log(oe[1:] / oe[:-1])
    lr = np.zeros(n)
    exits = np.flatnonzero(exit_sig)
    E: list[int] = []
    X: list[int] = []
    NET: list[float] = []
    GR: list[float] = []
    ST: list[bool] = []
    busy = 0
    lc, ld = math.log1p(cost_side), math.log1p(-cost_side)
    for t in np.flatnonzero(entry):
        e = t + 1
        if e >= n:
            break
        if e < busy:
            continue
        if hold_bars is not None:
            x = min(e + hold_bars, n)
        else:
            j = int(np.searchsorted(exits, e))
            x = int(exits[j]) + 1 if j < len(exits) else n
            if cap_bars:
                x = min(x, e + cap_bars)
            x = min(x, n)
        stopped, exit_px = False, oe[x]
        if stop_k is not None and sigd is not None and np.isfinite(sigd[t]):
            stop = oe[e] * (1 - min(stop_k * sigd[t], 0.5))
            hit = np.flatnonzero(a.l[e:x] <= stop)
            if len(hit):
                b = e + int(hit[0])
                stopped, exit_px = True, min(a.o[b], stop) * (1 - STOP_SLIP)
                seg = lr_all[e:b]
                lr[e:b] += seg
                lr[b] += math.log(exit_px / a.o[b])
                lr[e] -= lc
                lr[b] += ld
                x = b + 1
                E.append(e); X.append(x)
                NET.append(exit_px * (1 - cost_side) / (oe[e] * (1 + cost_side)) - 1)
                GR.append(exit_px / oe[e] - 1)
                ST.append(True)
                busy = x
                continue
        lr[e:x] += lr_all[e:x]
        lr[e] -= lc
        lr[x - 1] += ld
        E.append(e); X.append(x)
        NET.append(oe[x] * (1 - cost_side) / (oe[e] * (1 + cost_side)) - 1)
        GR.append(oe[x] / oe[e] - 1)
        ST.append(False)
        busy = x
    return Sim(lr, np.asarray(E, int), np.asarray(X, int), np.asarray(NET), np.asarray(GR), np.asarray(ST, bool))


# ====================================================================================================================== grid
def config_name(tf: str, fam: str, p: dict[str, float], exit_mode: str) -> str:
    return f"{tf}|{fam}|{','.join(f'{k}={v:g}' for k, v in p.items())}|{exit_mode}"


_PANELS: dict[str, Panel] = {}
_INDS: dict[str, dict[str, Ind]] = {}
_OPTS: dict[str, Any] = {}


def _init(panels: dict[str, Panel], opts: dict[str, Any]) -> None:
    global _PANELS, _INDS, _OPTS
    _PANELS, _OPTS = panels, opts
    _INDS = {tf: {s: Ind(a) for s, a in pan.assets.items()} for tf, pan in panels.items()}


def _job(job: tuple[str, str, int]) -> list[dict[str, Any]]:
    tf, fam, pi = job
    pan, inds, bpd = _PANELS[tf], _INDS[tf], BPD[tf]
    p = FAMILIES[fam][pi]
    cost, stop_k = _OPTS.get("cost_side", COST_SIDE), _OPTS.get("stop_k")
    ranks = pan.xs_rank(int(p["M"])) if fam == "momentum_xs" else {}
    sig = {s: signals(fam, p, a, inds[s], ranks.get(s)) for s, a in pan.assets.items()}
    out = []
    for mode in [f"H{h}d" for h in HOLD_DAYS] + ["sig"]:
        hold = int(mode[1:-1]) * bpd if mode != "sig" else None
        cap = CAP_DAYS.get(fam, 0) * bpd or None
        bar = np.zeros(pan.T)
        pos = np.zeros(pan.T)
        ent_day, nets, grosses, holds, syms = [], [], [], [], []
        for s, a in pan.assets.items():
            entry, ex = sig[s]
            sm = simulate(a, entry, ex, hold, cap, cost, stop_k, inds[s].sigd() if stop_k else None)
            o = pan.off[s]
            bar[o:o + a.n] += np.expm1(sm.lr)
            held = np.zeros(a.n)
            if len(sm.e):
                d = np.zeros(a.n + 1)
                np.add.at(d, sm.e, 1)
                np.add.at(d, sm.x, -1)
                held = np.cumsum(d[:-1])
            pos[o:o + a.n] += held
            ent_day.append(pan.day_epoch[pan.day_id[o + sm.e]] if len(sm.e) else np.zeros(0, int))
            nets.append(sm.net); grosses.append(sm.gross); holds.append((sm.x - sm.e) / bpd)
            syms.append(np.full(len(sm.e), pan.syms.index(s), int))
        net, gross = np.concatenate(nets), np.concatenate(grosses)
        out.append({
            "name": config_name(tf, fam, p, mode), "tf": tf, "family": fam, "params": p, "exit": mode,
            "daily": pan.daily(bar / pan.nav).astype(np.float32),
            "exposure": float((pos / pan.nav).mean()),
            "ent_day": np.concatenate(ent_day), "net": net.astype(np.float32), "gross": gross.astype(np.float32),
            "hold_days": np.concatenate(holds).astype(np.float32), "sym_i": np.concatenate(syms),
        })
    return out


@dataclass
class Grid:
    names: list[str]
    meta: pd.DataFrame
    daily: np.ndarray                 # K x D  strategy daily return (net of costs)
    bh_daily: dict[str, np.ndarray]   # per timeframe, equal weight buy and hold, D
    exposure: np.ndarray              # K
    days: pd.DatetimeIndex            # D
    trades: dict[str, dict[str, np.ndarray]]
    syms: list[str]
    opts: dict[str, Any] = field(default_factory=dict)

    def alpha(self) -> np.ndarray:
        """Strategy minus the passive holding of the same average exposure (daily)."""
        bh = np.stack([self.bh_daily[t] for t in self.meta["tf"]])
        return self.daily - self.exposure[:, None] * bh


def run_grid(assets_by_tf: dict[str, dict[str, Asset]], workers: int = 4, **opts: Any) -> Grid:
    panels = {tf: Panel(a) for tf, a in assets_by_tf.items()}
    jobs = [(tf, fam, i) for tf in panels for fam, ps in FAMILIES.items() for i in range(len(ps))]
    if workers > 1:
        ctx = mp.get_context("fork")
        with ctx.Pool(workers, initializer=_init, initargs=(panels, opts)) as pool:
            res = [r for chunk in pool.imap_unordered(_job, jobs, chunksize=1) for r in chunk]
    else:
        _init(panels, opts)
        res = [r for j in jobs for r in _job(j)]
    res.sort(key=lambda r: r["name"])
    day0 = min(p.days[0] for p in panels.values())
    day1 = max(p.days[-1] for p in panels.values())
    days = pd.date_range(day0, day1, freq="D")
    def to_days(pan: Panel, x: np.ndarray) -> np.ndarray:
        s = pd.Series(x, index=pan.days)
        return s.reindex(days).fillna(0.0).to_numpy(np.float32)
    daily = np.stack([to_days(panels[r["tf"]], r["daily"]) for r in res])
    bh = {tf: to_days(p, p.daily(p.bh_bar)) for tf, p in panels.items()}
    syms = sorted({s for p in panels.values() for s in p.syms})
    meta = pd.DataFrame([{"name": r["name"], "tf": r["tf"], "family": r["family"], "params": r["params"], "exit": r["exit"]} for r in res])
    trades = {r["name"]: {k: r[k] for k in ("ent_day", "net", "gross", "hold_days", "sym_i")} for r in res}
    return Grid(list(meta["name"]), meta, daily, bh, np.array([r["exposure"] for r in res]), days, trades,
                list(panels[next(iter(panels))].syms), opts)


# ====================================================================================================================== statistics
def trade_stats(net: np.ndarray, gross: np.ndarray | None = None, hold: np.ndarray | None = None) -> dict[str, float]:
    n = len(net)
    if n == 0:
        return {"n": 0, "win": np.nan, "exp_pct": np.nan, "med_pct": np.nan, "pf": np.nan, "gross_pct": np.nan, "hold_d": np.nan}
    w, l = net[net > 0].sum(), -net[net < 0].sum()
    return {"n": n, "win": float((net > 0).mean()), "exp_pct": float(net.mean() * 100), "med_pct": float(np.median(net) * 100),
            "pf": float(w / l) if l > 0 else np.inf, "gross_pct": float(gross.mean() * 100) if gross is not None else np.nan,
            "hold_d": float(hold.mean()) if hold is not None else np.nan}


def max_drawdown(daily_ret: np.ndarray) -> float:
    eq = np.cumprod(1 + daily_ret)
    return float((eq / np.maximum.accumulate(eq) - 1).min())


def perf(daily_ret: np.ndarray) -> dict[str, float]:
    r = np.asarray(daily_ret, float)
    sd = r.std()
    return {"net_return_pct": float((np.prod(1 + r) - 1) * 100), "ann_pct": float((np.prod(1 + r) ** (365 / max(len(r), 1)) - 1) * 100),
            "sharpe": float(r.mean() / sd * math.sqrt(365)) if sd > 0 else np.nan, "max_dd_pct": max_drawdown(r) * 100}


def boot_counts(T: int, B: int, mean_block: int, rng: np.random.Generator) -> np.ndarray:
    """Stationary-bootstrap resample counts (B x T): how many times each day appears in each resample (blocks of ~mean_block days keep autocorrelation)."""
    out = np.zeros((B, T), np.float32)
    ar = np.arange(T)
    for b in range(B):
        starts = rng.random(T) < 1 / mean_block
        starts[0] = True
        bid = np.cumsum(starts) - 1
        first = ar[starts]
        pos = rng.integers(0, T, size=int(starts.sum()))
        out[b] = np.bincount((pos[bid] + (ar - first[bid])) % T, minlength=T)
    return out


def bootstrap_tests(X: np.ndarray, B: int = 2000, mean_block: int = 10, seed: int = 7) -> pd.DataFrame:
    """One-sided tests that the mean of each row of X (K x T, e.g. daily alpha) is > 0.
    Returns the mean, a studentised t, the unadjusted bootstrap p, the max-t family-wise adjusted p (valid for the WHOLE grid at once) and the BH q-value."""
    K, T = X.shape
    rng = np.random.default_rng(seed)
    cnt = boot_counts(T, B, mean_block, rng)
    mean = X.mean(1)
    bm = (X.astype(np.float64) @ cnt.T.astype(np.float64)) / T                        # K x B
    se = bm.std(1) + 1e-18
    t = mean / se
    cen = (bm - mean[:, None]) / se[:, None]
    p = (cen >= t[:, None]).mean(1)
    maxb = cen.max(0)
    p_adj = np.array([(maxb >= ti).mean() for ti in t])
    order = np.argsort(p)
    q = np.empty(K)
    prev = 1.0
    for rank, i in enumerate(order[::-1]):
        k = K - rank
        prev = min(prev, p[i] * K / k)
        q[i] = prev
    return pd.DataFrame({"mean": mean, "t": t, "p": p, "p_fwer": p_adj, "q_bh": q})


# ====================================================================================================================== regimes
def btc_regimes(btc_close_daily: pd.Series, days: pd.DatetimeIndex) -> pd.Series:
    """Regime of each day, known at the START of that day (it uses closes up to the previous day): trend = BTC above/below its 200-day average;
    volatility = BTC 30-day realised vol above/below its own expanding median (no look-ahead).  'warmup' until both exist."""
    c = btc_close_daily.reindex(days).ffill()
    trend = c > c.rolling(200).mean()
    rv = np.log(c / c.shift(1)).rolling(30).std()
    hv = rv > rv.expanding(min_periods=365).median()
    lab = pd.Series(np.where(trend, "bull", "bear"), index=days) + "_" + pd.Series(np.where(hv, "highvol", "lowvol"), index=days)
    ok = c.rolling(200).mean().notna() & rv.expanding(min_periods=365).median().notna()
    lab[~ok] = "warmup"
    return lab.shift(1).fillna("warmup")


# ====================================================================================================================== walk-forward
def _tstat(a: np.ndarray) -> np.ndarray:
    sd = a.std(axis=-1)
    return np.where(sd > 0, a.mean(axis=-1) / (sd + 1e-18) * math.sqrt(a.shape[-1]), -np.inf)


def folds(days: pd.DatetimeIndex, first_test: str, months: int) -> list[tuple[int, int, int]]:
    """(train_end, test_start, test_end) as day indices; the training window is everything BEFORE the test window (expanding)."""
    out, start = [], pd.Timestamp(first_test, tz="UTC")
    while start < days[-1]:
        end = min(start + pd.DateOffset(months=months), days[-1] + pd.Timedelta(days=1))
        a, b = int(days.searchsorted(start)), int(days.searchsorted(end))
        if b > a:
            out.append((a, a, b))
        start = end
    return out


def walk_forward(alpha: np.ndarray, eligible: np.ndarray, fl: list[tuple[int, int, int]], select: Callable[[np.ndarray, np.ndarray], int | None] | None = None,
                 n_random: int = 400, seed: int = 11) -> dict[str, Any]:
    """Expanding-window walk-forward of the SELECTION procedure: at each fold the configuration with the best training t-stat (among `eligible` ones) is
    applied, unchanged, to the next window.  Also returns the out-of-sample alpha of random picks, i.e. what choosing blindly would have given."""
    K, D = alpha.shape
    rng = np.random.default_rng(seed)
    oos = np.full(D, np.nan)
    picks = []
    rand = np.zeros(n_random)
    cnt = 0
    for tr_end, a, b in fl:
        if tr_end < 250:
            continue
        ts = _tstat(alpha[:, :tr_end])
        ts = np.where(eligible, ts, -np.inf)
        k = int(np.argmax(ts)) if select is None else select(alpha[:, :tr_end], eligible)
        if k is None or not np.isfinite(ts[k]):
            continue
        picks.append((a, b, k, float(ts[k])))
        oos[a:b] = alpha[k, a:b]
        elig_idx = np.flatnonzero(eligible)
        rk = rng.choice(elig_idx, size=n_random)
        rand += alpha[rk, a:b].mean(1) * (b - a)
        cnt += b - a
    m = ~np.isnan(oos)
    return {"oos_alpha": oos, "picks": picks, "oos_mean": float(oos[m].mean()) if m.any() else np.nan, "n_days": int(m.sum()),
            "random_dist": rand / max(cnt, 1)}


# ====================================================================================================================== null
def shuffle_asset(a: Asset, rng: np.random.Generator) -> Asset:
    """Same bar shapes (open/high/low/close relative to the previous close) in a random order: the marginal distribution of bars is kept, every trace of
    serial structure (trends, mean reversion, volatility clustering) is destroyed.  No strategy can have a real edge on this data."""
    pc = np.r_[a.o[0], a.c[:-1]]
    rel = np.stack([a.o / pc, a.h / pc, a.l / pc, a.c / pc], axis=1)[1:]
    rel = rel[rng.permutation(len(rel))]
    c = np.r_[a.c[0], a.c[0] * np.cumprod(rel[:, 3])]
    prev = c[:-1]
    o, h, l = (np.r_[x0, prev * rel[:, j]] for x0, j in ((a.o[0], 0), (a.h[0], 1), (a.l[0], 2)))
    return Asset(a.sym, a.tf, a.idx, o, h, l, c, 0)


def shuffle_panel(assets: dict[str, Asset], rng: np.random.Generator) -> dict[str, Asset]:
    """Joint version of `shuffle_asset`: ONE random permutation of the common time axis is applied to every asset, so bars that happened at the same moment
    still happen together (the correlation between assets, the market-wide moves) while trends, mean reversion and volatility clustering are destroyed.
    An asset that listed later only uses the part of the permutation that falls inside its own life, in the order it appears."""
    union = assets[next(iter(assets))].idx
    for a in assets.values():
        union = union.union(a.idx)
    T = len(union)
    perm = rng.permutation(T)
    out = {}
    for s, a in assets.items():
        off = int(union.get_loc(a.idx[0]))
        pc = np.r_[a.o[0], a.c[:-1]]
        rel = np.stack([a.o / pc, a.h / pc, a.l / pc, a.c / pc], axis=1)         # row 0 is the first bar (relative to its own open)
        rel[0] = a.o[0] / a.o[0], a.h[0] / a.o[0], a.l[0] / a.o[0], a.c[0] / a.o[0]
        pos = perm[(perm >= off) & (perm < off + a.n)] - off                       # this asset's bars, in the shuffled common order
        r = rel[pos]
        c = a.o[0] * np.cumprod(r[:, 3])
        prev = np.r_[a.o[0], c[:-1]]
        out[s] = Asset(s, a.tf, a.idx, prev * r[:, 0], prev * r[:, 1], prev * r[:, 2], c, 0)
    return out
