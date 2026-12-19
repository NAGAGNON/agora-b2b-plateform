"""Configuration. Defaults are conservative and sized for a ~300 EUR account.

`RiskLimits` is frozen and fingerprinted: it can only be changed by the operator editing the TOML
file by hand. Nothing in `uqai.learning`, `uqai.ml`, `uqai.strategies` may import a setter for it
(enforced by tests/test_architecture.py).
"""
from __future__ import annotations

import dataclasses
import hashlib
import json
import tomllib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .types import TF_SECONDS


class ConfigError(ValueError):
    pass


@dataclass(frozen=True)
class RiskLimits:
    # --- per trade ---
    risk_per_trade_pct: float = 0.25          # base risk, % of equity
    risk_ordinary_cap_pct: float = 0.50       # ordinary ceiling
    risk_hard_cap_pct: float = 0.75           # absolute ceiling, never exceeded in any mode
    # --- aggregates ---
    max_open_risk_pct: float = 1.00           # sum of money-at-risk over open positions
    max_risk_per_asset_pct: float = 0.60
    max_gross_exposure_pct: float = 100.0     # notional / equity (no leverage by default)
    max_exposure_per_asset_pct: float = 50.0
    max_positions: int = 3
    max_leverage: float = 1.0
    max_correlated_positions: int = 2         # positions inside one correlation cluster
    correlation_cluster_threshold: float = 0.75
    # --- loss limits ---
    daily_loss_limit_pct: float = 1.50
    weekly_loss_limit_pct: float = 4.00
    drawdown_review_pct: float = 5.00         # -> DEFENSIVE and risk scaled down
    drawdown_halt_pct: float = 10.00          # -> HALT, manual reset required
    # --- data / operations ---
    max_data_age_s: float = 90.0
    max_spread_pct: float = 0.30
    max_slippage_pct: float = 0.35
    extreme_vol_atr_pct: float = 6.0          # 1h ATR as % of price above which new entries stop
    max_consecutive_errors: int = 5
    min_cash_buffer_pct: float = 2.0          # keep this share of equity unallocated (fees, rounding)
    # --- cost gates (small accounts live or die here) ---
    min_net_rr: float = 1.5                   # (reward - costs) / (risk + costs)
    max_cost_to_reward: float = 0.35          # round-trip cost / reward distance
    max_cost_to_risk: float = 0.60            # round-trip cost / stop distance: a stop thinner than the costs is not a stop
    min_order_notional_eur: float = 5.0
    min_liq_distance_mult: float = 3.0        # derivatives: liquidation must be >= this many stop distances away
    derivatives_capital_pct: float = 20.0     # max share of equity usable as derivative margin; spot capital never covers it

    def fingerprint(self) -> str:
        return hashlib.sha256(json.dumps(dataclasses.asdict(self), sort_keys=True).encode()).hexdigest()[:16]

    def validate(self) -> None:
        if not (0 < self.risk_per_trade_pct <= self.risk_ordinary_cap_pct <= self.risk_hard_cap_pct <= 2.0):
            raise ConfigError("risk percentages must satisfy 0 < base <= ordinary cap <= hard cap <= 2")
        if self.max_leverage < 1 or self.max_leverage > 5:
            raise ConfigError("max_leverage must be within [1, 5]")
        if self.daily_loss_limit_pct <= 0 or self.drawdown_halt_pct <= self.drawdown_review_pct:
            raise ConfigError("drawdown_halt_pct must exceed drawdown_review_pct")
        if self.max_positions < 1:
            raise ConfigError("max_positions must be >= 1")
        if not (0.0 <= self.derivatives_capital_pct <= 50.0):
            raise ConfigError("derivatives_capital_pct must be within [0, 50]")


@dataclass
class IndicatorParams:
    rsi: int = 14
    stoch_rsi: int = 14
    stoch_k: int = 3
    stoch_d: int = 3
    macd_fast: int = 12
    macd_slow: int = 26
    macd_signal: int = 9
    emas: tuple[int, ...] = (9, 20, 50, 100, 200)
    smas: tuple[int, ...] = (20, 50, 200)
    adx: int = 14
    atr: int = 14
    bb: int = 20
    bb_std: float = 2.0
    kc: int = 20
    kc_atr: int = 10
    kc_mult: float = 1.5
    vol_ma: int = 20
    donchian: int = 20
    swing_k: int = 3                  # bars on each side to confirm a pivot
    fvg_min_atr: float = 0.15
    impulse_atr: float = 1.2


@dataclass
class UniverseConfig:
    quote_currencies: tuple[str, ...] = ("EUR",)
    min_quote_volume_24h: float = 500_000.0
    max_spread_pct: float = 0.20
    min_history_candles_1h: int = 400
    exclude_bases: tuple[str, ...] = ("USDT", "USDC", "DAI", "EURT", "PYUSD", "USDG", "EURC", "EURQ", "TUSD", "USD1")
    watchlist: tuple[str, ...] = ("BTC/EUR", "ETH/EUR", "SOL/EUR", "XRP/EUR", "DOGE/EUR")
    max_deep_symbols: int = 6          # symbols that get full MTF analysis each cycle
    max_scan_symbols: int = 40         # symbols touched by the cheap tier
    new_listing_quarantine_days: int = 14


@dataclass
class CostConfig:
    # Fee defaults = Kraken base tier. ALWAYS verify on your own account (fee schedule changes by volume).
    maker_fee: float = 0.0025
    taker_fee: float = 0.0040
    default_slippage_bps: float = 4.0
    funding_interval_h: float = 8.0
    stop_slippage_bps: float = 12.0   # stops fill worse than limits: pessimistic by design


@dataclass
class AdaptiveConfig:
    min_dwell_s: float = 1800.0
    dd_defensive_pct: float = 5.0
    daily_loss_defensive_frac: float = 0.6      # fraction of the daily loss limit
    vol_extreme_pctile: float = 0.97
    vol_high_pctile: float = 0.75
    high_quality_score: float = 70.0
    min_high_quality_for_high_opp: int = 3
    min_high_quality_for_normal: int = 1
    max_median_spread_pct: float = 0.15
    max_avg_corr_for_high_opp: float = 0.85
    consecutive_loss_defensive: int = 4
    rolling_trades: int = 20
    cost_to_move_max: float = 0.5
    # PAPER / RESEARCH only: "high_opportunity" pins that mode instead of letting the measured criteria choose it. It never overrides
    # DEFENSIVE (losses, extreme volatility, bad data still stop new entries) and never touches a risk limit. Refused if real orders are enabled.
    forced_mode: str = ""


@dataclass
class ValidationConfig:
    """Gates a strategy must pass before it can trade REAL money. Deliberately strict."""
    min_oos_trades: int = 30
    min_paper_trades: int = 30
    min_net_expectancy_r: float = 0.05
    min_profit_factor: float = 1.15
    min_prob_positive: float = 0.80         # bootstrap P(expectancy > 0)
    max_drawdown_r: float = 8.0
    degrade_window: int = 20
    degrade_expectancy_r: float = -0.15
    explore_risk_pct: float = 0.15          # paper-only risk for PROBATION strategies


@dataclass
class NewsConfig:
    blackout_before_min: int = 30
    blackout_after_min: int = 60
    shock_sigma: float = 6.0                # 1-min return z-score that triggers an unscheduled blackout
    shock_blackout_min: int = 15
    rss_feeds: tuple[str, ...] = ()
    calendar_file: str = "config/events.json"


@dataclass
class LiveConfig:
    spot_enabled: bool = False               # master switch for real spot orders
    derivatives_enabled: bool = False        # real derivatives: OFF by default, extra gates
    authorization_ttl_h: float = 72.0
    derivatives_jurisdiction_confirmed: bool = False   # the human states that derivatives are legal for them and their account is eligible


@dataclass
class RuntimeConfig:
    data_dir: str = "var"
    exchange: str = "kraken"
    cycle_s: float = 60.0
    wake_on_bar_close: bool = True           # also run a cycle right after every candle closes, so a signal is seen ~1.5 s after its bar, not up to cycle_s later
    bar_close_grace_s: float = 1.5           # the exchange needs a moment to publish the closed candle
    reconcile_every_s: float = 120.0
    entry_ttl_s: float = 120.0               # limit entries are cancelled after this
    max_chase_bps: float = 15.0
    starting_equity_paper: float = 300.0
    timeframes: tuple[str, ...] = ("5m", "15m", "1h", "4h")     # fetched per symbol; 15m and 1h are mandatory (see validate)
    candles_per_tf: int = 720                                    # Kraken serves at most 720 candles per call
    order_timeout_s: float = 15.0                                # HTTP timeout of the Kraken adapter (a timeout on a write = outcome UNKNOWN)
    use_derivs_data: bool = True                # real funding / open-interest / liquidation stats (Kraken Futures public data) for PAPER / RESEARCH only
    use_websocket: bool = True                                   # Kraken public WebSocket for quotes / book / tape (REST fallback when it is stale or down)
    ws_stale_s: float = 20.0                                     # a websocket quote / book / tape older than this is never used
    api_host: str = "127.0.0.1"
    api_port: int = 8787
    auto_learn: bool = True                                       # PAPER / RESEARCH only: the robot tests its own correction ideas and adopts the ones that hold up (learning/auto.py)
    auto_learn_every_s: float = 6 * 3600.0                        # how often it does so
    memory_enabled: bool = True                                   # keep every closed candle the robot sees (data/memory.py), so its learning has months of evidence, not days
    memory_symbols: int = 12                                      # how many watched symbols are remembered
    memory_keep_days: float = 60.0                                # older candles are pruned
    auto_learn_days: float = 30.0                                 # how much remembered history the autonomous learner judges on (plus the indicator warm-up)
    auto_learn_max_symbols: int = 6                               # each symbol costs about 5 s of CPU per simulated run: keep the robot responsive
    paper_venue: str = "internal"                                 # PAPER / RESEARCH only: "internal" (PaperExchange) or "kraken-cli" (official CLI paper account, see [cli_paper])


    def validate(self) -> None:
        bad = [t for t in self.timeframes if t not in TF_SECONDS]
        if bad:
            raise ConfigError(f"unknown timeframes {bad}: use some of {list(TF_SECONDS)}")
        if len(set(self.timeframes)) != len(self.timeframes):
            raise ConfigError("runtime.timeframes contains duplicates")
        missing = [t for t in ("15m", "1h") if t not in self.timeframes]
        if missing:
            raise ConfigError(f"runtime.timeframes must include {missing}: the analyzer needs them to produce a tradable snapshot")
        if not (250 <= self.candles_per_tf <= 720):
            raise ConfigError("runtime.candles_per_tf must be within [250, 720] (indicators need history; Kraken serves at most 720)")
        if not (2.0 <= self.order_timeout_s <= 60.0):
            raise ConfigError("runtime.order_timeout_s must be within [2, 60] seconds")
        if not (5.0 <= self.ws_stale_s <= 120.0):
            raise ConfigError("runtime.ws_stale_s must be within [5, 120] seconds")
        if not (1 <= self.memory_symbols <= 40) or not (1 <= self.auto_learn_max_symbols <= 12) or self.memory_keep_days < self.auto_learn_days + 12 or self.auto_learn_days < 7:
            raise ConfigError("runtime memory settings: memory_symbols 1-40, auto_learn_max_symbols 1-12, auto_learn_days >= 7, memory_keep_days >= auto_learn_days + 12")
        if self.auto_learn_every_s < 600:
            raise ConfigError("runtime.auto_learn_every_s must be at least 600 seconds (it runs a full re-simulation)")
        if self.paper_venue not in ("internal", "kraken-cli"):
            raise ConfigError('runtime.paper_venue must be "internal" or "kraken-cli"')
        if self.cycle_s < 5:
            raise ConfigError("runtime.cycle_s must be >= 5 seconds (exchange rate limits)")


@dataclass
class NotifyConfig:
    """Notifications (processus separe `uqai notify`). Aucun parametre de trading ici : ne touche ni au moteur, ni au Risk Engine."""
    poll_s: float = 15.0                       # frequence de lecture de la base du robot (lecture seule)
    report_hour: int = 21                      # heure locale du bilan quotidien
    timezone: str = "Europe/Paris"
    down_after_s: float = 0.0                  # 0 = automatique : max(3 x runtime.cycle_s, 180 s), comme le tableau de bord
    stale_data_after_s: float = 180.0          # donnees inutilisables de facon continue avant d'alerter
    connection_errors: int = 3                 # cycles du robot en echec consecutifs avant d'alerter
    retry_schedule_s: tuple[float, ...] = (30.0, 120.0, 600.0, 3600.0, 3600.0, 3600.0)   # delais avant chaque nouvelle tentative ; au-dela : "non envoyee"
    max_age_h: float = 6.0                     # une notification plus vieille n'est plus envoyee (elle serait trompeuse)
    critical_max_age_h: float = 24.0
    min_interval_s: float = 1.1                # Telegram : environ 1 message par seconde et par conversation
    max_per_tick: int = 8

    def validate(self) -> None:
        if not (0 <= self.report_hour <= 23):
            raise ConfigError("notify.report_hour must be within [0, 23]")
        if not (1.0 <= self.poll_s <= 600.0):
            raise ConfigError("notify.poll_s must be within [1, 600]")
        if not self.retry_schedule_s or any(x < 1 for x in self.retry_schedule_s):
            raise ConfigError("notify.retry_schedule_s must hold at least one delay >= 1 s")
        if self.connection_errors < 1 or self.max_per_tick < 1:
            raise ConfigError("notify.connection_errors and notify.max_per_tick must be >= 1")


@dataclass
class CliPaperConfig:
    """EXECUTION parameters of the Kraken CLI paper venue (runtime.paper_venue = "kraken-cli"). Nothing here is reachable by strategies, models or the
    learning engine; the slippage in particular is set here and only here. Paper only: there is no key, no live switch and no promotion."""
    binary: str = ""                         # absolute path of the kraken binary YOU installed (never searched on PATH)
    binary_sha256: str = ""                  # pinned SHA-256 of that file: a different file is refused (run `sha256sum <binary>`)
    cli_version: str = "0.6.0"               # pinned `kraken --version`
    workspace: str = "uqai_cli_paper"        # the CLI's isolated paper account; its mode must be "paper"
    home_dir: str = ""                       # dedicated HOME of the CLI (empty = <data_dir>/kraken_cli_home); must hold no credential
    capital: float = 300.0
    currency: str = "EUR"
    maker_fee: float = 0.0025                # Kraken base tier; the real tier of your account is NOT read (that would need a key)
    taker_fee: float = 0.0040
    slippage_rate: float = 0.0005            # 0.05 % per side on market orders, on top of the real spread
    call_timeout_s: float = 15.0
    stop_slippage_bps: float = 12.0          # model price of an emulated stop that fires (same default as the internal PaperExchange)
    max_quote_age_s: float = 90.0            # an older quote does not count as a observation: the emulated stop is then "blind"
    safety_grace_s: float = 300.0            # blind for this long -> the position is closed in simulation (an unwatched stop protects nothing)

    def validate(self) -> None:
        if not (0.0 <= self.slippage_rate <= 0.01):
            raise ConfigError("cli_paper.slippage_rate must be within [0, 0.01]")
        for k in ("maker_fee", "taker_fee"):
            if not (0.0 <= getattr(self, k) <= 0.01):
                raise ConfigError(f"cli_paper.{k} must be within [0, 0.01]")
        if self.capital <= 0 or self.currency != "EUR":
            raise ConfigError("cli_paper: the simulated account is a positive capital in EUR")
        if not (2.0 <= self.call_timeout_s <= 60.0):
            raise ConfigError("cli_paper.call_timeout_s must be within [2, 60] seconds")
        if not (0.0 <= self.stop_slippage_bps <= 200.0):
            raise ConfigError("cli_paper.stop_slippage_bps must be within [0, 200]")
        if not (10.0 <= self.max_quote_age_s <= 600.0) or not (30.0 <= self.safety_grace_s <= 3600.0):
            raise ConfigError("cli_paper.max_quote_age_s must be within [10, 600] and safety_grace_s within [30, 3600]")
        if not self.workspace.replace("_", "").replace("-", "").isalnum() or self.workspace == "default":
            raise ConfigError("cli_paper.workspace must be a plain name (letters, digits, - and _), not 'default'")


@dataclass
class LabConfig:
    """LABORATOIRE (papier uniquement) : le robot trade beaucoup en simulation pour apprendre vite. Il ne change AUCUNE limite du Risk Engine
    (risque par trade, perte journaliere, drawdown, nombre maximal de positions) ni la protection contre les donnees perimees : il assouplit seulement les
    freins de FREQUENCE de la couche de decision. Refuse des que le trading reel est active."""
    enabled: bool = False
    min_score: float = 45.0                   # remplace le score minimal du mode adaptatif (jamais plus haut que lui)
    cooldown_after_loss_s: float = 120.0      # defaut hors laboratoire : 3600
    cooldown_after_win_s: float = 60.0        # defaut hors laboratoire : 900
    max_entries_per_symbol_day: int = 30      # defaut hors laboratoire : 3
    skip_expectancy_gate: bool = True         # papier : on teste aussi des idees dont l'esperance n'est pas encore connue (risque reduit "exploratoire")

    def validate(self) -> None:
        if not (0.0 <= self.min_score <= 100.0):
            raise ConfigError("lab.min_score must be within [0, 100]")
        if not (0.0 <= self.cooldown_after_loss_s <= 86_400.0) or not (0.0 <= self.cooldown_after_win_s <= 86_400.0):
            raise ConfigError("lab cooldowns must be within [0, 86400] seconds")
        if not (1 <= self.max_entries_per_symbol_day <= 500):
            raise ConfigError("lab.max_entries_per_symbol_day must be within [1, 500]")


@dataclass
class Config:
    risk: RiskLimits = field(default_factory=RiskLimits)
    ind: IndicatorParams = field(default_factory=IndicatorParams)
    universe: UniverseConfig = field(default_factory=UniverseConfig)
    costs: CostConfig = field(default_factory=CostConfig)
    adaptive: AdaptiveConfig = field(default_factory=AdaptiveConfig)
    validation: ValidationConfig = field(default_factory=ValidationConfig)
    news: NewsConfig = field(default_factory=NewsConfig)
    live: LiveConfig = field(default_factory=LiveConfig)
    runtime: RuntimeConfig = field(default_factory=RuntimeConfig)
    cli_paper: CliPaperConfig = field(default_factory=CliPaperConfig)
    notify: NotifyConfig = field(default_factory=NotifyConfig)
    lab: LabConfig = field(default_factory=LabConfig)
    strategies: dict[str, dict[str, Any]] = field(default_factory=dict)
    source: str = "defaults"

    def data_path(self, *parts: str) -> Path:
        p = Path(self.runtime.data_dir).joinpath(*parts)
        p.parent.mkdir(parents=True, exist_ok=True)
        return p


def _merge(dc: Any, data: dict[str, Any], section: str) -> Any:
    names = {f.name: f for f in dataclasses.fields(dc)}
    kwargs = {}
    for k, v in data.items():
        if k not in names:
            raise ConfigError(f"unknown key [{section}] {k}")
        cur = getattr(dc, k)
        kwargs[k] = tuple(v) if isinstance(cur, tuple) else v
    return dataclasses.replace(dc, **kwargs)


def load_config(path: str | Path | None = None) -> Config:
    cfg = Config()
    if path is None:
        cfg.risk.validate()
        cfg.runtime.validate()
        return cfg
    raw = tomllib.loads(Path(path).read_text(encoding="utf-8"))
    sections = {"risk": "risk", "ind": "ind", "universe": "universe", "costs": "costs", "adaptive": "adaptive",
                "validation": "validation", "news": "news", "live": "live", "runtime": "runtime", "cli_paper": "cli_paper", "notify": "notify", "lab": "lab"}
    for sec, attr in sections.items():
        if sec in raw:
            setattr(cfg, attr, _merge(getattr(cfg, attr), raw[sec], sec))
    cfg.strategies = {k: dict(v) for k, v in raw.get("strategies", {}).items()}
    unknown = set(raw) - set(sections) - {"strategies"}
    if unknown:
        raise ConfigError(f"unknown config sections: {sorted(unknown)}")
    if cfg.adaptive.forced_mode not in ("", "high_opportunity"):
        raise ConfigError('adaptive.forced_mode must be "" or "high_opportunity"')
    if cfg.adaptive.vol_extreme_pctile > 1.0 and (cfg.live.spot_enabled or cfg.live.derivatives_enabled):
        raise ConfigError("adaptive.vol_extreme_pctile above 1.0 disables the extreme-volatility protection: it is for PAPER only and cannot be combined with live.spot_enabled / live.derivatives_enabled")
    if cfg.adaptive.forced_mode and (cfg.live.spot_enabled or cfg.live.derivatives_enabled):
        raise ConfigError("adaptive.forced_mode is for PAPER only: it cannot be combined with live.spot_enabled / live.derivatives_enabled")
    cfg.lab.validate()
    if cfg.lab.enabled and (cfg.live.spot_enabled or cfg.live.derivatives_enabled):
        raise ConfigError("lab.enabled is for PAPER only: it cannot be combined with live.spot_enabled / live.derivatives_enabled")
    cfg.risk.validate()
    cfg.runtime.validate()
    cfg.cli_paper.validate()
    cfg.notify.validate()
    cfg.source = str(path)
    return cfg
