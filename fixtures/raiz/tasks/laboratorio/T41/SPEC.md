# SPEC — Segunda poda da base de armadilhas

## Objetivo
Reduzir a base de armadilhas do Laboratório ao que ainda faz um agente errar, sem perder o porquê de cada regra que fica.

## Dentro
- ler as armadilhas atuais e marcar as que o código já diz
- apagar as que viraram teste
- juntar as que dizem a mesma coisa

## Fora
- mudar a documentação de produto
- mexer no CLAUDE.md do repositório

## Decisões já tomadas
- o teto é de 120 linhas
- cada armadilha que fica leva uma linha de porquê
- nada de histórico de quando a regra nasceu
- armadilha de ambiente (PATH, line endings) fica agrupada no começo

## Como saber que ficou certo
- C1: quando a base for aberta, ela deve ter no máximo 120 linhas
- C2: quando uma armadilha ficar, ela deve dizer o porquê numa linha
- C3: quando uma armadilha sair, ela deve ter um teste ou um trecho de código que a substitui
- C4: quando o diff for revisado, nenhum arquivo fora da base de armadilhas deve ter mudado

## Riscos
- apagar uma regra que ainda pega alguém: por isso cada saída aponta o teste que a cobre
- a base ficar curta demais e perder o contexto: por isso o piso é de 40 linhas

## Não verificado
- se há armadilhas no CLAUDE.md que repetem as da base
