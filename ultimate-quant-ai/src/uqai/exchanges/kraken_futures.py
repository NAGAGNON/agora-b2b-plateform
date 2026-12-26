"""Kraken Futures PUBLIC data client (funding history, open-interest / liquidation analytics). Read-only: no key, no account, no order.

Lives with the exchange adapters on purpose: `uqai.data` (analysis side) must not import concrete exchange code. The causal view the strategies
use is `uqai.data.derivs.DerivHistory`, which only needs the DataFrames this client returns.
"""
from __future__ import annotations

from typing import Any

import pandas as pd

from .public_venues import _PublicHttp

FUTURES_BASE = "https://futures.kraken.com"
HOUR_S = 3600
ANALYTICS = ("open-interest", "liquidation-volume", "aggressor-differential", "long-short-info")


class KrakenFuturesData:
    """Thin async client for the public Kraken Futures data endpoints."""

    def __init__(self, client: Any | None = None, rate: float = 4.0, burst: float = 8.0, timeout_s: float = 20.0):
        self.http = _PublicHttp(FUTURES_BASE, client, rate=rate, burst=burst, timeout_s=timeout_s)

    async def aclose(self) -> None:
        await self.http.client.aclose()

    async def perps(self) -> dict[str, dict[str, Any]]:
        """Tradeable linear perpetuals (PF_*), keyed by symbol."""
        r = await self.http.get("/derivatives/api/v3/instruments")
        return {i["symbol"]: i for i in r.get("instruments", []) if i.get("tradeable") and str(i.get("symbol", "")).startswith("PF_")}

    async def ticker(self, symbol: str) -> dict[str, Any]:
        r = await self.http.get(f"/derivatives/api/v3/tickers/{symbol}")
        return r.get("ticker", {})

    async def funding_history(self, symbol: str) -> pd.DataFrame:
        """Hourly funding: index = UTC timestamp of the rate, columns `rate` (absolute) and `rel` (fraction of notional per hour)."""
        r = await self.http.get("/derivatives/api/v4/historicalfundingrates", {"symbol": symbol})
        rows = r.get("rates", [])
        if not rows:
            return pd.DataFrame(columns=["rate", "rel"], index=pd.DatetimeIndex([], tz="UTC"))
        df = pd.DataFrame({"ts": pd.to_datetime([x["timestamp"] for x in rows], utc=True), "rate": [float(x["fundingRate"]) for x in rows],
                           "rel": [float(x["relativeFundingRate"]) for x in rows]})
        return df.drop_duplicates("ts").set_index("ts").sort_index()

    async def analytics(self, symbol: str, kind: str, since_s: int, to_s: int, interval_s: int = HOUR_S, max_pages: int = 30) -> pd.DataFrame:
        """One analytics series, paged (the endpoint returns at most 2000 points per call). Columns depend on `kind`."""
        if kind not in ANALYTICS:
            raise ValueError(f"unknown analytics kind {kind!r}")
        ts: list[int] = []
        cols: list[Any] = []
        cur = since_s
        for _ in range(max_pages):
            r = (await self.http.get(f"/api/charts/v1/analytics/{symbol}/{kind}", {"since": cur, "to": to_s, "interval": interval_s})).get("result", {})
            t = r.get("timestamp", [])
            if not t:
                break
            ts += [int(x) for x in t]
            cols.append(r.get("data"))
            if not r.get("more"):
                break
            cur = int(t[-1]) + interval_s
        return _frame(kind, ts, cols)


def _frame(kind: str, ts: list[int], chunks: list[Any]) -> pd.DataFrame:
    idx = pd.to_datetime(ts, unit="s", utc=True)
    if kind == "long-short-info":
        keys = ("longCount", "shortCount", "longPercent", "shortPercent", "ratio")
        data = {k: [float(x) for c in chunks for x in c[k]] for k in keys}
    elif kind == "open-interest":
        rows = [row for c in chunks for row in c]
        data = {k: [float(r[i]) for r in rows] for i, k in enumerate(("o", "h", "l", "c"))}
    else:                                                    # liquidation-volume / aggressor-differential: ONE number per bucket (no long/short split)
        data = {"v": [float(x) for c in chunks for x in c]}
    df = pd.DataFrame(data, index=idx)
    return df[~df.index.duplicated(keep="last")].sort_index()
