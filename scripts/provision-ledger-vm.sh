#!/usr/bin/env bash
# Provision a standalone TigerBeetle + Miirra Pay ledger bridge on a fresh Linux VM.
# Run as root on the NEW VM (NOT the production miirra.com box).
#
#   BRIDGE_TOKEN='<random>' bash provision-ledger-vm.sh
#
# Exposes the bridge on 0.0.0.0:8788 (bearer-token protected). The Worker then
# uses: LEDGER_MODE=http, LEDGER_BRIDGE_URL=http://<VM_IP>:8788, LEDGER_BRIDGE_TOKEN=<token>.
# For production, front this with HTTPS (Caddy/tunnel) and restrict the port.
set -euo pipefail

BRIDGE_TOKEN="${BRIDGE_TOKEN:-$(openssl rand -hex 24)}"
TB_VERSION="${TB_VERSION:-latest}"
REPO_URL="${REPO_URL:-https://github.com/Sick0stro/miirra-pay.git}"
TB_DIR=/opt/tigerbeetle
TB_DATA=/var/lib/tigerbeetle
APP_DIR=/opt/miirra-pay

echo "==> installing base packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl tar git build-essential python3 ca-certificates openssl

echo "==> installing Node.js 22 (if missing)"
if ! command -v node >/dev/null || [ "$(node -v 2>/dev/null | cut -c2-3)" != "22" ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "==> downloading TigerBeetle (${TB_VERSION})"
mkdir -p "$TB_DIR" "$TB_DATA"
TB_URL=$(curl -fsSL "https://api.github.com/repos/tigerbeetle/tigerbeetle/releases/${TB_VERSION}" \
  | grep -o '"browser_download_url": *"[^"]*x86_64-linux[^"]*"' | head -1 | grep -o 'https[^"]*')
[ -n "${TB_URL}" ] || { echo "could not find TigerBeetle linux tarball"; exit 1; }
curl -fsSL "$TB_URL" -o /tmp/tb.tar.gz
tar -xzf /tmp/tb.tar.gz -C "$TB_DIR" --strip-components=0
TB_BIN=$(find "$TB_DIR" -name tigerbeetle -type f | head -1)
chmod +x "$TB_BIN"
ln -sf "$TB_BIN" /usr/local/bin/tigerbeetle
echo "    tigerbeetle -> $($TB_BIN --version 2>/dev/null || echo installed)"

echo "==> formatting the cluster (single replica, cluster-id 0)"
tigerbeetle format --cluster-id=0 --replica-count=1 --replica=0 "$TB_DATA/0.tigerbeetle"

echo "==> writing systemd unit: tigerbeetle"
cat >/etc/systemd/system/tigerbeetle.service <<EOF
[Unit]
Description=TigerBeetle (Miirra Pay ledger)
After=network.target
[Service]
ExecStart=/usr/local/bin/tigerbeetle start --cluster-id=0 --replica-count=1 --replica=0 --address=127.0.0.1:3000 $TB_DATA/0.tigerbeetle
Restart=always
RestartSec=2
LimitNOFILE=1048576
[Install]
WantedBy=multi-user.target
EOF

echo "==> cloning Miirra Pay + installing the bridge addon"
if [ ! -d "$APP_DIR" ]; then git clone "$REPO_URL" "$APP_DIR"; fi
cd "$APP_DIR"
npm --prefix "$APP_DIR" init -y >/dev/null 2>&1 || true
npm --prefix "$APP_DIR" install tigerbeetle-node --no-audit --no-fund

echo "==> writing systemd unit: ledger-bridge"
cat >/etc/systemd/system/ledger-bridge.service <<EOF
[Unit]
Description=Miirra Pay TigerBeetle bridge
After=network.target tigerbeetle.service
[Service]
WorkingDirectory=$APP_DIR
Environment=TIGERBEETLE_ADDRESS=127.0.0.1:3000
Environment=BRIDGE_PORT=8788
Environment=BRIDGE_TOKEN=$BRIDGE_TOKEN
ExecStart=/usr/bin/env node $APP_DIR/ledger-service.mjs
Restart=always
RestartSec=2
[Install]
WantedBy=multi-user.target
EOF

echo "==> opening firewall port 8788 (restrict to your network in production)"
command -v ufw >/dev/null && ufw allow 8788/tcp || true

systemctl daemon-reload
systemctl enable --now tigerbeetle
sleep 3
systemctl enable --now ledger-bridge
sleep 2

echo
echo "=================================================================="
echo " LEDGER BRIDGE UP"
echo "   bridge token : $BRIDGE_TOKEN"
echo "   bridge url   : http://$(hostname -I | awk '{print $1}'):8788"
echo
echo " Set on the Worker:"
echo "   wrangler secret put LEDGER_MODE        -> http"
echo "   wrangler secret put LEDGER_BRIDGE_URL  -> http://<VM_IP>:8788"
echo "   wrangler secret put LEDGER_BRIDGE_TOKEN-> $BRIDGE_TOKEN"
echo "=================================================================="