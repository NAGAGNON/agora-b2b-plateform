"""Messages en francais, construits a partir de CHAMPS AUTORISES uniquement (jamais d'objet brut, jamais de configuration, jamais de cle).

Chaque message dit clairement : si c'est de la simulation, et si l'information est CONFIRMEE par le robot ou seulement DEDUITE.
"""
from __future__ import annotations

import time
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .safety import scrub

SEV_EMOJI = {"critical": "🔴", "warn": "🟠", "info": "🔵", "ok": "🟢"}
KIND_LINE = {
    "confirme": "Source : événement confirmé par le robot (écrit dans sa base).",
    "deduit": "Source : information DÉDUITE par le système de notification à partir de l'état publié par le robot (pas un événement confirmé).",
}


def tz_of(name: str) -> Any:
    try:
        return ZoneInfo(name)
    except ZoneInfoNotFoundError:
        return ZoneInfo("UTC")


def fmt_ts(ms: int | float | None, tz: Any) -> str:
    if not ms:
        return "?"
    return datetime.fromtimestamp(float(ms) / 1000, tz).strftime("%d/%m %H:%M")


def num(x: Any, nd: int = 2) -> str:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return "?"
    s = f"{v:,.{nd}f}".replace(",", " ").replace(".", ",")
    return s


def qty(x: Any) -> str:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return "?"
    return f"{v:.8f}".rstrip("0").rstrip(".").replace(".", ",") or "0"


def money(x: Any, symbol: str = "") -> str:
    quote = symbol.split("/")[1] if "/" in symbol else "EUR"
    return f"{num(x)} {'€' if quote == 'EUR' else quote}"


def duration(ms: float | int | None) -> str:
    if ms is None:
        return "?"
    s = max(0, int(ms) // 1000)
    d, r = divmod(s, 86400)
    h, r = divmod(r, 3600)
    m = r // 60
    return (f"{d} j " if d else "") + (f"{h} h " if h else "") + f"{m} min"


def txt(x: Any, n: int = 160) -> str:
    return scrub(str(x if x is not None else "").replace("\n", " ").strip())[:n]


def env_label(status: dict[str, Any] | None) -> tuple[str, bool, bool]:
    """(libelle, simule, stops_emules). Dit la verite sur l'environnement : si le robot est en reel, le message le dit."""
    st = status or {}
    mode = str(st.get("mode") or "")
    if mode in ("LIVE_SPOT", "LIVE_DERIVATIVES"):
        return "TRADING RÉEL", False, False
    prot = ((st.get("paper_venue") or {}).get("protection") or {})
    if prot.get("kind") == "EMULATED":
        return "SIMULATION — Kraken CLI paper (stops ÉMULÉS)", True, True
    if st.get("paper_venue"):
        return "SIMULATION — PaperExchange", True, False
    if mode in ("PAPER", "RESEARCH", "BACKTEST"):
        return "SIMULATION", True, False
    return "inconnu (état du robot indisponible)", False, False                        # on ne prétend jamais "simulation" sans le savoir


def compose(emoji: str, title: str, lines: list[str], kind: str, env: tuple[str, bool, bool] | None, tail: str = "") -> tuple[str, str]:
    body = [ln for ln in lines if ln]
    if env:
        body.append(f"Environnement : {env[0]}" + ("" if not env[1] else " — aucun argent réel engagé"))
    body.append(KIND_LINE[kind])
    if tail:
        body.append(tail)
    return f"{emoji} {title}", "\n".join(body)


# ---------------------------------------------------------------------------------------------------------------- trading simule
def position_opened(d: dict[str, Any], tz: Any, env: tuple[str, bool, bool]) -> tuple[str, str]:
    sym = str(d.get("symbol") or "?")
    side = "achat (LONG)" if str(d.get("side")).lower() in ("buy", "long") else "vente (SHORT)"
    stop = d.get("stop")
    stop_line = ("Stop : " + money(stop, sym) + (" — ÉMULÉ : aucune garantie si le robot est arrêté ou aveugle" if env[2] else " — simulé")) if stop else "Stop : non enregistré"
    notional = (float(d["qty"]) * float(d["price"])) if d.get("qty") and d.get("price") else None
    lines = [f"{sym} — {side}", f"Quantité : {qty(d.get('qty'))} à {money(d.get('price'), sym)}" + (f" (≈ {money(notional, sym)})" if notional else ""),
             f"Frais : {money(d.get('fee'), sym)} · Stratégie : {txt(d.get('strategy'), 40) or '?'}", stop_line,
             "⚠ Exécution partielle possible : la quantité peut encore évoluer." if d.get("partial") else "", f"Heure : {fmt_ts(d.get('ts'), tz)}"]
    return compose(SEV_EMOJI["info"], "Nouvelle position simulée ouverte", lines, "confirme", env)


def position_closed(d: dict[str, Any], tz: Any, env: tuple[str, bool, bool], by_stop: bool) -> tuple[str, str]:
    sym = str(d.get("symbol") or "?")
    pnl = float(d.get("pnl") or 0.0)
    r = d.get("r_mult")
    lines = [f"{sym} — {'long' if str(d.get('side')) == 'long' else 'short'} · {txt(d.get('strategy'), 40) or '?'}",
             f"Entrée {money(d.get('entry_px'), sym)} → sortie {money(d.get('exit_px'), sym)} (quantité {qty(d.get('qty'))})",
             f"Résultat net après frais : {'+' if pnl >= 0 else ''}{money(pnl, sym)}" + (f" ({'+' if float(r) >= 0 else ''}{num(r)} R)" if r is not None else "") + f" · frais {money(d.get('fees'), sym)}",
             f"Durée : {duration((d.get('exit_ts') or 0) - (d.get('entry_ts') or 0))} · motif : {txt(d.get('exit_reason'), 40)}",
             "Le stop émulé a vendu au prix de marché observé : le prix de sortie peut être pire que le niveau du stop." if by_stop and env[2] else ""]
    return compose(SEV_EMOJI["warn"] if by_stop else (SEV_EMOJI["ok"] if pnl >= 0 else SEV_EMOJI["warn"]),
                   "Stop déclenché — position simulée clôturée" if by_stop else "Position simulée clôturée", lines, "confirme", env)


def order_rejected(d: dict[str, Any], tz: Any, env: tuple[str, bool, bool]) -> tuple[str, str]:
    sym = str(d.get("symbol") or "?")
    lines = [f"{sym} — {txt(d.get('purpose'), 20) or 'ordre'} {txt(d.get('side'), 8)} ({txt(d.get('type'), 20)}), quantité {qty(d.get('qty'))}",
             f"Raison donnée par la venue : {txt(d.get('error'), 200) or 'non précisée'}", f"Heure : {fmt_ts(d.get('ts'), tz)}"]
    return compose(SEV_EMOJI["warn"], "Ordre simulé rejeté", lines, "confirme", env)


# ---------------------------------------------------------------------------------------------------------------- securite
def bot_down(d: dict[str, Any], tz: Any, env: tuple[str, bool, bool] | None) -> tuple[str, str]:
    kind = d.get("variant")
    if kind == "requested":
        return compose(SEV_EMOJI["info"], "Le robot s'est arrêté (arrêt demandé)",
                       [f"Dernier signe de vie : {fmt_ts(d.get('last_seen'), tz)}", f"Raison enregistrée : {txt(d.get('reason'), 80) or 'demande'}"], "confirme", env)
    if kind == "recovered":
        return compose(SEV_EMOJI["ok"], "Le robot a repris son activité", [f"Arrêt constaté depuis {fmt_ts(d.get('down_since'), tz)}", f"Reprise : {fmt_ts(d.get('ts'), tz)}"], "confirme", env)
    return compose(SEV_EMOJI["critical"], "ARRÊT INATTENDU du robot",
                   [f"Plus aucun signe de vie depuis {duration(d.get('age_s', 0) * 1000)} (dernier : {fmt_ts(d.get('last_seen'), tz)}).",
                    "Aucun arrêt demandé n'est enregistré : le processus a probablement planté ou la machine s'est arrêtée.",
                    "Tant qu'il est arrêté, il ne surveille plus ses positions (un stop émulé ne protège rien).", "À faire : vérifier le service du robot (uqai status)."],
                   "deduit", env)


def critical_error(d: dict[str, Any], tz: Any, env: tuple[str, bool, bool] | None) -> tuple[str, str]:
    lines = [txt(d.get("detail"), 300), f"Type : {txt(d.get('what'), 60)}" if d.get("what") else "", f"Heure : {fmt_ts(d.get('ts'), tz)}"]
    return compose(SEV_EMOJI["critical"], "Erreur critique du robot", lines, "confirme", env)


def stale_data(d: dict[str, Any], tz: Any, env: tuple[str, bool, bool] | None) -> tuple[str, str]:
    syms = ", ".join(d.get("symbols") or [])[:200]
    if d.get("variant") == "recovered":
        return compose(SEV_EMOJI["ok"], "Données de marché de nouveau utilisables", [f"Rétabli à {fmt_ts(d.get('ts'), tz)}"], "deduit", env)
    return compose(SEV_EMOJI["critical"], "Données de marché inutilisables",
                   [f"Marchés concernés : {syms or '?'}", f"Depuis {duration(d.get('for_s', 0) * 1000)} (depuis {fmt_ts(d.get('since'), tz)}).",
                    "Le robot bloque les nouvelles entrées sur ces marchés. Cause exacte (périmées, incohérentes) : non publiée par le robot."], "deduit", env)


def connection_lost(d: dict[str, Any], tz: Any, env: tuple[str, bool, bool] | None) -> tuple[str, str]:
    if d.get("variant") == "recovered":
        return compose(SEV_EMOJI["ok"], "Connexion rétablie", [f"Le robot refonctionne normalement ({fmt_ts(d.get('ts'), tz)})."], "confirme", env)
    return compose(SEV_EMOJI["critical"], "Perte de connexion / cycles en échec",
                   [f"{d.get('errors', '?')} cycles consécutifs ont échoué.", f"Dernière erreur : {txt(d.get('last_error'), 200) or 'non précisée'}"], "confirme", env)


def blind_stop(d: dict[str, Any], tz: Any, env: tuple[str, bool, bool] | None) -> tuple[str, str]:
    sym = txt(d.get("symbol"), 20)
    if d.get("variant") == "recovered":
        return compose(SEV_EMOJI["ok"], f"Stop émulé de nouveau surveillé ({sym})", [f"Prix frais reçus à nouveau ({fmt_ts(d.get('ts'), tz)})."], "confirme", env)
    return compose(SEV_EMOJI["critical"], f"STOP ÉMULÉ AVEUGLE — {sym}",
                   [f"Le stop de {sym} ne reçoit plus de prix frais : il n'est PAS surveillé.", "Un stop émulé n'est pas une protection garantie : sans prix, rien ne le déclenche.",
                    "Le robot bloque les entrées et déclenche une sortie de sécurité s'il reste aveugle."], "confirme", env)


def monitor_failed(d: dict[str, Any], tz: Any, env: tuple[str, bool, bool] | None) -> tuple[str, str]:
    return compose(SEV_EMOJI["critical"], "Échec de surveillance des stops", [txt(d.get("detail"), 300), f"Heure : {fmt_ts(d.get('ts'), tz)}"], "confirme", env)


# ---------------------------------------------------------------------------------------------------------------- bilan
def daily_report(d: dict[str, Any], tz: Any, env: tuple[str, bool, bool] | None) -> tuple[str, str]:
    cur = "€"
    lines = [f"Bilan du {d.get('day')} (simulation)"]
    if d.get("state_note"):
        lines.append(f"⚠ {d['state_note']}")
    n = int(d.get("trades", 0))
    if n:
        lines.append(f"Transactions clôturées : {n} ({d.get('wins', 0)} gagnantes, {d.get('losses', 0)} perdantes)")
        lines.append(f"Résultat net après frais : {'+' if d.get('pnl', 0) >= 0 else ''}{num(d.get('pnl'))} {cur} · frais {num(d.get('fees'))} {cur}")
    else:
        lines.append("Transactions clôturées : aucune")
    if d.get("opened") is not None:
        lines.append(f"Positions ouvertes pendant la journée : {d['opened']} · actuellement ouvertes : {d.get('open_positions', '?')}")
    if d.get("equity") is not None:
        day_pnl = d.get("day_pnl")
        lines.append(f"Valeur du portefeuille simulé : {num(d['equity'])} {cur}" + (f" ({'+' if day_pnl >= 0 else ''}{num(day_pnl)} {cur} sur le jour)" if day_pnl is not None else ""))
    if d.get("drawdown_pct") is not None:
        lines.append(f"Drawdown actuel : {num(d['drawdown_pct'])} %")
    acts = d.get("decisions") or {}
    total = sum(acts.values())
    if total:
        no_trade = acts.get("NO_TRADE", 0) + acts.get("HOLD", 0)
        lines.append(f"Décisions du robot : {total} au total, dont {no_trade} « pas de transaction / maintien »")
        entries = acts.get("LONG", 0) + acts.get("SHORT", 0)
        lines.append(f"Entrées décidées : {entries}")
    else:
        lines.append("Décisions : aucune enregistrée sur la journée (robot arrêté ?)")
    if d.get("longest_idle_ms") is not None:
        lines.append(f"Plus longue période sans transaction : {duration(d['longest_idle_ms'])}")
    lines.append("Ces résultats sont SIMULÉS : ils ne prouvent aucune rentabilité future.")
    return compose(SEV_EMOJI["info"], "Bilan quotidien", lines, "confirme", env)


def test_message(tz: Any, now: int, channel: str = "Telegram") -> tuple[str, str]:
    return (f"{SEV_EMOJI['info']} Test de notification",
            f"Si vous lisez ceci, {channel} est bien relié à ULTIMATE QUANT AI.\nHeure : {fmt_ts(now, tz)}\nAucun trade, aucun argent réel : simple test demandé depuis le tableau de bord.")


def now_ms() -> int:
    return int(time.time() * 1000)
