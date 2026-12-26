# V2 — Données temps réel : WebSocket Kraken

Statut : **implémenté et vérifié en direct sur le marché public (30 s de test, puis plusieurs dizaines de minutes de bot paper) ; lecture seule, aucune clé.**

## Évaluation

Le V1 interrogeait Kraken en REST à chaque cycle. Un WebSocket apporte un carnet et un ticker continus, et surtout la détection immédiate d'un flux qui s'arrête.
Le choix retenu : **WebSocket v2 public en surcouche, REST en repli**, jamais l'inverse. Le WebSocket ne peut pas passer d'ordre (aucun code de clé n'y vit).

## Fonctionnement (`exchanges/kraken_ws.py`)

* Canaux publics `ticker`, `trade`, `book` (profondeur 10) sur `wss://ws.kraken.com/v2`.
* Chaque message est horodaté à la **réception** avec l'horloge locale ; une cote, un carnet ou un ruban plus vieux que `runtime.ws_stale_s` (20 s par défaut) est
  déclaré indisponible, jamais réutilisé.
* **Carnet vérifié** : snapshot + mises à jour, puis recalcul du CRC32 publié par Kraken sur les 10 meilleurs niveaux après chaque mise à jour. Une discordance
  supprime ce carnet et se réabonne : un carnet faux est retenu, jamais « réparé ».
* Déconnexion : tout est invalidé jusqu'aux nouveaux snapshots ; reconnexion avec attente exponentielle plafonnée.
* `WsOverlayAdapter` sert cotes / carnet / ruban depuis le WebSocket **seulement s'ils sont frais**, sinon REST, en comptant les deux (`ws_hits`, `rest_fallbacks`).
  Un WebSocket instable ramène donc le bot au comportement V1 au lieu de l'aveugler.
* Activation : `runtime.use_websocket = true` (défaut) et adaptateur de données Kraken uniquement.

## Vérifié

* Test live de 30 s : 8 464 messages, 0 échec de checksum.
* Bot paper V2 (lancé pour cette étude) : WebSocket connecté, 8 symboles, ~159 000 messages, **0 échec de checksum, 0 reconnexion** au dernier relevé ;
  `ws_hits` 54 contre `rest_fallbacks` 8 (les replis REST viennent des premières secondes avant les premiers snapshots).
* Tests hors réseau : fausse socket, checksum correct et corrompu, péremption, reconnexion, repli REST (`tests/test_kraken_ws.py`).

## Limites honnêtes

* Le **chemin d'ordre n'utilise pas le WebSocket** : les ordres et la réconciliation restent en REST, volontairement.
* Le flux privé (exécutions, soldes en temps réel) n'est **pas** implémenté.
* Le timeframe 1 minute reste désactivé par défaut ; le bot décide à chaque clôture 15 m, il ne trade pas à la milliseconde.
* Le WebSocket n'améliore pas un edge qui n'existe pas : voir `STUDY.md`.
* Aucun test long (plusieurs jours) de stabilité de reconnexion n'a pu être fait dans cet environnement.
