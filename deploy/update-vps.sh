#!/usr/bin/env bash
# Run ON THE VPS as the admin login user that owns the code in /opt/classkit and can use sudo
# (not as root, and not as the service user `classkit`, which only owns server/data and config.json).
# Backs up the data folder, pulls the tested version from git, restarts, and checks the site.
# Rollback: see the printed "previous commit" and run the rollback command shown at the end.
set -euo pipefail

APP=/opt/classkit
BRANCH=main
BACKUP_ROOT=/opt/classkit-backup
STAMP=$(date +%F-%H%M%S)
BK="$BACKUP_ROOT/$STAMP"

cd "$APP"

echo "== 1. Check there are no uncommitted changes on the server"
if [ -n "$(git status --porcelain)" ]; then
  echo "Server has local changes. Stop and check them first (git status)."; exit 1
fi

echo "== 2. Fetch and check the update can be applied (before stopping anything)"
git fetch origin "$BRANCH"
if ! git merge-base --is-ancestor HEAD "origin/$BRANCH"; then
  echo "origin/$BRANCH is not a fast-forward of the server's code. Nothing was changed. Ask Claude/Codex to check."; exit 1
fi
PREV=$(git rev-parse HEAD)
if [ "$PREV" = "$(git rev-parse "origin/$BRANCH")" ]; then
  echo "Already up to date ($PREV). Nothing to do."; exit 0
fi

# From here on the service is stopped. If any step fails, start it again so the site is not left down.
trap 'echo "!! Update failed. Starting the service again."; sudo systemctl start classkit || true' ERR

echo "== 3. Backup data folder to $BK (previous commit $PREV)"
sudo mkdir -p "$BK"
echo "$PREV" | sudo tee "$BK/previous-commit.txt" > /dev/null
sudo systemctl stop classkit
# sudo: the data folder and config.json belong to the service user `classkit`.
sudo cp -a server/data "$BK/data"
if sudo test -f server/config.json; then sudo cp -a server/config.json "$BK/config.json"; fi

echo "== 4. Apply the new version"
git merge --ff-only "origin/$BRANCH"

echo "== 5. Restart"
sudo systemctl start classkit
trap - ERR
sleep 2
systemctl is-active --quiet classkit || { echo "Service failed to start. Check: journalctl -u classkit -n 50"; exit 1; }

echo "== 6. Check the site answers"
FAIL=0
for p in / /account /workbench /privacy.html; do
  if curl -fsS -o /dev/null "http://127.0.0.1:8080$p"; then echo "  OK  $p"; else echo "  FAIL $p"; FAIL=1; fi
done

echo
[ "$FAIL" = 0 ] && echo "== Done. Now also open the site in a browser and test login." || echo "!! Some pages failed. Check: journalctl -u classkit -n 50"
echo "If the NEW CODE is wrong, roll back the code only (keeps all data written since the update):"
echo "  sudo systemctl stop classkit && cd $APP && git reset --hard $PREV && sudo systemctl start classkit"
echo "LAST RESORT, only if the data itself was damaged: also restore the data backup from before the update."
echo "  WARNING: this throws away every registration, credit change and feedback since $STAMP."
echo "  sudo systemctl stop classkit && sudo rm -f $APP/server/data/*.db-wal $APP/server/data/*.db-shm && sudo cp -a $BK/data/. $APP/server/data/ && sudo systemctl start classkit"
exit "$FAIL"
