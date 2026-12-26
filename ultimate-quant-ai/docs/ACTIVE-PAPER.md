# Simulation parallèle « plus active » (argent fictif uniquement)

## La question

Le robot principal refuse presque tous ses signaux. Les refus viennent surtout de filtres de coût. La
question de cette expérience est : **si on les relâche un peu, les trades supplémentaires gagnent-ils ou
perdent-ils, après frais ?** On répond avec des chiffres, pas avec une impression.

## Ce qui change, et ce qui ne change pas

Un second robot, **séparé**, tourne avec `config/uqai_active_paper.toml`. Par rapport aux réglages par défaut,
**quatre valeurs seulement** diffèrent (un test automatique le vérifie, `tests/test_active_experiment.py`) :

| Réglage | Robot principal | Simulation active | Rôle |
|---|---|---|---|
| `min_net_rr` | 1,5 | **1,0** | gain minimal attendu par rapport au risque, coûts déduits |
| `max_cost_to_reward` | 0,35 | **0,55** | part maximale des coûts dans le gain visé |
| `data_dir` | `var` | `var_active` | dossier de données **séparé** |
| `api_port` | 8787 | 8797 | port différent |

Tout le reste est **identique** : risque par trade, pertes maximales (jour, semaine), limite de baisse,
exposition, stops, filtre coûts/stop du Risk Engine, capital fictif de 300 €. Les deux filtres relâchés ne
sont appliqués qu'au classement des opportunités, pas par le Risk Engine. Le trading réel reste impossible
(`spot_enabled = false`).

**Ce que cette expérience ne relâche pas** : le score minimal exigé par le mode adaptatif, la règle « ne pas
courir après un mouvement déjà avancé », les délais d'attente après un trade, l'absence de vente à découvert
en spot. Ces règles sont dans le code et non dans la configuration : les changer demanderait de modifier le
moteur, ce que je ne fais pas sans votre accord. **Je ne peux donc pas promettre que cette simulation fera
beaucoup plus de trades**, seulement qu'elle acceptera ceux que les deux filtres de coût écartaient.

## Règles fixées avant le départ (pour ne pas tricher avec les chiffres)

1. Les quatre valeurs ci-dessus sont **figées**. On ne les ajuste pas pendant l'expérience.
2. Durée minimale : **4 semaines**, et au moins **30 trades clôturés** pour la simulation active.
3. On compare **après frais** : profit net, nombre de trades, frais payés, profit factor, baisse maximale.
4. Les deux robots ne prennent pas exactement les mêmes trades au même moment, car l'état de leur portefeuille
   diffère ; la comparaison porte donc sur le résultat global, pas trade par trade.
5. **Aucune décision automatique.** Même si la simulation active gagne, cela ne change rien au robot
   principal : il faudrait repasser tous les contrôles de validation (échantillon suffisant, hors échantillon,
   significativité). Avec peu de trades, un résultat positif peut n'être que de la chance, et je le dirai.
6. Si la simulation active perd plus que la principale, on **abandonne** l'idée plutôt que de changer les
   réglages jusqu'à obtenir un bon chiffre.

## Lancer (troisième programme, fenêtre séparée)

Dans une **nouvelle** fenêtre Ubuntu, dans le dossier `ultimate-quant-ai`, avec l'environnement activé
(`. .venv/bin/activate`) :

```bash
uqai --config config/uqai_active_paper.toml run --mode paper
```

Tableau de bord de cette simulation (une autre fenêtre), sur un **autre port** :

```bash
uqai --config config/uqai_active_paper.toml token
uqai --config config/uqai_active_paper.toml dashboard --port 8789
```

Adresse : <http://127.0.0.1:8789>. Le jeton est différent de celui du robot principal.

Il n'y a **pas** de notifications Telegram pour cette simulation (on ne lance pas `uqai notify run` pour elle),
afin de ne pas mélanger les messages. Le robot principal garde ses notifications.

## Limites

- Deux robots partagent les mêmes API publiques de Kraken depuis le même ordinateur : surveillez les alertes de
  limite de débit dans le journal ; en cas de problème, arrêtez la simulation active, pas la principale.
- Les deux utilisent le même simulateur de prix et de frais : ses hypothèses (spread, glissement) s'appliquent
  aux deux. Rien ici ne prouve qu'un trade aurait été exécuté de la même façon en réel.
- Quatre semaines donnent peu de trades : le résultat sera probablement **non concluant**. C'est une réponse
  honnête, pas un échec.
- Les nombres de trades ne sont pas connus à l'avance ; je n'annonce aucun rendement.
