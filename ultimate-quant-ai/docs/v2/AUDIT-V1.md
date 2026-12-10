# Audit de la V1 (avant toute modification V2)

Date de l'audit : 10 décembre 2026. Périmètre : `ultimate-quant-ai/` au commit `91e1a04` (V1 livrée).
**Rien de ce document n'est une performance réelle.** Les chiffres viennent de (1) la lecture du code, (2) une rejouée de la logique de filtrage de
la V1 sur un an de bougies historiques réelles, (3) un run paper de contrôle. Ce sont des mesures historiques et simulées : elles ne garantissent rien.

## 0. Verdict en cinq lignes

1. La V1 est une bonne base technique (chemin unique live/paper/backtest, Risk Engine indépendant, exécution idempotente) : **aucun module fonctionnel n'est
   à jeter**, la V2 s'y ajoute sans les réécrire.
2. La V1 refuse presque tout, et **ce n'est pas un filtre mal calibré** : sur 22 paires et un an, 28 731 idées de stratégies ont pu être mesurées jusqu'à leur
   sortie ; leur **R moyen brut est ≈ 0** (−0,14 à +0,14 R selon la stratégie) alors que le coût aller-retour vaut 0,8–1,0 % du prix, soit 0,7 à 2,3 R pour des
   stops de 0,4–1,5 %. Les idées refusées perdent en moyenne **−2,2 R** après frais ; les 90 qui franchissent tous les filtres du classement perdent **−1,0 R** ; en y ajoutant la règle « coût ≤ 60 % du stop » du Risk Engine (rejouée après coup), il en reste 44 qui perdent **−0,7 R** (échantillons trop petits pour conclure).
3. Les raisons du refus sont structurelles : le coût dépasse le mouvement attendu (96,7 % des idées), le spot ne peut pas vendre à découvert (55 % des idées sont des shorts).
4. Quatre des treize stratégies ne peuvent pas être testées sur des bougies (order flow, funding, open interest, liquidations) : V1 ne branchait aucune donnée pour elles.
5. Assouplir les seuils pour faire plus de trades ferait entrer des idées qui perdent en moyenne plus de 2 R : **on ne le fait pas**. Le levier d'amélioration est ailleurs
   (horizons plus longs où le coût pèse moins en R, univers plus large, données dérivées, vérification statistique hors échantillon) : c'est l'objet de la V2.

## 1. Méthode et limites de l'audit

* **Code** : lecture de la chaîne de décision (`analyzer` → stratégies → `ranking` → `decision` → `adaptive` → Risk Engine → exécution), de la configuration par défaut
  et des documents V1.
* **Empirique** : `backtest/funnel.py` (nouveau, additif) rejoue la vraie chaîne d'analyse de la V1 sur chaque idée et, pour chaque idée, calcule la sortie
  *triple barrière* causale (entrée à l'ouverture suivante, le stop gagne les égalités à l'intérieur d'une bougie, gaps de stop, coût aller-retour retranché). Il lance le **vrai** `OpportunityRanker`,
  puis rejoue les filtres « pas de short sur le spot », « contradiction » et « score minimal ». Il ne rejoue **pas** l'état du compte (mode adaptatif, cooldowns, slots), ni l'EV de `decision.py`, ni les contrôles du Risk Engine (sauf la règle coût/stop, rejouée après coup, §3.1) :
  le nombre d'idées qui franchissent tous les filtres est donc un **majorant** de ce que la V1 aurait réellement tradé.
* **Données** : 365 jours de bougies 5 min **Bitvavo** en EUR pour 22 paires (Kraken ne sert que 720 bougies par appel ; c'est la limite documentée en V1). Les prix sont ceux de Bitvavo,
  les règles de trading (pas, minimum d'ordre, frais publiés) celles de Kraken. L'écart de prix entre places n'est pas mesuré ici.
* **Frais** : paliers de base publiés par Kraken (maker 0,25 % / taker 0,40 %) ; **le palier réel de votre compte n'a pas pu être lu** (il faut une clé API ; aucune n'a été fournie).
* **Univers** : les paires liquides d'aujourd'hui (biais de survivance) ; les nouvelles cotations de l'année n'y sont pas.
* **Run paper de contrôle** : la V1, inchangée, tourne en paper avec 300 € fictifs sur les données publiques réelles de Kraken (fichiers dans `var/paper_v1/`, non versionnés).
* Cette étude porte sur les signaux à 15 min (réglage par défaut de la V1) ; les autres horizons sont étudiés en V2 (document `STUDY`).

## 2. Constats sur le code

| # | Constat | Gravité | Preuve | Traitement V2 |
|---|---|---|---|---|
| C1 | Les filtres durs du `ranking.py` sont cohérents entre eux : qualité des données, blackout news, spread > 0,30 %, **R:R net < 1,5 après coûts**, **coût > 35 % de la récompense**, mouvement avancé/épuisé, régime exceptionnel/désordonné/liquidité faible, statut de l'instrument, régime défavorable à la stratégie. | Info | §3 | Conservés tels quels |
| C2 | `decision.py` ajoute : mode adaptatif DEFENSIVE = aucune entrée, état de compte incertain, stratégie en probation/suspendue, **short indisponible sur le spot**, marge de contradiction 15, score ≥ seuil du mode, EV ≥ `min_ev_r`, cooldowns, ≤ 3 entrées par symbole et par jour. | Info | §3 | Conservé |
| C3 | Le mode adaptatif **démarre en CONSERVATIVE** (1 position max, risque × 0,5, score ≥ 70) et ne monte en NORMAL qu'après des critères mesurables et un temps de séjour minimal (30 min). Au démarrage d'un paper, rien ne peut donc être tradé tant que ces critères ne sont pas remplis. | Moyen | run de contrôle : 0 trade, uniquement `NO_TRADE` | Mesuré, **non modifié** (prudent par conception) |
| C4 | Les 13 stratégies signalent sur 15 min (order flow et cascade de liquidations sur 5 min). Le mécanisme `signal_tf` existe mais n'était pas exploré. | Moyen | `strategies/base.py` | Étude 15 m / 1 h / 4 h (V2) |
| C5 | Quatre stratégies dépendent de données non branchées : `order_flow` (livre + transactions), `liquidation_cascade`, `funding_rate`, `open_interest`. Elles se taisent correctement (pas de fausses données) mais ne peuvent donc pas être testées. | Élevé pour l'objectif « dérivés » | `FEATURE-MATRIX` | Données Kraken Futures publiques (V2) |
| C6 | Flux de marché par REST (~60 s). Aucun WebSocket. Le timeframe 1 m est désactivé par défaut. | Moyen | `LIMITATIONS` | `exchanges/kraken_ws.py` (V2) |
| C7 | Le palier de frais réel du compte est lu (`TradeVolume`) **seulement dans le pré-contrôle live** et alimente alors ranking, risque et exécution via `engine.fees`. Sans clé (recherche, paper public) ce sont les frais publiés. | Faible | `execution/engine.py:749`, `cycle.py:155,219` | Frais explicites par scénario ; la lecture réelle reste à faire par vous avec une clé lecture seule |
| C8 | Le chiffrage de recherche de la V1 compte **toute sortie comme un stop au taker** (taker + demi-spread + glissement de stop), même quand la cible est touchée : pessimiste d'environ 0,2 % aller-retour. | Moyen | `outcomes.py`, `funnel.py` | Scénarios de frais explicites (maker/taker, cible limite) dans `backtest/costmodel.py` |
| C9 | Les bougies Bitvavo omettent les créneaux sans transaction. Sur les paires peu actives, la porte de qualité des données de la V1 (correctement) écarte ces moments : l'échantillon se réduit **et se biaise vers les périodes actives**. | Moyen | 71 % de trous sur STRK ; voir §3.5 | `active_share` + `fill_no_trade_bars` + sélection d'univers |
| C10 | Le message « lancer `uqai history` d'abord » (`data/history.py`) et le tableau de bord pointent vers une commande **qui n'existe pas** dans la CLI. | Faible | `grep` | Corrigé en V2 |
| C11 | Une liste de stratégies activées par défaut ne dit pas lesquelles ont un avantage statistique : aucune n'a été validée hors échantillon sur plusieurs actifs. | Élevé (honnêteté) | `FEATURE-MATRIX` (« aucune rentabilité démontrée ») | Étude hors échantillon (V2) |

Ce qui est **solide et préservé** : Risk Engine indépendant (limites figées, empreinte `98a7912721031e8e`), exécution idempotente avec vérification après timeout,
réconciliation, kill switch, coffre de clés, journal, backtest sans anticipation (causalité testée), paper sans mélange avec le live.

## 3. Diagnostic empirique : pourquoi le bot refuse-t-il autant ?

Source : `var/research/f_base/` (non versionné ; reproductible avec le pipeline V2). 22 paires EUR de Kraken, 365 jours, signaux 15 min, données **non** complétées (comportement V1).

### 3.1 L'entonnoir

| Étape | Idées | R net moyen (coûts V1) |
|---|---:|---:|
| Idées produites par les 9 stratégies testables | 30 508 | — |
| Menées jusqu'à une sortie mesurable | 28 731 | −2,16 |
| Après « pas de short sur le spot » | 12 878 | −2,16 |
| Acceptées par le `OpportunityRanker` | 361 (spot long seulement) | −1,42 |
| Après contradiction et score minimal | 93 | −1,09 |
| Après tous les filtres rejoués | **90** (≈ 0,3 %) | **−1,04** |
| …puis règle du Risk Engine « coût ≤ 60 % de la distance au stop » (`risk/engine.py:204`), rejouée **après coup** | **44** | **−0,69** (brut −0,45) |

Détail par stratégie (idées mesurées → idées qui franchissent tout) :

| Stratégie | Idées mesurées | R brut | R net V1 | Franchissent tout |
|---|---:|---:|---:|---:|
| trend_following | 2 597 | +0,117 | −0,72 | 15 |
| liquidity_sweep | 6 933 | +0,137 | −3,36 | 28 |
| momentum | 2 808 | +0,030 | −1,17 | 0 |
| breakout | 1 782 | +0,015 | −1,33 | 0 |
| volatility_expansion | 493 | −0,046 | −1,19 | 0 |
| trend_pullback | 4 033 | −0,048 | −1,55 | 7 |
| breakout_retest | 2 114 | −0,066 | −1,95 | 1 |
| mean_reversion | 365 | −0,077 | −2,51 | 0 |
| smc_ict | 7 606 | −0,140 | −2,56 | 39 |

### 3.2 Ce que chaque filtre retire (R net moyen des idées qu'il élimine)

| Filtre | Idées retirées | Part des idées | R net moyen retiré |
|---|---:|---:|---:|
| `net_rr_after_costs` (R:R net < 1,5) | 27 772 | 96,7 % | −2,19 |
| `cost_to_reward` (> 35 %) | 22 860 | 79,6 % | −2,54 |
| `short_blocked` (spot) | 15 853 | 55,2 % | −2,17 |
| `regime_blocked` | 1 977 | 6,9 % | −1,38 |
| `regime_unfavourable` | 1 646 | 5,7 % | −1,71 |
| `chasing` (mouvement avancé/épuisé) | 690 | 2,4 % | −0,82 |

Aucun filtre ne retire en moyenne des idées gagnantes. 94 % des idées refusées pour une seule raison (hors « pas de short ») le sont pour `net_rr_after_costs` : c'est le coût, pas un réglage arbitraire.

### 3.3 Anatomie du coût (médianes par stratégie)

| Stratégie | Stop (% du prix) | Coût aller-retour (%) | Coût en R | Taux de gain brut |
|---|---:|---:|---:|---:|
| trend_following | 1,49 | 1,01 | 0,68 | 40 % |
| momentum | 1,02 | 1,01 | 0,99 | 39 % |
| breakout | 0,94 | 1,01 | 1,07 | 36 % |
| volatility_expansion | 1,08 | 1,01 | 0,93 | 37 % |
| trend_pullback | 0,71 | 0,80 | 1,13 | 31 % |
| breakout_retest | 0,54 | 0,80 | 1,48 | 32 % |
| smc_ict | 0,44 | 0,80 | 1,81 | 29 % |
| mean_reversion | 0,55 | 1,01 | 1,84 | 31 % |
| liquidity_sweep | 0,45 | 1,01 | 2,26 | 32 % |

Un coût de 0,7 à 2,3 R par trade signifie qu'une stratégie sans avantage brut perd **entre 0,7 et 2,3 fois sa mise de risque à chaque trade**. La seule façon de passer sous 0,5 R est un stop plus large
(donc un horizon plus long) ou des frais plus bas.

### 3.4 Sensibilité aux frais (R net moyen, mêmes idées, mêmes sorties)

| Stratégie | V1 (tout au taker) | Base : cibles au maker | Base : entrées au marché | **Hypothèse** 0,10/0,20 % | **Hypothèse** 0/0,10 % | Brut |
|---|---:|---:|---:|---:|---:|---:|
| trend_following | −0,69 | −0,63 | −0,69 | −0,31 | −0,15 | +0,12 |
| momentum | −1,13 | −1,05 | −1,13 | −0,59 | −0,35 | +0,03 |
| breakout | −1,29 | −1,20 | −1,29 | −0,69 | −0,42 | +0,02 |
| smc_ict | −2,50 | −2,34 | −3,16 | −1,31 | −0,71 | −0,14 |
| liquidity_sweep | −3,28 | −3,08 | −3,28 | −1,74 | −1,05 | +0,14 |

Les deux colonnes « Hypothèse » sont **théoriques** (niveaux de frais réservés à de très gros volumes mensuels ; non vérifiés pour votre compte) : elles montrent seulement qu'aucune stratégie à 15 min
n'est rentable même avec des frais bien inférieurs aux vôtres. Aucun scénario ne devient positif.

### 3.5 Effet de la qualité des données

Idées par paire sur 356 jours : BTC/ETH/XRP/SOL ≈ 2 800, DOGE 1 747, NEAR 1 280, LTC 670 mais ENA 492, UNI 402, ALGO 197, STRK **31**. Les paires à créneaux manquants
(STRK 71 %, ALGO 40 %, INJ 37 %, VVV 39 %) sont en grande partie écartées par la porte de qualité des données, ce qui est correct pour le trading, mais biaise la mesure vers
les moments actifs : l'univers V2 les exclut explicitement (avec la raison) au lieu de les mesurer mal.

## 4. Verdict de calibration

* Les filtres V1 **ne sont pas trop stricts** à ces frais : les idées qu'ils retirent perdent en moyenne beaucoup plus que celles qu'ils laissent passer.
* Le nombre de trades est bas parce qu'il n'y a **pas d'avantage brut mesuré à 15 min** au-dessus du coût, pas parce que les seuils sont mal réglés.
* Le seul vrai verrou « d'implémentation » est « pas de short sur le spot » (55 % des idées) : il est volontaire (dérivés réels bloqués) ; les shorts sont testables en paper dérivés.
* Le classement (`ranking.py`) compare le coût à la **récompense** (`cost_to_reward`) ; c'est le **Risk Engine** qui compare ensuite le coût au **risque** (coût ≤ 60 % de la distance au stop, `risk/engine.py:204`
  et `execution/spot.py:36`). Cette seconde porte n'est pas rejouée par l'entonnoir : en la rejouant après coup sur les 90 survivants, 46 sont écartés (coût moyen 1,4 R) et il en reste 44. Le nombre d'idées
  réellement tradées par la V1 est donc **encore plus bas** que « ≈ 0,3 % ». Sur l'ensemble des 28 731 idées, les 3 849 dont le coût ne dépasse pas 60 % du stop ont un R brut de +0,02 et un R net de −0,42.
  L'EV de `decision.py` n'est pas rejouée non plus ; elle n'a de valeur que si la probabilité de gain est calibrée : c'est ce que la V2 vérifie hors échantillon avant d'autoriser une stratégie.
* **On ne baisse aucun seuil.** Si une stratégie montre un avantage net hors échantillon sur plusieurs actifs, elle sera signalée comme *candidate* ; sinon elle reste désactivée.

## 5. Ce que la V2 ajoute (additif, sans casser la V1)

| Priorité | Ajout | Fichier |
|---|---|---|
| Scanner multi-crypto | Sélection d'univers (liquidité, volume, spread, volatilité, continuité des données) avec raison d'exclusion | `research_universe.py` |
| Détection d'opportunités | Entonnoir complet idée → refus avec raison → résultat | `backtest/funnel.py` |
| Recherche de stratégies | Verdicts par stratégie × horizon : EDGE_CANDIDATE / LOSING / INCONCLUSIVE / TOO_FEW_IDEAS, intervalles bootstrap par blocs hebdomadaires, hors échantillon | `backtest/study.py`, `backtest/pipeline.py` |
| Frais et exécution | Scénarios maker/taker, glissement, exécution partielle, remplissage « à travers le prix » | `backtest/costmodel.py`, `outcomes.py` |
| Dérivés | Funding, open interest, liquidations réels de Kraken Futures (public, lecture seule) | `data/derivs.py` |
| Temps réel | WebSocket Kraken v2 (ticker, trades, carnet avec checksum CRC32), repli REST | `exchanges/kraken_ws.py` |
| Validation | Pipeline reproductible de bout en bout | `backtest/pipeline.py` |

Aucune de ces briques ne modifie le Risk Engine, ne contourne un garde-fou ni n'active le trading réel.
