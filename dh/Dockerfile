FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DEFAULT_TIMEOUT=300 \
    DH_WORKSPACE_ROOT=/srv/fred/data/workspaces \
    DSH_HOME=/srv/fred/dh \
    DH_LISTEN_PORT=8090

RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN pip install --retries 5 --timeout 300 deepseek-harness-sdk

WORKDIR /app
COPY server.py /app/server.py

EXPOSE 8090
CMD ["python", "/app/server.py"]
