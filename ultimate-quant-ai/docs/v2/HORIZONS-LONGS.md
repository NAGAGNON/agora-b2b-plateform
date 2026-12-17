# Étude quantitative des horizons longs (4 h → 1 jour, détention 1 → 40 jours)

> **Tout ce qui suit est une simulation sur historique réel.** Aucune ligne n'est une performance réelle, aucune n'est une prévision. Le trading réel n'a jamais été activé.

## 1. Verdict

**Aucune stratégie ne présente un avantage statistique démontré après frais.** Une seule idée mérite d'être approfondie ; toutes les autres sont à abandonner.

| Question | Réponse chiffrée |
|---|---|
| Les horizons longs offrent-ils un avantage ? | **Pas en général.** Sur 704 configurations, la médiane de l'alpha est **négative à chaque timeframe** (4 h −2,6 · 8 h −2,4 · 12 h −2,2 · 1 j −1,3 pb/jour sur la période de développement). Ce qui compte n'est pas la taille de la bougie mais **la durée de détention** : en dessous de 3 jours, l'alpha médian de chaque famille est négatif ou quasi nul (breakout : −1,4 pb/j à 1 jour, +1,0 à 2 jours, +3,4 à 3 jours). |
| Une configuration passe-t-elle la correction des tests multiples ? | **Non.** 0 sur 704 (FWER < 5 %), 0 (Benjamini-Hochberg < 10 %). Le meilleur : `8h\|breakout\|N=20\|H40d`, t = 2,60, **p corrigé = 0,57**. 34 configurations ont un p brut < 5 %, contre 35 attendues par hasard. |
| Y a-t-il un signal quelque part ? | **Un indice, pas une preuve** : la famille *breakout* (cassure d'un plus haut sur 20 ou 55 jours, achat seul, détention ≥ 3 jours). |
| Quelle stratégie est rentable ? | **Aucune démontrée.** Le breakout simulé gagne de l'argent en absolu, mais surtout parce que le marché a monté (2019-2024). Son vrai apport est de **moins perdre en marché baissier**, pas de gagner plus. |
| À abandonner | mean reversion, pullback, momentum temporel, momentum cross-sectionnel, swing, et toute détention ≤ 2 jours. |
| À approfondir | breakout long seul, détention 3 à 20 jours, bougies 4 h–8 h. À ce stade c'est une **hypothèse**, pas une stratégie validée. |

## 2. Méthode (ce qui protège contre l'auto-illusion)

* **Données** : bougies natives 4 h / 8 h / 12 h / 1 j de **30 paires EUR** (Bitvavo pour les prix, Kraken pour les règles), du 2019-03-18 au 2026-12-10, barres complètes seulement, aucune bougie inventée (une barre sans transaction est plate au dernier prix). Contrôle : ≤ 0,06 % de jours manquants, aucun volume nul, aucune bougie incohérente.
* **Signaux** : 7 familles (suivi de tendance, breakout, pullback, swing, momentum temporel, momentum cross-sectionnel, mean reversion), **22 jeux de paramètres** × 4 timeframes × **8 règles de sortie** (détention de 1, 2, 3, 5, 10, 20, 40 jours, ou sortie sur signal) = **704 configurations**. Un nombre volontairement fini, fixé avant les résultats, pour que la correction des tests multiples ait un sens.
* **Causalité** : le signal est calculé à la clôture de la barre *t*, l'entrée se fait à l'**ouverture de *t*+1**. Un test vérifie qu'en tronquant le futur les signaux passés ne changent pas.
* **Coûts** : 0,40 % de frais taker (palier de base publié de Kraken — **votre palier réel n'est pas vérifié**) + 0,10 % de spread/slippage, **par côté**, soit 1,0 % l'aller-retour. Les stops exécutés sur un gap sont remplis à l'ouverture, avec 0,2 % de slippage supplémentaire.
* **Alpha** : rendement quotidien de la stratégie **moins la même exposition moyenne détenue passivement**. Il distingue « j'ai gagné parce que le marché a monté » de « j'ai su quand être investi ». Le rendement absolu est rapporté à côté.
* **Fenêtres** : développement 2019-03 → 2024-06 (1 932 jours) ; **validation finale 2024-07 → 2026-12 (893 jours)**, regardée une seule fois pour les finalistes choisis sur le développement.
* **Tests** : bootstrap stationnaire par blocs (≈ 10 jours), corrections **max-t (FWER)** et **Benjamini-Hochberg** sur toute la grille, walk-forward extensible (6 mois) de la *procédure de sélection*, comparaison à des choix aléatoires.
* **Marché mélangé** : la même chaîne appliquée à des marchés où les barres sont dans un ordre aléatoire commun (même corrélation entre actifs, plus aucune tendance), pour mesurer le taux de faux positifs de la méthode.
* **Reproductibilité** : `uqai research longdata` puis `uqai research horizon --null-seeds 40` ; les tables sont dans [`data/horizons/`](data/horizons/). 14 tests unitaires (`tests/test_horizon.py`) couvrent la causalité, la comptabilité des coûts, les stops sur gap, la détection d'un avantage planté, l'absence de découverte sur du bruit pur et la non-fuite du walk-forward.

## 3. Résultats

### 3.1 Comparaison des horizons

Alpha médian (points de base par jour, médiane sur les configurations de chaque case ; **développement | validation finale**).

| Famille | 4 h | 8 h | 12 h | 1 j |
|---|---|---|---|---|
| breakout | **3,0** \| 2,9 | **3,8** \| 2,9 | **3,0** \| 2,5 | **2,6** \| 1,9 |
| trend following | −0,2 \| 0,2 | −0,2 \| 0,2 | −0,3 \| 0,1 | 0,0 \| 0,1 |
| swing | −1,3 \| −0,1 | −1,9 \| 0,4 | −1,4 \| 0,3 | −0,9 \| 1,1 |
| pullback | −3,8 \| −0,5 | −2,8 \| −0,6 | −2,6 \| −0,3 | −1,5 \| −0,1 |
| momentum cross-sectionnel | −3,5 \| −1,5 | −3,1 \| −1,6 | −2,9 \| −1,1 | −2,6 \| −0,9 |
| mean reversion | −6,1 \| −1,5 | −5,3 \| −0,6 | −4,6 \| −0,3 | −1,8 \| −0,3 |
| momentum temporel | −4,5 \| −3,9 | −4,1 \| −3,4 | −4,6 \| −3,4 | −3,7 \| −2,2 |

Par durée de détention (développement) : breakout −1,4 (1 j) · 1,0 (2 j) · **3,4 (3 j) · 3,1 (5 j) · 4,1 (10 j) · 3,2 (20 j) · 3,9 (40 j)** ; le suivi de tendance ne devient positif que sur les longues détentions (1,9 à 20 j, 3,1 à 40 j, 5,0 en sortie sur signal) mais sans significativité (§3.4). La taille de la bougie (4 h contre 1 j) change peu le breakout ; **la durée de détention change tout**, parce qu'elle amortit le coût fixe d'un aller-retour.

### 3.2 Nombre de transactions et robustesse du breakout au sein de la grille

* Médiane de **1 018 transactions par configuration** (minimum 197, maximum 9 612) sur 7,7 ans.
* **86 %** des 96 configurations breakout ont un alpha positif en développement, **80 %** en validation finale. Pour les autres familles : 0 à 9 % (développement), sauf le suivi de tendance (44 %).
* Ce n'est pas un maximum isolé : c'est toute la famille qui est du bon côté, à tous les timeframes et pour toutes les détentions ≥ 3 jours. C'est le meilleur argument en sa faveur — et il ne suffit pas, voir §3.4.

### 3.3 Validation finale (un seul regard)

Les 10 finalistes (meilleurs t en développement, tous des breakout) ont **tous** un alpha positif sur 2024-07 → 2026-12 (de +2,3 à +5,9 pb/jour), alors que le marché équipondéré perdait **−25,9 %**. Mais **aucun** n'atteint t > 2 (le maximum est 1,84) et ce sont dix variantes d'une même idée, pas dix confirmations. Sur l'ensemble des 704 configurations, seulement 45 % ont un alpha positif en validation finale (médiane du rendement net : −2,2 %).

### 3.4 Significativité statistique

| Test | Résultat | Lecture |
|---|---|---|
| Meilleure configuration, corrigée de 704 tests | t = 2,60, p = **0,57** | indiscernable du hasard |
| Walk-forward de la sélection (10 fenêtres de 6 mois, 1 805 jours hors échantillon) | alpha **+2,18 pb/j**, t = 1,71, **p = 0,077** ; choix aléatoires : −1,42 pb/j, et seulement 1,4 % des tirages aléatoires font aussi bien | suggestif, **non significatif à 5 %** |
| Famille breakout seule (72 configurations ≥ 3 j), développement | t = 1,69, p = 0,035, **Bonferroni sur 7 familles : 0,245** | non significatif |
| Famille breakout, validation finale | t = 1,06, p = 0,17 | non significatif |
| Famille breakout, période entière | t = 1,99, p = 0,028, **Bonferroni : 0,19** | non significatif (et le choix de la famille a été fait après avoir vu les données) |
| Marché mélangé (40 mondes sans tendance) | le t maximal atteint ou dépasse 2,60 dans **20 %** des mondes ; la chaîne a produit **1 fausse découverte FWER sur 40** (≈ 2,5 %) et 2 BH | la méthode ne fabrique pas de faux positifs au-delà du niveau annoncé, et le meilleur résultat réel est banal |

Ce que cela signifie : **la méthode est honnête, et ce qu'elle trouve est compatible avec le hasard.** Il y a un indice cohérent en faveur du breakout, pas une démonstration.

### 3.5 Régimes de marché

Régime = tendance de BTC (au-dessus ou en dessous de sa moyenne à 200 jours) × volatilité (30 jours contre sa médiane historique), connu au début du jour (aucun regard sur le futur). Alpha de la famille, pb/jour (t) :

| Famille | haussier calme | haussier agité | baissier calme | baissier agité |
|---|---|---|---|---|
| **breakout** | 4,3 (1,7) | **10,4 (1,8)** | 1,2 (0,5) | **−4,6 (−1,0)** |
| trend following | 2,0 (1,4) | 4,1 (1,3) | 0,1 (0,1) | −3,1 (−0,9) |
| mean reversion | −2,3 (−1,2) | −8,2 (−1,8) | −6,7 (−1,9) | 5,7 (0,7) |
| momentum temporel | −2,4 (−1,9) | −1,4 (−0,6) | −3,5 (−2,2) | −7,2 (−2,3) |
| momentum cross-sectionnel | 0,2 (0,2) | −3,9 (−1,8) | −3,1 (−3,8) | −3,4 (−2,4) |
| pullback / swing | proche de 0 (\|t\| < 1,3) | | | |

(jours : 1 103 / 340 / 639 / 358 ; 395 jours d'échauffement exclus.)

* Le **breakout fonctionne en marché haussier** et **échoue en marché baissier agité**. La mean reversion n'a un signe positif que dans ce dernier régime (t = 0,7, non fiable).
* **Combinaison selon le régime** : par régime, choisir la famille au meilleur t d'*apprentissage* (si t > 1, sinon liquidités), puis l'appliquer au semestre suivant. Résultat hors échantillon : **+0,80 pb/j (t = 0,77)**, contre **+2,05 pb/j (t = 1,23)** pour « toujours breakout ». La combinaison **n'apporte rien** : 56 % des jours elle reste en liquidités faute de famille convaincante, et elle choisit breakout presque partout où elle choisit quelque chose. Pas assez de données par régime pour que le changement de stratégie se justifie.

### 3.6 Frais : le point d'équilibre

Famille breakout et sélection par walk-forward selon le coût **par côté** :

| Coût par côté | Aller-retour | Meilleure config. : p corrigé | Famille, t (période entière) | Walk-forward : alpha pb/j (t) |
|---|---|---|---|---|
| 0,00 % | 0,0 % | **0,009** | 3,38 | 5,13 (3,45) |
| 0,10 % | 0,2 % | **0,034** | 3,10 | 4,54 (3,09) |
| 0,15 % | 0,3 % | 0,061 | 2,96 | 3,90 (2,74) |
| 0,25 % | 0,5 % | 0,21 | 2,68 | 3,12 (2,45) |
| 0,30 % | 0,6 % | 0,31 | 2,54 | 2,76 (2,38) |
| **0,50 % (taker, base)** | **1,0 %** | **0,52** | **1,99** | **2,18 (1,71)** |
| 0,75 % | 1,5 % | 0,70 | 1,29 | 2,26 (0,88) |

**Avant frais, le breakout a un avantage significatif** (p corrigé 0,009). Il **cesse d'être significatif entre 0,10 % et 0,15 % par côté** (frais + spread) — très en dessous de ce qu'un compte de 300 € paie sur Kraken (maker 0,25 %, taker 0,40 % au palier de base) une fois le spread ajouté. Des ordres limites réduiraient le coût mais **ne sont pas garantis d'être exécutés précisément sur une cassure** (sélection adverse) ; je ne l'ai pas supposé.

### 3.7 Stops, univers et biais de survie

* **Stop de protection** (2 / 3 / 5 écarts-types journaliers) : **dégrade** le breakout (alpha médian −0,2 / 1,2 / 2,4 pb/j contre 2,8 sans stop) : les stops sortent sur du bruit avant la reprise.
* **Biais de survie** : l'univers est composé des paires liquides *aujourd'hui* ; HYPE, TAO ou PUMP n'existaient pas avant 2024-2025 et les projets disparus sont absents. En restreignant aux 21 paires listées avant fin 2022 puis aux 9 grandes capitalisations de 2019, le breakout reste positif (alpha médian de validation finale +2,8 puis +1,7 pb/j) mais **sans devenir significatif** (p corrigé 0,66 et 0,64). Je ne peux pas chiffrer le biais restant.
* **BTC + ETH seulement** (exécution exploratoire, hors tables) : meilleur t = 2,17, p corrigé 0,89.

### 3.8 Année par année (breakout, moyenne des 72 configurations ≥ 3 j)

| Année | Alpha (pb/j) | Rendement stratégie | Marché équipondéré |
|---|---|---|---|
| 2019 | +1,0 | +10 % | +3 % |
| 2020 | +10,7 | +122 % | +236 % |
| 2021 | +3,3 | +89 % | +355 % |
| 2022 | +0,9 | **−22 %** | **−71 %** |
| 2023 | +1,5 | +39 % | +145 % |
| 2024 | +6,3 | +61 % | +117 % |
| 2025 | −0,9 | **−17 %** | **−52 %** |
| 2026 (11 mois) | +2,5 | +7 % | −19 % |

Alpha positif 7 années sur 8. **Mais le rendement absolu reste très en dessous du marché dans les années haussières** : le breakout est une stratégie de **réduction de perte**, pas de surperformance.

### 3.9 Ce que cela vaut pour 300 €

Moyenne des 72 configurations breakout ≥ 3 j, coût de base (rendement historique simulé, jamais une prévision) :

| Période | Exposition | Rendement net | Annualisé | Sharpe | Perte maximale |
|---|---|---|---|---|---|
| Validation finale (2,4 ans) | ×1 | +30 % | 11 % | 0,6 | **−35 %** |
| | ×0,25 | +8 % | 3 % | 0,6 | −9,7 % |
| | marché équipondéré | −26 % | −12 % | 0,2 | −74 % |
| Période entière (7,7 ans) | ×1 | +619 % | 29 % | 1,1 | −35 % |
| | ×0,25 | +73 % | 7,4 % | 1,1 | −9,7 % |
| | marché équipondéré | +759 % | 32 % | 0,8 | **−80 %** |

* **Incompatible avec vos limites de risque à pleine exposition** : une perte maximale de −35 % contre une revue à 5 % de drawdown. Ramené à ×0,25 pour rester près de −10 %, le rendement simulé tombe à ~3 à 7 % par an, dont seulement ~3 points relèvent de l'alpha (le reste est l'exposition au marché) : **de l'ordre de 10 € par an sur 300 €**, avant toute erreur d'exécution.
* **Exécutable ?** Les minimums d'ordre Kraken pour les 29 paires EUR présentes vont de 2,1 à 7,9 € (voir `data/horizons/tables/kraken_min_order.csv`) : des positions de 30 à 40 € sont réalisables. **DOGE n'existe pas en EUR sur Kraken** (la simulation l'inclut via Bitvavo). Le dimensionnement V1 (risque de 0,25 % par transaction ÷ distance de stop) donnerait des positions de l'ordre de 6 € (0,75 € de risque ÷ un stop d'environ 12 %, estimation) ; une logique de dimensionnement par exposition de portefeuille serait nécessaire et **n'est pas implémentée**.
* Une même configuration détient en moyenne 2 à 10 positions simultanées (≈ 95 à 136 transactions par an sur l'univers).

## 4. Ce qui n'est pas prouvé, et pourquoi il faut rester prudent

1. **Aucun avantage net de frais n'est significatif** une fois corrigé du nombre d'essais.
2. **Le choix de la famille est postérieur aux données.** Les corrections par famille (Bonferroni) tiennent compte de 7 familles, pas du fait que j'ai regardé les résultats avant de la désigner.
3. **Un seul cycle de marché** (2019-2026) et un marché presque toujours long ; la stratégie n'ouvre aucune position vendeuse (le spot ne le permet pas).
4. **Biais de survie** non éliminé (§3.7). **Prix Bitvavo ≠ prix Kraken** ; l'exécution simulée est au prix d'ouverture de la barre suivante, sans file d'attente ni remplissage partiel (la liquidité réelle de PEPE, PUMP ou VVV à 300 € est un sujet à part).
5. **Le « candidat » est un ensemble** de 72 configurations moyennées, pas une configuration unique prête à trader.
6. **Une validation par le temps est lente** : l'effet estimé est d'environ 0,04 de t par racine carré de jour ; **un an de paper trading donnerait en moyenne t ≈ 0,7**. Aucune expérience raisonnable en direct ne le prouvera. Le paper trading peut réfuter un désastre, pas démontrer un petit avantage.

## 5. Recommandation

* **Zéro euro en réel.** Aucun résultat ne justifie un passage en réel et rien n'a été modifié dans ce sens (le réel exige toujours votre phrase d'autorisation à usage unique ; les dérivés réels restent bloqués).
* **Si vous voulez poursuivre**, une seule voie : figer la spécification du breakout long seul (cassure du plus haut de 20 jours (et 55 jours), détention 5 à 20 jours, bougies 4 h–8 h, univers de la liste Kraken sans DOGE, coût de 0,5 % par côté) **avant** tout nouveau test, la faire tourner en paper avec comptage des transactions, et décider d'avance qu'on l'abandonne si l'alpha net est négatif au bout de 6 mois. Elle peut servir de **superposition de réduction du risque** (moins d'exposition en marché baissier) plutôt que de moteur de profit.
* **Abandonner** : mean reversion, pullback, momentum (temporel et cross-sectionnel), swing, et les détentions ≤ 2 jours. Ces stratégies restent **désactivées** ; rien ici ne les active dans le moteur.
* **Ce qui changerait la conclusion** : des frais réels beaucoup plus bas (palier de volume, maker fiable), des données plus longues ou plus de cycles, ou un avantage sur un autre type de signal (données dérivées, flux d'ordres) — déjà évalués à des horizons courts dans [STUDY](STUDY.md).

## 6. Reproduire

```bash
cd ultimate-quant-ai && . .venv/bin/activate
uqai research longdata --top 30             # bougies 4h/8h/12h/1j natives, lecture publique seule
uqai research horizon --null-seeds 40       # grille, validation, walk-forward, régimes, coûts, marché mélangé (~4 min)
uqai research horizon --quick               # sans balayages de coûts, stops, cohortes ni marché mélangé
```

Les sorties (`report.json` et 15 tables CSV) sont écrites dans `var/research/long/study/` et copiées dans [`data/horizons/`](data/horizons/).

## 7. Statut

| Élément | Statut |
|---|---|
| Moteur d'étude horizons longs (`backtest/horizon.py`, `horizon_study.py`) | **TESTED** (14 tests : causalité, coûts, stops, bruit, avantage planté, walk-forward) |
| Commandes `uqai research longdata / horizon` | **TESTED** (exécution complète sur données réelles ; test de bout en bout sur données synthétiques) |
| Stratégie breakout swing dans le moteur de trading | **NOT IMPLEMENTED** (volontairement) |
| Dimensionnement par exposition de portefeuille (swing) | **NOT IMPLEMENTED** |
| Paper trading de la spécification figée | **NOT IMPLEMENTED** (en attente de votre décision) |
| Avantage statistique démontré | **NON** |
