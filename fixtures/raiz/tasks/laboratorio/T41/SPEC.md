# Segunda poda da base de armadilhas do Laboratório

## Objetivo
Reduzir a base de armadilhas do Laboratório ao que ainda faz um agente errar, sem perder o porquê de cada regra que fica. A primeira poda cumpriu o teto de linhas, mas deixou itens que o código ou um teste já dizem.

## O pedido
"O Laboratório merece uma segunda poda, com mais critério."

## Escopo
### Dentro
- ler as armadilhas atuais e marcar as que o código já diz
- apagar as que viraram teste
- juntar as que dizem a mesma coisa
### Fora
- mudar a documentação de produto
- mexer no CLAUDE.md do repositório

## Decisões já tomadas
- o teto é de 120 linhas
- cada armadilha que fica leva uma linha de porquê
- nada de histórico de quando a regra nasceu
- armadilha de ambiente (PATH, fim de linha) fica agrupada no começo

## Como saber que ficou certo
- C1: quando a base for aberta, ela deve ter no máximo 120 linhas (prova: codigo)
- C2: quando uma armadilha ficar, ela deve dizer o porquê numa linha (prova: codigo)
- C3: quando uma armadilha sair, ela deve ter um teste ou um trecho de código que a substitui (prova: codigo)
- C4: quando o diff for revisado, nenhum arquivo fora da base de armadilhas deve ter mudado (prova: codigo)

## Ambiente
tipo: documentacao
porte: pequeno
