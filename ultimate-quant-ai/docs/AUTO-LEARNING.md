# Apprentissage autonome (simulation uniquement)

## Ce que fait le robot, tout seul, sans que personne n'intervienne

1. **Il relit ses trades clos** et nomme l'erreur qui revient (stop trop serré, entrée tardive, frais qui décident du résultat...).
2. **Il en tire une idée de correction** : un seul paramètre déclaré réglable par la stratégie elle-même.
3. **Il la teste** sur des données qu'il n'a pas utilisées pour trouver l'erreur, frais compris, avec un intervalle de confiance (bootstrap). Elle ne passe que si elle bat la version actuelle **de façon démontrée**.
4. **Il la suit en direct** (« challenger ») sur des données postérieures à sa création, au moins 30 idées de chaque côté.
5. **Il l'adopte** (« champion papier ») si elle tient toujours. Les stratégies sont rechargées à chaud, sans redémarrage.
6. **Il la retire** si ses propres trades se dégradent : au moins 30 trades clos depuis sa prise de fonction et une moyenne sous -0,15 R. L'ancien champion revient (rollback automatique).

Tout est écrit dans le registre (`registry`) et la piste d'audit (`audit`, acteur `auto-learner`). Le rapport de la dernière passe est dans `kv autolearn_report`.

## Ce qu'il ne peut jamais faire

- **Aucune limite de risque, aucun stop du Risk Engine, aucun kill switch, aucune clé** : le registre refuse toute modification de ces zones (`ForbiddenChange`).
- **Passer en réel** : la classe refuse de se construire hors simulation, et la promotion en réel exige toujours une confirmation humaine.
- **Se régler sur du hasard** : sans assez d'idées jugées, le verdict est « inconclusif » et il attend.

## Réglages (`[runtime]`)

| Clé | Défaut | Rôle |
|---|---|---|
| `auto_learn` | `true` | active la boucle (ignorée en réel) |
| `auto_learn_every_s` | `21600` (6 h) | fréquence ; au moins 600 s |
| `wake_on_bar_close` | `true` | un cycle tourne aussi 1,5 s après chaque fermeture de bougie |
| `bar_close_grace_s` | `1.5` | délai laissé à l'exchange pour publier la bougie |
| `cycle_s` | `60` | période régulière (minimum 5 s) |
| `memory_enabled` | `true` | garde les bougies fermées |
| `memory_symbols` | `12` | nombre de marchés mémorisés |
| `memory_keep_days` | `60` | au-delà, les bougies sont effacées |
| `auto_learn_days` | `30` | jours de mémoire sur lesquels il juge (hors chauffe) |
| `auto_learn_max_symbols` | `6` | marchés utilisés par l'apprentissage (coût CPU) |

## Mémoire longue de bougies

Le robot ne reçoit que les 720 dernières bougies par horizon (environ 2,5 jours en 5 minutes). Il **garde maintenant chaque bougie fermée** qu'il voit (`data/memory.py`, tables `candles` de sa base) pour les `memory_symbols` premiers marchés, et l'apprentissage autonome juge ses corrections sur `auto_learn_days` jours de cette mémoire (plus le temps de chauffe des indicateurs, environ 9 jours).

- **Elle grandit toute seule**, une bougie à la fois. Il n'y a rien à lancer. Les premiers jours, seuls quelques jours sont jugeables ; il faut environ 2 à 3 semaines pour que les verdicts deviennent solides.
- **Pour aller plus vite, amorcer avec un historique plus ancien** : `uqai memory backfill --venue coinbase --days 45`. Kraken ne sert que ~2,5 jours de bougies 5 minutes, donc l'historique ancien vient d'un autre exchange public (Coinbase ou Bitvavo). Ces bougies sont placées **avant** les bougies propres du robot ; la couture est signalée dans `uqai memory status`. Les prix de deux exchanges diffèrent de quelques points de base : c'est acceptable pour juger des corrections, pas pour mesurer un gain au centime.
- `uqai memory status` : ce qui est gardé, sur combien de jours, et quels marchés sont prêts.
- Rien n'est inventé : une bougie manquante reste manquante. Les bougies plus vieilles que `memory_keep_days` (60 j) sont effacées.

Règles plus strictes avec plus de données (car tester beaucoup, c'est finir par trouver un « succès » dû au hasard) :
- au moins **30 idées de validation** (au lieu de 20) pour qu'une hypothèse devienne un challenger ;
- **au plus un changement de paramètres par stratégie et par semaine**.

Correction faite en chemin : si l'historique 5 minutes était plus court que celui des autres horizons, le simulateur jugeait les premières idées sur de mauvaises bougies. Il commence maintenant là où les bougies 5 minutes commencent (test de non-régression).

Coût : environ 4 secondes de calcul par marché et par simulation sur 30 jours (mesuré) ; l'apprentissage se limite donc à `auto_learn_max_symbols` marchés (6 par défaut) et dure quelques minutes toutes les 6 h, dans un thread. Il peut ralentir légèrement le robot pendant ce temps ; je ne l'ai pas mesuré sur le vrai marché.

## Limites honnêtes

- Même avec la mémoire, il faut des semaines avant que la plupart des hypothèses aient assez d'idées jugées (une stratégie produit peu d'idées par jour). « Inconclusif » reste la bonne réponse quand la preuve est mince.
- Une mémoire plus longue améliore la **fiabilité des jugements**, pas la précision de chaque trade. Elle ne crée pas d'avantage qui n'existe pas.
- Seuls les paramètres que chaque stratégie déclare réglables peuvent changer. Le robot n'invente pas de nouvelle stratégie.
- Aucune garantie que cette boucle trouve un avantage : les études précédentes n'en ont trouvé aucun après frais. Elle ne fait que mesurer et corriger sans intervention humaine.
- Testé en simulation avec des données rejouées. Pas encore vu tourner plusieurs jours sur le vrai marché.

## Latence

Un cycle dure environ 0,3 s avec 2 marchés en simulation sans réseau (mesuré). Le robot va chercher une bougie dès qu'elle est fermée ; avant, il ne se réveillait que toutes les 60 s, donc un signal pouvait attendre jusqu'à une minute. Il se réveille maintenant 1,5 s après chaque fermeture de bougie de 5 minutes. Ce n'est pas du temps réel à la milliseconde : les stratégies décident sur bougies fermées, et un robot de scalping à la seconde serait un autre moteur.
