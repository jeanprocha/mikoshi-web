#!/usr/bin/env bash
# Credential helper do git por conta (mikoshi-web, aba Configuração do projeto).
# Ligado no clone de cada repositório: `credential.helper = <este arquivo> <conta>`.
# Lê o token de ~/acessos/_contas/<conta>.env conforme o servidor que o git pede
# (github.com → GITHUB_PAT; dev.azure.com e *.visualstudio.com → AZURE_DEVOPS_PAT)
# e entrega ao git. Nunca grava, nunca imprime nada além da resposta ao git.
conta="$1"
[ "$2" = "get" ] || exit 0
[[ "$conta" =~ ^[a-z0-9-]+$ ]] || exit 0
arquivo="$HOME/acessos/_contas/$conta.env"
[ -r "$arquivo" ] || exit 0

# O git manda o pedido pela entrada: linhas chave=valor, terminadas por uma linha vazia.
host=""
while IFS= read -r linha && [ -n "$linha" ]; do
  case "$linha" in
    host=*) host="${linha#host=}" ;;
  esac
done

case "$host" in
  github.com) variavel="GITHUB_PAT"; usuario="x-access-token" ;;
  dev.azure.com | *.visualstudio.com) variavel="AZURE_DEVOPS_PAT"; usuario="pat" ;;
  *) exit 0 ;;
esac

token=$(sed -n "s/^${variavel}=//p" "$arquivo" | head -1)
token="${token#\'}"; token="${token%\'}"
[ -n "$token" ] || exit 0
printf 'username=%s\npassword=%s\n' "$usuario" "$token"
