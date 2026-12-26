"""Read-only Kraken market data for the forward test.  Only GET requests on the PUBLIC endpoints (/0/public/...) are possible: the base URL is fixed,
no key is read anywhere in this package, and there is no function that can place or cancel an order."""
from __future__ import annotations

import time
from typing import Any, Protocol

import httpx

BASE = "https://api.kraken.com/0/public/"


class MarketData(Protocol):
    def asset_pairs(self) -> dict[str, dict[str, Any]]: ...
    def ohlc(self, pair: str, interval: int) -> list[list[float]]: ...
    def tickers(self, pairs: list[str]) -> dict[str, dict[str, float]]: ...
    def depth(self, pair: str, count: int) -> dict[str, list[tuple[float, float]]]: ...


class KrakenPublic:
    def __init__(self, timeout: float = 20.0, pause: float = 0.35):
        self._c = httpx.Client(base_url=BASE, timeout=timeout, headers={"User-Agent": "uqai-forward-test"})
        self._pause = pause

    def _get(self, path: str, **params: Any) -> dict[str, Any]:
        last: Exception | None = None
        for attempt in range(4):
            try:
                r = self._c.get(path, params=params)
                r.raise_for_status()
                j = r.json()
                if j.get("error"):
                    raise RuntimeError(f"kraken {path}: {j['error']}")
                time.sleep(self._pause)
                return j["result"]
            except Exception as e:                                                  # noqa: BLE001 - retried, then raised
                last = e
                time.sleep(1.5 * (attempt + 1))
        raise RuntimeError(f"kraken {path} failed after 4 attempts: {last}")

    def asset_pairs(self) -> dict[str, dict[str, Any]]:
        return self._get("AssetPairs")

    def ohlc(self, pair: str, interval: int) -> list[list[float]]:
        res = self._get("OHLC", pair=pair, interval=interval)
        rows = next(v for k, v in res.items() if k != "last")
        return [[float(r[0]), float(r[1]), float(r[2]), float(r[3]), float(r[4]), float(r[6])] for r in rows]       # time, o, h, l, c, volume

    def tickers(self, pairs: list[str]) -> dict[str, dict[str, float]]:
        res = self._get("Ticker", pair=",".join(pairs))
        return {k: {"ask": float(v["a"][0]), "bid": float(v["b"][0]), "last": float(v["c"][0])} for k, v in res.items()}

    def depth(self, pair: str, count: int) -> dict[str, list[tuple[float, float]]]:
        res = self._get("Depth", pair=pair, count=count)
        d = next(iter(res.values()))
        return {"asks": [(float(p), float(v)) for p, v, *_ in d["asks"]], "bids": [(float(p), float(v)) for p, v, *_ in d["bids"]]}

    def close(self) -> None:
        self._c.close()
