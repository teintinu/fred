#!/usr/bin/env bash
#
# Constrói a imagem de runtime do Fred com git e a importa no containerd do
# control plane. O bundle da aplicação continua vindo de /srv/fred.
#
# Uso: ./scripts/build-runtime-image.sh
#
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

SERVER_USER="${SERVER_USER:-root}"
SERVER_HOST="${SERVER_HOST:-srv1550081.hstgr.cloud}"
IMAGE="${IMAGE:-fred-runtime:1.3-git}"
PLATFORM="${PLATFORM:-linux/amd64}"
BUILD_DIR="${BUILD_DIR:-build}"

log() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
fail() { printf '\033[1;31m[erro] %s\033[0m\n' "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || fail "docker não encontrado."
mkdir -p "$BUILD_DIR"

log "Construindo $IMAGE com git para $PLATFORM"
docker build --platform "$PLATFORM" -f deploy/Dockerfile.runtime -t "$IMAGE" deploy
docker image inspect "$IMAGE" --format 'arquitetura: {{.Os}}/{{.Architecture}}' 

log "Empacotando a imagem"
docker save "$IMAGE" | gzip > "$BUILD_DIR/fred-runtime.tar.gz"
ls -lh "$BUILD_DIR/fred-runtime.tar.gz"

log "Enviando para $SERVER_HOST"
scp -o BatchMode=yes -o ConnectTimeout=20 "$BUILD_DIR/fred-runtime.tar.gz" "$SERVER_USER@$SERVER_HOST:/tmp/fred-runtime.tar.gz"

log "Importando no containerd (namespace k8s.io)"
ssh -T -o BatchMode=yes -o ConnectTimeout=20 "$SERVER_USER@$SERVER_HOST" \
  "/usr/local/bin/k3s ctr -n k8s.io images import /tmp/fred-runtime.tar.gz && rm -f /tmp/fred-runtime.tar.gz"

log "Imagem disponível: $IMAGE"
