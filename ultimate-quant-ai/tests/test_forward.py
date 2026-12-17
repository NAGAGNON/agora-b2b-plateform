"""The frozen forward test: it only simulates, it cannot be tuned while running, and its accounting is exact."""
from __future__ import annotations

import json
import re
from pathlib import Path

import numpy as np
import pytest

from uqai.forward.engine import ForwardTest, SpecChanged
from uqai.forward.report import final, metrics, monthly
from uqai.forward.spec import Spec, load_spec

BS = 14400
T0 = (1_700_000_000 // BS) * BS
BASES = ["BTC", "ETH", "AAA", "BBB", "CCC", "DDD", "EEE", "FFF", "GGG", "HHH", "III", "JJJ"]
SPEC_RAW = load_spec().raw | {"universe_bases": BASES}
SPEC = Spec(SPEC_RAW)


class FakeMarket:
    """Flat prices at 100 (with a high a hair above, so a flat market never breaks out) and a +10 % step at a chosen time for chosen symbols."""

    def __init__(self, jumps: dict[str, int] | None = None, spread: float = 0.001, depth_qty: float = 1e6, ordermin: float = 0.0001, costmin: float = 0.5):
        self.now = T0
        self.jumps, self.spread, self.depth_qty, self.ordermin, self.costmin = jumps or {}, spread, depth_qty, ordermin, costmin
        self.closed = False

    def price(self, base: str, t: float) -> float:
        return 110.0 if base in self.jumps and t >= self.jumps[base] else 100.0

    def asset_pairs(self):
        return {f"X{b}EUR": {"altname": f"{b}EUR", "wsname": f"{'XBT' if b == 'BTC' else b}/EUR", "lot_decimals": 8, "ordermin": str(self.ordermin), "costmin": str(self.costmin), "status": "online"} for b in BASES}

    def _base(self, pair: str) -> str:
        return pair[:-3]

    def ohlc(self, pair: str, interval: int):
        b, step = self._base(pair), interval * 60
        last = (int(self.now) // step) * step
        rows = []
        for t in range(last - 800 * step, last + 1, step):
            o, c = self.price(b, t), self.price(b, t + step)
            rows.append([float(t), o, max(o, c) * 1.001, min(o, c) * 0.999, c, 1.0])
        return rows

    def tickers(self, pairs):
        return {f"X{self._base(p)}EUR": {"ask": self.price(self._base(p), self.now), "bid": self.price(self._base(p), self.now), "last": self.price(self._base(p), self.now)} for p in pairs}

    def depth(self, pair: str, count: int):
        p = self.price(self._base(pair), self.now)
        h = self.spread / 2
        return {"asks": [(p * (1 + h) * (1 + 0.001 * i), self.depth_qty) for i in range(10)], "bids": [(p * (1 - h) * (1 - 0.001 * i), self.depth_qty) for i in range(10)]}

    def close(self):
        self.closed = True


def make(tmp_path, market: FakeMarket, spec: Spec = SPEC) -> ForwardTest:
    ft = ForwardTest(tmp_path / "f.db", spec, market)
    ft.init(now=T0)
    return ft


def test_the_spec_is_frozen_by_hash_and_a_change_stops_the_run(tmp_path):
    m = FakeMarket({"AAA": T0 + 50 * BS})
    ft = make(tmp_path, m)
    m.now = T0 + 50 * BS + 60
    ft.step(m.now)                                                        # runs
    tampered = Spec(SPEC_RAW | {"hold_days": 3})
    ft2 = ForwardTest(tmp_path / "f.db", tampered, m)
    with pytest.raises(SpecChanged):
        ft2.step(T0 + 51 * BS + 60)
    assert ft2.db.execute("SELECT COUNT(*) FROM steps").fetchone()[0] == 1       # nothing was executed after the change
    with pytest.raises(RuntimeError):
        ft.init(now=T0)                                                   # cannot be started twice (pairs and spec stay frozen)


def test_a_breakout_is_entered_with_real_costs_and_closed_after_five_days(tmp_path):
    J = T0 + 60 * BS
    m = FakeMarket({"AAA": J})
    ft = make(tmp_path, m)
    m.now = J + 60                                                        # the bar that closed at J carries the breakout
    r = ft.step(m.now)
    assert (r.signals, r.entries) == (1, 1)
    tr = ft.db.execute("SELECT * FROM trades").fetchone()
    equity0 = 300.0
    assert tr["sym"] == "AAA/EUR" and tr["status"] == "open"
    assert tr["entry_cost"] + tr["entry_fee"] == pytest.approx(0.05 * equity0, rel=2e-3)        # 5 % slot
    assert tr["entry_fee"] == pytest.approx(0.004 * tr["entry_cost"])                           # taker fee on the real fill
    assert tr["entry_price"] == pytest.approx(110 * 1.0005)                                     # ask of the real book, spread is paid
    assert tr["entry_spread"] == pytest.approx(0.001)
    m.now = J + 30 * BS + 60                                                                    # five days later
    r = ft.step(m.now)
    assert r.exits == 1
    tr = ft.db.execute("SELECT * FROM trades").fetchone()
    assert tr["status"] == "closed" and tr["hold_bars"] == 30 and tr["exit_reason"] == "time_exit_5d"
    expect = tr["qty"] * 110 * 0.9995 * (1 - 0.004) - tr["entry_cost"] - tr["entry_fee"]
    assert tr["pnl_net"] == pytest.approx(expect, rel=1e-9)
    assert tr["pnl_net"] < 0                                                                    # a flat price after a jump: only costs remain
    cash = float(ft._get("cash"))
    assert cash == pytest.approx(300 + tr["pnl_net"])                                           # the account ledger agrees with the trade ledger


def test_exposure_is_capped_at_25_percent_and_five_positions(tmp_path):
    J = T0 + 60 * BS
    m = FakeMarket({b: J for b in ("AAA", "BBB", "CCC", "DDD", "EEE", "FFF", "GGG")})
    ft = make(tmp_path, m)
    m.now = J + 60
    r = ft.step(m.now)
    assert r.signals == 7 and r.entries == 5
    eq = ft.db.execute("SELECT * FROM equity").fetchone()
    assert eq["exposure"] <= 0.2501 and eq["open_positions"] == 5
    why = {x["reason"] for x in ft.db.execute("SELECT reason FROM signals WHERE decision='rejected'")}
    assert why == {"rejected_max_positions"}                                                    # every refusal is recorded with its reason


def test_the_same_bar_is_never_processed_twice(tmp_path):
    J = T0 + 60 * BS
    m = FakeMarket({"AAA": J})
    ft = make(tmp_path, m)
    m.now = J + 60
    assert ft.step(m.now).status == "ok"
    assert ft.step(m.now + 120).status == "already_done"
    assert ft.db.execute("SELECT COUNT(*) FROM trades").fetchone()[0] == 1


def test_a_late_step_skips_entries_but_records_the_missed_signal(tmp_path):
    J = T0 + 60 * BS
    m = FakeMarket({"AAA": J})
    ft = make(tmp_path, m)
    m.now = J + 2 * 3600
    r = ft.step(m.now)
    assert r.status == "late" and r.entries == 0
    assert ft.db.execute("SELECT reason FROM signals").fetchone()[0] == "missed_stale_step"
    assert ft.db.execute("SELECT kind FROM errors").fetchone()[0] == "step_late"


@pytest.mark.parametrize("kw,reason", [({"spread": 0.03}, "rejected_spread"), ({"costmin": 50.0}, "rejected_below_min_order"), ({"depth_qty": 0.01}, "rejected_depth_insufficient")])
def test_unrealistic_fills_are_refused_and_logged(tmp_path, kw, reason):
    J = T0 + 60 * BS
    m = FakeMarket({"AAA": J}, **kw)
    ft = make(tmp_path, m)
    m.now = J + 60
    r = ft.step(m.now)
    assert r.entries == 0
    assert ft.db.execute("SELECT reason FROM signals").fetchone()[0] == reason


def test_bad_data_blocks_only_the_affected_symbol_and_is_recorded(tmp_path):
    J = T0 + 60 * BS
    m = FakeMarket({"AAA": J, "BBB": J})
    orig = m.tickers
    m.tickers = lambda pairs: {k: ({**v, "last": v["last"] * 1.2} if k == "XBBBEUR" else v) for k, v in orig(pairs).items()}      # ticker disagrees with the candles by 20 %
    ft = make(tmp_path, m)
    m.now = J + 60
    r = ft.step(m.now)
    assert r.entries == 1
    assert ft.db.execute("SELECT sym, kind FROM quality").fetchone()["sym"] == "BBB/EUR"


def test_reports_run_and_the_verdict_is_provisional_before_the_end(tmp_path):
    J = T0 + 60 * BS
    m = FakeMarket({"AAA": J})
    ft = make(tmp_path, m)
    m.now = J + 60
    ft.step(m.now)
    m.now = J + 30 * BS + 60
    ft.step(m.now)
    with pytest.raises(RuntimeError):
        final(ft.db, now=m.now)                                                                  # not allowed to conclude early without --force
    text, res = final(ft.db, now=m.now, force=True)
    assert res["verdict"].startswith("PROVISOIRE") and "ABANDONNER" in res["verdict"]            # one losing trade cannot satisfy the pre-registered rule
    assert res["trades"]["n"] == 1 and "profit_factor" in res["trades"]
    mo, mm = monthly(ft.db, 1)
    assert "Aucun paramètre n'a été modifié" in mo
    assert metrics(ft.db, T0, m.now + 1)["closed_trades"] == 1


def test_the_forward_package_is_isolated_from_execution_keys_and_private_endpoints():
    root = Path(__file__).resolve().parents[1] / "src" / "uqai"
    files = list((root / "forward").glob("*.py")) + [root / "ops" / "forward.py"]
    forbidden = re.compile(r"uqai\.(execution|exchanges|security|risk|api|cycle)|AddOrder|CancelOrder|api[_-]?key|api[_-]?secret|/0/private|Withdraw|getpass|keyring|os\.environ", re.I)
    bad = [(f.name, m.group(0)) for f in files for m in forbidden.finditer(f.read_text(encoding="utf-8"))]
    assert not bad, bad
    assert 'BASE = "https://api.kraken.com/0/public/"' in (root / "forward" / "kraken_public.py").read_text()
    spec = json.loads((root / "forward" / "breakout_4h_n20_h5d.json").read_text())
    assert spec["capital_eur"] == 300.0 and spec["max_exposure"] == 0.25 and "real orders" in spec["never"]
