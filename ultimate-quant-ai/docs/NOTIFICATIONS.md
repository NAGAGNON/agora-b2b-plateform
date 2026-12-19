# Notifications Telegram

Le robot peut vous prévenir sur votre téléphone quand quelque chose d'important se passe, même si le
tableau de bord est fermé. Tout est **simulation** : aucune notification ne parle d'argent réel, et le
message dit toujours dans quel environnement le robot tourne.

> **État honnête** : toute la logique est testée contre un **faux serveur Telegram** (erreurs réseau,
> limites de débit, doublons, redémarrages). **Vérifié en réel (18/12/2026, capture d'écran
> de l'utilisateur)** : l'appairage (`uqai notify setup`), le message de confirmation, et le **message de test
> demandé depuis le tableau de bord** puis envoyé par `uqai notify run` sont arrivés sur un vrai téléphone.
> **Pas encore vérifié en réel** : les notifications d'événements de trading (position, stop), l'arrêt du
> robot, le bilan quotidien, les erreurs réseau réelles et le comportement sur plusieurs jours.

---

## 1. Créer votre bot Telegram et recevoir la première notification

Comptez 5 minutes. Il vous faut l'application Telegram sur votre téléphone et le robot installé
(`docs/01-INSTALLATION.md`).

1. **Créez le bot.** Dans Telegram, cherchez **@BotFather** (compte vérifié, coche bleue), envoyez
   `/newbot`, choisissez un nom puis un identifiant finissant par `bot`. BotFather répond avec un
   **jeton** de la forme `123456789:AA…`. Ce jeton donne le contrôle du bot : ne le publiez nulle part.
2. **Ouvrez une conversation privée avec votre bot** (lien donné par BotFather) et touchez **Démarrer**.
3. **Lancez l'assistant** sur la machine du robot, dans le dossier `ultimate-quant-ai` :

   ```bash
   uqai notify setup
   ```

   - Collez le jeton quand il est demandé (la saisie est **masquée**, rien ne s'affiche).
   - L'assistant vérifie le jeton auprès de Telegram, puis affiche un **code** du type `UQAI-XXXXXXXX`.
4. **Envoyez ce code à votre bot** (dans la conversation privée, tel quel). Seul l'auteur de ce code est
   enregistré comme destinataire autorisé ; un message d'une autre personne, d'un groupe, ou avec un
   mauvais code est ignoré. L'assistant attend 3 minutes.
5. **L'assistant envoie un message de confirmation.** Regardez votre téléphone : **c'est vous qui
   vérifiez qu'il est arrivé.** L'assistant ne peut pas le savoir à votre place.
6. **Lancez le processus de notification** (en plus du robot, il est séparé) :

   ```bash
   uqai notify run
   ```

   Sur un serveur Linux, utilisez plutôt l'unité fournie `deploy/systemd/uqai-notify.service`.
7. **Testez** : `uqai notify test` (ou le bouton « Envoyer un test » de la page *Notifications* du
   tableau de bord). Un message « test » doit arriver sur le téléphone.

Vérifier l'état à tout moment : `uqai notify status`.

**Où sont les secrets ?** Le jeton est dans `var/telegram.token` (permissions `0600`, lisible seulement
par vous). L'identifiant de votre conversation est dans `var/telegram.json`. Ni l'un ni l'autre ne sont
dans Git, dans la base de notifications, dans les journaux, ni lisibles par le tableau de bord. L'unité
systemd du tableau de bord leur interdit même l'accès (`InaccessiblePaths`). Le jeton peut aussi être
fourni par la variable `UQAI_TELEGRAM_TOKEN`.

**Si votre jeton fuite** : dans BotFather, `/revoke` puis relancez `uqai notify setup`.

---

## 2. Ce qui est notifié

| Catégorie | Quand | Origine | Fiabilité |
|---|---|---|---|
| Position ouverte | une entrée est exécutée | table `fills` (exécution confirmée) | **confirmé** |
| Position clôturée | un trade est clôturé | table `trades` | **confirmé** |
| Stop déclenché | clôture dont le motif est un stop ou une sécurité | table `trades` | **confirmé** |
| Ordre rejeté | ordre au statut REJECTED | table `orders` | **confirmé** |
| Erreur critique | alerte critique ou HALT du Risk Engine | `runtime.alerts`, `risk_events` | **confirmé** |
| Échec de surveillance | le moniteur de stops émulés a échoué (venue Kraken CLI) | `runtime.alerts` | **confirmé** |
| Stop émulé aveugle | le moniteur ne voit plus le prix d'un symbole protégé | état publié par la venue | **confirmé** |
| Connexion perdue | N erreurs consécutives de connexion | `health.consecutive_errors` | **confirmé** |
| Arrêt du robot | le battement de cœur (`heartbeat`) est trop ancien | `runtime.heartbeat` | **DÉDUIT** |
| Données périmées | un marché reste `data_ok = False` plus de 180 s | `runtime.view` | **DÉDUIT** |
| Bilan quotidien | une fois par jour après 21 h (Europe/Paris) | agrégats du jour | calculé |

**Confirmé** = une ligne existe dans la base du robot. **DÉDUIT** = conclusion tirée d'une absence ou d'un
retard (par exemple « pas de battement de cœur depuis X s »). Le message le dit explicitement et la page
Notifications affiche un badge « confirmé » ou « déduit ». Un événement déduit peut se tromper (par
exemple si la base est momentanément illisible) ; un événement confirmé ne dépend d'aucune supposition.

Règles de rédaction : chaque message dit « SIMULATION — PaperExchange » ou « SIMULATION — Kraken CLI
paper (stops ÉMULÉS) ». Si l'environnement est inconnu (robot arrêté, état indisponible), le message écrit
« inconnu » et **ne prétend jamais** que c'est une simulation. Le bilan quotidien rappelle que les
résultats sont simulés et signale un robot arrêté au lieu d'inventer des chiffres.

---

## 3. Comment c'est construit

```
robot (inchangé) ──écrit──▶ base de trading (SQLite)
                                  │ lecture seule (mode=ro + query_only)
                                  ▼
                        uqai notify run  ── Collector ──▶ notify.db (outbox, curseurs, préférences)
                                  │                              ▲   ▲
                                  ▼                              │   │ préférences + demande de test
                              Telegram                  tableau de bord (seule exception d'écriture)
```

- **Aucune modification du moteur, du Risk Engine, du coffre de clés ou de la stratégie figée.** Le
  processus `notify` est séparé : si il tombe, le robot continue ; si le tableau de bord tombe, rien ne
  change.
- **Lecture seule du trading** : la base de trading est ouverte en `mode=ro` avec `PRAGMA query_only`.
  Un test vérifie qu'elle n'est jamais modifiée.
- **Curseurs et déduplication** : chaque événement a une clé unique (`position_opened:<ordre>`,
  `trade_closed:<id>`, `daily:<date>`…). L'événement et l'avancement du curseur sont écrits dans **une
  seule transaction** : un redémarrage ne perd rien et ne renvoie rien. Au **premier démarrage**, les
  curseurs partent de la fin de l'historique existant : vous ne recevez **pas** des mois d'anciens
  événements.
- **Épisodes** (arrêt, données périmées, connexion, stop aveugle) : une notification à l'ouverture de
  l'épisode, une à la fin, jamais une par cycle.
- **Mécanisme indépendant pour l'arrêt** : le robot ne s'envoie pas son propre message d'arrêt. C'est le
  processus `notify` qui constate que le battement de cœur est périmé. Si le robot a été arrêté
  proprement (ligne d'audit `stop`), le message dit « arrêt demandé » au lieu de « arrêt inattendu ».

### File d'attente et renvois

- Statuts : `pending`, `sending`, `sent`, `dead`, `uncertain`, `expired`, `suppressed`.
- Renvois après 30 s, 2 min, 10 min, puis 1 h (plusieurs fois). Une limite de débit Telegram (429) est
  respectée (`retry_after`). Une erreur permanente (jeton refusé, bot bloqué) **met la file en pause**
  5 minutes sans consommer les essais, et s'affiche en rouge.
- Les critiques passent avant les autres.
- Péremption : un message non critique de plus de 6 h est abandonné (statut `expired`, visible), un
  critique après 24 h. Une notification périmée ne reparaît pas par surprise.
- **Envoi ambigu** (délai dépassé après l'envoi : Telegram a peut-être reçu le message) : un message non
  critique passe en `uncertain` et **n'est pas renvoyé** (risque de doublon) ; un message critique est
  renvoyé en le signalant. Un plantage entre « Telegram a accepté » et « c'est noté en base » peut
  produire un doublon rare : le « exactement une fois » est impossible, le cas est marqué plutôt que caché.
- Toutes les notifications non envoyées sont **signalées** dans la page Notifications (problèmes des 7
  derniers jours).

### Sécurité

- Seul `uqai notify run` (et `setup`/`test`) lit le jeton et parle à Telegram. Un test d'architecture
  interdit au tableau de bord d'importer le canal Telegram ou d'accéder aux fichiers du jeton.
- **Seul le destinataire enregistré** reçoit des messages ; aucun autre identifiant n'est jamais utilisé.
- `scrub()` masque jetons Telegram, URL `/bot…/`, clés ou secrets, longues chaînes hexadécimales ou
  base64 dans les messages, l'historique, les erreurs et les journaux. Les journaux `httpx` (qui
  imprimeraient l'URL contenant le jeton) sont forcés au niveau WARNING.
- Les messages sont construits à partir de champs d'une liste blanche, jamais de texte brut venant des
  marchés ou de l'exchange.
- Une seule instance du processus à la fois (verrou de fichier).

### L'exception d'écriture du tableau de bord

Le tableau de bord reste **en lecture seule sur la base de trading**. Son unique droit d'écriture est
dans `notify.db`, et même là il est borné par un *autorisateur SQLite* : il peut seulement mettre à jour
les préférences (`prefs`) et ajouter une demande de test (`test_requests`). Toute autre écriture
(outbox, curseurs, état, DDL, `ATTACH`, `PRAGMA`) est refusée par la base elle-même. Les deux routes
d'écriture (`POST /api/d/notifications/prefs` et `/test`) exigent : session valide, en-tête
`X-UQAI-Action`, `Origin` identique à `Host`, corps JSON, catégorie connue, et sont limitées (30
écritures par minute ; test : une demande en attente, 1 par minute, 5 par heure). Le tableau de bord ne
crée jamais `notify.db` et n'envoie rien : c'est le processus `notify` qui envoie.

---

## 4. Page « Notifications » du tableau de bord

État du canal Telegram (destinataire masqué `•••1234`), état du processus `notify` (vivant ou non, dernière
erreur), interrupteur par catégorie (désactiver une catégorie critique demande une confirmation),
bouton d'envoi de test, historique des 100 dernières notifications avec leurs statuts, et la liste des
problèmes d'envoi. Désactiver une catégorie *supprime* ses futures notifications (statut `suppressed`,
visible dans l'historique) ; cela ne touche pas au robot.

---

## 5. Réglages (`[notify]` dans la configuration)

| Réglage | Défaut | Rôle |
|---|---|---|
| `poll_s` | 15 | période d'interrogation de la base |
| `report_hour` / `timezone` | 21 / Europe/Paris | heure du bilan quotidien |
| `down_after_s` | 0 (auto : max(3 × cycle, 180)) | âge du battement de cœur qui déclare le robot arrêté |
| `stale_data_after_s` | 180 | durée de données périmées avant alerte |
| `connection_errors` | 3 | erreurs de connexion consécutives avant alerte |
| `retry_schedule_s` | 30, 120, 600, 3600… | délais de renvoi |
| `max_age_h` / `critical_max_age_h` | 6 / 24 | péremption |
| `min_interval_s` / `max_per_tick` | 1,1 / 8 | débit d'envoi |

Aucun secret n'a de place dans cette section (un test le vérifie).

---

## 6. Limites connues

- **Envoi réel non vérifié** (voir en tête de document) : tout est testé contre un faux Telegram.
- **Si toute la machine s'éteint** (panne de courant, serveur arrêté), le processus `notify` s'arrête avec
  elle et **personne ne peut vous prévenir**. Seul un service externe (par exemple un « dead-man ping »
  Healthchecks.io) le pourrait. **Non mis en place**, à votre demande.
- **Notifications push web** : non implémentées (il faudrait `pywebpush`, des clés VAPID et du HTTPS).
  L'interface `Channel` (`src/uqai/notify/channel.py`) permet d'en ajouter un sans toucher au reste.
- **« Arrêt » et « données périmées » sont des déductions**, pas des faits lus dans une table.
- **La cause d'une donnée périmée** n'est pas publiée par le robot : la notification dit *quel marché* et
  *depuis combien de temps*, pas pourquoi.
- **Échec de surveillance d'un stop** : seule la venue Kraken CLI paper publie ce signal ; PaperExchange
  n'en publie pas.
- **Historique antérieur** au premier démarrage du processus `notify` : volontairement non rejoué.
- **Pas de réponse aux messages** : le bot n'écoute que le code d'appairage ; il n'accepte aucune commande
  (pas de « stop » ni de « acheter » par Telegram).
- Les notifications ne remplacent pas la surveillance : un message peut arriver en retard ou, très
  rarement, en double.

---

## 7. Dépannage

| Symptôme | Cause probable | Action |
|---|---|---|
| `Telegram : non configuré` | `setup` jamais fait | `uqai notify setup` |
| Aucun message reçu | processus `notify` non lancé | `uqai notify run` (ou l'unité systemd) |
| Page Notifications : « processus arrêté » | idem, ou verrou d'une autre instance | `uqai notify status` |
| Statut rouge « jeton refusé » | jeton révoqué ou erroné | refaire `uqai notify setup` |
| Pas de réponse au code | conversation non démarrée, ou code envoyé depuis un groupe | écrire en privé au bot, relancer `setup` |
| Message en `uncertain` | délai dépassé pendant l'envoi | vérifiez sur le téléphone : il est peut-être arrivé |
