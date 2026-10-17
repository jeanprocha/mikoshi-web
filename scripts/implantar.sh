#!/usr/bin/env bash
# Implanta a mikoshi-web na VPS "mikoshi" (PLANO-V1 fase 6).
#
#   npm run implantar        (ou: bash scripts/implantar.sh)
#
# 1. compila o front (web/dist);
# 2. manda servidor/, compartilhado/, web/dist, package.json e a unidade por
#    tar sobre ssh para ~/mikoshi-web (a VPS não precisa de npm install: o
#    servidor não tem dependência de execução e o Node 22 roda TypeScript direto);
# 3. instala a unidade systemd --user e reinicia o serviço;
# 4. confere /api/saude na própria VPS.
#
# Só escreve em ~/mikoshi-web, em ~/.config/systemd/user/mikoshi-web.service e no
# helper do git por conta, em ~/acessos/bin/git-credencial-conta.sh.
set -euo pipefail
cd "$(dirname "$0")/.."

HOST="${MIKOSHI_SSH:-mikoshi}"

echo "== compilando o front"
npm run --silent web:build

echo "== enviando para $HOST:~/mikoshi-web"
tar -cf - servidor compartilhado web/dist package.json implantacao/mikoshi-web.service implantacao/git-credencial-conta.sh implantacao/vpn-openvpn3.sh implantacao/vpn-rein |
  ssh -o BatchMode=yes "$HOST" 'set -e
    mkdir -p ~/mikoshi-web
    cd ~/mikoshi-web
    rm -rf servidor compartilhado web implantacao
    tar -xf -
    mkdir -p ~/.config/systemd/user
    cp implantacao/mikoshi-web.service ~/.config/systemd/user/mikoshi-web.service
    # O helper do git por conta mora no cofre (~/acessos, que o envelope dos agentes recusa tocar).
    mkdir -p ~/acessos/bin && chmod 700 ~/acessos ~/acessos/bin
    install -m 700 implantacao/git-credencial-conta.sh ~/acessos/bin/git-credencial-conta.sh
    # A VPN por openvpn3 (sobe, opera, derruba) e o atalho da REIN.
    install -m 700 implantacao/vpn-openvpn3.sh ~/acessos/bin/vpn-openvpn3.sh
    install -m 700 implantacao/vpn-rein ~/acessos/bin/vpn-rein
    systemctl --user daemon-reload
    systemctl --user enable mikoshi-web.service >/dev/null 2>&1
    systemctl --user restart mikoshi-web.service
    for i in 1 2 3 4 5 6 7 8 9 10; do
      if curl -fsS http://127.0.0.1:47840/api/saude 2>/dev/null; then echo; break; fi
      sleep 0.5
    done
    systemctl --user is-active mikoshi-web.service'

echo "== pronto. Túnel: ssh -N -o ServerAliveInterval=30 -L 47840:127.0.0.1:47840 $HOST  e abra http://127.0.0.1:47840"
