#!/usr/bin/env bash
# Initial private installation only. Run as root with a reviewed Git bundle and config.
# No public listener, DNS changes, API calls, or changes to other services.
set -euo pipefail
umask 077

BUNDLE=${1:?Usage: install-private-vps.sh BUNDLE CONFIG NODE_VERSION}
CONFIG=${2:?Missing configuration file}
NODE_VERSION=${3:?Missing verified Node.js 22 version, e.g. v22.x.y}
REF=${4:-main}
APP=/opt/classkit
NODE_ROOT=/opt/classkit-runtime

[ "$(id -u)" -eq 0 ] || { echo 'Run as root.'; exit 1; }
[[ "$NODE_VERSION" =~ ^v22\.[0-9]+\.[0-9]+$ ]] || exit 1
[ ! -e "$APP" ] || { echo 'Existing installation: stop and inspect before updating.'; exit 1; }
[ ! -e /etc/systemd/system/classkit.service ] || exit 1
! ss -lnt | awk '{print $4}' | grep -Eq ':8080$' || { echo 'Port 8080 already occupied.'; exit 1; }
command -v python3 >/dev/null
command -v git >/dev/null
test -n "$(git bundle list-heads "$BUNDLE" "refs/heads/$REF")"

install -d -m 755 "$NODE_ROOT"
TASK_DIR=$(mktemp -d /var/tmp/classkit-install.XXXXXX)
trap 'rm -rf -- "$TASK_DIR"' EXIT
ARCHIVE="node-${NODE_VERSION}-linux-x64.tar.xz"
BASE="https://nodejs.org/dist/${NODE_VERSION}"
curl -fsSL --connect-timeout 15 --max-time 300 "$BASE/$ARCHIVE" -o "$TASK_DIR/$ARCHIVE"
curl -fsSL --connect-timeout 15 --max-time 60 "$BASE/SHASUMS256.txt" -o "$TASK_DIR/SHASUMS256.txt"
(cd "$TASK_DIR"; grep "  $ARCHIVE$" SHASUMS256.txt | sha256sum -c -)
tar -xJf "$TASK_DIR/$ARCHIVE" -C "$NODE_ROOT"
chmod -R a+rX "$NODE_ROOT/node-${NODE_VERSION}-linux-x64"
ln -sfn "$NODE_ROOT/node-${NODE_VERSION}-linux-x64" "$NODE_ROOT/current"
"$NODE_ROOT/current/bin/node" --no-warnings --input-type=module -e "import { DatabaseSync } from 'node:sqlite'; const db = new DatabaseSync(':memory:'); db.close();"

id classkit-deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash classkit-deploy
id classkit >/dev/null 2>&1 || useradd --system --home-dir "$APP" --no-create-home --shell /usr/sbin/nologin classkit
git clone --branch "$REF" "$BUNDLE" "$APP"
# No external Git repository has been selected. Do not retain an unusable bundle remote.
git -C "$APP" remote remove origin
chown -R classkit-deploy:classkit-deploy "$APP"
chmod 755 "$APP"
find "$APP" -type d -exec chmod 755 {} +
find "$APP" -type f -exec chmod 644 {} +
chmod 700 "$APP/.git"
install -d -o classkit -g classkit -m 700 "$APP/server/data"
install -o classkit -g classkit -m 600 "$CONFIG" "$APP/server/config.json"
install -d -m 700 /opt/classkit-backup

cat > /etc/systemd/system/classkit.service <<'UNIT'
[Unit]
Description=ClassKit private test environment
After=network.target

[Service]
Type=simple
User=classkit
Group=classkit
WorkingDirectory=/opt/classkit
ExecStart=/opt/classkit-runtime/current/bin/node --no-warnings server/node-server.mjs
Environment=NODE_ENV=production
Restart=on-failure
RestartSec=3
TimeoutStopSec=30
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/classkit/server/data
MemoryMax=384M
TasksMax=64

[Install]
WantedBy=multi-user.target
UNIT

install -m 755 "$APP/deploy/backup-vps.sh" /usr/local/sbin/classkit-backup
cat > /etc/systemd/system/classkit-backup.service <<'UNIT'
[Unit]
Description=Consistent ClassKit database and configuration backup
After=classkit.service

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/classkit-backup
UMask=0077
UNIT
cat > /etc/systemd/system/classkit-backup.timer <<'UNIT'
[Unit]
Description=Daily ClassKit backup

[Timer]
OnCalendar=*-*-* 01:30:00 UTC
Persistent=true
RandomizedDelaySec=300

[Install]
WantedBy=timers.target
UNIT

systemd-analyze verify /etc/systemd/system/classkit.service /etc/systemd/system/classkit-backup.service /etc/systemd/system/classkit-backup.timer
systemctl daemon-reload
systemctl enable --now classkit.service classkit-backup.timer
for attempt in {1..15}; do
  if curl -fsS -o /dev/null http://127.0.0.1:8080/; then break; fi
  sleep 1
done
systemctl is-active --quiet classkit
for path in / /account /workbench /assistant /privacy.html /terms.html; do
  curl -fsS -o /dev/null "http://127.0.0.1:8080$path"
  echo "OK $path"
done
systemctl start classkit-backup.service
echo "Private ClassKit deployed at commit $(runuser -u classkit-deploy -- git -C "$APP" rev-parse HEAD)."
echo 'Access only through an SSH tunnel. Public domain and HTTPS are still pending.'
