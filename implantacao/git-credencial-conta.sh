#!/usr/bin/env bash
# Credential helper do git por conta (mikoshi-web, aba Configuração do projeto).
# Ligado no clone de cada repositório: `credential.helper = <este arquivo> <conta>`.
# Lê o GITHUB_PAT de ~/acessos/_contas/<conta>.env e entrega ao git; nunca grava.
conta="$1"
[ "$2" = "get" ] || exit 0
[[ "$conta" =~ ^[a-z0-9-]+$ ]] || exit 0
arquivo="$HOME/acessos/_contas/$conta.env"
[ -r "$arquivo" ] || exit 0
token=$(sed -n 's/^GITHUB_PAT=//p' "$arquivo" | head -1)
[ -n "$token" ] || exit 0
printf 'username=x-access-token\npassword=%s\n' "$token"
