#!/usr/bin/env python3
"""Hook PreToolUse: sem checkpoint aprovado, nao abre nem mergeia PR.

O repositorio nao tem CI. Quem garante que o PR foi testado e o selo que
`scripts/checkpoint.sh` grava em .git/ quando tudo passa. Este hook barra:

  * abrir PR   -- se o HEAD nao tem selo ou nao foi enviado ao remoto;
  * mergear PR -- se o commit na ponta do PR nao e o do selo, ou se a main
                  andou depois do selo (o teste nao viu o que vai ser mergeado).

Saida 2 bloqueia a chamada e devolve o stderr ao agente.
Escape para humano: PR_GATE_OFF=1 no ambiente da sessao (um prefixo no comando
Bash do agente nao chega aqui).
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys

BASE = os.environ.get("CHECKPOINT_BASE", "origin/main")

GH_PR = re.compile(r"\bgh\s+pr\s+(create|merge)\b")
API_MERGE = re.compile(r"\bgh\s+api\b.*?/pulls/(\d+)/(?:merge|ccr/auto_merge)\b", re.S)
API_CREATE = re.compile(r"\bgh\s+api\b.*?repos/[^/\s'\"]+/[^/\s'\"]+/pulls(?=[\s'\"]|$)", re.S)
API_ESCREVE = re.compile(r"(?:^|\s)(?:-f|-F|--field|--raw-field|--input)\b|(?:-X|--method)[\s=]*POST", re.I)
API_GET = re.compile(r"(?:-X|--method)[\s=]*GET", re.I)
PR_NUM = re.compile(r"\bgh\s+pr\s+merge\s+(?:-\S+\s+)*(\d+)")
REPO_NA_URL = re.compile(r"repos/([^/\s'\"]+/[^/\s'\"]+)/pulls")


def git(*args: str) -> str:
    return subprocess.run(["git", *args], capture_output=True, text=True, timeout=30).stdout.strip()


def classifica(payload: dict) -> tuple[str | None, str | None, str | None]:
    """Devolve (acao, numero_do_pr, repo) -- acao e 'create', 'merge' ou None."""
    tool = payload.get("tool_name", "")
    entrada = payload.get("tool_input") or {}
    if tool.startswith("mcp__"):
        repo = f"{entrada.get('owner')}/{entrada.get('repo')}" if entrada.get("owner") else None
        numero = entrada.get("pullNumber") or entrada.get("pull_number")
        if tool.endswith("create_pull_request"):
            return "create", None, repo
        if tool.endswith(("merge_pull_request", "enable_pr_auto_merge")):
            return "merge", str(numero) if numero else None, repo
        return None, None, None
    cmd = entrada.get("command", "")
    repo = (REPO_NA_URL.search(cmd) or [None, None])[1]
    if m := API_MERGE.search(cmd):
        return "merge", m.group(1), repo
    if m := GH_PR.search(cmd):
        numero = PR_NUM.search(cmd)
        return m.group(1), numero.group(1) if numero else None, repo
    if API_CREATE.search(cmd) and API_ESCREVE.search(cmd) and not API_GET.search(cmd):
        return "create", None, repo
    return None, None, None


def selo() -> dict | None:
    try:
        with open(os.path.join(git("rev-parse", "--absolute-git-dir"), "checkpoint-ok.json")) as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def repo_local() -> str:
    url = git("remote", "get-url", "origin")
    m = re.search(r"[:/]([^/:]+/[^/]+?)(?:\.git)?/?$", url)
    return m.group(1).lower() if m else ""


def ponta_do_pr(repo: str, numero: str) -> str | None:
    try:
        r = subprocess.run(
            ["gh", "api", f"repos/{repo}/pulls/{numero}", "--jq", ".head.sha"],
            capture_output=True, text=True, timeout=30,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    sha = r.stdout.strip()
    return sha if r.returncode == 0 and re.fullmatch(r"[0-9a-f]{40}", sha) else None


def problemas(acao: str, numero: str | None) -> list[str]:
    erros: list[str] = []
    head = git("rev-parse", "HEAD")
    marca = selo()
    if not marca:
        return ["Nao ha checkpoint aprovado. Rode scripts/checkpoint.sh e corrija o que falhar."]
    if git("status", "--porcelain"):
        erros.append("Ha mudancas sem commit: o que esta no disco nao e o que foi testado.")
    if marca["sha"] != head:
        erros.append(
            f"O checkpoint aprovou {marca['sha'][:10]}, mas o HEAD e {head[:10]}. "
            "Todo commit novo pede checkpoint novo."
        )
    branch = git("rev-parse", "--abbrev-ref", "HEAD")
    if git("rev-parse", "--verify", "--quiet", f"origin/{branch}") != head:
        erros.append(f"O HEAD nao esta em origin/{branch}. De push antes.")
    if acao == "merge":
        if numero and (ponta := ponta_do_pr(repo_local(), numero)) and ponta != marca["sha"]:
            erros.append(
                f"A ponta do PR #{numero} e {ponta[:10]}, nao o commit aprovado "
                f"({marca['sha'][:10]}). Faca checkout do branch do PR e rode o checkpoint nele."
            )
        subprocess.run(
            ["git", "fetch", "--quiet", "origin", BASE.removeprefix("origin/")],
            capture_output=True, timeout=60, check=False,
        )
        if git("rev-parse", BASE) != marca.get("base_sha"):
            erros.append(
                f"A {BASE} andou depois do checkpoint. Rode git merge {BASE}, "
                "o checkpoint de novo, e de push."
            )
    return erros


def main() -> int:
    if len(sys.argv) > 1 and sys.argv[1] == "--status":
        erros = problemas("merge", None)
        print("\n".join(erros) if erros else "Checkpoint valido para o HEAD atual.")
        return 1 if erros else 0

    if os.environ.get("PR_GATE_OFF") == "1":
        return 0
    try:
        payload = json.load(sys.stdin)
    except ValueError:
        return 0
    acao, numero, repo = classifica(payload)
    if not acao:
        return 0
    os.chdir(os.environ.get("CLAUDE_PROJECT_DIR") or payload.get("cwd") or ".")
    # PR de outro repositorio (a sessao pode ter varios): nao e assunto deste gate.
    if repo and repo.lower() != repo_local():
        return 0
    erros = problemas(acao, numero)
    if not erros:
        return 0
    verbo = "abrir" if acao == "create" else "mergear"
    print(f"PR GATE: nao da para {verbo} o PR ainda.", file=sys.stderr)
    for erro in erros:
        print(f"  - {erro}", file=sys.stderr)
    print("Veja a skill pr-checkpoint. Nao contorne o gate: corrija a causa.", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
