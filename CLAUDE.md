# Fields': orientações para agentes

Três pacotes Node independentes em `fields/`: `backend` (Express + Postgres), `frontend` (React +
Vite) e `mcp` (servidor MCP, projeção do `GET /api/ops` do backend). Visão geral em
`fields/README.md`; variáveis obrigatórias em `fields/backend/.env.example`.

## Comandos

```bash
cd fields/backend && npm ci && npm test     # sem TEST_DATABASE_URL, PULA os testes de integração
cd fields/frontend && npm ci && npm test && npm run build
cd fields/mcp && npm ci && npm test
scripts/checkpoint.sh                       # tudo acima com Postgres descartável; grava o selo do PR
```

Suíte verde com "skipped" maior que zero no backend não prova nada sobre o banco. O checkpoint sobe
um Postgres vazio só para a rodada e reprova se algum teste for pulado.

## PR e merge: não há CI, o checkpoint é seu

O GitHub Actions está limitado, então nenhum check roda no GitHub. O agente que abre o PR roda o
checkpoint localmente e só mergeia com ele aprovado.

- Antes de abrir PR e antes de mergear, siga a skill `pr-checkpoint`.
- `scripts/checkpoint.sh` precisa aprovar o commit exato que vai para o PR. Commit novo, checkpoint
  novo. Main andou, `git merge origin/main` e checkpoint novo.
- O hook `.claude/hooks/pr-gate.py` bloqueia `gh pr create/merge`, as chamadas equivalentes de
  `gh api` e as ferramentas MCP do GitHub sem selo válido. Se ele bloquear, corrija o que ele
  apontou; não contorne.
- Cole o relatório (`.git/checkpoint-report.md`) no corpo do PR.
- Nunca fique verde pulando teste, afrouxando assert ou suprimindo lint.
- Não altere o gate (`scripts/checkpoint.sh`, `.claude/hooks/`, `.claude/settings.json`) junto com
  mudança de produto.

## Convenções

- Código, comentários, commits e PRs em português; commits com prefixo (`feat:`, `fix:`).
- Comportamento novo vem com teste. O que depende de SQL vai em `*_integracao.test.js`.
- Schema e migração de dado rodam no boot (`src/db/`), antes de o servidor abrir a porta.
