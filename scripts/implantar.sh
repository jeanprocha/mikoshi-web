#!/usr/bin/env bash
# Implanta a mikoshi-web na VPS "mikoshi" (PLANO-V1 fase 6).
#
#   npm run implantar                       (ou: bash scripts/implantar.sh)
#   bash scripts/implantar.sh --seco        mostra o plano e não envia nada nem escreve na VPS
#   bash scripts/implantar.sh --permitir-sujo   segue com o HEAD mesmo com mudança sem commit nos caminhos que vão ao ar
#
# Desde 15/11 (avaliação de 14/11, item H3) a implantação é de um COMMIT, não da árvore de trabalho:
#  1. `git archive HEAD` para uma pasta temporária e o build do front LÁ (os node_modules vêm do repositório por junção/link).
#     Antes empacotava a árvore de trabalho, e a outra sessão do Jean costuma ter mudança sem commit no front do celular;
#  2. recusa se há mudança rastreada sem commit nos caminhos que vão ao ar (`--permitir-sujo` avisa e segue com o HEAD);
#  3. na VPS extrai numa pasta nova e troca por `mv`, guardando a anterior como ~/mikoshi-web-backup-<data>-<hash>
#     (antes apagava as pastas antes de extrair). O arquivo COMMIT na raiz diz o que está no ar;
#  4. os scripts de VPN e do git por conta só são reinstalados em ~/acessos/bin se o md5 mudou
#     (em 09/11 uma implantação os reinstalou e derrubou a VPN de uma atividade viva).
#
# Só escreve em ~/mikoshi-web (e no backup dele), em ~/.config/systemd/user/mikoshi-web.service (se mudou) e, se mudaram, em
# ~/acessos/bin. O que não vem no pacote (fila, consultas, projetos.json, backup) passa para a pasta nova por `mv`.
set -euo pipefail
cd "$(dirname "$0")/.."
RAIZ="$(pwd)"
HOST="${MIKOSHI_SSH:-mikoshi}"

SECO=0
SUJO=0
for a in "$@"; do
  case "$a" in
    --seco) SECO=1 ;;
    --permitir-sujo) SUJO=1 ;;
    -h | --help) sed -n '2,/^set -euo/p' "$0" | sed '$d'; exit 0 ;;
    *) echo "opção desconhecida: $a (use --seco ou --permitir-sujo)" >&2; exit 2 ;;
  esac
done

# O que vai ao ar (o front vai já compilado, em web/dist) e o que o build lê além disso.
VAI=(servidor compartilhado web/dist package.json implantacao COMMIT)
DO_GIT=(servidor compartilhado web package.json package-lock.json tsconfig.json implantacao)
VPN=(git-credencial-conta.sh vpn-openvpn3.sh vpn-rein)

HASH="$(git rev-parse HEAD)"
CURTO="$(git rev-parse --short HEAD)"
RAMO="$(git rev-parse --abbrev-ref HEAD)"
QUANDO="$(git show -s --format=%cI HEAD)"

echo "== commit $CURTO ($RAMO, $QUANDO): $(git show -s --format=%s HEAD | cut -c1-90)"

# 2. Mudança rastreada sem commit nos caminhos que vão ao ar.
SUJEIRA="$(git status --porcelain --untracked-files=no -- "${DO_GIT[@]}")"
SOLTOS="$(git ls-files --others --exclude-standard -- "${DO_GIT[@]}" | head -20)"
if [ -n "$SUJEIRA" ]; then
  echo "!! há mudança sem commit nos caminhos que vão ao ar:" >&2
  echo "$SUJEIRA" | sed 's/^/     /' >&2
  echo "   A implantação é do commit $CURTO, não da árvore de trabalho: essas mudanças NÃO vão." >&2
  if [ "$SUJO" = 1 ]; then
    echo "   --permitir-sujo: sigo com o HEAD mesmo assim." >&2
  elif [ "$SECO" = 1 ]; then
    echo "   (a implantação de verdade recusaria aqui; commite, ou use --permitir-sujo)" >&2
  else
    echo "   Commite, ou rode com --permitir-sujo para seguir com o HEAD mesmo assim." >&2
    exit 1
  fi
fi
if [ -n "$SOLTOS" ]; then
  echo "   (arquivos novos sem git nesses caminhos, que também não vão: $(echo "$SOLTOS" | wc -l | tr -d ' '))"
fi

# 1. A cópia limpa do commit, com o build feito nela.
TMP="$(mktemp -d)"
NM_LINK=""
limpar() {
  # A junção sai ANTES do rm -rf: no Windows, apagar por cima dela pode levar os node_modules do repositório junto.
  if [ -n "$NM_LINK" ] && [ -e "$TMP/node_modules" ]; then
    case "$(uname -s)" in
      MINGW* | MSYS* | CYGWIN*) MSYS_NO_PATHCONV=1 cmd /c rmdir "$(cygpath -w "$TMP/node_modules")" >/dev/null 2>&1 || true ;;
      *) rm -f "$TMP/node_modules" ;;
    esac
  fi
  if [ -e "$TMP/node_modules" ]; then echo "!! não consegui soltar o link de node_modules; deixei $TMP sem apagar" >&2; return; fi
  rm -rf "$TMP"
}
trap limpar EXIT

git archive HEAD -- "${DO_GIT[@]}" | tar -x -C "$TMP"
case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*) MSYS_NO_PATHCONV=1 cmd /c mklink /J "$(cygpath -w "$TMP/node_modules")" "$(cygpath -w "$RAIZ/node_modules")" >/dev/null ;;
  *) ln -s "$RAIZ/node_modules" "$TMP/node_modules" ;;
esac
NM_LINK=1
[ -e "$TMP/node_modules/.bin" ] || { echo "!! node_modules do repositório não apareceu na cópia (rode npm install aqui antes)" >&2; exit 1; }

echo "== compilando o front a partir do commit (cópia em pasta temporária)"
(cd "$TMP" && npm run --silent web:build)
printf '%s %s %s\n' "$HASH" "$QUANDO" "$RAMO" >"$TMP/COMMIT"

ARQUIVOS="$(cd "$TMP" && tar -cf - "${VAI[@]}" | tar -t | grep -vc '/$' || true)"
echo "== pacote: $ARQUIVOS arquivos ($(cd "$TMP" && tar -cf - "${VAI[@]}" | wc -c | awk '{printf "%.1f MB", $1/1048576}'))"

# O md5 dos scripts de VPN do pacote, para comparar com o que está na VPS.
MD5S=""
for f in "${VPN[@]}"; do MD5S="$MD5S $f=$(md5sum "$TMP/implantacao/$f" | cut -d' ' -f1)"; done

if [ "$SECO" = 1 ]; then
  echo "== --seco: leitura na VPS, sem escrever nada"
  LIDO="$(ssh -o BatchMode=yes -o ConnectTimeout=10 "$HOST" 'echo "COMMIT_NO_AR=$(cat ~/mikoshi-web/COMMIT 2>/dev/null | cut -c1-80 || true)"
    for f in git-credencial-conta.sh vpn-openvpn3.sh vpn-rein; do echo "MD5 $f=$(md5sum ~/acessos/bin/$f 2>/dev/null | cut -d" " -f1)"; done
    echo "UNIDADE=$(md5sum ~/.config/systemd/user/mikoshi-web.service 2>/dev/null | cut -d" " -f1)"
    echo "FORA_DO_PACOTE=$(cd ~/mikoshi-web 2>/dev/null && ls -A | grep -vxE "servidor|compartilhado|web|implantacao|package.json|COMMIT" | tr "\n" " ")"' 2>/dev/null || true)"
  if [ -z "$LIDO" ]; then
    echo "   não consegui ler a VPS; o plano abaixo é só do lado de cá"
  else
    NO_AR="$(echo "$LIDO" | sed -n 's/^COMMIT_NO_AR=//p' | cut -d' ' -f1 | cut -c1-7)"
    echo "   no ar hoje: ${NO_AR:-sem arquivo COMMIT (implantação anterior a esta)}"
  fi
  echo "   trocaria: ~/mikoshi-web pela pasta nova (commit $CURTO); a atual vira ~/mikoshi-web-backup-<data>-$CURTO"
  echo "   passariam para a pasta nova (mv): $(echo "$LIDO" | sed -n 's/^FORA_DO_PACOTE=//p')"
  MUDA=""
  for par in $MD5S; do
    f="${par%%=*}"; novo="${par#*=}"
    velho="$(echo "$LIDO" | sed -n "s/^MD5 $f=//p")"
    [ "$novo" = "$velho" ] || MUDA="$MUDA $f"
  done
  if [ -z "$LIDO" ]; then echo "   VPN: não sei (sem leitura da VPS)"
  elif [ -z "$MUDA" ]; then echo "   VPN: sem mudança, não reinstalaria"
  else echo "   VPN: mudaria, reinstalaria:$MUDA"; fi
  UNI_NOVO="$(md5sum "$TMP/implantacao/mikoshi-web.service" | cut -d' ' -f1)"
  [ "$UNI_NOVO" = "$(echo "$LIDO" | sed -n 's/^UNIDADE=//p')" ] && echo "   unidade systemd: igual" || echo "   unidade systemd: mudaria (daemon-reload)"
  echo "== --seco terminou: nada foi enviado nem escrito na VPS"
  exit 0
fi

echo "== enviando para $HOST:~/mikoshi-web (commit $CURTO)"
TAG="$(date +%Y-%m-%d-%H%M)-$CURTO"
# Os valores vão como atribuições na frente do script; o tar do pacote vai pelo stdin.
REMOTO='set -euo pipefail
DEST=~/mikoshi-web
NOVO=~/mikoshi-web.novo
BACKUP=~/mikoshi-web-backup-$TAG
SERVICO=mikoshi-web.service
rm -rf "$NOVO"; mkdir -p "$NOVO"
tar -xf - -C "$NOVO"
# O pacote tem de estar inteiro antes de mexer em qualquer coisa que está no ar.
[ -f "$NOVO/COMMIT" ] && [ -f "$NOVO/servidor/principal.ts" ] && [ -f "$NOVO/web/dist/index.html" ] || { echo "pacote incompleto: nada foi trocado" >&2; rm -rf "$NOVO"; exit 1; }
# O que não vem no pacote (fila, consultas, projetos.json, backup...) é do servidor: passa para a pasta nova.
fora() { ls -A "$1" 2>/dev/null | grep -vxE "servidor|compartilhado|web|implantacao|package.json|COMMIT" || true; }
systemctl --user stop "$SERVICO" || true
if [ -d "$DEST" ]; then
  fora "$DEST" | while IFS= read -r n; do [ -n "$n" ] && mv "$DEST/$n" "$NOVO/$n"; done
  mv "$DEST" "$BACKUP"
fi
mv "$NOVO" "$DEST"
echo "no ar: $(cut -c1-7 "$DEST/COMMIT"); a anterior ficou em $BACKUP"
mkdir -p ~/.config/systemd/user
if ! cmp -s "$DEST/implantacao/mikoshi-web.service" ~/.config/systemd/user/$SERVICO; then
  cp "$DEST/implantacao/mikoshi-web.service" ~/.config/systemd/user/$SERVICO
  systemctl --user daemon-reload
  echo "unidade systemd: atualizada"
fi
# A VPN e o helper do git por conta só são reinstalados se o md5 mudou: reinstalar derrubou a VPN de uma atividade viva (09/11).
MUDOU=""
for f in git-credencial-conta.sh vpn-openvpn3.sh vpn-rein; do
  [ "$(md5sum "$DEST/implantacao/$f" | cut -d" " -f1)" = "$(md5sum ~/acessos/bin/$f 2>/dev/null | cut -d" " -f1)" ] || MUDOU="$MUDOU $f"
done
if [ -z "$MUDOU" ]; then
  echo "VPN: sem mudança, não reinstalei"
else
  mkdir -p ~/acessos/bin && chmod 700 ~/acessos ~/acessos/bin
  for f in $MUDOU; do install -m 700 "$DEST/implantacao/$f" ~/acessos/bin/$f; done
  echo "VPN: reinstalei$MUDOU"
fi
systemctl --user enable "$SERVICO" >/dev/null 2>&1
systemctl --user start "$SERVICO"
SAUDE=0
for i in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS http://127.0.0.1:47840/api/saude 2>/dev/null; then echo; SAUDE=1; break; fi
  sleep 0.5
done
if [ "$SAUDE" != 1 ] && [ -d "$BACKUP" ]; then
  # Não subiu: devolve a anterior (e o que era do servidor) e sobe de novo.
  echo "!! /api/saude não respondeu: voltando para $BACKUP" >&2
  systemctl --user stop "$SERVICO" || true
  FALHA=~/mikoshi-web.falhou-$TAG
  mv "$DEST" "$FALHA"
  fora "$FALHA" | while IFS= read -r n; do [ -n "$n" ] && mv "$FALHA/$n" "$BACKUP/$n"; done
  mv "$BACKUP" "$DEST"
  systemctl --user start "$SERVICO"
  journalctl --user -u "$SERVICO" -n 15 --no-pager 2>/dev/null | tail -15 >&2 || true
  exit 1
fi
systemctl --user is-active "$SERVICO"'

(cd "$TMP" && tar -cf - "${VAI[@]}") |
  ssh -o BatchMode=yes "$HOST" "TAG='$TAG'
$REMOTO"

echo "== pronto: commit $CURTO no ar. Túnel: ssh -N -o ServerAliveInterval=30 -L 47840:127.0.0.1:47840 $HOST  e abra http://127.0.0.1:47840"
