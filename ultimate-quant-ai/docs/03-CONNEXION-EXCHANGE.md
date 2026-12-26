# 3. Connecter votre compte (Kraken)

> **Rien n'est nécessaire pour le paper trading** : il utilise les données publiques de Kraken et un portefeuille fictif. Cette page ne sert que si vous voulez un jour le **trading réel au comptant (spot)**.
>
> **Statut honnête** : la connexion privée à Kraken (soldes, ordres, annulations, réconciliation) est implémentée et testée **contre un faux Kraken** (`tests/test_kraken.py`, 19 tests de contrat). Elle n'a **jamais été exécutée contre un vrai compte**. Votre premier essai réel doit donc se faire avec une somme que vous acceptez de voir mal tourner (voir [04](04-LANCEMENT.md)).

## Pourquoi seulement Kraken pour trader ?

| Exchange | Données de marché | Trader |
|---|---|---|
| **Kraken** | ✅ REST public (bougies, prix, carnet, transactions) | ✅ spot, REST privé implémenté |
| Coinbase (Exchange public) | ✅ (historique profond) | ❌ **NOT IMPLEMENTED** |
| Bitvavo (v2 public) | ✅ (historique profond, utilisé pour les backtests) | ❌ **NOT IMPLEMENTED** |

Coinbase Advanced et Bitvavo ne sont donc **pas** des connecteurs de trading dans cette version : ils fournissent seulement des bougies historiques. Voir [EXCHANGES](EXCHANGES.md).

## Avant de créer une clé : vérifiez que vous en avez le droit

- Votre pays et votre compte doivent être autorisés à trader chez Kraken. **Le bot ne contourne aucune restriction** et ne vérifie pas pour vous votre situation réglementaire ou fiscale : c'est à vous de le faire.
- Les **dérivés** (futures, perpétuels, marge) ne sont **pas** pris en charge en réel (BLOCKED). Ne créez pas de clé « futures ».

## 1. Créer la clé API chez Kraken

Sur le site de Kraken : *Compte → Sécurité → Clés API → Créer une clé*. Les libellés peuvent évoluer ; l'idée reste la même.

| Permission | Cochez ? | Pourquoi |
|---|---|---|
| Query Funds | ✅ | lire les soldes |
| Query Open Orders & Trades | ✅ | réconciliation |
| Query Closed Orders & Trades | ✅ | retrouver un ordre après un timeout |
| Create & Modify Orders | ✅ | passer les ordres |
| Cancel & Close Orders | ✅ | annuler ses propres ordres |
| **Withdraw Funds** | ❌ **JAMAIS** | un voleur ou un bug pourrait vider le compte |
| **Deposit Funds**, transferts, autres | ❌ | inutiles |

Et si Kraken le propose : **restriction par adresse IP** (l'IP fixe de votre serveur/box) et **date d'expiration**.

Le bot **refuse** de passer en réel s'il peut atteindre un point d'accès de retrait avec cette clé, ou s'il ne peut pas le déterminer (`live_safe` faux).

## 2. La ranger dans le coffre chiffré

Les clés ne sont jamais écrites dans un fichier de configuration, jamais dans Git, jamais dans l'interface web, jamais dans les journaux (un filtre masque toute valeur enregistrée).

```bash
uqai keys init          # crée le coffre (passphrase ≥ 10 caractères, demandée deux fois, cachée)
uqai keys set-kraken    # saisie cachée de la clé puis du secret
uqai keys list          # noms seulement, jamais les valeurs
```

Le coffre `var/secrets.enc` est chiffré (clé dérivée de la passphrase par scrypt, chiffrement authentifié Fernet). **Sans la passphrase, il est inutilisable — et elle n'est pas récupérable** : notez-la dans un gestionnaire de mots de passe. Il n'existe volontairement aucune option pour passer la passphrase ou la clé en argument de commande.

## 3. Vérifier ce que la clé peut réellement faire

```bash
uqai check --private
```

Le bot, sans placer aucun ordre :
1. lit vos soldes (lecture OK ?) ;
2. fait valider par Kraken (`validate=true`, rien n'est envoyé au carnet) un ordre volontairement non exécutable pour prouver le droit de création d'ordres ;
3. tente un point d'accès réservé au retrait : s'il répond, la clé est **dangereuse** et le message vous demande d'en créer une autre ;
4. conclut : « clé utilisable en réel : OUI / NON ».

⚠️ Il ne peut pas prouver le droit d'**annulation** sans annuler quelque chose : vérifiez la case ci-dessus et faites le test à petite somme.

## 4. Les trois barrières avant un ordre réel

Détail dans [04](04-LANCEMENT.md) et [05](05-SECURITE.md). En résumé : (a) `live.spot_enabled = true` dans votre configuration, (b) une clé qui passe `check --private`, (c) votre **phrase d'autorisation tapée** (`uqai live request` puis `uqai live confirm "…"`), valable 5 minutes, usage unique, expirant après 72 h. Une quatrième barrière : le bot doit être **démarré** en `--mode live-spot` (un bot lancé en paper ne peut pas être « basculé » en réel).

## Révoquer / remplacer une clé

- Compromission, doute, ou simple remplacement : **révoquez la clé sur le site de Kraken d'abord**, puis `uqai keys set-kraken` avec la nouvelle.
- `uqai live revoke` retire votre autorisation de trading réel sans toucher à la clé.
- Le bot ne peut pas révoquer une clé chez l'exchange : c'est volontaire (il ne détient aucun droit de gestion de compte).
