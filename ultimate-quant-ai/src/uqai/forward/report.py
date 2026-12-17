"""Monthly reviews and the final independent evaluation.  Pure reading of the journal: nothing here can change the strategy, the spec or the account."""
from __future__ import annotations

import json
import sqlite3
import time
from typing import Any

import numpy as np
import pandas as pd

from ..backtest import horizon as hz

MONTH_S = 30 * 86400


def _daily(db: sqlite3.Connection, t0: int, t1: int, capital: float) -> pd.DataFrame:
    """One row per UTC day: strategy equity, exposure, equal-weight benchmark index (last bar of each day)."""
    eq = pd.read_sql_query("SELECT bar_open, equity, exposure FROM equity WHERE bar_open>=? AND bar_open<? ORDER BY bar_open", db, params=(t0 - 14400, t1))
    if eq.empty:
        return pd.DataFrame()
    eq["day"] = pd.to_datetime(eq["bar_open"], unit="s", utc=True).dt.floor("D")
    d = eq.groupby("day").agg(equity=("equity", "last"), exposure=("exposure", "mean"))
    px = pd.read_sql_query("SELECT bar_open, sym, close FROM prices WHERE bar_open>=? AND bar_open<?", db, params=(t0 - 14400, t1))
    if not px.empty:
        px["day"] = pd.to_datetime(px["bar_open"], unit="s", utc=True).dt.floor("D")
        last = px.sort_values("bar_open").groupby(["day", "sym"]).close.last().unstack("sym")
        ret = last.pct_change(fill_method=None).mean(axis=1)                       # equal weight over the symbols priced on both days
        d["bench_ret"] = ret.reindex(d.index)
    else:
        d["bench_ret"] = np.nan
    d["strat_ret"] = d["equity"].pct_change()
    d.iloc[0, d.columns.get_loc("strat_ret")] = d["equity"].iloc[0] / capital - 1
    d["bench_ret"] = d["bench_ret"].fillna(0.0)
    return d


def _block_p(x: np.ndarray, b: int = 3000, seed: int = 1) -> tuple[float, float]:
    sd = x.std()
    if len(x) < 20 or sd == 0:
        return float("nan"), float("nan")
    cnt = hz.boot_counts(len(x), b, 10, np.random.default_rng(seed))
    bm = (cnt @ x) / len(x)
    return float(x.mean() / sd * np.sqrt(len(x))), float(((bm - x.mean()) >= x.mean()).mean())


def metrics(db: sqlite3.Connection, t0: int, t1: int) -> dict[str, Any]:
    meta = dict(db.execute("SELECT k, v FROM meta").fetchall())
    capital = float(json.loads(meta["spec_json"])["capital_eur"])
    d = _daily(db, t0, t1, capital)
    tr = pd.read_sql_query("SELECT * FROM trades WHERE status='closed' AND exit_ts>=? AND exit_ts<?", db, params=(t0, t1))
    op = db.execute("SELECT COUNT(*) c FROM trades WHERE status='open'").fetchone()["c"]
    out: dict[str, Any] = {"days": int(len(d)), "closed_trades": int(len(tr)), "open_positions": int(op)}
    if len(d):
        r = d["strat_ret"].to_numpy(float)
        b = d["bench_ret"].to_numpy(float)
        avg_exp = float(d["exposure"].mean())
        matched = avg_exp * b
        alpha = r - matched
        t_a, p_a = _block_p(alpha)
        out.update({"strategy": hz.perf(r), "benchmark_full": hz.perf(b), "benchmark_matched": hz.perf(matched), "avg_exposure": avg_exp, "max_exposure": float(d["exposure"].max()),
                    "alpha_bp_per_day": float(alpha.mean() * 1e4), "alpha_t": t_a, "alpha_p_block_bootstrap": p_a, "end_equity": float(d["equity"].iloc[-1])})
    if len(tr):
        pnl, ret = tr["pnl_net"].to_numpy(float), tr["ret_net"].to_numpy(float)
        w, l = pnl[pnl > 0].sum(), -pnl[pnl < 0].sum()
        out["trades"] = {"n": int(len(tr)), "net_pnl_eur": float(pnl.sum()), "expectancy_pct": float(ret.mean() * 100), "median_pct": float(np.median(ret) * 100), "win_rate": float((pnl > 0).mean()),
                         "profit_factor": float(w / l) if l > 0 else float("inf"), "fees_eur": float((tr["entry_fee"] + tr["exit_fee"]).sum()),
                         "avg_entry_slippage_pct": float(tr["entry_slip"].mean() * 100), "avg_exit_slippage_pct": float(tr["exit_slip"].mean() * 100),
                         "avg_entry_spread_pct": float(tr["entry_spread"].mean() * 100), "avg_hold_bars": float(tr["hold_bars"].mean())}
        if len(tr) >= 10:
            rng = np.random.default_rng(3)
            bs = np.array([rng.choice(ret, len(ret)).mean() for _ in range(5000)]) * 100
            out["trades"]["expectancy_ci95_pct"] = [float(np.quantile(bs, .025)), float(np.quantile(bs, .975))]
    q = db.execute("SELECT kind, COUNT(*) c FROM quality WHERE ts>=? AND ts<? GROUP BY kind", (t0, t1)).fetchall()
    e = db.execute("SELECT kind, COUNT(*) c FROM errors WHERE ts>=? AND ts<? GROUP BY kind", (t0, t1)).fetchall()
    s = db.execute("SELECT decision, reason, COUNT(*) c FROM signals WHERE bar_open>=? AND bar_open<? GROUP BY decision, reason", (t0 - 14400, t1)).fetchall()
    st = db.execute("SELECT status, COUNT(*) c FROM steps WHERE ran_at>=? AND ran_at<? GROUP BY status", (t0, t1)).fetchall()
    rg = db.execute("SELECT label, COUNT(*) c, SUM(changed) ch FROM regimes WHERE day>=? AND day<? GROUP BY label", (time.strftime("%Y-%m-%d", time.gmtime(t0)), time.strftime("%Y-%m-%d", time.gmtime(t1)))).fetchall()
    out.update({"data_quality": {r["kind"]: r["c"] for r in q}, "execution_errors": {r["kind"]: r["c"] for r in e}, "signals": {f"{r['decision']}: {r['reason']}": r["c"] for r in s},
                "steps": {r["status"]: r["c"] for r in st}, "regime_days": {r["label"]: r["c"] for r in rg}, "regime_changes": int(sum(r["ch"] or 0 for r in rg))})
    return out


def _fmt(m: dict[str, Any]) -> list[str]:
    L: list[str] = []
    if "strategy" in m:
        s, bf, bm = m["strategy"], m["benchmark_full"], m["benchmark_matched"]
        L += ["| | Rendement net | Perte maximale | Sharpe (jours) |", "|---|---|---|---|",
              f"| **Stratégie** (300 €, exposition moyenne {m['avg_exposure']:.1%}, max {m['max_exposure']:.1%}) | {s['net_return_pct']:+.2f} % | {s['max_dd_pct']:.2f} % | {s['sharpe']:.2f} |",
              f"| Benchmark : univers équipondéré, 100 % investi | {bf['net_return_pct']:+.2f} % | {bf['max_dd_pct']:.2f} % | {bf['sharpe']:.2f} |",
              f"| Benchmark apparié : même indice à la même exposition moyenne | {bm['net_return_pct']:+.2f} % | {bm['max_dd_pct']:.2f} % | {bm['sharpe']:.2f} |", "",
              f"Alpha net (stratégie − benchmark apparié) : **{m['alpha_bp_per_day']:+.2f} pb/jour** sur {m['days']} jours ; t = {m['alpha_t']:.2f}, p (bootstrap par blocs) = {m['alpha_p_block_bootstrap']:.3f}." if not np.isnan(m["alpha_t"]) else
              f"Alpha net : {m['alpha_bp_per_day']:+.2f} pb/jour sur {m['days']} jours (trop peu de jours pour un test).", ""]
    if "trades" in m:
        t = m["trades"]
        ci = f" (IC 95 % {t['expectancy_ci95_pct'][0]:+.2f} à {t['expectancy_ci95_pct'][1]:+.2f} %)" if "expectancy_ci95_pct" in t else ""
        L += [f"* Transactions clôturées : **{t['n']}** ; PnL net **{t['net_pnl_eur']:+.2f} €** ; espérance nette **{t['expectancy_pct']:+.2f} %** par transaction{ci} ; médiane {t['median_pct']:+.2f} %.",
              f"* Taux de gain {t['win_rate']:.0%} ; profit factor {t['profit_factor']:.2f} ; frais {t['fees_eur']:.2f} € ; slippage moyen entrée {t['avg_entry_slippage_pct']:.3f} % / sortie {t['avg_exit_slippage_pct']:.3f} % ; spread moyen à l'entrée {t['avg_entry_spread_pct']:.3f} %.", ""]
    else:
        L += ["* Aucune transaction clôturée sur cette période.", ""]
    L += [f"* Positions ouvertes : {m['open_positions']}.", f"* Signaux : {json.dumps(m['signals'], ensure_ascii=False)}", f"* Pas exécutés : {json.dumps(m['steps'])} ; qualité des données : {json.dumps(m['data_quality'])} ; erreurs d'exécution simulée : {json.dumps(m['execution_errors'])}",
          f"* Régime de marché (jours) : {json.dumps(m['regime_days'])} ; changements : {m['regime_changes']}."]
    return L


def monthly(db: sqlite3.Connection, k: int) -> tuple[str, dict[str, Any]]:
    t = int(dict(db.execute("SELECT k, v FROM meta").fetchall())["started_at"])
    t0, t1 = t + (k - 1) * MONTH_S, t + k * MONTH_S
    m = metrics(db, t0, min(t1, int(time.time()) + 1))
    head = [f"# Bilan du mois {k} (jours {30 * (k - 1) + 1} à {30 * k})", "", "> Paper trading figé, aucun ordre réel. Aucun paramètre n'a été modifié ; ce bilan ne change rien à la stratégie.", ""]
    return "\n".join(head + _fmt(m)) + "\n", m


def final(db: sqlite3.Connection, now: float | None = None, force: bool = False) -> tuple[str, dict[str, Any]]:
    meta = dict(db.execute("SELECT k, v FROM meta").fetchall())
    spec = json.loads(meta["spec_json"])
    t0, ends = int(meta["started_at"]), int(meta["ends_at"])
    now = int(now if now is not None else time.time())
    complete = now >= ends
    if not complete and not force:
        raise RuntimeError(f"the 6 months end on {time.strftime('%Y-%m-%d', time.gmtime(ends))}; use --force for a PROVISIONAL reading")
    m = metrics(db, t0, min(now, ends) + 1)
    months = []
    for k in range(1, 8):
        a, b = t0 + (k - 1) * MONTH_S, t0 + k * MONTH_S
        if a >= min(now, ends):
            break
        mm = metrics(db, a, b)
        if "strategy" in mm:
            months.append({"month": k, "strategy": mm["strategy"]["net_return_pct"], "matched": mm["benchmark_matched"]["net_return_pct"], "alpha_bp": mm["alpha_bp_per_day"]})
    t = m.get("trades")
    conds = {"net_profit_positive": bool(m.get("strategy") and m["strategy"]["net_return_pct"] > 0), "alpha_vs_matched_positive": bool(m.get("alpha_bp_per_day", -1) > 0),
             "profit_factor_at_least_1_2": bool(t and t["profit_factor"] >= 1.2), "at_least_30_closed_trades": bool(t and t["n"] >= 30)}
    passed = all(conds.values())
    p = m.get("alpha_p_block_bootstrap", float("nan"))
    if not passed:
        verdict = "ABANDONNER"
    elif p == p and p < 0.05:
        verdict = "DÉMONTRÉ (à confirmer sur une autre période avant tout argent réel)"
    else:
        verdict = "NON CONCLUANT (ne pas trader en réel)"
    if not complete:
        verdict = "PROVISOIRE — " + verdict
    L = ["# Évaluation indépendante du paper trading figé", "", f"> Spécification `{spec['id']}` (empreinte `{meta['spec_digest'][:16]}…`), du {time.strftime('%Y-%m-%d', time.gmtime(t0))} au {time.strftime('%Y-%m-%d', time.gmtime(min(now, ends)))}."
         " Simulation sur carnets réels Kraken ; aucun ordre réel, aucune clé.", "", f"## Verdict : **{verdict}**", "", "Règle fixée avant le test :", f"> {spec['decision_rule']}", "",
         "| Critère | Atteint |", "|---|---|"] + [f"| {k} | {'oui' if v else 'non'} |" for k, v in conds.items()] + ["", "## Résultats", ""] + _fmt(m)
    if months:
        L += ["", "## Stabilité mensuelle", "", "| Mois | Stratégie | Benchmark apparié | Alpha (pb/j) |", "|---|---|---|---|"] + [f"| {x['month']} | {x['strategy']:+.2f} % | {x['matched']:+.2f} % | {x['alpha_bp']:+.2f} |" for x in months]
        pos = sum(1 for x in months if x["alpha_bp"] > 0)
        L += ["", f"Mois avec alpha positif : {pos} sur {len(months)}."]
    L += ["", "## Lecture honnête", "", "* La puissance statistique de six mois est faible : si l'effet historique est réel (t ≈ 0,04 par racine carrée de jour), on attend t ≈ 0,5 ; un résultat non concluant est le plus probable même si l'idée est bonne.",
          "* Un résultat positif sur peu de transactions n'est pas une preuve ; un résultat négatif n'est pas non plus une preuve définitive, mais la règle ci-dessus s'applique sans modification des paramètres.",
          "* Le benchmark apparié neutralise le fait d'être investi à ~15–25 % dans un marché qui monte ou baisse ; seul l'alpha mesure le timing de la stratégie."]
    return "\n".join(L) + "\n", {**m, "conditions": conds, "verdict": verdict, "months": months, "complete": complete}
