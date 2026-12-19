"""Assembles a Runtime from the configuration and the files in the data directory.

PAPER / RESEARCH  public market data from the configured exchange + a simulated venue (PaperExchange). No key needed, no real order possible.
LIVE_SPOT         Kraken private API with a key read from the encrypted vault; only after (a) config switch live.spot_enabled, (b) a key that provably cannot
                  withdraw, (c) a human-typed one-time authorisation phrase (see `uqai live request|confirm`).
LIVE_DERIVATIVES  refused: no derivatives venue adapter exists in this version (documented as BLOCKED), whatever the config says.
"""
from __future__ import annotations

import logging
import os
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from ..config import Config
from ..cycle import build_stack
from ..data.db import Database
from ..exchanges.base import ExchangeAdapter
from ..exchanges.kraken import KrakenAdapter
from ..exchanges.kraken_futures import KrakenFuturesData
from ..exchanges.kraken_ws import KrakenWs, WsOverlayAdapter
from ..exchanges.paper import PaperExchange
from ..exchanges.public_venues import BitvavoAdapter, CoinbaseAdapter
from ..learning.engine import LearningEngine
from ..learning.registry import Registry, apply_champions
from ..ml.quality import QualityModel, QualityScorer, model_path
from ..news import EventCalendar, NewsEngine
from ..risk.killswitch import KillSwitch
from ..security import LiveAuthorization, Vault, install_log_redaction, register_secret
from ..types import Instrument, MarketType, Mode
from .derivfeed import LiveDerivs
from .flow import FlowProvider
from .paths import Paths, paths                       # noqa: F401 - re-exported for callers that used to import them from here
from .runtime import MarketFeed, Runtime
from .universe import UniverseManager

log = logging.getLogger("uqai.factory")
KRAKEN_KEY, KRAKEN_SECRET = "kraken_api_key", "kraken_api_secret"


class StartupRefused(Exception):
    """The requested mode cannot be started safely. The message says why, in plain words."""


def public_adapter(name: str, timeout_s: float = 15.0) -> ExchangeAdapter:
    n = name.lower()
    if n == "kraken":
        return KrakenAdapter(timeout_s=timeout_s)
    if n == "coinbase":
        return CoinbaseAdapter()
    if n == "bitvavo":
        return BitvavoAdapter()
    raise StartupRefused(f"unknown exchange {name!r} (supported for market data: kraken, coinbase, bitvavo)")


def open_state(cfg: Config) -> tuple[Database, KillSwitch, Paths]:
    p = paths(cfg)
    p.root.mkdir(parents=True, exist_ok=True)
    install_log_redaction()
    db = Database(p.db)
    return db, KillSwitch(p.kill, db), p


def _spot_instruments(all_: list[Instrument], cfg: Config) -> dict[str, Instrument]:
    return {i.symbol: i for i in all_ if i.market_type is MarketType.SPOT and i.quote in cfg.universe.quote_currencies and i.status in ("online", "post_only")}


def _quality_hook(reg: Registry, root: Path, scope: str):
    """Only a model that was validated out of sample AND promoted in the registry is ever used, and only as a veto (see decision engine)."""
    rec = reg.current("model", "quality", scope)
    if not rec:
        return None
    try:
        model = QualityModel.load(model_path(root, int(rec["payload"]["version"])))
    except Exception as e:                                                      # noqa: BLE001 - a missing/old model means "not deployed", never a crash
        log.warning("validated quality model could not be loaded (%s): running without it", e)
        return None
    return QualityScorer(model, deployed=True).p


async def _cli_paper_venue(cfg: Config, instruments: list[Instrument], st_paths, data_adapter: ExchangeAdapter):
    """The Kraken CLI paper account as the simulated venue (docs/v2/KRAKEN-CLI-PAPER.md). Fail closed: any doubt about the binary, its environment or its
    workspace refuses the start. Nothing here reads the vault or builds a live adapter."""
    from ..exchanges.cli_runner import CliRefused, CliRunner
    from ..exchanges.kraken_cli_paper import KrakenCliPaperAdapter
    c = cfg.cli_paper
    home = Path(c.home_dir) if c.home_dir else st_paths.root / "kraken_cli_home"
    runner = CliRunner(c.binary, c.binary_sha256, c.cli_version, home, timeout_s=c.call_timeout_s)
    ad = KrakenCliPaperAdapter(runner, c, instruments, st_paths.root / "kraken_cli_paper.db", data=data_adapter)
    try:
        notes = await ad.start()
    except CliRefused as e:
        await ad.aclose()
        raise StartupRefused(f"Kraken CLI paper venue refused to start: {e}") from e
    except Exception as e:                                                      # noqa: BLE001 - a CLI that cannot even answer is a refusal, not a crash
        await ad.aclose()
        raise StartupRefused(f"Kraken CLI paper venue could not start: {type(e).__name__}: {e}") from e
    for n in notes:
        log.info("kraken-cli paper: %s", n)
    return ad


async def build_runtime(cfg: Config, mode: Mode, *, passphrase: str | None = None, symbols: list[str] | None = None, clock: Callable[[], int] | None = None,
                        scan: bool = True, db: Database | None = None, kill: KillSwitch | None = None) -> Runtime:
    if mode is Mode.BACKTEST:
        raise StartupRefused("BACKTEST is a batch run (`uqai backtest`), not a running bot")
    if mode is Mode.LIVE_DERIVATIVES:
        raise StartupRefused("LIVE_DERIVATIVES is BLOCKED in this version: no derivatives venue adapter is implemented, and real derivatives stay disabled by policy. "
                             "Derivatives strategies can only be tested in PAPER.")
    if cfg.runtime.paper_venue != "internal" and mode not in (Mode.PAPER, Mode.RESEARCH):
        # checked BEFORE anything is opened: no vault, no adapter, no subprocess. The CLI paper venue has no path to a real account.
        raise StartupRefused(f"runtime.paper_venue = {cfg.runtime.paper_venue!r} is a SIMULATION venue: it can only be used in PAPER or RESEARCH, never in {mode.value}. "
                             "Set runtime.paper_venue = \"internal\" to start a live mode; the two cannot be combined.")
    st_paths = paths(cfg)
    if db is None or kill is None:
        db, kill, st_paths = open_state(cfg)
    clock = clock or (lambda: int(time.time() * 1000))

    live_auth = None
    live_gate = None
    if mode is Mode.LIVE_SPOT:
        if cfg.runtime.exchange.lower() != "kraken":
            raise StartupRefused(f"live trading is only implemented for Kraken (configured exchange: {cfg.runtime.exchange}); {cfg.runtime.exchange} is market-data only")
        if not cfg.live.spot_enabled:
            raise StartupRefused("live spot trading is disabled in the configuration (live.spot_enabled = false). Enable it deliberately, then authorise with `uqai live request`.")
        pw = passphrase or os.environ.get("UQAI_VAULT_PASSPHRASE")
        if not pw:
            raise StartupRefused("the vault passphrase is needed to unlock the API key (set UQAI_VAULT_PASSPHRASE or let the CLI prompt for it)")
        vault = Vault(st_paths.vault)
        if not vault.exists:
            raise StartupRefused("no vault found: store your Kraken key first with `uqai keys set-kraken`")
        vault.unlock(pw)
        key, secret = vault.get(KRAKEN_KEY), vault.get(KRAKEN_SECRET)
        register_secret(key)
        register_secret(secret)
        data_adapter: ExchangeAdapter = KrakenAdapter(key, secret, timeout_s=cfg.runtime.order_timeout_s)
        live_auth = LiveAuthorization(db, cfg.live, clock)
        live_gate = live_auth.gate_for(mode)
    else:
        data_adapter = public_adapter(cfg.runtime.exchange, cfg.runtime.order_timeout_s)

    try:
        insts = _spot_instruments(await data_adapter.instruments(), cfg)
    except Exception as e:                                                      # noqa: BLE001
        await data_adapter.aclose()
        raise StartupRefused(f"could not read the instrument list from {cfg.runtime.exchange}: {type(e).__name__}: {e}") from e
    watch = symbols or [s for s in cfg.universe.watchlist if s in insts]
    if not watch:
        await data_adapter.aclose()
        raise StartupRefused("none of the watchlist symbols is tradable on this exchange: check [universe].watchlist")

    exec_adapter: ExchangeAdapter
    paper = None
    if mode is Mode.LIVE_SPOT:
        exec_adapter = data_adapter
    elif cfg.runtime.paper_venue == "kraken-cli":
        paper = exec_adapter = await _cli_paper_venue(cfg, list(insts.values()), st_paths, data_adapter)
    else:
        paper = exec_adapter = PaperExchange(list(insts.values()), cash=cfg.runtime.starting_equity_paper, seed=1)

    reg = Registry(db, clock)
    scope = "live" if mode.is_live else "paper"
    base_cfg = cfg
    cfg = apply_champions(cfg, reg, scope)
    news = NewsEngine(db, cfg.news, EventCalendar.load(cfg.news.calendar_file, cfg.news), clock, assets=sorted({insts[s].base for s in watch}))
    quality = _quality_hook(reg, st_paths.root, scope)
    # market-DATA readers (flow, scanner, candles) may use the public websocket; order placement never does (exec_adapter above stays plain REST)
    reader: ExchangeAdapter | WsOverlayAdapter = data_adapter
    ws = None
    if cfg.runtime.use_websocket and getattr(getattr(data_adapter, "caps", None), "name", "") == "kraken":
        ws = KrakenWs(watch, stale_s=cfg.runtime.ws_stale_s)
        reader = WsOverlayAdapter(data_adapter, ws)
        await ws.start()
    flow = FlowProvider(reader, db)
    hooks: dict = {"news_blocked": news.is_blocked, "flow": flow}
    # real funding / open interest / liquidation statistics: PAPER and RESEARCH only (read-only public data; see ops/derivfeed.py)
    live_derivs = None
    if not mode.is_live and cfg.runtime.use_derivs_data and getattr(getattr(data_adapter, "caps", None), "name", "") == "kraken":
        live_derivs = LiveDerivs(KrakenFuturesData())
        hooks["derivs"] = live_derivs
    if quality is not None:
        hooks["quality"] = quality
    stack = build_stack(cfg, db, exec_adapter, insts, mode=mode, kill=kill, clock=clock, now_ms=clock(), live_gate=live_gate, stat_source=("live" if mode.is_live else "paper"),
                        symbols=watch, persist=True, **hooks)
    um = UniverseManager(cfg.universe, cfg.ind, insts, reader, clock, watchlist=watch) if scan and cfg.universe.max_deep_symbols > 0 else None
    rt = Runtime(cfg, db, mode, stack, MarketFeed(reader, watch, tfs=cfg.runtime.timeframes, limit=cfg.runtime.candles_per_tf), watch, kill, paper=paper, news=news, learning=LearningEngine(db, cfg, reg, clock), clock=clock,
                 adapter=exec_adapter if mode.is_live else None, live_auth=live_auth, universe=um, flow=flow)
    rt.base_cfg = base_cfg
    if ws is not None:
        rt.closers.append(ws.stop)
    if live_derivs is not None:
        rt.derivs = live_derivs
        rt.closers.append(live_derivs.aclose)
    if paper is not None:
        rt.closers.append(data_adapter.aclose)
        if cfg.runtime.paper_venue == "kraken-cli":
            rt.closers.append(paper.aclose)
    return rt
