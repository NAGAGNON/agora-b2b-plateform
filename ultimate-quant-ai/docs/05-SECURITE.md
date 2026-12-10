# 5. Sécurité

Le système est conçu pour **une seule personne**. Il n'y a ni comptes utilisateurs, ni rôles, ni multi-client : la sécurité repose sur *moins de surface* plutôt que sur plus de couches.

## Ce qu'on protège, contre quoi

| Risque | Parade | Vérifié par |
|---|---|---|
| Vol de fonds via une clé d'API volée | Clé **sans** droit de retrait ni transfert (le bot refuse sinon), restriction d'IP chez l'exchange | `check --private`, `tests/test_kraken.py`, `tests/test_factory.py` |
| Clé qui fuit (Git, logs, interface) | Coffre chiffré ; masquage automatique des valeurs enregistrées dans tous les logs ; aucune clé dans l'API web ni dans le JavaScript ; `.gitignore` des secrets | `tests/test_security.py`, `tests/test_architecture.py` (aucun secret en dur dans le code) |
| Bot qui trade seul de l'argent réel | 4 barrières cumulatives (ci-dessous) | `tests/test_security.py`, `tests/test_factory.py`, `tests/test_cli.py` |
| Un modèle / une stratégie qui contourne le risque ou l'arrêt d'urgence | Séparation **structurelle** : ces modules n'importent pas le Risk Engine, le kill switch, les clés ni les exchanges | `tests/test_architecture.py` (casse le build sinon) |
| Accès non autorisé à l'interface | Jeton à haut entropie (seul son hash est stocké), blocage après 5 échecs/min, écoute sur `127.0.0.1` par défaut, en-têtes de sécurité | `tests/test_api.py` |
| Deux bots sur le même compte | Verrou de processus par dossier de données (libéré automatiquement en cas de crash) | `tests/test_cli.py` |
| Flux d'actualités malveillant | Flux traités comme non fiables : taille plafonnée, DOCTYPE/ENTITY refusés, ne peuvent que **bloquer** des entrées | `tests/test_news.py` |

## Les 4 barrières du trading réel

Un ordre réel n'est envoyé que si **toutes** sont vraies, vérifiées avant chaque envoi :
1. **Interrupteur de configuration** `live.spot_enabled = true` (faux par défaut).
2. **Clé prouvée sans droit de retrait** (impossible à déterminer = refusé).
3. **Autorisation humaine** : une phrase `ACTIVER LE TRADING REEL LIVE_SPOT <code à 6 chiffres>` contenant un code frais, à retaper dans les 5 minutes, usage unique, valable 72 h, révocable à tout instant. Rien dans le code des stratégies, des modèles ou de l'apprentissage n'y a accès.
4. **Mode de démarrage** `--mode live-spot` : un bot démarré en paper ne peut pas devenir « réel » en cours de route.

Les dérivés réels sont **bloqués** (`BLOCKED`) : aucun connecteur dérivés n'existe, quelle que soit la configuration.

## Coffre de clés

- `var/secrets.enc` : clé dérivée de votre passphrase par **scrypt** (n=2¹⁵), chiffrement authentifié **Fernet** (AES + HMAC). Écriture atomique, permissions restrictives.
- Les *noms* des entrées ne sont pas secrets ; les *valeurs* ne s'affichent jamais.
- Une passphrase perdue = coffre perdu (recréez-le avec une nouvelle clé API).
- **Serveur sans terminal** : `UQAI_VAULT_PASSPHRASE` dans un fichier `root:root 600` lu par systemd (`EnvironmentFile`). Compromis assumé : toute personne qui est `root` sur la machine peut la lire. C'est une raison de plus pour la restriction d'IP et l'absence de droit de retrait.

## Interface web

- Écoute sur **`127.0.0.1`** : `uqai serve` **refuse** une autre adresse sans `--allow-remote`.
- Accès distant : **tunnel SSH** (`ssh -L 8787:127.0.0.1:8787 serveur`) ou reverse proxy **TLS** (Caddy, nginx) avec en plus une authentification propre au proxy. Le serveur n'implémente pas TLS lui-même : sans lui, le jeton circulerait en clair.
- Le processus de l'interface est **séparé** du bot : il ne détient aucune clé, ne parle à aucun exchange, et n'écrit que des drapeaux de contrôle, le fichier d'arrêt d'urgence et les enregistrements d'autorisation. Il peut lancer un backtest (sous-processus sans shell, arguments validés).
- Les actions sensibles (arrêt d'urgence, pause, levée, autorisation du réel, backtest) sont **tracées** dans la table `audit` avec l'acteur.
- Tout texte dynamique est inséré via `textContent` (jamais `innerHTML` : un test le vérifie).

### Limites connues de l'interface

- Un seul jeton partagé (pas de 2FA, pas de session expirante) : traitez-le comme un mot de passe, régénérez-le (`uqai token`) au moindre doute.
- La politique CSP autorise `'unsafe-inline'` parce que le JavaScript du tableau de bord est inclus dans la page (choix de simplicité, décrit dans [ARCHITECTURE](ARCHITECTURE.md)). Le risque d'injection est réduit par l'absence de `innerHTML`, pas supprimé.
- Le blocage anti-force-brute se fait par adresse source : derrière un reverse proxy, c'est l'adresse du proxy qui est comptée.

## Ce qui n'est PAS protégé

- Une machine compromise au niveau administrateur : l'attaquant lit la passphrase en mémoire ou dans l'environnement. Votre filet : clé sans retrait + IP restreinte + sauvegardes + révocation rapide chez l'exchange.
- Les fonds sur l'exchange lui-même (faillite, gel, piratage de l'exchange) : hors du périmètre du bot.
- La fiscalité et la conformité réglementaire de vos opérations : **c'est votre responsabilité**.

## Que faire en cas de doute ?

1. **Arrêt d'urgence** (bouton ou `uqai kill trigger --reason …`).
2. **Révoquez la clé API chez Kraken** (le bot ne peut pas le faire).
3. `uqai live revoke`, puis `uqai token` pour invalider l'ancien jeton d'interface.
4. Consultez l'onglet *Journal* et la table `audit` : chaque décision et chaque action sensible y est.
5. Rien ne presse : un bot à l'arrêt, ses stops chez l'exchange, ne perd rien de plus que ce que ces stops permettent.
