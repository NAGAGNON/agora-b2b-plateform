"""French plain-language explanations for the personal dashboard.

RULE: an explanation is built ONLY from fields the bot recorded (decision row, its `inputs`/`rejects`, the published status/view).  Nothing is inferred after the
fact.  A text this module does not recognise is shown VERBATIM and flagged `translated: False`; a fact the bot did not record is listed under `missing`.
Pure functions, no I/O, no import of the trading engine: the dashboard stays a presentation layer.
"""
from __future__ import annotations

import re
from typing import Any

STRATEGIES = {
    "trend_following": "Suivi de tendance", "trend_pullback": "Repli dans la tendance", "breakout": "Cassure", "breakout_retest": "Cassure puis retest",
    "liquidity_sweep": "Chasse de liquidité", "smc_ict": "Smart Money (SMC/ICT)", "mean_reversion": "Retour à la moyenne", "momentum": "Momentum",
    "volatility_expansion": "Expansion de volatilité", "order_flow": "Flux d'ordres", "liquidation_cascade": "Cascade de liquidations",
    "funding_rate": "Taux de financement", "open_interest": "Intérêt ouvert",
}
REGIMES = {
    "trend_up": "tendance haussière", "trend_down": "tendance baissière", "range": "marché latéral", "high_vol": "forte volatilité", "low_vol": "faible volatilité",
    "compression": "compression (volatilité qui se resserre)", "expansion": "expansion (volatilité qui s'élargit)", "disorderly": "marché désordonné",
    "low_liquidity": "liquidité faible", "exceptional": "conditions exceptionnelles", "undetermined": "régime indéterminé",
}
PHASES = {
    "none": "aucun mouvement en cours", "start": "début de mouvement", "confirmation": "mouvement en cours de confirmation", "advanced": "mouvement déjà avancé",
    "exhausted": "mouvement probablement épuisé", "reversal": "retournement possible",
}
ACTIONS = {
    "NO_TRADE": "Aucune transaction", "LONG": "Achat", "SHORT": "Vente à découvert", "CLOSE": "Sortie de position", "REDUCE": "Réduction de position", "HOLD": "Maintien de la position",
}
ADAPTIVE = {
    "CONSERVATIVE": ("Prudent", "Marchés incertains : peu de transactions, positions réduites, seulement les configurations les plus solides."),
    "NORMAL": ("Normal", "Conditions habituelles : stratégies validées actives, plusieurs positions possibles si le risque global le permet."),
    "HIGH_OPPORTUNITY": ("Forte opportunité", "Plusieurs marchés présentent de bonnes occasions : analyse plus fréquente, davantage de positions dans le budget de risque."),
    "DEFENSIVE": ("Défensif / protection du capital", "Pertes, volatilité extrême ou anomalies : exposition fortement réduite, nouvelles entrées suspendues si nécessaire."),
}
RISK_MODES = {"NORMAL": "normal", "DEFENSIVE": "défensif", "OPPORTUNITY": "opportunité", "HALT": "ARRÊT DE SÉCURITÉ (HALT)"}
MODES = {"PAPER": "Simulation (paper trading)", "RESEARCH": "Recherche", "BACKTEST": "Test historique", "LIVE_SPOT": "RÉEL — comptant", "LIVE_DERIVATIVES": "RÉEL — dérivés"}
EXITS = {
    "stop": "stop-loss touché", "stop_loss": "stop-loss touché", "target": "objectif atteint", "take_profit": "objectif atteint", "time": "sortie au délai prévu", "time_stop": "sortie au délai prévu",
    "signal": "signal de sortie", "invalidation": "condition d'invalidation atteinte", "manual": "sortie manuelle", "kill_switch": "arrêt d'urgence", "flatten": "fermeture par l'arrêt d'urgence",
    "trailing": "stop suiveur touché", "breakeven": "stop remonté au prix d'entrée",
}


def _pct(x: float | None, nd: int = 2) -> str:
    return "n.d." if x is None else f"{x:.{nd}f} %".replace(".", ",")


def strategy_fr(sid: str | None) -> str:
    return STRATEGIES.get(sid or "", (sid or "—").replace("_", " "))


def regime_fr(code: Any) -> str:
    c = getattr(code, "value", code)
    return REGIMES.get(str(c), str(c) if c else "inconnu")


def phase_fr(code: Any) -> str:
    return PHASES.get(str(code), str(code) if code else "inconnu")


def bias_fr(x: float | None) -> str:
    """-1..+1 trend bias of a timeframe group -> words."""
    if x is None:
        return "inconnue"
    a = abs(x)
    side = "haussière" if x > 0 else "baissière"
    return "neutre" if a < 0.15 else (f"légèrement {side}" if a < 0.4 else (f"nettement {side}" if a < 0.75 else f"très {side}"))


def exit_reason_fr(text: str | None) -> dict[str, Any]:
    if not text:
        return {"fr": "motif non enregistré", "raw": "", "translated": False}
    key = text.strip().lower()
    for k, v in EXITS.items():
        if key == k or key.startswith(k):
            return {"fr": v, "raw": text, "translated": True}
    return {"fr": text, "raw": text, "translated": False}


# ---------------------------------------------------------------------------------------------------- refusals (texts produced by ranking / decision / risk engines)
_R = re.compile
_PATTERNS: list[tuple[re.Pattern[str], Any]] = [
    (_R(r"^net RR (-?[\d.]+) below ([\d.]+) after costs \(([\d.]+)% round trip\)$"),
     lambda m: f"le gain visé est trop faible par rapport au risque une fois les frais payés (ratio net {m[1]} pour un minimum exigé de {m[2]} ; frais aller-retour {m[3]} %)"),
    (_R(r"^costs eat ([\d.]+)% of the reward \(limit ([\d.]+)%\)$"), lambda m: f"les frais absorbent {m[1]} % du gain visé (limite : {m[2]} %)"),
    (_R(r"^short not available on this instrument \(spot\)$"), lambda m: "la vente à découvert n'est pas possible sur ce marché (comptant)"),
    (_R(r"^cannot sell short on spot$"), lambda m: "la vente à découvert est impossible sur un marché comptant"),
    (_R(r"^score (-?[\d.]+) below ([\d.]+) required in this mode$"), lambda m: f"la note de l'opportunité ({m[1]}) est sous le minimum exigé dans ce mode ({m[2]})"),
    (_R(r"^expectancy after costs ([+-][\d.]+)R below ([+-][\d.]+)R .*$"), lambda m: f"l'espérance de gain après frais ({m[1]} R) est inférieure au minimum exigé ({m[2]} R)"),
    (_R(r"^no proven edge for this strategy/regime: real money refused$"), lambda m: "aucun avantage statistique démontré pour cette stratégie dans ce régime : refusé"),
    (_R(r"^move already (\w+): refusing to chase$"), lambda m: f"le mouvement est déjà {PHASES.get(m[1], m[1])} : le robot refuse de courir après le prix"),
    (_R(r"^regime (\w+): no new entries$"), lambda m: f"régime « {REGIMES.get(m[1], m[1])} » : aucune nouvelle entrée"),
    (_R(r"^regime (\w+) unfavourable for (\w+)$"), lambda m: f"régime « {REGIMES.get(m[1], m[1])} » défavorable à la stratégie {strategy_fr(m[2])}"),
    (_R(r"^spread ([\d.]+)% above ([\d.]+)%$"), lambda m: f"l'écart achat/vente (spread) de {m[1]} % dépasse la limite de {m[2]} %"),
    (_R(r"^news/economic-event blackout$"), lambda m: "période de blocage autour d'une annonce économique ou d'une actualité"),
    (_R(r"^data quality blocks entries: (.*)$"), lambda m: f"la qualité des données bloque les entrées ({m[1]})"),
    (_R(r"^market data (\d+)s old \(limit (\d+)s\)$"), lambda m: f"données de marché trop anciennes ({m[1]} s, limite {m[2]} s)"),
    (_R(r"^kill switch / risk HALT: no new entries$"), lambda m: "arrêt d'urgence ou arrêt de sécurité du risque : aucune nouvelle entrée"),
    (_R(r"^HALT: (.*)$"), lambda m: f"arrêt de sécurité actif : {m[1]}"),
    (_R(r"^adaptive mode DEFENSIVE: new entries suspended$"), lambda m: "mode adaptatif défensif : nouvelles entrées suspendues"),
    (_R(r"^risk mode DEFENSIVE$"), lambda m: "mode de risque défensif"),
    (_R(r"^account state uncertain.*$"), lambda m: "l'état du compte n'est pas certain (non réconcilié) : aucune nouvelle entrée"),
    (_R(r"^contradictory signals: (.*)$"), lambda m: f"signaux contradictoires entre stratégies ({m[1]})"),
    (_R(r"^brains with a proven record in this regime oppose the trade$"), lambda m: "des modules d'analyse ayant fait leurs preuves dans ce régime s'opposent à ce trade"),
    (_R(r"^cooldown after a (\w+) exit \((\d+) of (\d+) min\)$"), lambda m: f"temps de pause après une sortie {'perdante' if m[1] == 'losing' else 'gagnante'} ({m[2]} min écoulées sur {m[3]})"),
    (_R(r"^anti flip-flop: .*$"), lambda m: "protection anti-aller-retour : inverser une position récente exige une note nettement plus haute"),
    (_R(r"^already (\d+) entries on (\S+) today$"), lambda m: f"déjà {m[1]} entrées sur {m[2]} aujourd'hui (maximum atteint)"),
    (_R(r"^opposing signal not strong enough to close the position$"), lambda m: "le signal inverse n'est pas assez fort pour fermer la position"),
    (_R(r"^no free position slot \((\d+) open, mode allows (\d+)\)$"), lambda m: f"aucune place libre ({m[1]} positions ouvertes, le mode en autorise {m[2]})"),
    (_R(r"^(\d+) positions/entries already at the maximum (\d+)$"), lambda m: f"nombre maximal de positions atteint ({m[1]} sur {m[2]})"),
    (_R(r"^(\d+) correlated positions already open \(max (\d+)\)$"), lambda m: f"{m[1]} positions corrélées déjà ouvertes (maximum {m[2]})"),
    (_R(r"^order value ([\d.]+) below the minimum ([\d.]+) .*$"), lambda m: f"l'ordre ({m[1]} €) serait inférieur au minimum de la plateforme ({m[2]} €) : le capital ne permet pas ce trade dans les limites de risque"),
    (_R(r"^quantity ([\d.]+) below the instrument minimum ([\d.]+).*$"), lambda m: f"quantité ({m[1]}) inférieure au minimum de l'instrument ({m[2]})"),
    (_R(r"^risk budget is zero in the current mode / drawdown$"), lambda m: "le budget de risque est nul dans le mode actuel ou à cause du drawdown"),
    (_R(r"^extreme volatility \(1h ATR ([\d.]+)% of price\)$"), lambda m: f"volatilité extrême (amplitude horaire {m[1]} % du prix)"),
    (_R(r"^expected slippage ([\d.]+)% above ([\d.]+)%$"), lambda m: f"glissement de prix attendu ({m[1]} %) supérieur à la limite ({m[2]} %)"),
    (_R(r"^round-trip costs ([\d.]+)% are (\d+)% of the stop distance.*$"), lambda m: f"les frais aller-retour ({m[1]} %) représentent {m[2]} % de la distance du stop : stop plus étroit que les frais"),
    (_R(r"^stop is not on the losing side of the entry$"), lambda m: "le stop n'est pas du côté de la perte par rapport au prix d'entrée"),
    (_R(r"^instrument status (\S+)$"), lambda m: f"instrument non négociable (statut : {m[1]})"),
    (_R(r"^execution: (.*)$"), lambda m: f"rejet à l'exécution : {m[1]}"),
]


def reject_fr(text: str) -> dict[str, Any]:
    """One refusal string -> French. A `strategy DIRECTION: reason | reason` string is split on ` | `; each part that is not recognised stays in its original language."""
    raw = str(text)
    head, body = None, raw
    m = re.match(r"^(\w+) (LONG|SHORT): (.*)$", raw)
    if m:
        head, body = f"{strategy_fr(m[1])} ({'achat' if m[2] == 'LONG' else 'vente'})", m[3]
    parts = [p.strip() for p in body.split(" | ")]
    out, ok = [], True
    for p in parts:
        p2 = p[len("ranking: "):] if p.startswith("ranking: ") else p
        subs = [s.strip() for s in p2.split("; ")] if p2.startswith(("net RR", "costs eat")) else [p2]
        for s in subs:
            for rx, fn in _PATTERNS:
                mm = rx.match(s)
                if mm:
                    out.append(fn(mm))
                    break
            else:
                out.append(s)
                ok = False
    txt = "; ".join(out)
    return {"fr": (f"{head} — {txt}" if head else txt), "raw": raw, "translated": ok}


def justification_fr(text: str | None, action: str) -> dict[str, Any]:
    t = (text or "").strip()
    table = {"no strategy produced a signal": "Aucune stratégie n'a produit de signal d'entrée sur ce marché.",
             "every candidate was rejected": "Des signaux existaient, mais chacun a été refusé par les filtres de qualité ou de risque."}
    if t in table:
        return {"fr": table[t], "raw": t, "translated": True}
    return {"fr": t or "justification non enregistrée", "raw": t, "translated": not t and False}


# ---------------------------------------------------------------------------------------------------- one decision
def explain_decision(row: dict[str, Any]) -> dict[str, Any]:
    """Everything shown for one decision comes from `row` (a decisions-table row whose JSON columns are already decoded)."""
    inp = row.get("inputs") if isinstance(row.get("inputs"), dict) else {}
    rejects = row.get("rejects") if isinstance(row.get("rejects"), list) else []
    action = str(row.get("action") or "")
    sym = row.get("symbol") or "—"
    missing: list[str] = []
    indicators: list[dict[str, Any]] = []
    if row.get("regime"):
        conf = inp.get("regime_conf")
        indicators.append({"name": "Régime de marché", "value": regime_fr(row["regime"]) + (f" (confiance {conf * 100:.0f} %)" if isinstance(conf, (int, float)) else "")})
    if inp.get("phase") is not None:
        indicators.append({"name": "Phase du mouvement", "value": phase_fr(inp["phase"])})
    mtf = inp.get("mtf") if isinstance(inp.get("mtf"), dict) else None
    if mtf:
        indicators.append({"name": "Tendance court terme (1-5 min)", "value": bias_fr(mtf.get("micro"))})
        indicators.append({"name": "Tendance de la configuration (15 min-1 h)", "value": bias_fr(mtf.get("signal"))})
        indicators.append({"name": "Tendance de fond (4 h)", "value": bias_fr(mtf.get("macro"))})
    if isinstance(inp.get("price"), (int, float)):
        indicators.append({"name": "Prix à la décision", "value": f"{inp['price']:g} €"})
    if isinstance(inp.get("spread_pct"), (int, float)):
        indicators.append({"name": "Écart achat/vente (spread)", "value": _pct(inp["spread_pct"], 3)})
    if isinstance(inp.get("dq"), (int, float)):
        indicators.append({"name": "Qualité des données", "value": f"{inp['dq'] * 100:.0f} %"})
    for k, label in (("score", "Note de l'opportunité"), ("p_est", "Probabilité estimée"), ("expectancy_r", "Espérance de gain (en R)"), ("cost_r", "Coût estimé (en R)")):
        if row.get(k) is not None:
            indicators.append({"name": label, "value": f"{row[k]:g}"})
    if not indicators:
        missing.append("aucun indicateur n'a été enregistré avec cette décision")

    ok: list[str] = []
    ko: list[dict[str, Any]] = []
    joined = " ".join(str(r) for r in rejects).lower()
    if isinstance(inp.get("dq"), (int, float)) and "data quality" not in joined and "market data" not in joined:
        ok.append(f"Qualité des données suffisante ({inp['dq'] * 100:.0f} %)")
    if isinstance(inp.get("spread_pct"), (int, float)) and "spread" not in joined:
        ok.append(f"Écart achat/vente acceptable ({inp['spread_pct']:.3f} %)".replace(".", ","))
    for r in rejects:
        ko.append(reject_fr(str(r)))
    just = justification_fr(row.get("justification"), action)
    if action == "NO_TRADE" and not rejects and just["raw"] == "no strategy produced a signal":
        ko.append({"fr": "Aucun signal d'entrée n'a été produit par les stratégies.", "raw": just["raw"], "translated": True})
    missing.append("le détail des conditions propres à chaque stratégie n'est pas enregistré dans la trace d'une décision")

    risk_bits = []
    if row.get("risk_mode"):
        risk_bits.append(f"mode de risque {RISK_MODES.get(row['risk_mode'], row['risk_mode'])}")
    if row.get("adaptive_mode"):
        risk_bits.append(f"mode adaptatif « {ADAPTIVE.get(row['adaptive_mode'], (row['adaptive_mode'],))[0]} »")
    pol = (inp.get("meta") or {}).get("policy") if isinstance(inp.get("meta"), dict) else None
    if isinstance(pol, dict) and pol.get("risk_scale") is not None:
        risk_bits.append(f"taille de position × {pol['risk_scale']:g}")
    if isinstance(pol, dict) and pol.get("min_score") is not None:
        risk_bits.append(f"note minimale exigée {pol['min_score']:g}")

    final = ACTIONS.get(action, action or "—")
    parts = [just["fr"]]
    if inp.get("price") is not None and mtf:
        parts.append(f"Au moment de la décision, la tendance de fond était {bias_fr(mtf.get('macro'))} et le marché était en {regime_fr(row.get('regime'))}.")
    if ko and action == "NO_TRADE":
        parts.append("Le robot préfère attendre plutôt que d'entrer dans une position sans signal confirmé.")
    summary = " ".join(parts)
    return {"id": row.get("id"), "ts": row.get("ts"), "symbol": sym, "action": action, "final": final, "strategy": strategy_fr(row.get("strategy")) if row.get("strategy") else None,
            "title": f"{sym} — {final}", "summary": summary, "indicators": indicators, "ok": ok, "ko": ko, "risk": " · ".join(risk_bits) or "non enregistré",
            "justification": just, "invalidation": row.get("invalidation") or None, "missing": missing, "simulated": str(row.get("mode") or "") not in ("LIVE_SPOT", "LIVE_DERIVATIVES")}


# ---------------------------------------------------------------------------------------------------- what the robot is doing right now
def describe_activity(state: dict[str, Any], status: dict[str, Any], view: dict[str, Any], last_decisions: list[dict[str, Any]]) -> dict[str, Any]:
    """`state` is the dashboard's own verdict (bot_state, age_s, ...).  Every sentence is tied to a published field, listed in `basis`."""
    lines: list[str] = []
    basis: list[str] = []
    bs = state["bot_state"]
    age = state.get("age_s")
    ago = _ago(age)
    if bs == "inconnu":
        return {"headline": "Aucune information du robot n'est disponible.", "lines": ["La base de données n'existe pas ou ne contient pas encore d'état publié : le robot n'a probablement jamais démarré."], "basis": []}
    if bs == "arrete":
        lines.append(f"Le robot est arrêté : son dernier signe de vie date d'il y a {ago}. Tout ce qui suit est l'image de ce moment-là, pas la situation actuelle.")
        basis.append("runtime.heartbeat")
    ks = status.get("kill_switch")
    if ks:
        lines.append(f"L'arrêt d'urgence est activé (motif : {ks.get('reason') or 'non précisé'}). Aucune nouvelle entrée n'est possible.")
        basis.append("kill_switch")
    if status.get("entries_paused"):
        lines.append("Les nouvelles entrées sont suspendues manuellement : le robot surveille mais n'ouvre rien.")
        basis.append("control.entries_paused")
    uni = view.get("universe") or {}
    last = view.get("last_cycle") or {}
    opps = view.get("opportunities") or []
    n_acc = sum(1 for o in opps if o.get("accepted"))
    n_rej = len(opps) - n_acc
    n_pos = len((view.get("positions") or []))
    if uni.get("scanned") is not None:
        elig, scn, deep_n = uni.get("eligible"), uni.get("scanned"), len(uni.get("deep") or [])
        lines.append(f"Marchés : {elig if elig is not None else '?'} remplissent ses critères de liquidité ; {scn if scn is not None else '?'} ont été examinés lors du dernier balayage "
                     f"({'balayage terminé' if isinstance(elig, int) and isinstance(scn, int) and scn >= elig else 'balayage encore en cours ou partiel'}) ; {deep_n} sont analysés en détail à chaque cycle.")
        basis.append("runtime.view.universe")
    elif status.get("active_symbols"):
        lines.append(f"Le robot analyse {len(status['active_symbols'])} marchés.")
        basis.append("runtime.status.active_symbols")
    if last.get("signals") is not None:
        lines.append(f"Dernier cycle d'analyse : {last['signals']} signal(aux) détecté(s) par les stratégies, {n_acc} opportunité(s) retenue(s) et {n_rej} refusée(s).")
        basis.append("runtime.view.last_cycle")
    if n_pos:
        lines.append(f"{n_pos} position(s) simulée(s) ouverte(s) sont surveillées.")
        basis.append("runtime.view.positions")
    else:
        lines.append("Aucune position n'est ouverte.")
    if n_acc == 0 and not ks and not status.get("entries_paused"):
        lines.append("Aucune opportunité ne satisfait actuellement ses critères d'entrée : le robot reste en attente. C'est un comportement normal, il n'est jamais obligé de trader.")
    ad = view.get("adaptive") or {}
    if ad.get("mode"):
        nm, desc = ADAPTIVE.get(ad["mode"], (ad["mode"], ""))
        lines.append(f"Mode adaptatif actuel : {nm}. {desc}")
        basis.append("runtime.view.adaptive")
    if last_decisions:
        d = last_decisions[0]
        lines.append(f"Dernière décision enregistrée : {d['symbol']} — {ACTIONS.get(d['action'], d['action'])} ({_ago(state.get('now', 0) / 1000 - d['ts'] / 1000) if state.get('now') else '—'}).")
        basis.append("decisions")
    head = {"actif": "Le robot est actif et analyse les marchés.", "attente": "Le robot est en attente.", "erreur": "Le robot rencontre des erreurs.", "arrete": "Le robot est arrêté.",
            "urgence": "Arrêt d'urgence activé."}.get(bs, "État du robot : " + bs)
    if bs in ("actif", "attente") and n_acc == 0 and not ks:
        head = "Le robot analyse les marchés. Aucune opportunité ne satisfait ses critères : il reste en attente."
    return {"headline": head, "lines": lines, "basis": basis}


def _ago(seconds: float | None) -> str:
    if seconds is None:
        return "durée inconnue"
    s = max(0, int(seconds))
    if s < 90:
        return f"{s} s"
    if s < 5400:
        return f"{s // 60} min"
    if s < 172800:
        return f"{s // 3600} h"
    return f"{s // 86400} jours"


def ago_fr(seconds: float | None) -> str:
    return _ago(seconds)


# ---------------------------------------------------------------------------------------------------- journal lines
ALERT_PATTERNS: list[tuple[re.Pattern[str], Any]] = [
    (_R(r"^startup: (.*)$"), lambda m: f"Démarrage : {m[1]}"),
    (_R(r"^preflight failed: (.*)$"), lambda m: f"Vérifications de démarrage échouées : {m[1]}"),
    (_R(r"^account state is not certain after startup.*$"), lambda m: "L'état du compte n'est pas certain au démarrage : les nouvelles entrées restent bloquées jusqu'à la réconciliation."),
    (_R(r"^paper exchange state restored from the last run$"), lambda m: "État du portefeuille simulé restauré depuis la dernière exécution."),
    (_R(r"^closed (\S+) (\S+): ([+-][\d.]+)R \(([+-][\d.]+)\), (.*)$"),
     lambda m: f"Position clôturée : {m[1]} ({strategy_fr(m[2])}), résultat {m[3]} R soit {m[4]} € ; motif : {exit_reason_fr(m[5])['fr']}."),
    (_R(r"^KILL SWITCH ACTIVE: (.*)$"), lambda m: f"ARRÊT D'URGENCE ACTIF : {m[1]}"),
    (_R(r"^cycle failed \((\d+) in a row\): (.*)$"), lambda m: f"Un cycle d'analyse a échoué ({m[1]} de suite) : {m[2]}"),
    (_R(r"^emulated stop: (.*)$"), lambda m: f"Stop émulé : {m[1]}"),
    (_R(r"^emulated stop monitor failed.*$"), lambda m: "La surveillance des stops émulés a échoué : les stops de protection NE SONT PAS surveillés pour ce cycle."),
    (_R(r"^universe scan failed: (.*)$"), lambda m: f"L'analyse de l'univers de marchés a échoué : {m[1]}"),
    (_R(r"^news polling failed: (.*)$"), lambda m: f"La lecture des actualités a échoué : {m[1]}"),
    (_R(r"^backup failed: (.*)$"), lambda m: f"La sauvegarde a échoué : {m[1]}"),
    (_R(r"^learning job failed: (.*)$"), lambda m: f"Une tâche d'apprentissage a échoué : {m[1]}"),
    (_R(r"^operator (\S+) reset the risk HALT.*$"), lambda m: f"L'opérateur {m[1]} a levé l'arrêt de sécurité du risque."),
]


def alert_fr(text: str) -> dict[str, Any]:
    for rx, fn in ALERT_PATTERNS:
        m = rx.match(text)
        if m:
            return {"fr": fn(m), "raw": text, "translated": True}
    return {"fr": text, "raw": text, "translated": False}
