"""The 13 strategies. Each one: explicit entry, stop, targets, invalidation, favourable/unfavourable regimes.

They emit Signals only. Long and short are both produced; the Decision Engine drops shorts on spot instruments.
Strategies that need data nobody supplies (liquidations / funding / open interest) return nothing until a REAL provider
fills `snapshot.derivs`; they never fabricate those inputs.
"""
from __future__ import annotations

from typing import Any

import numpy as np

from ..analysis import advanced as adv
from ..analysis.mtf import TFView
from ..snapshot import MarketSnapshot
from ..types import MovePhase, Regime, Signal
from .base import Strategy, sgn

TRENDS = frozenset({Regime.TREND_UP, Regime.TREND_DOWN})


def col(v: TFView, name: str, back: int = 0) -> float:
    i = v.i - back
    c = v.frame.col(name)
    if c is None:
        raise KeyError(name)
    return float(c[i]) if i >= 0 else float("nan")


def flag_any(v: TFView, names: tuple[str, ...], n: int) -> bool:
    lo, hi = max(0, v.i - n + 1), v.i + 1
    for name in names:
        c = v.frame.col(name)
        if c is None:
            raise KeyError(name)
        if c[lo:hi].any():
            return True
    return False


class TrendFollowing(Strategy):
    id, signal_tf = "trend_following", "15m"
    family = "trend"
    favorable = frozenset({Regime.TREND_UP, Regime.TREND_DOWN, Regime.EXPANSION})
    unfavorable = frozenset({Regime.RANGE, Regime.DISORDERLY, Regime.EXCEPTIONAL, Regime.LOW_LIQUIDITY})
    default_params = {"min_adx_htf": 20.0, "max_dist_atr": 2.5, "stop_atr": 1.5}
    rr_targets = (2.0, 3.5)
    max_bars_in_trade = 96
    features = frozenset({"ema", "adx", "donchian", "macd", "swing"})

    def _evaluate(self, snap, v):
        h, P, r, out = snap.v("1h"), self.params, v.row, []
        if h is None:
            return out
        for d in (1, -1):
            if snap.mtf.htf_bias * d < 0.34 or h["adx"] < P["min_adx_htf"]:
                continue
            if d * (r["ema20"] - r["ema50"]) <= 0 or d * (r["close"] - r["ema20"]) <= 0:
                continue
            brk = r["close"] > r["don_hi"] if d > 0 else r["close"] < r["don_lo"]
            cross = (d * (r["ema9"] - r["ema20"]) > 0 and d * r["macd_hist"] > 0 and any(d * (col(v, "ema9", k) - col(v, "ema20", k)) <= 0 for k in (1, 2, 3)))
            if not (brk or cross) or abs(r["dist_ema20_atr"]) > P["max_dist_atr"]:
                continue
            if not (self.rsi_ok(r["rsi"], 50, 76) if d > 0 else self.rsi_ok(r["rsi"], 24, 50)):
                continue
            sw = r["sl"] if d > 0 else r["sh"]
            base_stop = r["close"] - d * P["stop_atr"] * r["atr"]
            stop = min(base_stop, sw - 0.25 * r["atr"]) if d > 0 and not np.isnan(sw) and sw < r["close"] else (
                max(base_stop, sw + 0.25 * r["atr"]) if d < 0 and not np.isnan(sw) and sw > r["close"] else base_stop)
            s = self.build(snap, v, d, r["close"], stop, self.conf(0.5, 0.1 * (snap.mtf.independent_confirmations(d) - 1), 0.1 if brk and cross else 0.0, min(0.1, (h["adx"] - 20) / 100)),
                           f"{'long' if d > 0 else 'short'} trend: 1h bias {snap.mtf.htf_bias:+.2f}, 1h ADX {h['adx']:.0f}, {'Donchian break' if brk else 'EMA9/20 cross'}",
                           "15m close back through EMA50 or 1h bias flips", extra={"htf_bias"})
            if s:
                out.append(s)
        return out

    def exit_check(self, direction, snap):
        v = snap.v("15m")
        if v is not None and direction * (v["close"] - v["ema50"]) < 0:
            return "trend broken: 15m close through EMA50"
        return None


class TrendPullback(Strategy):
    id, signal_tf, prefers_limit = "trend_pullback", "15m", True
    family = "trend"
    favorable = frozenset({Regime.TREND_UP, Regime.TREND_DOWN})
    unfavorable = frozenset({Regime.RANGE, Regime.DISORDERLY, Regime.EXCEPTIONAL, Regime.LOW_LIQUIDITY, Regime.COMPRESSION})
    rr_targets = (2.0, 3.0)
    max_bars_in_trade = 72
    features = frozenset({"ema", "rsi", "pa", "swing"})

    def _evaluate(self, snap, v):
        r, out = v.row, []
        w = v.window(20)
        for d in (1, -1):
            if snap.mtf.htf_bias * d < 0.34 or d * (r["ema20"] - r["ema50"]) <= 0:
                continue
            impulse = (w["close"].max() >= r["ema20"] + 1.5 * r["atr"]) if d > 0 else (w["close"].min() <= r["ema20"] - 1.5 * r["atr"])
            touched = (r["low"] <= r["ema20"] + 0.2 * r["atr"] and r["close"] >= r["ema50"] - 0.5 * r["atr"]) if d > 0 else (
                r["high"] >= r["ema20"] - 0.2 * r["atr"] and r["close"] <= r["ema50"] + 0.5 * r["atr"])
            rsi_ok = (self.rsi_ok(r["rsi"], 38, 58) and r["rsi"] > col(v, "rsi", 1)) if d > 0 else (self.rsi_ok(r["rsi"], 42, 62) and r["rsi"] < col(v, "rsi", 1))
            rej = (r["rej_bull"] or r["pin_bull"] or r["engulf_bull"]) if d > 0 else (r["rej_bear"] or r["pin_bear"] or r["engulf_bear"])
            if not (impulse and touched and rsi_ok and rej):
                continue
            ext = w["low"].iloc[-3:].min() if d > 0 else w["high"].iloc[-3:].max()
            stop = min(ext - 0.1 * r["atr"], r["ema50"] - 0.5 * r["atr"]) if d > 0 else max(ext + 0.1 * r["atr"], r["ema50"] + 0.5 * r["atr"])
            risk = abs(r["close"] - stop)
            lvl = r["sh"] if d > 0 else r["sl"]
            tg = [r["close"] + d * 2.0 * risk, r["close"] + d * 3.0 * risk]
            if not np.isnan(lvl) and (lvl - r["close"]) * d >= 1.3 * risk:
                tg = [lvl] + [t for t in tg if (t - lvl) * d > 0]
            s = self.build(snap, v, d, r["close"], stop, self.conf(0.52, 0.1 * (snap.mtf.independent_confirmations(d) - 1), 0.08 if r["engulf_bull" if d > 0 else "engulf_bear"] else 0.0),
                           f"{'long' if d > 0 else 'short'} pullback to EMA20/50 in trend, RSI {r['rsi']:.0f} turning, rejection candle",
                           "close beyond EMA50 by 0.5 ATR or HTF bias flips", targets=tuple(tg), zone=(r["ema20"] - 0.3 * r["atr"], r["ema20"] + 0.2 * r["atr"]), limit=True)
            if s:
                out.append(s)
        return out

    def exit_check(self, direction, snap):
        v = snap.v("15m")
        return "pullback failed: close through EMA50" if v is not None and direction * (v["close"] - v["ema50"]) < -0.5 * v["atr"] else None


class Breakout(Strategy):
    id, signal_tf = "breakout", "15m"
    family = "breakout"
    favorable = frozenset({Regime.COMPRESSION, Regime.EXPANSION, Regime.TREND_UP, Regime.TREND_DOWN})
    unfavorable = frozenset({Regime.RANGE, Regime.DISORDERLY, Regime.EXCEPTIONAL, Regime.LOW_LIQUIDITY})
    rr_targets = (2.0, 3.0)
    max_bars_in_trade = 48
    features = frozenset({"donchian", "volume", "squeeze", "adx"})

    def _evaluate(self, snap, v):
        r, out = v.row, []
        for d in (1, -1):
            lvl = r["don_hi"] if d > 0 else r["don_lo"]
            if np.isnan(lvl) or d * (r["close"] - lvl) <= 0 or r["body"] < 0.8 * r["atr"] or r["rvol"] < 1.5:
                continue
            if not flag_any(v, ("squeeze", "consolidation"), 8) or r["adx"] <= col(v, "adx", 1):
                continue
            if snap.mtf.htf_bias * d < -0.34 or abs(r["dist_ema20_atr"]) > 3.0 or snap.phase in (MovePhase.ADVANCED, MovePhase.EXHAUSTED):
                continue
            if not (r["close_pos"] >= 0.65 if d > 0 else r["close_pos"] <= 0.35):
                continue
            mid = (r["don_hi"] + r["don_lo"]) / 2
            stop = min(max(mid, r["close"] - 3 * r["atr"]), r["close"] - 1.2 * r["atr"]) if d > 0 else max(min(mid, r["close"] + 3 * r["atr"]), r["close"] + 1.2 * r["atr"])
            s = self.build(snap, v, d, r["close"], stop, self.conf(0.5, min(0.15, (r["rvol"] - 1.5) / 5), 0.1 if r["squeeze"] or flag_any(v, ("squeeze",), 8) else 0.0, 0.05 * (snap.mtf.independent_confirmations(d) - 1)),
                           f"{'upside' if d > 0 else 'downside'} breakout of 20-bar range, RVOL {r['rvol']:.1f}, body {r['body'] / r['atr']:.1f} ATR after compression",
                           "close back inside the range (below the range midpoint)", extra={"rvol"})
            if s:
                out.append(s)
        return out

    def exit_check(self, direction, snap):
        v = snap.v("15m")
        if v is None:
            return None
        mid = (v["don_hi"] + v["don_lo"]) / 2
        return "false breakout: back inside range" if direction * (v["close"] - mid) < 0 else None


class BreakoutRetest(Strategy):
    id, signal_tf, prefers_limit = "breakout_retest", "15m", True
    family = "breakout"
    favorable = frozenset({Regime.TREND_UP, Regime.TREND_DOWN, Regime.EXPANSION})
    rr_targets = (2.0, 3.0)
    max_bars_in_trade = 60
    features = frozenset({"structure", "volume", "pa"})

    def _evaluate(self, snap, v):
        r, df, out = v.row, v.frame.df, []
        for d in (1, -1):
            ev = ("bos_up", "choch_up") if d > 0 else ("bos_dn", "choch_dn")
            lvlcol = "sh" if d > 0 else "sl"
            for k in range(2, 13):
                j = v.i - k
                if j < 5 or not (df[ev[0]].iat[j] or df[ev[1]].iat[j]):
                    continue
                L = float(df[lvlcol].iat[j])
                if np.isnan(L) or df["rvol"].iat[j] < 1.2:
                    continue
                between = df["close"].iloc[j + 1: v.i]
                held = (between.min() >= L - 0.3 * r["atr"]) if d > 0 else (between.max() <= L + 0.3 * r["atr"])
                retest = (r["low"] <= L + 0.3 * r["atr"] and r["close"] >= L) if d > 0 else (r["high"] >= L - 0.3 * r["atr"] and r["close"] <= L)
                rej = (r["rej_bull"] or r["pin_bull"] or r["engulf_bull"]) if d > 0 else (r["rej_bear"] or r["pin_bear"] or r["engulf_bear"])
                if not (held and retest and rej) or snap.mtf.htf_bias * d < -0.34:
                    continue
                stop = min(L - 0.5 * r["atr"], r["low"] - 0.1 * r["atr"]) if d > 0 else max(L + 0.5 * r["atr"], r["high"] + 0.1 * r["atr"])
                s = self.build(snap, v, d, r["close"], stop, self.conf(0.55, 0.05 * (snap.mtf.independent_confirmations(d) - 1), 0.05 if df["rvol"].iat[j] >= 2 else 0.0),
                               f"retest of broken {'resistance' if d > 0 else 'support'} {L:.2f} ({k} bars after the break) held with a rejection candle",
                               "close back through the broken level by 0.3 ATR", zone=(L - 0.3 * r["atr"], L + 0.3 * r["atr"]), limit=True)
                if s:
                    out.append(s)
                break
        return out


class LiquiditySweep(Strategy):
    id, signal_tf = "liquidity_sweep", "15m"
    family = "liquidity_structure"
    favorable = frozenset({Regime.RANGE, Regime.TREND_UP, Regime.TREND_DOWN, Regime.COMPRESSION})
    rr_targets = (2.0, 3.0)
    max_bars_in_trade = 48
    features = frozenset({"structure", "pa", "volume"})

    def _evaluate(self, snap, v):
        r, out = v.row, []
        for d in (1, -1):
            if not (r["sweep_bull"] if d > 0 else r["sweep_bear"]) or snap.mtf.htf_bias * d < -0.67:
                continue
            wick_ok = r["rej_bull"] if d > 0 else r["rej_bear"]
            if not (wick_ok or r["rvol"] >= 1.1) or not (r["close_pos"] >= 0.5 if d > 0 else r["close_pos"] <= 0.5):
                continue
            stop = r["low"] - 0.15 * r["atr"] if d > 0 else r["high"] + 0.15 * r["atr"]
            opp = r["sh"] if d > 0 else r["sl"]
            risk = abs(r["close"] - stop)
            tg = [r["close"] + d * 2.5 * risk]
            if not np.isnan(opp) and (opp - r["close"]) * d >= 1.2 * risk:
                tg = [opp, r["close"] + d * max(2.5 * risk, (opp - r["close"]) * d * 1.3)]
            s = self.build(snap, v, d, r["close"], stop, self.conf(0.5, 0.1 * (int(r["sweep_strength"]) - 1), 0.05 if r["rvol"] >= 1.5 else 0.0, 0.05 * (snap.mtf.htf_bias * d > 0)),
                           f"{'sell-side' if d > 0 else 'buy-side'} liquidity sweep (strength {int(r['sweep_strength'])}) closed back inside, wick rejection",
                           f"price takes out the sweep {'low' if d > 0 else 'high'} again", targets=tuple(tg), extra={"swing"})
            if s:
                out.append(s)
        return out


class SmcIct(Strategy):
    id, signal_tf, prefers_limit = "smc_ict", "15m", True
    family = "liquidity_structure"
    favorable = frozenset({Regime.TREND_UP, Regime.TREND_DOWN, Regime.RANGE})
    rr_targets = (2.0, 3.0)
    max_bars_in_trade = 72
    features = frozenset({"structure", "zones", "fib"})

    def _evaluate(self, snap, v):
        r, out = v.row, []
        for d in (1, -1):
            evs = ("bos_up", "choch_up") if d > 0 else ("bos_dn", "choch_dn")
            if not flag_any(v, evs, 30) or d * r["trend_state"] <= 0 or snap.mtf.htf_bias * d < -0.2:
                continue
            sh, sl = r["sh"], r["sl"]
            if np.isnan(sh) or np.isnan(sl) or sh <= sl:
                continue
            half = (sh + sl) / 2
            if (d > 0 and r["close"] > half) or (d < 0 and r["close"] < half):          # buy in discount, sell in premium
                continue
            kinds = ("fvg_bull", "ob_bull") if d > 0 else ("fvg_bear", "ob_bear")
            cand = [z for z in v.zones(kinds, max_age=80) if r["low"] <= z.hi and r["high"] >= z.lo and ((r["close"] >= z.lo) if d > 0 else (r["close"] <= z.hi))]
            react = (r["rej_bull"] or r["pin_bull"] or r["engulf_bull"] or r["close"] > r["open"]) if d > 0 else (r["rej_bear"] or r["pin_bear"] or r["engulf_bear"] or r["close"] < r["open"])
            if not cand or not react:
                continue
            z = max(cand, key=lambda x: x.formed)
            stop = z.lo - 0.25 * r["atr"] if d > 0 else z.hi + 0.25 * r["atr"]
            risk = abs(r["close"] - stop)
            tg = [sh if d > 0 else sl, r["close"] + d * 3.0 * risk]
            ote = adv.in_ote(r["close"], sl, sh, 1 if d > 0 else -1)
            s = self.build(snap, v, d, r["close"], stop, self.conf(0.5, 0.1 if ote else 0.0, 0.05 if z.kind.startswith("ob") else 0.0, 0.05 * (z.n_touches(v.i) == 0)),
                           f"{'bullish' if d > 0 else 'bearish'} market structure shift, price in {'discount' if d > 0 else 'premium'} tapping {z.kind} [{z.lo:.2f}-{z.hi:.2f}]{' (OTE)' if ote else ''}",
                           "close through the far edge of the zone", targets=tuple(tg), zone=(z.lo, z.hi), limit=True)
            if s:
                out.append(s)
        return out


class MeanReversion(Strategy):
    id, signal_tf = "mean_reversion", "15m"
    family = "mean_reversion"
    favorable = frozenset({Regime.RANGE, Regime.LOW_VOL})
    unfavorable = frozenset(TRENDS | {Regime.EXPANSION, Regime.DISORDERLY, Regime.EXCEPTIONAL, Regime.LOW_LIQUIDITY})
    max_bars_in_trade = 32
    features = frozenset({"bollinger", "rsi", "pa"})

    def _evaluate(self, snap, v):
        r, out = v.row, []
        if snap.regime.primary in TRENDS | {Regime.EXPANSION, Regime.EXCEPTIONAL, Regime.DISORDERLY} or r["adx"] >= 22:
            return out
        for d in (1, -1):
            band = r["bb_lo"] if d > 0 else r["bb_up"]
            stretched = (r["low"] <= band) if d > 0 else (r["high"] >= band)
            rsi_ok = r["rsi"] <= 32 if d > 0 else r["rsi"] >= 68
            confirm = (r["close"] > r["open"] or r["rej_bull"] or r["engulf_bull"]) if d > 0 else (r["close"] < r["open"] or r["rej_bear"] or r["engulf_bear"])
            if not (stretched and rsi_ok and confirm):
                continue
            stop = min(r["low"] - 0.4 * r["atr"], r["close"] - 1.2 * r["atr"]) if d > 0 else max(r["high"] + 0.4 * r["atr"], r["close"] + 1.2 * r["atr"])
            t1 = r["bb_mid"]
            if (t1 - r["close"]) * d <= 0 or abs(t1 - r["close"]) < 1.0 * abs(r["close"] - stop):
                continue
            t2 = t1 + d * 0.6 * abs((r["bb_up"] if d > 0 else r["bb_lo"]) - t1)
            s = self.build(snap, v, d, r["close"], stop, self.conf(0.48, 0.1 if abs(r["rsi"] - 50) > 25 else 0.0, 0.05 if snap.regime.primary == Regime.RANGE else 0.0),
                           f"{'oversold' if d > 0 else 'overbought'} outside Bollinger band in a range (ADX {r['adx']:.0f}, RSI {r['rsi']:.0f}), reversal candle",
                           "ADX rises above 25 / regime turns trending, or close beyond the stop", targets=(t1, t2), extra={"rsi"})
            if s:
                out.append(s)
        return out

    def exit_check(self, direction, snap):
        return "range regime ended" if snap.regime.primary in TRENDS else None


class Momentum(Strategy):
    id, brain, signal_tf = "momentum", "momentum", "15m"
    family = "trend"
    favorable = frozenset({Regime.TREND_UP, Regime.TREND_DOWN, Regime.EXPANSION})
    rr_targets = (1.8, 3.0)
    max_bars_in_trade = 40
    features = frozenset({"roc", "macd", "volume", "vwap"})

    def _evaluate(self, snap, v):
        r, out = v.row, []
        if snap.phase in (MovePhase.ADVANCED, MovePhase.EXHAUSTED):
            return out
        m5 = snap.v("5m")
        for d in (1, -1):
            if not (d * r["roc5"] > 0 and d * r["roc20"] > 0 and d * r["macd_hist"] > 0 and d * (r["macd_hist"] - col(v, "macd_hist", 1)) > 0):
                continue
            if d * (r["close"] - r["vwap"]) <= 0 or r["rvol"] < 1.3 or r["adx"] < 20:
                continue
            if not (d * (r["ema9"] - r["ema20"]) > 0 and d * (r["ema20"] - r["ema50"]) > 0):
                continue
            if not (self.rsi_ok(r["rsi"], 55, 72) if d > 0 else self.rsi_ok(r["rsi"], 28, 45)) or abs(r["dist_ema20_atr"]) > 2.2:
                continue
            if snap.mtf.htf_bias * d < 0 or (m5 is not None and d * (m5["close"] - m5["ema20"]) < 0):
                continue
            stop = min(r["close"] - 2.0 * r["atr"], r["ema20"] - 0.5 * r["atr"]) if d > 0 else max(r["close"] + 2.0 * r["atr"], r["ema20"] + 0.5 * r["atr"])
            s = self.build(snap, v, d, r["close"], stop, self.conf(0.5, min(0.15, (r["rvol"] - 1.3) / 4), 0.05 * (snap.mtf.independent_confirmations(d) - 1)),
                           f"{'up' if d > 0 else 'down'} momentum: ROC5/20 aligned, MACD hist accelerating, above VWAP, RVOL {r['rvol']:.1f}, not extended ({r['dist_ema20_atr']:+.1f} ATR)",
                           "MACD histogram turns, or close through EMA20 by 0.5 ATR", extra={"rvol"})
            if s:
                out.append(s)
        return out

    def exit_check(self, direction, snap):
        v = snap.v("15m")
        return "momentum faded: MACD histogram reversed" if v is not None and direction * v["macd_hist"] < 0 else None


class VolatilityExpansion(Strategy):
    id, brain, signal_tf = "volatility_expansion", "momentum", "15m"
    family = "breakout"
    favorable = frozenset({Regime.COMPRESSION, Regime.EXPANSION})
    rr_targets = (2.0, 3.5)
    max_bars_in_trade = 40
    features = frozenset({"atr", "bollinger", "volume"})

    def _evaluate(self, snap, v):
        r, out = v.row, []
        df = v.frame.df
        quiet = df["bw_pctile"].iloc[max(0, v.i - 10): v.i].min() <= 0.25 or flag_any(v, ("squeeze",), 10)
        if not quiet or r["atr_ratio"] < 1.3 or r["rvol"] < 1.5:
            return out
        for d in (1, -1):
            imp = r["impulse_up"] if d > 0 else r["impulse_dn"]
            if not imp or snap.mtf.htf_bias * d < -0.34 or snap.phase in (MovePhase.ADVANCED, MovePhase.EXHAUSTED):
                continue
            stop = r["close"] - d * min(max(1.5 * r["atr"], abs(r["close"] - (r["low"] if d > 0 else r["high"]))), 3.0 * r["atr"])
            s = self.build(snap, v, d, r["close"], stop, self.conf(0.5, min(0.15, (r["atr_ratio"] - 1.3) / 2), 0.05 * (snap.mtf.independent_confirmations(d) - 1)),
                           f"volatility expansion after compression: ATR ratio {r['atr_ratio']:.2f}, impulse candle, RVOL {r['rvol']:.1f}",
                           "full retrace of the impulse candle", extra={"squeeze"})
            if s:
                out.append(s)
        return out


class OrderFlow(Strategy):
    id, brain, signal_tf = "order_flow", "orderflow", "5m"
    family = "microstructure"
    requires = ("book", "trades")
    favorable = frozenset({Regime.TREND_UP, Regime.TREND_DOWN, Regime.RANGE, Regime.EXPANSION})
    rr_targets = (1.8, 3.0)
    max_bars_in_trade = 12
    features = frozenset({"book", "trades"})

    def _evaluate(self, snap, v):
        f, r, out = snap.flow, v.row, []
        if f is None or f.liquidity_withdrawal or f.book.spread_pct > 0.15:
            return out
        for d in (1, -1):
            push = d * f.obi_mean >= 0.2 and d * f.cvd_slope >= 0.1 and ((f.flow_300s.buy_ratio >= 0.58) if d > 0 else (f.flow_300s.buy_ratio <= 0.42))
            absorb = f.absorption == d and d * f.obi_mean >= 0.1
            if not (push or absorb) or d * (r["close"] - r["vwap"]) < -0.001 * r["close"]:
                continue
            mid = f.book.mid
            stop = mid - d * max(1.5 * r["atr"], 0.3 * r["atr"])
            s = self.build(snap, v, d, mid, stop, self.conf(0.5, 0.1 if absorb else 0.0, 0.1 if push and absorb else 0.0, min(0.1, abs(f.obi_mean) / 3)),
                           f"order flow {'buy' if d > 0 else 'sell'} pressure: OBI {f.obi_mean:+.2f}, CVD slope {f.cvd_slope:+.2f}, buy ratio {f.flow_300s.buy_ratio:.2f}{', absorption' if absorb else ''}",
                           "OBI sign flips or liquidity withdraws from the book", extra={"obi", "cvd"})
            if s:
                out.append(s)
        return out

    def exit_check(self, direction, snap):
        f = snap.flow
        if f is not None and direction * f.obi_mean < -0.2:
            return "order-book pressure reversed"
        return None


class LiquidationCascade(Strategy):
    id, brain, signal_tf = "liquidation_cascade", "orderflow", "5m"
    family = "microstructure"
    requires = ("liquidations",)
    favorable = frozenset({Regime.HIGH_VOL, Regime.EXPANSION, Regime.TREND_UP, Regime.TREND_DOWN, Regime.RANGE})
    unfavorable = frozenset({Regime.LOW_LIQUIDITY})
    rr_targets = (1.5, 2.5)
    max_bars_in_trade = 24
    features = frozenset({"liquidations"})

    def _evaluate(self, snap, v):
        dv, r, out = snap.derivs, v.row, []
        if dv is None or dv.liq_baseline_usd_15m in (None, 0):
            return out
        for d in (1, -1):                           # long-liquidation capitulation -> fade long ; short squeeze -> fade short
            spike = (dv.liq_long_usd_15m if d > 0 else dv.liq_short_usd_15m) or 0.0
            if spike < 4 * dv.liq_baseline_usd_15m:
                continue
            move = (r["close"] / col(v, "close", 3) - 1) * 100
            if d * move > -1.5 or r["rvol"] < 2.0:
                continue
            if not ((r["close"] > r["open"] or r["rej_bull"]) if d > 0 else (r["close"] < r["open"] or r["rej_bear"])):
                continue
            stop = r["low"] - 0.3 * r["atr"] if d > 0 else r["high"] + 0.3 * r["atr"]
            s = self.build(snap, v, d, r["close"], stop, self.conf(0.45, min(0.15, spike / dv.liq_baseline_usd_15m / 40)),
                           f"liquidation cascade ({spike / dv.liq_baseline_usd_15m:.0f}x baseline) after a {move:+.1f}% move, reversal candle",
                           "new extreme beyond the cascade low/high", extra={"liquidations"})
            if s:
                out.append(s)
        return out


class FundingRate(Strategy):
    id, brain, signal_tf = "funding_rate", "quant", "15m"
    family = "derivatives_positioning"
    requires = ("funding",)
    favorable = frozenset({Regime.RANGE, Regime.TREND_UP, Regime.TREND_DOWN})
    rr_targets = (2.0, 3.0)
    max_bars_in_trade = 96
    features = frozenset({"funding"})

    def _evaluate(self, snap, v):
        dv, r, out = snap.derivs, v.row, []
        if dv is None or dv.funding_pctile is None or dv.funding_rate is None:
            return out
        for d in (1, -1):                            # crowded longs (positive extreme) -> short ; crowded shorts -> long
            crowd = (dv.funding_pctile >= 0.95 and dv.funding_rate > 0) if d < 0 else (dv.funding_pctile <= 0.05 and dv.funding_rate < 0)
            stretched = (r["dist_ema20_atr"] >= 1.5) if d < 0 else (r["dist_ema20_atr"] <= -1.5)
            rej = (r["rej_bear"] or r["engulf_bear"]) if d < 0 else (r["rej_bull"] or r["engulf_bull"])
            if not (crowd and stretched and rej):
                continue
            stop = r["high"] + 0.3 * r["atr"] if d < 0 else r["low"] - 0.3 * r["atr"]
            s = self.build(snap, v, d, r["close"], stop, self.conf(0.45, 0.1 * abs(dv.funding_pctile - 0.5) * 2),
                           f"extreme funding ({dv.funding_rate:+.4%}, pctile {dv.funding_pctile:.2f}) with price stretched {r['dist_ema20_atr']:+.1f} ATR and a rejection candle",
                           "funding normalises or price makes a new extreme", extra={"funding"})
            if s:
                out.append(s)
        return out


class OpenInterest(Strategy):
    id, brain, signal_tf = "open_interest", "quant", "15m"
    family = "derivatives_positioning"
    requires = ("open_interest",)
    favorable = frozenset({Regime.TREND_UP, Regime.TREND_DOWN, Regime.EXPANSION})
    rr_targets = (2.0, 3.0)
    max_bars_in_trade = 48
    features = frozenset({"open_interest"})

    def _evaluate(self, snap, v):
        dv, r, out = snap.derivs, v.row, []
        if dv is None or dv.oi_change_1h_pct is None:
            return out
        for d in (1, -1):
            lvl = r["don_hi"] if d > 0 else r["don_lo"]
            if not np.isnan(lvl) and d * (r["close"] - lvl) > 0 and dv.oi_change_1h_pct >= 2.0 and r["rvol"] >= 1.2 and snap.mtf.htf_bias * d >= 0:
                stop = r["close"] - d * 2.0 * r["atr"]
                s = self.build(snap, v, d, r["close"], stop, self.conf(0.5, min(0.15, dv.oi_change_1h_pct / 40)),
                               f"breakout confirmed by new money: open interest {dv.oi_change_1h_pct:+.1f}% in 1h", "OI collapses while price stalls", extra={"open_interest"})
                if s:
                    out.append(s)
        move4 = (r["close"] / col(v, "close", 4) - 1) * 100
        if move4 >= 1.0 and dv.oi_change_1h_pct <= -3.0 and r["rsi"] >= 65 and (r["rej_bear"] or r["engulf_bear"]):
            stop = r["high"] + 0.3 * r["atr"]
            s = self.build(snap, v, -1, r["close"], stop, 0.42, f"short-covering rally ({move4:+.1f}%) with OI {dv.oi_change_1h_pct:+.1f}%: weak move, rejection",
                           "OI turns up again with price", extra={"open_interest"})
            if s:
                out.append(s)
        return out


ALL: tuple[type[Strategy], ...] = (TrendFollowing, TrendPullback, Breakout, BreakoutRetest, LiquiditySweep, SmcIct, MeanReversion, Momentum,
                                   VolatilityExpansion, OrderFlow, LiquidationCascade, FundingRate, OpenInterest)


def build_strategies(overrides: dict[str, dict[str, Any]] | None = None, enabled: set[str] | None = None) -> dict[str, Strategy]:
    overrides = overrides or {}
    out = {}
    for cls in ALL:
        if enabled is not None and cls.id not in enabled:
            continue
        if overrides.get(cls.id, {}).get("enabled") is False:
            continue
        out[cls.id] = cls({k: v for k, v in overrides.get(cls.id, {}).items() if k != "enabled"})
    return out
