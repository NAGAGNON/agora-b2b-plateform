# Kraken CLI (paper trading spot) — audit de compatibilité et architecture d'intégration

> **Statut : audit seulement. Aucun code d'intégration n'a été écrit, rien n'est branché au bot, aucune stratégie n'a été modifiée.**
> Le test avant figé (`docs/v2/FORWARD-TEST.md`) n'est pas touché et son horloge n'a pas démarré.

## 1. Ce qui a été vérifié, et comment

Tout ce qui suit vient de deux sources : la documentation officielle (docs.kraken.com/home/cli, `AGENTS.md` du dépôt `krakenfx/kraken-cli`) et **des essais réels** du binaire officiel, version **0.6.0**, Linux x86_64, lancé dans un `HOME` vide (aucune clé, aucune configuration préexistante), uniquement avec `--workspace` explicite sur les commandes `paper`.

| Point | Résultat |
|---|---|
| Binaire | Archive officielle `kraken-cli-x86_64-unknown-linux-gnu.tar.gz` (87 Mo) téléchargée depuis les releases GitHub. Somme SHA-256 conforme au fichier `.sha256` publié, **mais** ce fichier vient du même serveur : ce n'est pas une preuve indépendante. La signature minisign n'a **pas** été vérifiée (outil absent ici). |
| Données de marché | `kraken ticker BTC/EUR -o json` répond avec les vrais prix, sans clé. |
| Paper spot | Fonctionne sans compte ni clé. Un « workspace » est un compte fictif isolé, stocké en local (`workspace.json` + `journal.jsonl`). |
| Persistance | Un nouveau processus relit l'état du workspace : soldes identiques après coup. Un appel à froid prend ~0,4 s, les suivants ~0,01 s. |
| Sans clé, ordre réel | `kraken order buy … --validate` sans workspace ni clé renvoie `auth: No Spot API credentials found`. Sans workspace, `kraken paper …` refuse (« No workspace set »). |

## 2. Ce que fait réellement le moteur paper spot

Essais réels (workspace EUR, capital 300, frais maker 0,25 % / taker 0,40 %, slippage 0,05 %) :

```
paper buy ENA/EUR 100 (marché)   -> prix 0.1096548 = ask 0.1096 × (1 + 0,0005) ; frais 0.04386 (0,40 %) ; coût 10.96548
paper sell ENA/EUR 100 (marché)  -> prix 0.10944525 = bid × (1 − 0,0005) ; frais 0.04378
aller-retour immédiat            -> −0,108 € sur ~11 € engagés (spread + slippage + 2 × frais)
paper buy BTC/EUR … --type limit --price 30000 -> ordre en attente, 9,0225 € réservés
paper cancel PAPER-00003         -> annulé, montant libéré
--allow-pairs BTC/EUR,ETH/EUR,ENA/EUR + paper buy SOL/EUR -> refusé ("pair not permitted")
```

Règles d'exécution (documentation + essais) :
- Ordre au marché : achat à `ask × (1 + slippage)`, vente à `bid × (1 − slippage)`. **Un seul niveau de carnet, pas de profondeur.**
- Ordre limite qui croise déjà le marché : exécuté tout de suite, sans dépasser sa limite. Sinon il attend et est exécuté **à son prix limite** dès que le marché le croise, mais **seulement quand une commande paper suivante « synchronise »** : pas de file d'attente, pas d'exécution en continu, les touches entre deux synchronisations sont invisibles.
- Frais : maker pour un ordre qui a attendu, taker sinon. Taux fixés à la création (`--maker-fee-rate`, `--taker-fee-rate`, ou `--fee-rate`), ou copiés depuis le vrai compte (`--fee-rates-from`, qui exige une clé « Query Funds »). **Nous n'en voulons pas** : cela imposerait une clé.
- Devise : **USD par défaut**. Un compte de 300 € exige `--currency EUR`, sinon les paires en euros échouent (« Insufficient EUR balance », constaté).
- Identifiants : `PAPER-00001`, séquentiels par workspace. Noms de paires normalisés (`ENAEUR`).

## 3. Compatibilité avec notre architecture

Notre moteur d'exécution (`execution/engine.py`) a des invariants écrits en tête de fichier. Voici où le CLI ne les satisfait pas :

| Exigence de notre moteur | Kraken CLI paper | Verdict |
|---|---|---|
| Ordre au marché et limite | Oui | ✅ compatible |
| **Stop-loss posé sur la plateforme pour toute position gérée** (sinon la position est fermée) | **Aucun stop, take-profit, OCO** : `--type` accepte uniquement `market` ou `limit` | ❌ **incompatible tel quel** : sans adaptation, chaque entrée verrait son stop refusé et la position serait refermée aussitôt (déduit des invariants documentés du moteur, pas testé) |
| Identifiant client (`userref`) et écriture préalable | **Aucun identifiant client** ; seulement `PAPER-NNNNN` attribués après coup | ⚠️ contournable : écriture préalable chez nous + comparaison de la séquence d'identifiants avant/après un timeout |
| Ne jamais renvoyer un ordre après un timeout sans vérifier | Appel local, ~0,4 s, timeout improbable | ⚠️ gérable (voir §5) |
| Exécutions partielles | Aucune : tout ou rien, un seul niveau de carnet | ❌ non simulé |
| post-only, reduce-only | Absents | ❌ |
| Validation à blanc (`--validate`) | Absente en paper (elle existe seulement pour les vrais ordres) | ❌ |
| Réconciliation (soldes, ordres ouverts, historique) | `workspace balance`, `paper orders`, `paper history` en JSON | ✅ suffisant |
| Données de marché temps réel | Prix publics Kraken | ✅, mais nous avons déjà nos propres flux |
| Isolation de nos modules (tests d'architecture) | Un adaptateur dans `exchanges/` est permis ; le paquet `forward/` n'a pas le droit d'importer `exchanges` | ✅ à condition de ne rien relier à `forward/` |

**Conséquence importante** : la stratégie figée (breakout long 4 h, 20 jours, détention 5 jours) n'utilise **aucun stop** : l'étude a montré que les stops dégradent le résultat, et la sortie se fait par le temps. Or notre moteur impose un stop sur plateforme. Il faut donc trancher (§6, décision 1).

## 4. Risques de sécurité

1. **Danger structurel du CLI** : la documentation officielle l'écrit elle-même : *« with no workspace selected `kraken order buy` places a real order »*, et placer un ordre ne demande aucune confirmation. Notre protection est donc ailleurs que dans le CLI : (a) aucune clé de trading n'existe dans l'environnement du bot, (b) une liste blanche stricte de commandes (§5).
2. `kraken workspace promote` fait passer un workspace en exécution réelle (avec identifiants et confirmation). Même verrouillé par les identifiants, il est **interdit** dans l'adaptateur.
3. Si l'utilisateur lance un jour `kraken auth login` dans le même `HOME` que le bot, une clé qui peut trader y serait stockée. D'où un `HOME` et un `XDG_CONFIG_HOME` **dédiés et dépourvus de clé**, vérifiés au démarrage.
4. Le CLI est « expérimental » selon Kraken, et ses documents se contredisent sur le nombre de commandes (134, 151, 155, 188, 191). Il faut **épingler la version et le SHA-256** et tester le contrat à chaque mise à jour.
5. Télémétrie : chaque requête envoie à Kraken la version du CLI, un identifiant d'installation aléatoire, la commande et « compte réel ou paper » (jamais les arguments). On la réduit avec `--no-attribution` et `KRAKEN_NO_UPDATE_CHECK=1`.

## 5. Architecture d'intégration proposée

Principe : **le CLI n'est pas un nouveau moteur. C'est une « venue simulée » de plus**, derrière le même port `ExchangeAdapter` que `PaperExchange`, et seulement en modes RESEARCH/PAPER.

```
données de marché (nos flux publics Kraken, inchangés)
        │
signaux de la stratégie figée (même fichier de spec, lu en lecture seule, empreinte vérifiée)
        │
Decision → Risk Engine → Execution Engine (inchangés)
                              │
                    KrakenCliPaperAdapter  (nouveau, exchanges/kraken_cli_paper.py)
                              │
                    CliRunner (nouveau) : sous-processus, liste blanche, environnement épuré
                              │
                    binaire kraken épinglé  →  workspace paper « uqai_cli » (EUR, 300)
                              │
        journal d'audit append-only de chaque appel (SQLite, dossier de données du bot)
```

**CliRunner (le verrou de sécurité).**
- `subprocess` sans shell, arguments construits depuis une liste blanche : `ticker`, `orderbook`, `ohlc`, `pairs`, `workspace create --mode paper` / `status` / `balance`, `paper buy|sell|orders|cancel|cancel-all|history`. **Tout le reste est refusé par le code** : `order`, `futures`, `funding`, `withdraw`, `auth`, `earn`, `subaccount`, `ws … add-order`, `workspace promote`, `--mode live`, `--real-account`, `--api-key`, `--api-secret`.
- `-o json` et `--workspace <nom>` toujours explicites ; jamais de dépendance à `KRAKEN_WORKSPACE`.
- Environnement épuré : aucune variable `KRAKEN_*KEY/SECRET`, `HOME` et `XDG_*` dédiés, `KRAKEN_NO_UPDATE_CHECK=1`, `KRAKEN_NO_ATTRIBUTION=1`, délai maximal par appel.
- Au démarrage : chemin du binaire + SHA-256 + version épinglés ; absence de toute clé dans la config dédiée ; `workspace.json` doit dire `mode: paper` ; refus de démarrer sinon.
- Interdiction de lien avec `security/` (coffre de clés) : test d'architecture.

**Verrou « pas de réel ».** `Capabilities.simulated=True` ; la fabrique n'assemble cet adaptateur que pour RESEARCH/PAPER et lève une erreur pour LIVE_SPOT / LIVE_DERIVATIVES ; aucun chemin de code ne mène de cet adaptateur au coffre de clés ni à l'autorisation de passage en réel. Il n'y a **aucune bascule automatique** : passer en réel reste une procédure humaine séparée, existante, qui n'accepte pas cette venue.

**Cycle de vie d'un ordre.** Écriture préalable de l'ordre (statut NEW) → mémorisation du dernier identifiant `PAPER-N` → appel → lecture de la réponse JSON. Si l'appel échoue ou expire : interrogation de `paper history` / `paper orders` et comparaison avec l'identifiant mémorisé pour savoir si un ordre est apparu ; **jamais de renvoi automatique**. Les ordres limites en attente sont relevés à chaque cycle (le CLI ne les exécute qu'à la synchronisation) et l'heure d'exécution enregistrée est l'heure d'observation, signalée comme telle.

**Stops.** Le CLI n'en a pas (décision 1 ci-dessous).

**Journal.** Chaque appel est enregistré : arguments, code retour, durée, empreinte de la réponse JSON, instant ; les tables d'ordres et d'exécutions du bot restent la source principale. Le `journal.jsonl` du CLI est copié et haché périodiquement. Tout est persistant et survit aux redémarrages.

**Indépendance du test avant figé.** Le paquet `forward/` ne change pas et n'importe rien du nouvel adaptateur (test d'architecture existant). Les deux tournent avec des bases de données et des workspaces **séparés** ; l'exécuteur CLI lit seulement le fichier de spec figé (empreinte vérifiée) et recalcule ses signaux avec le même code d'étude. Cela donne un second chiffre indépendant : **mêmes signaux, deux simulateurs d'exécution** (nôtre, qui parcourt le carnet réel, et celui de Kraken, qui prend le meilleur prix + slippage plat). L'écart mesuré dit si notre simulation est réaliste.

## 6. Décisions à prendre (je n'avance pas sans elles)

1. **Les stops.** (A, recommandé) Un « stop fantôme » dans l'adaptateur : stocké chez nous, comparé à nos prix à chaque cycle, qui déclenche une vente au marché via le CLI. Il est étiqueté `emulated` dans le journal et ne reproduit pas le comportement d'un vrai stop Kraken. (B) Ne pas passer la stratégie figée par le moteur principal mais par un exécuteur mince et dédié : conforme à la spec (sortie par le temps), mais ce n'est plus « les décisions du bot ». (C) Autoriser dans le moteur une position sans stop sur plateforme, pour les seules stratégies qui le déclarent : ça touche un invariant de sécurité, donc **votre accord explicite est requis**.
2. **Slippage du workspace.** Proposé : 0,05 % par côté en plus du vrai spread (frais 0,25 % maker / 0,40 % taker, palier de base). Réglable.
3. **Qui installe le binaire.** Le mieux est que ce soit vous, sur votre machine, avec la vérification de signature minisign décrite par Kraken. Je n'ai qu'un essai jetable ici.

## 7. Tests prévus

| # | Test | Ce qu'il prouve |
|---|---|---|
| 1 | Liste blanche, paramétrée sur chaque commande interdite (`order`, `futures`, `funding`, `workspace promote`, `--mode live`, `--real-account`, `--api-key`…) | Le code refuse de construire la ligne de commande |
| 2 | Environnement avec `KRAKEN_API_KEY` défini | Variable retirée ou démarrage refusé |
| 3 | Config dédiée contenant une clé | Démarrage refusé |
| 4 | Fabrique en LIVE_SPOT / LIVE_DERIVATIVES avec cette venue | Erreur, aucun sous-processus lancé |
| 5 | Architecture : pas d'import de `security`, `forward` n'importe pas l'adaptateur | Isolation |
| 6 | Faux binaire (script) rejouant des sorties JSON réelles enregistrées | Contrat de format, sans réseau |
| 7 | Timeout après envoi : aucun renvoi, résolution par comparaison de séquence | Idempotence |
| 8 | Redémarrage : soldes du CLI = soldes de notre portefeuille, sinon état INCERTAIN et entrées bloquées | Réconciliation |
| 9 | Frais et prix de remplissage recalculés par nous (`ask × (1+s)`, 0,40 %) = valeurs du CLI | Fidélité du modèle |
| 10 | Stop fantôme : déclenchement, écart de prix (gap), ordre de priorité à la sortie | Sécurité de la position |
| 11 | Erreurs `validation` (solde, paire non permise) → rejet propre | Gestion des refus |
| 12 | `forward/` : base, spec et horloge inchangées pendant un run du CLI | Indépendance |
| 13 | Complétude du journal : un appel = une ligne, y compris après un arrêt brutal | Journalisation |
| 14 | Réseau (marqué `network`) : le vrai binaire épinglé, ticker + cycle paper complet | Contrat réel |

## 8. Limites honnêtes

- Le simulateur de Kraken est **moins réaliste que le nôtre** : un seul niveau de carnet, pas d'exécution partielle, pas de file d'attente, exécution des limites seulement à la synchronisation. Sur 300 € le biais est faible pour la plupart des paires (profondeur affichée de 170 à 3 500 € contre un lot de ~15 € sur les paires testées), mais il existe et il est **optimiste**.
- Valeur réelle de l'intégration : un **second simulateur indépendant, d'origine Kraken**, pour recouper le nôtre. Elle ne rend pas le paper trading plus fiable que notre `PaperExchange` actuel, qui utilise déjà les vrais prix Kraken, simule les stops, les exécutions partielles et les pannes.
- Version 0.6.0 uniquement, Linux x86_64 ; autres plateformes non testées. Signature minisign non vérifiée. Aucun test avec un vrai compte, ce qui est voulu.
- Les chiffres de l'étude (aucun avantage statistique démontré) ne changent pas : ce travail teste de la **mécanique d'exécution**, il ne démontre aucune rentabilité.

## Annexe — essais bruts (extraits)

```
workspace create uqai_eur --capital 300 --currency EUR --mode paper --maker-fee-rate 0.0025 --taker-fee-rate 0.004 --slippage-rate 0.0005 --allow-pairs BTC/EUR,ETH/EUR,ENA/EUR
paper buy ENA/EUR 100
{"action":"market_order_filled","trade_id":"PAPER-00002","order_id":"PAPER-00001","side":"buy","pair":"ENAEUR","volume":100,"price":0.109654800000,"fee":0.043861920000000,"cost":10.965480000000,"mode":"paper",...}
paper buy BTC/EUR 0.0003 --type limit --price 30000
{"action":"limit_order_placed","order_id":"PAPER-00003","side":"buy","pair":"BTCEUR","volume":0.0003,"price":30000,...}
paper buy SOL/EUR 0.1
{"error":"validation","message":"Validation error: pair SOL/EUR is not permitted in workspace 'uqai_eur' (allowed: BTC/EUR, ENA/EUR, ETH/EUR)"}
kraken order buy BTC/EUR 0.0001 --type limit --price 1000 --validate      (sans clé, sans workspace)
{"error":"auth","message":"Authentication failed: No Spot API credentials found. ..."}
```

Sources : [documentation Kraken CLI](https://docs.kraken.com/home/cli), [guide agents (AGENTS.md)](https://raw.githubusercontent.com/krakenfx/kraken-cli/main/AGENTS.md), [dépôt krakenfx/kraken-cli](https://github.com/krakenfx/kraken-cli).
