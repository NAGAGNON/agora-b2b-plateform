# Architecture

Ce document explique **comment le bot est construit** et **pourquoi** certains choix s'écartent de ce que vous aviez
suggéré. Les écarts sont assumés et listés dans la section « Décisions d'architecture ».

## 1. Deux processus, une base, un fichier d'arrêt

```
┌──────────────────────────── processus 1 : uqai run ────────────────────────────┐
│  Runtime (boucle ~60 s)                                                          │
│   univers → bougies (REST) → qualité des données → analyse multi-timeframe       │
│   → stratégies → cerveaux → allocateur → classement → mode adaptatif             │
│   → DÉCISION → RISK ENGINE → qualité d'exécution → EXECUTION ENGINE → adapter   │
│   → portefeuille (réconcilié) → journal → apprentissage (périodique)             │
│  Seul processus qui détient les clés et parle à l'exchange.                      │
└───────────────┬───────────────────────────────────────────────┬─────────────────┘
                │ écrit : snapshots (kv), journal, ordres,      │ lit : fichier KILL
                │ trades, alertes, audit                        │ (lu à chaque cycle ET avant chaque ordre)
         ┌──────▼───────────────────────────────────────────────▼──────┐
         │  data_dir/ : uqai.db (SQLite WAL) · KILL · coffre chiffré   │
         └──────▲───────────────────────────────────────────────▲──────┘
                │ lit les snapshots ; écrit seulement :         │ écrit : KILL
                │ drapeaux de contrôle, audit, autorisation live │
┌───────────────┴──────────── processus 2 : uqai serve ──────────┴─────────────────┐
│  API FastAPI + tableau de bord (un seul fichier HTML). Aucune clé, aucun appel   │
│  exchange. Si ce processus tombe, le bot continue ; si le bot tombe, l'arrêt     │
│  d'urgence marche encore.                                                        │
└────────────────────────────────────────────────────────────────────────────────┘
```

Conséquences voulues :

* **Le tableau de bord ne peut pas passer d'ordre.** Il n'importe aucun code d'exchange (vérifié par
  `tests/test_architecture.py`).
* **Le bouton d'arrêt d'urgence est indépendant du moteur** : il écrit un fichier ; le bot le relit à chaque cycle et
  l'exécuteur le relit avant chaque envoi d'ordre. Un fichier illisible ou corrompu compte comme *actif*.
* Les actions qui doivent agir *dans* le bot (lever un HALT, déclarer un dépôt) passent par une file de commandes
  (`ops/commands.py`) : l'opérateur dépose, le bot applique au cycle suivant, tout est tracé dans `audit`.

## 2. Un seul chemin de code, du marché à l'ordre

`TradingCycle` (`cycle.py`) est **le même code** en paper, en live et en backtest. Seul ce qui alimente l'adapter change
(venue réelle, venue simulée, rejeu de bougies). Un backtest teste donc la vraie chaîne de décision et de risque, pas une
copie simplifiée.

Chaîne d'autorité (de la moins à la plus contraignante) :

| Étape | Peut | Ne peut pas |
|---|---|---|
| Stratégies | proposer un *signal* normalisé | envoyer un ordre, voir une clé ou un adapter |
| Cerveaux / ML / LLM | donner un avis, **abaisser** une probabilité (veto) | autoriser un ordre, relever un risque |
| Decision Engine | décider LONG / SHORT / CLOSE / REDUCE / HOLD / NO_TRADE | contourner le Risk Engine |
| Risk Engine | dimensionner, **refuser**, passer en HALT | être modifié par l'IA ou l'apprentissage (`RiskLimits` est gelé, avec une empreinte) |
| Kill switch | tout bloquer | être désactivé par un modèle ou une stratégie |
| Execution Engine | envoyer, annuler, réconcilier | envoyer un 2ᵉ ordre après un timeout sans interroger l'exchange |

Les news peuvent seulement **bloquer** de nouvelles entrées (« blackout »). Un LLM ne décide jamais d'un ordre, d'une
date ni d'un calcul (leçon confirmée par la vidéo 4-IA : un modèle a mal calculé une date d'échéance) — toute la
chaîne de décision est déterministe.

## 3. Garde-fous structurels (et où ils sont prouvés)

| Invariant | Mécanisme | Test |
|---|---|---|
| Une stratégie n'importe ni exchange ni coffre | tests d'imports | `test_architecture.py` |
| Le Risk Engine n'importe ni stratégies, ni ML, ni apprentissage | tests d'imports | `test_architecture.py` |
| L'API n'importe aucun code d'exchange | tests d'imports | `test_architecture.py` |
| Aucun fichier `.ts/.tsx` dans le dossier du bot (le `tsconfig` racine du dépôt les compilerait) | scan du dossier | `test_architecture.py` |
| Les limites de risque ne changent pas à l'exécution | `RiskLimits` gelé + empreinte | `test_risk.py`, `test_learning.py` |
| Écritures adapter jamais rejouées | `UNKNOWN` puis résolution par requête | `test_execution.py`, `test_kraken.py` |
| Ordre d'entrée = stop de protection attaché | `close[ordertype]=stop-loss` | `test_kraken.py`, `test_execution.py` |
| Clé avec droit de retrait (ou indéterminable) = live bloqué | sonde de permissions | `test_security.py`, `test_kraken.py` |
| Le stop ne peut que se resserrer | validateur de mise à jour de stop | `test_risk.py` |
| Pas de réentrée immédiate après une sortie (anti flip-flop) | cooldown | `test_decision.py` |

## 4. Décisions d'architecture (ADR)

Chaque entrée : contexte → décision → conséquence. Ce sont des **écarts par rapport à votre cahier des charges** ; ils
sont volontaires et réversibles.

### ADR-1 — Couche d'exécution propre plutôt que NautilusTrader
* *Contexte* : le cahier des charges demandait d'évaluer NautilusTrader. Évaluation : adaptateur **Kraken** présent ;
  **pas d'adaptateur Coinbase Advanced ni Bitvavo** ; framework lourd (moteur Rust/Cython, modèle d'événements propre).
* *Décision* : une couche mince derrière un port `ExchangeAdapter` (`exchanges/base.py`), avec idempotence, ordres
  `UNKNOWN`, réconciliation et stops attachés écrits pour ce besoin précis.
* *Conséquence* : plus de code à maintenir chez nous, mais un comportement entièrement testé et lisible ; changer de moteur
  plus tard reste possible (le port est la couture). **Limite** : le chemin Kraken privé n'a été testé que contre un faux
  Kraken, jamais contre un compte réel.

### ADR-2 — SQLite (WAL) plutôt que PostgreSQL/TimescaleDB
* *Contexte* : un seul utilisateur, un seul bot, quelques millions de lignes au plus.
* *Décision* : SQLite en mode WAL, `Database` thread-safe, sauvegarde par l'API de backup SQLite (cohérente à chaud).
* *Conséquence* : zéro service à administrer, sauvegarde = un fichier. Pas de requêtes concurrentes lourdes ni de
  réplication. Le reste du code passe par la classe `Database` (`data/db.py`), ce qui limiterait un éventuel passage à
  PostgreSQL, mais ce chantier n'a pas été fait ni estimé.

### ADR-3 — Tableau de bord : un fichier HTML/JS servi par FastAPI, pas Next.js
* *Contexte* : Next.js était suggéré. Le dépôt hôte est un projet Next.js **sans rapport** ; ajouter une appli Next.js
  imbriquée aurait exposé le bot au build, aux dépendances et au `tsconfig` de ce dépôt.
* *Décision* : une page unique, sans build, sans dépendance JS externe, servie par l'API.
* *Conséquence* : démarrage immédiat, surface d'attaque minimale ; en contrepartie la CSP doit autoriser
  `'unsafe-inline'` (script en ligne) et l'UI est moins « riche » qu'une SPA. L'API pousse l'état à la page par un
  **WebSocket interne** (`/ws`, authentifié par le jeton) ; si le WebSocket tombe, la page retombe sur un sondage toutes
  les 4 s. Ce WebSocket relie l'API au navigateur — il n'a rien à voir avec les flux de l'exchange (ADR-5).

### ADR-4 — scikit-learn (HistGradientBoosting) plutôt que LightGBM / XGBoost / PyTorch
* *Contexte* : le jeu de données de signaux d'un compte de 300 € est petit ; un réseau profond serait du surapprentissage.
* *Décision* : un modèle de qualité de signal (`HistGradientBoostingClassifier`, peu profond, régularisé), calibré
  (régression isotonique s'il y a assez de données, sinon calibration de Platt à 2 paramètres), évalué hors échantillon
  avec validation purgée, qui ne peut **qu'abaisser** une probabilité (veto) — jamais déclencher un trade.
* *Conséquence* : l'infrastructure est testée ; **aucun modèle n'est déployé** tant qu'un historique suffisant n'a pas
  démontré une utilité mesurable hors échantillon.

### ADR-5 — Données de marché par sondage REST, pas de WebSocket exchange
* *Contexte* : cycle d'analyse de 60 s (`runtime.cycle_s`) ; bougies 5m / 15m / 1h / 4h (`runtime.timeframes`).
* *Décision* : REST avec limiteur de débit (token bucket) et reprise sur erreurs transitoires ; les bougies ne sont
  re-téléchargées que lorsqu'une nouvelle bougie a pu se clore.
* *Conséquence* : simple et robuste ; **pas de flux temps réel de l'exchange** (le carnet et les transactions sont des
  instantanés par cycle, pas un flux). Le moteur d'analyse sait traiter le 1 minute, mais il est **désactivé par défaut**
  (coût en appels REST, jamais éprouvé en réel) : le timeframe 1m annoncé dans le cahier des charges n'est donc pas
  utilisé en V1 — voir `LIMITATIONS.md`.

### ADR-6 — API de supervision = processus séparé, sans clés
Voir § 1. Coût : deux unités à lancer (Docker Compose / systemd les fournissent).

### ADR-7 — Surface d'apprentissage volontairement étroite
* *Décision* : le moteur d'apprentissage ne peut modifier que (a) les `default_params` qu'une stratégie déclare
  explicitement, et (b) le timeframe de signal. Aujourd'hui seule `trend_following` déclare des paramètres ajustables
  (`min_adx_htf`, `max_dist_atr`, `stop_atr`). Toute modification passe par challenger → test hors échantillon →
  paper → validation humaine pour le live, avec versionnage et rollback.
* *Conséquence* : sûr, mais peu d'« auto-amélioration » à ce stade (statut PARTIAL dans `FEATURE-MATRIX.md`).

### ADR-8 — Paper d'abord, live derrière quatre verrous
1. `live.spot_enabled = true` dans la configuration ;
2. clé Kraken dans le coffre, **prouvée sans droit de retrait** ;
3. démarrage explicite en `--mode live-spot` ;
4. phrase tapée par un humain, à usage unique (code à 6 chiffres, validité 5 min), autorisation valable 72 h.

Restaurer une sauvegarde **révoque** toute autorisation live. Les dérivés réels sont désactivés et **BLOQUÉS** (aucun
adapter de dérivés).

### ADR-9 — Les stratégies dépendantes de données absentes sont désactivées, pas simulées
`order_flow`, `liquidation_cascade`, `funding_rate`, `open_interest` déclarent leurs données (`requires`). Sans la donnée
réelle, `evaluate()` ne retourne rien. Aucune donnée de funding / OI / liquidation n'est fabriquée.

## 5. Modèle de données (SQLite)

Candles, journal de décisions (y compris NO_TRADE), ordres, fills, trades clôturés, alertes, audit des actions sensibles,
registre versionné (paramètres, modèles), `flow_log` (échantillons de carnet réellement utilisés), `kv` (snapshots pour
l'UI, drapeaux de contrôle, commandes opérateur). Le journal ne stocke que ce qui était connu à l'instant de la
décision : aucune donnée future n'est utilisée pour expliquer une décision passée.

## 6. Reprise après redémarrage

Au démarrage, le bot **relit l'état réel** de l'exchange (soldes, ordres ouverts, positions) et réconcilie avec sa base
avant toute nouvelle entrée. Si l'état ne peut pas être établi, les nouvelles entrées restent bloquées. Les stops de
protection restent chez l'exchange pendant que le bot est arrêté (arrêt propre = SIGTERM).
