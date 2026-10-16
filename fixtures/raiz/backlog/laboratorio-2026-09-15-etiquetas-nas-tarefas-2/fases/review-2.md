Nada a apontar em `src/formatar.js`/`testar.mjs`.

sem achados

- Vi: `git diff` acumulado, arquivo inteiro de `src/formatar.js` (`linha()`/`lista()`/`listaPadrao()`) e `src/tarefas.js` para contexto de `etiquetasDe`, `.IA/architecture/camadas.md` e `.IA/standards/estilo.md` para convenções, e rodei `node testar.mjs` (comando de teste do projeto) — saída "todos os casos passaram", cobrindo as três asserções novas de `linha()` com/sem etiquetas e a de campo `etiquetas` ausente (compatibilidade com arquivo antigo).
- A ordem título→etiquetas→sufixo de prioridade em `formatar.js:24` bate exatamente com as strings esperadas nos três testes novos de `testar.mjs`, e a leitura via `etiquetasDe` (tolerante, `Array.isArray`) segue o mesmo padrão de `bloqueada`/`prioridadeDe` já usado nessa camada — nenhuma regra de negócio migrou para `formatar.js`.
- Não consegui verificar: integração com uma porta CLI (`bin/tarefa.js`) para os comandos `etiquetar`/`comEtiqueta`, porque esse arquivo não existe no projeto ainda — não é escopo de `src/formatar.js`/`testar.mjs`, mas fica registrado como não coberto por esta revisão.