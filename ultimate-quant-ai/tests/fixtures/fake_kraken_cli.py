#!/usr/bin/env python3
"""A stateful stand-in for the official `kraken` CLI paper account, used ONLY by the test-suite.

It replays the JSON shapes recorded from the real CLI v0.6.0 (see docs/v2/KRAKEN-CLI-PAPER.md, appendix): market orders fill at the best ask/bid
+/- the workspace slippage with the workspace fee on top, limit orders rest until the next command syncs them, ids come from one shared counter,
pairs are normalised without the slash, and failures are `{"error": "validation", ...}` on stdout with exit code 1.

It has no network and no credential. The market is whatever the test writes in <HOME>/fake.ctl; fault injection is the same file:
  {"quotes": {"BTCEUR": [bid, ask]}, "hang_write": "apply" | "drop"}
  "apply": the next write is applied and saved, then the process hangs (the caller times out: outcome unknown but the order EXISTS)
  "drop" : the next write is NOT applied and the process hangs (outcome unknown and the order does NOT exist)
Every invocation is appended to <HOME>/fake_calls.log (one line, argv), so tests can count writes.
"""
import json
import os
import sys
import time

HOME = os.environ["HOME"]
BASE = os.path.join(HOME, ".config", "kraken", "workspaces")
CTL = os.path.join(HOME, "fake.ctl")
LOG = os.path.join(HOME, "fake_calls.log")


def out(obj, rc=0):
    sys.stdout.write(json.dumps(obj))
    sys.stdout.flush()
    sys.exit(rc)


def err(cat, msg):
    out({"error": cat, "message": msg}, 1)


def load_ctl():
    try:
        with open(CTL, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return {}


def save_ctl(c):
    with open(CTL, "w", encoding="utf-8") as fh:
        json.dump(c, fh)


def flags(rest):
    pos, fl, i = [], {}, 0
    while i < len(rest):
        t = rest[i]
        if t.startswith("-"):
            fl[t] = rest[i + 1] if i + 1 < len(rest) else None
            i += 2
        else:
            pos.append(t)
            i += 1
    return pos, fl


def wdir(name):
    return os.path.join(BASE, name)


def load_ws(name):
    p = os.path.join(wdir(name), "state.json")
    if not os.path.exists(p):
        err("validation", "Validation error: No workspace set. Use --workspace or `kraken workspace use`.")
    with open(p, encoding="utf-8") as fh:
        st = json.load(fh)
    with open(os.path.join(wdir(name), "workspace.json"), encoding="utf-8") as fh:
        cfg = json.load(fh)
    return st, cfg


def save_ws(name, st):
    with open(os.path.join(wdir(name), "state.json"), "w", encoding="utf-8") as fh:
        json.dump(st, fh)


def nid(st):
    st["seq"] += 1
    return "PAPER-%05d" % st["seq"]


def asset(pair):
    return pair[:-3] if pair.endswith("EUR") else pair


def quote(pair):
    q = load_ctl().get("quotes", {}).get(pair)
    if not q:
        err("validation", "Validation error: no market data for %s" % pair)
    return float(q[0]), float(q[1])


def bal(st, a):
    return st["avail"].get(a, 0.0)


def add(st, a, x):
    st["avail"][a] = st["avail"].get(a, 0.0) + x


def record_fill(st, order_id, pair, side, vol, px, rate, kind, maker=False):
    cost = px * vol
    fee = cost * rate
    tid = nid(st)
    if side == "buy":
        add(st, asset(pair), vol)
        add(st, "EUR", -(cost + fee))
    else:
        add(st, asset(pair), -vol)
        add(st, "EUR", cost - fee)
    st["trades"].append({"id": tid, "order_id": order_id, "status": "filled", "pair": pair, "side": side, "volume": vol, "price": px, "fee": fee, "cost": cost,
                         "time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
    return {"action": kind, "trade_id": tid, "order_id": order_id, "side": side, "pair": pair, "volume": vol, "price": px, "fee": fee, "cost": cost, "mode": "paper"}


def sync(st, cfg):
    """Resting limits fill at their own limit price when a command next looks at the market (optimistic, like the real CLI)."""
    for o in list(st["open"]):
        bid, ask = quote(o["pair"])
        if (o["side"] == "buy" and ask <= o["price"]) or (o["side"] == "sell" and bid >= o["price"]):
            st["open"].remove(o)
            if o["side"] == "buy":
                add(st, "EUR", o["reserved"])
            else:
                add(st, asset(o["pair"]), o["reserved"])
            record_fill(st, o["order_id"], o["pair"], o["side"], o["volume"], o["price"], float(cfg["maker_fee_rate"]), "limit_order_filled")


def maybe_hang(mode_now, apply_fn):
    c = load_ctl()
    h = c.pop("hang_write", None)
    if h:
        save_ctl(c)
        if h == "apply":
            apply_fn()
        time.sleep(60)
        sys.exit(1)
    apply_fn()


def main():
    a = sys.argv[1:]
    with open(LOG, "a", encoding="utf-8") as fh:
        fh.write(" ".join(a) + "\n")
    if a == ["--version"]:
        print("kraken 0.6.0")
        return
    if a[:2] == ["workspace", "create"]:
        pos, fl = flags(a[3:])
        name = a[2]
        if os.path.exists(wdir(name)):
            err("validation", "Validation error: workspace '%s' already exists" % name)
        os.makedirs(wdir(name))
        cfg = {"name": name, "mode": fl["--mode"], "capital": fl["--capital"], "currency": fl["--currency"], "maker_fee_rate": fl["--maker-fee-rate"],
               "taker_fee_rate": fl["--taker-fee-rate"], "slippage_rate": fl["--slippage-rate"]}
        with open(os.path.join(wdir(name), "workspace.json"), "w", encoding="utf-8") as fh:
            json.dump(cfg, fh)
        save_ws(name, {"seq": 0, "avail": {cfg["currency"]: float(cfg["capital"])}, "open": [], "trades": [], "cancelled": []})
        out({"action": "workspace_created", "workspace": name, "mode": "paper"})
    if a[:2] == ["workspace", "balance"]:
        st, cfg = load_ws(a[2])
        sync(st, cfg)
        save_ws(a[2], st)
        res = {}
        for k, v in st["avail"].items():
            r = sum(o["reserved"] for o in st["open"] if (o["side"] == "buy" and k == "EUR") or (o["side"] == "sell" and k == asset(o["pair"])))
            res[k] = {"total": repr(v + r), "reserved": repr(r), "available": repr(v)}
        out({"workspace": a[2], "mode": "paper", "balances": res})
    if a[0] == "paper":
        _pos, fl = flags(a[2:])
        name = fl.get("--workspace")
        st, cfg = load_ws(name)
        verb = a[1]
        if verb in ("orders", "history"):
            sync(st, cfg)
            save_ws(name, st)
            if verb == "orders":
                out({"open_orders": [{"order_id": o["order_id"], "order_type": "limit", "id": o["order_id"], "pair": o["pair"], "side": o["side"], "type": "limit",
                                      "volume": o["volume"], "price": o["price"], "reserved_amount": o["reserved"], "reserved_asset": "EUR", "created_at": "t"}
                                     for o in st["open"]], "count": len(st["open"]), "mode": "paper"})
            out({"trades": st["trades"], "cancelled": st["cancelled"], "filled_count": len(st["trades"]), "cancelled_count": len(st["cancelled"]), "mode": "paper"})
        if verb in ("buy", "sell"):
            pos = [x for x in a[2:] if not x.startswith("-")]
            pair = pos[0].replace("/", "")
            vol = float(pos[1])
            ptype = fl.get("--type", "market")
            result = {}

            def apply():
                sync(st, cfg)
                bid, ask = quote(pair)
                slip = float(cfg["slippage_rate"])
                taker = float(cfg["taker_fee_rate"])
                oid = nid(st)
                if ptype == "market" or (verb == "buy" and float(fl["--price"]) >= ask) or (verb == "sell" and float(fl["--price"]) <= bid):
                    px = ask * (1 + slip) if verb == "buy" else bid * (1 - slip)
                    if ptype == "limit":
                        px = min(px, float(fl["--price"])) if verb == "buy" else max(px, float(fl["--price"]))
                    if verb == "buy" and px * vol * (1 + taker) > bal(st, "EUR") + 1e-12:
                        st["seq"] -= 1
                        err("validation", "Validation error: Insufficient EUR balance (need %.2f, have %.2f)" % (px * vol * (1 + taker), bal(st, "EUR")))
                    if verb == "sell" and vol > bal(st, asset(pair)) + 1e-12:
                        st["seq"] -= 1
                        err("validation", "Validation error: Insufficient %s balance" % asset(pair))
                    result.update(record_fill(st, oid, pair, verb, vol, px, taker, "market_order_filled" if ptype == "market" else "limit_order_filled"))
                else:
                    price = float(fl["--price"])
                    if verb == "buy":
                        if price * vol > bal(st, "EUR"):
                            st["seq"] -= 1
                            err("validation", "Validation error: Insufficient EUR balance")
                        add(st, "EUR", -price * vol)
                        reserved = price * vol
                    else:
                        if vol > bal(st, asset(pair)):
                            st["seq"] -= 1
                            err("validation", "Validation error: Insufficient %s balance" % asset(pair))
                        add(st, asset(pair), -vol)
                        reserved = vol
                    st["open"].append({"order_id": oid, "pair": pair, "side": verb, "volume": vol, "price": price, "reserved": reserved})
                    result.update({"action": "limit_order_placed", "order_id": oid, "side": verb, "pair": pair, "volume": vol, "price": price})
                save_ws(name, st)

            maybe_hang("write", apply)
            out(result)
        if verb == "cancel":
            oid = [x for x in a[2:] if not x.startswith("-")][0]
            o = next((x for x in st["open"] if x["order_id"] == oid), None)
            if o is None:
                err("validation", "Validation error: order %s not found" % oid)

            def apply():
                st["open"].remove(o)
                add(st, "EUR" if o["side"] == "buy" else asset(o["pair"]), o["reserved"])
                st["cancelled"].append({"id": oid, "status": "cancelled", "pair": o["pair"], "side": o["side"], "volume": o["volume"], "price": o["price"], "time": "t"})
                save_ws(name, st)

            maybe_hang("write", apply)
            out({"action": "order_cancelled", "order_id": oid, "pair": o["pair"], "side": o["side"], "released_amount": o["reserved"], "released_asset": "EUR", "mode": "paper"})
    err("validation", "unsupported by the fake CLI: %s" % " ".join(a))


main()
