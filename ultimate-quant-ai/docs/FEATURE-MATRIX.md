# Matrice des fonctionnalités (statut honnête)

Le cahier des charges exige de ne **jamais prétendre qu'une fonction est opérationnelle si elle n'a pas été vérifiée**.
Cette matrice classe chaque fonction avec les cinq statuts demandés. Les chiffres de tests sont dans
[`TEST-REPORT.md`](TEST-REPORT.md) ; les limites dans [`LIMITATIONS.md`](LIMITATIONS.md).

| Statut | Sens exact |
|---|---|
| **TESTED** | Code écrit **et** couvert par des tests automatisés qui passent. Attention : « testé » veut dire *testé contre des données synthétiques, un faux exchange ou un exchange simulé* ; cela ne prouve ni une rentabilité ni un bon comportement face à un vrai compte (mention « jamais en réel » quand c'est le cas). |
| **IMPLEMENTED** | Code écrit, mais sans test automatisé suffisant. |
| **PARTIAL** | Fonctionne dans un périmètre réduit ; la colonne « Réserve » dit lequel. |
| **NOT IMPLEMENTED** | N'existe pas. |
| **BLOCKED** | Existe ou pourrait exister, mais est volontairement interdit (sécurité, réglementation, décision humaine requise). |

**Résumé** : le moteur de décision, le risque, l'exécution, la simulation, le backtest, le journal, l'API/tableau de bord
et la CLI sont TESTED. **Aucune rentabilité n'est démontrée.** Le chemin « argent réel » n'a jamais touché un vrai compte.

## 1. Données et exchanges

| Fonction | Statut | Réserve |
|---|---|---|
| Bougies 5m/15m/1h/4h par REST (Kraken, Coinbase, Bitvavo) | TESTED | Lecture réelle publique vérifiée (3 tests réseau). |
| Timeframe 1 minute | PARTIAL | Le moteur d'analyse le sait traiter, mais le flux live ne le télécharge pas par défaut (`runtime.timeframes`) ; jamais éprouvé en réel. |
| Flux temps réel WebSocket Kraken (cotes, ruban, carnet vérifié par CRC32) | TESTED | **V2.** Public, lecture seule ; repli REST si le flux est vieux (> 20 s). Vérifié en direct sur le marché public (0 échec de checksum), jamais sur plusieurs jours. Ordres et réconciliation restent en REST ; pas de flux privé. Voir `docs/v2/REALTIME-WS.md`. Coinbase / Bitvavo : REST seulement. |
| Carnet d'ordres + transactions (REST, par cycle) | PARTIAL | Vérifié en lecture réelle sur Kraken ; instantanés, pas un flux. Bitvavo : pas de flux de transactions. |
| Étude quantitative des horizons longs (4 h → 1 j, détentions 1 → 40 j, validation finale, walk-forward, régimes, coûts, marché mélangé) | TESTED | **V2.** Recherche seulement (`uqai research longdata / horizon`). Verdict : aucun avantage démontré après frais ; stratégie swing **non implémentée** dans le moteur de trading. Voir `docs/v2/HORIZONS-LONGS.md`. |
| Univers dynamique multi-crypto (scanner) | TESTED | Basé sur les instruments réellement accessibles ; filtres de liquidité, spread, historique, nouvelles cotations (quarantaine 14 j). |
| Moteur de qualité des données | TESTED | Détecte et **bloque** ; n'invente rien. |
| Divergence entre fournisseurs (`compare_prices`), cohérence entre timeframes (`timeframe_consistency`) | PARTIAL | Fonctions écrites et testées (un test réseau a comparé Kraken / Coinbase / Bitvavo en lecture réelle : écart < 0,6 %), mais **non appelées par la boucle de trading** : aucun second fournisseur n'est interrogé en exploitation. Les trous de bougies, doublons, prix incohérents et données périmées, eux, sont détectés et bloquent bien les entrées. |
| Funding rate, open interest, liquidations (données réelles) | TESTED | **V2.** Kraken Futures, endpoints publics, ~1 an d'historique horaire, vue causale (aucune donnée future). Actives en **paper / recherche** seulement, jamais créées en `live-spot`. Les unités des liquidations ressemblent à des quantités en actif de base et le côté n'est pas publié. Voir `docs/v2/DERIVATIVES.md`. |
| Données on-chain, flux ETF | NOT IMPLEMENTED | |
| Kraken : trading spot (ordres, annulation, soldes, stops attachés) | TESTED | **Jamais contre un vrai compte** : testé contre un faux Kraken reproduisant le protocole. |
| Kraken : marge / futures | NOT IMPLEMENTED | |
| Coinbase Advanced : trading | NOT IMPLEMENTED | Données publiques seulement. |
| Bitvavo : trading | NOT IMPLEMENTED | Données publiques seulement ; conditions d'accès non vérifiées. |
| Coffre de clés chiffré, masquage des secrets, sonde « droit de retrait » | TESTED | |

## 2. Analyse

| Fonction | Statut | Réserve |
|---|---|---|
| Indicateurs (RSI, StochRSI, MACD, EMA 9/20/50/100/200, SMA, ADX, ATR, Bollinger, Keltner, VWAP, volume relatif) | TESTED | Causaux ; paramètres dans `[ind]`. |
| Price action (engulfing, pin bar, doji, rejets, impulsions…) | TESTED | |
| Structure de marché (HH/HL/LH/LL, BOS, CHoCH, plus hauts/bas égaux) | TESTED | |
| Balayages de liquidité, FVG, order blocks, offre/demande | TESTED | Définitions algorithmiques ; l'interprétation « Smart Money » reste une heuristique. |
| Fibonacci, profil de volume (POC, VAH, VAL) | TESTED | |
| Accumulation / distribution (divergence) | TESTED | |
| Wyckoff | PARTIAL | Un indice heuristique seulement, pas une analyse de phases complète. |
| Analyse multi-timeframe sans double comptage | TESTED | Groupes micro / signal / macro = une confirmation chacun. |
| Moteur de régimes (confiance, date, durée, historique) | TESTED | |
| Order flow : OBI, OFI, CVD, delta, absorption, slippage estimé | TESTED | Données live : voir § 1. Inactif en backtest (pas de carnet historique). |
| Actualités : calendrier, RSS, détection de choc → blackout | TESTED | Calendrier = **fichier JSON que vous tenez à jour** ; aucun flux RSS configuré par défaut. |
| Synthèse d'actualités par LLM | NOT IMPLEMENTED | Volontaire : un LLM n'autorise jamais un ordre. |

## 3. Stratégies et décision

| Fonction | Statut | Réserve |
|---|---|---|
| Trend following, trend pullback, breakout, breakout + retest, liquidity sweep, SMC/ICT, mean reversion, momentum, volatility expansion | TESTED | Aucune n'a démontré d'avantage statistique rentable (voir README). |
| Order flow (stratégie) | PARTIAL | Logique testée avec flux injecté ; en réel elle dépend du flux REST ; jamais validée en backtest. |
| Liquidation cascade, funding rate, open interest | TESTED | **V2.** Évaluées sur de vraies données dérivées (recherche) : verdict LOSING à 15 m / 1 h / 4 h après frais (`docs/v2/STUDY.md`). Actives en paper ; inactives en réel. |
| Arène des 4 cerveaux, performance par régime, corrélation entre cerveaux | TESTED | |
| Allocateur (PROBATION / VALIDATED / SUSPENDED / DISABLED) | TESTED | |
| Classement des opportunités (score ≠ probabilité) | TESTED | |
| Mode adaptatif (CONSERVATIVE / NORMAL / HIGH_OPPORTUNITY / DEFENSIVE) | TESTED | Critères mesurables, changements journalisés. |
| Moteur de décision (LONG/SHORT/CLOSE/REDUCE/HOLD/NO_TRADE, cooldown, anti flip-flop) | TESTED | SHORT : seulement sur un instrument qui le permet ; le spot ne le permet pas. |
| Modèle ML de qualité de signal (calibré, hors échantillon, veto) | PARTIAL | Infrastructure TESTED ; **aucun modèle n'est déployé** (pas assez d'historique de trades). |

## 4. Risque, portefeuille, exécution

| Fonction | Statut | Réserve |
|---|---|---|
| Risk Engine indépendant (taille, plafonds, pertes jour/semaine, drawdown, HALT) | TESTED | Limites figées et empreintées. |
| Calcul de position sur le risque réel jusqu'au stop, avec frais/spread/slippage | TESTED | Refuse si 300 € ne permettent pas de respecter les limites. |
| Modes DEFENSIVE / NORMAL / OPPORTUNITY / HALT | TESTED | OPPORTUNITY ne franchit aucun plafond. |
| Kill switch (3 politiques, réinitialisation humaine) | TESTED | La politique `flatten` exige que la boucle du bot tourne. |
| Portefeuille réconcilié avec l'exchange, état incertain = aucune décision | TESTED | Contre faux exchange / simulation. |
| Gestion des positions créées manuellement | TESTED | Suivies mais **non gérées** (prix de revient inconnu). |
| Exécution idempotente, `UNKNOWN` résolu par requête, fills partiels, annulation/remplacement | TESTED | Contre faux exchange / simulation. |
| Stop de protection attaché à l'entrée ; stop qui ne fait que se resserrer | TESTED | |
| Qualité d'exécution avant/après (TCA) | TESTED | |
| Spot : entrées/sorties, protections, performances nettes | TESTED | |
| Dérivés **paper** (perpétuels simulés, funding, liquidation, marge) | TESTED | Simulation. |
| Dérivés **réels** | BLOCKED | Désactivés par défaut ; aucun connecteur d'**ordres** dérivés (seulement des données publiques) ; exige validation technique, réglementaire, statistique **et** votre autorisation. |
| Levier > 1 | BLOCKED | Plafond `max_leverage` = 1 par défaut ; aucune augmentation automatique. |
| Venue simulée « Kraken CLI paper » (CLI officiel 0.6.0, EUR, 300 €) derrière le même port que `PaperExchange` | TESTED | **Simulation uniquement.** Liste blanche de commandes, environnement épuré, binaire épinglé par SHA-256, refus de tout mode live. Testée avec un faux binaire et **un** essai réel ; simulateur du CLI plus simple et plus optimiste que le nôtre. Non activée par défaut (`runtime.paper_venue`). |
| Stop-loss **émulé** (stop fantôme, `risk/ghost_stop.py`) sur cette venue | TESTED | **Pas une protection garantie** : prix échantillonnés, rien tant que le bot est arrêté ou aveugle, sortie au marché. Persistant, surveillé à chaque cycle, état BLIND explicite puis sortie de sécurité, tout journalisé. L'invariant « un stop par position » du moteur est inchangé. |

## 5. Apprentissage et validation

| Fonction | Statut | Réserve |
|---|---|---|
| Revue post-trade (décision ≠ résultat), erreurs récurrentes, hypothèses | TESTED | |
| Registre versionné, challenger / champion, rollback | TESTED | |
| Détection de dérive (modèle / concept) | TESTED | |
| Modification automatique de paramètres | PARTIAL | Surface très étroite : seulement les `default_params` déclarés (aujourd'hui `trend_following` : 3 paramètres) + timeframe de signal. Jamais les limites de risque. |
| Apprentissage à partir d'autres traders | PARTIAL | Import d'un fichier JSON d'hypothèses fourni par vous ; **aucune collecte automatique** de traders. |
| Backtest (frais, spread, slippage ; même chemin de code que le live) | TESTED | Pas de profondeur de carnet, funding non simulé, stratégies à données dérivées inactives. |
| Walk-forward, validation purgée + embargo, Monte Carlo, stress tests | TESTED | |
| Paper trading (portefeuille fictif, données réelles) | TESTED | Exécution simulée plus optimiste que le réel. |
| Shadow trading | PARTIAL | Les 4 cerveaux sont évalués en « appels fantômes » à chaque cycle ; pas d'exécution fantôme séparée d'un challenger sur le live. |
| Journal complet (y compris NO_TRADE) | TESTED | |

## 6. Exploitation, interface, déploiement

| Fonction | Statut | Réserve |
|---|---|---|
| Démarrage / arrêt propre / reprise avec réconciliation / verrou « un bot par dossier » | TESTED | |
| Sauvegarde cohérente à chaud, restauration (révoque l'autorisation live) | TESTED | |
| Commandes opérateur : `halt-reset`, `cashflow` | TESTED | CLI uniquement (pas d'API ni de bouton). |
| API de supervision + tableau de bord (9 onglets), jeton, bouton d'arrêt d'urgence | TESTED | Vérifié par captures d'écran automatisées (bureau et mobile), sans erreur console. |
| **Tableau de bord personnel en lecture seule** (`uqai dashboard`, 7 pages en français, PC + téléphone, PWA installable, états direct/ancien/indisponible, explications tirées des traces, stops émulés signalés) | TESTED | 69 tests dont 3 dans Chromium ; branché sur un vrai robot paper en direct pendant quelques minutes ; **jamais ouvert sur un vrai téléphone**, accès distant (Tailscale/proxy) non essayé, pages Positions/Historique vues seulement sur données synthétiques. Détail : [DASHBOARD](DASHBOARD.md). |
| Notifications Telegram (`uqai notify`, page Notifications) : 11 catégories, file d'attente, renvois, déduplication, curseurs persistants, détection d'arrêt indépendante, bilan quotidien | TESTED | Testé **contre un faux serveur Telegram uniquement** : **réel : l'appairage, le message de confirmation et le message de test du tableau de bord sont vérifiés** (reçus sur un vrai téléphone) ; les notifications d'événements de trading, d'arrêt et le bilan quotidien ne le sont pas encore. Arrêt et données périmées sont des événements *déduits*. Voir [NOTIFICATIONS](NOTIFICATIONS.md). |
| Lancement d'un backtest depuis l'interface | TESTED | Sous-processus isolé. |
| Édition des paramètres depuis l'interface | PARTIAL | Lecture seule + pause/reprise/arrêt d'urgence/armement live/backtest. Les réglages se modifient dans le fichier TOML. |
| Armement du trading réel (4 verrous, phrase à usage unique) | TESTED | Jamais exercé contre un vrai compte. |
| Alertes dans le tableau de bord et la base | TESTED | |
| Point de collecte `/metrics` (format texte Prometheus : 11 jauges — bot vivant, âge du battement de cœur, equity, drawdown, positions, kill switch, compte certain, live armé, erreurs consécutives…) | TESTED | Protégé par le jeton (en-tête `Authorization: Bearer …`). |
| Serveur Prometheus, tableaux Grafana, règles d'alerte | NOT IMPLEMENTED | Seul le point de collecte est fourni ; à vous de brancher un Prometheus si vous le souhaitez. |
| Simulation parallèle « plus active » (`config/uqai_active_paper.toml` : 2 filtres de coût relâchés, dossier et port séparés, papier uniquement) | IMPLEMENTED | Configuration vérifiée par 5 tests ; **aucun résultat encore** (l'expérience n'a pas tourné). Les autres filtres (score minimal, « ne pas courir après un mouvement »…) sont dans le code et ne sont pas relâchés. Voir [ACTIVE-PAPER](ACTIVE-PAPER.md). |
| Apprentissage virtuel des idées refusées (`uqai.shadow`, `uqai shadow`) : idées prises/refusées jugées sur les bougies suivantes, frais déduits, par motif de refus | TESTED | Tests unitaires + backtest synthétique. **Aucune mesure sur données réelles encore** : il faut des semaines d'idées jugées ; descriptif, aucun réglage modifié automatiquement. |
| Mode laboratoire papier (`[lab] enabled = true` : score minimal 45, attentes courtes, 30 entrées/actif/jour, idées à espérance inconnue au risque exploratoire) | TESTED | Tests unitaires de comportement ; **jamais mesuré sur le marché réel** ; ne touche aucune limite du Risk Engine ; refusé avec le trading réel. |
| Apprentissage autonome papier (`learning/auto.py`, `[runtime] auto_learn`) : teste ses propres idées de correction hors échantillon, suit un challenger sur données postérieures, l'adopte à chaud, retire un champion qui se dégrade (rollback automatique) | TESTED | 12 tests (dont dans un vrai Runtime rejoué : rechargement à chaud, panne sans effet sur le trading). **Jamais vu tourner plusieurs jours sur le marché réel** ; peu d'historique visible (720 bougies/horizon) donc beaucoup de verdicts « inconclusifs » ; ne touche aucune limite de risque ; refusé hors simulation. |
| Réveil à la fermeture de bougie (`wake_on_bar_close`) : un cycle 1,5 s après chaque bougie de 5 min | TESTED | Calcul du délai testé ; cycle mesuré à ~0,3 s (2 marchés, rejeu sans réseau). Pas de latence réseau réelle mesurée. Pas du temps réel à la milliseconde : décisions sur bougies fermées. |
| Mémoire longue de bougies (`data/memory.py`, `uqai memory status|backfill`) : garde chaque bougie fermée, amorçage optionnel depuis Coinbase/Bitvavo, utilisée par l'apprentissage autonome ; correction du simulateur quand le 5 min est plus court que le reste | TESTED | 14 tests (dont dans un vrai Runtime rejoué et un test de non-régression). **Jamais vue grandir sur le vrai marché** ; l'amorçage réseau a été vérifié une fois en lecture publique contre Coinbase (BTC/EUR, 12 jours, 0 bougie manquante) mais pas contre Bitvavo ; couture entre deux exchanges signalée, pas corrigée. |
| Correction de la boucle d'apprentissage (`learning/ledger.py`, `CandleMemory.after`) : bougies après la sortie fournies à la revue (détection de « stop trop serré » / « sortie prématurée », fenêtre stricte, jamais de bougie d'avant la sortie), file d'hypothèses équitable et persistante, registre permanent (hypothèses équivalentes, délai de 14 jours + 30 nouveaux trades avant une nouvelle tentative, bornes de cumul à 2 pas de la valeur par défaut, correction pour tests multiples) | TESTED | Vérifié en simulation (36 tests, dont une vérification par mutation) ; jamais vu sur le vrai marché ; les défauts D (en partie), E et F de l'audit restent à traiter. Voir `docs/AUTO-LEARNING.md`. |
| Fiabilité statistique et apprentissage virtuel de la boucle (`learning/stats.py`, `learning/virtual.py`, `learning/watch.py`, probation dans `allocator.py`) : bootstrap par blocs de temps et comparaison appariée, 3 fenêtres successives, test sans un actif, coûts ×2, séparation génération/sélection/validation finale, regards répétés à niveau décroissant, idées refusées → hypothèses (sans changement automatique), alarmes de dérive (données, concept, calibration) qui gèlent l'adoption, suspension et reprise des stratégies en probation | TESTED | Tests synthétiques (`test_learning_stats.py`, `test_learning_virtual.py`, `test_learning_scenario.py`) ; 17 mutations réintroduites, toutes détectées. **Jamais vu sur de vraies données** ; seuils = choix de prudence non optimisés ; limites statistiques listées dans `docs/AUTO-LEARNING.md`. |
| Graphique annoté du tableau de bord (bougies, zones de l'analyse, entrées/sorties, stops/objectifs, idées refusées) | TESTED | API testée + rendu vérifié dans Chromium (bureau et téléphone) avec des données de test ; pas encore vu avec des trades réels. Les stops/objectifs des trades clôturés ne s'affichent que si le signal d'origine a été enregistré. |
| Notifications push web, e-mail, n8n, Healthchecks.io | NOT IMPLEMENTED | Telegram est le seul canal ; interface `Channel` prête pour d'autres. Si toute la machine s'éteint, personne ne prévient (service externe non installé). |
| PostgreSQL / TimescaleDB / Redis | NOT IMPLEMENTED | SQLite (ADR-2). |
| Docker (Dockerfile, compose) | IMPLEMENTED | `docker compose config` valide ; **l'image n'a pas pu être construite** (pas de démon Docker dans l'environnement de développement). |
| systemd (unités durcies) | IMPLEMENTED | `systemd-analyze verify` sans erreur inattendue ; non lancées sur un vrai serveur. |
| Windows | NOT IMPLEMENTED | Non testé ; utilisez WSL2. |
| Interface Next.js | NOT IMPLEMENTED | Remplacée par une page unique servie par l'API (ADR-3). |
| Modes RESEARCH, BACKTEST, PAPER, LIVE_SPOT | TESTED | |
| Mode LIVE_DERIVATIVES | BLOCKED | Voir § 4. |
