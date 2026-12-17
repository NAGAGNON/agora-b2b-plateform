# Rapport final V2

> **Résultats historiques et simulés. Ce n'est PAS une performance réelle et rien n'est garanti pour l'avenir.**
> Le trading réel n'a jamais été activé. Aucune clé d'exchange n'a été utilisée. Prix : Bitvavo (1 an) ; règles d'instruments : Kraken ; frais : palier de base publié de Kraken
> (maker 0,25 % / taker 0,40 %), **non vérifié sur votre compte**.

## Réponse courte

**Dans ces tests, aucune des 13 stratégies n'a d'avantage statistique démontré après frais, à 300 € de capital.** Le bot refuse presque tout, et ce refus est justifié
par les mesures : les idées qu'il rejette sont en moyenne plus mauvaises que celles qu'il accepte. Il n'y a pas de stratégie « rentable » à vous annoncer.

## 1. Stratégies réellement rentables dans les tests

**Aucune.** 0 `EDGE_CANDIDATE` sur 36 tests (13 stratégies × 15 m / 1 h / 4 h, 14 actifs, 59 868 idées résolues), dans six scénarios de frais, y compris des frais hypothétiques bien plus bas
que ceux d'un compte à 300 € (voir [STUDY](STUDY.md) §2). Cinq tests à 4 h sont « INCONCLUSIVE » (ni rentables ni démontrés perdants) : à l'échelle de ~36 tests, c'est compatible avec le hasard.

## 2. Stratégies déficitaires

30 tests sur 36 sont `LOSING` (net négatif, y compris hors échantillon) :
`smc_ict`, `liquidity_sweep`, `breakout_retest`, `funding_rate`, `open_interest`, `liquidation_cascade` à 15 m, 1 h et 4 h ; `mean_reversion`, `trend_pullback`, `trend_following`,
`momentum`, `breakout`, `volatility_expansion` à 15 m et 1 h. Les pires : `liquidation_cascade` 4 h (−14 R par idée), `liquidity_sweep` 15 m (−3,5 R), `mean_reversion` 15 m (−2,8 R),
`smc_ict` 15 m (−2,5 R). `order_flow` n'est pas évaluable sur l'historique (pas de carnet historique) : **non testée**, pas « perdante ».

## 3. Actifs les plus intéressants

Classement par rendement net moyen par idée, du moins mauvais au pire : TAO, NEAR, SUI, SOL, LINK, ADA, AVAX, XLM, DOGE, ETH, XRP, BTC, LTC, HYPE. **Tous négatifs** (−1,26 à −3,03 R).
Les premiers ne sont pas « bons » : leurs stops, plus larges par rapport aux frais, rendent les frais moins écrasants ; le brut y est ≈ 0.
Pour *l'exécution* à 300 €, BTC, ETH, SOL, XRP sont les plus fiables (un ordre de 100 € dépasse 10 % du volume d'une bougie 5 m dans seulement 1 à 4 % des cas, contre 25 à 61 % pour LTC, AVAX, DOGE, XLM, LINK, SUI, TAO, NEAR sur les volumes Bitvavo).

## 4. Backtest du système complet (même chemin de code que le paper et le réel), 300 €

| | 14 actifs, 171 jours | 6 actifs, 81 jours |
|---|---|---|
| Décisions prises | 230 118 (230 017 NO_TRADE, 95 HOLD, 3 LONG, 3 CLOSE) | 46 782 (46 742 NO_TRADE) |
| Signaux produits | 32 282 | 7 000 |
| **Nombre de transactions** | **3** (toutes perdantes, ETH, SUI, NEAR, longs) | **1** (SUI) |
| **Frais totaux** | **0,31 €** | 0,09 € |
| **Profit net** | **−0,64 €** (−0,21 %) ; capital final 299,36 € | −0,07 € (−0,02 %) |
| **Drawdown maximal** | **0,31 %** | 0,18 % |
| Win rate / profit factor | 0 % / 0 | 0 % / 0 |
| Violations d'invariants | 0 | 0 |

3 transactions ne permettent **aucune** conclusion statistique : ce chiffre prouve seulement que les garde-fous (net RR ≥ 1,5 après coûts, coût ≤ 60 % du stop, shorts interdits en spot)
bloquent 99,96 % des décisions ; il ne prouve ni que le bot perd, ni qu'il gagnerait avec d'autres seuils. Ce backtest est en échantillon, ne peut pas simuler `order_flow` / dérivés, et a pris 82 minutes (limite d'échelle :
un backtest système plus long ou plus large demande une optimisation du moteur).

Le walk-forward et l'hors-échantillon utiles sont dans l'étude par idées ([STUDY](STUDY.md) : moitié ancienne / moitié récente, borne bootstrap) ; sur 3 trades un walk-forward du système complet n'aurait pas de sens.

## 5. Paper trading continu (300 € fictifs, données Kraken réelles en direct)

Deux bots sont restés actifs : V1 de référence (2 h 11) et V2 avec WebSocket + dérivés réels (1 h 50). **C'est très court : ce n'est pas un « paper prolongé » au sens de plusieurs semaines**
(l'environnement ne dure pas aussi longtemps ; le bot, lui, est conçu pour tourner en continu et reprendre son état).

| | V1 | V2 |
|---|---|---|
| Décisions enregistrées (toutes) | 1 144 | 1 119 |
| Dont NO_TRADE | 1 144 | 1 119 |
| Signaux produits | 7 stratégies, ex. liquidity_sweep 99, order_flow 69 | order_flow 108, liquidity_sweep 86, smc_ict 66… |
| Ordres / transactions simulées | **0 / 0** | **0 / 0** |
| Mode adaptatif | CONSERVATIVE en permanence | CONSERVATIVE en permanence |
| Régimes vus | range 51 %, trend_down 21 %, compression 14 % | range 52 %, compression 15 %, trend_up 13 % |

Chaque décision, avec sa justification et la liste exacte des refus, est dans `var/paper_{v1,v2}/data/uqai.db` (table `decisions`). Raison dominante, dans les deux bots : « net RR sous 1,5 après coûts » ;
pour les shorts : « non disponible en spot ». Aucun trade simulé : aucune statistique de performance de paper n'existe.
Le WebSocket a tenu : 11 symboles, 0 reconnexion, 0 échec de checksum, ≈ 8,6 millions de messages ; `ws_hits` 3 186 contre 9 replis REST.
Une anomalie bénigne : `last_error: subscribe refused: Already subscribed` (course entre désabonnement et réabonnement d'un carnet) ; tous les carnets sont restés valides, mais le cas est à corriger.

## 6. Ce qui a été livré (V2)

Audit complet ; scanner / sélection d'univers dynamique ; funnel d'idées et repricing par scénario de frais (`uqai research`) ; données dérivées réelles (funding / OI / liquidations) en lecture ;
WebSocket Kraken public vérifié ; garde-fous de recherche contre le biais d'anticipation (un piège réel a été détecté et corrigé) ; 540 tests hors réseau passés ; documentation.

## 7. Limites techniques restantes

1. **Aucun avantage statistique** à exploiter aujourd'hui ; ce n'est pas un problème de réglage mais de rapport rendement brut ≈ 0 / frais ≈ 0,8–1 % par aller-retour.
2. **Frais réels du compte inconnus** (aucune clé) : la seule vraie donnée manquante qui pourrait changer l'équation, et seulement si le palier est très inférieur au palier de base.
3. Historique : Bitvavo ≠ Kraken, un seul an et un seul type de marché, survivance des paires, pas de carnet historique (slippage modélisé, `order_flow` non testable).
4. Shorts impossibles en spot ; dérivés réels bloqués (éligibilité, résidence, marge, validation non faites).
5. Backtest du système complet lent (82 min pour 14 actifs × 171 jours) et sans stratégies dérivées / order flow.
6. WebSocket : pas de flux privé, pas de test de plusieurs jours ; anomalie d'abonnement mentionnée ci-dessus.
7. Paper : quelques heures seulement ; 0 transaction ; aucune statistique de paper.
8. Aucun test contre un vrai compte Kraken ; image Docker non construite ici ; systemd non éprouvé.

## 8. Suite : l'étude des horizons longs a été faite

La piste « horizons plus longs » est traitée dans [HORIZONS-LONGS](HORIZONS-LONGS.md) : 704 configurations, 30 actifs, 4 h → 1 jour, détentions de 1 à 40 jours, validation finale, walk-forward, régimes, coûts, marché mélangé. **Verdict : aucun avantage démontré après frais** ; une seule hypothèse (breakout long seul, détention ≥ 3 jours) reste ouverte, avec un p corrigé de 0,57 pour la meilleure configuration et un walk-forward à p = 0,077. Le texte ci-dessous est celui de la V2 initiale.

## 8 bis. Pistes à étudier (en paper, jamais forcées)

Horizons plus longs (4 h et plus) avec peu de trades ; frais plus bas par palier de volume ; données supplémentaires (carnet historique enregistré maison, funding en position réelle sur perpétuels si éligible) ;
vérification du palier de frais réel avec une clé en lecture seule (`uqai check --private`). Aucune de ces pistes n'est démontrée.

**Aucun passage en réel n'a été fait ; il exige votre autorisation explicite (phrase à usage unique) et ne se justifie pas par ces résultats.**
