# V2 — Données dérivés (funding, open interest, liquidations)

Statut : **données réelles intégrées en lecture seule ; stratégies testées en recherche et en paper ; aucun trading dérivé réel, aucune clé requise.**

## Source

Kraken Futures, endpoints **publics** (aucun compte, aucune clé, aucun ordre possible) :

| Donnée | Endpoint | Granularité |
|---|---|---|
| Funding rate historique | `/derivatives/api/v4/historicalfundingrates` | horaire |
| Open interest | `charts/v1/analytics/{PF_SYMBOL}/open-interest` | horaire |
| Volume de liquidations | `charts/v1/analytics/{PF_SYMBOL}/liquidation-volume` | horaire |
| Aggressor differential, long/short | `charts/v1/analytics/{PF_SYMBOL}/aggressor-differential`, `long-short-info` | horaire (collectés, pas encore utilisés par une stratégie) |

Binance et Bybit sont inaccessibles depuis l'environnement de développement (HTTP 451 / 403) : ils n'ont **pas** été utilisés. Aucune donnée n'est inventée :
si une série manque pour un symbole, le champ reste `None` et la stratégie correspondante se tait.

Historique obtenu : environ un an de données horaires pour 21 perpétuels linéaires `PF_*USD`.

## Ce que le code fait

* `exchanges/kraken_futures.py` : client HTTP lecture seule (dans `exchanges/` parce que `data/` n'a pas le droit d'importer du code d'exchange — test d'architecture).
* `data/derivs.py` : `DerivHistory.stats_at(symbol, t)` produit les `DerivStats` consommés par `funding_rate`, `open_interest` et `liquidation_cascade`.
  **Causalité** : à l'instant `t`, seuls les points horaires dont la bougie est *fermée* (`bar_ts + 1 h <= t`) sont visibles, et le funding doit avoir au moins une heure
  (le taux d'une heure n'est connu qu'une fois l'heure terminée). Testé dans `tests/test_derivs.py`.
* `ops/derivfeed.py` : `LiveDerivs`, rafraîchi en tâche de fond toutes les 30 min (jamais dans le chemin du cycle), 12 symboles max, données plus vieilles que 3 rafraîchissements = indisponibles.
  **Créé uniquement en PAPER / RESEARCH** (`runtime.use_derivs_data = true`), jamais en `live-spot` — vérifié par test.
* Mapping spot → perpétuel (`perp_symbol`) : `BTC/EUR` → `PF_XBTUSD`, etc., uniquement si le contrat existe. Un funding extrême sur `PF_SOLUSD` est un indice sur le
  positionnement en SOL, pas une cotation de SOL/EUR : les rapports le disent.

## Constat sur les liquidations

Vérification empirique sur 8 symboles : corrélation entre |rendement horaire| et log(liquidations) de 0,25 à 0,43 ; les heures de grosses liquidations sont plutôt
baissières (55 à 69 %). **Les unités ressemblent à des quantités en actif de base, pas à des USD** (médiane BTC 0, XRP ~1,5 k, DOGE ~6,5 k) et le flux ne dit pas
quel côté (long/short) a été liquidé. Les stratégies n'utilisent donc que des **ratios à une base glissante**, jamais un montant absolu.

## Résultats de recherche (historiques, simulés, avant tout avertissement ci-dessous)

Étude `docs/v2/STUDY.md` : 14 actifs × {15 m, 1 h, 4 h}, coûts du palier de base Kraken.

* `funding_rate`, `open_interest`, `liquidation_cascade` : verdict **LOSING** à 15 m, 1 h et 4 h dans le scénario principal (net de frais négatif, hors échantillon négatif).
* Rendement brut moyen proche de 0 R : ces signaux n'ont pas montré de pouvoir prédictif mesurable sur ces données, et les frais d'un aller-retour spot (~0,8 à 1 %)
  dépassent souvent la distance du stop (`liquidation_cascade` 4 h : stops plus minces que les coûts, net très négatif).
* Ces tests sont des **idées spot** alimentées par des données dérivées. Ils ne testent pas le trading de perpétuels (marge, levier, liquidation, funding payé) :
  cela reste **non implémenté pour le réel** et **BLOQUÉ par défaut** (règle de démarrage : dérivés réels désactivés, activation seulement après validation
  technique, réglementaire et statistique et autorisation explicite).

## Limites

* Pas de funding payé/reçu simulé sur une vraie position perpétuelle dans ces études (le simulateur paper de V1 sait le faire, mais l'étude porte sur des idées spot).
* Données USD-margined ≠ marché EUR spot ; historique d'un an seulement ; survivance (perpétuels existants aujourd'hui).
* Disponibilité des dérivés pour le compte de l'utilisateur (éligibilité, résidence) : **non vérifiée**, nécessite le compte réel.
