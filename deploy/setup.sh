#!/usr/bin/env bash
# Memento Studio — one-command server setup for a fresh Ubuntu VM (Oracle Cloud Always Free, or any Ubuntu server).
# Installs Node 20, clones the app, runs it as a systemd service, and (optionally) puts Caddy
# in front for free automatic HTTPS on your domain.
#
# Usage:
#   bash setup.sh https://github.com/YOURNAME/memento-studio.git yourname.duckdns.org
#   (domain is optional — skip it to serve plain HTTP on port 80)
set -euo pipefail

REPO="${1:?Usage: bash setup.sh <git-repo-url> [domain]}"
DOMAIN="${2:-}"
APP_DIR=/opt/memento-studio

echo "==> Installing Node.js 20 and build tools…"
sudo apt-get update -y
sudo apt-get install -y ca-certificates curl git build-essential python3
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

echo "==> Fetching the app…"
sudo rm -rf "$APP_DIR"
sudo git clone "$REPO" "$APP_DIR"
cd "$APP_DIR"
sudo npm install --omit=dev --no-audit --no-fund

echo "==> Creating service user + data dir…"
sudo useradd -r -s /usr/sbin/nologin memento 2>/dev/null || true
sudo mkdir -p "$APP_DIR/data"
sudo chown -R memento:memento "$APP_DIR"

APP_URL="http://$(curl -s ifconfig.me)"
[ -n "$DOMAIN" ] && APP_URL="https://$DOMAIN"

echo "==> Installing systemd service…"
sudo tee /etc/systemd/system/memento.service >/dev/null <<EOF
[Unit]
Description=Memento Studio
After=network.target

[Service]
Type=simple
User=memento
WorkingDirectory=$APP_DIR
Environment=PORT=3000
Environment=APP_URL=$APP_URL
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now memento

echo "==> Opening OS firewall (Oracle images ship restrictive iptables)…"
sudo iptables -I INPUT -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT -p tcp --dport 443 -j ACCEPT
sudo apt-get install -y iptables-persistent >/dev/null 2>&1 || true
sudo netfilter-persistent save 2>/dev/null || true

if [ -n "$DOMAIN" ]; then
  echo "==> Installing Caddy for automatic free HTTPS on $DOMAIN…"
  sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
  sudo apt-get update -y && sudo apt-get install -y caddy
  sudo tee /etc/caddy/Caddyfile >/dev/null <<EOF
$DOMAIN {
    reverse_proxy localhost:3000
}
EOF
  sudo systemctl restart caddy
  echo "==> Done! Open https://$DOMAIN"
else
  echo "==> No domain given — exposing the app directly on port 80…"
  sudo tee /etc/systemd/system/memento.service >/dev/null <<EOF
[Unit]
Description=Memento Studio
After=network.target

[Service]
Type=simple
User=memento
WorkingDirectory=$APP_DIR
Environment=PORT=80
Environment=APP_URL=$APP_URL
AmbientCapabilities=CAP_NET_BIND_SERVICE
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
  sudo systemctl daemon-reload && sudo systemctl restart memento
  echo "==> Done! Open $APP_URL"
fi

echo "==> Nightly database backup (kept 14 days) …"
sudo tee /etc/cron.daily/memento-backup >/dev/null <<'EOF'
#!/bin/sh
mkdir -p /opt/memento-backups
cp /opt/memento-studio/data/memento.db "/opt/memento-backups/memento-$(date +%F).db" 2>/dev/null
find /opt/memento-backups -name '*.db' -mtime +14 -delete
EOF
sudo chmod +x /etc/cron.daily/memento-backup

echo
echo "All set. Useful commands:"
echo "  sudo systemctl status memento     # is it running?"
echo "  sudo journalctl -u memento -f     # live logs"
echo "  cd $APP_DIR && sudo git pull && sudo npm install --omit=dev && sudo systemctl restart memento   # update"
