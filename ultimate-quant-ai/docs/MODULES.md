# Documentation des modules

Correspondance entre les **23 modules du cahier des charges** et le code (`src/uqai/`). Chaque module est indépendant
et testé séparément ; le statut détaillé de chaque fonction est dans [`FEATURE-MATRIX.md`](FEATURE-MATRIX.md).

| # | Module du cahier des charges | Code | Tests |
|---|---|---|---|
| 1 | Market Data Engine | `ops/runtime.py` (`MarketFeed`), `ops/universe.py`, `data/history.py`, `timeframes.py` | `test_runtime`, `test_history`, `test_data` |
| 2 | Data Quality Engine | `data/quality.py` | `test_data`, `test_quality_spot_derivs` |
| 3 | Technical Analysis Engine | `analysis/` (indicators, price_action, structure, advanced, mtf, regime), `analyzer.py`, `snapshot.py` | `test_analysis`, `test_cycle_backtest` |
| 4 | Fundamental Analysis Engine | `news.py` | `test_news` |
| 5 | Order Flow Engine | `analysis/orderflow.py`, `ops/flow.py` | `test_analysis`, `test_flow` |
| 6 | Market Regime Engine | `analysis/regime.py` | `test_analysis` |
| 7 | Multi-Strategy Engine | `strategies/` (13 stratégies), `brains.py` (arène des 4 « cerveaux ») | `test_strategies`, `test_selection` |
| 8 | Strategy Portfolio Allocator | `allocator.py` | `test_allocator` |
| 9 | AI & Quant Engine | `ml/` (features, modèle de qualité de signal), `outcomes.py`, `backtest/research.py` | `test_ml_quality` |
| 10 | Decision Engine | `decision.py`, `ranking.py`, `adaptive.py`, `scanner.py` | `test_decision`, `test_selection`, `test_scanner` |
| 11 | Portfolio Management Engine | `portfolio.py` | `test_portfolio` |
| 12 | Money Management Engine | `risk/engine.py` (`size_and_validate`), `costs.py` | `test_risk` |
| 13 | Adaptive Risk Engine | `risk/engine.py` (`assess_mode`), `risk/rules.py`, `adaptive.py` | `test_risk`, `test_selection` |
| 14 | Execution Quality Engine | `execution/quality.py` | `test_quality_spot_derivs` |
| 15 | Execution Engine | `execution/engine.py`, `execution/spot.py`, `execution/derivatives.py` | `test_execution`, `test_quality_spot_derivs` |
| 16 | Exchange Connector Manager | `exchanges/` (`base.py` = port, `kraken.py`, `public_venues.py`, `paper.py`), `ops/factory.py` | `test_kraken`, `test_exchange_sim`, `test_factory` |
| 17 | Learning Engine | `learning/` (review, engine, registry, drift) | `test_learning` |
| 18 | Backtesting Engine | `backtest/` (engine, metrics, walkforward, validation, montecarlo, stress, research) | `test_cycle_backtest`, `test_walkforward_stress` |
| 19 | Simulation Engine | `exchanges/paper.py` (venue **simulée**, jamais présentée comme une vraie), `synthetic.py` (tests uniquement) | `test_exchange_sim` |
| 20 | Operational Resilience Engine | `ops/runtime.py`, `ops/lock.py`, `ops/commands.py`, réconciliation (`portfolio.py`, `execution/engine.py`), `risk/killswitch.py` | `test_runtime`, `test_portfolio`, `test_execution`, `test_commands` |
| 21 | Monitoring & Alerting | alertes internes (`Runtime.alert` → base + tableau de bord), `/healthz`, `/metrics` (format Prometheus), `uqai health` | `test_runtime`, `test_api` |
| 22 | Trading Journal | `journal.py`, `data/db.py` | `test_cycle_backtest`, `test_api` |
| 23 | Personal Control Interface | `api/app.py`, `api/static/index.html`, `cli.py` | `test_api`, `test_cli` |

## Règles de dépendance (appliquées par `tests/test_architecture.py`)

```
strategies  → analysis, snapshot, types, timeframes, config        (jamais exchange, coffre, risque)
analysis    → config, timeframes, types
risk        → config, costs, data, derivs_math, types              (jamais stratégies, ml, learning, brains)
api         → config, data, security, types, risk.killswitch, ops.paths   (jamais exchanges, execution, ops.factory)
adaptateurs concrets (kraken, public_venues) : importés seulement par exchanges, ops, cli, execution, cycle, backtest
uqai.security (coffre) : importé seulement par api/app.py, cli.py, ops/factory.py
```

## Chaque module en bref

### Données
* **`MarketFeed`** — bougies *closes* par symbole et timeframe, re-téléchargées seulement quand une nouvelle bougie a pu
  se clore. Un échec garde la dernière donnée bonne ; le contrôle de fraîcheur de l'`Analyzer` bloque ensuite les entrées.
* **`UniverseManager` / `scanner.py`** — construit l'univers à partir des instruments réellement accessibles chez
  l'exchange ; exclut liquidité/spread/historique insuffisants et les **nouvelles cotations** (quarantaine
  `new_listing_quarantine_days`, 14 j par défaut) ; classe le mouvement par phase (début, confirmation, accélération
  avancée, épuisement possible, retournement possible) et n'achète jamais « parce que ça a déjà beaucoup monté ».
* **`data/quality.py`** — détecte trous, doublons, prix incohérents, bougies incomplètes, retards, anomalies de volume,
  divergences entre fournisseurs. **N'invente jamais** une donnée ; en cas de doute il **bloque** les entrées du symbole.
* **`data/history.py`** — télécharge l'historique profond (Bitvavo / Coinbase, car Kraken ne sert que 720 bougies) et
  reconstruit les timeframes supérieurs par agrégation exacte.

### Analyse
* **`analysis/indicators.py`** — RSI, StochRSI, MACD, EMA 9/20/50/100/200, SMA, ADX, ATR, Bollinger, Keltner, VWAP,
  volume moyen / relatif. Tous **causaux** (la valeur en ligne *i* ne dépend que des lignes ≤ *i*), paramètres dans `[ind]`.
* **`analysis/structure.py`** — pivots confirmés, HH/HL/LH/LL, BOS, CHoCH, plus hauts/bas égaux, balayages de liquidité.
* **`analysis/advanced.py`** — FVG, order blocks, offre/demande, Fibonacci, profil de volume (POC, VAH, VAL), indice
  Wyckoff (**partiel**), divergence accumulation/distribution.
* **`analysis/mtf.py`** — vues par timeframe « as-of » (sans regard vers le futur) ; les groupes micro/signal/macro comptent
  comme **une** confirmation chacun : des timeframes corrélés ne sont pas des confirmations indépendantes.
* **`analysis/regime.py`** — régime explicable (tendance haussière/baissière, latéral, forte/faible volatilité,
  compression, expansion, désordre, liquidité faible) avec confiance, date de détection, durée et historique.
* **`analysis/orderflow.py` + `ops/flow.py`** — déséquilibre du carnet (OBI), déséquilibre de flux, CVD, delta, absorption,
  slippage estimé. Un carnet périmé ou croisé est écarté. **Instantané REST à chaque cycle, pas un flux.**
* **`news.py`** — calendrier économique (JSON manuel), titres RSS publics (aucun flux configuré par défaut), détection de
  choc de prix soudain → **blackout** des nouvelles entrées. Extractif et déterministe : pas de LLM.

### Décision
* **`strategies/`** — 13 stratégies qui produisent des `Signal` normalisés (actif, direction, stratégie, timeframe, zone
  d'entrée, stop, cibles, confiance, invalidation, justification, horodatage, qualité des données). `order_flow`,
  `liquidation_cascade`, `funding_rate`, `open_interest` déclarent leurs données (`requires`) et restent **muettes**
  tant que la donnée réelle n'existe pas.
* **`brains.py`** — quatre cerveaux (technique, momentum-volume, order flow, quantitatif) comparés par régime ; leur
  corrélation est mesurée et leurs votes **ne sont pas additionnés comme s'ils étaient indépendants**.
* **`allocator.py`** — états PROBATION → VALIDATED, SUSPENDED, DISABLED ; ne bouge pas sans échantillon suffisant ;
  n'augmente jamais le risque après quelques gains. PROBATION = paper uniquement.
* **`ranking.py`** — score d'opportunité mesurable (qualité, MTF, momentum, volume, liquidité, structure, RR net,
  coûts, régime, fiabilité de la stratégie, corrélation avec l'existant). **Un score n'est pas une probabilité.**
  Chaque rejet a une raison explicite.
* **`adaptive.py`** — passe entre CONSERVATIVE / NORMAL / HIGH_OPPORTUNITY / DEFENSIVE à partir de grandeurs mesurées
  uniquement ; chaque changement est expliqué et journalisé.
* **`decision.py`** — seule autorité de décision (LONG / SHORT / CLOSE / REDUCE / HOLD / NO_TRADE) ; cooldown après une
  perte, anti flip-flop, plafond de trades par jour, edge net de coûts obligatoire.

### Risque et exécution
* **`risk/engine.py`** — dimensionne à partir du **risque réel jusqu'au stop**, frais, spread, slippage, exposition,
  corrélation, contraintes de l'instrument ; refuse si les limites sont impossibles à respecter (typiquement : 300 €
  + minimum d'ordre). Modes DEFENSIVE / NORMAL / OPPORTUNITY / HALT ; OPPORTUNITY ne franchit jamais un plafond.
* **`risk/killswitch.py`** — fichier d'arrêt ; politiques `block_only` / `cancel_entries` / `flatten` ; réinitialisation
  humaine uniquement (note + confirmation typée).
* **`execution/engine.py`** — identifiants clients uniques, idempotence, ordres `UNKNOWN` résolus par requête, fills
  partiels, annulation/remplacement, stops attachés, réconciliation périodique, gestion des positions manuelles
  (détectées comme « non gérées »).
* **`execution/quality.py`** — coût attendu avant l'ordre (spread, profondeur, slippage, frais), analyse après (prévu vs
  exécuté) ; refuse un trade dont les coûts détruisent l'avantage.
* **`execution/derivatives.py`** — portes d'accès, prix de liquidation, funding. **Paper uniquement** (réel BLOQUÉ).
* **`portfolio.py`** — grand livre interne vérifié contre l'exchange ; si l'état est incertain, **aucune décision**.

### Apprentissage et validation
* **`learning/`** — revue post-trade (qualité de la décision ≠ résultat), erreurs récurrentes, hypothèses, challenger,
  registre versionné avec rollback, détection de dérive. Surface ajustable étroite (ADR-7).
* **`ml/quality.py`** — modèle de qualité de signal calibré, évalué hors échantillon, **veto uniquement**.
* **`backtest/`** — rejoue des bougies *closes* à travers le même `TradingCycle` ; frais/spread/slippage ; walk-forward,
  validation croisée purgée avec embargo, Monte Carlo, tests de stress, mesures nettes de coûts.

### Exploitation
* **`ops/runtime.py`** — la boucle longue durée : démarrage avec réconciliation, cycles, arrêt propre (SIGTERM), file de
  commandes opérateur, alertes. **`ops/lock.py`** : un seul bot par dossier de données.
* **`security.py`** — coffre chiffré (clé dérivée par scrypt, chiffrement Fernet/AES), masquage des secrets dans les logs, jeton API, autorisation live
  à phrase unique.
* **`cli.py`** — voir [`04-LANCEMENT.md`](04-LANCEMENT.md).
* **`api/`** — voir [`05-SECURITE.md`](05-SECURITE.md) pour le modèle de menace.

## Non implémenté (honnêteté)

Serveur Prometheus / tableaux Grafana (seul le point de collecte `/metrics` existe), notifications autres que Telegram (n8n, e-mail, push web), PostgreSQL / TimescaleDB / Redis, trading réel Coinbase
Advanced et Bitvavo, connecteur de dérivés réels, flux WebSocket des exchanges, résumeur d'actualités par LLM. Voir
[`FEATURE-MATRIX.md`](FEATURE-MATRIX.md).
