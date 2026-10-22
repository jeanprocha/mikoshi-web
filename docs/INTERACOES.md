# Interações com o Jean: o que cada pedido mostra e aceita

Status: aceita (2026-10-22)

Todo pedido da Arquiteta ao Jean abre na **gaveta de documentos**, numa aba própria na frente dos arquivos. A
aba tem o nome do tipo ("SPEC para aprovar", "Comando no servidor"…). Na mesa fica só o aviso "Esperando você", que
leva até ela. A gaveta abre sozinha quando chega um pedido novo. Quando ele é respondido, a aba some.

A resposta vira um arquivo na VPS, `sessoes/arq-<apelido>.resposta.json`, no formato `{ id, texto, aprovado? }`. A
ponte da Arquiteta espera esse arquivo, e o processo dela fica de pé até a resposta chegar.

## Os tipos

| Tipo (`pergunta.tipo`) | Aba | O que mostra | Ações | Comentário | O que a Arquiteta recebe |
|---|---|---|---|---|---|
| `gate-spec` | SPEC para aprovar | objetivo, escopo (dentro/fora), critérios C1…Cn, decisões dela, o que leu e o que não verificou, o pedido como o Jean escreveu | **Aprovar SPEC** · **Devolver com comentário** | opcional para aprovar; **obrigatório** para devolver | `aprovado: true` (texto "Aprovado pela tela." sem comentário) ou `aprovado: false` com o comentário; a devolução volta ao discovery |
| `gate-plano` | Plano para aprovar | as fases (nome, teste, "atende", ambiente quando é o caso), teste final, critérios de aceite, decisões | **Aprovar plano** · **Devolver** | idem | idem; a aprovação troca o modelo da condução |
| `gate-plano` com `spec` | SPEC e plano para aprovar | a SPEC curta e o plano juntos (SPEC trivial) | **Aprovar SPEC e plano** · **Devolver** | idem | idem, uma aprovação vale para as duas |
| `gate-merge` | Merge na base | por repositório: branch → base, os commits, os documentos da base da verdade que mudam, o roteiro de teste, o preview quando há | **Fazer o merge** · **Devolver** | idem | aprovado: merge fast-forward; devolvido: a atividade continua aberta |
| `gate-conclusao` | Concluir a atividade | o resultado, o porquê de não haver merge, o roteiro para conferir | **Concluir** · **Devolver** | idem | aprovado: fecha e arquiva; devolvido: continua aberta, com o que o Jean pediu |
| `pergunta` sem opções | Pergunta | o texto | **Enviar resposta** | **obrigatório** (é a resposta) | o texto |
| `pergunta` com opções | Pergunta com opções | o texto e um botão por opção, com o porquê dela; a recomendada vem marcada | **escolher uma opção** (com complemento opcional) · **Enviar só o texto** | opcional com opção; obrigatório sem | `"<rótulo> — <porquê>"`, e `". <complemento>"` se houver; ou só o texto |
| `pergunta` com Executar / Não executar | Comando no servidor | o comando exato, o ambiente e a pasta (ou origem, destino e tamanho, no envio de arquivos) | **Executar** · **Não executar** · **Enviar só o texto** | opcional | só `"Executar — …"` executa; qualquer outra resposta, inclusive o texto solto, **não** executa |
| texto que vira pergunta | Pergunta | o texto com que a Arquiteta terminou o turno numa atividade viva | **Enviar resposta** | obrigatório | o texto reabre a sessão dela |

Fora da gaveta:
- **Aviso** (`.aviso.json`): só informa, não espera resposta. Fica na lista e no projeto.
- **Pergunta solta** (sem atividade viva): é rara desde que a atividade nasce no envio do pedido. Continua no cartão
  do projeto.

## Regras que valem para todos

1. **Devolver sempre diz o porquê.** Um gate não se devolve sem comentário, porque é dele que a Arquiteta parte para
   refazer. A tela recusa antes de enviar.
2. **Uma resposta por pedido.** O servidor recusa a segunda e recusa responder com a sessão parada.
3. **O texto do botão é contrato.** O `executar_no_ambiente` só executa com `"Executar — "` no começo da resposta.
   Mudar o rótulo quebra a trava.
4. **O comentário de aprovação vai junto.** "Aprovado, mas olhe X" chega à Arquiteta como texto da aprovação.

## O que ainda não existe (decisão do Jean)

| Interação | Situação |
|---|---|
| Aprovar com ajuste (aprovar e já pedir uma mudança pequena, sem voltar ao discovery) | hoje é aprovar com comentário; a Arquiteta decide se o comentário pesa |
| Aprovar só algumas fases do plano | não existe; devolver e dizer quais |
| Escolher em quais repositórios fazer o merge | não existe; devolver e dizer quais |
| Cancelar a atividade pela tela | não existe; hoje é devolver um gate pedindo o cancelamento |
| Mandar recado no meio do trabalho, sem pedido aberto | não existe na tela; o arquivo `.recado.json` existe na ponte |
| Escolher mais de uma opção numa pergunta | não existe; uma opção mais o complemento em texto |
