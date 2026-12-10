"""Order-book / trade-flow microstructure. All inputs are timestamped; stale or crossed books are flagged."""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field

import numpy as np

Level = tuple[float, float]  # (price, qty)


@dataclass
class BookStats:
    ts: int
    bid: float
    ask: float
    mid: float
    spread_pct: float
    microprice: float
    obi5: float                 # (bid - ask)/(bid + ask) over the best 5 levels, in [-1, 1]
    obi10: float
    depth_bid_01: float         # quote notional within 0.1 % of mid
    depth_ask_01: float
    depth_bid_05: float
    depth_ask_05: float
    consistent: bool            # False when crossed / empty / non-monotonic
    issue: str = ""


def book_stats(bids: list[Level], asks: list[Level], ts: int) -> BookStats:
    if not bids or not asks:
        return BookStats(ts, np.nan, np.nan, np.nan, np.nan, np.nan, 0, 0, 0, 0, 0, 0, False, "empty book")
    bid, ask = bids[0][0], asks[0][0]
    issue = ""
    ok = True
    if bid >= ask:
        ok, issue = False, "crossed book"
    if any(bids[i][0] < bids[i + 1][0] for i in range(len(bids) - 1)) or any(asks[i][0] > asks[i + 1][0] for i in range(len(asks) - 1)):
        ok, issue = False, "non monotonic book"
    mid = (bid + ask) / 2
    bq, aq = bids[0][1], asks[0][1]
    micro = (bid * aq + ask * bq) / (bq + aq) if (bq + aq) > 0 else mid

    def obi(n: int) -> float:
        b = sum(q for _, q in bids[:n])
        a = sum(q for _, q in asks[:n])
        return (b - a) / (b + a) if (b + a) > 0 else 0.0

    def depth(levels: list[Level], lim: float, below: bool) -> float:
        tot = 0.0
        for p, q in levels:
            if (below and p >= mid * (1 - lim)) or ((not below) and p <= mid * (1 + lim)):
                tot += p * q
        return tot

    return BookStats(ts, bid, ask, mid, (ask - bid) / mid * 100 if mid else np.nan, micro, obi(5), obi(10),
                     depth(bids, 0.001, True), depth(asks, 0.001, False), depth(bids, 0.005, True), depth(asks, 0.005, False), ok, issue)


def walk_book(levels: list[Level], qty: float) -> tuple[float, float]:
    """Return (average price, filled qty) when consuming `qty` from `levels`."""
    need, cost, got = qty, 0.0, 0.0
    for p, q in levels:
        take = min(need, q)
        cost += take * p
        got += take
        need -= take
        if need <= 1e-15:
            break
    return (cost / got if got > 0 else float("nan")), got


def expected_slippage_bps(bids: list[Level], asks: list[Level], side: str, notional: float) -> tuple[float, float]:
    """Slippage vs mid in bps for a market order of `notional` quote, and the fraction fillable by the visible book."""
    if not bids or not asks:
        return float("nan"), 0.0
    mid = (bids[0][0] + asks[0][0]) / 2
    levels = asks if side == "buy" else bids
    qty = notional / mid
    avg, got = walk_book(levels, qty)
    if got <= 0:
        return float("nan"), 0.0
    slip = (avg - mid) / mid * 1e4 if side == "buy" else (mid - avg) / mid * 1e4
    return float(slip), min(1.0, got / qty)


def order_flow_imbalance(prev: tuple[float, float, float, float] | None, cur: tuple[float, float, float, float]) -> float:
    """Cont-Kukanov-Stoikov OFI at the best level. Tuples are (bid, bid_qty, ask, ask_qty)."""
    if prev is None:
        return 0.0
    pb, pbq, pa, paq = prev
    b, bq, a, aq = cur
    e_b = (bq if b >= pb else 0.0) - (pbq if b <= pb else 0.0)
    e_a = (aq if a <= pa else 0.0) - (paq if a >= pa else 0.0)
    return e_b - e_a


@dataclass
class TradeFlow:
    window_s: float
    buy_vol: float = 0.0
    sell_vol: float = 0.0
    n: int = 0
    big_buys: int = 0
    big_sells: int = 0
    last_ts: int = 0

    @property
    def delta(self) -> float:
        return self.buy_vol - self.sell_vol

    @property
    def total(self) -> float:
        return self.buy_vol + self.sell_vol

    @property
    def buy_ratio(self) -> float:
        return self.buy_vol / self.total if self.total > 0 else 0.5


def trade_flow(trades: list[tuple[int, float, float, str]], now_ms: int, window_s: float, big_mult: float = 5.0) -> TradeFlow:
    """trades: (ts_ms, price, qty, 'b'|'s' aggressor). Only trades with ts <= now are used."""
    lo = now_ms - int(window_s * 1000)
    sel = [t for t in trades if lo < t[0] <= now_ms]
    tf = TradeFlow(window_s)
    if not sel:
        return tf
    qs = np.array([t[2] for t in sel])
    big = max(qs.mean() * big_mult, 1e-12)
    for ts, _p, q, s in sel:
        if s == "b":
            tf.buy_vol += q
            tf.big_buys += int(q >= big)
        else:
            tf.sell_vol += q
            tf.big_sells += int(q >= big)
        tf.last_ts = max(tf.last_ts, ts)
    tf.n = len(sel)
    return tf


def absorption(flow: TradeFlow, price_change_pct: float, obi: float) -> int:
    """+1 bullish absorption: heavy aggressive selling but price holds and bids stay stacked. -1 mirror."""
    if flow.total <= 0 or flow.n < 10:
        return 0
    if flow.buy_ratio < 0.38 and price_change_pct > -0.03 and obi > 0.1:
        return 1
    if flow.buy_ratio > 0.62 and price_change_pct < 0.03 and obi < -0.1:
        return -1
    return 0


@dataclass
class FlowSummary:
    """What the strategies/brains see about microstructure at decision time."""
    book: BookStats
    flow_60s: TradeFlow
    flow_300s: TradeFlow
    cvd_slope: float            # CVD change over the tracker horizon, normalised by traded volume
    ofi_sum: float
    obi_mean: float             # rolling mean of obi5
    absorption: int
    liquidity_withdrawal: bool
    age_s: float
    price_change_300s_pct: float = 0.0


class FlowTracker:
    """Rolling state per symbol: keeps recent book stats / OFI / CVD so that the summary is horizon-aware."""

    def __init__(self, horizon: int = 30):
        self.hist: deque[BookStats] = deque(maxlen=horizon)
        self.ofi: deque[float] = deque(maxlen=horizon)
        self.cvd: deque[tuple[int, float]] = deque(maxlen=horizon)
        self._last_best: tuple[float, float, float, float] | None = None
        self._cvd = 0.0
        self._last_trade_ts = 0
        self.mid_hist: deque[tuple[int, float]] = deque(maxlen=400)

    def update(self, bids: list[Level], asks: list[Level], trades: list[tuple[int, float, float, str]], now_ms: int) -> FlowSummary | None:
        bs = book_stats(bids, asks, now_ms)
        if not bs.consistent:
            return None
        best = (bids[0][0], bids[0][1], asks[0][0], asks[0][1])
        self.ofi.append(order_flow_imbalance(self._last_best, best))
        self._last_best = best
        self.hist.append(bs)
        self.mid_hist.append((now_ms, bs.mid))
        for ts, _p, q, s in trades:
            if ts > self._last_trade_ts and ts <= now_ms:
                self._cvd += q if s == "b" else -q
        if trades:
            self._last_trade_ts = max(self._last_trade_ts, max(t[0] for t in trades if t[0] <= now_ms) if any(t[0] <= now_ms for t in trades) else 0)
        self.cvd.append((now_ms, self._cvd))
        f60 = trade_flow(trades, now_ms, 60)
        f300 = trade_flow(trades, now_ms, 300)
        past = [m for t, m in self.mid_hist if t <= now_ms - 300_000]
        chg = (bs.mid / past[-1] - 1) * 100 if past else 0.0
        cvd_slope = 0.0
        if len(self.cvd) >= 2:
            cvd_slope = (self.cvd[-1][1] - self.cvd[0][1]) / max(f300.total, 1e-12)
        depth_now = bs.depth_bid_05 + bs.depth_ask_05
        depth_med = float(np.median([h.depth_bid_05 + h.depth_ask_05 for h in self.hist])) if len(self.hist) >= 5 else depth_now
        withdrawal = depth_med > 0 and depth_now < 0.5 * depth_med
        return FlowSummary(bs, f60, f300, float(cvd_slope), float(sum(self.ofi)),
                           float(np.mean([h.obi5 for h in self.hist])), absorption(f300, chg, bs.obi5), bool(withdrawal), 0.0, chg)
