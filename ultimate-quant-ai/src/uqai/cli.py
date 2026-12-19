"""`uqai` command line: install, configure, connect, research, run, watch, stop, back up.

Design rules
* Secrets are NEVER accepted as command-line arguments (they would land in shell history and `ps`): they are read from a hidden prompt or, for
  unattended servers, from the UQAI_VAULT_PASSPHRASE environment variable.
* Nothing here can arm real trading by itself: `live request` prints a phrase, and a human must type it back with `live confirm`.
* The bot and the supervision API are two separate processes sharing the data directory (`run` and `serve`).
"""
from __future__ import annotations

import argparse
import asyncio
import dataclasses
import getpass
import json
import logging
import os
import re
import shutil
import sys
import time
from pathlib import Path
from typing import Any

from .config import Config, ConfigError, load_config
from .ops.factory import KRAKEN_KEY, KRAKEN_SECRET, StartupRefused, _spot_instruments, build_runtime, open_state, paths, public_adapter
from .ops.lock import AlreadyRunning, ProcessLock
from .ops.runtime import jsonable
from .ops.templates import EXAMPLE_EVENTS, render_default_toml
from .risk.killswitch import POLICIES
from .security import LiveAuthorization, Vault, VaultError, ApiAuth
from .types import Mode

NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$")
SYMBOL_RE = re.compile(r"^[A-Z0-9]{2,10}/[A-Z]{2,5}$")
DEFAULT_CONFIG = "config/uqai.toml"
MIN_DAYS = 14
RUN_MODES = {"paper": Mode.PAPER, "research": Mode.RESEARCH, "live-spot": Mode.LIVE_SPOT}


class CliError(Exception):
    """A problem the user can fix; printed without a traceback."""


def out(msg: str = "") -> None:
    print(msg, flush=True)


def now_ms() -> int:
    return int(time.time() * 1000)


# ------------------------------------------------------------------------------------------------------ helpers
def load(args: argparse.Namespace) -> Config:
    path = args.config or os.environ.get("UQAI_CONFIG") or (DEFAULT_CONFIG if Path(DEFAULT_CONFIG).exists() else None)
    try:
        return load_config(path)
    except (OSError, ConfigError, ValueError) as e:
        raise CliError(f"configuration problem: {e}") from e


def passphrase(confirm: bool = False) -> str:
    env = os.environ.get("UQAI_VAULT_PASSPHRASE")
    if env:
        return env
    if not sys.stdin.isatty():
        raise CliError("no terminal to ask the vault passphrase: run interactively or set UQAI_VAULT_PASSPHRASE in the process environment")
    p = getpass.getpass("Passphrase du coffre (cachee) : ")
    if confirm and getpass.getpass("Confirmez la passphrase : ") != p:
        raise CliError("the two passphrases differ")
    return p


def check_symbols(symbols: list[str] | None) -> list[str] | None:
    for s in symbols or []:
        if not SYMBOL_RE.match(s):
            raise CliError(f"invalid symbol {s!r} (expected like BTC/EUR)")
    return symbols or None


def atomic_json(path: Path, doc: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(jsonable(doc), indent=1, default=str), encoding="utf-8")
    os.replace(tmp, path)


# ------------------------------------------------------------------------------------------------------ setup commands
def cmd_init(args: argparse.Namespace, cfg: Config) -> int:
    root = Path(args.dir)
    made = []
    for rel, content in (("config/uqai.toml", render_default_toml()), ("config/events.json", EXAMPLE_EVENTS)):
        p = root / rel
        if p.exists() and not args.force:
            out(f"  deja present, conserve : {p}")
            continue
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content, encoding="utf-8")
        made.append(p)
    out("Fichiers ecrits : " + (", ".join(str(m) for m in made) if made else "aucun (tout existait)"))
    out("Etape suivante : uqai check   (puis  uqai run --mode paper)")
    return 0


def cmd_keys(args: argparse.Namespace, cfg: Config) -> int:
    p = paths(cfg)
    vault = Vault(p.vault)
    try:
        if args.action == "init":
            vault.init(passphrase(confirm=True))
            out(f"Coffre cree : {p.vault}  (chiffre ; ne le versionnez jamais)")
            return 0
        if not vault.exists:
            raise CliError("no vault yet: run `uqai keys init` first")
        vault.unlock(passphrase())
        if args.action == "set-kraken":
            out("Creez la cle chez Kraken avec UNIQUEMENT : consulter les fonds + creer/modifier des ordres.")
            out("Ne cochez JAMAIS retrait ni transfert ; ajoutez une restriction d'IP si possible.")
            key = getpass.getpass("API key (cachee) : ").strip()
            secret = getpass.getpass("API secret (cache) : ").strip()
            if not key or not secret:
                raise CliError("empty key or secret")
            vault.set(KRAKEN_KEY, key)
            vault.set(KRAKEN_SECRET, secret)
            out("Cle enregistree dans le coffre. Verifiez ses droits : uqai check --private")
        elif args.action == "list":
            out("Entrees du coffre (les valeurs ne sont jamais affichees) : " + (", ".join(vault.names()) or "aucune"))
        elif args.action == "delete":
            vault.delete(args.name)
            out(f"{args.name} supprime du coffre.")
    except VaultError as e:
        raise CliError(str(e)) from e
    return 0


def cmd_token(args: argparse.Namespace, cfg: Config) -> int:
    p = paths(cfg)
    p.root.mkdir(parents=True, exist_ok=True)
    tok = ApiAuth(p.token).create_token()
    out("Jeton de l'interface (affiche UNE SEULE FOIS, seul son hash est conserve) :")
    out(tok)
    out("Creez-en un nouveau a tout moment pour revoquer l'ancien.")
    return 0


# ------------------------------------------------------------------------------------------------------ verification
async def _check(cfg: Config, private: bool) -> int:
    problems = 0
    out(f"Configuration : {cfg.source}  | empreinte des limites de risque : {cfg.risk.fingerprint()}")
    out(f"Exchange de trading : {cfg.runtime.exchange}  | capital paper : {cfg.runtime.starting_equity_paper:g}")
    ad = public_adapter(cfg.runtime.exchange)
    try:
        insts = await ad.instruments()
        spot = _spot_instruments(insts, cfg)
        out(f"OK  donnees publiques : {len(insts)} instruments, {len(spot)} spot en {'/'.join(cfg.universe.quote_currencies)}")
        for s in cfg.universe.watchlist:
            i = spot.get(s)
            if i is None:
                out(f"!!  {s} : indisponible chez {cfg.runtime.exchange}")
                continue
            t = (await ad.tickers([s])).get(s)
            out(f"OK  {s} : bid {t.bid if t else '?'} ask {t.ask if t else '?'} | min {i.min_qty:g} / tick {i.tick_size:g} | frais maker {i.maker_fee:.2%} taker {i.taker_fee:.2%}")
    except Exception as e:                                                       # noqa: BLE001 - report, do not crash a diagnostic
        problems += 1
        out(f"KO  donnees publiques : {type(e).__name__}: {e}")
    finally:
        await ad.aclose()
    p = paths(cfg)
    out(f"{'OK ' if p.vault.exists() else '-- '} coffre de cles : {'present' if p.vault.exists() else 'absent (inutile en paper)'}")
    out(f"-- trading reel spot : {'ACTIVE dans la config' if cfg.live.spot_enabled else 'desactive (config live.spot_enabled=false)'}")
    if private:
        if cfg.runtime.exchange != "kraken":
            raise CliError("private checks are only implemented for kraken")
        from .exchanges.kraken import KrakenAdapter
        vault = Vault(p.vault)
        if not vault.exists:
            raise CliError("no vault: run `uqai keys init` and `uqai keys set-kraken`")
        vault.unlock(passphrase())
        k = KrakenAdapter(vault.get(KRAKEN_KEY), vault.get(KRAKEN_SECRET))
        try:
            rep = await k.check_permissions()
            out(f"{'OK ' if rep.ok_read else 'KO '} lecture des soldes : {rep.ok_read}")
            out(f"{'OK ' if rep.can_trade else 'KO '} droit de trading : {rep.can_trade}")
            out(f"{'OK ' if rep.can_withdraw is False else 'KO '} AUCUN droit de retrait : {rep.can_withdraw is False} (valeur mesuree : {rep.can_withdraw})")
            for d in rep.details:
                out(f"    {d}")
            out("=> cle utilisable en reel : " + ("OUI" if rep.live_safe else "NON - le reel restera refuse"))
            problems += 0 if rep.live_safe else 1
        finally:
            await k.aclose()
    return 1 if problems else 0


def cmd_check(args: argparse.Namespace, cfg: Config) -> int:
    return asyncio.run(_check(cfg, args.private))


# ------------------------------------------------------------------------------------------------------ research
async def _history(cfg: Config, venue: str, symbols: list[str], days: float, store) -> tuple[dict[str, dict[str, Any]], dict[str, Any]]:
    from .data.history import build_timeframes, download_5m
    ad = public_adapter(venue)
    candles: dict[str, dict[str, Any]] = {}
    reports: dict[str, Any] = {}
    try:
        for s in symbols:
            df, rep = await download_5m(ad, s, days, store)
            reports[s] = dataclasses.asdict(rep)
            if not rep.usable:
                raise CliError(f"{s}: history from {venue} is not usable ({'; '.join(rep.problems)})")
            candles[s] = build_timeframes(df)
            out(f"  {s}: {rep.rows} bougies 5m ({rep.missing_bars} manquantes) depuis {venue}")
    finally:
        await ad.aclose()
    return candles, reports


async def _research_inputs(cfg: Config, args: argparse.Namespace):
    symbols = check_symbols(getattr(args, "symbols", None)) or [s for s in cfg.universe.watchlist if s in ("BTC/EUR", "ETH/EUR")] or ["BTC/EUR"]
    trading = public_adapter(cfg.runtime.exchange)
    try:
        spot = _spot_instruments(await trading.instruments(), cfg)
    finally:
        await trading.aclose()
    missing = [s for s in symbols if s not in spot]
    if missing:
        raise CliError(f"not tradable on {cfg.runtime.exchange}: {missing}")
    insts = {s: dataclasses.replace(spot[s], maker_fee=args.maker_fee, taker_fee=args.taker_fee) for s in symbols}
    from .data.db import Database
    paths(cfg).root.mkdir(parents=True, exist_ok=True)
    hist = Database(paths(cfg).root / "history.db")
    try:
        candles, reports = await _history(cfg, args.venue, symbols, args.days, hist)
    finally:
        hist.close()
    return insts, candles, reports


def _caveats(args: argparse.Namespace, cfg: Config) -> list[str]:
    return [f"prices come from {args.venue}, trading rules from {cfg.runtime.exchange}: a close approximation of the real venue, not the same market",
            f"fees assumed: maker {args.maker_fee:.3%} / taker {args.taker_fee:.3%} (your real tier may differ)"]


def cmd_backtest(args: argparse.Namespace, cfg: Config) -> int:
    from .backtest.engine import BacktestConfig, Backtester
    from .backtest.montecarlo import monte_carlo
    if not NAME_RE.match(args.name):
        raise CliError("invalid --name (letters, digits, . _ - only)")
    symbols = check_symbols(args.symbols)
    if args.days < MIN_DAYS:
        raise CliError(f"--days must be at least {MIN_DAYS}: the indicators need ~9 days of 1h candles before the first decision")
    job_path = paths(cfg).root / "backtests" / f"{args.name}.json"
    params = {"days": args.days, "maker_fee": args.maker_fee, "taker_fee": args.taker_fee, "symbols": symbols, "venue": args.venue}
    job: dict[str, Any] = {"name": args.name, "status": "running", "started": now_ms(), "finished": None, "pid": os.getpid(), "params": params, "result": None, "error": None}
    atomic_json(job_path, job)
    try:
        args.symbols = symbols
        insts, candles, reports = asyncio.run(_research_inputs(cfg, args))
        out("Simulation en cours (plusieurs minutes pour 180 jours)...")
        res = Backtester(cfg, insts, BacktestConfig(label=args.name)).run(candles)
        r = res.r_multiples()
        result: dict[str, Any] = {"metrics": res.metrics, "caveats": res.caveats + _caveats(args, cfg), "rejects": list(res.reject_reasons.items())[:15],
                                  "n_decisions": res.n_decisions, "n_signals": res.n_signals, "violations": res.violations, "span": res.span, "history": reports}
        if len(r) >= 5:
            mc = monte_carlo(r, n_sims=3000, risk_pct=cfg.risk.risk_per_trade_pct, start_equity=cfg.runtime.starting_equity_paper)
            result["monte_carlo"] = dataclasses.asdict(mc)
        else:
            result["monte_carlo"] = None
            result["caveats"].append(f"only {len(r)} trade(s): too few for any statistical conclusion (Monte Carlo skipped)")
        job.update(status="done", result=result)
    except Exception as e:                                                       # noqa: BLE001 - the job file must always end in done/failed
        job.update(status="failed", error=f"{type(e).__name__}: {e}")
        out(f"ECHEC : {job['error']}")
    job["finished"] = now_ms()
    atomic_json(job_path, job)
    if job["status"] == "done":
        m = job["result"]["metrics"]
        out(f"Termine : {m.get('trades')} trade(s), net {m.get('net_pnl')}, frais {m.get('fees')}, drawdown max {m.get('max_drawdown_pct')} %")
        out(f"Resultat complet : {job_path}   (ne garantit rien : en echantillon, prix d'un autre exchange)")
    return 0 if job["status"] == "done" else 1


def cmd_walkforward(args: argparse.Namespace, cfg: Config) -> int:
    from .backtest.engine import BacktestConfig
    from .backtest.walkforward import walk_forward
    args.symbols = check_symbols(args.symbols)
    insts, candles, _ = asyncio.run(_research_inputs(cfg, args))
    wf = walk_forward(cfg, insts, candles, BacktestConfig(label="walk-forward"), n_windows=args.windows)
    out(f"Fenetres positives : {wf.positive_windows}/{wf.traded_windows} avec trades | trades hors-echantillon : {len(wf.oos_trades)}")
    out(f"Pool : {json.dumps(jsonable(wf.pooled), default=str)}")
    for w in wf.windows:
        out(f"  fenetre {w.idx}: {w.trades} trades, net {w.net_pnl:.2f}, expectancy {w.expectancy_r}, dd {w.max_drawdown_pct:.2f} %")
    for c in wf.caveats + _caveats(args, cfg):
        out(f"  ! {c}")
    return 0


def cmd_stress(args: argparse.Namespace, cfg: Config) -> int:
    from .backtest.engine import BacktestConfig
    from .backtest.stress import run_stress
    args.symbols = check_symbols(args.symbols)
    insts, candles, _ = asyncio.run(_research_inputs(cfg, args))
    rep = run_stress(cfg, insts, candles, BacktestConfig(label="stress"))
    for row in rep.rows:
        out(f"  {row.name:<28} trades {row.trades:>3}  net {row.net_pnl:>8.2f}  dd {row.max_drawdown_pct:>6.2f} %  violations {len(row.violations)}  {row.note}")
    out("RESULTAT : " + ("TOUS LES STRESS-TESTS PASSES" if rep.passed else "ECHEC : " + "; ".join(rep.breaches)))
    return 0 if rep.passed else 1


# ------------------------------------------------------------------------------------------------------ operation
def cmd_run(args: argparse.Namespace, cfg: Config) -> int:
    mode = RUN_MODES[args.mode]
    p = paths(cfg)
    if mode.is_live:
        out("MODE REEL : de l'argent reel peut etre engage si (et seulement si) le trading reel a ete autorise par vous (uqai live ...).")
    try:
        with ProcessLock(p.root / "bot.lock"):
            async def go() -> None:
                pw = passphrase() if mode.is_live else None
                rt = await build_runtime(cfg, mode, passphrase=pw, symbols=check_symbols(args.symbols), scan=not args.no_scan)
                out(f"Demarrage en mode {mode.value}. Ctrl+C ou SIGTERM = arret propre (les stops de protection restent chez l'exchange).")
                await rt.run()
            asyncio.run(go())
    except AlreadyRunning as e:
        raise CliError(str(e)) from e
    except StartupRefused as e:
        raise CliError(f"demarrage refuse : {e}") from e
    except RuntimeError as e:
        raise CliError(str(e)) from e
    return 0


def cmd_serve(args: argparse.Namespace, cfg: Config) -> int:
    import uvicorn
    from .api.app import create_app
    host, port = args.host or cfg.runtime.api_host, args.port or cfg.runtime.api_port
    if host not in ("127.0.0.1", "localhost", "::1") and not args.allow_remote:
        raise CliError("refusing to expose the API beyond localhost without --allow-remote; prefer an SSH tunnel or a TLS reverse proxy")
    p = paths(cfg)
    if not p.token.exists():
        raise CliError("no API token yet: run `uqai token` first")
    cfg_path = args.config or os.environ.get("UQAI_CONFIG") or (DEFAULT_CONFIG if Path(DEFAULT_CONFIG).exists() else None)
    out(f"Interface sur http://{host}:{port}  (jeton requis ; ce processus ne detient aucune cle d'exchange)")
    uvicorn.run(create_app(cfg, cfg_path=cfg_path), host=host, port=port, log_level="warning")
    return 0


def cmd_dashboard(args: argparse.Namespace, cfg: Config) -> int:
    """Tableau de bord personnel, EN LECTURE SEULE (processus separe du bot et de `uqai serve`).

    Il n'importe ni le moteur d'execution, ni les connecteurs d'exchange, ni le coffre de cles."""
    import uvicorn
    from .api.dashboard import DEFAULT_PORT, create_dashboard_app
    host, port = args.host or "127.0.0.1", args.port or DEFAULT_PORT
    loopback = host in ("127.0.0.1", "localhost", "::1")
    if not loopback and not args.allow_remote:
        raise CliError("refus d'exposer le tableau de bord au-dela de localhost sans --allow-remote ; preferez un tunnel SSH, Tailscale ou un reverse proxy TLS")
    tls = bool(args.ssl_certfile and args.ssl_keyfile)
    if bool(args.ssl_certfile) != bool(args.ssl_keyfile):
        raise CliError("--ssl-certfile et --ssl-keyfile vont ensemble")
    if not loopback and not (tls or args.trust_proxy):
        raise CliError("acces distant refuse en clair : fournissez --ssl-certfile/--ssl-keyfile, ou placez un reverse proxy TLS devant et passez --trust-proxy")
    p = paths(cfg)
    if not p.token.exists():
        raise CliError("aucun jeton d'acces : lancez d'abord `uqai token`")
    allowed = ["127.0.0.1", "localhost", "::1", *(args.allowed_host or [])]
    app = create_dashboard_app(cfg, allowed_hosts=allowed, trust_proxy=bool(args.trust_proxy))
    scheme = "https" if tls else "http"
    out(f"Tableau de bord sur {scheme}://{host}:{port}  (LECTURE SEULE ; jeton requis ; aucune cle d'exchange, aucun ordre possible)")
    if not loopback and not tls:
        out("Reverse proxy TLS suppose (--trust-proxy) : le cookie de session sera marque Secure.")
    kw: dict[str, Any] = {}
    if tls:
        kw.update(ssl_certfile=args.ssl_certfile, ssl_keyfile=args.ssl_keyfile)
    uvicorn.run(app, host=host, port=port, log_level="warning", **kw)
    return 0


def cmd_notify(args: argparse.Namespace, cfg: Config) -> int:
    """Notifications Telegram (processus separe). Ne touche ni au moteur, ni au Risk Engine, ni au coffre de cles, ni a un exchange : il LIT la base du robot et ecrit `notify.db`."""
    import asyncio
    import signal

    from .notify import telegram as tg
    from .notify.paths import notify_paths
    from .notify.reader import TradingReader
    from .notify.store import NotifyStore
    from .notify.worker import AlreadyRunning, Notifier, acquire_lock
    np_, tp = notify_paths(cfg), paths(cfg)

    def channel_or_none() -> Any:
        token, chat = tg.load_token(np_.token), tg.load_chat(np_.chat)
        if not token:
            return None
        return tg.TelegramChannel(token, chat["chat_id"] if chat else None)

    async def do_setup() -> int:
        out("Connexion de Telegram (aucun ordre, aucun secret d'exchange : seulement des messages vers VOTRE telephone).")
        out("1) Dans Telegram, ouvrez @BotFather, envoyez /newbot, choisissez un nom, puis copiez le jeton qu'il vous donne.")
        token = (os.environ.get(tg.TOKEN_ENV) or getpass.getpass("2) Collez le jeton ici (il ne s'affiche pas) : ")).strip()
        if not token:
            raise CliError("jeton vide")
        ch = tg.TelegramChannel(token)
        try:
            me = await ch.verify_token()
            code = tg.new_pairing_code()
            out(f"Jeton valide : le bot s'appelle @{me.get('username')}.")
            out(f"3) Ouvrez Telegram, cherchez @{me.get('username')}, appuyez sur Demarrer, puis envoyez-lui EXACTEMENT ce code (conversation privee) :")
            out(f"\n      {code}\n")
            out("En attente du code (3 minutes maximum)...")
            chat_id, name = await ch.pair(code)
            tg.save_token(np_.token, token)
            tg.save_chat(np_.chat, chat_id, name)
            store = NotifyStore(np_.db)
            store.close()
            r = await ch.send("✅ ULTIMATE QUANT AI est relié à ce téléphone. Les notifications du robot (simulation) arriveront ici.")
            out(f"Destinataire enregistre : {name or 'conversation privee'} ({tg.mask_chat(chat_id)}). Fichiers prives (0600) : {np_.token.name}, {np_.chat.name}.")
            if r.ok:
                out("Message de confirmation ACCEPTE par Telegram : verifiez qu'il est bien arrive sur votre telephone.")
            else:
                out(f"ATTENTION : le message de confirmation n'a pas pu etre envoye ({r.error}). Appairage enregistre, mais rien n'est prouve : lancez `uqai notify test`.")
            out("Etape suivante : `uqai notify run` (ou le service systemd uqai-notify).")
            return 0
        finally:
            await ch.aclose()

    async def do_run() -> int:
        try:
            lock = acquire_lock(np_.lock)
        except AlreadyRunning as e:
            raise CliError(str(e)) from None
        ch = channel_or_none()
        if ch is None or ch.chat_id is None:
            out("ATTENTION : Telegram n'est pas configure (`uqai notify setup`). Les evenements sont ranges et visibles dans le tableau de bord, mais RIEN n'est envoye.")
            if ch is not None:
                await ch.aclose()
            ch = None
        store = NotifyStore(np_.db)
        stop = asyncio.Event()
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            loop.add_signal_handler(sig, stop.set)
        note = Notifier(cfg, store, TradingReader(tp.db), ch)
        out(f"Notifications actives (lecture seule de la base du robot ; sortie : {'Telegram' if ch else 'aucune'}). Ctrl+C pour arreter.")
        try:
            await note.run(stop)
        finally:
            if ch is not None:
                await ch.aclose()
            store.close()
            lock.close()
        return 0

    async def do_test() -> int:
        ch = channel_or_none()
        if ch is None or ch.chat_id is None:
            raise CliError("Telegram n'est pas configure : lancez `uqai notify setup`")
        store = NotifyStore(np_.db)
        try:
            from .notify import render as rd
            title, body = rd.test_message(rd.tz_of(cfg.notify.timezone), now_ms())
            oid = store.enqueue_direct({"dedupe_key": f"test:cli:{now_ms()}", "category": "test", "kind": "confirme", "severity": "info", "title": title, "body": body, "event_ts": now_ms()}, now_ms())
            store.mark_sending(oid)
            r = await ch.send(f"{title}\n\n{body}")
            if r.ok:
                store.mark_sent(oid, now_ms(), r.remote_id)
                out("Test ACCEPTE par Telegram. Verifiez sur votre telephone : tant que vous n'avez pas vu le message, rien n'est prouve de bout en bout.")
                return 0
            store.mark_final(oid, "dead", r.error)
            out(f"Test ECHOUE : {r.error}")
            return 1
        finally:
            store.close()
            await ch.aclose()

    async def do_status() -> int:
        ch = channel_or_none()
        if ch is None:
            out("Telegram : non configure (`uqai notify setup`).")
        else:
            st = await ch.status()
            out(f"Telegram : {'CONNECTE' if st.connected else 'NON connecte'} - {st.detail}" + (f" (bot @{st.bot_username}, destinataire {st.recipient_hint})" if st.bot_username else ""))
            await ch.aclose()
        if not np_.db.exists():
            out("Base de notifications : pas encore creee.")
            return 0
        store = NotifyStore(np_.db)
        try:
            hb = store.kv_get("notifier") or {}
            age = (now_ms() - hb["ts"]) / 1000 if hb.get("ts") else None
            out("Processus notify : " + (f"actif (derniere lecture il y a {age:.0f} s)" if age is not None and age < 3 * cfg.notify.poll_s + 30 else "ARRETE ou injoignable"))
            counts = {r["status"]: r["c"] for r in store.query("SELECT status, COUNT(*) c FROM outbox GROUP BY status")}
            out("Historique : " + (", ".join(f"{k}={v}" for k, v in sorted(counts.items())) or "vide"))
            bad = counts.get("dead", 0) + counts.get("expired", 0) + counts.get("uncertain", 0)
            if bad:
                out(f"ATTENTION : {bad} notification(s) NON envoyee(s) ou incertaine(s) (voir le tableau de bord, page Notifications).")
        finally:
            store.close()
        return 0

    fn = {"setup": do_setup, "run": do_run, "test": do_test, "status": do_status}[args.action]
    return asyncio.run(fn())


def _kv(cfg: Config) -> tuple[Any, Any, Any]:
    return open_state(cfg)


def cmd_status(args: argparse.Namespace, cfg: Config) -> int:
    db, kill, _ = _kv(cfg)
    try:
        hb = db.kv_get("runtime.heartbeat") or {}
        st = db.kv_get("runtime.status") or {}
        age = (now_ms() - hb["ts"]) / 1000 if hb.get("ts") else None
        alive = age is not None and age < max(180.0, 3 * cfg.runtime.cycle_s)
        out(f"Bot : {'ACTIF' if alive else 'ARRETE ou injoignable'}" + (f" (dernier cycle il y a {age:.0f} s, mode {hb.get('mode')})" if age is not None else " (jamais lance)"))
        k = kill.state()
        out("Arret d'urgence : " + (f"ACTIF - {k.reason} (par {k.actor}, politique {k.policy})" if k else "inactif"))
        out(f"Entrees suspendues : {bool(db.kv_get('control.entries_paused', False))}")
        a = st.get("account") or {}
        if a:
            out(f"Compte : equity {a.get('equity')} | cash {a.get('cash')} | positions {a.get('positions')} | drawdown {a.get('drawdown_pct')} % | etat certain : {a.get('certain')}")
        out(f"Mode adaptatif : {st.get('adaptive_mode')} | autorisation reel : {LiveAuthorization(db, cfg.live).status()}")
        for al in (db.kv_get("runtime.alerts") or [])[-5:]:
            out(f"  [{al.get('level')}] {al.get('msg')}")
    finally:
        db.close()
    return 0


def cmd_memory(args: argparse.Namespace, cfg: Config) -> int:
    """Memoire longue de bougies : etat (lecture seule) ou amorcage depuis l'historique public d'un autre exchange (aucun ordre, aucune cle)."""
    from .data.memory import DAY_MS, CandleMemory
    db, _, _ = _kv(cfg)
    try:
        mem = CandleMemory(db, cfg.runtime.exchange, cfg.runtime.memory_keep_days)
        syms = check_symbols(getattr(args, "symbols", None)) or list(cfg.universe.watchlist)[: cfg.runtime.memory_symbols]
        if args.action == "status":
            rows = [r for r in mem.coverage(syms) if r["tf"] in ("5m", "1h")]
            if not rows:
                out("Memoire vide : le robot la remplit tout seul a chaque bougie fermee (ou : uqai memory backfill --venue coinbase --days 45).")
            for r in rows:
                out(f"  {r['symbol']:<10} {r['tf']:<3} {r['bars']:>6} bougies sur {r['days']:>5} jours  (source : {r['venue']})")
            ready, notes = mem.frames(syms, now_ms(), cfg.runtime.auto_learn_days)
            out(f"Pretes pour l'apprentissage : {len(ready)}/{len(syms)} marches" + (f" ; {len(notes['skipped'])} trop courts" if notes["skipped"] else ""))
            for s_, d in notes["days_5m"].items():
                out(f"  {s_}: {d} jours de bougies 5 minutes jugeables")
            return 0
        days = float(args.days)
        if days < 10 or days > cfg.runtime.memory_keep_days:
            raise CliError(f"--days doit etre entre 10 et {cfg.runtime.memory_keep_days:.0f} (memory_keep_days)")
        if args.venue.lower() == cfg.runtime.exchange.lower():
            raise CliError(f"{args.venue} ne sert que ~2,5 jours de bougies 5 minutes : choisissez un autre exchange public (coinbase ou bitvavo) pour l'historique ancien")

        async def run() -> int:
            ad = public_adapter(args.venue)
            bad = 0
            try:
                for s_ in syms:
                    try:
                        r = await mem.backfill(ad, s_, days)
                    except Exception as e:                                      # noqa: BLE001 - one unavailable pair must not stop the others
                        out(f"  {s_}: ignore ({type(e).__name__}: {str(e)[:80]})")
                        bad += 1
                        continue
                    if r["problems"]:
                        out(f"  {s_}: inutilisable ({'; '.join(r['problems'])})")
                        bad += 1
                    else:
                        out(f"  {s_}: {r['bars_5m']} bougies 5m ({r['missing_5m']} manquantes) depuis {r['venue']}")
            finally:
                await ad.aclose()
            return bad

        bad = asyncio.run(run())
        out(f"Termine ({len(syms) - bad}/{len(syms)} marches). Ces bougies viennent de {args.venue}, pas de {cfg.runtime.exchange} : elles sont placees AVANT les bougies propres du robot, la couture est signalee.")
        return 1 if bad == len(syms) else 0
    finally:
        db.close()


def cmd_shadow(args: argparse.Namespace, cfg: Config) -> int:
    """Lecture seule : ce que les idees (prises ou refusees) auraient donne apres frais, jugees sur les vraies bougies suivantes."""
    from .shadow import ShadowLearner
    db, _, _ = _kv(cfg)
    try:
        sm = ShadowLearner(db).summary()
        out(f"Idees enregistrees : {sm['ideas_recorded']} | jugees : {sm['ideas_judged']} | sans execution possible : {sm['not_filled']} | en attente : {sm['pending']}")
        for label, key in (("Idees PRISES", "taken"), ("Idees REFUSEES", "refused")):
            g = sm[key]
            out(f"{label} : n={g['n']}" + (f", R net moyen {g['mean_r']:+.2f}, reussite {g['win_rate']:.0%} -> {g['verdict']}" if g["n"] else " -> " + g["verdict"]))
        if sm["by_category"]:
            out("Idees refusees, par motif (R net moyen apres frais) :")
            for k, g in sm["by_category"].items():
                out(f"  - {k} : n={g['n']}, {g['mean_r']:+.2f} R -> {g['verdict']}")
        out(sm["note"])
    finally:
        db.close()
    return 0


def cmd_halt_reset(args: argparse.Namespace, cfg: Config) -> int:
    """Lift a risk HALT (drawdown / error latch). The bot applies it at its next cycle. A human must confirm: this loosens a safety latch."""
    from .ops import commands
    if len(args.note.strip()) < 5:
        raise CliError("a reset needs a note of at least 5 characters saying why it is safe")
    out("Une levee de HALT autorise de nouveau les entrees. Verifiez d'abord le compte chez l'exchange et la cause (onglet Risque).")
    if args.rebase_peak:
        out("--rebase-peak : le plus haut d'equity repart de l'equity ACTUELLE (sinon un drawdown >= seuil re-declencherait aussitot le HALT).")
    if input("Tapez RESET pour confirmer : ").strip() != "RESET":
        raise CliError("not confirmed")
    db, _, _ = _kv(cfg)
    try:
        key = commands.enqueue(db, "reset_halt", "cli", args.note, rebase_peak=bool(args.rebase_peak))
    finally:
        db.close()
    out(f"Commande en file ({key}) : le bot l'applique a son prochain cycle (60 s). Suivez-la dans `uqai status` (alertes).")
    return 0


def cmd_cashflow(args: argparse.Namespace, cfg: Config) -> int:
    """Declare a deposit (+) or withdrawal (-) you made on the exchange, so it is not mistaken for profit or loss."""
    from .ops import commands
    try:
        amount = float(args.amount)
    except ValueError as e:
        raise CliError("amount must be a number, e.g. 100 (deposit) or -50 (withdrawal)") from e
    if input(f"Declarer {'un DEPOT' if amount > 0 else 'un RETRAIT'} de {abs(amount):g} ? Tapez OUI : ").strip() != "OUI":
        raise CliError("not confirmed")
    db, _, _ = _kv(cfg)
    try:
        try:
            key = commands.enqueue(db, "cash_flow", "cli", args.note, amount=amount)
        except commands.BadCommand as e:
            raise CliError(str(e)) from e
    finally:
        db.close()
    out(f"Commande en file ({key}) : appliquee par le bot a son prochain cycle.")
    return 0


def cmd_health(args: argparse.Namespace, cfg: Config) -> int:
    """Exit 0 only if the bot published a heartbeat recently (for Docker / systemd watchdogs). Prints nothing on success."""
    db, _, _ = _kv(cfg)
    try:
        hb = db.kv_get("runtime.heartbeat") or {}
    finally:
        db.close()
    age = (now_ms() - hb["ts"]) / 1000 if hb.get("ts") else None
    if age is None or age > max(180.0, 3 * cfg.runtime.cycle_s):
        print("unhealthy: no recent heartbeat" if age is None else f"unhealthy: last cycle {age:.0f} s ago", file=sys.stderr)
        return 1
    return 0


def cmd_kill(args: argparse.Namespace, cfg: Config) -> int:
    db, kill, _ = _kv(cfg)
    try:
        if args.action == "trigger":
            if len(args.reason.strip()) < 3:
                raise CliError("give a reason (at least 3 characters)")
            st = kill.trigger(args.reason, actor="cli", policy=args.policy)
            db.audit("cli", "kill.trigger", {"reason": args.reason, "policy": args.policy})
            out(f"ARRET D'URGENCE ACTIVE (politique {st.policy}). Le bot bloque toute nouvelle entree des son prochain cycle.")
            if args.policy == "flatten":
                out("Politique flatten : la sortie des positions exige que la boucle du bot tourne encore.")
        else:
            if len(args.note.strip()) < 5:
                raise CliError("a reset needs a note of at least 5 characters saying why it is safe")
            if input("Tapez RESET pour lever l'arret d'urgence : ").strip() != "RESET":
                raise CliError("not confirmed")
            ok = kill.reset("cli", args.note)
            db.audit("cli", "kill.reset", {"note": args.note, "ok": ok})
            out("Arret d'urgence leve." if ok else "Il n'etait pas actif.")
    finally:
        db.close()
    return 0


def cmd_pause(args: argparse.Namespace, cfg: Config) -> int:
    db, _, _ = _kv(cfg)
    try:
        paused = args.action == "pause"
        db.kv_set("control.entries_paused", paused)
        db.audit("cli", f"control.{args.action}", {})
        out("Nouvelles entrees SUSPENDUES (la gestion des positions continue)." if paused else "Nouvelles entrees reprises.")
    finally:
        db.close()
    return 0


def cmd_live(args: argparse.Namespace, cfg: Config) -> int:
    db, _, _ = _kv(cfg)
    try:
        auth = LiveAuthorization(db, cfg.live)
        if args.action == "request":
            if not cfg.live.spot_enabled:
                raise CliError("live spot is disabled in the configuration ([live] spot_enabled = false): enable it deliberately first")
            phrase = auth.request(Mode.LIVE_SPOT, who="cli")
            out("Pour armer le trading REEL (argent reel), tapez exactement, dans les 5 minutes :")
            out(f'  uqai live confirm "{phrase}"')
        elif args.action == "confirm":
            ok, msg = auth.confirm(args.phrase, who="cli")
            out(msg)
            return 0 if ok else 1
        elif args.action == "revoke":
            auth.revoke(who="cli")
            out("Autorisation de trading reel revoquee.")
        else:
            out(json.dumps(auth.status(), indent=1))
    finally:
        db.close()
    return 0


def cmd_backup(args: argparse.Namespace, cfg: Config) -> int:
    db, _, p = _kv(cfg)
    try:
        dest = Path(args.dest) if args.dest else p.backups / f"uqai-{time.strftime('%Y%m%d-%H%M%S')}.db"
        out(f"Sauvegarde ecrite : {db.backup(dest)}")
    finally:
        db.close()
    return 0


def cmd_restore(args: argparse.Namespace, cfg: Config) -> int:
    p = paths(cfg)
    src = Path(args.source)
    if not src.is_file():
        raise CliError(f"no such backup: {src}")
    try:
        with ProcessLock(p.root / "bot.lock"):
            if p.db.exists():
                keep = p.db.with_name(f"uqai.before-restore-{time.strftime('%Y%m%d-%H%M%S')}.db")
                shutil.copy2(p.db, keep)
                out(f"Base actuelle conservee : {keep}")
            for suffix in ("-wal", "-shm"):
                Path(str(p.db) + suffix).unlink(missing_ok=True)
            shutil.copy2(src, p.db)
    except AlreadyRunning as e:
        raise CliError(str(e)) from e
    db, _, _ = open_state(cfg)
    try:                                                      # an old backup may carry a still-valid authorisation: real trading must be re-armed by a human
        LiveAuthorization(db, cfg.live).revoke(who="cli.restore")
    finally:
        db.close()
    out("Base restauree. L'autorisation de trading reel a ete REVOQUEE (a redonner a la main si besoin).")
    out("Au prochain demarrage le bot relira l'etat REEL de l'exchange avant d'ouvrir quoi que ce soit.")
    return 0


# ------------------------------------------------------------------------------------------------------ parser
def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="uqai", description="ULTIMATE QUANT AI - bot de trading personnel")
    ap.add_argument("--config", help=f"fichier TOML (defaut : $UQAI_CONFIG ou {DEFAULT_CONFIG} s'il existe)")
    ap.add_argument("-v", "--verbose", action="store_true")
    sub = ap.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("init", help="ecrire la configuration et le calendrier d'exemple")
    s.add_argument("--dir", default=".")
    s.add_argument("--force", action="store_true")
    s.set_defaults(fn=cmd_init)

    s = sub.add_parser("keys", help="coffre chiffre des cles d'API")
    ks = s.add_subparsers(dest="action", required=True)
    ks.add_parser("init")
    ks.add_parser("set-kraken")
    ks.add_parser("list")
    d = ks.add_parser("delete")
    d.add_argument("name")
    s.set_defaults(fn=cmd_keys)

    sub.add_parser("token", help="creer le jeton de l'interface (affiche une seule fois)").set_defaults(fn=cmd_token)

    s = sub.add_parser("check", help="verifier la connexion, les instruments et (avec --private) les droits de la cle")
    s.add_argument("--private", action="store_true")
    s.set_defaults(fn=cmd_check)

    def research(p: argparse.ArgumentParser) -> None:
        p.add_argument("--days", type=int, default=60)
        p.add_argument("--maker-fee", type=float, default=0.0025)
        p.add_argument("--taker-fee", type=float, default=0.0040)
        p.add_argument("--symbols", nargs="+")
        p.add_argument("--venue", default="bitvavo", choices=("bitvavo", "coinbase"), help="source des bougies historiques profondes")

    s = sub.add_parser("backtest", help="backtest sur historique reel (ecrit un fichier lisible par l'interface)")
    s.add_argument("--name", default=None)
    research(s)
    s.set_defaults(fn=cmd_backtest)
    s = sub.add_parser("walkforward", help="stabilite dans le temps (fenetres consecutives)")
    s.add_argument("--windows", type=int, default=6)
    research(s)
    s.set_defaults(fn=cmd_walkforward)
    s = sub.add_parser("stress", help="couts x2/x3, choc de prix, panne de l'exchange")
    research(s)
    s.set_defaults(fn=cmd_stress)

    s = sub.add_parser("run", help="lancer le bot (processus de trading)")
    s.add_argument("--mode", choices=sorted(RUN_MODES), default="paper")
    s.add_argument("--symbols", nargs="+")
    s.add_argument("--no-scan", action="store_true", help="ne pas explorer l'univers : watchlist seulement")
    s.set_defaults(fn=cmd_run)

    s = sub.add_parser("serve", help="lancer l'interface de supervision (processus separe)")
    s.add_argument("--host")
    s.add_argument("--port", type=int)
    s.add_argument("--allow-remote", action="store_true")
    s.set_defaults(fn=cmd_serve)

    s = sub.add_parser("dashboard", help="tableau de bord personnel en LECTURE SEULE (PC + telephone, processus separe)")
    s.add_argument("--host", help="par defaut 127.0.0.1")
    s.add_argument("--port", type=int, help="par defaut 8788")
    s.add_argument("--allow-remote", action="store_true", help="autoriser une adresse autre que localhost (exige TLS ou --trust-proxy)")
    s.add_argument("--allowed-host", action="append", help="nom d'hote accepte dans l'en-tete Host (repetable), ex. mon-pc.tailnet.ts.net")
    s.add_argument("--ssl-certfile")
    s.add_argument("--ssl-keyfile")
    s.add_argument("--trust-proxy", action="store_true", help="un reverse proxy TLS de confiance est devant (X-Forwarded-Proto)")
    s.set_defaults(fn=cmd_dashboard)

    s = sub.add_parser("notify", help="notifications Telegram (processus separe, lecture seule de la base du robot)")
    s.add_argument("action", choices=["setup", "run", "test", "status"], help="setup : relier Telegram ; run : lancer ; test : envoyer un message de test ; status : etat")
    s.set_defaults(fn=cmd_notify)

    sub.add_parser("status", help="etat du bot (lit la base partagee)").set_defaults(fn=cmd_status)
    s = sub.add_parser("memory", help="memoire longue de bougies pour l'apprentissage (etat, ou amorcage depuis l'historique public d'un autre exchange)")
    ms = s.add_subparsers(dest="action", required=True)
    m1 = ms.add_parser("status")
    m1.add_argument("--symbols", nargs="*")
    m2 = ms.add_parser("backfill")
    m2.add_argument("--venue", default="coinbase", choices=["coinbase", "bitvavo"])
    m2.add_argument("--days", type=float, default=45.0)
    m2.add_argument("--symbols", nargs="*")
    s.set_defaults(fn=cmd_memory)
    sub.add_parser("shadow", help="apprentissage virtuel : ce que les idees refusees auraient donne apres frais (lecture seule)").set_defaults(fn=cmd_shadow)

    s = sub.add_parser("halt-reset", help="lever un HALT de risque (drawdown / erreurs) apres verification humaine")
    s.add_argument("--note", required=True)
    s.add_argument("--rebase-peak", action="store_true")
    s.set_defaults(fn=cmd_halt_reset)
    s = sub.add_parser("cashflow", help="declarer un depot (+) ou un retrait (-) fait chez l'exchange")
    s.add_argument("amount")
    s.add_argument("--note", required=True)
    s.set_defaults(fn=cmd_cashflow)

    sub.add_parser("health", help="code retour 0 si le bot est vivant (sondes Docker/systemd)").set_defaults(fn=cmd_health)

    s = sub.add_parser("kill", help="arret d'urgence")
    kk = s.add_subparsers(dest="action", required=True)
    t = kk.add_parser("trigger")
    t.add_argument("--reason", required=True)
    t.add_argument("--policy", choices=POLICIES, default="block_only")
    r = kk.add_parser("reset")
    r.add_argument("--note", required=True)
    s.set_defaults(fn=cmd_kill)

    s = sub.add_parser("pause", help="suspendre les nouvelles entrees")
    s.set_defaults(fn=cmd_pause, action="pause")
    s = sub.add_parser("resume", help="reprendre les nouvelles entrees")
    s.set_defaults(fn=cmd_pause, action="resume")

    s = sub.add_parser("live", help="autorisation humaine du trading reel")
    ls = s.add_subparsers(dest="action", required=True)
    ls.add_parser("request")
    c = ls.add_parser("confirm")
    c.add_argument("phrase")
    ls.add_parser("revoke")
    ls.add_parser("status")
    s.set_defaults(fn=cmd_live)

    s = sub.add_parser("backup", help="sauvegarde coherente de la base")
    s.add_argument("--dest")
    s.set_defaults(fn=cmd_backup)
    from .ops.research import add_parser as add_research
    add_research(sub)
    from .ops.forward import add_parser as add_forward
    add_forward(sub)

    s = sub.add_parser("restore", help="restaurer une sauvegarde (bot arrete)")
    s.add_argument("source")
    s.set_defaults(fn=cmd_restore)
    return ap


def main(argv: list[str] | None = None) -> int:
    ap = build_parser()
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO if args.verbose else logging.WARNING, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    if getattr(args, "cmd", None) == "backtest" and not args.name:
        args.name = time.strftime("bt-%Y%m%d-%H%M%S", time.gmtime())
    try:
        cfg = load(args)
        return int(args.fn(args, cfg) or 0)
    except CliError as e:
        print(f"Erreur : {e}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main())
