#!/bin/bash
# LOOTLINE: the one-time setup of the free Oracle server (Ubuntu 24.04, Arm). scripts/oracle-deploy.sh copies it
# up and runs it; running it again does no harm.
#   Docker, automatic security updates, 2 GB of swap, and the web ports (80, 443) opened in the server's own
#   firewall (Oracle's Ubuntu images reject everything but SSH). Passwords for SSH stay off: keys only.
set -euo pipefail

if ! command -v docker >/dev/null; then
  sudo apt-get update -q
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -q docker.io docker-compose-v2 unattended-upgrades rsync
  sudo usermod -aG docker "$USER"
fi
sudo systemctl enable --now docker unattended-upgrades

if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

for port in 80 443; do
  sudo iptables -C INPUT -p tcp --dport $port -m state --state NEW -j ACCEPT 2>/dev/null ||
    sudo iptables -I INPUT 5 -p tcp --dport $port -m state --state NEW -j ACCEPT
done
sudo iptables -C INPUT -p udp --dport 443 -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 5 -p udp --dport 443 -j ACCEPT
if command -v netfilter-persistent >/dev/null; then sudo netfilter-persistent save; fi

if sudo grep -qE '^\s*PasswordAuthentication\s+yes' /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf 2>/dev/null; then
  echo 'PasswordAuthentication no' | sudo tee /etc/ssh/sshd_config.d/00-keys-only.conf >/dev/null
  sudo systemctl reload ssh
fi

mkdir -p ~/lootline
echo "setup done: $(docker --version 2>/dev/null || sudo docker --version)"
