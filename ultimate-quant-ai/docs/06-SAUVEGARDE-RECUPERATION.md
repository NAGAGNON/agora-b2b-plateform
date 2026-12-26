# 6. Sauvegarde et récupération

## Ce qu'il faut sauvegarder

| Élément | Où | Contenu | Remplaçable ? |
|---|---|---|---|
| `var/uqai.db` | base SQLite (mode WAL) | journal de **toutes** les décisions, ordres, trades, registre des versions/champions, état du portefeuille paper, état des stratégies, audit | **Non** (c'est votre historique et votre preuve) |
| `var/secrets.enc` | coffre chiffré | clés API (chiffrées) | Non, mais on peut recréer une clé chez l'exchange |
| `config/uqai.toml`, `config/events.json` | configuration, calendrier | vos réglages | Oui si vous les avez notés |
| `var/models/` | modèles de qualité validés | (vide tant qu'aucun modèle n'a prouvé son utilité) | Oui (ré-entraînable) |
| `var/history.db` | bougies historiques téléchargées | cache de recherche | Oui (re-téléchargeable) |

**Ne copiez jamais `uqai.db` « à la main » pendant que le bot tourne** (le mode WAL a des fichiers annexes `-wal`/`-shm`). Utilisez la commande de sauvegarde, qui fait une copie cohérente à chaud.

## Sauvegardes

**Automatique** : tant que le bot tourne, il sauvegarde la base **toutes les 6 heures** dans `var/backups/` et garde les 28 dernières (une alerte est émise si la sauvegarde échoue).

**Manuelle** :
```bash
uqai backup                          # → var/backups/uqai-AAAAMMJJ-HHMMSS.db
uqai backup --dest /chemin/ma.db
scripts/backup.sh /srv/backups/uqai  # base + coffre + config, garde les 30 derniers de chaque
```

**Planifiée** (cron, tous les jours à 03:17) : `17 3 * * * cd /opt/uqai && UQAI_DATA_DIR=/var/lib/uqai/var scripts/backup.sh /srv/backups/uqai`

**Hors de la machine** : une sauvegarde qui est sur le même disque que le bot ne protège pas d'une panne de disque. Copiez régulièrement `/srv/backups/uqai` ailleurs (autre machine, stockage distant). Le coffre est chiffré, mais sa passphrase doit être conservée **séparément**.

Vérifier une sauvegarde : `sqlite3 ma.db "PRAGMA integrity_check;"` doit répondre `ok`.

## Restaurer

```bash
# 1. ARRÊTEZ le bot (la commande refuse si un bot tourne : verrou)
uqai restore var/backups/uqai-20260101-031700.db
# 2. relancez
uqai run --mode paper         # (ou live-spot, voir ci-dessous)
```

La commande : conserve la base actuelle sous `uqai.before-restore-<date>.db` (rien n'est détruit), remplace la base, et **révoque l'autorisation de trading réel** — une vieille sauvegarde pourrait en contenir une encore valide ; il faut la redonner à la main (`uqai live request` / `confirm`).

⚠️ L'arrêt d'urgence est un **fichier** (`var/KILL`), pas une ligne de base : une restauration ne le lève pas et ne le pose pas.

**Après toute restauration, le bot ne fait pas confiance à la base** : au démarrage il relit l'état réel chez l'exchange (soldes, ordres ouverts, historique récent) et le rapproche de son carnet. Si la base restaurée est plus ancienne que la réalité : les positions qu'il ne connaît pas sont **adoptées comme « non gérées »** (base de coût inconnue), les ordres qu'il croyait ouverts et qui ne le sont plus sont réglés par recherche d'historique. Tant que ce rapprochement ne conclut pas, **aucune nouvelle entrée n'est possible**.

## Scénarios de panne

| Situation | Ce qui se passe | Votre action |
|---|---|---|
| Coupure de courant / `kill -9` / crash | Les stops de protection sont **chez l'exchange**, donc actifs. Au redémarrage : relecture de l'état réel, réconciliation, puis reprise. | Relancer. Lire les alertes (`uqai status`). |
| Coupure réseau / exchange en maintenance | Données périmées → **aucune nouvelle entrée** sur les symboles concernés ; reconnexion automatique avec attente croissante (5 s → 5 min) ; alerte critique après 5 erreurs de suite. | Rien. Si ça dure, envisagez `uqai pause`. |
| Timeout au moment d'un ordre | Le bot **ne renvoie jamais** : l'ordre passe « inconnu », il le recherche chez l'exchange par son identifiant. S'il n'existe pas après un délai, il est déclaré perdu. | Rien. Consultez l'onglet *Trading* si une alerte apparaît. |
| Base corrompue | Le bot ne démarre pas / signale une erreur. | `uqai restore` d'une sauvegarde saine. À défaut, une base neuve : l'état réel est relu depuis l'exchange ; vous perdez le journal et l'apprentissage, pas l'argent. |
| Disque plein | Les écritures échouent, des erreurs de cycle apparaissent. | Libérez de la place (`var/history.db` et `var/backups/` sont supprimables). |
| Clé API compromise / perdue | — | Révoquez chez Kraken, `uqai keys set-kraken` avec une nouvelle clé. |
| Passphrase du coffre perdue | Coffre inutilisable. | `rm var/secrets.enc`, `uqai keys init`, nouvelle clé API chez Kraken. |
| Dérive d'horloge de la machine | Les âges de données deviennent faux → entrées bloquées par prudence. | Activer la synchronisation NTP du système. |

## Après un HALT de risque (drawdown ≥ 10 %, erreurs répétées)

Le HALT est un verrou que **seul un humain** lève (les limites de perte journalière/hebdomadaire, elles, se lèvent seules au jour/à la semaine suivants). Avant de le lever : regardez le compte chez l'exchange et comprenez la cause (onglet *Risque → événements*, onglet *Journal*).

```bash
uqai halt-reset --note "ce que j'ai vérifié" --rebase-peak     # tapez RESET pour confirmer
```

`--rebase-peak` fait repartir le « plus haut d'equity » de l'equity **actuelle** : sans lui, le drawdown mesuré reste au-dessus du seuil et le HALT se re-déclencherait au cycle suivant (comportement vérifié par un test). C'est un choix grave — vous acceptez de repartir d'un capital plus bas — d'où la note obligatoire, la confirmation et la trace dans `audit`. La commande est appliquée au prochain cycle du bot.

## Après un arrêt d'urgence

Le drapeau reste posé jusqu'à ce que **vous** le leviez : `uqai kill reset --note "ce que j'ai vérifié"` puis taper `RESET`. Avant de le lever, regardez l'onglet *Risque → événements*, l'état du compte chez l'exchange et la raison de l'arrêt. Le bot, lui, ne peut pas le lever.

## Limites connues de la récupération

- La politique d'arrêt d'urgence `flatten` (fermer les positions) **demande que la boucle du bot tourne** : si le processus est mort, les stops chez l'exchange restent la protection.
- Un ordre accepté par l'exchange **après** le délai au bout duquel le bot l'avait déclaré perdu apparaîtra comme une position « non gérée » (visible, protégée par rien d'autre que ce que vous y mettez).
- Les dépôts/retraits que vous faites à la main doivent être **déclarés**, sinon un retrait ressemble à une perte (il peut déclencher la limite de perte ou le HALT) et un dépôt à un gain :
  ```bash
  uqai cashflow 100  --note "virement depuis ma banque"     # dépôt
  uqai cashflow -50  --note "retrait vers ma banque"        # retrait
  ```
  La commande est appliquée par le bot à son prochain cycle (il doit tourner) et tracée dans `audit`. Interface web : **non disponible** (CLI uniquement).
