"""News / events / shocks: deterministic, bounded, and only ever able to say 'wait'."""
from __future__ import annotations

import asyncio
import json

import httpx
import pytest

from uqai.config import NewsConfig
from uqai.data.db import Database
from uqai.news import Event, EventCalendar, ExtractiveSummarizer, NewsEngine, NewsItem, assets_in, classify, parse_feed

NOW = 1_800_000_000_000
H = 3_600_000
RSS = """<?xml version="1.0"?><rss version="2.0"><channel>
<item><title>Exchange suspends withdrawals after hack of hot wallet</title><link>https://www.coindesk.com/a1</link><description><![CDATA[<p>Bitcoin and Ether holders affected. More soon.</p>]]></description>
<pubDate>{pub}</pubDate></item>
<item><title>Ethereum developers schedule mainnet upgrade</title><link>https://www.coindesk.com/a2</link><description>The upgrade is planned for next quarter.</description><pubDate>{pub}</pubDate></item>
<item><title>No date on this one</title><link>https://www.coindesk.com/a3</link></item>
</channel></rss>"""


def rss(pub_ms: int) -> str:
    from email.utils import format_datetime
    from datetime import datetime, timezone
    return RSS.replace("{pub}", format_datetime(datetime.fromtimestamp(pub_ms / 1000, timezone.utc)))


def engine(**kw) -> NewsEngine:
    return NewsEngine(Database(":memory:"), NewsConfig(), clock=lambda: NOW, **kw)


def test_classification_is_deterministic_and_conservative():
    assert classify("Exchange hacked, funds stolen")[1] >= 0.9
    assert classify("SEC sues exchange over listings")[0] == "regulation"
    assert classify("Fed announces emergency rate cut")[0] == "macro"
    assert classify("Quarterly newsletter")[1] == 0.1
    assert assets_in("Bitcoin and Ether rally") == ("BTC", "ETH") and assets_in("crypto market wide selloff") == ("*",) and assets_in("sports results") == ()


def test_feed_parsing_keeps_provenance_and_skips_undated_items():
    items = parse_feed(rss(NOW - H), "https://www.coindesk.com/feed", NOW, lambda host: 0.7)
    assert [i.title[:8] for i in items] == ["Exchange", "Ethereum"]                   # the undated item is dropped, not guessed
    a = items[0]
    assert a.source == "coindesk.com" and a.published_ts == NOW - H and a.fetched_ts == NOW and a.reliability == 0.7
    assert a.impact >= 0.9 and set(a.assets) >= {"BTC", "ETH"} and a.category in ("exchange", "security")
    assert a.age_h(NOW) == pytest.approx(1.0) and a.freshness(NOW) == pytest.approx(0.5 ** 0.5)


@pytest.mark.parametrize("bad", ['<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><rss><channel/></rss>', '<rss><!ENTITY x "y"></rss>'])
def test_hostile_feeds_are_refused_before_parsing(bad):
    with pytest.raises(ValueError):
        parse_feed(bad, "https://x.example/feed", NOW, lambda h: 0.5)


def test_oversized_feed_is_refused():
    with pytest.raises(ValueError):
        parse_feed(b"<rss>" + b"x" * 2_100_000, "https://x.example", NOW, lambda h: 0.5)


def test_a_fresh_reliable_high_impact_headline_blocks_only_the_assets_it_names_and_only_for_a_while():
    e = engine()
    e.ingest(parse_feed(rss(NOW - H), "https://www.coindesk.com/feed", NOW, e._reliability))
    assert e.blocked("BTC/EUR", NOW)[0] and "high-impact" in e.blocked("BTC/EUR", NOW)[1]
    assert e.blocked("ETH/EUR", NOW)[0]
    assert not e.blocked("SOL/EUR", NOW)[0]                                           # not mentioned, not market-wide
    assert not e.blocked("BTC/EUR", NOW + 3 * H)[0]                                   # older than the blackout age: the market has had time to digest it


def test_an_unreliable_source_cannot_freeze_trading():
    e = engine()
    e.ingest(parse_feed(rss(NOW - H), "https://random-blog.example/feed", NOW, e._reliability))      # default reliability 0.4 < 0.6
    assert not e.blocked("BTC/EUR", NOW)[0]


def test_ingestion_is_idempotent():
    e = engine()
    items = parse_feed(rss(NOW - H), "https://www.coindesk.com/feed", NOW, e._reliability)
    assert e.ingest(items) == 2 and e.ingest(items) == 0
    assert len(e.status()["recent"]) == 2


def test_scheduled_event_window_blocks_every_symbol(tmp_path):
    f = tmp_path / "events.json"
    f.write_text(json.dumps([{"ts": "2026-12-16T19:00:00Z", "name": "FOMC decision", "impact": "high"}, {"ts": NOW + 100 * H, "name": "minor", "impact": "low"}]))
    cal = EventCalendar.load(f, NewsConfig())
    t = cal.events[0].ts
    e = NewsEngine(Database(":memory:"), NewsConfig(), cal, clock=lambda: t)
    assert e.blocked("BTC/EUR", t - 29 * 60_000) == (True, "scheduled event: FOMC decision")
    assert not e.blocked("BTC/EUR", t - 31 * 60_000)[0] and e.blocked("ETH/EUR", t + 59 * 60_000)[0] and not e.blocked("ETH/EUR", t + 61 * 60_000)[0]
    assert cal.active(NOW + 100 * H) == []                                             # low-impact events do not block


def test_missing_calendar_file_means_no_calendar_and_says_so(tmp_path):
    cal = EventCalendar.load(tmp_path / "nope.json")
    e = NewsEngine(Database(":memory:"), NewsConfig(), cal, clock=lambda: NOW)
    assert e.status()["calendar_loaded"] is False and not e.blocked("BTC/EUR", NOW)[0]


def test_bad_calendar_entry_is_an_error_not_a_silent_skip(tmp_path):
    f = tmp_path / "e.json"
    f.write_text(json.dumps([{"ts": "not a date", "name": "x"}]))
    with pytest.raises(ValueError):
        EventCalendar.load(f)


def test_a_sudden_price_shock_opens_a_short_blackout_for_that_symbol_only():
    e = NewsEngine(Database(":memory:"), NewsConfig(shock_sigma=6.0, shock_blackout_min=15), clock=lambda: NOW)
    px, t = 100.0, NOW
    import random
    rnd = random.Random(1)
    for _ in range(120):                                                              # calm: ~5 bp per minute
        t += 60_000
        px *= 1 + rnd.gauss(0, 0.0005)
        e.observe_price("BTC/EUR", t, px)
        e.observe_price("ETH/EUR", t, px)
    assert not e.blocked("BTC/EUR", t)[0]
    t += 60_000
    e.observe_price("BTC/EUR", t, px * 0.97)                                          # -3% in one minute
    e.observe_price("ETH/EUR", t, px * 1.0005)
    assert e.blocked("BTC/EUR", t)[0] and "sigma" in e.blocked("BTC/EUR", t)[1]
    assert not e.blocked("ETH/EUR", t)[0]
    assert e.blocked("BTC/EUR", t + 14 * 60_000)[0] and not e.blocked("BTC/EUR", t + 16 * 60_000)[0]


def test_poll_survives_dead_feeds_and_records_the_error():
    e = engine()

    def handler(req: httpx.Request) -> httpx.Response:
        if "good" in req.url.host:
            return httpx.Response(200, content=rss(NOW - H).encode())
        if "boom" in req.url.host:
            return httpx.Response(503)
        return httpx.Response(200, content=b"<html>not a feed")

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as c:
            return await e.poll(c, ["https://good.coindesk.com/f", "https://boom.example/f", "https://junk.example/f"])

    out = asyncio.run(run())
    assert out["https://good.coindesk.com/f"] == 2
    assert str(out["https://boom.example/f"]).startswith("error") and str(out["https://junk.example/f"]).startswith("error")
    assert set(e.status()["feed_errors"]) == {"https://boom.example/f", "https://junk.example/f"}


def test_summarizer_is_extractive_and_never_calls_out():
    it = NewsItem("x", "s", NOW, NOW, "Title", "general", (), 0.5, 0.1, "<p>First sentence is here and long enough. Second one.</p>")
    assert ExtractiveSummarizer().summarize(it) == "First sentence is here and long enough."
