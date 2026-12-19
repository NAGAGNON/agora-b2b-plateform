# Exchanges : ce qui est réellement pris en charge

Chaque connecteur **déclare ses capacités** (`Capabilities`, `exchanges/base.py`) ; le moteur d'exécution refuse un
exchange dont `private_api` est faux. Rien n'est supposé identique d'un exchange à l'autre.

## Vue d'ensemble

| | Kraken (spot) | Coinbase | Bitvavo | PaperExchange |
|---|---|---|---|---|
| Rôle dans le bot | **trading réel + données** | données de marché publiques | données de marché publiques | **simulation** (paper) |
| Trading réel | **IMPLEMENTED**, testé seulement contre un *faux* Kraken | **NOT IMPLEMENTED** | **NOT IMPLEMENTED** | — |
| Données de marché (bougies, prix, carnet) | IMPLEMENTED, TESTED en lecture réelle | IMPLEMENTED, TESTED en lecture réelle | IMPLEMENTED, TESTED en lecture réelle | fournit des prix simulés |
| Carnet d'ordres | oui | oui | oui | oui |
| Flux de transactions (CVD) | oui | oui | **non** (sens de l'agresseur non vérifié) | oui |
| Spot | oui | oui | oui | oui |
| Marge / futures / perpétuels | **non implémentés** (le compte peut y avoir accès, le bot n'envoie aucun ordre dérivé) | non | non | perpétuels **simulés** |
| Types d'ordres | market, limit, stop-loss, stop-loss-limit, take-profit, take-profit-limit ; post-only | — | — | market, limit, stop, take-profit ; reduce-only ; post-only |
| Stop de protection chez l'exchange | oui, **attaché à l'ordre d'entrée** (`close[ordertype]=stop-loss`) | — | — | simulé |
| OCO natif | **non** (stop chez l'exchange + take-profit géré par le logiciel) | — | — | — |
| Reduce-only | non (spot) | — | — | oui |
| WebSocket | **non** (REST) | non | non | — |
| Sandbox | non | non | non | — |
| Profondeur d'historique | **720 bougies** par appel | 300 par appel (4h reconstruit à partir du 1h) | 1 440 par appel | — |
| Réf. client d'ordre | `userref` | — | — | `userref` |

> **Kraken n'a jamais été testé avec un vrai compte.** Les endpoints publics (instruments, prix, frais, carnet,
> transactions) ont été interrogés en lecture seule sur l'API réelle. Les endpoints privés (solde, ordres, annulation,
> permissions) sont couverts par des tests contre un faux Kraken qui reproduit le protocole documenté (signature HMAC,
> réponses d'erreur, timeouts). Le premier contact avec un vrai compte aura lieu lors de `uqai check --private` — faites-le
> d'abord avec une clé **lecture seule**.

## Kraken (`exchanges/kraken.py`)

* **Écritures jamais rejouées par l'adaptateur** : un timeout sur `AddOrder`/`CancelOrder` lève `ExchangeTimeout`
  (« résultat inconnu ») ; c'est le moteur d'exécution qui résout par `find_order` avant tout renvoi.
* **Lectures** : reprise avec attente exponentielle sur erreurs transitoires et dépassements de débit (limiteur de débit
  à jeton : public 1,5 req/s, privé 0,33 req/s par défaut).
* **Paramètres réels de l'instrument** (taille minimale, pas de quantité, précision de prix, frais) lus à l'exchange,
  jamais supposés.
* **Permissions** : `check --private` sonde l'accès aux endpoints de retrait ; une clé qui peut retirer (ou dont les droits
  ne peuvent pas être déterminés) rend le compte `live_safe == False` → **live bloqué**. Limite connue : le droit
  d'*annulation* ne peut pas être prouvé sans annuler un ordre ; il est vérifié au premier ordre.
* **Monnaie de cotation** : EUR par défaut (`universe.quote_currencies`). La V1 est pensée et testée pour **une seule**
  monnaie de cotation ; les soldes dans d'autres devises ne sont pas convertis en EUR.
* Seuls les instruments au statut `online` sont analysés par le scanner (`cancel_only`, `limit_only`, `reduce_only`, etc.
  sont exclus). Les actifs détenus hors du bot (achat manuel) sont **adoptés comme positions « non gérées »** : valorisés à
  partir de maintenant, prix de revient inconnu, jamais vendus par le bot ; les ordres ouverts qu'il n'a pas créés sont
  laissés tels quels et signalés.

### Frais

Les frais par défaut du bot sont ceux du palier de base de Kraken (maker 0,25 % / taker 0,40 %), **lus à l'exchange quand
c'est possible**. Votre palier réel peut être plus bas ; sur 300 € la différence est décisive (voir le README,
« réalité des coûts »). Réglez `[costs]` à votre palier réel après vérification.

## Coinbase (`exchanges/public_venues.py`)

API publique « Exchange » : bougies (1m, 5m, 15m, 1h ; le 4h est **reconstruit** à partir du 1h), carnet, transactions,
tickers. **L'API de trading Coinbase Advanced (clés CDP/JWT) n'est pas implémentée.** Utilisation : historique profond en EUR pour
les backtests et vérification croisée des prix par le moteur de qualité des données.

## Bitvavo (`exchanges/public_venues.py`)

API publique v2 : bougies, carnet, tickers. **API de trading non implémentée**, et vos conditions d'accès (résidence,
produits) sont à vérifier sur votre compte — le bot ne les a pas vérifiées. `recent_trades()` est volontairement
indisponible : le sens de l'agresseur n'est pas vérifié, donc aucun CVD n'est calculé à partir de Bitvavo.
Les backtests réels ont été faits sur des bougies Bitvavo (prix de cette place, pas ceux de Kraken : écart documenté dans
`TEST-REPORT.md`).

## PaperExchange (`exchanges/paper.py`)

**Simulation**, jamais présentée comme une vraie connexion : le nom, les capacités (`simulated=True`) et le mode affiché
(PAPER) le disent partout. Modélise spread, slippage, impact de marché lié à la taille (participation limitée au volume),
frais, fills partiels, rejets, slippage aggravé sur les stops, marge, liquidation et funding des perpétuels simulés. Les
résultats de paper trading ne garantissent rien sur le réel : un fill simulé est plus optimiste qu'un fill réel.

## Ajouter un exchange

1. Implémenter `ExchangeAdapter` (`exchanges/base.py`) et **remplir honnêtement** `Capabilities`.
2. Ne jamais retenter une écriture ; lever `ExchangeTimeout` en cas de résultat inconnu.
3. Fournir les tests contre un faux serveur reproduisant le protocole (voir `tests/test_kraken.py`).
4. Brancher dans `ops/factory.py` ; le test d'architecture interdit d'importer l'adaptateur ailleurs.
