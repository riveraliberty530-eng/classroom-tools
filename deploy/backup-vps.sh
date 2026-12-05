#!/usr/bin/env bash
# Online SQLite backup. Never copy a live WAL database as a plain file.
set -euo pipefail
umask 077
ROOT=/opt/classkit-backup
DEST="$ROOT/$(date -u +%Y%m%dT%H%M%S)-$$"
install -d -m 700 "$ROOT" "$DEST"
python3 - "$DEST/stats.db" <<'PY'
import sqlite3
import sys
source = sqlite3.connect('file:/opt/classkit/server/data/stats.db?mode=ro', uri=True, timeout=30)
target = sqlite3.connect(sys.argv[1])
try:
    source.backup(target)
    result = target.execute('PRAGMA integrity_check').fetchone()[0]
    if result != 'ok':
        raise RuntimeError('Backup integrity check failed: ' + result)
finally:
    target.close()
    source.close()
PY
install -m 600 /opt/classkit/server/config.json "$DEST/config.json"
if [ -d /opt/classkit-secrets ]; then
  install -d -m 700 "$DEST/secrets"
  for secret in /opt/classkit-secrets/*.json; do
    [ -f "$secret" ] || continue
    install -m 600 "$secret" "$DEST/secrets/$(basename "$secret")"
  done
fi
runuser -u classkit-deploy -- git -C /opt/classkit rev-parse HEAD > "$DEST/commit.txt"
chmod 600 "$DEST/stats.db" "$DEST/commit.txt"
echo "Backup verified: $DEST"
