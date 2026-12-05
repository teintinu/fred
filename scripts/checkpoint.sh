#!/usr/bin/env bash
#
# Checkpoint de trabalho a cada ~10 minutos.
#
# O que faz:
#   a) valida que não há segredo ou dado de produção no stage;
#   b) adiciona as mudanças, faz commit e push da branch atual;
#   c) garante um Pull Request em modo draft para a branch base;
#   d) registra um comentário de checkpoint no PR existente.
#
# O que NÃO faz:
#   a) não faz merge;
#   b) não marca o PR como pronto;
#   c) não faz deploy;
#   d) não executa force push.
#
# Uso:
#   ./scripts/checkpoint.sh --message "brainstorm: fluxo de aprovação"
#   ./scripts/checkpoint.sh --dry-run
#
set -euo pipefail

BASE="${BASE:-main}"
TITLE="${TITLE:-Fred v6: cockpit voice-first}"
MESSAGE=""
BODY="Checkpoint automático do trabalho em andamento. Documentação consolidada atualizada no idioma da conversa."
DRY_RUN=false

while [ "$#" -gt 0 ]; do
  case "$1" in
    --message=*) MESSAGE="${1#--message=}" ;;
    --message) shift; MESSAGE="${1:-}" ;;
    --title=*) TITLE="${1#--title=}" ;;
    --title) shift; TITLE="${1:-}" ;;
    --base=*) BASE="${1#--base=}" ;;
    --base) shift; BASE="${1:-}" ;;
    --body=*) BODY="${1#--body=}" ;;
    --body) shift; BODY="${1:-}" ;;
    --dry-run) DRY_RUN=true ;;
    -h|--help) sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Argumento desconhecido: $1" >&2; exit 2 ;;
  esac
  shift
done

log() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
fail() { printf '\033[1;31m[erro] %s\033[0m\n' "$*" >&2; exit 1; }

git rev-parse --is-inside-work-tree >/dev/null 2>&1 || fail "Fora de um repositório Git."
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
[ "$BRANCH" != "main" ] && [ "$BRANCH" != "master" ] || \
  fail "Checkpoint não roda na branch principal. Crie uma branch de trabalho."

if [ -z "$MESSAGE" ]; then
  MESSAGE="chore: checkpoint $(date +%H:%M)"
fi

log "Checkpoint em $BRANCH"
git add -A

STAGED="$(git diff --cached --name-only)"
if printf '%s\n' "$STAGED" | grep -Eq '(^|/)(\.env($|\.)|\.fred-secrets\.env|data/|uploads/|node_modules/|build/)'; then
  fail "Há segredo, dado ou artefato proibido no stage. Remova antes do commit."
fi
if printf '%s\n' "$STAGED" | grep -Eq '\.(db|sqlite|db-wal|db-shm)$'; then
  fail "Banco local no stage. Remova antes do commit."
fi

if [ -z "$STAGED" ]; then
  log "Nada para commitar; verificando PR."
else
  if [ "$DRY_RUN" = true ]; then
    log "Dry-run: commit não executado."
    printf '%s\n' "$STAGED" | sed 's/^/  /'
    exit 0
  fi
  git commit -m "$MESSAGE"
fi

if [ "$DRY_RUN" = true ]; then
  exit 0
fi

log "Enviando para origin/$BRANCH"
git push -u origin "$BRANCH"

command -v gh >/dev/null 2>&1 || fail "gh não encontrado."
gh auth status >/dev/null 2>&1 || fail "gh sem autenticação."

PR_JSON="$(gh pr list --head "$BRANCH" --state open --json number,url,isDraft 2>/dev/null || echo '[]')"
PR_NUMBER="$(printf '%s' "$PR_JSON" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d[0]["number"] if d else "")' 2>/dev/null || true)"
PR_URL="$(printf '%s' "$PR_JSON" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d[0]["url"] if d else "")' 2>/dev/null || true)"
PR_DRAFT="$(printf '%s' "$PR_JSON" | python3 -c 'import json,sys; d=json.load(sys.stdin); print("sim" if d and d[0]["isDraft"] else "nao")' 2>/dev/null || true)"

if [ -z "$PR_NUMBER" ]; then
  log "Criando Pull Request em modo draft"
  PR_URL="$(gh pr create --draft --base "$BASE" --head "$BRANCH" --title "$TITLE" --body "$BODY")"
  log "PR criado: $PR_URL"
else
  log "PR existente: $PR_URL"
  if [ "$PR_DRAFT" = "sim" ]; then
    gh pr comment "$PR_NUMBER" --body "Checkpoint $(date -u +%Y-%m-%dT%H:%M:%SZ) em $(git rev-parse --short HEAD): $MESSAGE" >/dev/null
    log "Comentário de checkpoint adicionado ao PR #$PR_NUMBER."
  else
    log "PR não está mais em draft; o PO decide o merge. Nenhum comentário automático."
  fi
fi

log "Lembrete: PR permanece em draft até estar pronto para merge. Nunca faça merge."
