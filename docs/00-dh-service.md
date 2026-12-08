# SERVIÇO DEEPSEEK HARNESS

## 1. Papel

O serviço `dh` executa uma sessão do DeepSeek Harness para o Fred.

O Fred coordena; o DH executa. Os dois compartilham:

- o mesmo workspace de trabalho;
- o mesmo home de sessões do DH;
- a mesma chave DeepSeek.

O DH não é exposto publicamente. O Fred o acessa pelo Service interno
`http://dh.fred.svc.cluster.local:8090`.

## 2. Imagem

- imagem: `fred-dh:0.1.0`;
- base: `python:3.12-slim`;
- pacote: `deepseek-harness-sdk`;
- runtime: `python /app/server.py`;
- ferramentas do sistema: `git` e `ca-certificates`;
- porta: `8090`.

Build local:

```sh
scripts/build-dh-image.sh
```

## 3. Kubernetes

Manifesto: `deploy/dh.yaml`.

O Deployment usa:

- namespace `fred`;
- hostPath `/srv/fred`;
- `DH_WORKSPACE_ROOT=/srv/fred/data/workspaces`;
- `DSH_HOME=/srv/fred/dh`;
- `DH_LISTEN_PORT=8090`;
- `DH_MAX_JOBS=2`;
- Secret `dh-env`, chave `token`;
- Secret `fred-env`, chave `DEEPSEEK_API_KEY`.

O hostPath é o mesmo caminho usado pelo Fred. Isso garante que Fred e DH
enxerguem o mesmo repositório, worktree e sessão.

## 4. Execução

O SDK é assíncrono no processo: cada `run` roda em uma thread e tem um ID
próprio.

O wrapper usa o profile `sdk-minimal`, com:

- `cwd` igual ao workspace recebido;
- `dsh_home` compartilhado;
- `session_id` recebido do Fred;
- modelo `deepseek-v4-flash` por padrão;
- provider `deepseek-official`;
- até 49.152 tokens.

O `session_id` é a chave de continuidade. Reutilizar o mesmo workspace, home e
session ID continua a mesma sessão do DH.

## 5. Contrato HTTP

### 5.1 Saúde

```text
GET /health
```

Sem autenticação.

Resposta:

```json
{
  "status": "ok",
  "activeRuns": 0,
  "maxJobs": 2
}
```

### 5.2 Criar execução

```text
POST /v1/runs
Authorization: Bearer <DH_TOKEN>
Content-Type: application/json
```

Corpo:

```json
{
  "workspace": "/srv/fred/data/workspaces/<workspace>/root",
  "sessionId": "sessao-abc",
  "prompt": "Revise product/PRD.md",
  "skill": "texto integral do skill BRAINSTORM"
}
```

Resposta `202`:

```json
{
  "runId": "hex",
  "status": "queued"
}
```

### 5.3 Consultar execução

```text
GET /v1/runs/<runId>
Authorization: Bearer <DH_TOKEN>
```

Resposta:

```json
{
  "id": "hex",
  "workspace": "/srv/fred/...",
  "session_id": "sessao-abc",
  "status": "done",
  "response": "resultado do DH",
  "error": "",
  "created_at": 0,
  "updated_at": 0
}
```

Status possíveis: `queued`, `running`, `done`, `error`.

## 6. Validação

- `workspace` deve ser absoluto;
- precisa existir e ser diretório;
- precisa estar abaixo de `DH_WORKSPACE_ROOT`;
- `sessionId` aceita letras, números, ponto, hífen e sublinhado, até 128
  caracteres;
- `prompt` até 128 mil caracteres;
- `skill` até 32 mil caracteres;
- corpo HTTP até 256 KiB;
- concorrência limitada por `DH_MAX_JOBS`.

## 7. Segurança

- `DH_TOKEN` é obrigatório para iniciar o serviço;
- comparação do token em tempo constante;
- logs não incluem prompt nem chave;
- o serviço não é exposto por Ingress;
- sem token, o processo não sobe;
- o DH roda dentro do mesmo cluster e do mesmo hostPath do Fred.

## 8. Estado da entrega

Implementado:

- wrapper HTTP;
- validação de workspace e sessão;
- execução assíncrona;
- teste unitário do contrato;
- Dockerfile;
- manifesto Kubernetes;
- script de build.

O Deployment esta aplicado no namespace fred, com uma replica Running e
/health respondendo 200.

O Fred coordena o servico por `DH_URL` e `DH_TOKEN`.

O Fred atual ja cria sessoes, envia a fila e consulta a resposta.
