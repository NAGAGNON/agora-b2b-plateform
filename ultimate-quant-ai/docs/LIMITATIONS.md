# Limites connues et risques

Ce document dit ce que le bot **ne fait pas**, ce qu'il **ne prouve pas**, et où il peut vous surprendre. À lire avant
de lui confier de l'argent réel.

## 1. Ce qui n'est pas démontré

1. **Aucun avantage statistique rentable n'est établi.** Les backtests ne montrent pas de rentabilité. Sur 180 jours de
   données réelles (BTC/EUR et ETH/EUR en bougies 5 min, règles de trading Kraken, configuration par défaut), le bot a pris
   **1 seul trade** :
   | Frais testés | Trades | Résultat net | Frais payés | Equity finale (départ 300 €) |
   |---|---|---|---|---|
   | Base Kraken (maker 0,25 % / taker 0,40 %) | 1 | **−0,19 €** | 0,13 € | 299,81 € |
   | Palier plus bas (0,10 % / 0,20 %) | 1 | **−0,14 €** | 0,07 € | 299,86 € |

   Le moteur a surtout dit **NO_TRADE** (32 792 décisions), le plus souvent parce que « le rendement/risque net après
   coûts est sous le minimum ». C'est le comportement voulu avec 300 € : **les frais d'un aller-retour (≈ 0,5 à 0,8 %) pèsent
   plus lourd que la plupart des mouvements exploitables**. Ce résultat est *en échantillon*, sur un seul échantillon, avec
   un seul trade : il ne dit ni que le bot est bon, ni qu'il est mauvais.
2. **Les prix du backtest réel sont ceux de Bitvavo**, pas de Kraken (Kraken ne fournit que 720 bougies). L'écart est
   faible mais réel ; le palier de frais Bitvavo/Kraken de **votre** compte n'est pas vérifié.
3. **Le chemin « argent réel » n'a jamais touché un vrai compte.** Les endpoints privés de Kraken sont testés contre un
   faux Kraken fidèle au protocole documenté ; le vrai Kraken peut se comporter autrement (messages d'erreur, délais,
   arrondis, règles de statut d'instrument).
4. **Le paper trading est optimiste** : les fills simulés ne subissent pas la vraie file d'attente, ni le vrai impact.
5. **Aucune performance historique ou simulée ne garantit un résultat futur.** Vous pouvez perdre tout ou partie du
   capital engagé.

## 2. Données

* **Pas de flux temps réel** : tout est interrogé en REST toutes les 60 s. Les mouvements de quelques secondes
  (scalping, annonces) ne sont **pas** exploitables ; le bot ne peut pas « battre le marché en vitesse » (ce que la vidéo
  4-IA rappelait aussi : le temps de lire l'actualité, le prix a déjà bougé).
* **1 minute non utilisé par défaut** (voir `runtime.timeframes`).
* **Carnet d'ordres** : un instantané par cycle. Il ne voit ni les ordres annulés entre deux instants, ni la liquidité
  cachée.
* **Horizons longs (V2)** : l'étude de 704 configurations sur 30 actifs (2019-2026) ne démontre aucun avantage après frais ; un seul cycle de marché, biais de survie des paires non éliminé, prix Bitvavo, achat seul. Voir `docs/v2/HORIZONS-LONGS.md` §4.
* **Backtest** : pas de profondeur de carnet historique, funding non simulé, stratégies order flow / funding / OI /
  liquidations **inactives** (pas de données historiques), prix d'un autre exchange, évaluation en échantillon.
* **Funding, open interest, liquidations** (V2 : branchés en lecture publique pour paper / recherche, voir `docs/v2/DERIVATIVES.md` ; texte V1 ci-dessous conservé pour l'historique) : aucune source de données réelle n'était branchée → 3 stratégies sur 13 ne
  produisent jamais de signal. L'order flow dépend du carnet REST.
* **Actualités** : le calendrier économique est **un fichier JSON que vous devez maintenir** ; aucun flux RSS n'est
  configuré par défaut ; pas de synthèse par LLM. Le bot ne « lit » donc pas l'actualité comme un humain : il se contente
  de bloquer les entrées autour d'événements que vous avez déclarés et lors de chocs de prix soudains.
* **Divergence entre fournisseurs** : fonctions écrites mais non appelées par la boucle (voir la matrice).

## 3. Exchanges

* **Kraken spot uniquement** pour le trading. Coinbase et Bitvavo : données publiques seulement.
* **Pas de marge, pas de futures, pas de perpétuels réels.** Les dérivés n'existent qu'en simulation (paper).
* Monnaie de cotation : **EUR** ; d'autres devises ne sont pas converties.
* **Pas d'OCO natif** sur Kraken spot : le stop est chez l'exchange (attaché à l'ordre d'entrée), le take-profit est géré
  par le bot — **si le bot est arrêté, le take-profit ne se déclenche pas** (le stop, lui, reste actif).
* Le droit d'**annulation** d'une clé ne peut pas être prouvé par `check --private` sans annuler un ordre.
* Une position achetée à la main est **suivie mais non gérée** (prix de revient inconnu, jamais vendue par le bot).
* Une acceptation d'ordre **tardive** (après l'abandon d'un ordre `UNKNOWN`) apparaît comme une position non gérée.
- **Kraken CLI paper (simulation)** : le stop-loss y est émulé par notre code, donc **non garanti** (voir `docs/v2/KRAKEN-CLI-PAPER.md` §9.7). Le simulateur du CLI n'a qu'un niveau de carnet, aucune exécution partielle, et peut remplir mieux qu'un vrai stop après un rebond : ses résultats sont optimistes. La stratégie Breakout Long figée n'est **pas** branchée à ce moteur (elle n'a pas de stop ; en ajouter un serait un nouveau paramètre, à décider par vous). Le binaire n'est pas vérifié par signature minisign.

## 4. Exploitation

* **Un seul processus de trading par dossier de données** (verrou `flock`). Pas de haute disponibilité, pas de bascule.
* La politique d'arrêt d'urgence **`flatten`** (tout clôturer) a besoin que la boucle du bot tourne ; si le bot est mort,
  seuls le blocage des entrées et vos actions manuelles chez l'exchange sont possibles. Les stops de protection restent
  chez l'exchange dans tous les cas.
* L'interface doit rester sur **127.0.0.1** (tunnel SSH ou proxy TLS devant). Elle n'a **qu'un seul jeton partagé**, pas de
  comptes ; la CSP autorise les scripts en ligne (page unique).
* `halt-reset` et `cashflow` ne sont disponibles qu'en **ligne de commande**.
* Le moteur d'apprentissage n'ajuste qu'un **très petit nombre de paramètres** ; il ne « devient pas plus intelligent »
  tout seul.
* **Docker** : l'image n'a pas été construite dans l'environnement de développement ; **systemd** : non lancé sur un vrai
  serveur ; **Windows** : non testé.
* Seules les notifications **Telegram** existent (voir [NOTIFICATIONS](NOTIFICATIONS.md)) ; e-mail, push web et n8n n'existent pas, et aucun
  Prometheus/Grafana n'est livré (seul le point de collecte `/metrics` existe). L'envoi Telegram a été testé contre un
  **faux serveur** ; en réel, l'appairage, la confirmation et le message de test du tableau de bord sont vérifiés, pas encore les notifications d'événements de trading, d'arrêt ni le bilan quotidien. Si toute la machine s'éteint, aucune
  notification ne peut partir (il faudrait un service externe de type « dead-man ping », non installé). « Robot arrêté » et
  « données périmées » sont des déductions (battement de cœur, état des marchés), pas des faits lus directement.

L'apprentissage virtuel (`uqai shadow`) ne juge que des idées déjà vues par les stratégies : il ne crée pas de signaux nouveaux, ne prouve rien avec peu d'idées
(minimum 30 par groupe) et ne change aucun réglage.

## 5. Écarts par rapport au cahier des charges

SQLite au lieu de PostgreSQL/TimescaleDB/Redis ; page HTML unique au lieu de Next.js ; scikit-learn au lieu de
LightGBM/XGBoost/PyTorch ; couche d'exécution propre au lieu de NautilusTrader ; REST au lieu de WebSocket (exchanges) ;
API de supervision en processus séparé. Raisons : voir [`ARCHITECTURE.md`](ARCHITECTURE.md), § « Décisions ».

## 6. Ce que vous devez décider vous-même

* Si 300 € vous suffisent pour que cette stratégie ait un sens : **les chiffres ci-dessus suggèrent que non** pour du
  trading actif (les frais dominent). Augmenter le capital ou baisser les frais (palier, ordres maker) change la donne
  plus que n'importe quel réglage de stratégie.
* Si vous voulez passer en réel : suivez [`03-CONNEXION-EXCHANGE.md`](03-CONNEXION-EXCHANGE.md) et **laissez tourner le
  paper trading plusieurs semaines** avant, avec une clé en lecture seule d'abord.
