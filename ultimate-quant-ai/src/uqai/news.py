"""Fundamental context: scheduled events, public RSS headlines and sudden-shock detection -> a BLACKOUT signal for new entries.

Design rules (from the project brief):
* news never creates a trade. It can only make the bot WAIT (block new entries) and annotate the journal;
* every item keeps source, publication time, fetch time, reliability, freshness, category, assets and impact;
* classification is deterministic keyword/regex scoring, readable in this file; a language model, if ever plugged in, may only produce a
  display summary (`Summarizer`), never a decision;
* feeds are untrusted input: size-capped, DOCTYPE/ENTITY refused before parsing, failures logged and swallowed (a dead feed must not stop trading logic).
"""
from __future__ import annotations

import hashlib
import json
import math
import re
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any, Callable, Iterable, Mapping, Protocol
from urllib.parse import urlparse
from xml.etree import ElementTree as ET

from .config import NewsConfig
from .data.db import Database

MAX_FEED_BYTES = 2_000_000

ASSET_WORDS: dict[str, tuple[str, ...]] = {
    "BTC": ("bitcoin", "btc"), "ETH": ("ethereum", "ether", "eth"), "SOL": ("solana",), "XRP": ("xrp", "ripple"), "DOGE": ("dogecoin", "doge"),
    "ADA": ("cardano",), "LINK": ("chainlink",), "AVAX": ("avalanche",), "DOT": ("polkadot",), "LTC": ("litecoin",),
}
MARKET_WIDE = ("crypto", "cryptocurrency", "cryptocurrencies", "digital asset", "stablecoin", "exchange")

# (pattern, weight, category). The highest matching weight is the item's impact. Order does not matter.
RULES: tuple[tuple[str, float, str], ...] = (
    (r"\b(hack(ed|ers?)?|exploit(ed)?|stolen|drain(ed)?|breach(ed)?)\b", 0.9, "security"),
    (r"\b(insolven\w+|bankrupt\w*|collapse[sd]?|de-?peg(ged|s)?)\b", 0.95, "exchange"),
    (r"\b(suspend(s|ed)?|halt(s|ed)?|pause[sd]?)\b.{0,30}\b(withdraw\w*|trading|deposits?)\b", 0.9, "exchange"),
    (r"\bdelist(s|ed|ing)?\b", 0.7, "exchange"),
    (r"\b(sec|cftc|doj)\b.{0,40}\b(sues?|lawsuit|charges?|complaint|enforcement)\b", 0.85, "regulation"),
    (r"\b(ban(s|ned)?|crackdown|outlaw\w*)\b", 0.8, "regulation"),
    (r"\betf\b.{0,30}\b(approv\w+|reject\w+|denied|delay\w*)\b", 0.8, "etf"),
    (r"\b(fomc|federal reserve|fed)\b.{0,40}\b(rate (hike|cut|decision)|raises?|cuts?|emergency)\b", 0.85, "macro"),
    (r"\b(cpi|inflation|nonfarm|payrolls?|jobs report|unemployment)\b", 0.6, "macro"),
    (r"\b(treasury yields?|dollar index|dxy)\b", 0.4, "macro"),
    (r"\b(etf (inflows?|outflows?)|spot etf)\b", 0.5, "etf"),
    (r"\b(upgrade|hard fork|mainnet|halving)\b", 0.5, "onchain"),
    (r"\b(regulat\w+|legislation|bill|compliance|license)\b", 0.45, "regulation"),
    (r"\b(whale|on-?chain|exchange (inflows?|outflows?))\b", 0.35, "onchain"),
    (r"\b(liquidat\w+)\b", 0.5, "market"),
)
_COMPILED = tuple((re.compile(p, re.I), w, c) for p, w, c in RULES)
DEFAULT_RELIABILITY: dict[str, float] = {"federalreserve.gov": 0.95, "sec.gov": 0.95, "bls.gov": 0.95, "ecb.europa.eu": 0.95, "coindesk.com": 0.70, "cointelegraph.com": 0.60,
                                         "theblock.co": 0.70, "decrypt.co": 0.60, "kraken.com": 0.85, "coinbase.com": 0.85, "default": 0.40}


@dataclass
class NewsItem:
    id: str
    source: str
    published_ts: int
    fetched_ts: int
    title: str
    category: str
    assets: tuple[str, ...]
    reliability: float
    impact: float
    summary: str = ""
    url: str = ""

    def age_h(self, now_ms: int) -> float:
        return max(0.0, (now_ms - self.published_ts) / 3_600_000)

    def freshness(self, now_ms: int) -> float:
        """1 when just published, halves every 2 hours."""
        return 0.5 ** (self.age_h(now_ms) / 2.0)


class Summarizer(Protocol):
    def summarize(self, item: NewsItem) -> str: ...


class ExtractiveSummarizer:
    """First sentence of the item body. No model, no network, no cost. A language-model summarizer could replace this, for DISPLAY only."""

    def summarize(self, item: NewsItem) -> str:
        t = re.sub(r"<[^>]+>", " ", item.summary or item.title)
        t = re.sub(r"\s+", " ", t).strip()
        m = re.match(r"(.{20,240}?[.!?])(\s|$)", t)
        return (m.group(1) if m else t[:240]).strip()


def classify(title: str, body: str = "") -> tuple[str, float]:
    text = f"{title}. {body}"
    best_w, best_c = 0.1, "general"
    for rx, w, c in _COMPILED:
        if w > best_w and rx.search(text):
            best_w, best_c = w, c
    return best_c, best_w


def assets_in(text: str, extra: Iterable[str] = ()) -> tuple[str, ...]:
    low = text.lower()
    out = []
    words = {**ASSET_WORDS, **{a: (a.lower(),) for a in extra if a not in ASSET_WORDS}}
    for a, ws in words.items():
        if any(re.search(rf"\b{re.escape(w)}\b", low) for w in ws):
            out.append(a)
    if not out and any(w in low for w in MARKET_WIDE):
        out.append("*")                                    # market-wide
    return tuple(out)


def _ts(s: str | None) -> int | None:
    if not s:
        return None
    s = s.strip()
    try:
        return int(parsedate_to_datetime(s).timestamp() * 1000)
    except (TypeError, ValueError):
        pass
    try:
        return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return None


def parse_feed(xml: bytes | str, source_url: str, fetched_ts: int, reliability: Callable[[str], float], extra_assets: Iterable[str] = ()) -> list[NewsItem]:
    raw = xml.encode() if isinstance(xml, str) else xml
    if len(raw) > MAX_FEED_BYTES:
        raise ValueError("feed too large")
    head = raw[:4000].lower()
    if b"<!doctype" in head or b"<!entity" in raw.lower():
        raise ValueError("feed refused: DOCTYPE/ENTITY declarations are not accepted")
    root = ET.fromstring(raw)
    host = (urlparse(source_url).hostname or "").removeprefix("www.")
    rel = reliability(host)
    items: list[NewsItem] = []
    for el in list(root.iter("item")) + [e for e in root.iter() if e.tag.endswith("}entry")]:
        def g(*names: str) -> str:
            for n in names:
                for c in el:
                    if c.tag == n or c.tag.endswith("}" + n):
                        if n == "link" and c.get("href"):
                            return c.get("href") or ""
                        if c.text:
                            return c.text.strip()
            return ""
        title, link = g("title"), g("link")
        if not title:
            continue
        body = g("description", "summary", "content")
        pub = _ts(g("pubDate", "published", "updated", "date"))
        if pub is None:
            continue                                        # an item without a publication time cannot be judged for freshness: skip it
        cat, imp = classify(title, body)
        iid = hashlib.sha1((link or title).encode()).hexdigest()[:20]
        items.append(NewsItem(iid, host, pub, fetched_ts, title[:300], cat, assets_in(f"{title} {body}", extra_assets), rel, imp, re.sub(r"<[^>]+>", " ", body)[:600], link))
    return items


@dataclass
class Event:
    ts: int
    name: str
    impact: str = "high"
    before_min: int = 30
    after_min: int = 60

    def window(self) -> tuple[int, int]:
        return self.ts - self.before_min * 60_000, self.ts + self.after_min * 60_000


class EventCalendar:
    """Scheduled events (FOMC, CPI, payrolls...) supplied by the user in config/events.json. The bot does not guess a schedule: a missing file means no calendar blackout, and that is reported."""

    def __init__(self, events: list[Event] | None = None):
        self.events = sorted(events or [], key=lambda e: e.ts)

    @classmethod
    def load(cls, path: str | Path, cfg: NewsConfig | None = None) -> "EventCalendar":
        cfg = cfg or NewsConfig()
        p = Path(path)
        if not p.exists():
            return cls([])
        evs = []
        for r in json.loads(p.read_text(encoding="utf-8")):
            ts = r["ts"] if isinstance(r["ts"], (int, float)) else _ts(str(r["ts"]))
            if ts is None:
                raise ValueError(f"calendar entry without a valid time: {r}")
            evs.append(Event(int(ts), str(r["name"]), str(r.get("impact", "high")), int(r.get("before_min", cfg.blackout_before_min)), int(r.get("after_min", cfg.blackout_after_min))))
        return cls(evs)

    def active(self, now_ms: int, min_impact: tuple[str, ...] = ("high",)) -> list[Event]:
        return [e for e in self.events if e.impact in min_impact and e.window()[0] <= now_ms <= e.window()[1]]

    def upcoming(self, now_ms: int, horizon_h: float = 48.0) -> list[Event]:
        return [e for e in self.events if now_ms <= e.ts <= now_ms + horizon_h * 3_600_000]


@dataclass
class _ShockState:
    rets: deque = field(default_factory=lambda: deque(maxlen=240))
    last_ts: int = 0
    last_px: float = 0.0
    until: int = 0
    reason: str = ""


class NewsEngine:
    def __init__(self, db: Database, cfg: NewsConfig | None = None, calendar: EventCalendar | None = None, clock: Callable[[], int] | None = None,
                 summarizer: Summarizer | None = None, reliability: Mapping[str, float] | None = None, block_impact: float = 0.8, block_reliability: float = 0.6,
                 block_age_h: float = 2.0, assets: Iterable[str] = ()):
        self.db, self.cfg = db, cfg or NewsConfig()
        self.calendar = calendar or EventCalendar()
        self.clock = clock or (lambda: int(time.time() * 1000))
        self.summarizer = summarizer or ExtractiveSummarizer()
        self.rel = {**DEFAULT_RELIABILITY, **(reliability or {})}
        self.block_impact, self.block_rel, self.block_age_h = block_impact, block_reliability, block_age_h
        self.assets = tuple(assets)
        self._shock: dict[str, _ShockState] = {}
        self.last_error: dict[str, str] = {}

    def _reliability(self, host: str) -> float:
        for k, v in self.rel.items():
            if k != "default" and (host == k or host.endswith("." + k)):
                return v
        return self.rel["default"]

    # ------------------------------------------------------------------ ingestion
    def ingest(self, items: Iterable[NewsItem]) -> int:
        n = 0
        for it in items:
            if self.db.one("SELECT id FROM news WHERE id=?", (it.id,)):
                continue
            self.db.execute("INSERT INTO news(id, source, published_ts, fetched_ts, title, category, assets, reliability, impact, summary, url) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                            (it.id, it.source, it.published_ts, it.fetched_ts, it.title, it.category, json.dumps(it.assets), it.reliability, it.impact,
                             self.summarizer.summarize(it), it.url))
            n += 1
        return n

    async def poll(self, client: Any, feeds: Iterable[str] | None = None) -> dict[str, int | str]:
        """Fetch every feed. Returns {feed: items stored | 'error: ...'}. Never raises: a dead feed is recorded in `last_error`."""
        out: dict[str, int | str] = {}
        for url in (feeds if feeds is not None else self.cfg.rss_feeds):
            try:
                r = await client.get(url, timeout=10.0)
                r.raise_for_status()
                if len(r.content) > MAX_FEED_BYTES:
                    raise ValueError("feed too large")
                out[url] = self.ingest(parse_feed(r.content, url, self.clock(), self._reliability, self.assets))
                self.last_error.pop(url, None)
            except Exception as e:                                                  # noqa: BLE001 - isolation is the point
                self.last_error[url] = f"{type(e).__name__}: {e}"[:200]
                out[url] = f"error: {self.last_error[url]}"
        return out

    def _items(self, since_ts: int) -> list[NewsItem]:
        rows = self.db.query("SELECT * FROM news WHERE published_ts>=? ORDER BY published_ts DESC", (since_ts,))
        return [NewsItem(r["id"], r["source"], r["published_ts"], r["fetched_ts"], r["title"], r["category"], tuple(json.loads(r["assets"] or "[]")), r["reliability"], r["impact"],
                         r["summary"] or "", r["url"] or "") for r in rows]

    # ------------------------------------------------------------------ shocks (unscheduled)
    def observe_price(self, symbol: str, ts_ms: int, price: float) -> None:
        """Feed with every fresh quote. A move far outside the symbol's own recent per-minute volatility opens a short blackout for that symbol."""
        st = self._shock.setdefault(symbol, _ShockState())
        if st.last_px > 0 and ts_ms - st.last_ts >= 55_000 and price > 0:
            dt_min = (ts_ms - st.last_ts) / 60_000
            r = math.log(price / st.last_px) / math.sqrt(dt_min)
            if len(st.rets) >= 60:
                sd = (sum(x * x for x in st.rets) / len(st.rets)) ** 0.5
                if sd > 0 and abs(r) / sd >= self.cfg.shock_sigma:
                    st.until = ts_ms + self.cfg.shock_blackout_min * 60_000
                    st.reason = f"{symbol}: {abs(r) / sd:.1f}-sigma one-minute move"
                    return                                                          # the shock itself must not inflate the volatility estimate
            st.rets.append(r)
        if st.last_px == 0 or ts_ms - st.last_ts >= 55_000:
            st.last_ts, st.last_px = ts_ms, price

    # ------------------------------------------------------------------ decision input
    def blocked(self, symbol: str, now_ms: int) -> tuple[bool, str]:
        for e in self.calendar.active(now_ms):
            return True, f"scheduled event: {e.name}"
        st = self._shock.get(symbol)
        if st and st.until > now_ms:
            return True, f"price shock: {st.reason}"
        base = symbol.split("/")[0].split("-")[0]
        for it in self._items(now_ms - int(self.block_age_h * 3_600_000)):
            if it.impact >= self.block_impact and it.reliability >= self.block_rel and (base in it.assets or "*" in it.assets):
                return True, f"high-impact {it.category} headline ({it.source}): {it.title[:90]}"
        return False, ""

    def is_blocked(self, symbol: str, now_ms: int) -> bool:
        return self.blocked(symbol, now_ms)[0]

    def status(self, now_ms: int | None = None) -> dict[str, Any]:
        now = now_ms or self.clock()
        return {"calendar_loaded": bool(self.calendar.events), "upcoming": [{"ts": e.ts, "name": e.name, "impact": e.impact} for e in self.calendar.upcoming(now)],
                "active_events": [e.name for e in self.calendar.active(now)],
                "shock_blackouts": {s: st.reason for s, st in self._shock.items() if st.until > now},
                "recent": [{"title": i.title, "source": i.source, "category": i.category, "assets": list(i.assets), "impact": i.impact, "reliability": i.reliability,
                            "age_h": round(i.age_h(now), 1), "freshness": round(i.freshness(now), 2), "url": i.url} for i in self._items(now - 24 * 3_600_000)[:30]],
                "feed_errors": dict(self.last_error)}
