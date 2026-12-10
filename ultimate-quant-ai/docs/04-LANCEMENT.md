# 4. Lancer, surveiller, arrêter, passer au réel

Le chemin est volontairement long : **recherche → paper → (très petit) réel**. Chaque étape produit une preuve ou s'arrête.

## Étape 0 — Contrôles

```bash
uqai check          # connexion publique OK ? instruments disponibles ? frais ?
uqai status         # « jamais lancé » est normal à ce stade
```

## Étape 1 — Recherche sur historique réel (aucun risque)

```bash
uqai backtest --days 90                         # BTC/EUR + ETH/EUR, frais Kraken de base
uqai backtest --days 180 --maker-fee 0.001 --taker-fee 0.002     # si votre palier est meilleur
uqai walkforward --days 180 --windows 6         # stabilité dans le temps (fenêtres consécutives)
uqai stress --days 90                           # coûts ×2/×3, choc de prix, panne de l'exchange
```

- Le téléchargement utilise Bitvavo (historique profond) ; les règles de trading sont celles de Kraken. **Durée : 4–5 minutes pour 180 jours.** Minimum : 14 jours (les indicateurs ont besoin d'environ 9 jours de bougies 1 h avant la première décision).
- `backtest` écrit `var/backtests/<nom>.json` ; **le même fichier est lisible dans l'onglet « Backtests »** de l'interface (qui peut aussi lancer un test : le calcul tourne dans un processus séparé, il ne touche jamais au bot).
- **Comment lire un résultat** : regardez d'abord « Limites de ce test » et « Principaux rejets », ensuite seulement le PnL. Un résultat avec moins de ~30 trades ne dit rien. Un bon résultat **dans l'échantillon** n'est jamais une preuve : seul le walk-forward et surtout le paper comptent.
- **Ce que la recherche ne peut pas simuler** : profondeur de carnet historique, funding, flux d'ordres (les stratégies order-flow et dérivés sont inactives en backtest).

## Étape 2 — Paper trading (données réelles, argent fictif)

Terminal 1 (le bot) :
```bash
uqai run --mode paper
```
Terminal 2 (l'interface, processus séparé) :
```bash
uqai token      # une seule fois ; copiez le jeton
uqai serve      # http://127.0.0.1:8787
```
Sur un serveur, accédez à l'interface par un tunnel SSH (`ssh -L 8787:127.0.0.1:8787 serveur`) — pas en l'exposant ([05](05-SECURITE.md)).

Le paper trading simule les frais, le spread, le glissement et les stops de façon **volontairement pessimiste** et mesure la qualité d'exécution. Ce n'est pas un vrai carnet : un ordre réel peut être exécuté moins bien.

**Combien de temps ?** Jusqu'à ce que les stratégies que vous envisagez d'utiliser franchissent leurs portes de validation (30 trades paper après frais, espérance nette ≥ 0,05 R, facteur de profit ≥ 1,15, probabilité bootstrap ≥ 80 %, drawdown ≤ 8 R). **Vu la rareté des trades constatée à 300 € (voir README), cela peut prendre des mois.** Si aucune stratégie n'y arrive, la bonne conclusion est « pas d'avantage démontré », pas « assouplissons les portes ».

### Lire l'interface

L'en-tête montre toujours : le **mode** (`PAPER (simulation)` en bleu, `LIVE SPOT — ARGENT RÉEL` en rouge), si le bot est vivant (dernier cycle), le **mode adaptatif**, si le compte est **réconcilié**, et le bouton **ARRÊT D'URGENCE** (flottant sur téléphone).

| Onglet | Ce que vous y voyez |
|---|---|
| Tableau de bord | Equity, disponible, engagé, PnL jour/7 j/30 j/global (réalisé), drawdown, frais payés, courbe d'equity (un point / 5 min), alertes |
| Marchés | Par symbole : régime, phase du mouvement, biais multi-timeframe, spread, qualité des données, **flux d'ordres** (âge) ; bougies 15 m/1 h avec entrée/stop/cibles ; opportunités classées **avec la raison du refus** (le score n'est pas une probabilité) |
| Trading | Positions (entrée, prix, stop, cibles, PnL, stratégie), ordres, trades clos |
| Stratégies | État (PROBATION / VALIDATED / SUSPENDED / DISABLED), budgets, portes de validation franchies, performance par stratégie, actif, régime |
| IA & apprentissage | Modèles et versions, hypothèses testées, erreurs récurrentes, changements acceptés/rejetés |
| Risque | Consommation des limites, limites en vigueur (lecture seule) et leur empreinte, changements de mode, événements de risque |
| Backtests | Lancer / consulter |
| Journal | **Chaque décision, y compris NO_TRADE**, avec ses justifications et rejets, filtrable |
| Contrôle | Suspendre/reprendre les entrées, arrêt d'urgence et sa levée, autorisation du réel |

## Opérations courantes

```bash
uqai status                                   # vivant ? arrêt d'urgence ? compte ? dernières alertes
uqai pause   /   uqai resume                  # suspend / reprend les NOUVELLES entrées (la gestion des positions continue)
uqai health                                   # code retour 0 = vivant (pour Docker / supervision)
uqai halt-reset --note "..." --rebase-peak   # lever un HALT de risque après vérification (voir doc 06)
uqai cashflow 100 --note "..."               # déclarer un dépôt (+) ou un retrait (-) fait chez l'exchange
```

### Arrêt d'urgence

Trois moyens, tous indépendants du moteur de trading (l'IA et les stratégies n'y ont aucun accès) :
1. bouton **ARRÊT D'URGENCE** de l'interface ;
2. `uqai kill trigger --reason "pourquoi" --policy block_only` ;
3. créer le fichier `var/KILL` (un fichier illisible compte comme « actif » : en cas de doute, le bot s'arrête d'entrer).

Politiques : `block_only` (plus aucune nouvelle entrée ; positions et stops conservés), `cancel_entries` (annule aussi les ordres d'entrée en attente), `flatten` (ferme les positions — **exige que la boucle du bot tourne encore**).
Le bot prend en compte le drapeau à chaque cycle (≤ 60 s). **Seul un humain peut le lever** : `uqai kill reset --note "pourquoi c'est sûr"` puis taper `RESET`.

### Arrêt et redémarrage

`Ctrl+C` / `SIGTERM` / `systemctl stop` / `docker compose stop` = **arrêt propre** : l'état est enregistré et les **stops de protection restent chez l'exchange**. (Un arrêt brutal est aussi sûr, voir ci-dessous.)

Au redémarrage, **avant toute décision**, le bot relit chez l'exchange les soldes, les ordres ouverts et l'historique récent, et les rapproche de son carnet interne :
- ordre « inconnu » (timeout, réponse perdue) → retrouvé par identifiant ou déclaré perdu après délai, **jamais renvoyé à l'aveugle** ;
- position ou ordre créé à la main → **adopté comme non géré** (base de coût inconnue : son PnL compte depuis l'adoption) ;
- impossible de conclure → état « incertain » : **aucune nouvelle entrée** tant que ce n'est pas réglé.

Un seul bot par dossier de données (verrou) : lancer un deuxième sur le même dossier est refusé.

## Étape 3 — Passer au réel (spot Kraken), si et seulement si…

**Pré-requis (tous)** :
- [ ] Au moins une stratégie **VALIDATED** dans l'onglet Stratégies (sinon le bot réel ne prendra *aucun* trade : les stratégies en PROBATION ne tradent qu'en paper).
- [ ] Les stress-tests passent (`uqai stress`) et vous avez lu [LIMITATIONS](LIMITATIONS.md).
- [ ] Clé Kraken sans retrait, vérifiée (`uqai check --private` → « OUI »), calendrier d'événements à jour.
- [ ] Vous acceptez de perdre la somme engagée. **Commencez bien en dessous de 300 €** pour le tout premier test réel : le code d'exécution réel n'a jamais touché un vrai compte.

**Procédure** :
```bash
# 1. dans config/uqai.toml :   [live]  spot_enabled = true
# 2. démarrer le bot en mode réel (demande la passphrase du coffre, ou UQAI_VAULT_PASSPHRASE)
uqai run --mode live-spot
# 3. dans un autre terminal : demander la phrase, puis la taper EXACTEMENT
uqai live request
uqai live confirm "ACTIVER LE TRADING REEL LIVE_SPOT 123456"
uqai live status        # armed: true, expire dans 72 h
```
L'interface propose la même demande/confirmation (onglet Contrôle). Sans autorisation valide, chaque ordre réel est refusé par une porte consultée **avant chaque envoi**.

Retour en arrière : `uqai live revoke` (désarme), arrêt d'urgence, ou arrêt du bot. Les positions déjà ouvertes gardent leur stop chez Kraken.

## Que fait le bot quand il ne se passe rien ?

Il analyse, journalise et dit `NO_TRADE`. Il n'a **aucun objectif quotidien** et n'est **jamais obligé de trader**. Longues périodes sans trade = fonctionnement normal.
