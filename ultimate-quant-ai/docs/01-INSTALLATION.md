# 1. Installation

Trois façons, de la plus simple à la plus « serveur ». Les trois donnent le même bot.

## Prérequis

- Linux ou macOS (le verrou « un seul bot par dossier » utilise `flock`, POSIX). **Windows n'est pas testé** : utilisez WSL2.
- Python **3.11 ou plus** (développé et testé en 3.13).
- Accès Internet sortant (HTTPS) vers `api.kraken.com` ; pour les backtests profonds aussi `api.bitvavo.com`.
- Pour le réel uniquement : un compte Kraken vérifié (voir [03](03-CONNEXION-EXCHANGE.md)).

## A. Local (recommandé pour commencer)

```bash
cd ultimate-quant-ai
python3 -m venv .venv
. .venv/bin/activate
pip install -e ".[dev]"
```

Vérifier l'installation (≈ 4 minutes, **aucun réseau, aucun argent**) :

```bash
python -m pytest -o addopts="-m 'not network'" -q
```

Résultat attendu : `475 passed, 3 deselected`. Les 3 tests « network » interrogent seulement des API publiques en lecture :

```bash
python -m pytest tests/test_live_public.py -m network -q
```

Créer les fichiers de départ puis vérifier la connexion :

```bash
uqai init       # config/uqai.toml + config/events.json (calendrier d'exemple)
uqai check      # instruments Kraken, prix BTC/ETH/SOL/XRP/DOGE, frais, état du coffre
```

Le dossier de données (`var/` par défaut, réglage `[runtime] data_dir`) contient la base SQLite, le fichier d'arrêt d'urgence, le coffre chiffré et les sauvegardes. **Il ne doit jamais être versionné ni partagé** (déjà dans `.gitignore`).

## B. Docker

```bash
cd ultimate-quant-ai
docker compose -f docker/docker-compose.yml run --rm bot init     # écrit la config dans le volume
docker compose -f docker/docker-compose.yml run --rm api token    # jeton affiché UNE fois
docker compose -f docker/docker-compose.yml up -d                 # bot (paper) + interface sur 127.0.0.1:8787
```

Deux conteneurs, un volume partagé `uqai-data`. L'API n'a **aucune clé** d'exchange. Le port n'est publié que sur la boucle locale.

> **Non vérifié** : le `Dockerfile` et le `docker-compose.yml` ont été écrits et le fichier compose validé (`docker compose config`), mais **l'image n'a pas pu être construite** dans l'environnement de développement (pas de démon Docker). Si la construction échoue chez vous, c'est un bug à me signaler, pas une erreur de votre part.

## C. Serveur Linux (systemd)

```bash
sudo useradd --system --home /var/lib/uqai --create-home uqai
sudo python3 -m venv /opt/uqai/venv && sudo /opt/uqai/venv/bin/pip install /chemin/vers/ultimate-quant-ai
sudo -u uqai /opt/uqai/venv/bin/uqai --config /var/lib/uqai/config/uqai.toml init --dir /var/lib/uqai
# data_dir = "var" est relatif au WorkingDirectory du service (/var/lib/uqai) : rien à changer
sudo -u uqai UQAI_CONFIG=/var/lib/uqai/config/uqai.toml /opt/uqai/venv/bin/uqai token
sudo cp deploy/systemd/uqai-*.service /etc/systemd/system/ && sudo systemctl daemon-reload
sudo systemctl enable --now uqai-bot uqai-api
```

Les unités sont durcies (`NoNewPrivileges`, `ProtectSystem=strict`, écriture limitée à `/var/lib/uqai`, aucune capability). `systemctl stop uqai-bot` envoie SIGTERM = **arrêt propre** (état sauvegardé ; les stops de protection **restent chez l'exchange**).

## Mise à jour

1. Arrêtez le bot (`Ctrl+C`, `systemctl stop uqai-bot`, `docker compose stop bot`).
2. Sauvegardez : `uqai backup`.
3. `git pull && pip install -e .` (ou reconstruisez l'image).
4. Relancez les tests, puis le bot. Au démarrage il relit l'état **réel** de l'exchange avant toute décision.

## Désinstallation

Supprimez le dossier du projet et le dossier de données. Si vous avez créé une clé API chez l'exchange, **révoquez-la** depuis le site de l'exchange (le bot ne peut pas le faire pour vous).
