#!/usr/bin/env bash
# Consistent backup of the bot state. Safe to run while the bot is running (SQLite online backup).
# Usage: scripts/backup.sh [destination-directory]      (cron example:  17 3 * * *  /opt/uqai/scripts/backup.sh /srv/backups/uqai)
set -euo pipefail
DEST="${1:-./var/backups}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
mkdir -p "$DEST"
uqai backup --dest "$DEST/uqai-$STAMP.db"
# the encrypted vault and the configuration are small and worth keeping next to the database (the vault is useless without its passphrase)
DATA_DIR="${UQAI_DATA_DIR:-./var}"
[ -f "$DATA_DIR/secrets.enc" ] && cp -p "$DATA_DIR/secrets.enc" "$DEST/secrets-$STAMP.enc"
[ -f config/uqai.toml ] && cp -p config/uqai.toml "$DEST/uqai-$STAMP.toml"
# keep the 30 most recent of each kind
for pat in 'uqai-*.db' 'secrets-*.enc' 'uqai-*.toml'; do ls -1t "$DEST"/$pat 2>/dev/null | tail -n +31 | xargs -r rm -f --; done
echo "backup written to $DEST (stamp $STAMP)"
