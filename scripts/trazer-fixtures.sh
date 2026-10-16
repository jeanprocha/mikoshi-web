#!/usr/bin/env bash
# Traz da VPS, só por leitura, as atividades do backlog usadas como fixtures,
# e remonta as "vivas" simuladas. Usa o alias SSH "mikoshi".
# Só atividades do projeto laboratorio (brinquedo, sem segredo): conferir com
# o grep do fim antes de commitar qualquer fixture nova.
set -euo pipefail
cd "$(dirname "$0")/.."

ATIVIDADES=(
  laboratorio-2026-09-15-tarefas-vencidas-na-listagem
  laboratorio-2026-09-14-renomear-uma-tarefa
  laboratorio-2026-09-15-etiquetas-nas-tarefas-2
)

mkdir -p fixtures/raiz/backlog
for a in "${ATIVIDADES[@]}"; do
  rm -rf "fixtures/raiz/backlog/$a"
  scp -q -r -o BatchMode=yes "mikoshi:backlog/$a" fixtures/raiz/backlog/
done

node scripts/montar-vivas.mjs

if grep -rlE "sk-ant|ghp_|github_pat|/home/jean/acessos" fixtures/; then
  echo "ATENÇÃO: possível segredo nas fixtures acima; não commitar." >&2
  exit 1
fi
echo "fixtures prontas"
