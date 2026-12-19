# 2. Configuration

Tout se règle dans **un seul fichier TOML** (`config/uqai.toml`, créé par `uqai init`). Il contient les valeurs par défaut réelles du code (un test vérifie qu'il leur est identique). Le fichier utilisé est, dans l'ordre : `--config chemin`, la variable `UQAI_CONFIG`, puis `config/uqai.toml` s'il existe, sinon les valeurs par défaut.

**Pour changer un réglage : éditez le fichier, puis redémarrez le bot.** L'interface web affiche les limites en vigueur en lecture seule ; elle ne peut pas les modifier (voir « Pourquoi pas de formulaire de réglages »).

Une clé inconnue ou une valeur incohérente est refusée au démarrage avec un message clair — le bot ne démarre pas sur une configuration douteuse.

## Les réglages qui comptent

> `uqai init` écrit `config/uqai.toml` avec **toutes** les clés et leurs valeurs par défaut ; ce guide commente celles qui comptent. Une clé inconnue ou une valeur hors limites est refusée au chargement avec un message clair (le bot ne démarre pas).

### `[live]` — interrupteurs de sécurité (laissez tout à `false` au début)

| Clé | Défaut | Effet |
|---|---|---|
| `spot_enabled` | `false` | Tant qu'il est `false`, **aucun ordre réel n'est possible**, même avec une clé et une autorisation. |
| `derivatives_enabled` | `false` | Sans effet dans cette version : le trading réel sur dérivés est **BLOQUÉ** (aucun connecteur dérivés n'existe). |
| `derivatives_jurisdiction_confirmed` | `false` | Déclaration **humaine** que les dérivés sont légaux pour vous et que votre compte y est éligible. Une des portes d'accès aux dérivés ; sans effet tant que le trading réel sur dérivés est BLOQUÉ. |
| `authorization_ttl_h` | `72` | Durée de validité de votre autorisation de trading réel, après quoi il faut la redonner. |

> Le refus d'une clé qui pourrait retirer des fonds n'est **pas** un réglage : il est câblé dans le code et ne peut pas être désactivé par la configuration.

### `[risk]` — limites de risque (figées, empreintées)

Ces valeurs sont **chargées une fois**, copiées dans un objet immuable, et leur empreinte (`98a7912721031e8e` pour les valeurs par défaut) s'affiche dans l'interface : toute modification est visible. Ni une stratégie, ni un modèle, ni l'apprentissage ne peut les changer (garanti par la structure du code et testé).

| Clé | Défaut | Sens |
|---|---|---|
| `risk_per_trade_pct` | 0,25 | % de l'equity risqué par trade (distance au stop × taille). |
| `risk_ordinary_cap_pct` / `risk_hard_cap_pct` | 0,50 / 0,75 | Plafonds ; le plafond dur n'est jamais dépassé, quel que soit le mode. |
| `max_open_risk_pct` | 1,0 | Somme des risques de toutes les positions ouvertes. |
| `max_positions` | 3 | Positions simultanées (adapté à 300 € : au-delà, les minimums d'ordre fragmentent le capital). |
| `max_gross_exposure_pct` / `max_exposure_per_asset_pct` | 100 / 50 | Exposition notionnelle / equity (pas de levier). |
| `max_leverage` | 1 | Intervalle autorisé [1, 5] ; le levier ne sert jamais à contourner le risque. |
| `max_correlated_positions` | 2 | Positions dans un même groupe corrélé (BTC/ETH sont traités comme un risque quasi unique). |
| `daily_loss_limit_pct` / `weekly_loss_limit_pct` | 1,5 / 4 | Perte maximale ; atteinte → plus de nouvelle entrée jusqu'à la période suivante. |
| `drawdown_review_pct` / `drawdown_halt_pct` | 5 / 10 | 5 % : mode DEFENSIVE et risque réduit ; 10 % : **HALT**, reprise manuelle uniquement. |
| `max_data_age_s` | 90 | Au-delà, les données sont périmées : **aucune** nouvelle entrée sur ce symbole. |
| `max_spread_pct` / `max_slippage_pct` | 0,30 / 0,35 | Refus si le coût d'exécution estimé dépasse. |
| `min_net_rr` | 1,5 | Rendement/risque **après coûts** minimal. |
| `max_cost_to_reward` / `max_cost_to_risk` | 0,35 / 0,60 | Les coûts ne doivent pas dévorer le gain visé ni dépasser le stop lui-même. |
| `min_order_notional_eur` | 5 | Évite de fractionner 300 € en positions microscopiques. |

> **Ces valeurs sont des hypothèses de départ prudentes, pas des optimums prouvés.** Les assouplir augmente directement le risque de perte ; les resserrer réduit surtout le nombre de trades. Ne changez qu'un réglage à la fois et observez en paper.

### `[costs]`

`maker_fee = 0.0025`, `taker_fee = 0.0040` : le palier de base de Kraken. **Vérifiez votre palier réel** (Kraken → Frais). En mode réel, le bot lit le palier de votre compte au démarrage (`preflight`) et l'indique dans ses notes ; sinon il garde ces valeurs prudentes. `default_slippage_bps = 4`, `stop_slippage_bps = 12` : les stops s'exécutent plus mal que les ordres limites, c'est volontairement pessimiste.

### `[universe]`

| Clé | Défaut | Sens |
|---|---|---|
| `quote_currencies` | `["EUR"]` | Devise de cotation (une seule par bot dans cette version). |
| `watchlist` | BTC, ETH, SOL, XRP, DOGE /EUR | Toujours analysés. Le scanner peut en ajouter d'autres, **jamais en retirer une position détenue**. |
| `min_quote_volume_24h` | 500 000 | Exclut les marchés illiquides. |
| `max_spread_pct` | 0,20 | Exclut les marchés à spread excessif. |
| `min_history_candles_1h` | 400 | Exclut les données insuffisantes ; `new_listing_quarantine_days = 14` écarte les nouvelles cotations. |
| `max_deep_symbols` / `max_scan_symbols` | 6 / 40 | Combien de symboles reçoivent l'analyse complète / le tri rapide. `max_deep_symbols = 0` désactive l'exploration. |

### `[adaptive]` — le mode d'activité (CONSERVATIVE / NORMAL / HIGH_OPPORTUNITY / DEFENSIVE)

Calculé **uniquement** à partir de mesures (volatilité, nombre d'opportunités de qualité, spread médian, corrélation, drawdown, pertes consécutives, coût/mouvement). `min_dwell_s = 1800` empêche les va-et-vient ; chaque changement est expliqué et journalisé. HIGH_OPPORTUNITY **n'augmente jamais le risque au-delà de la base** : il ne fait qu'autoriser davantage de positions dans le budget existant.

**Imposer le mode « forte opportunité » (simulation uniquement).** Par défaut, le robot démarre en CONSERVATIVE
et ne monte qu'avec des mesures. Pour tester un robot plus actif en papier, ajoutez **sous la ligne `[adaptive]`
déjà présente** de votre fichier (ne créez pas un deuxième `[adaptive]`) :

```toml
forced_mode = "high_opportunity"
```

Effet, par rapport à CONSERVATIVE : analyse toutes les 30 s sur 12 marchés au lieu de 120 s sur 4, jusqu'à 3
positions au lieu de 1, risque par trade à 100 % de la base (0,25 %) au lieu de 50 %, score minimal 60 au lieu
de 70. **Rien d'autre ne bouge** : les limites de risque, les stops et les filtres de coût restent les mêmes, et
le mode « forte opportunité » ne baisse jamais la barre sous celle du mode NORMAL. **La protection reste
prioritaire** : pertes, volatilité extrême, données de mauvaise qualité ou arrêt du Risk Engine font passer en
DEFENSIVE malgré le réglage. Le journal garde la raison (« mode imposé par la configuration ») et le verdict des
mesures. La configuration est **refusée** si le trading réel est activé (`[live]`). Le tableau de bord ne permet
toujours pas de changer le mode : il se règle uniquement dans ce fichier.

### `[validation]` — les portes d'une stratégie avant l'argent réel

| Clé | Défaut |
|---|---|
| `min_oos_trades` / `min_paper_trades` | 30 / 30 |
| `min_net_expectancy_r` | 0,05 R |
| `min_profit_factor` | 1,15 |
| `min_prob_positive` | 0,80 (probabilité bootstrap que l'espérance soit > 0) |
| `max_drawdown_r` | 8 R |

Toute nouvelle stratégie démarre en **PROBATION** : elle ne trade qu'en paper, à risque réduit (`explore_risk_pct = 0,15 %`), jusqu'à franchir **toutes** ces portes sur des trades après frais. Une stratégie qui se dégrade (`degrade_window`, `degrade_expectancy_r`) est suspendue. Le risque n'augmente jamais « parce que les derniers trades ont gagné ».

### `[news]` — actualités et calendrier

- `calendar_file = "config/events.json"` : **vous** y inscrivez les événements programmés (CPI, FOMC, emploi US…). Format :
  ```json
  [{"ts": "2026-01-14T13:30:00Z", "name": "US CPI", "impact": "high", "before_min": 30, "after_min": 60}]
  ```
  `uqai init` écrit un exemple **factice (année 2030)** à remplacer. **Sans calendrier maintenu, ce garde-fou ne fait rien.**
- `rss_feeds = []` : liste d'URL RSS publiques (vide par défaut = aucune actualité récupérée). Les flux sont traités comme **non fiables** (taille plafonnée, DOCTYPE refusé). Les titres classés « à fort impact » ne peuvent que **bloquer de nouvelles entrées** ; aucune actualité ne crée jamais un trade.
- `shock_sigma = 6`, `shock_blackout_min = 15` : un mouvement de prix soudain hors norme déclenche aussi un blackout. Le prix est échantillonné à chaque cycle (60 s).

### `[runtime]`

| Clé | Défaut | Sens |
|---|---|---|
| `data_dir` | `"var"` | Dossier d'état (relatif au dossier de lancement ; mettez un chemin absolu en production). |
| `exchange` | `"kraken"` | Seul exchange sur lequel le bot peut **trader**. `coinbase` / `bitvavo` : données publiques seulement. |
| `cycle_s` | 60 | Période de la boucle de décision. |
| `timeframes` | `["5m","15m","1h","4h"]` | Bougies récupérées par symbole. `15m` et `1h` sont **obligatoires** (sinon le démarrage est refusé). `1m` est accepté par le moteur d'analyse mais **désactivé par défaut** (coût en appels REST ; non éprouvé en réel). |
| `candles_per_tf` | 720 | Nombre de bougies demandées par timeframe (intervalle [250, 720] : Kraken n'en sert pas plus). |
| `order_timeout_s` | 15 | Délai HTTP de l'adaptateur Kraken. Un timeout sur une **écriture** rend l'ordre `UNKNOWN` : il est résolu par interrogation de l'exchange, jamais renvoyé. Intervalle [2, 60]. |
| `starting_equity_paper` | 300 | Capital fictif du paper trading (**changer ce nombre après coup n'a d'effet que sur un nouveau dossier de données**). |
| `api_host` / `api_port` | `127.0.0.1` / 8787 | Où écoute l'interface. Ne l'exposez pas sur Internet (voir [05](05-SECURITE.md)). |

### `[strategies.<id>]`

Surcharges par stratégie, par exemple `enabled = false` pour en désactiver une. Seuls les paramètres que la stratégie **déclare** (`default_params`) peuvent être ajustés, y compris par l'apprentissage.

**Désactiver le déclencheur « volatilité extrême » (papier uniquement).** Le mode Défensif se déclenche quand la volatilité médiane (ATR 1 h) des actifs analysés
dépasse `vol_extreme_pctile` (0,97 par défaut) de ses 200 dernières heures. Mettre `vol_extreme_pctile = 1.01` dans `[adaptive]` supprime ce seul déclencheur :
les autres protections restent (perte journalière, drawdown, séries de pertes, qualité des données, régimes anormaux, spread et coûts par trade). Cette valeur est
**refusée** si `live.spot_enabled` ou `live.derivatives_enabled` est activé. Le Défensif protège contre les écarts de prix élargis : le remettre à 0.97 avant tout test réel.

## Variables d'environnement

| Variable | Usage |
|---|---|
| `UQAI_CONFIG` | Chemin du fichier de configuration. |
| `UQAI_VAULT_PASSPHRASE` | Passphrase du coffre pour un démarrage **sans terminal** (serveur). À mettre dans un fichier `root:root 600` (voir l'unité systemd), jamais dans un dépôt, jamais en argument de commande. |

## Pourquoi pas de formulaire de réglages dans l'interface ?

Parce qu'un réglage modifiable depuis une page web est un réglage modifiable par quiconque obtient le jeton. L'interface peut **suspendre/reprendre les entrées, déclencher l'arrêt d'urgence, lancer un backtest et armer/désarmer le réel (avec votre phrase)** — des actions qui ne peuvent que réduire le risque ou exigent votre confirmation. Les limites, elles, se changent à la main dans un fichier, avec redémarrage. (Statut : **PARTIAL** par rapport à la demande « configurer les paramètres autorisés » — voir la [matrice](FEATURE-MATRIX.md).)
