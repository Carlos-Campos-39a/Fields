#!/usr/bin/env bash
# Checkpoint local: o que um CI faria, rodado pelo proprio agente antes do PR.
#
# Passando tudo, grava um selo em .git/ com o SHA testado. O hook
# .claude/hooks/pr-gate.py so deixa abrir ou mergear PR com um selo desse SHA.
#
#   scripts/checkpoint.sh           roda tudo e grava o selo
#   scripts/checkpoint.sh --status  diz se o HEAD atual tem selo valido

set -uo pipefail

RAIZ="$(git rev-parse --show-toplevel)"
cd "$RAIZ" || exit 2
GIT_DIR="$(git rev-parse --absolute-git-dir)"
SELO="$GIT_DIR/checkpoint-ok.json"
RELATORIO="$GIT_DIR/checkpoint-report.md"
BASE="${CHECKPOINT_BASE:-origin/main}"

if [ "${1:-}" = "--status" ]; then
    exec python3 "$RAIZ/.claude/hooks/pr-gate.py" --status
fi

rm -f "$SELO"
HEAD_SHA="$(git rev-parse HEAD)"
TMP="$(mktemp -d)"
trap limpar EXIT

# passo <ordem> <nome> <comando...>. Pode ir para o fundo com &: cada passo
# escreve so no proprio arquivo, e a ordem do relatorio vem do numero.
passo() {
    local ordem="$1" nome="$2" inicio res; shift 2
    inicio=$(date +%s)
    if "$@" >"$TMP/$ordem.log" 2>&1; then res="ok"; else res="**FALHOU**"; fi
    echo "| $nome | $res | $(($(date +%s) - inicio))s |" >"$TMP/$ordem.linha"
    if [ "$res" = "ok" ]; then
        printf '== %s: ok\n' "$nome"
    else
        printf '\n== %s: FALHOU\n%s\n\n' "$nome" "$(tail -n 60 "$TMP/$ordem.log")"
    fi
}

arvore_limpa() {
    local sujo
    sujo="$(git status --porcelain)"
    if [ -n "$sujo" ]; then
        echo "Ha mudancas sem commit. O selo vale para um commit, entao commite antes:"
        echo "$sujo"
        return 1
    fi
}

em_dia_com_a_base() {
    git fetch --quiet origin "${BASE#origin/}" || echo "aviso: fetch falhou, usando $BASE local"
    if ! git merge-base --is-ancestor "$BASE" HEAD; then
        echo "O branch nao contem o $BASE atual. Rode: git merge $BASE"
        return 1
    fi
}

# --- Postgres descartavel ----------------------------------------------------
# Sem TEST_DATABASE_URL os testes de integracao sao PULADOS e a suite fica verde
# sem ter tocado no banco. Aqui sobe um cluster vazio so para esta rodada.
PG_BIN="" PG_COMO=() PG_CONTAINER=""

limpar() {
    [ -n "$PG_BIN" ] && "${PG_COMO[@]}" "$PG_BIN/pg_ctl" -D "$TMP/pg/dados" -m immediate stop >/dev/null 2>&1
    [ -n "$PG_CONTAINER" ] && docker rm -f "$PG_CONTAINER" >/dev/null 2>&1
    rm -rf "$TMP"
}

subir_postgres() {
    if [ -n "${TEST_DATABASE_URL:-}" ]; then
        echo "usando a TEST_DATABASE_URL do ambiente"
        return 0
    fi
    local porta bin
    porta="$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')"
    bin="$(dirname "$(command -v initdb || ls /usr/lib/postgresql/*/bin/initdb 2>/dev/null | tail -n 1)")"
    if [ -x "$bin/initdb" ]; then
        mkdir "$TMP/pg"
        if [ "$(id -u)" = 0 ]; then # o Postgres se recusa a rodar como root
            PG_COMO=(runuser -u postgres --)
            chmod 711 "$TMP" && chown postgres "$TMP/pg" || return 1
        fi
        "${PG_COMO[@]}" "$bin/initdb" -D "$TMP/pg/dados" -U postgres -A trust -E UTF8 || return 1
        PG_BIN="$bin"
        "${PG_COMO[@]}" "$bin/pg_ctl" -D "$TMP/pg/dados" -l "$TMP/pg/log" -w \
            -o "-p $porta -k $TMP/pg -c listen_addresses=127.0.0.1 -c fsync=off" start || return 1
    elif docker info >/dev/null 2>&1; then
        PG_CONTAINER="$(docker run -d --rm -e POSTGRES_HOST_AUTH_METHOD=trust \
            -p "127.0.0.1:$porta:5432" postgres:16-alpine)" || return 1
        # -h: durante o init a imagem so responde pelo socket, e ainda vai reiniciar.
        for _ in $(seq 30); do
            docker exec "$PG_CONTAINER" pg_isready -h 127.0.0.1 -U postgres && break
            sleep 1
        done
    else
        echo "Sem Postgres para os testes de integracao. Instale o Postgres, ligue o Docker"
        echo "ou defina TEST_DATABASE_URL com um banco de TESTE (nunca o de producao)."
        return 1
    fi
    export TEST_DATABASE_URL="postgres://postgres@127.0.0.1:$porta/postgres"
}

backend() {
    cd fields/backend && npm ci --silent || return 1
    npm test >"$TMP/backend.tap" 2>&1
    local rc=$?
    grep -E '^ *not ok' -A 25 "$TMP/backend.tap"
    tail -n 9 "$TMP/backend.tap"
    [ "$rc" -eq 0 ] || return "$rc"
    grep -qE '^(#|ℹ) skipped 0$' "$TMP/backend.tap" || { echo "Ha teste pulado: a suite nao foi inteira."; return 1; }
}
frontend() { (cd fields/frontend && npm ci --silent && npm test && npm run build); }
mcp() { (cd fields/mcp && npm ci --silent && npm test); }

TOTAL_DE_PASSOS=6
passo 1 "arvore limpa" arvore_limpa
passo 2 "em dia com ${BASE}" em_dia_com_a_base
passo 3 "Postgres de teste" subir_postgres
passo 4 "backend (com integracao)" backend &
passo 5 "frontend (testes + build)" frontend &
passo 6 "mcp" mcp &
wait

ARQUIVOS_DE_CODIGO=('*.js' '*.jsx' '*.mjs')
SUPRESSOES='\b(test|it|describe)\.(skip|only|todo)\b|\bskip: *(true|"|'"'"')|eslint-disable|@ts-ignore|@ts-expect-error'

# Atalhos que deixam o checkpoint verde sem o codigo estar certo. Nao reprovam
# sozinhos, mas vao para o relatorio e precisam de justificativa no PR.
AVISOS="$(git diff "$BASE"...HEAD -- "${ARQUIVOS_DE_CODIGO[@]}" 2>/dev/null \
    | grep -E '^\+[^+]' | grep -E "$SUPRESSOES" || true)"

{
    echo "### Checkpoint local"
    echo
    echo "Commit \`${HEAD_SHA:0:10}\` sobre \`$BASE\` \`$(git rev-parse --short=10 "$BASE" 2>/dev/null)\`"
    echo
    echo "| Passo | Resultado | Tempo |"
    echo "| --- | --- | --- |"
    cat "$TMP"/*.linha
    if [ -n "$AVISOS" ]; then
        printf '\n**Supressoes adicionadas neste branch (justificar):**\n\n```diff\n%s\n```\n' "$AVISOS"
    fi
} >"$RELATORIO"

echo
cat "$RELATORIO"
echo

# Conta os "ok" em vez de procurar falha: passo que morreu sem escrever tambem reprova.
if [ "$(cat "$TMP"/*.linha | grep -c '| ok |')" -ne "$TOTAL_DE_PASSOS" ]; then
    echo "CHECKPOINT REPROVADO. Corrija a causa e rode de novo; nenhum selo foi gravado."
    exit 1
fi
if [ "$(git rev-parse HEAD)" != "$HEAD_SHA" ] || [ -n "$(git status --porcelain)" ]; then
    echo "CHECKPOINT REPROVADO: o commit ou a arvore mudaram durante os testes."
    git status --short
    exit 1
fi

python3 - "$SELO" "$HEAD_SHA" "$(git rev-parse "$BASE")" <<'PY'
import json, sys, time
json.dump({"sha": sys.argv[2], "base_sha": sys.argv[3], "at": int(time.time())}, open(sys.argv[1], "w"))
PY
echo "CHECKPOINT APROVADO para ${HEAD_SHA:0:10}. Relatorio para colar no PR: $RELATORIO"
