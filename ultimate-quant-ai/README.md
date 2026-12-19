# ULTIMATE QUANT AI

Bot de trading crypto **personnel** (une personne, un compte, aucun client). Le produit est le **moteur** de décision et d'exécution ; l'interface web n'est qu'un poste de supervision.

> ⚠️ **Lisez ceci d'abord.** Aucun résultat simulé ou historique n'est une promesse de gain. À 300 € de capital et aux frais de base de Kraken, le bot passe **presque tout son temps en « NO TRADE »**, et c'est voulu : un trade dont les frais détruisent l'avantage est refusé. Voir [Réalité des coûts](#réalité-des-coûts-à-300-) et [LIMITATIONS](docs/LIMITATIONS.md).

## Où en est le projet (état honnête)

| | |
|---|---|
| **Utilisable aujourd'hui** | Paper trading en temps réel sur données Kraken réelles, recherche/backtests sur historique réel, supervision web, arrêt d'urgence, sauvegardes. |
| **Trading réel (spot Kraken)** | Code complet et testé **contre un faux Kraken** ; **jamais exécuté contre le vrai compte** (je n'ai pas de clé). Verrouillé par défaut derrière 4 barrières (voir [Sécurité](docs/05-SECURITE.md)). Ne le branchez qu'après des semaines de paper et un premier test avec une toute petite somme. |
| **Pas implémenté** | timeframe 1 minute, trading sur dérivés réels (les données funding / open interest / liquidations et le WebSocket Kraken public existent depuis la V2), connecteurs Coinbase et Bitvavo pour **trader** (données publiques seulement). Détail : [FEATURE-MATRIX](docs/FEATURE-MATRIX.md). |
| **Tests** | 944 tests automatisés (940 hors réseau, tous passés — dont 3 dans un vrai Chromium —, + 4 tests réseau : 3 lecteurs de l'API publique et 1 cycle avec le vrai binaire Kraken CLI, sur demande) — rapport complet : [TEST-REPORT](docs/TEST-REPORT.md). |

## Démarrage rapide (paper trading, sans argent, sans clé)

```bash
cd ultimate-quant-ai
python3 -m venv .venv && . .venv/bin/activate
pip install -e ".[dev]"

uqai init                       # écrit config/uqai.toml (valeurs par défaut prudentes) + calendrier d'exemple
uqai check                      # vérifie la connexion aux données publiques Kraken et les instruments
uqai token                      # crée le jeton de l'interface (affiché UNE fois)
uqai run --mode paper           # terminal 1 : le bot (capital fictif 300 €, données réelles)
uqai serve                      # terminal 2 : l'interface sur http://127.0.0.1:8787
```

Pas à pas détaillé : [Installation](docs/01-INSTALLATION.md) → [Configuration](docs/02-CONFIGURATION.md) → [Connexion exchange](docs/03-CONNEXION-EXCHANGE.md) → [Lancement](docs/04-LANCEMENT.md).

## Réalité des coûts à 300 €

Mesuré sur **180 jours d'historique réel** (BTC/EUR + ETH/EUR, bougies Bitvavo, règles de trading Kraken, configuration par défaut, risque 0,25 % par trade) :

| Scénario de frais | Trades | Résultat net | Frais payés |
|---|---|---|---|
| Kraken, palier de base (0,25 % maker / 0,40 % taker) | **1** | **−0,19 €** | 0,13 € |
| Palier inférieur (0,10 % / 0,20 %) | **1** | **−0,14 €** | 0,07 € |

Sur 4 739 signaux produits, la raison de refus dominante est « RR net insuffisant après coûts » : au palier de base, un aller-retour coûte ~0,65 % de frais plus le spread et le glissement, alors que les stops d'un trading intraday à 15 minutes sont du même ordre de grandeur (le reste des refus : mode adaptatif DEFENSIVE, vente à découvert impossible en spot, etc.). **Un seul trade ne prouve rien** (ni pour ni contre le bot) ; ce que le test montre, c'est que **les garde-fous de coût fonctionnent et que, dans cette configuration, le bot ne force pas de trades**.

Pour qu'il trade davantage *sans* détruire son avantage, il faudra l'une de ces voies — à étudier en paper, jamais à forcer : frais plus bas (palier de volume, ordres limites passifs maker), horizons plus longs (stops plus larges, donc coûts relatifs plus faibles), ou un capital plus élevé (les minimums d'ordre et les frais fixes pèsent moins). Limites de ce test : prix Bitvavo et non Kraken, pas de profondeur de carnet historique, financement non simulé, stratégies order-flow/dérivés inactives (pas de données historiques), résultats dans l'échantillon.

## Principes non négociables (vérifiés par des tests)

1. **Le Risk Engine est indépendant** : ne dépend ni des stratégies, ni de l'IA, ni de l'apprentissage (`tests/test_architecture.py` casse le build sinon).
2. **Les stratégies ne passent jamais d'ordre** : elles produisent des signaux ; seul l'Execution Engine parle à l'exchange, après validation du Risk Engine.
3. **L'IA ne décide jamais seule** : le modèle de qualité ne peut que *baisser* une probabilité (veto) ; les actualités ne peuvent que *bloquer* de nouvelles entrées ; aucun LLM n'est branché.
4. **Aucun ordre avec des données périmées**, **aucun renvoi d'ordre après un timeout sans l'avoir cherché chez l'exchange**, **aucun état de compte incertain tolérable** (entrées bloquées jusqu'à réconciliation).
5. **Le trading réel exige votre phrase tapée** (usage unique, 5 min), une clé prouvée sans droit de retrait, et l'interrupteur `live.spot_enabled = true` — jamais d'auto-passage du paper au réel.
6. **Les limites de risque sont figées** (`frozen`) et empreintées ; l'apprentissage ne peut modifier que des paramètres de stratégie déclarés, uniquement via backtest → walk-forward → paper → champion/challenger, avec retour arrière.

## Carte du dépôt

```
src/uqai/            le bot (≈12 600 lignes)     docs/        guides + rapports
  analysis/ strategies/ risk/ execution/            tests/       543 tests
  exchanges/ backtest/ learning/ ml/ ops/ api/      docker/ deploy/ scripts/   déploiement, sauvegarde
config/              configuration (créée par `uqai init`)
```

## Documentation

| Document | Contenu |
|---|---|
| [01-INSTALLATION](docs/01-INSTALLATION.md) | Installer en local, Docker, systemd |
| [02-CONFIGURATION](docs/02-CONFIGURATION.md) | Chaque réglage, ce qui est protégé, calendrier d'événements |
| [03-CONNEXION-EXCHANGE](docs/03-CONNEXION-EXCHANGE.md) | Créer la clé Kraken (droits exacts), coffre chiffré, vérification |
| [04-LANCEMENT](docs/04-LANCEMENT.md) | Paper → réel pas à pas, lire l'interface, arrêter, redémarrer |
| [05-SECURITE](docs/05-SECURITE.md) | Modèle de menace, barrières, que faire en cas de doute |
| [06-SAUVEGARDE-RECUPERATION](docs/06-SAUVEGARDE-RECUPERATION.md) | Sauvegardes, restauration, pannes |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | Flux de données, processus, décisions de conception (ADR) |
| [MODULES](docs/MODULES.md) | Rôle de chaque module |
| [EXCHANGES](docs/EXCHANGES.md) | Ce que chaque exchange permet réellement |
| [FEATURE-MATRIX](docs/FEATURE-MATRIX.md) | Chaque exigence : IMPLEMENTED / TESTED / PARTIAL / NOT IMPLEMENTED / BLOCKED |
| [DASHBOARD](docs/DASHBOARD.md) | **Tableau de bord personnel (PC + téléphone, lecture seule)** : démarrage, accès mobile, pages, sécurité, limites |
| [ACTIVE-PAPER](docs/ACTIVE-PAPER.md) | **Simulation parallèle « plus active »** (argent fictif) : deux filtres de coût relâchés, règles fixées d'avance, comment la lancer |
| [SHADOW-LEARNING](docs/SHADOW-LEARNING.md) | **Apprentissage virtuel** : ce que les idées refusées auraient donné après frais (`uqai shadow`), sans rien engager |
| [docs/AUTO-LEARNING.md](docs/AUTO-LEARNING.md) | Apprentissage autonome en simulation : tests hors échantillon, adoption à chaud, rollback ; latence |
| [NOTIFICATIONS](docs/NOTIFICATIONS.md) | **Notifications Telegram** : créer son bot avec BotFather, catégories, fiabilité, sécurité, limites (envoi réel non vérifié) |
| [TEST-REPORT](docs/TEST-REPORT.md) | Ce qui a été vérifié, comment, et ce qui ne l'a pas été |
| [LIMITATIONS](docs/LIMITATIONS.md) | Limites connues et risques résiduels |
