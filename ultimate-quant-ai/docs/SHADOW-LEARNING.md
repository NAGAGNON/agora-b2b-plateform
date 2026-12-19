# Apprentissage virtuel (idées refusées)

**À quoi ça sert.** Sans position, le robot n'apprend rien de ses propres trades. Ici, chaque *idée* d'une stratégie (une par stratégie, actif, sens
et bougie) est enregistrée avec la raison pour laquelle elle a été **prise** ou **refusée**. Plus tard, le robot la juge sur les **vraies bougies
qui suivent**, **frais déduits** : « qu'est-ce que ça aurait donné ? ». Il peut ainsi savoir si un filtre est trop strict, même avec zéro position.

## Ce que c'est, et ce que ce n'est pas

- **Aucun capital engagé, aucun ordre, aucune limite modifiée, aucune décision changée.** Le module (`src/uqai/shadow.py`) écrit seulement des résultats.
- Il n'importe ni les exchanges, ni l'exécution, ni les clés, ni le Risk Engine (vérifié par un test).
- Règles de jugement identiques à celles des « cerveaux » (`outcomes.py`) : entrée à l'ouverture de la bougie suivante, **stop avant cible** dans une même bougie,
  sortie à l'ouverture en cas de gap, coûts aller-retour déduits, aucune bougie non clôturée.
- **Descriptif, pas une preuve.** Moins de 30 idées jugées dans un groupe : aucune conclusion. Aucun réglage n'est changé automatiquement : une piste doit
  passer la validation hors échantillon, avec correction des tests multiples.

## Voir le résultat

```bash
uqai shadow
```

Lecture seule. Exemple de lecture : « Idées REFUSÉES pour *coûts trop élevés* : n=45, −0,30 R net moyen → aurait perdu » = le filtre a eu raison.
Si un motif montre un R net positif sur beaucoup d'idées, c'est une **hypothèse** à tester, pas une autorisation de relâcher le filtre.

Les mêmes chiffres sont écrits toutes les 10 minutes dans la base (`shadow_summary`) et fournis par chaque backtest (`BacktestResult.shadow`).

## Mode laboratoire (papier uniquement)

Pour qu'il prenne **beaucoup plus de positions** et apprenne vite, ajoutez dans `config/uqai.toml` :

```toml
[lab]
enabled = true
```

Il assouplit seulement les freins de **fréquence** de la décision : score minimal 45 (au lieu de 60 à 70), attente après un trade 2 min / 1 min (au lieu de 60 / 15 min),
30 entrées par actif et par jour (au lieu de 3), et il laisse passer les idées dont l'espérance n'est pas encore connue, **au risque réduit « exploratoire »** (0,15 %).
Il ne change **aucune limite du Risk Engine** (risque par trade, perte journalière, drawdown, nombre maximal de positions, stops, données périmées) et il est **refusé** si le trading réel est activé.
Plus de trades ne signifie pas plus de gains : `uqai shadow` et la page « Graphique annoté » disent ce que ces trades donnent après frais.

## Limites

- Les idées proches (même stratégie, même actif, même bougie) sont comptées **une seule fois** ; deux actifs corrélés restent deux idées.
- Les idées à entrée « limite » dont le prix n'atteint pas le niveau sont comptées « sans exécution » et ne sont pas jugées.
- Un horizon long (4 h : jusqu'à ~8 jours) retarde le jugement ; il faut des semaines pour avoir assez d'idées.
- Les idées refusées pendant le mode Défensif sont aussi jugées : elles montrent ce que la protection a évité (ou manqué).
