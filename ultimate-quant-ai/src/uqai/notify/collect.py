"""Detection des evenements a notifier, a partir de la base du robot (LECTURE SEULE).

Deux natures, toujours distinguees dans le message et dans l'historique :
  * CONFIRME -- une ligne ecrite par le robot (fill, trade, ordre rejete, alerte, evenement de risque). On ne notifie jamais un trade sans cette ligne.
  * DEDUIT   -- une conclusion tiree de l'etat publie (battement de coeur fige, donnees inutilisables, ...). Marquee comme telle.

Curseurs : a la toute premiere lecture, ils sont places a la fin de l'historique existant (on ne rejoue JAMAIS le passe). Ensuite ils avancent dans la meme transaction que
l'ajout a la file (voir NotifyStore.apply) : redemarrage sans perte ni rejeu. La cle de deduplication de chaque evenement est un deuxieme filet.
"""
from __future__ import annotations

import hashlib
import json
import math
from datetime import datetime, timedelta
from typing import Any

from ..config import Config
from . import render as rd
from .reader import ReaderError, TradingReader
from .store import NotifyStore

MAX_ALERT_ROWS = 3                                                               # au-dela, regroupees en un seul message
CURSOR_NAMES = ("fills", "trades", "orders", "risk_events", "alerts")


def _row(key: str, category: str, kind: str, severity: str, ts: int, msg: tuple[str, str]) -> dict[str, Any]:
    return {"dedupe_key": key, "category": category, "kind": kind, "severity": severity, "event_ts": int(ts), "title": msg[0], "body": msg[1]}


def _h(*parts: Any) -> str:
    return hashlib.sha256("|".join(str(p) for p in parts).encode()).hexdigest()[:16]


def _i(x: Any, default: int = 0) -> int:
    try:
        return int(x)
    except (TypeError, ValueError):
        return default


class Collector:
    def __init__(self, reader: TradingReader, store: NotifyStore, cfg: Config):
        self.rd, self.store, self.cfg = reader, store, cfg
        self.tz = rd.tz_of(cfg.notify.timezone)

    # ------------------------------------------------------------------ helpers
    @property
    def down_limit_s(self) -> float:
        return self.cfg.notify.down_after_s or max(3 * self.cfg.runtime.cycle_s, 180.0)

    def _episodes(self) -> dict[str, dict[str, Any]]:
        raw = self.store.cursor("episodes")
        try:
            return json.loads(raw) if raw else {}
        except ValueError:
            return {}

    # ------------------------------------------------------------------ baseline : l'etat initial n'est pas une nouvelle
    def ensure_baseline(self, now: int) -> None:
        missing = [n for n in CURSOR_NAMES if self.store.cursor(n) is None]
        if not missing:
            return
        r = self.rd
        base = {
            "fills": lambda: (r.one("SELECT COALESCE(MAX(rowid),0) m FROM fills") or {}).get("m", 0),
            "trades": lambda: (r.one("SELECT COALESCE(MAX(id),0) m FROM trades") or {}).get("m", 0),
            "orders": lambda: (r.one("SELECT COALESCE(MAX(updated_ts),0) m FROM orders") or {}).get("m", 0) + 1,           # +1 : la lecture est `>=` (recouvrement)
            "risk_events": lambda: (r.one("SELECT COALESCE(MAX(id),0) m FROM risk_events") or {}).get("m", 0),
            "alerts": lambda: max([_i(a.get("ts")) for a in (r.kv("runtime.alerts") or []) if isinstance(a, dict)] + [-1]) + 1,
        }
        for n in missing:
            self.store.set_cursor(n, base[n]())
        eps = self._episodes()
        hb = r.kv("runtime.heartbeat") or {}
        if hb.get("ts") and (now - _i(hb["ts"])) / 1000 > self.down_limit_s and "bot_down" not in eps:
            eps["bot_down"] = {"since": _i(hb["ts"]), "announced": True, "silent": True}      # deja arrete avant notre premiere lecture : pas une nouvelle
        self.store.set_cursor("episodes", json.dumps(eps))
        self.store.kv_set("baseline_ts", now, now)

    # ------------------------------------------------------------------ point d'entree
    def collect(self, now: int) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        cur: dict[str, Any] = {}
        try:
            self.ensure_baseline(now)
            status = self.rd.kv("runtime.status") or {}
            hb = self.rd.kv("runtime.heartbeat") or {}
        except ReaderError:
            return rows, cur                                                  # base du robot indisponible : rien n'avance, on reessaiera
        env = rd.env_label(status)
        for fn in (self._fills, self._trades, self._orders, self._risk_events, self._alerts):
            try:
                fn(now, env, rows, cur)
            except ReaderError:
                continue                                                      # ce curseur n'avance pas : relu au prochain tour
        try:
            self._states(now, env, status, hb, rows, cur)
            self._daily(now, env, status, hb, rows, cur)
        except ReaderError:
            pass
        return rows, cur

    # ------------------------------------------------------------------ CONFIRME : trading simule
    def _fills(self, now: int, env: Any, rows: list, cur: dict) -> None:
        c = _i(self.store.cursor("fills"))
        got = self.rd.query(
            "SELECT f.rowid AS rid, f.order_id, f.symbol, f.side, f.qty, f.price, f.fee, f.ts, o.purpose, o.strategy, o.attached_stop, o.status AS ostatus, o.qty AS oqty "
            "FROM fills f LEFT JOIN orders o ON o.client_id = f.order_id WHERE f.rowid > ? ORDER BY f.rowid LIMIT 300", (c,))
        if not got:
            return
        groups: dict[str, dict[str, Any]] = {}
        for g in got:
            if g.get("purpose") != "entry":
                continue                                                     # sorties : couvertes par la table trades (une seule notification par transaction)
            a = groups.setdefault(g["order_id"], {**g, "qty": 0.0, "notional": 0.0, "fee": 0.0, "ts": g["ts"]})
            a["qty"] += float(g["qty"] or 0)
            a["notional"] += float(g["qty"] or 0) * float(g["price"] or 0)
            a["fee"] += float(g["fee"] or 0)
        for oid, a in groups.items():
            q = a["qty"]
            d = {"symbol": a["symbol"], "side": a["side"], "qty": q, "price": (a["notional"] / q) if q else a["price"], "fee": a["fee"], "strategy": a.get("strategy"),
                 "stop": a.get("attached_stop"), "ts": a["ts"], "partial": a.get("ostatus") == "PARTIALLY_FILLED" or (a.get("oqty") and q < float(a["oqty"]) * 0.999)}
            rows.append(_row(f"position_opened:{oid}", "position_ouverte", "confirme", "info", a["ts"], rd.position_opened(d, self.tz, env)))
        cur["fills"] = max(g["rid"] for g in got)

    def _trades(self, now: int, env: Any, rows: list, cur: dict) -> None:
        c = _i(self.store.cursor("trades"))
        got = self.rd.query("SELECT * FROM trades WHERE id > ? ORDER BY id LIMIT 200", (c,))
        for t in got:
            reason = str(t.get("exit_reason") or "")
            by_stop = reason.startswith("stop") or "safety" in reason
            cat = "stop_declenche" if by_stop else "position_cloturee"
            rows.append(_row(f"trade_closed:{t['id']}", cat, "confirme", "warn" if by_stop else "info", _i(t.get("exit_ts")), rd.position_closed(t, self.tz, env, by_stop)))
        if got:
            cur["trades"] = got[-1]["id"]

    def _orders(self, now: int, env: Any, rows: list, cur: dict) -> None:
        c = _i(self.store.cursor("orders"))
        got = self.rd.query("SELECT client_id, symbol, side, type, qty, purpose, strategy, error, updated_ts FROM orders WHERE status='REJECTED' AND updated_ts >= ? "
                            "ORDER BY updated_ts LIMIT 100", (c,))
        for o in got:
            rows.append(_row(f"order_rejected:{o['client_id']}", "ordre_rejete", "confirme", "warn", _i(o["updated_ts"]),
                             rd.order_rejected({**o, "ts": o["updated_ts"]}, self.tz, env)))
        if got:
            cur["orders"] = max(_i(o["updated_ts"]) for o in got)

    # ------------------------------------------------------------------ CONFIRME : securite
    def _risk_events(self, now: int, env: Any, rows: list, cur: dict) -> None:
        c = _i(self.store.cursor("risk_events"))
        got = self.rd.query("SELECT id, ts, level, kind, detail FROM risk_events WHERE id > ? ORDER BY id LIMIT 100", (c,))
        for e in got:
            if str(e.get("level")).upper() == "HALT":
                rows.append(_row(f"risk_halt:{e['id']}", "erreur_critique", "confirme", "critical", _i(e["ts"]),
                                 rd.critical_error({"detail": f"BLOCAGE DE SÉCURITÉ (HALT) du Risk Engine — {rd.txt(e.get('kind'), 40)} : {rd.txt(e.get('detail'), 260)}",
                                                    "what": "HALT", "ts": e["ts"]}, self.tz, env)))
        if got:
            cur["risk_events"] = got[-1]["id"]

    def _alerts(self, now: int, env: Any, rows: list, cur: dict) -> None:
        c = _i(self.store.cursor("alerts"))
        alerts = [a for a in (self.rd.kv("runtime.alerts") or []) if isinstance(a, dict) and _i(a.get("ts")) >= c]
        crit: list[dict[str, Any]] = []
        for a in sorted(alerts, key=lambda x: _i(x.get("ts"))):
            msg, level, ts = str(a.get("msg") or ""), str(a.get("level") or ""), _i(a.get("ts"))
            key = _h(ts, level, msg)
            if "emulated stop monitor failed" in msg:
                rows.append(_row(f"monitor_failed:{key}", "echec_surveillance", "confirme", "critical", ts, rd.monitor_failed({"detail": msg, "ts": ts}, self.tz, env)))
            elif msg.startswith("cycle failed"):
                continue                                                     # traite par l'episode "connexion" (un seul message, pas un par cycle)
            elif level in ("critical", "error"):
                crit.append({"key": key, "ts": ts, "msg": msg})
        for a in crit[:MAX_ALERT_ROWS]:
            rows.append(_row(f"alert:{a['key']}", "erreur_critique", "confirme", "critical", a["ts"], rd.critical_error({"detail": a["msg"], "ts": a["ts"]}, self.tz, env)))
        if len(crit) > MAX_ALERT_ROWS:
            rest = crit[MAX_ALERT_ROWS:]
            rows.append(_row(f"alert_group:{_h(*[a['key'] for a in rest])}", "erreur_critique", "confirme", "critical", rest[-1]["ts"],
                             rd.critical_error({"detail": f"{len(rest)} autres alertes graves du robot (la dernière : {rest[-1]['msg']})", "ts": rest[-1]["ts"]}, self.tz, env)))
        if alerts:
            cur["alerts"] = max(_i(a.get("ts")) for a in alerts)

    # ------------------------------------------------------------------ episodes (DEDUIT ou CONFIRME selon la source)
    def _states(self, now: int, env: Any, status: dict, hb: dict, rows: list, cur: dict) -> None:
        eps = self._episodes()
        before = json.dumps(eps, sort_keys=True)
        hb_ts = _i(hb.get("ts"))
        age = (now - hb_ts) / 1000 if hb_ts else None
        down = age is not None and age > self.down_limit_s
        # ---- arret inattendu : le signal vient de l'EXTERIEUR du robot (battement de coeur fige), pas de son propre message d'arret
        if down:
            ep = eps.get("bot_down")
            if ep is None:
                eps["bot_down"] = ep = {"since": hb_ts, "announced": False}
            if not ep["announced"]:
                stop = self.rd.one("SELECT ts, detail FROM audit WHERE actor='runtime' AND action='stop' AND ts >= ? ORDER BY ts DESC LIMIT 1", (hb_ts - 5000,))
                if stop:
                    reason = ""
                    try:
                        reason = str((json.loads(stop["detail"]) or {}).get("reason") or "")
                    except (ValueError, TypeError, AttributeError):
                        pass
                    msg = rd.bot_down({"variant": "requested", "last_seen": hb_ts, "reason": reason}, self.tz, env)
                    rows.append(_row(f"bot_down:{ep['since']}", "arret_robot", "confirme", "info", _i(stop["ts"]), msg))
                else:
                    msg = rd.bot_down({"variant": "unexpected", "last_seen": hb_ts, "age_s": age}, self.tz, env)
                    rows.append(_row(f"bot_down:{ep['since']}", "arret_robot", "deduit", "critical", now, msg))
                ep["announced"] = True
        elif age is not None and "bot_down" in eps:
            ep = eps.pop("bot_down")
            if ep.get("announced"):
                rows.append(_row(f"bot_up:{ep['since']}", "arret_robot", "confirme", "ok", now, rd.bot_down({"variant": "recovered", "down_since": ep["since"], "ts": now}, self.tz, env)))
        alive = age is not None and not down
        if alive:                                                            # les etats suivants ne se jugent que sur un robot qui publie encore
            view = self.rd.kv("runtime.view") or {}
            health = status.get("health") or {}
            # ---- donnees de marche inutilisables (DEDUIT : le robot publie seulement data_ok, pas la cause)
            bad = sorted(s for s, m in (view.get("markets") or {}).items() if isinstance(m, dict) and m.get("data_ok") is False)
            self._episode(eps, "stale_data", bool(bad), now, rows, self.cfg.notify.stale_data_after_s,
                          lambda ep: _row(f"stale_data:open:{ep['since']}", "donnees_perimees", "deduit", "critical", now,
                                          rd.stale_data({"symbols": bad[:8], "for_s": (now - ep["since"]) / 1000, "since": ep["since"]}, self.tz, env)),
                          lambda ep: _row(f"stale_data:close:{ep['since']}", "donnees_perimees", "deduit", "ok", now, rd.stale_data({"variant": "recovered", "ts": now}, self.tz, env)))
            # ---- perte de connexion (CONFIRME : le compteur est celui du robot)
            errs = _i(health.get("consecutive_errors"))
            self._episode(eps, "connection", errs >= self.cfg.notify.connection_errors, now, rows, 0.0,
                          lambda ep: _row(f"connection:open:{ep['since']}", "connexion_perdue", "confirme", "critical", now,
                                          rd.connection_lost({"errors": errs, "last_error": health.get("last_error")}, self.tz, env)),
                          lambda ep: _row(f"connection:close:{ep['since']}", "connexion_perdue", "confirme", "ok", now, rd.connection_lost({"variant": "recovered", "ts": now}, self.tz, env)))
            # ---- stops emules aveugles (CONFIRME : c'est la venue qui declare "blind")
            blind = {str(s) for s in (((status.get("paper_venue") or {}).get("protection") or {}).get("blind") or [])}
            for name in [n for n in eps if n.startswith("blind:")]:
                if name[6:] not in blind:
                    self._episode(eps, name, False, now, rows, 0.0, lambda ep: None,
                                  lambda ep, name=name: _row(f"{name}:close:{ep['since']}", "stop_aveugle", "confirme", "ok", now, rd.blind_stop({"variant": "recovered", "symbol": name[6:], "ts": now}, self.tz, env)))
            for sym in sorted(blind):
                self._episode(eps, f"blind:{sym}", True, now, rows, 0.0,
                              lambda ep, sym=sym: _row(f"blind:{sym}:open:{ep['since']}", "stop_aveugle", "confirme", "critical", now, rd.blind_stop({"symbol": sym}, self.tz, env)),
                              lambda ep: None)
        after = json.dumps(eps, sort_keys=True)
        if after != before:
            cur["episodes"] = after

    @staticmethod
    def _episode(eps: dict, name: str, active: bool, now: int, rows: list, min_s: float, open_row: Any, close_row: Any) -> None:
        ep = eps.get(name)
        if active:
            if ep is None:
                eps[name] = ep = {"since": now, "announced": False}
            if not ep["announced"] and (now - ep["since"]) / 1000 >= min_s:
                r = open_row(ep)
                if r:
                    rows.append(r)
                ep["announced"] = True
        elif ep is not None:
            if ep["announced"]:
                r = close_row(ep)
                if r:
                    rows.append(r)
            del eps[name]

    # ------------------------------------------------------------------ bilan quotidien
    def _daily(self, now: int, env: Any, status: dict, hb: dict, rows: list, cur: dict) -> None:
        local = datetime.fromtimestamp(now / 1000, self.tz)
        day = local.strftime("%Y-%m-%d")
        if local.hour < self.cfg.notify.report_hour or self.store.cursor("daily_report_day") == day:
            return
        start = int(local.replace(hour=0, minute=0, second=0, microsecond=0).timestamp() * 1000)
        end = int((local.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)).timestamp() * 1000)
        r = self.rd
        tr = r.query("SELECT pnl, fees, entry_ts, exit_ts FROM trades WHERE exit_ts >= ? AND exit_ts < ?", (start, end))
        opened = r.query("SELECT f.ts FROM fills f JOIN orders o ON o.client_id=f.order_id WHERE o.purpose='entry' AND f.ts >= ? AND f.ts < ?", (start, end))
        acts = {a["action"]: a["c"] for a in r.query("SELECT action, COUNT(*) c FROM decisions WHERE ts >= ? AND ts < ? GROUP BY action", (start, end))}
        acct = status.get("account") or {}
        eq, eq0 = acct.get("equity"), acct.get("day_start_equity")
        hb_ts = _i(hb.get("ts"))
        stale = (not hb_ts) or (now - hb_ts) / 1000 > self.down_limit_s
        pts = sorted({start, min(now, end)} | {_i(o["ts"]) for o in opened} | {_i(t["exit_ts"]) for t in tr})
        idle = max((b - a for a, b in zip(pts, pts[1:])), default=None) if sum(acts.values()) else None
        d = {"day": local.strftime("%d/%m/%Y"), "trades": len(tr), "wins": sum(1 for t in tr if (t["pnl"] or 0) > 0), "losses": sum(1 for t in tr if (t["pnl"] or 0) <= 0),
             "pnl": sum(float(t["pnl"] or 0) for t in tr), "fees": sum(float(t["fees"] or 0) for t in tr), "opened": len(opened) if r.table_exists("fills") else None,
             "open_positions": acct.get("positions"), "equity": eq if isinstance(eq, (int, float)) and math.isfinite(eq) else None,
             "day_pnl": (eq - eq0) if isinstance(eq, (int, float)) and isinstance(eq0, (int, float)) and not stale else None,
             "drawdown_pct": acct.get("drawdown_pct"), "decisions": acts, "longest_idle_ms": idle,
             "state_note": (f"le robot ne publie plus : valeurs du dernier cycle connu ({rd.fmt_ts(hb_ts, self.tz)})" if stale and hb_ts else
                            "le robot n'a encore rien publié" if stale else "")}
        rows.append(_row(f"daily:{day}", "bilan_quotidien", "confirme", "info", now, rd.daily_report(d, self.tz, env)))
        cur["daily_report_day"] = day
