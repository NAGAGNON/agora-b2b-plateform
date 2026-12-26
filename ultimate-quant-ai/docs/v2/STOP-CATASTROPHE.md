# Étude du stop de catastrophe pour le Breakout Long figé

**Statut : étude comparative uniquement.** Rien n'est intégré. La spécification figée (`src/uqai/forward/breakout_4h_n20_h5d.json`, SHA-256 `93039e28…4193`) n'est pas modifiée : un test échoue si elle l'est. Le moteur principal, le Risk Engine, le runtime et la CLI ne sont pas modifiés. Aucun mode réel n'est connecté, aucune clé n'est utilisée, et le test avant de 6 mois n'est pas démarré.

Toutes les valeurs sont **simulées sur l'historique** (bougies 4 h en euros, 29 paires, 2019-03-08 → 2026-12-10, prix Bitvavo, les mêmes que [HORIZONS-LONGS](HORIZONS-LONGS.md)). Aucune n'est une performance réelle.

## 1. Conclusion

**Recommandation : la stratégie est incompatible avec les contraintes de risque du moteur principal, à ce capital et à ces limites. Il ne faut pas l'y intégrer.**

Trois constats, chacun sur les chiffres de ce document :

1. **Aucun stop n'améliore quoi que ce soit.** Sur 20 variantes, aucune n'augmente le rendement net, le profit factor ou l'espérance, que ce soit en développement, en validation ou sur la période complète. Le drawdown maximal du portefeuille n'est réduit que sur la fenêtre de développement (de 2 à 4 points pour quelques variantes) et jamais en validation ni sur la période complète. Le test apparié donne `p_amélioration ≈ 1,0` partout (§6). Une partie des stops dégrade le résultat de façon statistiquement significative après correction des tests multiples.
2. **Les stops que le Risk Engine peut dimensionner détruisent l'avantage supposé.** Le moteur impose un stop sur chaque position et dimensionne depuis le risque. Avec ses limites par défaut, un stop de 10 % ramène la position de 15 € à 6,8 €, et au-delà de 13,8 % l'ordre passe sous le minimum de 5 € et est refusé (§8). Tous les stops de cette zone sont perdants sur la fenêtre de validation.
3. **Les stops qui préservent le résultat ne protègent ni ne passent le moteur.** Un stop à 30 % (ou ATR × 8, ou plus bas des 20 jours) change peu les résultats : il se déclenche dans 1 à 3 % des trades. Mais le moteur le refuse (2,4 € < 5 €), et dans les cas de krach, la perte dépasse le niveau du stop. Il ne ferait que satisfaire un invariant, sans protéger.

En outre, **l'hypothèse de base reste non démontrée** : +75,8 % en développement, mais +1,0 % (profit factor 1,01) sur les 893 derniers jours (§3). Aucun résultat ci-dessous ne peut changer ce point.

## 2. Ce qui a été étudié

**Stratégie figée, inchangée** : entrée à l'ouverture de la bougie suivant une cassure du plus haut des 20 jours (clôture 4 h > plus haut des 120 bougies précédentes, front montant), détention de 5 jours, 5 % du capital par position, 5 positions au plus (25 % d'exposition), 300 € fictifs, classement des entrées par force de la cassure. Même coût que l'étude d'origine : 0,40 % taker + 0,10 % de demi-spread/slippage par côté, soit 1,0 % l'aller-retour, et 0,20 % de slippage supplémentaire quand un stop se déclenche.

**Seul le stop varie** (21 variantes définies avant le calcul) :

| Famille | Variantes | Niveau |
|---|---|---|
| Pourcentage fixe | 5 ; 7,5 ; 10 ; 15 ; 20 ; 25 ; 30 % | prix d'entrée × (1 − p) |
| Volatilité (ATR) | ATR(14 jours) × 2, 3, 4, 5, 6, 8 | ATR calculé sur les **jours clos** uniquement, plafonné à 50 % |
| **Perte maximale en euros** | 0,25 ; 0,50 ; 0,75 % du capital (variantes `risk`) | distance = R/5 % − coûts |
| Plus bas des 20 jours | `range30` | plus bas des 120 bougies précédentes, plafonné à 30 % |
| Stop suiveur (chandelier) | `trail3`, `trail4`, `trail5` | plus haute clôture − k × ATR, ne descend jamais |

**Le stop en euros** : avec un lot fixe de 5 % du capital, une perte maximale de R % du capital équivaut mécaniquement à un stop en pourcentage de R/5 % − 1,2 % de coûts, soit 3,8 % (R = 0,25 %), 8,8 % (0,50 %) ou 13,8 % (0,75 %). Ce n'est donc pas un mécanisme distinct : c'est un pourcentage fixe dérivé des limites de risque. Ces trois variantes sont les seules qui découlent des limites du moteur plutôt que du choix d'un paramètre.

**Mécanique, sans anticipation** : signal lu à la clôture de la bougie t, entrée à l'ouverture de t+1 ; le stop est comparé au plus bas de chaque bougie dès celle d'entrée ; si la bougie **ouvre sous le stop** (gap), la sortie se fait à l'ouverture, pas au niveau du stop ; le suiveur n'utilise que des clôtures déjà connues. Une sortie sur stop libère la place pour la bougie suivante.

**Critères d'évaluation** : formulés après un premier survol de six variantes (essai de fumée) et **avant** l'exécution complète de l'étude. Un stop n'est « potentiellement acceptable » que si les trois conditions sont réunies :

1. aucune dégradation significative après correction des tests multiples ;
2. un rendement net non négatif sur la fenêtre de validation (2024-07 → 2026-12) ;
3. dimensionnable par le vrai Risk Engine à 300 € (ordre approuvé, ≥ 5 €, et au moins la moitié du lot figé de 15 €).

## 3. La référence sans stop

| Fenêtre | Rendement net | Drawdown max | Profit factor | Trades | Espérance/trade |
|---|---|---|---|---|---|
| Complète (2 835 j) | +77,5 % | −23,5 % | 1,20 | 1 097 | +1,15 % |
| Développement (jusqu'au 2024-07-01) | +75,8 % | −20,9 % | 1,33 | n.d. | n.d. |
| **Validation** (893 j) | **+1,0 %** | −19,0 % | **1,01** | 400 | +0,16 % |

Exposition moyenne réellement utilisée : 9,7 % (le plafond est 25 %). Frais et coûts payés sur la période complète : 259 € pour un profit net de 233 €. Le panier équipondéré passif a fait +975 % (drawdown −79 %) sur la période complète et −23 % (drawdown −73 %) en validation.

La stratégie sans stop a donc un risque de queue réel : le pire trade isolé vaut −57 % (−14 € à 5 % du capital).

## 4. Comparaison des variantes (portefeuille, lot 5 %, 5 positions)

| Variante | Net complet | Drawdown | PF | Trades | Stops déclenchés | Net validation | PF validation |
|---|---|---|---|---|---|---|---|
| **Sans stop** | **+77,5 %** | **−23,5 %** | **1,20** | 1 097 | 0 % | **+1,0 %** | **1,01** |
| 5 % | −3,2 % | −35,9 % | 0,99 | 1 365 | 61,9 % | −11,5 % | 0,88 |
| 10 % | +27,6 % | −27,8 % | 1,08 | 1 167 | 33,7 % | −4,3 % | 0,96 |
| 15 % | +22,9 % | −29,1 % | 1,06 | 1 123 | 16,4 % | −8,8 % | 0,91 |
| 20 % | +22,9 % | −32,8 % | 1,06 | 1 112 | 8,7 % | −12,7 % | 0,87 |
| 30 % | +60,4 % | −27,2 % | 1,16 | 1 099 | 1,8 % | −4,0 % | 0,96 |
| ATR × 2 | +28,9 % | −29,0 % | 1,08 | 1 136 | 26,4 % | −10,1 % | 0,90 |
| ATR × 4 | +40,9 % | −27,2 % | 1,11 | 1 104 | 5,3 % | −6,9 % | 0,93 |
| ATR × 8 | +61,3 % | −27,7 % | 1,16 | 1 098 | 0,8 % | −4,4 % | 0,95 |
| **Euros 0,25 %** (stop 3,8 %) | −19,3 % | −38,2 % | 0,93 | 1 503 | 70,1 % | −11,2 % | 0,88 |
| **Euros 0,50 %** (stop 8,8 %) | +18,5 % | −27,6 % | 1,05 | 1 198 | 40,1 % | −4,3 % | 0,96 |
| **Euros 0,75 %** (stop 13,8 %) | +12,8 % | −32,1 % | 1,04 | 1 131 | 20,0 % | −12,9 % | 0,87 |
| Plus bas 20 j (≤ 30 %) | +61,8 % | −27,4 % | 1,16 | 1 100 | 3,2 % | −4,1 % | 0,96 |
| Suiveur ATR × 4 | +33,4 % | −25,5 % | 1,10 | 1 109 | 9,3 % | −5,3 % | 0,94 |
| Suiveur ATR × 5 | +51,3 % | −26,0 % | 1,14 | 1 103 | 4,2 % | −3,6 % | 0,96 |

La table complète (21 variantes, fenêtres complète, développement et validation) est dans `data/stops/portfolio_metrics.csv`.

**Lecture** :

- Tous les stops serrés ou moyens coûtent des centaines de points de rendement et alourdissent le drawdown. Plus le stop est large, plus le résultat se rapproche de la référence, sans jamais la dépasser : **la courbe de sensibilité est monotone, sans plateau favorable ni point optimal**.
- Pourquoi un stop coûte : parmi les trades qu'un stop coupe, de 7 % à 30 % auraient fini gagnants sans lui ; chaque sortie est aussi payée au prix du stop plus 0,20 % de slippage, puis le titre peut revenir (nouveaux signaux, nouveaux frais). Le stop de 5 % déclenche dans 62 % des cas : c'est du bruit, pas une protection de catastrophe.
- Le drawdown du portefeuille ne s'améliore ni sur la période complète (le meilleur, −25,5 %, est pire que −23,5 %) ni en validation (de −19,0 % sans stop à −20,7 % au mieux). Il s'améliore de 2 à 4 points en développement pour quelques variantes (suiveur × 3 : −17,0 % contre −20,9 % ; ATR × 2 : −17,7 %), un effet qui ne se retrouve pas ensuite. Le trade le plus mauvais est plafonné (−11 % à 10 %, −31 % à 30 %), mais le portefeuille ne perd pas moins pour autant.
- Le pire jour du portefeuille n'est pas meilleur non plus (−3,5 % sans stop, de −2,9 % à −6,9 % avec stop selon la variante). Comme le chemin du capital change avec les sorties, cette comparaison est dépendante de la trajectoire.

## 5. Niveau des trades (sans contrainte de places, une position par actif)

Cette vue isole l'effet du stop trade par trade (1 731 entrées sans stop). Extraits (`data/stops/trade_level.csv`) :

| Variante | Moy. nette/trade | Pire trade | CVaR 5 % | Écart moyen vs sans stop (appariés) | Stops en gap |
|---|---|---|---|---|---|
| Sans stop | +1,67 % | −54,0 % | −21,7 % | — | — |
| 10 % | +0,81 % | −11,3 % | −11,1 % | −0,87 pt | 0,6 % |
| ATR × 4 | +1,39 % | −49,0 % | −22,7 % | −0,24 pt | 2,5 % |
| ATR × 8 | +1,57 % | −50,6 % | −23,1 % | −0,10 pt | 0 % |
| Euros 0,50 % | +0,72 % | −10,1 % | −9,9 % | −0,92 pt | 0,5 % |
| Plus bas 20 j | +1,51 % | −30,8 % | −22,7 % | −0,14 pt | 1,8 % |

- **Gaps et slippage** : les ouvertures sous le stop sont rares sur bougies 4 h en crypto (0 à 7 cas selon la variante, pour 1 100 à 1 400 trades). Le dépassement moyen sous le niveau du stop est de 0,12 % à 0,20 %, qui est essentiellement l'hypothèse de slippage de stop (0,20 %).
- **Un stop large ne protège pas des krachs** : avec ATR × 8, le pire trade reste à −50,6 % et la CVaR 5 % est un peu **pire** que sans stop (−23,1 % contre −21,7 %), car le niveau est loin et la sortie coûte 0,20 % de plus. Seuls les stops en pourcentage et le plus bas des 20 jours (plafonnés à 30 %) bornent le pire cas.
- **Limite de cette modélisation** : elle suppose que le stop est exécuté au niveau (ou à l'ouverture en cas de gap). En marché réel, une cascade, une panne d'exchange ou un carnet vide donnent une exécution bien pire. Cela ne figure pas dans les données.

## 6. Significativité et surajustement

Test apparié du rendement journalier (variante − référence), bootstrap par blocs (2 000 reconstitutions, blocs de 10 jours en moyenne), p-valeur unilatérale corrigée du risque d'erreur global sur les 20 variantes (max-t) :

| | Amélioration (p corrigé) | Dégradation significative (p corrigé < 0,05) |
|---|---|---|
| Fenêtre complète | **≈ 1,0 pour les 20 variantes** | pourcentage 5 %, 15 %, 20 %, 25 % ; ATR × 3, 4 ; euros 0,25 % et 0,75 % ; suiveur 3, 4 |
| Développement | ≈ 1,0 | euros 0,25 % et 0,75 % |
| Validation | ≈ 1,0 | pourcentage 20 % |

Au niveau des trades (apparié, groupé par jour d'entrée), la dégradation est significative pour 11 des 20 variantes en complet (p corrigé ≤ 0,05 : tous les pourcentages de 5 à 25 %, ATR × 2, les trois stops en euros, suiveur × 3). Les 9 autres sont les stops les plus larges, les ATR × 3 à 8 et les suiveurs × 4 et × 5, sans amélioration pour autant. **Aucune variante n'est significativement meilleure que l'absence de stop, sur aucune fenêtre.**

Garde-fous contre le surajustement :

- aucune variante n'a été choisie sur ses résultats ; la grille a été définie en entier avant le calcul ;
- aucun paramètre de la stratégie n'a été touché, aucun filtre assoupli ;
- walk-forward sur la *procédure de sélection* d'un stop : 10 périodes de 6 mois (2022-01 → 2026-12-10), critère fixé à l'avance (rendement d'apprentissage / drawdown), fenêtre d'apprentissage croissante. Le stop sélectionné hors échantillon fait **−5,7 %**, la référence sans stop **+0,9 %**, des choix aléatoires −0,5 % par période ; t apparié −1,42. Le critère choisit presque toujours le stop le plus large (plus bas des 20 jours ou ATR × 8), c'est-à-dire le plus proche de l'absence de stop.

## 7. Régimes de marché

Régime = tendance du BTC (au-dessus ou sous sa moyenne à 200 jours) × volatilité (30 jours contre sa médiane historique), connu au début de chaque journée. Sans stop :

| Régime | Jours | Rendement cumulé | PF | Trades |
|---|---|---|---|---|
| Haussier, forte volatilité | 340 | +16,6 % | 1,71 | 143 |
| Haussier, faible volatilité | 1 103 | +28,6 % | 1,16 | 529 |
| Baissier, faible volatilité | 639 | +1,2 % | 1,02 | 252 |
| **Baissier, forte volatilité** | 358 | **−1,5 %** | **0,78** | 89 |
| Échauffement (2019-20) | 395 | +18,8 % | 2,15 | 84 |

Les stops agissent à contresens :

- **Là où la stratégie gagne** (haussier, forte volatilité), les stops serrés la détruisent : euros 0,50 % → −1,1 % (stops déclenchés 48 %), euros 0,25 % → −11,4 % (82 %), contre +16,6 % sans stop.
- **Là où elle perd** (baissier, forte volatilité), les stops n'aident pas : ATR × 4 → −5,4 % contre −1,5 % sans stop.

Ce sont les cassures volatiles en marché haussier qui produisent l'avantage supposé, et ce sont précisément celles qu'un stop proche coupe.

## 8. Compatibilité avec l'invariant du Risk Engine

Le moteur d'exécution **ferme toute position gérée sans stop** (« managed position without any stop »). La stratégie figée n'a pas de stop, donc elle ne peut pas y tourner telle quelle. Cela a été vérifié ici en interrogeant le **vrai** `RiskEngine.size_and_validate` (inchangé, limites par défaut, équité 300 €, lecture seule) :

| Stop | Taille de la 1re position | Part de l'équité | Positions acceptées d'affilée (non corrélées / dans un même groupe corrélé) |
|---|---|---|---|
| 3 % | 18,5 € | 6,2 % | 3 / 2 |
| 3,8 % | 15,4 € | 5,1 % | 3 / 2 |
| 5 % | 12,4 € | 4,1 % | 3 / 2 |
| 7,5 % | 8,8 € | 2,9 % | 3 / 2 |
| 10 % | 6,8 € | 2,3 % | 3 / 2 |
| 13,8 % | 5,05 € | 1,7 % | 3 / 2 |
| **15 %** | **refusé** (4,67 € < 5 €) | — | 0 |
| **20 %, 25 %, 30 %** | **refusé** | — | 0 |

Conséquences :

- Le moteur dimensionne par le risque (0,25 % par trade). Le lot figé de 15 € ne tient que pour un stop de 3,8 % ou moins : un stop de catastrophe réaliste (≥ 10 %) ne conserve **pas la stratégie testée**, il en crée une autre, avec des positions de moins de la moitié de la taille.
- Plafonds de concurrence : 3 positions au plus (2 si elles appartiennent au même groupe corrélé) contre les 5 positions de la spécification. Les cassures crypto sont corrélées : l'exposition réellement atteignable est donc bien inférieure aux 25 %.
- Plafond de risque ouvert à 1 % : à 0,50 % par trade, 2 positions au plus, et dans la simulation 606 entrées ont été refusées par ce plafond, contre 589 prises.

**Simulation avec le dimensionnement du moteur** (analyse, pas un changement de la stratégie) :

| Stop (risque, positions max) | Net complet | Drawdown | PF | Trades | Exposition moy. | Net validation |
|---|---|---|---|---|---|---|
| 3,8 % (0,25 %, 3) | −13,3 % | −31,5 % | 0,93 | 1 153 | 4,7 % | −5,7 % |
| 8,8 % (0,50 %, 2) | +8,0 % | −27,0 % | 1,05 | 589 | 4,0 % | −2,3 % |
| 13,8 % (0,75 %, 1) | +2,6 % | −20,4 % | 1,03 | 358 | 2,8 % | −7,7 % |

Aucune de ces trois configurations ne bat la référence, et aucune n'est positive en validation.

Par ailleurs, d'après la **lecture** du code de `ranking.py` (non exécuté ici), le classement des opportunités exige un ratio rendement/risque minimal (1,5) et un plafond coût/gain (35 %) qui supposent un objectif de prix. La stratégie figée n'en a pas. Un branchement demanderait donc aussi un objectif artificiel, ce qui serait une nouvelle modification de la stratégie.

## 9. Application des critères du §2

| Stop | 1. Pas de dégradation significative | 2. Validation ≥ 0 | 3. Dimensionnable (≥ 7,5 € et approuvé) | Verdict |
|---|---|---|---|---|
| 30 %, ATR × 8, plus bas 20 j | oui | **non** (−4 %) | **non** (refusé ou < 5 €) | rejeté |
| 10 % | oui (p = 0,11) | **non** (−4,3 %) | **non** (6,8 € < 7,5 €) | rejeté |
| Euros 0,50 % | limite (p ≈ 0,05) | **non** (−4,3 %) | oui (7,6 €, de justesse) | rejeté |
| Euros 0,25 % / 0,75 %, 5 %, 15 à 25 %, ATR × 3 et × 4, suiveurs × 3 et × 4 | **non** (dégradation significative) | non | — | rejeté |
| Suiveur × 5 | oui (p = 0,08) | **non** (−3,6 %) | non évalué | rejeté |

**Aucune variante ne remplit les trois conditions.**

## 10. Limites statistiques

- **Un seul cycle de marché** (2019-2026) : un grand marché haussier (développement), puis 893 jours sans rendement. 1 100 trades sur la période, mais fortement corrélés entre eux (les cassures arrivent par vagues) : le nombre efficace d'observations est bien plus faible.
- **Prix Bitvavo, pas Kraken**, bougies 4 h : les sorties intrabougies et les carnets réels ne sont pas modélisés. Les stops sont supposés exécutés au niveau.
- **Biais de survie** non éliminé : l'univers de 29 actifs est celui d'aujourd'hui (voir HORIZONS-LONGS).
- **Les tests de dégradation ne sont pas des preuves d'inutilité** : ils mesurent la dégradation moyenne sur ces données. Un stop serré peut protéger contre un événement hors échantillon.
- **Le test avant de 6 mois** aurait très peu de puissance statistique (t ≈ 0,5 attendu si l'effet est réel). Il ne départagerait pas ces variantes.
- **La référence est INCONCLUSIVE** (meilleure p corrigée 0,57 dans l'étude d'origine) : tout ce qui précède porte sur une hypothèse non démontrée.
- Les critères du §2 ont été fixés après un survol de six variantes (essai de fumée), avant l'exécution complète. Le résultat est trop net pour que ce point change la conclusion, mais il est à signaler.

## 11. Autres approches et pistes écartées

- **Plafond de taille plutôt que stop** : le lot est limité à 5 % du capital, donc la perte maximale par position est de 15 € même si l'actif tombe à zéro, et de 25 % du capital si les 5 positions se perdent entièrement. C'est une protection par dimensionnement, pas un stop. Elle ne satisfait pas l'invariant du moteur et n'est pas proposée comme intégration.
- **Stop de catastrophe large « pour la forme »** (30 %, ATR × 8) : neutre en moyenne, mais il ne protège pas dans les krachs avec gap et donnerait un faux sentiment de protection. Non retenu.
- **Stop fantôme du Kraken CLI paper** (déjà intégré pour la venue simulée) : il émule un stop sur des prix échantillonnés. Il ne change pas ces conclusions : il serait même moins protecteur qu'un stop sur la plateforme.

## 12. Décisions à prendre (aucune n'est prise ici)

1. **Garder le Breakout Long en recherche indépendante** (module `uqai.forward`, sans stop), ce qui n'exige aucun branchement au moteur principal : c'est l'option cohérente avec ces résultats.
2. Ne pas modifier les limites du Risk Engine pour faire passer cette stratégie (plafonds de positions, de risque ouvert, minimum d'ordre) : ces limites protègent le capital de 300 €.
3. Si une stratégie avec un stop naturel (niveau d'invalidation structurel) est un jour étudiée, elle devrait être testée avec ce stop dès le départ, pas avec un stop ajouté après coup.

## 13. Reproduire

```bash
python -m uqai.backtest.catastrophe var/research/long/candles.pkl docs/v2/data/stops
python -m pytest tests/test_catastrophe.py -q
```

Le calcul complet dure environ une minute. Les tables sont dans `data/stops/` (`portfolio_metrics`, `trade_level`, `paired_*`, `regimes`, `walk_forward_folds`, `engine_compat`, `engine_sizing`, `report.json`). Le module est `src/uqai/backtest/catastrophe.py` ; il lit la spécification figée sans l'importer et n'a aucun lien avec l'exécution, les clés ou le moteur réel.
