"""`uqai forward ...`: the 6-month frozen paper test of the breakout hypothesis.  Simulation only; the commands cannot place an order."""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path
from typing import Any

from ..config import Config
from ..forward.engine import ForwardTest, SpecChanged
from ..forward.kraken_public import KrakenPublic
from ..forward.report import final, monthly
from ..forward.spec import load_spec


class CliError(Exception):
    pass


def _open(args: argparse.Namespace) -> ForwardTest:
    d = Path(args.dir)
    return ForwardTest(d / "forward.db", load_spec(args.spec), KrakenPublic())


def _save_monthly(ft: ForwardTest, d: Path, k: int) -> Path:
    text, m = monthly(ft.db, k)
    out = d / "reports"
    out.mkdir(parents=True, exist_ok=True)
    (out / f"month-{k:02d}.md").write_text(text, encoding="utf-8")
    (out / f"month-{k:02d}.json").write_text(json.dumps(m, indent=1, default=str), encoding="utf-8")
    return out / f"month-{k:02d}.md"


def cmd_forward(args: argparse.Namespace, cfg: Config) -> int:
    ft = _open(args)
    d = Path(args.dir)
    try:
        if args.action == "init":
            r = ft.init()
            print(f"test avant demarre : {r['universe']} paires, fin le {time.strftime('%Y-%m-%d', time.gmtime(r['ends_at']))}, empreinte {ft.spec.digest[:16]}")
            if r["excluded"]:
                print("exclues :", r["excluded"])
            return 0
        if not ft.started:
            raise CliError("test non initialise : lancez `uqai forward init`")
        if args.action == "step":
            r = ft.step()
            print(f"{r.status} bar={time.strftime('%Y-%m-%d %H:%M', time.gmtime(r.bar_open))}Z signaux={r.signals} entrees={r.entries} sorties={r.exits} {' '.join(r.notes)}")
            return 0
        if args.action == "run":
            return _run(ft, d)
        if args.action == "status":
            return _status(ft)
        if args.action == "report":
            t0 = int(ft._get("started_at"))
            k = args.month or max(1, int((time.time() - t0) // (30 * 86400)) + (1 if args.month is None and (time.time() - t0) % (30 * 86400) else 0))
            p = _save_monthly(ft, d, k)
            print(p.read_text(encoding="utf-8"))
            return 0
        if args.action == "final":
            text, m = final(ft.db, force=args.force)
            out = d / "reports"
            out.mkdir(parents=True, exist_ok=True)
            name = "final-provisional" if not m["complete"] else "final"
            (out / f"{name}.md").write_text(text, encoding="utf-8")
            (out / f"{name}.json").write_text(json.dumps(m, indent=1, default=str), encoding="utf-8")
            print(text)
            return 0
    except SpecChanged as e:
        print(f"ARRET : {e}")
        return 3
    except RuntimeError as e:
        raise CliError(str(e)) from e
    finally:
        ft.market.close()                                                                         # type: ignore[attr-defined]
    raise CliError(f"unknown forward action {args.action!r}")


def _status(ft: ForwardTest) -> int:
    g = lambda q, *a: ft.db.execute(q, a).fetchone()                                              # noqa: E731
    t0, ends = int(ft._get("started_at")), int(ft._get("ends_at"))
    eq = g("SELECT * FROM equity ORDER BY bar_open DESC LIMIT 1")
    print(f"depart {time.strftime('%Y-%m-%d', time.gmtime(t0))} fin {time.strftime('%Y-%m-%d', time.gmtime(ends))} jour {(time.time() - t0) / 86400:.0f}/{(ends - t0) / 86400:.0f} ; empreinte {ft._get('spec_digest')[:16]}")
    n_steps = g("SELECT COUNT(*) c FROM steps")["c"]
    n_open = g("SELECT COUNT(*) c FROM trades WHERE status='open'")["c"]
    n_closed = g("SELECT COUNT(*) c FROM trades WHERE status='closed'")["c"]
    print(f"pas executes {n_steps} ; transactions ouvertes {n_open} ; cloturees {n_closed}")
    if eq:
        print(f"equity {eq['equity']:.2f} EUR ; exposition {eq['exposure']:.1%} ; drawdown {eq['drawdown']:.2%}")
    return 0


def _run(ft: ForwardTest, d: Path) -> int:
    """Wake up shortly after every 4h bar closes and take one step; write the monthly review when a month ends.  Ctrl-C or SIGTERM stops it; the journal keeps everything."""
    bs = ft.spec.bar_s
    done_months = {int(p.stem.split("-")[1]) for p in (d / "reports").glob("month-*.md")} if (d / "reports").exists() else set()
    print("test avant en cours (aucun ordre reel, aucune cle). Ctrl-C pour arreter.", flush=True)
    while True:
        now = time.time()
        try:
            r = ft.step(now)
            print(time.strftime("%Y-%m-%d %H:%M", time.gmtime(now)), r.status, f"signaux={r.signals} entrees={r.entries} sorties={r.exits}", flush=True)
            ft._set("heartbeat", str(int(now)))
            ft.db.commit()
            k = int((now - int(ft._get("started_at"))) // (30 * 86400))
            for m in range(1, k + 1):
                if m not in done_months and m <= 6:
                    print("bilan mensuel :", _save_monthly(ft, d, m), flush=True)
                    done_months.add(m)
            if r.status == "finished":
                print("les 6 mois sont termines : `uqai forward final`", flush=True)
                return 0
        except SpecChanged as e:
            print(f"ARRET : {e}", flush=True)
            return 3
        except Exception as e:                                                                   # noqa: BLE001 - never die silently, record and retry at the next bar
            ft._error(int(now), None, None, "step_exception", repr(e))
            ft.db.commit()
            print("erreur du pas :", e, flush=True)
        nxt = (int(time.time()) // bs + 1) * bs + 90
        time.sleep(max(30, nxt - time.time()))


def add_parser(sub: Any) -> None:
    s = sub.add_parser("forward", help="paper trading fige de 6 mois (breakout, simulation sur carnets reels Kraken, aucun ordre reel)")
    s.add_argument("--dir", default="var/forward", help="dossier du journal (base SQLite, bilans)")
    s.add_argument("--spec", default=None, help="fichier de specification fige (par defaut celui du depot)")
    fs = s.add_subparsers(dest="action", required=True)
    fs.add_parser("init", help="demarrer l'horloge des 6 mois (une seule fois ; fige specification et paires)")
    fs.add_parser("step", help="un pas apres la cloture d'une bougie 4 h (idempotent)")
    fs.add_parser("run", help="boucle continue (service) : un pas par bougie, bilan mensuel automatique")
    fs.add_parser("status", help="etat du test")
    r = fs.add_parser("report", help="bilan mensuel")
    r.add_argument("--month", type=int)
    f = fs.add_parser("final", help="evaluation independante de fin de periode")
    f.add_argument("--force", action="store_true", help="lecture PROVISOIRE avant la fin des 6 mois")
    s.set_defaults(fn=cmd_forward)
