# Paper trading figé de 6 mois — breakout long seul

> **Simulation uniquement.** Le test lit des données de marché publiques de Kraken et simule les exécutions sur le carnet réel. Il n'a **aucun accès** au moteur d'exécution, aux clés, aux ordres ni aux endpoints privés (vérifié par des tests sur le code source). Le trading réel reste désactivé.

## 1. Ce qui est figé

Tout est dans [`src/uqai/forward/breakout_4h_n20_h5d.json`](../../src/uqai/forward/breakout_4h_n20_h5d.json). Son empreinte SHA-256 est écrite dans la base au démarrage ; **chaque pas la revérifie et s'arrête (code 3) si le fichier a changé**. Aucun paramètre ne peut donc être optimisé en cours de route sans que cela se voie.

| Élément | Valeur figée |
|---|---|
| Stratégie | cassure : un **plus haut de 20 jours** (120 bougies de 4 h) est dépassé à la clôture d'une bougie 4 h ; achat seul |
| Entrée | à l'ouverture suivante, c'est-à-dire au premier pas qui suit la clôture de la bougie |
| Sortie | **au bout de 5 jours** (30 bougies) ; ni stop ni sortie discrétionnaire ; pas de nouvelle entrée sur une paire déjà détenue |
| Univers | 29 paires EUR de Kraken (les paires de l'étude, sans DOGE absent de Kraken en EUR) ; résolues une fois au démarrage et gelées |
| Capital simulé | 300 € |
| **Exposition maximale** | **25 % du capital**, soit 5 positions de 5 % ; au-delà, le signal est refusé et enregistré (`rejected_max_positions`) ; priorité à la cassure la plus forte |
| Frais | 0,40 % taker sur chaque exécution (palier de base publié ; votre palier réel est inconnu) |
| Spread / slippage | **mesurés** : l'exécution parcourt le vrai carnet (100 niveaux) pour la quantité exacte ; refus si spread > 1 %, carnet insuffisant ou ordre sous le minimum Kraken |
| Durée | 183 jours à partir de `init` |
| Benchmarks | (1) l'univers équipondéré 100 % investi ; (2) **le même indice détenu à l'exposition moyenne de la stratégie** (comparaison de fond) |

**Pourquoi cette configuration.** Parmi les configurations breakout à détention de 5 à 20 jours, c'est celle au t le plus élevé sur la **période de développement** (`4h|breakout|N=20|H5d`, t = 2,199 contre 2,198 pour `H20d`), choisie sans regarder la fenêtre de validation. Plus de transactions (≈ 1 770 sur 7,7 ans) donne aussi plus de preuves en six mois. **C'est une hypothèse, pas un avantage démontré** (meilleur p corrigé 0,57, voir [HORIZONS-LONGS](HORIZONS-LONGS.md)).

**Écart avec l'étude, à connaître.** L'étude répartissait le capital à parts égales sans plafond ; ici chaque position vaut 5 % avec 5 positions au plus. L'avantage mesuré (alpha) se transpose, pas les rendements absolus.

## 2. Ce qui est enregistré (SQLite, `forward.db`)

| Table | Contenu |
|---|---|
| `signals` | **chaque signal**, sa force, la décision (`entered` / `rejected` / `skipped`) et le **motif** (`rejected_spread`, `rejected_exposure_cap`, `missed_stale_step`…) |
| `trades` | entrée (prix de référence, prix moyen, spread, slippage, frais), sortie (idem), PnL net, rendement net, durée, motif de sortie |
| `equity` | à chaque bougie : cash, valeur des positions, equity, exposition, pic, **drawdown** |
| `prices` | clôtures de l'univers (base du benchmark) |
| `quality` | données absentes, périmées, incohérentes avec le ticker |
| `errors` | exécutions simulées impossibles (carnet indisponible, sortie différée), pas en retard, exceptions |
| `regimes` | régime de marché quotidien (BTC au-dessus/en dessous de sa moyenne à 200 jours × volatilité) et ses changements |
| `steps` | un pas par bougie fermée, idempotent : rejouer le même pas ne fait rien |

Un pas lancé plus de 60 minutes après la clôture **n'ouvre aucune position** (le signal est enregistré comme manqué) mais exécute les sorties dues.

## 3. Lancer

```bash
cd ultimate-quant-ai && . .venv/bin/activate
uqai forward init            # UNE fois : démarre l'horloge des 6 mois, fige l'empreinte et les 29 paires
uqai forward run             # service continu : un pas par bougie 4 h (+ bilan mensuel automatique)
uqai forward status          # où en est le test
uqai forward report          # bilan du mois courant (aussi écrit dans var/forward/reports/)
uqai forward final           # évaluation indépendante, uniquement après 183 jours (--force : lecture PROVISOIRE)
```

Pour qu'il tourne sans fenêtre ouverte : [`deploy/systemd/uqai-forward.service`](../../deploy/systemd/uqai-forward.service) (arrêt définitif si l'empreinte change). La machine doit rester allumée : **chaque bougie manquée est un signal manqué**, enregistré comme tel.

> **Important : l'horloge ne tourne pas encore.** L'environnement où j'ai écrit ce code est éphémère et ne peut pas rester actif six mois. Le test démarre quand **vous** lancez `uqai forward init` sur un ordinateur ou un serveur qui reste allumé. Un seul essai de fonctionnement a été fait ici, dans un dossier temporaire (29 paires résolues, 29 jeux de bougies lus, régime calculé, 2 signaux détectés puis ignorés parce que le pas était en retard) ; il n'est pas compté.

## 4. Bilans

* **Mensuel** (tous les 30 jours, sans toucher à la stratégie) : rendement net et perte maximale contre les deux benchmarks, alpha et test, nombre de transactions, espérance nette, profit factor, frais, slippage et spread réels, signaux refusés par motif, qualité des données, erreurs, régimes.
* **Final** (évaluation indépendante, après 183 jours) : nombre de transactions, espérance nette avec intervalle de confiance, profit factor, drawdown, **stabilité mensuelle**, comparaison aux benchmarks, **significativité** (bootstrap par blocs de l'alpha quotidien).

## 5. Règle de décision fixée avant le test

* **ABANDONNER** si l'une des conditions manque : profit net > 0, alpha net contre le benchmark apparié > 0, profit factor ≥ 1,2, au moins 30 transactions clôturées.
* Si toutes sont remplies : **DÉMONTRÉ** seulement si p < 0,05 ; sinon **NON CONCLUANT**, et on ne trade pas en réel.
* Même « démontré » ne vaudrait qu'à confirmer sur une autre période avant le moindre euro réel.

**Puissance statistique** : si l'effet historique est réel (t ≈ 0,04 par racine carrée de jour), six mois donnent en moyenne t ≈ 0,5. Un résultat non concluant est donc le plus probable même si l'idée est bonne ; on ne conclura à un avantage que si les résultats le montrent clairement, et on abandonnera sinon, sans changer un seul paramètre.

## 6. Limites connues

* Kraken ne sert que 720 bougies par appel : suffisant (120 requises) ; le régime utilise 720 bougies journalières.
* Les exécutions sont des ordres au marché simulés sur le carnet visible à l'instant du pas ; pas de file d'attente, pas d'impact au-delà du carnet visible, pas de latence réseau modélisée au-delà du retard mesuré du pas.
* Aucune simulation de retrait, de frais de réseau ni d'impôt.
* Le palier de frais réel de votre compte n'est pas vérifié ; la mesure avec une clé en lecture seule (`uqai check --private`) reste à faire pour savoir si 0,40 % est pessimiste.
* Un seul cycle de marché sera observé, sur six mois.

## 7. Statut

| Élément | Statut |
|---|---|
| Moteur du test avant, journal, benchmarks, bilans (`uqai/forward/`, `uqai forward`) | **TESTED** (tests unitaires sur marché simulé ; essai réel d'un pas contre l'API publique Kraken) |
| Isolation : aucun accès à l'exécution, aux clés ou aux endpoints privés | **TESTED** (tests sur le code source et l'architecture) |
| Six mois de paper trading | **NOT STARTED** : démarre à `uqai forward init` sur une machine qui reste allumée |
| Évaluation finale | **NOT STARTED** (possible seulement après 183 jours) |
