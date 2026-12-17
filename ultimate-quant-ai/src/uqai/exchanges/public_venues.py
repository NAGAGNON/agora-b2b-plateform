"""Market-data-only adapters for Coinbase (Exchange public API) and Bitvavo (public v2).

Why market data only: the private/trading side of these two venues is NOT implemented in V1 (see docs/EXCHANGES.md).
They are still valuable: deep EUR candle history for backtests (Kraken only serves the last 720 candles) and
cross-venue price checks for the data-quality engine. `caps.private_api` is False, so the execution layer refuses them.
"""
from __future__ import annotations

import asyncio
import time
from datetime import datetime
from typing import Any

import httpx
import pandas as pd

from ..timeframes import make_frame, resample, tf_ms
from ..types import Instrument, MarketType
from .base import Capabilities, ExchangeAdapter, ExchangeError, ExchangeTimeout, Level, RateLimited, Ticker, TokenBucket, TransientError


class _PublicHttp:
    def __init__(self, base: str, client: httpx.AsyncClient | None, rate: float, burst: float, timeout_s: float = 15.0):
        self.base = base.rstrip("/")
        self.client = client or httpx.AsyncClient(timeout=timeout_s, headers={"User-Agent": "uqai-personal-bot"})
        self.bucket = TokenBucket(rate, burst)

    async def get(self, path: str, params: dict[str, Any] | None = None, retries: int = 3) -> Any:
        delay, last = 0.5, None
        for _ in range(retries):
            await self.bucket.acquire()
            try:
                r = await self.client.get(self.base + path, params=params)
            except httpx.TimeoutException as e:
                last = ExchangeTimeout(str(e))
            except httpx.TransportError as e:
                last = ExchangeTimeout(str(e))
            else:
                if r.status_code == 429:
                    last = RateLimited("HTTP 429")
                elif r.status_code >= 500:
                    last = TransientError(f"HTTP {r.status_code}")
                elif r.status_code >= 400:
                    raise ExchangeError(f"HTTP {r.status_code} {path}: {r.text[:120]}")
                else:
                    return r.json()
            await asyncio.sleep(delay)
            delay = min(delay * 2, 8)
        assert last is not None
        raise last


def _iso_ms(s: str) -> int:
    return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp() * 1000)


class CoinbaseAdapter(ExchangeAdapter):
    GRAN = {"1m": 60, "5m": 300, "15m": 900, "1h": 3600}      # 4h is NOT offered by the API: built from 1h
    caps = Capabilities(name="coinbase", spot=True, private_api=False, ws_public=False, candle_timeframes=("1m", "5m", "15m", "1h", "4h"),
                        max_candles_per_call=300, client_order_ref="client_order_id",
                        notes="Market data only. Coinbase Advanced Trade private API (JWT/CDP keys) is NOT implemented in V1.")

    def __init__(self, client: httpx.AsyncClient | None = None, base_url: str = "https://api.exchange.coinbase.com"):
        self.http = _PublicHttp(base_url, client, rate=4, burst=8)

    async def server_time_ms(self) -> int:
        return int(float((await self.http.get("/time"))["epoch"]) * 1000)

    async def instruments(self) -> list[Instrument]:
        out = []
        for p in await self.http.get("/products"):
            out.append(Instrument("coinbase", f"{p['base_currency']}/{p['quote_currency']}", p["id"], p["base_currency"], p["quote_currency"],
                                  MarketType.SPOT, float(p["quote_increment"]), float(p["base_increment"]), 0.0, float(p.get("min_market_funds") or 0),
                                  0.0040, 0.0060, 1.0, "online" if p.get("status") == "online" and not p.get("trading_disabled") else p.get("status", "offline"),
                                  frozenset({"market", "limit"})))
        return out

    async def tickers(self, symbols: list[str] | None = None) -> dict[str, Ticker]:
        out = {}
        for s in symbols or []:
            t = await self.http.get(f"/products/{s.replace('/', '-')}/ticker")
            st = await self.http.get(f"/products/{s.replace('/', '-')}/stats")
            last = float(t["price"])
            out[s] = Ticker(s, float(t["bid"]), float(t["ask"]), last, float(st.get("volume", 0)) * last, _iso_ms(t["time"]),
                            float(st.get("open", 0)), float(st.get("high", 0)), float(st.get("low", 0)))
        return out

    async def _raw_candles(self, product: str, gran: int, start_ms: int | None, end_ms: int | None) -> list[list[float]]:
        params: dict[str, Any] = {"granularity": gran}
        if start_ms is not None and end_ms is not None:
            params["start"] = datetime.utcfromtimestamp(start_ms / 1000).isoformat() + "Z"
            params["end"] = datetime.utcfromtimestamp(end_ms / 1000).isoformat() + "Z"
        return await self.http.get(f"/products/{product}/candles", params)

    async def candles(self, symbol: str, tf: str, since_ms: int | None = None, limit: int | None = None) -> pd.DataFrame:
        product = symbol.replace("/", "-")
        base_tf = "1h" if tf == "4h" else tf
        rows = await self._raw_candles(product, self.GRAN[base_tf], None, None)
        df = make_frame([(int(r[0]) * 1000, r[3], r[2], r[1], r[4], r[5]) for r in rows])      # API: [time, low, high, open, close, volume]
        if tf == "4h":
            df = resample(df, "4h", "1h")
        if since_ms:
            df = df[df.index >= pd.to_datetime(since_ms, unit="ms", utc=True)]
        return df.iloc[-limit:] if limit else df

    async def candles_range(self, symbol: str, tf: str, start_ms: int, end_ms: int) -> pd.DataFrame:
        """Page backwards through history (300 candles per request)."""
        product = symbol.replace("/", "-")
        base_tf = "1h" if tf == "4h" else tf
        step = self.GRAN[base_tf] * 1000 * 300
        rows: list[tuple] = []
        cur = start_ms
        while cur < end_ms:
            nxt = min(cur + step, end_ms)
            for r in await self._raw_candles(product, self.GRAN[base_tf], cur, nxt):
                rows.append((int(r[0]) * 1000, r[3], r[2], r[1], r[4], r[5]))
            cur = nxt
        df = make_frame(rows)
        return resample(df, "4h", "1h") if tf == "4h" else df

    async def order_book(self, symbol: str, depth: int = 25) -> tuple[list[Level], list[Level], int]:
        b = await self.http.get(f"/products/{symbol.replace('/', '-')}/book", {"level": 2})
        return ([(float(p), float(q)) for p, q, *_ in b["bids"][:depth]], [(float(p), float(q)) for p, q, *_ in b["asks"][:depth]],
                _iso_ms(b["time"]) if b.get("time") else int(time.time() * 1000))

    async def recent_trades(self, symbol: str, since_ms: int | None = None) -> list[tuple[int, float, float, str]]:
        rows = await self.http.get(f"/products/{symbol.replace('/', '-')}/trades", {"limit": 100})
        # Coinbase `side` is the MAKER side: maker 'sell' => taker bought => aggressor 'b'
        out = [(_iso_ms(t["time"]), float(t["price"]), float(t["size"]), "b" if t["side"] == "sell" else "s") for t in rows]
        out.sort()
        return [t for t in out if not since_ms or t[0] > since_ms]


class BitvavoAdapter(ExchangeAdapter):
    INT = {"1m": "1m", "5m": "5m", "15m": "15m", "1h": "1h", "4h": "4h", "8h": "8h", "12h": "12h", "1d": "1d"}     # 8h/12h/1d: research only (V2 long horizons)
    caps = Capabilities(name="bitvavo", spot=True, private_api=False, ws_public=False, max_candles_per_call=1440,
                        notes="Market data only in V1: trading API not implemented; conditions d'accès à vérifier sur votre compte. "
                              "Trade aggressor semantics not verified => recent_trades() deliberately unavailable.")

    def __init__(self, client: httpx.AsyncClient | None = None, base_url: str = "https://api.bitvavo.com/v2"):
        self.http = _PublicHttp(base_url, client, rate=8, burst=16)

    async def server_time_ms(self) -> int:
        return int((await self.http.get("/time"))["time"])

    async def instruments(self) -> list[Instrument]:
        out = []
        for m in await self.http.get("/markets"):
            tick = float(m.get("tickSize") or 0) or 0.0
            out.append(Instrument("bitvavo", f"{m['base']}/{m['quote']}", m["market"], m["base"], m["quote"], MarketType.SPOT, tick,
                                  10 ** -int(m.get("quantityDecimals", 8)), float(m.get("minOrderInBaseAsset") or 0),
                                  float(m.get("minOrderInQuoteAsset") or 0), 0.0015, 0.0025, 1.0, "online" if m.get("status") == "trading" else m.get("status", "?"),
                                  frozenset(x.lower() for x in m.get("orderTypes", ["market", "limit"]))))
        return out

    async def tickers(self, symbols: list[str] | None = None) -> dict[str, Ticker]:
        rows = await self.http.get("/ticker/24h")
        now = int(time.time() * 1000)
        out = {}
        for t in rows:
            sym = t["market"].replace("-", "/")
            if symbols and sym not in symbols:
                continue
            if t.get("bid") is None or t.get("ask") is None:
                continue
            out[sym] = Ticker(sym, float(t["bid"]), float(t["ask"]), float(t.get("last") or 0), float(t.get("volumeQuote") or 0), now,
                              float(t.get("open") or 0), float(t.get("high") or 0), float(t.get("low") or 0))
        return out

    async def candles(self, symbol: str, tf: str, since_ms: int | None = None, limit: int | None = None) -> pd.DataFrame:
        params: dict[str, Any] = {"interval": self.INT[tf], "limit": min(limit or 1440, 1440)}
        if since_ms:
            params["start"] = since_ms
        rows = await self.http.get(f"/{symbol.replace('/', '-')}/candles", params)
        return make_frame([(int(r[0]), float(r[1]), float(r[2]), float(r[3]), float(r[4]), float(r[5])) for r in rows])

    async def candles_range(self, symbol: str, tf: str, start_ms: int, end_ms: int) -> pd.DataFrame:
        frames: list[pd.DataFrame] = []
        cur_end = end_ms
        while cur_end > start_ms:
            rows = await self.http.get(f"/{symbol.replace('/', '-')}/candles", {"interval": self.INT[tf], "limit": 1440, "end": cur_end})
            if not rows:
                break
            f = make_frame([(int(r[0]), float(r[1]), float(r[2]), float(r[3]), float(r[4]), float(r[5])) for r in rows])
            frames.append(f)
            oldest = int(f.index[0].value // 1_000_000)
            if oldest >= cur_end:
                break
            cur_end = oldest - 1
        if not frames:
            return make_frame([])
        df = pd.concat(frames).sort_index()
        df = df[~df.index.duplicated(keep="last")]
        return df[df.index >= pd.to_datetime(start_ms, unit="ms", utc=True)]

    async def order_book(self, symbol: str, depth: int = 25) -> tuple[list[Level], list[Level], int]:
        b = await self.http.get(f"/{symbol.replace('/', '-')}/book", {"depth": depth})
        ts = int(b.get("timestamp", 0)) // 1_000_000 if b.get("timestamp") else int(time.time() * 1000)
        return [(float(p), float(q)) for p, q in b["bids"]], [(float(p), float(q)) for p, q in b["asks"]], ts

    async def recent_trades(self, symbol: str, since_ms: int | None = None) -> list[tuple[int, float, float, str]]:
        raise NotImplementedError("bitvavo: aggressor-side semantics unverified; use Kraken for trade-flow")
