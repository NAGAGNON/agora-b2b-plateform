# Rapport de tests

Ce rapport dit **ce qui a été vérifié, comment, avec quel résultat, et ce qui ne l'a pas été**. Il décrit l'état du
dépôt au moment de la livraison de la V1.

## Résultat global

| Suite | Commande | Résultat |
|---|---|---|
| Hors réseau (toute la logique) | `python -m pytest -o addopts="-m 'not network'" -q` | **977 passés** (974 dans la suite principale + 3 tests Chromium lancés à part ; dont 36 tests de la correction des défauts A, C et D de la boucle d'apprentissage et 37 tests des défauts E et F — statistiques par blocs, séparation des données, regards répétés, apprentissage virtuel, alarmes de dérive, probation — plus un scénario complet ; tous sur données SYNTHÉTIQUES, 17 mutations de plus vérifiées, vérifiés aussi par mutation : chaque défaut réintroduit dans une copie fait échouer au moins un test ; V2 + horizons longs + test avant figé + venue Kraken CLI paper + étude du stop de catastrophe + tableau de bord dont 3 tests dans un vrai Chromium + notifications : ≈ 90 tests contre un **faux** Telegram ; 833 passés + 3 tests Chromium qui ne tournent que si Playwright global est visible), 0 échec, 4 désélectionnés — 268 s |
| Réseau, **lecture seule** sur les API publiques (Kraken, Coinbase, Bitvavo) | `python -m pytest tests/test_live_public.py -m network` | **3 passés** |
| **Total collecté** | | **543 tests** (V2), ≈ 6 100 lignes de tests pour ≈ 12 600 lignes de code |

Aucun test n'a été sauté, désactivé ni assoupli pour passer. Un test existant a dû être **ajusté** pendant la dernière
passe, pour une raison légitime : la quarantaine des nouvelles cotations (14 jours) était un réglage déclaré mais jamais lu ;
une fois rendue effective, le test d'élargissement de l'univers (qui n'a que ~10 jours d'historique synthétique) a dû
fixer explicitement `new_listing_quarantine_days=1`. Le comportement de quarantaine a son propre test (`test_scanner.py`).

## Ce que « testé » veut dire ici

* Les tests tournent **hors ligne** contre des données synthétiques ou des bougies rejouées, un **faux Kraken** (qui
  reproduit signature, erreurs, délais) et l'exchange **simulé** (`PaperExchange`).
* Les tests « réseau » ne font que **lire** des données publiques (aucune clé, aucun ordre).
* **Aucun test n'a utilisé un compte réel ni une clé réelle.**

## Par domaine du cahier des charges (§ 28)

| Domaine | Ce qui est vérifié | Fichiers (nombre de tests) |
|---|---|---|
| **Marché** | Récupération réelle de bougies/carnets/transactions des 3 exchanges et cohérence des prix entre eux ; indicateurs causaux (valeur en *i* identique avec ou sans le futur) ; multi-timeframe sans regard vers le futur ; détection des régimes ; production de signaux par les 13 stratégies ; la bougie en cours de formation n'est jamais exposée ; nouvelle récupération seulement quand une nouvelle bougie peut exister | `test_live_public` (3), `test_analysis` (29), `test_strategies` (26), `test_runtime` (17), `test_data` (7), `test_history` (6), `test_flow` (8), `test_news` (14) |
| **Décision** | Comparaison de stratégies, allocation, cerveaux corrélés non comptés deux fois, score d'opportunité, mode adaptatif, LONG / SHORT / HOLD / NO_TRADE, edge net de coûts, cooldown, anti flip-flop, plafond quotidien | `test_decision` (32), `test_selection` (26), `test_allocator` (13), `test_scanner` (12) |
| **Risque** | Taille calculée depuis l'argent risqué jusqu'au stop (frais inclus) ; stop plus fin que les coûts refusé ; compte trop petit pour le minimum d'instrument refusé (pas arrondi vers le haut) ; plafonds de risque ouvert, positions, exposition ; budget de perte journalier ; modes selon drawdown mesuré ; HALT verrouillé jusqu'à reprise humaine ; perte journalière levée le lendemain, hebdomadaire la semaine suivante ; erreurs d'exécution consécutives → HALT ; modification des limites en cours d'exécution → arrêt de tout ; kill switch persistant, fichier corrompu = actif ; dérivés interdits sauf activation ; **propriété** : tout trade approuvé respecte tous les plafonds ; données périmées et état de compte incertain bloquent les entrées | `test_risk` (27), `test_portfolio` (23), `test_cycle_backtest` (29) |
| **Exécution** | Ordre accepté → position protégée et mesurée ; rejet ; **timeout après acceptation résolu par requête, jamais renvoyé** ; timeout avant acceptation passé en perte seulement après deux dénégations ; exchange injoignable → ordres restent `UNKNOWN` et compte incertain ; crash entre écriture préalable et envoi récupéré au démarrage ; fill partiel protégé pour la quantité exacte ; entrée passive expirée / remplie plus tard ; stop qui ne fait que se resserrer, retour arrière si refusé ; position sans stop → fermée ; stop disparu → remplacé ; positions manuelles jamais touchées ; politiques du kill switch ; réconciliation (adoption, dérive, ordres étrangers, ordres en vol, poussière) ; redémarrage sans nouvel ordre | `test_execution` (39), `test_portfolio` (23), `test_kraken` (19), `test_exchange_sim` (19), `test_quality_spot_derivs` (25) |
| **Apprentissage** | Décision jugée sans le futur ; qualité de décision ≠ résultat ; erreurs étiquetées par règles explicites ; revue idempotente ; erreurs récurrentes → hypothèse (une fois) ; **le moteur ne peut jamais toucher aux zones protégées** ni à un paramètre non déclaré ; une hypothèse n'est acceptée que si elle bat la référence **nette de coûts hors échantillon** ; changement interdit non testable ; passage live impossible sans humain ; **rollback** restaure la version précédente ; dérive (PSI, Page-Hinkley, calibration) ; modèle ML calibré, validation purgée, veto uniquement | `test_learning` (26), `test_ml_quality` (10) |
| **Fonctionnement continu** | Cycle paper complet + persistance ; arrêt propre ; **redémarrage qui restaure le compte et laisse le stop chez l'exchange** ; redémarrage à froid prudent ; panne de données sans crash ni entrée ; boucle qui survit aux erreurs ; refus de démarrer avec une clé dangereuse ; sauvegarde / restauration (révoque l'autorisation live) ; verrou un-bot-par-dossier ; commandes opérateur ; assemblage de l'ensemble | `test_runtime` (17), `test_cli` (14), `test_commands` (7), `test_factory` (18), `test_security` (9) |
| **Backtest / validation** | Identité comptable, aucune violation d'invariant, déterminisme, instantané d'analyse identique sur historique tronqué, bougie en formation jamais utilisée ; frais Kraken sur marché calme → refus de trader ; walk-forward à fenêtres disjointes ; preuve insuffisante → reste à plat ; tests de stress qui gardent les invariants et bornent le drawdown ; Monte Carlo (mélange, détection d'espérance négative, avertissement sur petits échantillons) ; validation croisée **purgée** avec embargo ; Sharpe retenu sur échantillon court | `test_cycle_backtest` (29), `test_walkforward_stress` (6) |
| **Interface / API** | Toute route exige un jeton valide ; verrouillage après jetons erronés répétés ; en-têtes de sécurité, pas de documentation ouverte ; `/healthz` reflète le battement de cœur ; `/metrics` au format Prometheus ; WebSocket authentifié par son premier message ; **arrêt d'urgence qui fonctionne sans le bot et que le bot respecte** ; pause/reprise auditées ; armement live = interrupteur de config + phrase exacte ; backtests validés, sans shell, tâche morte signalée en échec | `test_api` (12) |
| **Architecture** | Règles d'import (stratégies, risque, API), limites de risque figées et empreintées, aucun fichier `.ts` dans le dossier, seuls certains modules lisent les secrets | `test_architecture` (20) |

## Vérifications faites hors suite automatisée

| Vérification | Résultat |
|---|---|
| Lecture réelle des API publiques : `uqai check` contre Kraken (491 instruments spot EUR listés, prix et frais BTC/ETH/SOL/XRP/DOGE) | OK |
| Carnet d'ordres + transactions réels de Kraken à travers `FlowProvider` | OK (BTC/EUR OBI 0,80 ; ETH/EUR OBI −0,33 ; âge 0) |
| **Backtests sur données réelles** (180 jours, BTC/EUR + ETH/EUR, 5 min, bougies Bitvavo, règles Kraken) | 1 trade, net −0,19 € (frais de base) / −0,14 € (palier bas) — voir [`LIMITATIONS.md`](LIMITATIONS.md) § 1 |
| **Paper trading de bout en bout sur l'API publique réelle de Kraken** (`uqai run --mode paper --symbols BTC/EUR ETH/EUR --no-scan`, ≈ 3 min, sans clé) | 3 cycles complets : battement de cœur frais, compte certain (equity 300 €), mode adaptatif CONSERVATIVE, **6 décisions NO_TRADE journalisées** avec régime et raisons, **6 échantillons de carnet réel** enregistrés, 1 signal (`order_flow` SHORT ETH/EUR) **rejeté** : « rendement/risque net −0,23 < 1,5 après coûts (0,98 % aller-retour) ». Arrêté par SIGTERM ; plus aucun processus ensuite. **Ce n'est pas un essai de longue durée.** |
| Tableau de bord : captures automatisées (bureau 1280×900 et mobile 390×844, 9 onglets) contre l'API réelle sur une base alimentée par le vrai runtime | Mise en page vérifiée visuellement ; aucune erreur console / page / réseau |
| Fumée CLI dans un dossier temporaire : `init`, `status`, `pause`, `kill trigger`, `live request` (refusé tant que `spot_enabled` est faux), `backup` | OK |
| `docker compose config -q` | OK (exit 0) |
| `systemd-analyze verify` sur les deux unités | aucune erreur inattendue |
| `bash -n scripts/backup.sh` | OK |

## Ce qui n'a PAS été vérifié

* **Aucun test contre un vrai compte Kraken** (endpoints privés : solde, ordres, annulation, permissions).
* **L'image Docker n'a pas été construite** (pas de démon Docker dans l'environnement de développement).
* **Les unités systemd n'ont pas été lancées** sur un vrai serveur.
* **Windows** : non testé.
* **Rentabilité** : aucune démonstration ; les backtests réels sont en échantillon et se réduisent à un trade.
* **Durée** : aucune exécution continue de plusieurs jours / semaines n'a été observée (les tests de redémarrage et de
  reprise sont des tests unitaires/intégration, pas un essai de longue durée).
* **Stratégies à données dérivées** : exercées en V2 sur ~1 an de données publiques Kraken Futures (recherche, pas de trading dérivé réel).
* **V2** : WebSocket vérifié en direct (public) mais pas plusieurs jours ; palier de frais réel du compte non lu (aucune clé) ; paper de V2 observé seulement quelques heures.
* **Le timeframe 1 minute** en conditions réelles.
* **Charge / limites de débit réelles** sous un grand univers pendant des heures.

## Refaire les vérifications

```bash
cd ultimate-quant-ai && . .venv/bin/activate
python -m pytest -o addopts="-m 'not network'" -q          # logique complète, hors ligne
python -m pytest tests/test_live_public.py -m network -q   # lectures publiques (réseau requis)
```
