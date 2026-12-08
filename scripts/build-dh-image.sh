#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
IMAGE="${DH_IMAGE:-fred-dh:0.1.0}"
docker build -t "$IMAGE" -f dh/Dockerfile dh
printf 'imagem construída: %s\n' "$IMAGE"
