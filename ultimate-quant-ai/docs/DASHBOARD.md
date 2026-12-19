# Tableau de bord personnel

Une page web privée, en français, pour voir **ce que fait le robot**, **pourquoi**, et **comment il se porte** — depuis l'ordinateur ou le téléphone.

> **En une phrase :** c'est une fenêtre en **lecture seule** sur la base de données du robot. Elle ne peut ni acheter, ni vendre, ni retirer, ni démarrer ou arrêter le robot, ni activer le trading réel. Si le tableau de bord plante, le robot ne s'en aperçoit pas.

Tout ce qui est affiché vient de ce que le robot a réellement écrit. Quand une information n'existe pas, la page le dit au lieu de l'inventer.

---

## 1. Démarrer en 3 minutes

Depuis le dossier `ultimate-quant-ai`, avec l'environnement Python activé :

```bash
uqai token
```

Cette commande crée votre **jeton d'accès** (une longue suite de caractères, affichée une seule fois : copiez-la dans votre gestionnaire de mots de passe). Elle n'a rien à voir avec une clé d'exchange. **C'est le même jeton que celui de `uqai serve`** (l'interface de supervision) : en créer un nouveau révoque l'ancien pour les deux.

```bash
uqai dashboard
```

Ouvrez ensuite <http://127.0.0.1:8788> dans le navigateur, collez le jeton, et vous voyez immédiatement l'état du robot.

Le tableau de bord est un **processus à part** : il fonctionne que le robot tourne ou non. Si le robot est arrêté, vous voyez son dernier état, clairement marqué comme **ancien** (§4).

Pour qu'il démarre tout seul sur un serveur Linux : `deploy/systemd/uqai-dashboard.service` (voir §6).

---

## 2. Ouvrir le tableau de bord depuis le téléphone

Par défaut, le tableau de bord n'écoute que sur l'ordinateur lui-même (`127.0.0.1`). C'est voulu : **il ne s'ouvre jamais au réseau en clair.** La commande refuse d'écouter ailleurs sans `--allow-remote`, et refuse `--allow-remote` sans chiffrement (HTTPS) :

| Situation | Ce que fait la commande |
|---|---|
| `uqai dashboard --host 0.0.0.0` | refus : « sans --allow-remote » |
| `uqai dashboard --host 0.0.0.0 --allow-remote` | refus : « accès distant refusé en clair » |
| avec `--ssl-certfile` **et** `--ssl-keyfile` | accepté (HTTPS direct) |
| avec `--trust-proxy` (un proxy HTTPS de confiance est devant) | accepté |

Trois façons raisonnables d'atteindre la page depuis un téléphone. **Aucune n'a pu être essayée dans l'environnement de développement** (pas de téléphone, pas de réseau privé) : les garde-fous ci-dessus sont testés, pas les configurations réseau elles-mêmes.

**A. Réseau privé Tailscale (le plus simple, recommandé).** Installez Tailscale sur l'ordinateur du robot et sur le téléphone, puis :

```bash
tailscale serve --bg 8788
```

```bash
uqai dashboard --trust-proxy --allowed-host NOM-DE-VOTRE-MACHINE.VOTRE-TAILNET.ts.net
```

La page est alors accessible en HTTPS, uniquement depuis vos appareils Tailscale.

**B. Serveur loué (VPS) avec un reverse proxy HTTPS** (Caddy, nginx…). Le proxy gère le certificat ; le tableau de bord reste sur `127.0.0.1` avec `--trust-proxy --allowed-host votre.domaine`. Ajoutez une protection supplémentaire au proxy (liste d'adresses IP autorisées, ou accès via VPN) : une page publique avec seulement un jeton est un risque inutile.

**C. Tunnel SSH (ordinateur uniquement).** `ssh -L 8788:127.0.0.1:8788 utilisateur@serveur`, puis <http://127.0.0.1:8788> sur votre ordinateur. Peu pratique sur téléphone.

### Installer comme une application (PWA)

Ouvrez la page dans le navigateur du téléphone, puis : **Android/Chrome** menu ⋮ → « Ajouter à l'écran d'accueil » ; **iPhone/Safari** bouton Partager → « Sur l'écran d'accueil ». L'application s'ouvre ensuite en plein écran, avec son icône.

L'application **ne garde aucune donnée de trading hors connexion** : sans réseau elle affiche « Connexion indisponible », jamais d'anciens chiffres présentés comme actuels. (Vérifié dans Chromium ; l'installation sur un vrai iPhone ou Android n'a pas été testée.)

---

## 3. Les sept pages

Sur ordinateur : menu à gauche. Sur téléphone : barre en bas (Vue, Graphique, Décisions, Positions) et un bouton « Plus » (Marchés, Risque, Journal, Réglages, Déconnexion).

| Page | Ce que vous y voyez | D'où ça vient |
|---|---|---|
| **Vue générale** | État du robot (actif, arrêté, en erreur, en attente, arrêt d'urgence), environnement (PaperExchange ou Kraken CLI Paper), capital de départ, valeur actuelle, profit/perte en € et %, positions ouvertes, transactions, taux de réussite, drawdown actuel et maximal, dernière activité, courbe du capital, et le cadre **« Ce que fait le robot actuellement »** | état publié par le robot, table des transactions |
| **Marchés analysés** | Chaque crypto : nom, prix, évolution, dernière analyse, signal oui/non, statut (Surveillé, Opportunité détectée, Ignoré, Exclu) et **la raison de l'exclusion** ; recherche et filtres | vue publiée par le robot + dernières bougies stockées |
| **Graphique annoté** | Bougies de 15 min ou 1 h d'un marché, moyennes mobiles 20/50, **les zones que l'analyse détient réellement** (order blocks, fair value gaps, offre/demande), les **entrées et sorties** du robot avec leur résultat en R, les **stops et objectifs** (positions ouvertes et trades clôturés, quand ils ont été enregistrés) et les **idées refusées** avec ce qu'elles auraient donné après frais. Lecture seule ; le robot ne lit jamais ce graphique. | `candles:*`, `overlays:*` (publiés par le robot), tables `trades`, `signals`, `shadow_outcomes` |
| **Intelligence et décisions** | Les dernières décisions (y compris « Aucune transaction ») : indicateurs examinés, conditions remplies, conditions non remplies, niveau de risque, décision finale, explication en français | table des décisions du robot |
| **Positions et transactions** | Positions ouvertes (entrée, prix actuel, quantité, montant engagé, frais, résultat, durée, stop, statut) ; historique des positions clôturées et des exécutions, filtrable par actif et période | positions publiées, tables des transactions et exécutions |
| **Gestion du risque** | Jauges (exposition, risque ouvert, perte du jour et de la semaine, drawdown, positions simultanées), risque par position, qualité et fraîcheur des données, état de surveillance des stops, **raisons des refus**, alertes et événements de sécurité | état du risque, événements de risque |
| **Journal du robot** | Frise chronologique : démarrages, arrêts, entrées/sorties simulées, stops, rejets, problèmes de connexion, alertes. **Vue simple** par défaut ; case « Détails techniques » pour le détail brut ; recherche et filtres | journal d'audit, alertes, événements de risque, transactions |
| **Paramètres et connexions** | Mode, venue, capital simulé, stratégies, état des connexions, dernière synchronisation, version, dernier démarrage, les 4 modes adaptatifs (Prudent, Normal, Forte opportunité, Défensif) | configuration lue + état publié |

**Aucun réglage ne se modifie depuis ces pages.** Le robot change de mode adaptatif tout seul, selon des critères mesurables, et chaque changement est enregistré (visible dans le journal). Pour modifier un paramètre, on édite le fichier de configuration et on redémarre le robot : le démarrage est journalisé.

---

## 4. Données en direct, anciennes, indisponibles

En haut de chaque page, une pastille dit toujours la vérité sur ce que vous regardez :

| Pastille | Signification |
|---|---|
| 🟢 **En direct · reçu il y a 2 s** | le robot a donné signe de vie récemment |
| 🟠 **Données anciennes · arrêté depuis 7 jours** | le robot est arrêté ; les chiffres sont ceux de son dernier cycle, la page est **grisée** et un bandeau l'explique |
| 🔴 **Connexion indisponible** | le navigateur n'arrive plus à joindre le tableau de bord ; les dernières valeurs reçues restent affichées mais le bandeau précise qu'elles sont anciennes |
| 🔴 **Base du robot indisponible** | le fichier de données est introuvable ou illisible ; **aucun chiffre n'est affiché** |

Règle utilisée : le robot est « vivant » si son dernier signe de vie a moins de `max(3 × durée d'un cycle, 180 s)`. Une valeur n'est jamais présentée comme actuelle si cette règle n'est pas respectée.

---

## 5. D'où viennent les explications en français

Les explications de la page « Décisions » et le cadre « Ce que fait le robot actuellement » sont **construits à partir des traces réelles** : la décision enregistrée, les raisons de refus enregistrées, le régime et les indicateurs enregistrés au moment de la décision. Rien n'est écrit après coup.

- Les messages de refus du moteur (en anglais technique) sont **traduits par une table de règles**. Si un message n'est pas dans la table, il est affiché **tel quel**, avec la mention « texte technique d'origine » : il n'est jamais deviné ni embelli.
- La trace d'une décision **ne contient pas le détail des conditions propres à chaque stratégie**. Chaque carte de décision le dit : « le détail des conditions propres à chaque stratégie n'est pas enregistré dans la trace d'une décision ». Les « conditions remplies / non remplies » listées sont donc celles que le moteur a réellement consignées, pas une reconstruction.
- Le détail brut (texte d'origine, identifiants) est consultable sous « Détails techniques ».

---

## 6. Sécurité

**Ce qui est garanti (et vérifié par des tests automatiques) :**

| Garantie | Comment |
|---|---|
| Lecture seule | seules des routes `GET` existent, plus la connexion et la déconnexion ; la base du robot est ouverte en `mode=ro` + `query_only` à chaque requête ; les tests comparent le contenu de la base avant/après et vérifient qu'une écriture est refusée |
| Aucun ordre possible | le code du tableau de bord n'importe **ni le moteur d'exécution, ni les connecteurs d'exchange, ni le risque, ni le coffre de clés, ni aucun module réseau** (contrôle automatique des imports) |
| Aucun bouton de trading | aucun bouton d'achat, de vente, de retrait, d'arrêt d'urgence, de démarrage ou d'activation du réel (contrôle automatique du code et du rendu en navigateur) |
| Authentification obligatoire | toutes les pages de données exigent une session ; jeton comparé en temps constant ; 5 échecs en 1 minute verrouillent la connexion (même avec le bon jeton) |
| Session | cookie signé, `HttpOnly`, `SameSite=Strict`, `Secure` en HTTPS, durée 12 h ; **un redémarrage du tableau de bord déconnecte tout le monde** |
| Pas de secret dans le navigateur | ni jeton, ni empreinte, ni contenu du coffre, ni clé dans aucune réponse ni aucun fichier statique (testé, y compris une tentative de lecture de `secrets.enc` par l'URL) |
| Protection du navigateur | politique de sécurité (CSP) stricte : pas de script ni de style en ligne ; `X-Frame-Options: DENY` ; aucune réponse de données n'est mise en cache ; l'en-tête `Host` est filtré |
| Texte hostile neutralisé | une alerte ou un nom d'actif contenant du code (`<img onerror=…>`) s'affiche comme du texte, rien ne s'exécute (testé dans Chromium) |
| Traçabilité | connexions réussies/échouées/verrouillées et lectures sensibles (journal, risque, réglages) dans `dashboard_access.log` (jamais le jeton ; 5 Mo puis rotation) |
| Séparation du réel | le tableau de bord ne se connecte à aucun exchange ; l'isolation Paper/Live du robot est inchangée |

**À vous de faire :**
- Gardez le jeton secret. Régénérez-le avec `uqai token` s'il a pu fuiter : l'ancien est révoqué immédiatement, y compris pour `uqai serve`. Les sessions déjà ouvertes dans le tableau de bord restent valides jusqu'à leur expiration (12 h) ou jusqu'à son redémarrage : **redémarrez-le** après avoir changé le jeton.
- N'exposez la page qu'en HTTPS et de préférence par un réseau privé (§2).
- Le fichier d'unité systemd rend le coffre de clés **inaccessible** à ce processus (`InaccessiblePaths`), en plus de ne pas l'importer.

**Limites de la sécurité (honnêtement) :**
- Un seul jeton partagé, pas de comptes multiples ni d'authentification à deux facteurs : c'est un outil strictement personnel.
- La protection contre les essais répétés est **par adresse IP** et en mémoire ; derrière un reverse proxy, toutes les connexions peuvent apparaître avec la même adresse (le verrou devient alors global : prudent, mais gênant si vous vous trompez 5 fois).
- La base SQLite en mode WAL demande que le **dossier** de données soit inscriptible par le processus (fichier `-shm`), même en lecture seule : c'est une contrainte de SQLite, pas un droit d'écriture sur les données.

---

## 7. Déploiement sur un serveur Linux

```bash
sudo cp deploy/systemd/uqai-dashboard.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now uqai-dashboard
```

Éditez d'abord la ligne `ExecStart` pour ajouter `--trust-proxy --allowed-host …` si vous passez par Tailscale ou un proxy. Statut et journaux : `systemctl status uqai-dashboard`, `journalctl -u uqai-dashboard`.

---

## 8. Notifications (Telegram)

Une page **Notifications** du tableau de bord permet d'activer ou désactiver chaque catégorie, d'envoyer un
test, de voir l'historique et l'état de la connexion Telegram. L'envoi lui-même est fait par un **processus
séparé**, `uqai notify run`, jamais par le tableau de bord. Tout est décrit dans
[NOTIFICATIONS](NOTIFICATIONS.md), y compris le guide pas à pas pour créer votre bot avec BotFather.

**Exception d'écriture, la seule** : le tableau de bord peut écrire dans `notify.db` (préférences et demandes
de test), et nulle part ailleurs. La base de trading reste en lecture seule ; un autorisateur SQLite refuse
toute autre écriture, et les routes d'écriture exigent session, en-tête `X-UQAI-Action`, origine identique et
limitation de débit. Le tableau de bord n'a aucun accès au jeton Telegram.

**Non vérifié** : l'envoi vers un vrai Telegram (testé uniquement contre un faux serveur). Les notifications
push web et Healthchecks.io ne sont pas mises en place.

---

## 9. Ce qui est terminé, et ce qui ne l'est pas

**Terminé et vérifié**
- Les 7 pages, bureau et téléphone, thème sombre, en français ; navigation latérale (bureau) et barre du bas (téléphone) ; application installable (manifeste, icônes, service worker).
- Connexion aux vraies données du robot (lecture seule), états direct / ancien / indisponible, bandeau « STOP ÉMULÉ » pour Kraken CLI Paper, « STOP SIMULÉ » pour PaperExchange.
- Explications construites sur les traces ; filtres et recherche ; vue simple + détails techniques.
- Authentification, session, verrouillage, journal d'accès, en-têtes de sécurité, commande `uqai dashboard` avec garde-fous, unité systemd.
- 69 tests automatiques dédiés (dont 3 dans un vrai Chromium) : voir `docs/TEST-REPORT.md`.

**Vérifié autrement**
- Rendu visuel contrôlé sur captures d'écran Chromium à 390 px et 1280 px, sur une copie d'une vraie base du robot (arrêté depuis plusieurs jours) et sur des bases **synthétiques au format réel** (positions, trades, stops émulés) ; ces dernières n'ont servi qu'à contrôler l'affichage.
- **Branché sur un vrai robot en paper trading qui tournait** (données publiques Kraken, portefeuille fictif de 300 €, quelques minutes) : état « En direct / Actif », 24 marchés réels avec prix, variations et raisons d'exclusion, décisions réelles expliquées, parcours des 7 pages à 390 px et 1280 px sans erreur ni débordement. Ce contrôle a révélé une phrase incohérente (« surveille 8 marchés, dont 21… »), corrigée et couverte par un test.

**Non vérifié**
- Ouverture sur un vrai téléphone, installation sur iPhone/Android, Safari. Seule l'émulation Chromium d'un écran de 390 px a été testée.
- Les accès distants (Tailscale, reverse proxy, TLS direct) : seuls les garde-fous de la commande sont testés.
- L'affichage sur une longue durée, et avec un robot qui trade réellement (aucun trade réel n'existe dans les données disponibles ; les pages Positions/Historique n'ont été vues que sur données synthétiques).

**Limites connues**
- Le **type de stop** (réel, simulé, émulé) n'est pas enregistré sur les positions déjà clôturées : l'historique l'écrit (« non enregistré dans l'historique ») au lieu de le deviner. Seules les positions ouvertes ont leur stop qualifié.
- Les épisodes passés de données périmées ou de coupure ne sont dans le journal que s'ils ont déclenché une alerte ou un événement de risque.
- La liste des marchés « exclus » est un **échantillon** publié par le robot, pas l'inventaire complet.
- La courbe du capital couvre les 4 000 derniers points publiés ; le drawdown maximal affiché est calculé sur cette période. Le capital de départ vient de la configuration.
- Sur une base créée avant l'ajout de l'information « venue », l'environnement est **déduit** (PaperExchange) et la page le précise.
- Pas de comptes multiples. Le seul réglage modifiable depuis l'interface est celui des catégories de notifications (§8) ; aucun réglage du robot.

---

## 10. Dépannage

| Symptôme | Cause probable |
|---|---|
| « Aucun jeton n'est configuré » à la connexion | lancez `uqai token` |
| « Trop d'essais » | attendez une minute |
| Bandeau « base du robot indisponible » | le robot n'a jamais tourné, ou `runtime.data_dir` diffère entre le robot et le tableau de bord (même fichier de configuration ?) |
| « Données anciennes » alors que le robot tourne | l'horloge de la machine est décalée, ou le robot est bloqué : `uqai status` |
| Page blanche / 400 | le nom d'hôte utilisé n'est pas autorisé : ajoutez `--allowed-host` |
| Déconnecté sans raison | le tableau de bord a été redémarré (les sessions ne survivent pas) |
