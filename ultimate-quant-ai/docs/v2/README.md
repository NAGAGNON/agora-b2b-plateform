# ULTIMATE QUANT AI — V2 (recherche d'opportunités)

La V2 **ajoute** des capacités autour de la V1 sans modifier ses garde-fous (le Risk Engine garde la même empreinte de limites ; les stratégies n'envoient toujours aucun ordre).

> Rien ici n'est une performance réelle. Le trading réel n'a jamais été activé et ne peut l'être que par vous (autorisation explicite à usage unique).

## Ce qui a été ajouté

| Domaine | Ajout | Statut | Document |
|---|---|---|---|
| Audit | Audit de code + diagnostic empirique des refus de la V1 | fait | [AUDIT-V1](AUDIT-V1.md) |
| Univers | Sélection dynamique (liquidité, volume, volatilité, spread) sur les paires EUR de Kraken ; 14 actifs étudiés | TESTED | [STUDY](STUDY.md) §1 |
| Recherche | `uqai research {prepare,derivs,run,report}` : funnel d'idées par stratégie × timeframe, sans filtre, repricing par scénario de frais, verdicts IS/OOS | TESTED | [STUDY](STUDY.md) |
| Frais / exécution | Scénarios maker / taker / slippage ×2 / pénétration limite / frais hypothétiques ; plafond de remplissage partiel quantifié | TESTED | [STUDY](STUDY.md) §8 |
| Dérivés | Funding, open interest, liquidations réels (Kraken Futures, public) ; flux paper en tâche de fond | TESTED (lecture) · réel BLOCKED | [DERIVATIVES](DERIVATIVES.md) |
| Temps réel | WebSocket Kraken public (carnet vérifié, repli REST) | TESTED (en direct, courte durée) | [REALTIME-WS](REALTIME-WS.md) |
| Validation | Backtest système complet multi-actifs 300 € ; paper trading en continu avec journal de toutes les décisions | voir [RAPPORT-FINAL](RAPPORT-FINAL.md) | |
| Horizons longs | Étude quantitative 4 h → 1 j, détentions 1 → 40 j, 30 actifs, 704 configurations, validation finale, walk-forward, régimes, coûts, marché mélangé : **aucun avantage démontré** ; une hypothèse (breakout long seul) | TESTED (recherche) · stratégie NOT IMPLEMENTED | [HORIZONS-LONGS](HORIZONS-LONGS.md) |
| Test avant figé | Paper trading de 6 mois du breakout long seul : spécification hashée, exécution simulée sur carnets réels Kraken, journal complet, bilans mensuels, évaluation finale ; aucun accès aux clés ni aux ordres | TESTED (moteur) · 6 mois NOT STARTED | [FORWARD-TEST](FORWARD-TEST.md) |
| Kraken CLI paper | Audit du CLI officiel Kraken 0.6.0 (paper spot) puis **intégration réalisée (venue simulée, stop fantôme émulé, liste blanche stricte)** ; aucun ordre réel possible | voir [KRAKEN-CLI-PAPER](KRAKEN-CLI-PAPER.md) §9 | TESTED (faux binaire + 1 essai réel) |
| Stop de catastrophe (étude) | Étude comparative de 20 stops pour le Breakout Long figé (pourcentage, ATR, euros, plus bas 20 j, suiveur), contre la référence sans stop ; **aucune intégration**. Conclusion : incompatible avec le Risk Engine à 300 € ; aucun stop n'améliore le résultat | TESTED (étude) · intégration NOT DONE | [STOP-CATASTROPHE](STOP-CATASTROPHE.md) |
| Tableau de bord personnel | Page web privée **en lecture seule** (`uqai dashboard`), 7 pages en français, PC + téléphone, installable (PWA), états en direct / ancien / indisponible, explications tirées des traces réelles, stops émulés signalés ; aucun ordre ni contrôle de trading possible | TESTED (69 tests dont 3 dans Chromium ; vu sur un vrai robot paper en direct ; jamais ouvert sur un vrai téléphone) | [DASHBOARD](../DASHBOARD.md) |

## Reproduire

```bash
cd ultimate-quant-ai && . .venv/bin/activate
uqai research prepare --top 22          # univers Kraken + téléchargement Bitvavo (5 m, 365 j) → var/research/
uqai research derivs                    # funding / OI / liquidations publics → var/research/derivs.pkl
uqai research run --tfs 15m,1h,4h       # funnel (≈ 25 min sur 4 cœurs)
uqai research report                    # JSON + Markdown
uqai research longdata --top 30         # bougies 4h/8h/12h/1j natives (étude horizons longs)
uqai research horizon --null-seeds 40   # étude des horizons longs (~4 min)
```

Tout est lecture seule sur des API publiques ; aucune clé n'est lue ni nécessaire.

## Nouveaux réglages (`[runtime]`)

* `use_websocket` (défaut `true`) : cotes / carnet / ruban Kraken via WebSocket public, repli REST ; `ws_stale_s` (défaut 20 s, plage 5–120).
* `use_derivs_data` (défaut `true`) : données dérivées publiques **pour paper / recherche uniquement**, jamais en `live-spot`.

## Erreur trouvée dans mon propre travail

Voir [STUDY](STUDY.md) §7 : un filtre construit sur le coût réalisé a fabriqué trois faux « avantages » avant d'être détecté et corrigé (test de non-régression ajouté).
Voir aussi `AUDIT-V1.md` : j'avais d'abord affirmé à tort que la règle coût/stop manquait ; elle existe dans le Risk Engine.
