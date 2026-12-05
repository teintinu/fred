#!/usr/bin/env bash
#
# Deploy manual do Fred em fred.teintinu.com.
#
# REGRAS
#   a) Rode apenas à mão. Nada aqui é chamado por merge ou por pipeline.
#   b) O script nunca executa git, commit, push, tag ou release.
#   c) Ele constrói, envia o bundle, aplica o manifesto, reinicia e verifica.
#
# Uso:
#   ./scripts/deploy-k8s.sh                # build, envio, apply e verificação
#   ./scripts/deploy-k8s.sh --dry-run      # build e empacotamento, sem enviar
#   ./scripts/deploy-k8s.sh --skip-build   # reaproveita build/ existente
#   ./scripts/deploy-k8s.sh --version v0.4.0-alpha.4
#
# Variáveis opcionais:
#   SERVER_HOST      host do control plane   (srv1550081.hstgr.cloud)
#   SERVER_USER      usuário SSH             (root)
#   REMOTE_DIR       diretório do bundle     (/srv/fred)
#   NAMESPACE        namespace Kubernetes    (fred)
#   DEPLOYMENT       deployment da app       (fred)
#   SITE_URL         URL de verificação      (https://fred.teintinu.com)
#   SSH_MODE         direct ou container     (direct)
#   SSH_CONTAINER    container do gerenciador (teintinu-net-app-1)
#   SSH_KEY          chave dentro do container (/data/ssh/id_ed25519)
#   MANIFEST         manifesto               (deploy/kubernetes.yaml)
#   SECRET_FILE      segredos locais         (.fred-secrets.env)
#
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

SERVER_USER="${SERVER_USER:-root}"
SERVER_HOST="${SERVER_HOST:-srv1550081.hstgr.cloud}"
REMOTE_DIR="${REMOTE_DIR:-/srv/fred}"
NAMESPACE="${NAMESPACE:-fred}"
DEPLOYMENT="${DEPLOYMENT:-fred}"
SITE_URL="${SITE_URL:-https://fred.teintinu.com}"
SSH_MODE="${SSH_MODE:-direct}"
SSH_CONTAINER="${SSH_CONTAINER:-teintinu-net-app-1}"
SSH_KEY="${SSH_KEY:-/data/ssh/id_ed25519}"
MANIFEST="${MANIFEST:-deploy/kubernetes.yaml}"
SECRET_FILE="${SECRET_FILE:-.fred-secrets.env}"
BUILD_DIR="${BUILD_DIR:-build}"
VERSION=""

dry_run=false
skip_build=false

while [ "$#" -gt 0 ]; do
  case "$1" in
    --dry-run) dry_run=true ;;
    --skip-build) skip_build=true ;;
    --version=*) VERSION="${1#--version=}" ;;
    --version) shift; VERSION="${1:-}" ;;
    -h|--help) sed -n '2,40p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Argumento desconhecido: $1 (use --help)" >&2; exit 2 ;;
  esac
  shift
done

log() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m[aviso] %s\033[0m\n' "$*"; }
fail() { printf '\033[1;31m[erro] %s\033[0m\n' "$*" >&2; exit 1; }

remote() {
  if [ "$SSH_MODE" = "container" ]; then
    docker exec "$SSH_CONTAINER" ssh -T \
      -o BatchMode=yes -o StrictHostKeyChecking=yes \
      -o UserKnownHostsFile=/data/ssh/known_hosts \
      -o ConnectTimeout=20 \
      -i "$SSH_KEY" "$SERVER_USER@$SERVER_HOST" "$@"
  else
    ssh -T -o BatchMode=yes -o ConnectTimeout=20 "$SERVER_USER@$SERVER_HOST" "$@"
  fi
}

upload() {
  local local_file="$1" remote_path="$2"
  if [ "$SSH_MODE" = "container" ]; then
    docker exec -i "$SSH_CONTAINER" sh -c "cat | ssh -T \
      -o BatchMode=yes -o StrictHostKeyChecking=yes \
      -o UserKnownHostsFile=/data/ssh/known_hosts \
      -o ConnectTimeout=20 -i '$SSH_KEY' '$SERVER_USER@$SERVER_HOST' 'cat > \"$remote_path\"'" < "$local_file"
  else
    ssh -T -o BatchMode=yes -o ConnectTimeout=20 \
      "$SERVER_USER@$SERVER_HOST" "cat > '$remote_path'" < "$local_file"
  fi
}

require() {
  command -v "$1" >/dev/null 2>&1 || fail "Comando obrigatório não encontrado: $1"
}

log "Pré-requisitos"
require bun
require tar
require curl
require kubectl
require openssl
[ -f "$MANIFEST" ] || fail "Manifesto não encontrado: $MANIFEST"
if [ "$SSH_MODE" = "container" ]; then
  require docker
  docker inspect "$SSH_CONTAINER" >/dev/null 2>&1 || \
    fail "Container '$SSH_CONTAINER' não está rodando. Use SSH_MODE=direct."
else
  require ssh
fi

if [ -z "$VERSION" ]; then
  if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    VERSION="$(git describe --tags --always --dirty 2>/dev/null || true)"
  fi
  VERSION="${VERSION:-v0.4.0}"
fi

if [ "$skip_build" = false ]; then
  log "Construindo o servidor (bun build)"
  rm -rf "$BUILD_DIR"
  mkdir -p "$BUILD_DIR"
  bun build src/server.ts --target=bun --outfile="$BUILD_DIR/server.js"
  log "Copiando o shell PWA"
  cp -R public "$BUILD_DIR/public"
  log "Empacotando o bundle"
  tar czf "$BUILD_DIR/fred-app.tgz" -C "$BUILD_DIR" server.js public
else
  log "Build ignorado (--skip-build)"
  [ -f "$BUILD_DIR/fred-app.tgz" ] || fail "Sem $BUILD_DIR/fred-app.tgz; rode sem --skip-build."
fi

ls -lh "$BUILD_DIR/fred-app.tgz"

if [ "$dry_run" = true ]; then
  log "Dry-run: nada foi enviado e o cluster não foi alterado."
  exit 0
fi

log "Preparando segredos locais ($SECRET_FILE)"
if [ ! -f "$SECRET_FILE" ]; then
  umask 077
  {
    printf 'FRED_ACCESS_CODE=%s\n' "$(openssl rand -base64 24 | tr -d '\n')"
    printf 'FRED_SESSION_SECRET=%s\n' "$(openssl rand -base64 48 | tr -d '\n')"
    printf 'FRED_SECRETS_KEY=%s\n' "$(openssl rand -base64 48 | tr -d '\n')"
  } > "$SECRET_FILE"
  warn "Segredos criados em $SECRET_FILE. Guarde e não comite."
fi
set -a
. "$SECRET_FILE"
set +a
[ -n "${FRED_ACCESS_CODE:-}" ] || fail "FRED_ACCESS_CODE ausente em $SECRET_FILE."
[ -n "${FRED_SESSION_SECRET:-}" ] || fail "FRED_SESSION_SECRET ausente em $SECRET_FILE."

RUNTIME_IMAGE="$(awk '/^[[:space:]]*image: fred-runtime:/{print $2}' "$MANIFEST" | head -1)"
if [ -n "$RUNTIME_IMAGE" ]; then
  if ! remote "/usr/local/bin/k3s ctr -n k8s.io images ls -q | grep -Fq '$RUNTIME_IMAGE'"; then
    fail "Imagem $RUNTIME_IMAGE ausente no nó. Rode scripts/build-runtime-image.sh antes do deploy."
  fi
fi

log "Preparando diretórios no control plane ($REMOTE_DIR)"
remote "mkdir -p '$REMOTE_DIR/data' && chown -R 1000:1000 '$REMOTE_DIR/data' && chmod 750 '$REMOTE_DIR/data'"

log "Enviando o bundle para $SERVER_USER@$SERVER_HOST:$REMOTE_DIR"
upload "$BUILD_DIR/fred-app.tgz" "$REMOTE_DIR/fred-app.tgz"
remote "chmod 644 '$REMOTE_DIR/fred-app.tgz'"

log "Garantindo o namespace $NAMESPACE"
kubectl_remote() { remote "/usr/local/bin/k3s kubectl $*"; }
kubectl_remote "apply -f -" <<'YAML'
apiVersion: v1
kind: Namespace
metadata:
  name: fred
YAML

log "Criando ou atualizando o Secret fred-env"
SECRET_TMP="$BUILD_DIR/fred-secret.yaml"
SECRET_ARGS=(
  create secret generic fred-env
  --namespace "$NAMESPACE"
  --from-literal=FRED_ACCESS_CODE="$FRED_ACCESS_CODE"
  --from-literal=FRED_SESSION_SECRET="$FRED_SESSION_SECRET"
  --from-literal=FRED_SECRETS_KEY="${FRED_SECRETS_KEY:-$FRED_SESSION_SECRET}"
  --dry-run=client
  -o yaml
)
for optional in FRED_OPENHANDS_URL DEEPSEEK_API_KEY OPENAI_API_KEY GEMINI_API_KEY XAI_API_KEY GITHUB_TOKEN GITHUB_OAUTH_CLIENT_ID GITHUB_OAUTH_CLIENT_SECRET GITHUB_OAUTH_CALLBACK_URL GITLAB_TOKEN LINEAR_API_KEY JIRA_BASE_URL JIRA_EMAIL JIRA_API_TOKEN; do
  value="${!optional:-}"
  if [ -n "$value" ]; then
    SECRET_ARGS+=(--from-literal="$optional=$value")
  fi
done
kubectl "${SECRET_ARGS[@]}" > "$SECRET_TMP"
upload "$SECRET_TMP" "$REMOTE_DIR/fred-secret.yaml"
kubectl_remote "apply -f '$REMOTE_DIR/fred-secret.yaml'"
remote "rm -f '$REMOTE_DIR/fred-secret.yaml'"
rm -f "$SECRET_TMP"

log "Aplicando $MANIFEST em $NAMESPACE"
upload "$MANIFEST" "$REMOTE_DIR/kubernetes.yaml"
kubectl_remote "apply -f '$REMOTE_DIR/kubernetes.yaml'"

log "Aplicando versão $VERSION"
kubectl_remote "-n '$NAMESPACE' set env deployment/'$DEPLOYMENT' APP_VERSION='$VERSION' >/dev/null"

log "Reiniciando deployment/$DEPLOYMENT para extrair o bundle novo"
kubectl_remote "-n '$NAMESPACE' rollout restart deployment/'$DEPLOYMENT' >/dev/null"

log "Aguardando o rollout"
kubectl_remote "-n '$NAMESPACE' rollout status deployment/'$DEPLOYMENT' --timeout=300s"

log "Verificando $SITE_URL/health"
code="000"
for attempt in $(seq 1 40); do
  code="$(curl -sS -o /dev/null -m 10 -w '%{http_code}' "$SITE_URL/health" || true)"
  [ "$code" = "200" ] && break
  sleep 5
done
if [ "$code" != "200" ]; then
  fail "Verificação falhou: $SITE_URL/health respondeu $code. Veja kubectl -n $NAMESPACE logs deploy/$DEPLOYMENT"
fi

log "Verificando $SITE_URL/ready"
ready_code="000"
for attempt in $(seq 1 18); do
  ready_code="$(curl -sS -o /dev/null -m 10 -w '%{http_code}' "$SITE_URL/ready" || true)"
  [ "$ready_code" = "200" ] && break
  sleep 5
done
[ "$ready_code" = "200" ] || fail "Readiness respondeu $ready_code. Veja kubectl -n $NAMESPACE logs deploy/$DEPLOYMENT"

log "Deploy concluído: $SITE_URL"
log "Código de acesso do PO: $FRED_ACCESS_CODE"
warn "O código também está em $SECRET_FILE. Não comite esse arquivo."
