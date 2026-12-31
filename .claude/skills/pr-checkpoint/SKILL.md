---
name: pr-checkpoint
description: Roda o checkpoint local (lint, testes, build, main em dia) que substitui o CI neste repositorio. Use SEMPRE antes de abrir um PR, antes de mergear um PR, depois de qualquer commit novo num branch com PR aberto, ou quando o hook "PR GATE" bloquear uma chamada.
---

# Checkpoint de PR

Este repositório não tem CI: o GitHub Actions está limitado. Quem abre o PR é quem prova que ele
está verde, e a prova é o selo que `scripts/checkpoint.sh` grava. O hook `.claude/hooks/pr-gate.py`
bloqueia abrir ou mergear PR sem um selo do commit exato.

## Antes de abrir o PR

1. Commite tudo. O selo vale para um commit, não para o que está no disco.
2. Traga a main: `git fetch origin main && git merge origin/main`. Resolva conflitos agora.
3. Rode `scripts/checkpoint.sh`. Leva menos de um minuto.
4. Se reprovar: leia a saída, corrija a causa, commite, rode de novo. Repita até aprovar.
5. Revise o próprio diff com olhar de revisor: `git diff origin/main...HEAD`. Procure o que os
   testes não pegam: comportamento novo sem teste, segredo ou
   `.env` commitado, migração de dado que não aguenta rodar duas vezes (ela roda no boot), tela nova
   sem tratamento de erro, mudança em contrato usado pelo Les Chats ou pelo MCP feita só de um lado. Se a mudança for grande, rode `/code-review`. Correção gera commit
   novo, e commit novo pede checkpoint novo.
6. `git push -u origin <branch>`.
7. Abra o PR e cole o conteúdo de `.git/checkpoint-report.md` no corpo, abaixo da descrição. Se o
   relatório listar supressões adicionadas, justifique cada uma no PR.

## Antes de mergear

1. Esteja no branch do PR, sem mudança pendente.
2. Rode `scripts/checkpoint.sh --status`. Se disser que está válido, pode mergear.
3. Se a main andou desde o checkpoint: `git merge origin/main`, checkpoint de novo, push, e
   atualize o relatório no corpo do PR. Dois PRs verdes separados podem quebrar juntos.
4. Mergeie. O Railway só troca a versão no ar depois de `/api/health` responder 200, então um boot
   quebrado não derruba a produção, mas também não publica: confira se o deploy concluiu.

Só mergeie PR que você mesmo abriu nesta tarefa, ou que o usuário mandou mergear.

## O que não fazer

- Não marque teste com `skip`/`xfail`, não apague teste, não afrouxe um assert e não adicione
  `# noqa` ou `@ts-ignore` para ficar verde. Se o teste está errado, conserte o teste e explique
  no PR por que estava errado.
- Não edite `checkpoint.sh`, `pr-gate.py` nem `.claude/settings.json` no mesmo PR de uma mudança
  de produto. Mudança no gate vai em PR próprio, pedido pelo usuário.
- Não escreva o selo à mão e não procure outro caminho para criar ou mergear o PR.
- Se uma falha não tem relação com a sua mudança (teste instável, registro fora do ar), pare e
  conte ao usuário com a saída do erro. Não mergeie no vermelho.

## Quando o checkpoint não roda

- `npm ci` falhando por rede: tente de novo uma vez; persistindo, avise.
- "Sem Postgres": instale o Postgres, ligue o Docker ou defina `TEST_DATABASE_URL` com um banco de
  teste. Nunca aponte para o de produção, e não remova o passo: sem banco os testes de integração
  são pulados em silêncio.
- Mudança só de documentação também passa pelo checkpoint: é rápido e mantém a regra simples.
