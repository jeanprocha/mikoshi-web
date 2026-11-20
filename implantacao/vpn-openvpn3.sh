#!/usr/bin/env bash
# VPN por openvpn3 na VPS, no padrão do vpn.sh da DKT: sobe, faz uma operação e
# derruba. Ao subir, arma um desligamento automático (padrão 5 min; a web pede 15 min
# por VPN_LIMITE e o rearma enquanto manda), para a VPN nunca ficar de pé esquecida. Nada aqui imprime o conteúdo do perfil nem o
# endereço do servidor de VPN.
#
#   vpn-openvpn3.sh <perfil> subir            sobe e arma o desligamento
#   vpn-openvpn3.sh <perfil> descer           derruba e desarma
#   vpn-openvpn3.sh <perfil> estado           conectada ou não, e as rotas do túnel
#   vpn-openvpn3.sh <perfil> interface        só o nome da interface do túnel (ex.: tun0); a web lê os bytes dela
#   vpn-openvpn3.sh <perfil> testar [h:p...]  sobe, testa cada host:porta, derruba
#
# Sem host:porta, `testar` usa ~/acessos/<projeto>/vpn/alvos (um por linha),
# com <projeto> vindo de VPN_PROJETO. VPN_LIMITE muda o desligamento (segundos).
#
# VPN_LIMITE=0 (a VPN da atividade, decisão do Jean em 09/11): sobe SEM desligamento
# automático e grava a marca ~/.cache/<unidade>.sem-limite; enquanto ela existir, um
# `subir` com limite (o botão da tela Conexão) não rearma timer nenhum. A VPN cai no
# fim da atividade (a plataforma chama `descer`, que apaga a marca; o vigia de 5 min
# garante quando o fechamento não o fez).

set -uo pipefail

PERFIL="${1:-}"
ACAO="${2:-}"
[ -n "$PERFIL" ] && [ -n "$ACAO" ] || { sed -n '6,14p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
[[ "$PERFIL" =~ ^[A-Za-z0-9._-]{1,40}$ ]] || { echo "perfil inválido: $PERFIL" >&2; exit 2; }
shift 2

LIMITE="${VPN_LIMITE:-300}"
UNIDADE="vpn-$(echo "$PERFIL" | tr 'A-Z' 'a-z' | tr -c 'a-z0-9-\n' '-')-limite"
SEM_LIMITE="$HOME/.cache/$UNIDADE.sem-limite"

NOME="Config name: $PERFIL( |\$)"
conectada() { openvpn3 sessions-list 2>/dev/null | grep -E -A8 "$NOME" | grep -q 'Client connected'; }
existe() { openvpn3 sessions-list 2>/dev/null | grep -Eq "$NOME"; }
dispositivo() { openvpn3 sessions-list 2>/dev/null | grep -E -B8 "$NOME" | sed -n 's/.*Device: *\([a-z0-9]*\).*/\1/p' | head -1; }

desarmar() { systemctl --user stop "$UNIDADE.timer" "$UNIDADE.service" >/dev/null 2>&1; systemctl --user reset-failed "$UNIDADE.service" >/dev/null 2>&1; true; }

descer() {
  desarmar
  rm -f "$SEM_LIMITE"
  if existe; then
    openvpn3 session-manage --config "$PERFIL" --disconnect >/dev/null 2>&1
    echo "VPN $PERFIL: derrubada."
  else
    echo "VPN $PERFIL: já estava fora."
  fi
}

rotas() {
  local d; d="$(dispositivo)"
  [ -n "$d" ] && ip route show dev "$d" 2>/dev/null | awk '{print "  rota: " $1}'
}

subir() {
  if conectada; then echo "VPN $PERFIL: já estava de pé."; else
    existe && openvpn3 session-manage --config "$PERFIL" --disconnect >/dev/null 2>&1
    local padrao_antes; padrao_antes="$(ip route show default)"
    echo "VPN $PERFIL: subindo…"
    timeout 60 openvpn3 session-start --config "$PERFIL" >/dev/null 2>&1
    for _ in $(seq 1 20); do conectada && break; sleep 1; done
    if ! conectada; then
      echo "VPN $PERFIL: não conectou em 60 s. Últimas linhas do log:" >&2
      openvpn3 log --config "$PERFIL" 2>/dev/null | grep -viE 'remote|connected to|[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+:[0-9]+' | tail -5 >&2
      descer >/dev/null; return 1
    fi
    # A VPS não pode passar a sair toda pela VPN: o SSH e o túnel da Mikoshi cairiam.
    if [ "$(ip route show default)" != "$padrao_antes" ] || ip route show | grep -qE '^(0\.0\.0\.0/1|128\.0\.0\.0/1) .*dev tun'; then
      echo "VPN $PERFIL: o servidor mandou desviar todo o tráfego. Derrubando por segurança." >&2
      descer >/dev/null; return 1
    fi
  fi
  desarmar
  if [ "$LIMITE" = "0" ]; then
    mkdir -p "$(dirname "$SEM_LIMITE")" && date -u +%FT%TZ > "$SEM_LIMITE"
    echo "VPN $PERFIL: de pé, sem desligamento automático (VPN da atividade: cai no fim dela)."
  elif [ -f "$SEM_LIMITE" ]; then
    echo "VPN $PERFIL: de pé, sem desligamento automático (uma atividade a ligou; cai no fim dela)."
  else
    systemd-run --user --quiet --unit "$UNIDADE" --on-active="$LIMITE" openvpn3 session-manage --config "$PERFIL" --disconnect >/dev/null 2>&1 \
      && echo "VPN $PERFIL: de pé; cai sozinha em $((LIMITE / 60)) min ($LIMITE s)." \
      || echo "VPN $PERFIL: de pé, mas NÃO consegui armar o desligamento automático. Derrube com: $0 $PERFIL descer" >&2
  fi
  rotas
}

testar() {
  local alvos=("$@")
  if [ ${#alvos[@]} -eq 0 ] && [ -n "${VPN_PROJETO:-}" ] && [ -f "$HOME/acessos/$VPN_PROJETO/vpn/alvos" ]; then
    mapfile -t alvos < <(grep -vE '^\s*(#|$)' "$HOME/acessos/$VPN_PROJETO/vpn/alvos")
  fi
  local ja=0; conectada && ja=1
  subir || return 1
  [ $ja -eq 1 ] || trap 'descer' EXIT
  local falhas=0
  for a in "${alvos[@]}"; do
    local h="${a%:*}" p="${a##*:}"
    if [[ ! "$h" =~ ^[A-Za-z0-9.-]+$ || ! "$p" =~ ^[0-9]{1,5}$ ]]; then echo "  ? $a (use host:porta)"; continue; fi
    if timeout 5 bash -c ": </dev/tcp/$h/$p" 2>/dev/null; then echo "  ok    $h:$p responde"; else echo "  FALHA $h:$p não respondeu em 5 s"; falhas=$((falhas + 1)); fi
  done
  [ ${#alvos[@]} -eq 0 ] && echo "  (nenhum host:porta para testar; só a conexão)"
  return $falhas
}

case "$ACAO" in
  subir) subir ;;
  descer) descer ;;
  estado)
    if conectada; then
      echo "VPN $PERFIL: de pé."
      if [ -f "$SEM_LIMITE" ]; then echo "  sem desligamento automático (VPN da atividade)"; else systemctl --user list-timers "$UNIDADE.timer" --no-legend 2>/dev/null | awk '{print "  cai sozinha em: " $1 " " $2 " " $3}'; fi
      rotas
    else echo "VPN $PERFIL: fora."; fi ;;
  # A web mede o tráfego do túnel (/sys/class/net/<interface>/statistics) para saber se a VPN está em uso; o nome muda a cada sessão.
  interface) conectada && dispositivo ;;
  testar) testar "$@" ;;
  *) echo "ação desconhecida: $ACAO (subir, descer, estado, interface, testar)" >&2; exit 2 ;;
esac
