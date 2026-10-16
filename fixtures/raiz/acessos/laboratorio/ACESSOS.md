# laboratorio — acessos (fixture)

Ficha inventada para as fixtures da mikoshi-web, no formato do G.22. Nada aqui existe de verdade.

```json
{
  "tipo": "pessoal",
  "conta": "pessoal",
  "integracoes": {
    "github": { "nivel": "leitura" },
    "vercel": { "nivel": "nenhum" },
    "railway": { "nivel": "nenhum" }
  },
  "deploy": "jean",
  "criar": false
}
```

## Git e GitHub

- Repositório: `https://github.com/exemplo/laboratorio` (fictício), branch principal `main`.
- Clone na VPS: `/home/jean/projetos/laboratorio`.

## Banco de dados

Nenhum: as tarefas vivem num arquivo JSON.

## Servidores, VPN e SSH

Nenhum.

## Tokens e API keys

| O quê | Onde |
|---|---|
| GitHub (leitura) | `~/acessos/_contas/pessoal.env` → `GITHUB_PAT` |
| Chave de teste | `~/acessos/laboratorio/segredos.env` → `CHAVE_DE_TESTE` |
