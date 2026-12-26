"""`uqai research ...` : the V2 strategy study, repeatable on your own machine, one step per command.

    uqai research prepare   Kraken EUR universe (live liquidity/spread) + real history from a public venue -> selected symbols with reasons
    uqai research derivs    real funding / open interest / liquidation history from Kraken Futures' public data (read-only)
    uqai research run       idea tables per symbol and signal timeframe (heavy: minutes to an hour, spread over processes)
    uqai research report    verdicts per strategy x timeframe under every fee scenario, written as JSON and Markdown

Everything is research on HISTORICAL candles: it never touches an account, a key or an order.
"""
from __future__ import annotations

import argparse
import asyncio
import dataclasses
import json
import time
import pickle
from pathlib import Path
from typing import Any

from ..backtest.costmodel import BASE_TIER, SCENARIOS
from ..backtest.pipeline import ALL_SIGNAL_TFS, build_report, load_ideas, report_markdown, run_funnels
from ..config import Config
from ..data.db import CandleStore, Database
from ..data.history import download_5m
from .factory import public_adapter

EXCLUDED_BASES = {"USDE", "EURCV", "PAXG", "USDT", "USDC", "DAI", "EURT", "PYUSD", "USDG", "EURC", "EURQ", "TUSD", "USD1"}     # stablecoins / gold token


class ResearchError(Exception):
    pass


def _dir(args: argparse.Namespace) -> Path:
    d = Path(args.dir)
    d.mkdir(parents=True, exist_ok=True)
    return d


def _selected(d: Path) -> list[str]:
    f = d / "universe_selected.json"
    if not f.exists():
        raise ResearchError(f"{f} not found: run `uqai research prepare` first")
    return list(json.loads(f.read_text()))


async def _prepare(args: argparse.Namespace, cfg: Config) -> int:
    from ..research_universe import history_stats, select_research_universe
    from ..scanner import UniverseResult, build_universe
    d = _dir(args)
    kraken = public_adapter("kraken")
    hist_venue = public_adapter(args.venue)
    db = Database(d / "hist.db")
    try:
        insts, tickers = await kraken.instruments(), await kraken.tickers()
        uni = build_universe(insts, tickers, dataclasses.replace(cfg.universe, min_quote_volume_24h=0.0, max_spread_pct=5.0))
        venue_markets = {m.symbol for m in await hist_venue.instruments()}
        ranked = [e for e in sorted(uni.included, key=lambda e: -e.quote_volume_24h) if e.symbol.split("/")[0] not in EXCLUDED_BASES and e.symbol in venue_markets]
        chosen = ranked[: args.top]
        print(f"Kraken: {len(uni.included)} EUR pairs pass the V1 listing filters; {len(ranked)} also exist on {args.venue}; downloading the {len(chosen)} most liquid "
              f"({args.days} days of 5m candles)", flush=True)
        stats, dl = {}, {}
        for e in chosen:
            df, rep = await download_5m(hist_venue, e.symbol, args.days, db)
            dl[e.symbol] = dataclasses.asdict(rep)
            stats[e.symbol] = history_stats(e.symbol, df)
            print(f"  {e.symbol:10s} {rep.rows:6d} bars, {rep.missing_bars:6d} missing", flush=True)
        keep = UniverseResult(included=chosen, excluded=dict(uni.excluded))
        cands, excluded = select_research_universe(keep, stats, cfg.universe, cfg.costs, max_symbols=args.max_symbols)
    finally:
        db.close()
        await kraken.aclose()
        await hist_venue.aclose()
    sel = [c.symbol for c in cands if c.selected]
    (d / "universe_selected.json").write_text(json.dumps(sel))
    (d / "universe_report.json").write_text(json.dumps({"venue": args.venue, "days": args.days, "download": dl,
                                                        "candidates": [dataclasses.asdict(c) for c in cands],
                                                        "excluded": {k: v for k, v in excluded.items() if k in stats}}, indent=1, default=str))
    print(f"\nSelected ({len(sel)}): {', '.join(sel)}")
    for c in cands:
        if not c.selected:
            print(f"  excluded {c.symbol:10s} {'; '.join(c.reasons)}")
    print(f"Written to {d}/universe_selected.json and universe_report.json. Caveat: today's liquid pairs only (survivorship bias); prices from {args.venue}.")
    return 0


async def _derivs(args: argparse.Namespace, cfg: Config) -> int:
    import time
    from ..data.derivs import fetch_series
    from ..exchanges.kraken_futures import KrakenFuturesData
    d = _dir(args)
    syms = _selected(d)
    c = KrakenFuturesData()
    try:
        to_s = int(time.time())
        series = await fetch_series(c, syms, to_s - args.days * 86_400, to_s)
    finally:
        await c.aclose()
    (d / "derivs.pkl").write_bytes(pickle.dumps(series))
    for s, v in series.items():
        print(f"  {s:10s} {v.perp:12s} funding {len(v.funding):6d}  open interest {len(v.oi):6d}  liquidations {len(v.liq):6d} hourly points")
    missing = [s for s in syms if s not in series]
    if missing:
        print(f"No Kraken perpetual (derivatives strategies stay silent there): {missing}")
    return 0


async def _instruments(syms: list[str], cfg: Config, taker: float, maker: float) -> dict[str, Any]:
    from ..cli import _spot_instruments
    ad = public_adapter(cfg.runtime.exchange)
    try:
        spot = _spot_instruments(await ad.instruments(), cfg)
    finally:
        await ad.aclose()
    missing = [s for s in syms if s not in spot]
    if missing:
        raise ResearchError(f"not tradable on {cfg.runtime.exchange}: {missing}")
    return {s: dataclasses.replace(spot[s], maker_fee=maker, taker_fee=taker) for s in syms}


LONG_TFS = {"4h": 14_400_000, "8h": 28_800_000, "12h": 43_200_000, "1d": 86_400_000}


async def _longdata(args: argparse.Namespace, cfg: Config) -> int:
    """Native 4h/8h/12h/1d candles (as far back as the venue goes) for the most liquid Kraken EUR pairs that also trade on Bitvavo. Read-only, public."""
    import pickle
    from ..scanner import build_universe
    d = _dir(args)
    (d / "long").mkdir(exist_ok=True)
    kraken, venue = public_adapter("kraken"), public_adapter("bitvavo")
    try:
        insts, tickers = await kraken.instruments(), await kraken.tickers()
        uni = build_universe(insts, tickers, dataclasses.replace(cfg.universe, min_quote_volume_24h=0.0, max_spread_pct=5.0))
        have = {m.symbol for m in await venue.instruments()}
        ranked = [e for e in sorted(uni.included, key=lambda e: -e.quote_volume_24h) if e.symbol.split("/")[0] not in EXCLUDED_BASES and e.symbol in have]
        chosen = [e.symbol for e in ranked[: args.top]]
        now = int(time.time() * 1000)
        out: dict[str, dict[str, Any]] = {}
        meta: dict[str, Any] = {}
        for sym in chosen:
            out[sym], meta[sym] = {}, {}
            for tf, step in LONG_TFS.items():
                end = now - now % step                                   # only COMPLETE bars: the one still forming is excluded
                df = await venue.candles_range(sym, tf, 0, end)
                df = df[df.index.as_unit("ms").asi8 < end]
                out[sym][tf] = df
                if tf == "1d" and len(df):
                    full = (int(df.index.as_unit("ms").asi8[-1]) - int(df.index.as_unit("ms").asi8[0])) // step + 1
                    meta[sym] = {"first": str(df.index[0].date()), "last": str(df.index[-1].date()), "bars_1d": len(df), "missing_1d_share": round(1 - len(df) / full, 4)}
            print(f"{sym}: {meta[sym]}", flush=True)
        (d / "long" / "candles.pkl").write_bytes(pickle.dumps(out))
        (d / "long" / "meta.json").write_text(json.dumps({"downloaded_ms": now, "venue": "bitvavo", "symbols": chosen, "meta": meta}, indent=1))
    finally:
        await kraken.aclose()
        await venue.aclose()
    return 0


def _run(args: argparse.Namespace, cfg: Config) -> int:
    d = _dir(args)
    syms = _selected(d)
    tfs = tuple(args.tfs.split(","))
    for tf in tfs:
        if tf not in ALL_SIGNAL_TFS:
            raise ResearchError(f"unsupported signal timeframe {tf!r} (choose among {', '.join(ALL_SIGNAL_TFS)})")
    insts = asyncio.run(_instruments(syms, cfg, args.taker_fee, args.maker_fee))
    derivs = d / "derivs.pkl"
    out = d / args.out
    res, errors = run_funnels(cfg, insts, d / "hist.db", args.venue, tfs, out, jobs=args.jobs, through=args.through, derivs_path=str(derivs) if derivs.exists() else None)
    print(json.dumps(res))
    for k, v in errors.items():
        print(f"ERROR {k}: {v}")
    return 1 if errors else 0


def _horizon(args: argparse.Namespace, cfg: Config) -> int:
    from ..backtest.horizon_study import StudyConfig, run_study, write_study
    d = _dir(args) / "long"
    src = d / "candles.pkl"
    if not src.exists():
        raise CliError(f"{src} missing: run `uqai research longdata` first")
    candles = pickle.loads(src.read_bytes())
    sc = StudyConfig(null_seeds=args.null_seeds, robustness=not args.quick, boot_b=args.boot, workers=args.jobs, dev_end=args.dev_end)
    st = run_study(candles, sc, log=lambda m: print(m, flush=True))
    write_study(st, d / "study")
    R = st.report
    a = R["screening"]["alpha"]
    print(f"configs {R['screening']['n_configs']} | best dev t {a['best_t']:.2f} (FWER p {a['best_p_fwer']:.2f}) | FWER<5%: {a['fwer_below_5pct']} | BH<10%: {a['bh_below_10pct']}")
    w = R["walk_forward"]
    print(f"walk-forward alpha {w['alpha_bp_per_day']:.2f} bp/day, t {w['t']:.2f}, p {w['p_block_bootstrap']:.3f} (random picks {w['random_picks_alpha_bp']:.2f})")
    print(f"report: {d / 'study' / 'report.json'}")
    return 0


def _report(args: argparse.Namespace, cfg: Config) -> int:
    d = _dir(args)
    ideas = load_ideas(d / args.out)
    if ideas.empty:
        raise ResearchError(f"no idea tables in {d / args.out}: run `uqai research run` first")
    rep = build_report(ideas, SCENARIOS, BASE_TIER, is_frac=args.is_frac)
    (d / f"{args.out}_report.json").write_text(json.dumps(rep, indent=1))
    md = report_markdown(rep)
    (d / f"{args.out}_report.md").write_text(md)
    print(md)
    return 0


def cmd_research(args: argparse.Namespace, cfg: Config) -> int:
    from ..cli import CliError
    try:
        if args.action == "prepare":
            return asyncio.run(_prepare(args, cfg))
        if args.action == "derivs":
            return asyncio.run(_derivs(args, cfg))
        if args.action == "longdata":
            return asyncio.run(_longdata(args, cfg))
        if args.action == "horizon":
            return _horizon(args, cfg)
        if args.action == "run":
            return _run(args, cfg)
        if args.action == "report":
            return _report(args, cfg)
    except ResearchError as e:
        raise CliError(str(e)) from e
    raise CliError(f"unknown research action {args.action!r}")


def add_parser(sub: Any) -> None:
    s = sub.add_parser("research", help="etude de strategies V2 sur historique reel (univers, derives, entonnoir, verdicts par strategie)")
    s.add_argument("--dir", default="var/research", help="dossier de travail (non versionne)")
    rs = s.add_subparsers(dest="action", required=True)
    p = rs.add_parser("prepare", help="univers Kraken + historique reel -> paires retenues avec raisons d'exclusion")
    p.add_argument("--venue", default="bitvavo", choices=("bitvavo", "coinbase"), help="source des bougies (Kraken n'en sert que 720)")
    p.add_argument("--days", type=int, default=365)
    p.add_argument("--top", type=int, default=22, help="nombre de paires les plus liquides a telecharger")
    p.add_argument("--max-symbols", type=int, default=14, help="taille maximale de l'univers retenu")
    rs.add_parser("derivs", help="funding / open interest / liquidations reels (Kraken Futures, public)").add_argument("--days", type=int, default=365)
    ld = rs.add_parser("longdata", help="bougies 4h/8h/12h/1d natives sur tout l'historique (etude horizons longs)")
    ld.add_argument("--top", type=int, default=30)
    hz_ = rs.add_parser("horizon", help="etude quantitative horizons 4h..1j (grille, holdout, walk-forward, regimes, couts, marche aleatoire)")
    hz_.add_argument("--null-seeds", type=int, default=0, help="nombre de marches melangees pour mesurer le taux de faux positifs (0 = sauter)")
    hz_.add_argument("--quick", action="store_true", help="sans balayage des couts, stops et cohortes")
    hz_.add_argument("--boot", type=int, default=2000)
    hz_.add_argument("--jobs", type=int, default=4)
    hz_.add_argument("--dev-end", default="2024-07-01", help="debut de la fenetre de validation finale (tout ce qui precede sert au developpement)")
    r = rs.add_parser("run", help="tables d'idees par paire et horizon (long)")
    r.add_argument("--venue", default="bitvavo")
    r.add_argument("--tfs", default="15m,1h,4h")
    r.add_argument("--jobs", type=int, default=4)
    r.add_argument("--through", type=float, default=0.0, help="un ordre limite n'est execute que si le prix le traverse de cette fraction (ex. 0.0005)")
    r.add_argument("--out", default="ideas")
    r.add_argument("--maker-fee", type=float, default=0.0025)
    r.add_argument("--taker-fee", type=float, default=0.0040)
    q = rs.add_parser("report", help="verdicts par strategie et horizon sous chaque scenario de frais")
    q.add_argument("--out", default="ideas")
    q.add_argument("--is-frac", type=float, default=0.6, help="part du temps utilisee comme echantillon d'apprentissage (le reste est hors echantillon)")
    s.set_defaults(fn=cmd_research)
