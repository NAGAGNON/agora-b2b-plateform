# V2 — Étude de recherche des stratégies (historique, simulée)

> **Tout ce qui suit est historique et simulé. Rien ici n'est une performance réelle, ni une promesse de rendement futur.**
> Prix : Bitvavo (5 m EUR, 1 an). Règles d'instruments : Kraken. Frais : palier de base *publié* de Kraken (maker 0,25 % / taker 0,40 %),
> **non vérifié sur votre compte** (il faut une clé en lecture seule : `uqai check --private`).

## 1. Méthode

1. **Univers** (`uqai research prepare`) : paires EUR de Kraken, classées par liquidité / volume / volatilité / spread, puis croisées avec les données historiques disponibles.
   14 actifs retenus : BTC ETH SOL XRP SUI HYPE ADA TAO NEAR LINK AVAX DOGE XLM LTC (22 candidats mesurés ; les paires avec trop de bougies « sans transaction » sont écartées, voir `AUDIT-V1.md`).
2. **Funnel d'idées** (`uqai research run`) : toutes les stratégies tournent sur tout l'historique ; chaque idée (signal normalisé) est suivie jusqu'à son issue
   (stop / objectif / expiration) **sans aucun filtre** : on mesure d'abord si le signal brut vaut quelque chose, avant que le bot ne le refuse.
3. **Repricing par scénario de frais** (`backtest/costmodel.py`) : le même résultat brut en R est ré-évalué avec différents frais, ordres maker/taker et slippage.
4. **Verdict par stratégie × timeframe** : IS/OOS (moitié ancienne / moitié récente), borne basse bootstrap, part d'actifs positifs, nombre d'idées.
   `EDGE_CANDIDATE` exige un net positif **après frais**, hors échantillon, sur un nombre suffisant d'idées et plusieurs actifs.
5. **Aucun assouplissement des filtres pour produire des trades.** Les seuils du ranking et du Risk Engine n'ont pas été touchés.

## 2. Résultat principal

Population complète d'idées : 66 837 (15 m : 42 962 ; 1 h : 17 175 ; 4 h : 6 700), 59 868 résolues et exécutables, 14 actifs, 13 stratégies × 3 timeframes (36 tests évaluables).

| Scénario de frais | LOSING | INCONCLUSIVE | TOO_FEW | EDGE_CANDIDATE |
|---|---|---|---|---|
| `base_tier_maker_targets` (objectifs en limite maker : **borne haute**) | 30 | 5 | 1 | **0** |
| `v1_all_taker_exits` (comportement réel de V1) | 30 | 5 | 1 | **0** |
| `base_tier_market_only` | 30 | 5 | 1 | **0** |
| `base_tier_slippage_x2` | 30 | 5 | 1 | **0** |
| hypothétique frais 0,10 % / 0,20 % | 30 | 5 | 1 | **0** |
| hypothétique frais 0,00 % / 0,10 % (irréaliste pour 300 €) | 27 | 8 | 1 | **0** |

**Aucune stratégie n'a d'avantage statistique mesurable après frais dans ces tests.**

Les 5 « INCONCLUSIVE » sont toutes à **4 h** : `trend_following`, `trend_pullback`, `breakout`, `momentum` (net ≈ −0,1 à −0,2 R, hors échantillon proche de 0) et
`volatility_expansion` (brut +0,85 R mais IS −2,8 R / OOS +0,84 R sur 59 idées : instable, un seul regime). « Inconclusive » veut dire : ni rentable ni démontré perdant,
**pas** « presque rentable ». À 4 h, 5 tests sur ~36 = ce que le hasard produit aisément (comparaisons multiples).

### Rendement brut vs coûts

Le rendement **brut** moyen par stratégie est ≈ 0 R (−0,14 à +0,14 R) : les signaux ne prédisent pas mieux que le hasard dans ces données. Les frais font le reste :
un aller-retour spot coûte 0,8 à 1,0 % alors que le stop médian est 0,44 à 1,49 % du prix, soit 0,7 à 2,3 R de frais par trade. Les stratégies à fort volume d'idées
(`smc_ict`, `liquidity_sweep` 15 m) sont les plus perdantes (net −2,5 à −3,5 R par idée).

## 3. Stratégies déficitaires (verdict LOSING, tous scénarios réalistes)

30 tests sur 36, dont : `smc_ict`, `liquidity_sweep`, `breakout_retest`, `funding_rate`, `open_interest`, `liquidation_cascade` (15 m, 1 h **et** 4 h) ;
`mean_reversion`, `trend_pullback`, `trend_following`, `momentum`, `breakout`, `volatility_expansion` (15 m et 1 h).
La plus déficitaire est `liquidation_cascade` 4 h (net −14 R par idée : stops plus minces que les coûts). Les stratégies sur données dérivées (funding, open interest, liquidations) sont toutes perdantes.
`order_flow` n'a pas pu être étudiée sur l'historique (pas de carnet historique) : c'est un trou, pas un résultat.

## 4. Actifs

Rendement net moyen par idée (R, scénario principal, toutes stratégies confondues), du moins mauvais au pire :
TAO −1,26 · NEAR −1,28 · SUI −1,46 · SOL −1,65 · LINK −1,69 · ADA −1,77 · AVAX −1,81 · XLM −1,81 · DOGE −1,95 · ETH −2,05 · XRP −2,19 · BTC −2,66 · LTC −2,80 · HYPE −3,03.
**Tous négatifs.** Les actifs les « moins mauvais » (TAO, NEAR, SUI) le sont parce que leur volatilité est plus grande par rapport aux frais (stops plus larges), pas parce que
les signaux y fonctionnent : le brut y est ≈ 0. BTC et ETH sont parmi les plus chers à trader (stops serrés).

## 5. Longs contre shorts

Sur 59 868 idées : shorts brut +0,023 R / net −2,06 R ; longs brut −0,080 R / net −1,84 R. Différence brute faible. **Le spot ne permet pas de short** : V1 refuse déjà
ces idées (« short not available on this instrument »), ce qui explique une grande part de ses refus, et ne coûte rien en espérance puisque le brut des shorts n'est pas significatif.

## 6. Pourquoi V1 refuse presque tout — et pourquoi c'est correct

Mesuré sur les 22 paires du funnel de référence V1 (30 508 idées) : 96,7 % sont retirées par la règle « net RR ≥ 1,5 après coûts », 55 % par « short impossible en spot ».
Sur 90 survivants, le net moyen est −1,04 R (brut −0,04 R, 22 % de gains) ; si l'on rejoue aussi la règle du Risk Engine (coût ≤ 60 % du stop), restent 44 survivants à −0,69 R.
**Les filtres ne sont pas trop stricts : les idées rejetées sont plus mauvaises (−2,2 R) que les rares idées acceptées.** Assouplir les seuils ferait *entrer* des trades
perdants, pas gagnants. Détail : `AUDIT-V1.md` §3–4.

## 7. Piège rencontré (et corrigé) : un faux avantage par biais de sélection

En construisant une vue « idées négociables (coût ≤ 60 % du stop) », j'ai d'abord filtré sur le coût **réalisé** du scénario. Ce coût est plus bas quand l'objectif est atteint
(sortie maker) : le filtre gardait donc les gagnants. Résultat : 3 faux `EDGE_CANDIDATE` (breakout, breakout_retest, trend_pullback à 15 m, brut ≈ +0,6 R, objectif atteint 53 % du temps
contre 33 % attendus pour un 2R/1R neutre). C'est un **biais d'anticipation**. Détecté en regardant les tranches de taille de stop (brut ≈ 0 partout) et les raisons de sortie.
Corrigé : le filtre utilise le coût **ex ante** (entrée + sortie par stop, indépendant du résultat) ; test de non-régression
`test_filtering_ideas_on_the_realised_cost_manufactures_an_edge_but_the_ex_ante_cost_does_not`. Avec le filtre corrigé, sur les idées négociables (24,7 % de la population) :
25 LOSING, 8 INCONCLUSIVE, 3 TOO_FEW, **0 EDGE_CANDIDATE**.

## 8. Maker contre taker, slippage, remplissages partiels (V2-3)

* **Maker contre taker** : l'écart entre `base_tier_maker_targets` et `v1_all_taker_exits` est faible (≈ 0,01 à 0,06 R par idée) et ne change aucun verdict. Attention : V1 gère le
  take-profit **en logiciel** (donc en taker) et le spot n'a pas d'OCO ; le scénario « maker » est une **borne haute** qui demanderait des changements opérationnels.
* **Slippage ×2** (8 / 24 bps) : aucun verdict ne change.
* **Pénétration exigée pour un ordre limite** (le prix doit traverser le niveau d'au moins 5 bps, pas seulement l'effleurer ; 15 m, 14 actifs) : les stratégies à entrée limite se dégradent
  (`trend_pullback` brut −0,06 → −0,15 R, `breakout_retest` −0,10 → −0,21 R, `smc_ict` −0,12 → −0,28 R) ; 12/12 tests LOSING. L'hypothèse de remplissage au toucher de V1 est donc **optimiste**, jamais pessimiste.
* **Remplissages partiels** : le paper de V1 plafonne un ordre limite à 10 % du volume de la bougie 5 m. Sur les volumes **Bitvavo** (plus petits que ceux de Kraken, donc borne pessimiste),
  un ordre de 100 € dépasse ce plafond dans 25 à 61 % des bougies pour LTC, AVAX, DOGE, XLM, LINK, SUI, TAO, NEAR, mais seulement 1 à 4 % pour BTC, ETH, XRP, SOL.
  Avec 300 € de capital, **les altcoins moins liquides se rempliraient partiellement ou tard** : un argument de plus pour rester sur les actifs les plus liquides.
* **Frais réels du compte** : `uqai check --private` lit déjà le palier réel (Kraken `TradeVolume`) avec une clé **lecture seule** et V1 l'utilise pour le ranking, le Risk Engine et le cycle.
  **Je n'ai pas de clé** : le palier utilisé ici est le palier de base publié. À vérifier avant toute décision.

## 9. Ce que cette étude ne prouve pas

* Pas de carnet historique : le slippage est un modèle, pas une mesure ; `order_flow` non testée sur l'historique.
* Bitvavo n'est pas Kraken ; survivance (les paires liquides *aujourd'hui*) ; un an dans un seul régime de marché.
* Les paramètres des stratégies sont ceux de V1 ; **aucune optimisation** n'a été faite (délibérément : optimiser sur ces données créerait de l'overfitting).
* Absence d'avantage ≠ preuve d'absence : un signal différent (autre horizon, autres données) pourrait en avoir un. Ces 13 stratégies, telles quelles, n'en ont pas montré.

Reproduire : `uqai research prepare && uqai research derivs && uqai research run --tfs 15m,1h,4h && uqai research report` (voir `README.md` de ce dossier).
