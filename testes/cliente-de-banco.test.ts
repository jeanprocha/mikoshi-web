import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// O cliente `mariadb` da web nunca lê a configuração do usuário (revisão de ataque, dez/2026). Um agente roda com o mesmo usuário do
// sistema e pode escrever `~/.my.cnf`; `--defaults-extra-file` SOMA a ele (um `init-command` rodaria sem guarda), `--defaults-file`
// o substitui. A prova com o banco de verdade (um MariaDB 10.6 em contêiner) mora em `mikoshi/scripts/testar-cliente-de-banco.mjs`;
// aqui fica a guarda de que nenhuma chamada do cliente na web volta para a forma antiga.

const fonte = (arquivo: string) =>
  readFileSync(new URL(`../servidor/${arquivo}`, import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => !/^\s*(?:\/\/|\*|\/\*)/.test(l))
    .join('\n')

for (const arquivo of ['banco.ts', 'console-banco.ts']) {
  test(`${arquivo}: o cliente de banco recebe --defaults-file e fecha MYSQL_HOME e o login file`, () => {
    const codigo = fonte(arquivo)
    assert.equal(/defaults-extra-file/.test(codigo), false, 'nenhuma chamada pode usar --defaults-extra-file')
    assert.match(codigo, /rodar\(cli, \[`--defaults-file=\$\{arq\}`,/, '--defaults-file é o primeiro argumento do cliente')
    assert.match(codigo, /MYSQL_HOME: pasta/)
    assert.match(codigo, /MYSQL_TEST_LOGIN_FILE/)
  })
}
