"""Multi-crypto opportunity scanner and movement-phase detection.

Three tiers keep API usage and CPU bounded:
  0. UNIVERSE   - from instruments + ONE all-pairs ticker call: quote currency, status, stablecoins, 24h
                  volume, spread, tick coarseness. Pure filtering, no candles.
  1. SHORTLIST  - cheap 15m/1h features for the best `max_scan_symbols`; activity score + move phase.
  2. DEEP       - the top `max_deep_symbols` (+ watchlist + open positions) get the full multi-timeframe
                  snapshot, handled by the runtime.
Nothing here fetches data or touches an exchange: it consumes frames/tickers and returns decisions with reasons.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Iterable

import numpy as np
import pandas as pd

from .analysis.mtf import TFFrame, TFView
from .config import UniverseConfig
from .exchanges.base import Ticker
from .types import Instrument, MarketType, MovePhase


# ============================================================================ tier 0: universe
@dataclass
class UniverseEntry:
    symbol: str
    native: str
    base: str
    quote_volume_24h: float
    spread_pct: float
    last: float
    change_24h_pct: float


@dataclass
class UniverseResult:
    included: list[UniverseEntry] = field(default_factory=list)
    excluded: dict[str, str] = field(default_factory=dict)

    def symbols(self) -> list[str]:
        return [e.symbol for e in self.included]


def build_universe(instruments: Iterable[Instrument], tickers: dict[str, Ticker], cfg: UniverseConfig, now_ms: int | None = None,
                   stale_ticker_s: float = 180.0) -> UniverseResult:
    """Only instruments the connected exchange really exposes, and only the ones worth looking at."""
    res = UniverseResult()
    for inst in instruments:
        s = inst.symbol
        if inst.market_type is not MarketType.SPOT:
            continue                                            # derivatives universe is built by the derivatives engine
        if inst.quote not in cfg.quote_currencies:
            continue
        if inst.base in cfg.exclude_bases:
            res.excluded[s] = "stablecoin / excluded base"
            continue
        if inst.status != "online":
            res.excluded[s] = f"status {inst.status}"
            continue
        t = tickers.get(s)
        if t is None or not (t.bid > 0 and t.ask > 0 and t.last > 0):
            res.excluded[s] = "no usable ticker"
            continue
        if now_ms is not None and t.ts and abs(now_ms - t.ts) > stale_ticker_s * 1000:
            res.excluded[s] = "stale ticker"
            continue
        if t.ask < t.bid:
            res.excluded[s] = "crossed quote"
            continue
        if t.quote_volume_24h < cfg.min_quote_volume_24h:
            res.excluded[s] = f"24h volume {t.quote_volume_24h:,.0f} < {cfg.min_quote_volume_24h:,.0f}"
            continue
        if t.spread_pct > cfg.max_spread_pct:
            res.excluded[s] = f"spread {t.spread_pct:.3f}% > {cfg.max_spread_pct}%"
            continue
        if inst.tick_size > 0 and inst.tick_size / t.mid * 100 > 0.05:
            res.excluded[s] = "price too coarse (tick > 0.05% of price): every order pays an implicit spread"
            continue
        chg = (t.last / t.open_24h - 1.0) * 100 if t.open_24h > 0 else 0.0
        res.included.append(UniverseEntry(s, inst.native, inst.base, t.quote_volume_24h, t.spread_pct, t.last, chg))
    res.included.sort(key=lambda e: e.quote_volume_24h, reverse=True)
    return res


def history_screen(symbol: str, frame_1h: TFFrame | None, cfg: UniverseConfig) -> str | None:
    """Reason to exclude a symbol on its candle history (new listings, holes, manipulation footprints), else None."""
    need = max(cfg.min_history_candles_1h, int(cfg.new_listing_quarantine_days * 24))     # the quarantine can only tighten the history requirement
    if frame_1h is None or len(frame_1h.df) < need:
        n = 0 if frame_1h is None else len(frame_1h.df)
        return f"new/short history ({n} 1h candles < {need}): quarantined until liquidity data is reliable"
    d = frame_1h.df.tail(300)
    zero = float((d["volume"] <= 0).mean())
    if zero > 0.08:
        return f"{zero:.0%} of recent 1h candles have no volume: illiquid"
    ret = d["close"].pct_change().abs().dropna()
    med = float(ret.median())
    if med > 0 and float(ret.max()) / med > 60:
        return "extreme single-bar spike versus normal movement: manipulation/anomaly risk"
    flat = float((d["high"] == d["low"]).mean())
    if flat > 0.15:
        return f"{flat:.0%} of candles are flat (high==low): thin market"
    return None


# ============================================================================ phase detection
@dataclass
class PhaseInfo:
    phase: MovePhase
    direction: int                      # +1 / -1 / 0
    extension_atr: float                # signed distance from EMA20 in ATR, oriented along `direction`
    run_atr: float                      # move over the last 20 bars in ATR
    reasons: list[str] = field(default_factory=list)


def _recent(df: pd.DataFrame, col: str, i: int, n: int) -> bool:
    return bool(df[col].iloc[max(0, i - n + 1): i + 1].any())


def detect_phase(v: TFView) -> PhaseInfo:
    """Where is the current move in its life? START / CONFIRMATION / ADVANCED / EXHAUSTED / REVERSAL / NONE.

    Strategies use it as a gate: continuation entries are refused once a move is ADVANCED or EXHAUSTED
    ("never buy something just because it already rose a lot").
    """
    df, i, r = v.frame.df, v.i, v.row
    atr = float(r["atr"])
    if not np.isfinite(atr) or atr <= 0 or i < 30:
        return PhaseInfo(MovePhase.NONE, 0, 0.0, 0.0, ["not enough data"])
    close = float(r["close"])
    roc20 = close - float(df["close"].iat[i - 20])
    run = abs(roc20) / atr
    d = 1 if (close > float(r["ema20"]) and roc20 > 0) else (-1 if (close < float(r["ema20"]) and roc20 < 0) else 0)
    ext = float(r["dist_ema20_atr"]) * d if d else 0.0
    rvol, rsi, adx = float(r["rvol"]), float(r["rsi"]), float(r["adx"])
    reasons: list[str] = []

    # reversal: change of character in the last 4 bars, confirmed by a rejection/engulfing candle
    for dd, col, conf in ((1, "choch_up", ("rej_bull", "engulf_bull", "pin_bull")), (-1, "choch_dn", ("rej_bear", "engulf_bear", "pin_bear"))):
        if _recent(df, col, i, 4) and any(_recent(df, c, i, 4) for c in conf):
            return PhaseInfo(MovePhase.REVERSAL, dd, ext, run, [f"change of character ({col}) with rejection candle"])
    if d == 0:
        return PhaseInfo(MovePhase.NONE, 0, ext, run, ["no directional move"])

    overbought = (rsi >= 78) if d > 0 else (rsi <= 22)
    decel = bool(r["decel"]) if "decel" in df.columns else False
    opp_rej = bool(r["rej_bear"] if d > 0 else r["rej_bull"])
    if ext >= 3.5 or (ext >= 2.5 and (overbought or decel or opp_rej or rvol >= 3.0)):
        reasons.append(f"extension {ext:.1f} ATR from EMA20" + (", RSI extreme" if overbought else "") + (", deceleration" if decel else ""))
        return PhaseInfo(MovePhase.EXHAUSTED, d, ext, run, reasons)
    if ext >= 2.2 or run >= 6.0:
        return PhaseInfo(MovePhase.ADVANCED, d, ext, run, [f"extension {ext:.1f} ATR, run {run:.1f} ATR over 20 bars"])

    squeezed = _recent(df, "squeeze", i - 1, 12) or bool((df["bw_pctile"].iloc[max(0, i - 8): i] < 0.3).any())
    don_break = bool(close > float(r["don_hi"]) or float(df["close"].iat[i - 1]) > float(df["don_hi"].iat[i - 1])) if d > 0 else \
        bool(close < float(r["don_lo"]) or float(df["close"].iat[i - 1]) < float(df["don_lo"].iat[i - 1]))
    if rvol >= 1.5 and (float(r["atr_ratio"]) >= 1.15 or bool(r["impulse_up"] if d > 0 else r["impulse_dn"])) and 0.2 <= ext < 1.9 and (squeezed or don_break):
        return PhaseInfo(MovePhase.START, d, ext, run, [f"expansion bar rvol {rvol:.1f}" + (" after compression" if squeezed else "") + (", range break" if don_break else "")])
    ema_ok = (float(r["ema9"]) > float(r["ema20"]) > float(r["ema50"])) if d > 0 else (float(r["ema9"]) < float(r["ema20"]) < float(r["ema50"]))
    if ema_ok and adx >= 20 and 0.4 <= ext < 2.2 and rvol >= 0.9:
        return PhaseInfo(MovePhase.CONFIRMATION, d, ext, run, [f"aligned EMAs, ADX {adx:.0f}, extension {ext:.1f} ATR"])
    return PhaseInfo(MovePhase.NONE, d, ext, run, ["move present but not classifiable as a tradable phase"])


# ============================================================================ tier 1: activity score
@dataclass
class ScanResult:
    symbol: str
    score: float                        # 0..100 activity/interest, NOT a probability and NOT an entry signal
    phase: PhaseInfo
    metrics: dict[str, float]
    reasons: list[str]
    excluded: str | None = None


def quick_scan(symbol: str, f15: TFFrame, f1h: TFFrame | None, ticker: Ticker | None, now_ms: int, cfg: UniverseConfig) -> ScanResult:
    """Cheap interest score from closed 15m/1h candles + the ticker. Decides who deserves a full analysis."""
    why = history_screen(symbol, f1h, cfg) if f1h is not None else None
    if why:
        return ScanResult(symbol, 0.0, PhaseInfo(MovePhase.NONE, 0, 0, 0), {}, [], excluded=why)
    v = f15.view_at(now_ms)
    if v is None or not v.ready(40):
        return ScanResult(symbol, 0.0, PhaseInfo(MovePhase.NONE, 0, 0, 0), {}, [], excluded="not enough closed 15m candles")
    r = v.row
    ph = detect_phase(v)
    rvol, atr_ratio, adx = float(r["rvol"]), float(r["atr_ratio"]), float(r["adx"])
    move = abs(float(r["roc5"])) * float(r["close"]) / float(r["atr"]) if float(r["atr"]) > 0 else 0.0
    parts = {"volume": float(np.clip((rvol - 1.0) / 2.0, 0, 1)), "volatility": float(np.clip((atr_ratio - 0.9) / 0.8, 0, 1)),
             "move": float(np.clip(move / 3.0, 0, 1)), "trend": float(np.clip((adx - 15) / 25, 0, 1))}
    phase_w = {MovePhase.START: 1.0, MovePhase.CONFIRMATION: 0.8, MovePhase.REVERSAL: 0.6, MovePhase.ADVANCED: 0.25,
               MovePhase.EXHAUSTED: 0.1, MovePhase.NONE: 0.0}[ph.phase]
    liq = 1.0
    if ticker is not None:
        liq = float(np.clip(1.0 - ticker.spread_pct / max(cfg.max_spread_pct, 1e-9), 0, 1)) * float(np.clip(np.log10(max(ticker.quote_volume_24h, 1)) - 5.0, 0, 2) / 2.0)
    score = 100.0 * (0.30 * parts["volume"] + 0.20 * parts["volatility"] + 0.20 * parts["move"] + 0.10 * parts["trend"] + 0.20 * phase_w) * (0.4 + 0.6 * liq)
    reasons = [f"{k} {v_:.2f}" for k, v_ in parts.items() if v_ >= 0.5] + [f"phase {ph.phase.value}"] + ph.reasons[:1]
    return ScanResult(symbol, float(score), ph, {**parts, "rvol": rvol, "liquidity": liq, "extension_atr": ph.extension_atr}, reasons)


def shortlist(results: Iterable[ScanResult], n: int, always: Iterable[str] = (), min_score: float = 8.0) -> list[ScanResult]:
    """Top-n by interest, plus `always` symbols (watchlist, open positions) regardless of score."""
    forced_syms = set(always)
    ok = [r for r in results if r.excluded is None]
    forced = [r for r in ok if r.symbol in forced_syms]
    ranked = [r for r in sorted(ok, key=lambda x: x.score, reverse=True) if r.symbol not in forced_syms and r.score >= min_score][:n]
    return sorted(forced + ranked, key=lambda x: x.score, reverse=True)
