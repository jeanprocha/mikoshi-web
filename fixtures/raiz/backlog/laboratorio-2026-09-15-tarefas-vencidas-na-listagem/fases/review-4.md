Sem achados.

- `bin/tarefa.js` (case `listar`, linhas 33-49): a flag `--vencidas` foi lida sem valor, checada contra `--todas`/`--estado`/`--etiqueta` na mesma ordem das checagens de conflito já existentes, e o bloco de saída (`vencidas(tarefas)` → `lista`/mensagem/`return 0`) confere exatamente com a instrução da fase 4 em `PLAN.md`.
- `testar.mjs`: os três blocos novos de CLI (mostra só a vencida com número real e sem aviso; mensagem "nenhuma tarefa vencida." com exit 0; conflito com `--todas`/`--estado`/`--etiqueta` saindo 1 com a mensagem exata) cobrem os casos pedidos na instrução.
- `--ordem prazo` não está implementado em `bin/tarefa.js` nesta fase — conferido no `PLAN.md` da atividade: é a fase 5, ainda não disparada (depende da fase 4), então a ausência é esperada, não uma lacuna.

Como olhei: `git status`/diff do working tree (idêntico ao acumulado mostrado), leitura de `bin/tarefa.js` inteiro, `SPEC.md`/`PLAN.md`/`historico.md` da atividade em `/home/jean/atividades/...` para confirmar o escopo exato desta fase, e execução medida de `node testar.mjs` → `todos os casos passaram` (exit 0).

Não consegui verificar: rodar `bin/tarefa.js` manualmente com um arquivo de exemplo fora do repo (sandbox recusou escrita em `/tmp`, fora do envelope de `/home/jean`); me apoiei na suíde automatizada, que já exercita exatamente esse cenário via `execFileSync`.