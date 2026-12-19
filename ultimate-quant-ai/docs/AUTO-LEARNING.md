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

## Limites honnêtes

- Le robot ne voit que 720 bougies par horizon (quelques jours en 5 et 15 minutes). La plupart des hypothèses resteront « inconclusives » longtemps. C'est la bonne réponse quand la preuve est mince.
- Seuls les paramètres que chaque stratégie déclare réglables peuvent changer. Le robot n'invente pas de nouvelle stratégie.
- Aucune garantie que cette boucle trouve un avantage : les études précédentes n'en ont trouvé aucun après frais. Elle ne fait que mesurer et corriger sans intervention humaine.
- Testé en simulation avec des données rejouées. Pas encore vu tourner plusieurs jours sur le vrai marché.

## Latence

Un cycle dure environ 0,3 s avec 2 marchés en simulation sans réseau (mesuré). Le robot va chercher une bougie dès qu'elle est fermée ; avant, il ne se réveillait que toutes les 60 s, donc un signal pouvait attendre jusqu'à une minute. Il se réveille maintenant 1,5 s après chaque fermeture de bougie de 5 minutes. Ce n'est pas du temps réel à la milliseconde : les stratégies décident sur bougies fermées, et un robot de scalping à la seconde serait un autre moteur.
