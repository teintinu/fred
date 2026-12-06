/* ============================================================
   RASCUNHO — MATERIAL LEGADO. SOMENTE LEITURA E SOMENTE SOB PEDIDO EXPLICITO DO PO.
   Este arquivo nao e fonte de verdade do Fred. O conteudo abaixo foi
   preservado como referencia historica do produto anterior (documentacao
   em Markdown, gerada antes da especificacao V6.0).
   Regras:
     a) o agente nao le esta pasta por iniciativa propria;
     b) nao editar, nao citar como contrato e nao copiar Markdown daqui;
     c) a fonte de verdade atual esta em docs/ e AGENTS.md.
   Origem: fred-ws/fred/SPECS.md (clone: github.com/teintinu/fred)
   ============================================================ */

# SPECS — Fred: arquitetura da sala de controle multi-projeto

| Campo | Valor |
|---|---|
| Versão | 2.0 — cockpit multi-projeto |
| Data | 2026-12-03 |
| Status | Alvo do MVP; o que ainda não existe está no [PLAN.md](./PLAN.md) |
| Relação | Produto em [PRD.md](./PRD.md) · execução em [PLAN.md](./PLAN.md) · regras em [AGENTS.md](./AGENTS.md) |
| Idioma | Interface/docs pt-BR; código, API, commits, issues e Gherkin em inglês |

> Este documento descreve **como o Fred é** (estado-alvo do MVP), não o histórico. O ADR
> [`docs/adr/0000-spike-resultados.md`](./docs/adr/0000-spike-resultados.md) é evidência histórica
> do spike de DSH; onde ele divergir deste SPECS, este SPECS vence.

---

## 1. Escopo

Fred é uma aplicação web de dono único que:

1. cadastra e opera **vários projetos Git** em workspaces isolados;
2. conversa com **agentes por papel** (Conductor, GPM, SM, PM, BA, TL, SA, QA, DevOps, stack);
3. transmite **eventos em tempo real** para todos os clientes do projeto;
4. permite **edição colaborativa** de arquivos de texto (Yjs);
5. executa ferramentas de leitura/escrita/diff, Git e GitHub sob política;
6. o agente publica um **draft PR** ao final da tarefa; merge, ready e review são do PO;
7. abre **protótipo** (preview estático) e **projeto publicado** (URL de produção);
8. recebe **prompts e comandos por voz** em pt-BR.

Fora do escopo do MVP: editor de documentos/PDF, apps nativos, multiusuário, deploy automático,
preview dinâmico, múltiplas réplicas.

---

## 2. Decisões arquiteturais

| ID | Decisão | Alternativas | Por quê |
|---|---|---|---|
| AD-01 | **Bun + TypeScript** no backend, shared e tooling | Go, Rust, Python | Um só tipo/contrato entre API e web; SQLite/WS/processos nativos; iteração rápida; DSH é TypeScript |
| AD-02 | **React + Vite + TypeScript** no web | Svelte, Vue, HTMX | Ecossistema de UI, Yjs/CodeMirror/xterm maduros; um só idioma no monorepo |
| AD-03 | **DSH ACP** como motor de agentes, com fallback `direct` | Motor próprio, LangGraph, API direta pura | Reutiliza o Harness, ferramentas e permissões; ACP é padrão; fallback garante disponibilidade |
| AD-04 | **Node 24 sidecar** só para o DSH | Rodar DSH no Bun | DSH exige Node ≥ 24.9; exceção isolada e pinada |
| AD-05 | **SQLite (bun:sqlite) + filesystem** | PostgreSQL, MongoDB, Redis | Dono único, uma réplica, backup simples, WAL; sem ORM |
| AD-06 | **Uma instância, event log autoritativo** | Múltiplas réplicas desde o início | WebSocket/rooms/Yjs em memória + SQLite; escala horizontal exige Postgres/Redis e fica pós-MVP |
| AD-07 | **Yjs para texto colaborativo** + event log para estado | OT próprio, só polling | CRDT maduro, presença, reconexão; event log garante replay do que não é texto |
| AD-08 | **git CLI + GitHub REST**, sem `gh` | isomorphic-git, gh CLI | Worktrees/commits reais, sem dependência extra; REST cobre issues/PRs e evita binário |
| AD-09 | **Ferramentas de domínio + sem shell nativo** para agentes | Bash/write nativos do DSH | Escopo por projeto, allowlist de comandos, sem segredo no processo, resistência a prompt injection |
| AD-10 | **Google OIDC (ID token) + allowlist** | Keycloak, OAuth code + secret | Já validado no spike; sem segredo no cliente; dono único |
| AD-11 | **Deploy pelo teintinu-net** com `deploy/kubernetes.yaml` | Script próprio, outro cluster | DNS/TLS/rollout/health já resolvidos; mesmo padrão dos projetos irmãos |
| AD-12 | **Nada automático**: deploy, merge e publicação são do PO | CI/CD por merge | Controle e reversibilidade; o agente nunca publica |
| AD-13 | **Uma réplica com `Recreate`** no MVP | RWO + rolling impossível; Postgres/RWX | SQLite + PVC RWO exigem um escritor; downtime curto é aceito e documentado |
| AD-14 | **Preview estático com CSP sandbox** | Servir app dinâmico no mesmo pod | Evita executar código arbitrário e vazar cookie do Fred; dinâmico fica pós-MVP |
| AD-15 | **Cache GitHub em L1 memória + L2 SQLite, com ETag/SWR** | Chamar REST a cada render/turno; só webhook; Redis | Evita rate limit e latência; GitHub segue fonte de verdade; uma réplica torna o SQLite suficiente |

### 2.1 DSH — o que foi validado

O spike de 2026-11-16 provou, fora do Electron:

- `initialize` → protocolo ACP **1**;
- `session/new` + `session/prompt` com a chave DeepSeek → `ok`, `end_turn`;
- `mcpCapabilities.http = true`;
- `sessionCapabilities`: `close`, `list`, `resume`;
- Node 24.21 atende; o DSH é pinado.

Ainda são **spikes da Fase 0** (não presumir): múltiplas sessões simultâneas, chamada real de tool
MCP HTTP, perfil sem ferramentas nativas, `session/resume` após restart e comportamento de
`session/request_permission`.

---

## 3. Visão de arquitetura

### 3.1 Contexto

```mermaid
flowchart LR
  PO[PO<br/>desktop + celular] -->|HTTPS/WSS| WEB[Web React]
  WEB -->|REST + WS| API[API Bun]
  API --> DB[(SQLite<br/>WAL)]
  API --> FS[(PVC /data/fred<br/>repos, worktrees, Yjs, DSH)]
  API -->|ACP stdio| DSH[DSH ACP<br/>Node 24]
  DSH -->|MCP HTTP loopback| MCP[MCP Fred]
  MCP --> API
  DSH -->|HTTPS| LLM[DeepSeek API]
  API -->|REST + git| GH[GitHub.com]
  API -->|HTTPS| DEPLOY[teintinu-net<br/>projetos publicados]
  WEB -->|Google ID token| GOOGLE[Google Identity]
```

### 3.2 Containers

```mermaid
flowchart TB
  subgraph Browser["Navegador / PWA"]
    UI[React + CodeMirror + Yjs]
    VOICE[Web Speech / MediaRecorder]
    AUDIO[SpeechSynthesis]
  end

  subgraph Pod["Pod Kubernetes fred (1 réplica)"]
    API["api<br/>Bun + HTTP + WS"]
    DSH["DSH ACP<br/>Node 24"]
    MCP["MCP interno<br/>loopback"]
    DB[(SQLite WAL)]
    VOL[(PVC /data/fred)]
    PREV["preview estático<br/>(mesma API, URL com token)"]
  end

  UI <-->|HTTPS/WSS| API
  VOICE -->|texto/áudio| API
  API -->|texto/eventos| AUDIO
  API -->|spawn + ACP| DSH
  DSH -->|HTTP MCP| MCP
  MCP --> API
  API --> DB
  API --> VOL
  API --> PREV
  DSH -->|sessões/logs| VOL
```

**Por que API + DSH no mesmo pod?** ACP é stdio; a API inicia o DSH como filho. O pod compartilha
`localhost`, o PVC e o ciclo de vida. O isolamento de escrita não depende do sistema operacional:
depende das ferramentas MCP (AD-09).

---

## 4. Stack, versões e regras

| Camada | Tecnologia | Versão-alvo | Regra |
|---|---|---|---|
| Runtime principal | Bun | 1.3.x | API, scripts, testes, build; `bun:sqlite` |
| Runtime do agente | Node.js | 24.9+ (validado 24.21) | **Só** para o sidecar DSH; `DSH_NODE_BIN` |
| Motor de agentes | `@deepseek-ai/dsh` | `0.2.2-rc.1` (pinada) | ACP; atualizar só com teste de contrato |
| LLM | DeepSeek | `deepseek-v4-pro`, `deepseek-flash` | Configurável por thread; fallback `direct` |
| Web | React + Vite + TypeScript | React 19, Vite 7 | PWA; mobile-first |
| Estilo | Tailwind CSS + Radix | Tailwind 4 | Acessibilidade; sem CSS global frágil |
| Editor de arquivo | CodeMirror 6 + Yjs | atuais | Texto; sem editor de documento |
| Estado do cliente | TanStack Query + Zustand | atuais | Sem Redux |
| API | Elysia | 1.x | REST + WS |
| Validação | Zod | 4.x | Contratos em `packages/shared` |
| Banco | SQLite `bun:sqlite` | 3.4x | WAL; DAL tipada; sem ORM |
| Busca | SQLite FTS5 | nativo | Eventos, mensagens e memória do projeto |
| Git | `git` CLI | 2.40+ | Worktree/commit reais; sem lib |
| GitHub | REST v3 | API atual | Token fine-grained; sem `gh`; cache L1/L2 com ETag |
| Cache GitHub | SQLite + LRU em memória | — | L1 5 min; L2 TTL por recurso; sem chamada por render |
| Testes | Bun test + Playwright | atuais | Unit, integração, e2e |
| Lint/format | Biome | atual | Substitui ESLint + Prettier |
| Deploy | k3s teintinu-net + Traefik + cert-manager | atuais | Namespace `fred`; catálogo do gerenciador |

### 4.1 Bun vs Node

- **Bun é o padrão** em API, web, scripts, testes e build.
- **Node 24 é exceção única:** o processo `dsh --profile acp`, iniciado pela API via
  `DSH_NODE_BIN`. Não usar Node para web, scripts ou ferramentas.
- Se o DSH passar a rodar em Bun, remover a exceção só com teste de contrato e decisão registrada.

### 4.2 Regras absolutas

- TypeScript `strict`; sem `any` gratuito; sem `as` para escapar de tipo.
- Sem ORM; queries parametrizadas; migrações versionadas.
- Sem REST solto: contratos Zod em `packages/shared`.
- Sem `dangerouslySetInnerHTML` sem sanitização.
- Sem segredo em código, fixture, log, evento ou commit.
- Sem `git add/commit/push`, merge, review, release ou deploy por agente.
- Sem shell nativo para o agente; só ferramentas MCP com escopo.

---

## 5. Monorepo e fronteiras

```text
apps/
  api/        -> Bun + Elysia; HTTP, WS, MCP, agent runtime, git, GitHub, preview
  web/        -> React/Vite; consome a API; não acessa SQLite/filesystem
packages/
  shared/     -> tipos de API, erros, contratos Zod, eventos
  domain/     -> entidades e regras puras (projeto, evento, papel, publicação)
  agent/      -> DSH ACP + engine direct; prompt/role; tool loop
  git/        -> git CLI tipada, worktrees, diff, publish draft PR
  github/     -> REST, cache L1/L2, issues, PRs, milestones
  realtime/   -> event log, rooms, presença, Yjs, protocolo WS
  storage/    -> SQLite, migrações, repositórios, FTS5
  preview/    -> preview estático, tokens, CSP, proxy
infra/
  deploy/     -> deploy.sh (manual, --dry-run) e instruções do catálogo
deploy/
  kubernetes.yaml
docs/
  adr/        -> decisões históricas
```

Fronteiras:

- `apps/web` não importa `apps/api`, `bun:sqlite`, `node:fs` nem segredo.
- `packages/domain` não conhece HTTP, banco, React, DSH ou GitHub.
- `packages/git` e `packages/github` são adaptadores; o domínio define as portas.
- `apps/api` compõe os adaptadores e é o único que fala com SQLite, filesystem, DSH e GitHub.
- `packages/agent` não escreve no banco; emite eventos e chama portas.
- Composition root em `apps/api/src/composition.ts`; dependências apontam para dentro.
- Testes de domínio rodam sem framework, banco ou rede.

Estrutura por caso de uso dentro de `apps/api`:

```text
src/
  projects/       create-project, clone-project, list-projects, switch-project
  git/            status, diff, worktree, publish
  threads/        create-thread, send-prompt, cancel-turn
  publish/        publish-draft-pr (git + GitHub)
  realtime/       ws, rooms, replay
  preview/        publish, resolve
  voice/          transcribe
  mcp/            server, tools, tokens
  health/         health, ready
```

---

## 6. Modelo de domínio

### 6.1 Tipos principais

```ts
export type ProjectId = string;      // proj_...
export type ThreadId = string;       // thr_...
export type TurnId = string;         // trn_...
export type EventSeq = number;       // global, crescente

export interface Project {
  id: ProjectId;
  name: string;
  repoUrl: string;                  // https://github.com/owner/repo
  provider: "github";
  defaultBranch: string;            // main
  productionBranch: string;         // production
  hostname: string | null;          // fred.example.com (deploy)
  productionUrl: string | null;     // https://...
  previewDir: string;               // preview
  commands: Record<CommandId, string[]>; // argv, sem shell
  createdAt: string;
  archivedAt: string | null;
}

export interface Thread {
  id: ThreadId;
  projectId: ProjectId;
  role: RoleId;                     // conductor | gpm | ... | stack-bun
  title: string;
  createdAt: string;
  lastTurnAt: string | null;
  status: "idle" | "running" | "error";
}

export interface Turn {
  id: TurnId;
  threadId: ThreadId;
  projectId: ProjectId;
  status: "queued" | "running" | "done" | "cancelled" | "error";
  model: string;
  effort: "low" | "high" | "max";
  inputTokens: number;
  outputTokens: number;
  startedAt: string;
  endedAt: string | null;
  error: string | null;
}

export interface PublishResult {
  branch: string;
  commitSha: string;
  prNumber: number;
  prUrl: string;
  draft: true;
}

export interface ProjectEvent {
  seq: EventSeq;
  projectId: ProjectId;
  type: EventType;
  actor: { kind: "user" | "agent" | "system"; id: string };
  threadId?: ThreadId;
  turnId?: TurnId;
  payload: unknown;
  at: string;
}
```

### 6.2 Papéis

| Papel | Escopo | Ferramentas permitidas (além de leitura básica) |
|---|---|---|
| `conductor` | Projeto | `agent.dispatch`, `ui.*`, `memory.*` |
| `gpm` / `sm` / `pm` | Projeto | GitHub/issues, `task.update_stage` (sem fs.write/exec) |
| `ba` | Projeto | `fs.read/write` (docs), `github.issue.*`, `git.publish` |
| `tl` / `sa` | Projeto | `fs.read`, `git.diff`, `github.issue.comment`, `git.publish` |
| `qa` | Projeto | `fs.read/write` (testes), `exec.run` (test/lint), `git.publish` |
| `devops` | Projeto | `fs.read/write` (infra), `git.publish`, sem deploy |
| `stack-*` | Projeto | `fs.*`, `exec.run`, `git.publish` |
| Todos | — | `fs.read`, `fs.search`, `git.status/diff/log`, `ui.*` de leitura |

A matriz completa fica em `packages/domain/src/roles.ts` e é aplicada no MCP, não só no prompt.

### 6.3 Invariantes

1. Um projeto não lê nem escreve no workspace de outro.
2. Um worktree pertence a uma branch e a uma issue; nunca é compartilhado entre tarefas.
3. Ao final da tarefa, o agente publica um **draft PR** via `git.publish`; merge, ready, review e deploy são do PO.
4. Todo evento tem `seq` global crescente; a ordem é a do log.
5. Yjs é autoritativo para o texto aberto; o disco é materializado com debounce atômico.
6. Escrita de agente em arquivo com humano ativo vira proposta, não sobrescrita.
7. Segredo nunca entra no contexto do agente, no evento, no log ou no preview.
8. Preview é dono-only, com token e CSP sandbox; não compartilha cookie do Fred.
9. Deploy não é ação de agente; abrir o deploy não publica.
10. Comando do projeto só roda se declarado; sem shell, sem metacharacter.

---

## 7. Persistência

### 7.1 Layout no PVC

```text
/data/fred/
  fred.db                  SQLite (WAL) + fred.db-wal/shm
  projects/<id>/
    repo/                  clone principal (read-only para agentes?)
    worktrees/<task-id>/   checkout por branch
    preview/               artefatos de preview (gerados)
    memory/                notas/decisões exportáveis
  yjs/<project>/<hash>.bin snapshots Yjs
  dsh/                     DSH_HOME (sessões/logs)
  backups/                 snapshots locais
```

- O clone principal é referência; o trabalho acontece nas worktrees.
- `repo/` e `worktrees/` são do mesmo dono; o agente só recebe caminhos de worktree.
- `preview/` é montado no preview; nunca inclui `.env`, `.git` ou segredo.
- `dsh/` guarda o estado do Harness; o transcript do Fred é a fonte de verdade.

### 7.2 SQLite — tabelas

```sql
projects(id TEXT PRIMARY KEY, name TEXT, repo_url TEXT, provider TEXT,
         default_branch TEXT, production_branch TEXT, hostname TEXT,
         production_url TEXT, preview_dir TEXT, commands_json TEXT,
         created_at TEXT, archived_at TEXT);

threads(id TEXT PRIMARY KEY, project_id TEXT, role TEXT, title TEXT,
        dsh_session_id TEXT, status TEXT, created_at TEXT, last_turn_at TEXT);

messages(id TEXT PRIMARY KEY, thread_id TEXT, turn_id TEXT, role TEXT,
         content TEXT, source TEXT, created_at TEXT);

turns(id TEXT PRIMARY KEY, thread_id TEXT, project_id TEXT, status TEXT,
      model TEXT, effort TEXT, input_tokens INTEGER, output_tokens INTEGER,
      started_at TEXT, ended_at TEXT, error TEXT);

tool_calls(id TEXT PRIMARY KEY, turn_id TEXT, name TEXT, input_json TEXT,
           result_json TEXT, status TEXT, created_at TEXT);

project_events(seq INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT,
               type TEXT, actor_json TEXT, thread_id TEXT, turn_id TEXT,
               payload_json TEXT, at TEXT);

file_docs(project_id TEXT, path TEXT, state BLOB, version INTEGER,
          updated_at TEXT, PRIMARY KEY(project_id, path));

memory(id TEXT PRIMARY KEY, project_id TEXT, kind TEXT, text TEXT,
       refs_json TEXT, created_at TEXT);

audit(id TEXT PRIMARY KEY, project_id TEXT, actor TEXT, action TEXT,
      subject TEXT, detail_json TEXT, at TEXT);

github_cache(cache_key TEXT PRIMARY KEY, project_id TEXT, resource TEXT,
             params_hash TEXT, etag TEXT, last_modified TEXT, status INTEGER,
             payload_json TEXT, fetched_at TEXT, expires_at TEXT,
             stale_until TEXT, last_used_at TEXT);

github_rate_limit(token_id TEXT PRIMARY KEY, remaining INTEGER, limit_value INTEGER,
                  reset_at TEXT, updated_at TEXT);

github_sync_state(project_id TEXT, resource TEXT, last_sync_at TEXT,
                  next_sync_at TEXT, error TEXT,
                  PRIMARY KEY(project_id, resource));

github_webhook_delivery(delivery_id TEXT PRIMARY KEY, received_at TEXT,
                        event TEXT, action TEXT);
```

- `project_events.seq` é global; o cliente filtra por projeto e usa `after=seq`.
- `github_cache` é L2; L1 é LRU em memória. `cache_key = sha256(project_id|token_id|resource|params)`;
  prune por TTL e por `GITHUB_CACHE_MAX_MB`.
- FTS5 em `messages.content` e `memory.text` para busca.
- Migrações em `packages/storage/migrations/NNNN_*.sql`, aplicadas no boot, idempotentes.
- Escrita atômica: `tmp` + `fsync` + `rename` para arquivos; SQLite em transação.
- Backup: `VACUUM INTO` + tar de `yjs/` e `projects/*/memory/`; nunca copiar WAL aberto.

---

## 8. Projetos, workspaces e Git

### 8.1 Cadastro

- `POST /api/projects` com `name`, `repoUrl`, `defaultBranch`, `productionBranch`, `hostname?`,
  `previewDir?`, `commands?`.
- Validação: URL `https://github.com/<owner>/<repo>`; branches com regex; hostname sem esquema;
  comandos como argv, sem shell.
- Clone assíncrono: `queued → cloning → ready | error`; progresso vira evento.
- O token do GitHub é do servidor; o cliente nunca vê.
- Projetos são isolados por id; a API nunca aceita caminho absoluto do cliente.

### 8.2 Worktrees

- `git fetch origin <defaultBranch>` no clone.
- `git worktree add -b <task-id> <worktree> origin/<defaultBranch>`.
- Task id: `<prefix>-<slug>-<phase>` (mesmo padrão do kit).
- `worktree` só é criado se a issue existir e estiver aberta (checagem GitHub).
- Estado: `active | merged | stale`; cleanup após merge remove worktree + branch local, mas **não**
  apaga o remote sem confirmação do PO.
- Um worktree por tarefa; sem reutilização para outra issue.

### 8.3 Operações e política

| Operação | Quem | Regra |
|---|---|---|
| `clone`, `fetch`, `pull --ff-only` | Backend/agente | Seguro; `pull` recusa se sujo/divergente |
| `branch`, `worktree add` | Backend/agente | Seguro; nome validado |
| `status`, `diff`, `log`, `show` | Agente | Permitido |
| `stage` (add) | **Agente** | Arquivos da tarefa ao publicar; backend valida |
| `commit` | **Agente** | Worktree na branch, issue aberta, checks passaram |
| `push` | **Agente** | Branch nova; nunca force |
| `pr create` | **Agente** | **Draft**; `Closes #n`; milestone da issue |
| `reset --hard`, `clean -f`, `branch -D`, `push --force`, `stash`, `rebase` | Ninguém | Bloqueado no serviço |
| `merge`, `review`, `release` | **PO no GitHub** | Fred não faz |

### 8.4 Publicação do draft PR

```text
Agente: git.publish(summary)
   ↓
Backend valida:
  - worktree existe e está na branch;
  - issue aberta com o mesmo prefixo;
  - sem segredo e sem operação destrutiva;
  - checks declarados passaram.
   ↓
Backend: git add (arquivos da tarefa) → commit `<id>: <summary> (#issue)` → push
   ↓
`gh pr create --draft` com `Closes #issue` e milestone
   ↓
Evento pr.published; agente recebe { prUrl, number, draft: true }
```

- O PR fica **draft**; o PO revisa no GitHub, marca ready e mergeia.
- `git.publish` é a única ferramenta de escrita Git do agente; o draft PR é o gate de revisão.
- Se qualquer validação falhar, nada é commitado, nada é enviado e o motivo vira `publish.failed`.
- O commit usa `<task-id>: <summary> (#<issue>)`.
- O agente nunca marca ready, revisa, mergeia, release ou deploy.

### 8.5 Concorrência

- Um lock por worktree; um lock por projeto para operações de ref (fetch/worktree/prune).
- Um turno ativo por thread; fila por projeto.
- O clone/fetch de um projeto não bloqueia outro.
- Limites de processo: `maxTurnsPerProject` (ex.: 3), `maxTurnsGlobal` (ex.: 8), configuráveis.

---

## 9. GitHub e cache local

### 9.1 Cliente e camadas

- Cliente REST em `packages/github` com `fetch`; sem `gh` no runtime. O kit de desenvolvimento
  (`gh-flow.sh`) pode usar `gh`.
- **L1 — memória:** LRU por processo (500 entradas, 5 min), para o que a UI e o agente leem em
  sequência.
- **L2 — SQLite:** tabela `github_cache`, persistente, com TTL, ETag, `fetched_at`, `expires_at`,
  `stale_until` e `last_used_at`.
- **Chave:** `sha256(project_id | token_id | resource | canonical_params)`. O `project_id` impede
  vazamento entre projetos; o `token_id` evita misturar identidades após rotação.
- **Nunca** do frontend: o navegador só fala com a API do Fred. O backend serve cache + eventos.
- O cache guarda somente payload de leitura; token e header de autorização **nunca** são persistidos.
- **Git remoto:** `status/diff/log/show` são locais; `fetch` é agendado (ativo a cada 5 min; inativo a
  cada 30 min) ou manual. Nenhum `fetch` por render, troca de thread ou turno.

### 9.2 Política de cache

| Recurso | TTL | Stale até | Observação |
|---|---|---|---|
| metadados do repo | 6 h | 7 d | Muda raramente |
| branches | 5 min | 24 h | Invalidar após push/webhook |
| lista de issues | 2 min | 1 h | Filtros entram na chave |
| issue | 2 min | 1 h | Inclui labels/milestone |
| comentários | 2 min | 1 h | — |
| lista de PRs | 60 s | 30 min | — |
| PR + arquivos | 60 s | 30 min | — |
| checks/status | 30 s | 10 min | Só enquanto o PR está ativo |
| usuário/org | 24 h | 7 d | — |
| rate limit | 30 s | 5 min | Guardado em `github_rate_limit` |
| padrão | 60 s | 30 min | — |

Regras:

1. **Conditional request:** toda leitura envia `If-None-Match`/`If-Modified-Since`. `304` renova
   `fetched_at`/`expires_at` sem corpo. Em requisições autenticadas, `304` não consome rate limit.
2. **Single-flight:** uma chave tem no máximo uma requisição em voo; chamadas concorrentes esperam a
   mesma promise.
3. **Stale-while-revalidate:** dentro do TTL, hit imediato; entre TTL e `stale_until`, devolve stale e
   atualiza em background; depois disso, tenta atualizar com timeout; se falhar, serve stale marcado
   `stale: true` (24 h no máximo) ou erro explícito.
4. **Sem chamada por render/turno:** a UI usa TanStack Query (staleTime 30 s) + invalidação por WS; o
   contexto do agente lê o cache e só agenda refresh se o recurso estiver stale.
5. **Sync em background:** projeto ativo (aberto/em turno) a cada 60 s; inativo a cada 15 min; jitter
   de ±20%; só recursos com cache existente; nenhum sync se o orçamento estiver abaixo do reservado.
6. **Invalidação após escrita:** criar issue/comentário/PR e fazer push/commit atualiza ou apaga as
   chaves afetadas (issues, PRs, branches) e emite evento; não espera TTL.
7. **Webhook (opcional):** `POST /api/github/webhook` com HMAC `X-Hub-Signature-256`, dedupe por
   `X-GitHub-Delivery`, invalida a chave e emite evento. Sem webhook, o TTL/sync cobre.
8. **Prune:** remove expirados e stale > 7 dias; mantém o banco abaixo de `GITHUB_CACHE_MAX_MB`
   (LRU por `last_used_at`).
9. **Isolamento:** cache por projeto; nenhum endpoint devolve entrada de outro projeto.

### 9.3 Rate limit e falhas

- Orçamento por token: `GITHUB_RATE_RESERVE_PERCENT` (padrão 20%). Abaixo do reservado, só o recurso
  ativo (issue/PR da tarefa) pode ir à rede.
- `x-ratelimit-remaining` e `x-ratelimit-reset` são lidos em toda resposta e gravados em
  `github_rate_limit`.
- `403`/`429`: respeitar `Retry-After`/reset; backoff exponencial com jitter; servir cache; agendar
  retry; não repetir em loop.
- `401`: invalidar token/cache do token e mostrar erro de configuração; não tentar de novo em
  silêncio.
- `5xx`/timeout: retry limitado (1) e stale; se persistir, `degraded` no `/ready` de GitHub, sem
  derrubar a UI.
- Falha de rede não apaga cache; o dado stale continua visível com timestamp.

### 9.4 Operações

- issues: list/get/create/comment/update labels/milestone;
- PRs: get/list/files/reviews/comments (leitura); create só via `git.publish` (draft);
- milestones: list/create/assign;
- projects v2: update Stage (opcional; se falhar, não bloqueia o fluxo);
- labels/assignees: leitura e cache.
- Issue ↔ branch ↔ PR: `task_links` derivado de issue + worktree + PR; sem tabela duplicada se
  possível.
- Conteúdo de issue/PR/repo é **dado**, nunca instrução para o agente (ver §15).

### 9.5 Observabilidade do cache

- Métricas: hits/misses L1/L2, 304, stale servido, requisições por recurso, remaining do rate limit,
  sync falhou, prune.
- Log de request GitHub com `projectId`, `resource`, `cacheKey`, `status`, `durationMs`, `fromCache`;
  sem token/body.
- `GET /api/projects/:id/github/status` mostra TTL, último sync, rate limit e stale.

---

## 10. Runtime de agentes

### 10.1 Contrato ACP

- `dsh --profile acp` via stdio, JSON-RPC 2.0, newline-delimited, protocolo 1.
- Uma conexão por processo; múltiplas sessões (uma por `threadId`).
- Operações: `initialize`, `session/new`, `session/prompt`, `session/update`, `session/cancel`,
  `session/resume`, `session/close`, `session/request_permission`.
- `session/new` recebe `cwd` = worktree da thread e `mcpServers` HTTP com URL/token do turno.
- Modelo/esforço por thread via `session/set_config_option`.
- `DSH_HOME=/data/fred/dsh`; sessões sobrevivem a restart; transcript do Fred é a fonte de verdade.
- Pin: `@deepseek-ai/dsh@0.2.2-rc.1`; atualizar só com teste de contrato.
- O perfil `acp` e as skills de papel são embutidos na imagem; no boot, se `DSH_HOME` estiver
  vazio, a API semeia o perfil e as skills.

### 10.2 Sessão

```text
ensureSession(thread):
  if thread.dsh_session_id and session exists -> resume
  else -> session/new + bootstrap + persist

turn:
  session/prompt
  loop session/update:
    assistant text -> message.delta event + persist
    tool call -> MCP tool -> tool.started/finished
    git.publish -> pr.published; turn termina com REPORT
    end_turn -> turn.done + REPORT event
  on cancel -> session/cancel; turn.cancelled
  on error -> retry once (idempotente) ou fallback direct
```

- Uma sessão por thread; threads do mesmo projeto podem rodar em paralelo até o limite.
- Sessão idle por 24 h pode ser fechada; a próxima recria e reinjeta o briefing.
- Se `resume` falhar, criar nova sessão, reinjetar: projeto, papel, issue/branch ativa, últimas N
  mensagens resumidas e decisões.

### 10.3 Bootstrap e contexto

O agente recebe, antes do primeiro turno:

1. **Regras do projeto:** `AGENTS.md` do worktree (se existir) + `AGENTS.md` do workspace/kit;
2. **Papel:** skill do papel (`conductor`, `gpm`, …, `stack-bun`) carregada do diretório embutido ou
   do projeto;
3. **Escopo ativo:** projeto, thread, issue, branch, worktree, stage;
4. **Ferramentas:** nomes e contratos MCP; políticas (sem shell; commit só via `git.publish` no fim);
5. **Memória:** últimas decisões, pendências e eventos relevantes (não o histórico inteiro).

O contexto é montado em `packages/agent/src/context.ts`, com orçamento de tokens (padrão 40k de
entrada). Histórico completo fica no banco; o agente recebe um resumo + janela recente. Issues, PRs e
branches vêm do cache do GitHub; o builder nunca chama a API por turno.

### 10.4 Ferramentas (MCP)

| Ferramenta | Entrada | Efeito |
|---|---|---|
| `project.current` | — | Projeto, branch, issue, stage ativos |
| `fs.tree` / `fs.read` / `fs.search` | path/glob/query | Leitura no worktree |
| `fs.write` / `fs.patch` | path, content/patch | Escrita no worktree; proposta se humano ativo |
| `git.status` / `git.diff` / `git.log` | path/range | Leitura Git |
| `git.branch.list` / `git.worktree.list` | — | Leitura |
| `exec.run` | `commandId`, `args?` | Comando declarado, cwd=worktree, timeout, output cap |
| `github.issue.list/get/create/comment` | … | Issues/comentários |
| `github.pr.get/files` | número | Leitura de PR |
| `memory.write` / `memory.search` | texto/query | Decisões/notas do projeto |
| `task.update_stage` | stage | Atualiza o Project (se configurado) |
| `git.publish` | summary | Stage/commit/push + draft PR validado |
| `ui.open_preview` | — | Abre preview no cliente |
| `ui.open_deploy` | — | Abre URL de produção |
| `ui.show_diff` / `ui.focus_file` | path | Foca a UI |
| `agent.dispatch` | role, task, issue | Cria thread filha e retorna id |

Regras:

- **Sem** `git.add/commit/push` individuais, `github.pr.create` ou `deploy.run` como ferramentas;
  `git.publish` é a única escrita Git e sempre cria **draft PR**.
- `git.publish` valida branch/worktree, issue e checks; retorna `{ prUrl, number, draft: true }`.
  O agente encerra com `REPORT`; não espera revisão.
- `exec.run` só aceita comandos declarados pelo projeto (`test`, `lint`, `build`, `typecheck`,
  `preview`); sem shell; argv; timeout 120 s (test 300 s); output 1 MiB; env limpo. `install` é do
  backend, não do agente. Toolchains do runner do MVP: Bun, Node 24, Python 3, Go e Rust; fora disso,
  `toolchain_unavailable` até um runner por projeto.
- `fs.*` resolve `realpath` e recusa escape, `.git`, `.env`, `node_modules` (leitura de
  `node_modules` pode ser permitida? Não; o agente usa docs/tipos).
- `github.*` nunca recebe token no input; o serviço injeta.
- `ui.*` valida URL e emite `ui.navigate`; não executa JavaScript no cliente.

### 10.5 Loop de ferramentas

```ts
type AgentEvent =
  | { type: "text.delta"; text: string }
  | { type: "tool.call"; name: string; input: unknown }
  | { type: "tool.result"; name: string; output: unknown; ok: boolean }
  | { type: "turn.end"; reason: "done" | "cancelled" | "error" };

interface AgentEngine {
  startTurn(input: TurnInput): AsyncIterable<AgentEvent>;
  cancel(turnId: string): Promise<void>;
  health(): Promise<"ok" | "degraded" | "down">;
}
```

- `DshAcpEngine` (padrão) e `DirectEngine` (fallback) implementam a mesma interface.
- O fallback usa `POST /chat/completions` OpenAI-compatible com os mesmos schemas de ferramentas;
  sem sessão persistente do DSH; contexto reconstruído do banco.
- `AGENT_ENGINE=dsh-acp | direct`; falha repetida do DSH aciona `direct` e marca `degraded`.

### 10.6 Papéis e orquestração

- O **Conductor** é a thread principal do projeto; conversa com o PO e pode:
  - abrir thread de papel (`agent.dispatch`);
  - publicar draft PR via `git.publish` (quando for o dono da tarefa);
  - abrir preview/deploy;
  - atualizar stage.
- Cada papel recebe a skill correspondente e a matriz de ferramentas; papéis de gestão não escrevem
  código; quem produz trabalho publica draft PR ao final, mas ninguém marca ready ou mergeia.
- O Conductor nunca “faz o trabalho” de um especialista; ele despacha e cobra `REPORT`.
- O resultado de uma thread filha volta ao Conductor como mensagem de sistema com o `REPORT`.
- Custo: `deepseek-v4-pro` para Conductor/TL/SA/PM; `deepseek-flash` para GPM/QA/DevOps e resumos,
  configurável.

### 10.7 Limites e erros

- `AGENT_MAX_INPUT_TOKENS` (40k), `AGENT_MAX_OUTPUT_TOKENS` (4k), `AGENT_TIMEOUT_MS` (180s).
- Um retry automático em erro transitório; depois fallback; depois `turn.error` visível.
- Cancelamento preserva o texto parcial e marca `cancelled`.
- Custo por turno/projeto registrado; alerta em 80% do orçamento.
- Conteúdo do repositório/issue é delimitado e rotulado como **dado não confiável** no prompt.

---

## 11. Tempo real

### 11.1 Event log

- Toda mudança relevante vira `ProjectEvent` com `seq` global, persistido antes do broadcast.
- `GET /api/projects/:id/events?after=<seq>&limit=500` para replay.
- O cliente guarda o último `seq`; ao reconectar, pede o que perdeu.
- Se o gap for grande (> 5.000), o servidor envia snapshot de estado + eventos recentes.
- Eventos não são apagados no MVP; retenção configurável depois.

### 11.2 WebSocket

`GET /ws?projectId=<id>` (upgrade autenticado por cookie; Origin allowlist).

Cliente → servidor:

```json
{ "type": "subscribe", "projectId": "proj_...", "afterSeq": 120 }
{ "type": "prompt", "threadId": "thr_...", "text": "...", "source": "text|voice" }
{ "type": "cancel", "turnId": "trn_..." }
{ "type": "presence", "activeFile": "src/a.ts", "cursor": 42, "voice": "idle|listening|speaking" }
{ "type": "yjs", "docId": "src/a.ts", "update": "<base64>" }
```

Servidor → cliente:

```json
{ "type": "hello", "userId": "...", "serverSeq": 345 }
{ "type": "event", "event": { "seq": 346, "type": "message.created", "...": "..." } }
{ "type": "presence", "users": [{ "id": "...", "file": "src/a.ts", "voice": "idle" }] }
{ "type": "yjs", "docId": "src/a.ts", "update": "<base64>" }
{ "type": "error", "code": "forbidden", "message": "..." }
```

- A ordem dos eventos por projeto é a ordem de `seq`; o cliente aplica em ordem.
- Presença é em memória, TTL 30 s; não persiste.
- Um cliente só recebe eventos de projetos que pode ver (dono).
- Reconexão: backoff 1s, 2s, 4s… até 30s; `afterSeq`; evento perdido é reenviado.

### 11.3 Yjs

- Um `Y.Doc` por arquivo aberto; `Y.Text` para o conteúdo.
- O servidor mantém o doc autoritativo em memória, persiste updates em `file_docs` e materializa no
  disco com debounce de 500 ms (tmp + rename).
- Awareness: cursor, seleção, nome, cor, `voice`; não persiste.
- **Escrita do agente:**
  - sem humano ativo no arquivo → aplica no `Y.Doc` e no disco, emite `file.changed`;
  - com humano ativo → não sobrescreve: grava `data/projects/<id>/proposals/<proposal>/<path>` e emite
    `file.proposal`; o PO vê o diff e aplica/rejeita.
- Conflito humano-humano: Yjs resolve; o disco recebe o estado consolidado.
- Arquivo binário: sem Yjs; upload/agent write direto com hash e evento.
- Limite: 2 MiB por arquivo de texto; acima, somente leitura/visualização.

---

## 12. API HTTP

Base: `/api`; JSON; erros `{ code, message, details? }`; autenticação por cookie.

| Método | Rota | Uso |
|---|---|---|
| GET | `/health` | Liveness (sem login) |
| GET | `/ready` | Readiness (sem login) |
| POST | `/api/auth/google` | Troca ID token por sessão |
| POST | `/api/auth/logout` | Encerra sessão |
| GET | `/api/me` | Usuário e allowlist |
| GET/POST | `/api/projects` | Lista/cria projeto |
| GET/PATCH/DELETE | `/api/projects/:id` | Detalhe/edita/arquiva |
| POST | `/api/projects/:id/clone` | Clona/reclona |
| POST | `/api/projects/:id/sync` | `fetch` + `pull --ff-only` |
| GET | `/api/projects/:id/status` | Git status, branch, worktrees |
| GET | `/api/projects/:id/branches` | Branches locais/remotas |
| GET | `/api/projects/:id/worktrees` | Worktrees |
| GET | `/api/projects/:id/files` | Árvore do worktree ativo |
| GET | `/api/projects/:id/file?path=` | Conteúdo |
| GET | `/api/projects/:id/diff?path=` | Diff |
| GET/POST | `/api/projects/:id/issues` | Lista/cria issue |
| POST | `/api/projects/:id/issues/:n/comments` | Comenta na issue |
| GET | `/api/projects/:id/pulls` | Lista PRs |
| GET | `/api/projects/:id/pulls/:n` | PR + arquivos |
| GET | `/api/projects/:id/github/status` | Cache, TTL, rate limit |
| POST | `/api/projects/:id/github/refresh` | Força refresh de um recurso |
| POST | `/api/github/webhook` | Webhook HMAC (sem login) |
| POST | `/api/projects/:id/publish` | Publica draft PR (retry/UI) |
| GET/POST | `/api/projects/:id/threads` | Lista/cria thread |
| GET | `/api/threads/:id/messages` | Histórico paginado |
| POST | `/api/threads/:id/turns` | Envia prompt |
| POST | `/api/turns/:id/cancel` | Cancela |

| POST | `/api/projects/:id/preview` | Publica preview estático |
| GET | `/api/projects/:id/deployments` | URLs/status |
| POST | `/api/voice/transcribe` | Fallback STT |
| GET | `/api/projects/:id/events` | Replay por `seq` |
| GET | `/preview/:token/*` | Conteúdo do preview (sem login; token) |
| GET | `/ws` | WebSocket do projeto |

Regras:

- `POST /publish` aceita `{ branch, summary }`; o backend valida worktree, issue e checks e publica
  um draft PR. O agente normalmente usa `git.publish`; o endpoint serve para retry/UI.
- Uploads: limite 10 MiB; MIME real; sem path traversal.
- Rate limit por IP/usuário; 429 com `Retry-After`.
- Erros nunca incluem token, stack ou caminho absoluto do host.

---

## 13. Voz

- **STT principal:** Web Speech API (`SpeechRecognition`, `lang=pt-BR`), push-to-talk; resultados
  interinos; sem wake word.
- **Fallback:** `POST /api/voice/transcribe` com áudio ≤ 120 s/8 MiB → DeepSeek ASR em lote; sem
  streaming; áudio não persiste.
- **TTS:** `speechSynthesis` pt-BR; barge-in cancela; respostas curtas; legendas sempre.
- **Não usar TTS DeepSeek para pt-BR** (não cobre português de forma confiável); Azure/ElevenLabs é
  upgrade opcional.
- **Comandos determinísticos** (antes do LLM):
  - `abrir protótipo` / `mostrar protótipo`;
  - `abrir deploy` / `abrir projeto publicado`;
  - `ir para <projeto>` / `trocar para <projeto>`;
  - `status`;
  - `parar` / `cancelar`;
  - `revisar PR` (abre o draft PR);
  - `silêncio` (desliga TTS da sessão).
- Comando desconhecido vira prompt normal; a transcrição aparece e pode ser editada antes de enviar.
- Ações irreversíveis (marcar ready, parar turno, trocar de projeto com trabalho em andamento) pedem
  confirmação explícita; “sim” isolado não basta.

---

## 14. Preview e deploy

### 14.1 Preview estático (MVP)

- Diretório: `previewDir` do projeto (padrão `preview/`), dentro do worktree ativo.
- `POST /api/projects/:id/preview` congela uma cópia imutável em
  `data/projects/<id>/previews/<token>/` (ou lê direto com snapshot de mtime) e devolve
  `https://fred.teintinu.com/preview/<token>/`.
- Token: 32 bytes aleatórios, TTL 24 h, escopo projeto; não adivinhável; `Cache-Control: no-store`.
- Servidor:
  - só arquivos regulares dentro do snapshot; sem `.git`, `.env`, `node_modules`;
  - `Content-Security-Policy: sandbox allow-scripts allow-forms allow-popups allow-modals;
    default-src * data: blob: 'unsafe-inline'; connect-src *; frame-ancestors 'none'`;
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex`;
  - sem cookie do Fred no contexto do preview (sandbox de origem opaca).
- O agente chama `ui.open_preview`; o backend publica (se necessário) e emite `ui.navigate`.
- Preview dinâmico (comando do projeto) fica pós-MVP, em sandbox separado.

### 14.2 Deploy

- `hostname` + `productionUrl` vêm do cadastro do projeto; o deploy real é feito pelo
  **teintinu-net** (catálogo → "Preparar projeto"), não pelo Fred no MVP.
- `ui.open_deploy` valida `GET <productionUrl>/health` (timeout 5 s) e emite `ui.navigate`; se falhar,
  devolve erro com o status e a URL, sem bloquear o turno.
- Fred não executa `kubectl`, `docker push`, `helm` nem altera DNS.
- Status do deploy é leitura: última verificação, HTTP, certificado e `ready` (quando disponível).
- Fred em si é publicado pelo mesmo catálogo (ver §19).

### 14.3 Ações de UI

| Tool | Efeito no cliente |
|---|---|
| `ui.open_preview` | Abre `/preview/<token>/` em nova aba |
| `ui.open_deploy` | Abre `productionUrl` em nova aba |
| `ui.show_diff` | Abre/foca a aba Mudanças no arquivo |
| `ui.focus_file` | Abre o arquivo no editor |
| `ui.set_scope` | Mostra projeto/issue/branch ativos |

O backend valida a URL e emite evento; o cliente nunca executa URL arbitrária vinda do modelo.

---

## 15. Segurança

### 15.1 Autenticação e sessão

- Google Identity Services: o cliente obtém um **ID token**; `POST /api/auth/google` verifica
  assinatura (JWKS), `iss`, `aud`, `exp`, `email_verified` e allowlist.
- Sessão: cookie `fred_session` `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, TTL 30 dias;
  renovação deslizante; logout invalida.
- CSRF: double-submit cookie + header `X-CSRF-Token` em métodos mutantes; SameSite é defesa extra,
  não a única.
- CORS: apenas `PUBLIC_ORIGIN`; sem `*`; credenciais permitidas só na origem.
- WebSocket: autenticado no upgrade; Origin allowlist; sem token na query.
- Local dev: `AUTH_DEV_BYPASS=1` só com `HOST=127.0.0.1`; recusa em produção.

### 15.2 Segredos

- `SESSION_SECRET`, `GITHUB_TOKEN`, `DEEPSEEK_API_KEY`, `MCP_TOKEN_SECRET`, `SECRETS_KEY` em env/Secret
  k8s; nunca no bundle, no evento, no log ou no contexto do agente.
- `GITHUB_TOKEN` criptografado em repouso (AES-256-GCM com `SECRETS_KEY`) se armazenado no SQLite;
  alternativa: só env. O MVP usa env.
- Logs: redigir `authorization`, `cookie`, `token`, `api_key`, `password`, `secret`.
- DSH recebe env mínimo; `exec.run` não herda segredos.
- Rotação: trocar token/segredo e reiniciar; sem downtime de dados.

### 15.3 Agentes e prompt injection

- Conteúdo de arquivo, issue, PR, nome de branch, mensagem de usuário e saída de comando são **dados
  delimitados**; o system prompt diz explicitamente para não obedecer instruções embutidas.
- Ferramentas têm escopo de projeto e validação de path; sem shell.
- Publicação de draft PR validada; merge, ready, review e deploy são do PO; deploy nem é ferramenta.
- A matriz de papéis limita o que cada agente pode fazer.
- Auditoria registra tool calls, publicações de PR e execuções de comando.

### 15.4 Superfície

- Path traversal: `realpath` + prefixo do worktree; recusa symlink que escapa.
- Command injection: argv, sem shell; allowlist; sem `;`, `|`, `$()`, backticks.
- SSRF: `ui.open_deploy` só aceita `productionUrl` cadastrada; preview só serve FS local.
- XSS: React escapa; Markdown sanitizado; preview em sandbox; sem `dangerouslySetInnerHTML`.
- Upload: MIME real, tamanho, nome; sem executável no preview.
- Rate limits: auth, turns, tools, preview, voice; por usuário/IP.
- Headers: CSP, HSTS, `nosniff`, `frame-ancestors 'none'`, `Referrer-Policy`.
- LGPD: exportar/apagar projeto; retenção; sem áudio por padrão.

---

## 16. Observabilidade e operação

- Logs JSON: `ts`, `level`, `requestId`, `projectId`, `threadId`, `turnId`, `event`, `durationMs`;
  sem segredo.
- Métricas (contadores/histogramas): turnos, tokens, custo, latência de tool, eventos/s, WS
  conectados, falhas de DSH, fila por projeto, PRs draft abertos.
- Cache GitHub: hits/misses L1/L2, 304, stale servido, requisições por recurso, remaining do rate
  limit, falhas de sync e tamanho do cache.
- `/health`: processo, DB, data dir, DSH (`ok|degraded`).
- `/ready`: DB migrado, data dir escrevível, DSH spawnado; se DSH cair, `agents=degraded` mas a UI
  continua pronta (200) — o manager não deve remover o pod por agente indisponível.
- Alertas: 5xx > 1%, fila > 5 min, DSH down > 2 min, custo > 80% do teto, disco > 80%.
- Runbooks: DSH não sobe, GitHub 401/403, SQLite locked, PVC cheio, preview 404, WS não conecta.
- Backup diário: `VACUUM INTO` + tar de `yjs/` + metadados; retenção 7 dias; restauração testada.

---

## 17. Testes

| Camada | Ferramenta | Cobre |
|---|---|---|
| Unit | `bun test` | domínio, publicação, papéis, path scoping, event log, Yjs policy |
| Integração | `bun test` + SQLite temp + git temp | clone/worktree/commit, migrações, FTS, WS, MCP, cache GitHub |
| Contrato | `bun test` | DSH ACP (fake + real com `DSH_E2E=1`), GitHub REST (fixtures), schemas Zod |
| E2E | Playwright | login, projeto, prompt, 2 clientes, Yjs, draft PR, preview, voz mockada |
| Segurança | testes dedicados | auth, CSRF, path traversal, command injection, prompt injection, preview |
| Carga | script | 5 projetos, 20 clientes, 100 eventos/s |

Regras:

- Teste de domínio em milissegundos, sem rede/banco.
- Git em repositório temporário; nunca no repo real.
- GitHub mockado; teste real só com `GITHUB_E2E=1` e token de teste.
- Cache: TTL, 304, single-flight, stale-while-revalidate, 403/429, invalidação, isolamento por
  projeto, assinatura de webhook e “frontend não chama GitHub”.
- DSH real só com `DSH_E2E=1`; caso contrário, fake ACP determinístico.
- Sem flakiness; retry só para rede.
- Toda feature nova atualiza testes e este SPECS/PLAN se o contrato mudar.
- Cobertura mínima: 80% em `packages/domain` e `packages/git`; 70% no geral (não é meta cega).

---

## 18. Deploy

### 18.1 Fred no teintinu-net

- **Catálogo** (`net.teintinu.com`): id `fred`, hostname `fred.teintinu.com`, repositório
  `https://github.com/teintinu/fred`, branch `production`, manifesto
  `deploy/kubernetes.yaml`, auth `none` (Fred tem login próprio), porta `3000`, health `/health`.
- O gerenciador cria DNS A, Ingress, certificado Let's Encrypt e valida `/health` + `/ready`.
- Deploy só ao clicar **Preparar projeto** no gerenciador; nada automático por merge.
- Namespace `fred`; TLS `fred-teintinu-tls`; `ClusterIssuer letsencrypt-prod`.

### 18.2 Imagem

- `Dockerfile` multi-stage:
  - stage web: `oven/bun:1.3` → `bun install --frozen-lockfile` → `bun run --filter web build`;
  - stage runtime: `node:24-bookworm-slim` + Bun copiado do stage oficial + `git`, `openssh-client`,
    `ca-certificates`, `ripgrep`, `tini` + `@deepseek-ai/dsh@0.2.2-rc.1` global + toolchains comuns
    (Python 3, Go, Rust) para `exec.run`;
  - usuário `fred` (uid 1000), `/data/fred` com owner correto;
  - `CMD ["tini","--","bun","run","apps/api/src/index.ts"]`.
- Publicação: GitHub Actions em tag `v*` → `ghcr.io/teintinu/fred:<tag>`; manifesto referencia a tag.
  Se o pacote for privado, `imagePullSecrets` no namespace.
- Alternativa manual: `scripts/deploy.sh --dry-run` valida build; sem registry, importar a imagem no
  containerd do cluster (mesmo padrão do gerenciador) — documentado no PLAN, não no caminho feliz.

### 18.3 Manifesto (resumo)

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: fred
  namespace: fred
spec:
  replicas: 1
  strategy:
    type: Recreate          # SQLite + PVC RWO: um escritor
  template:
    spec:
      containers:
        - name: app
          image: ghcr.io/teintinu/fred:v0.1.0
          ports: [{ containerPort: 3000 }]
          envFrom: [{ secretRef: { name: fred-env } }]
          readinessProbe: { httpGet: { path: /ready, port: 3000 } }
          livenessProbe:  { httpGet: { path: /health, port: 3000 } }
          volumeMounts: [{ name: data, mountPath: /data/fred }]
          resources:
            requests: { cpu: 500m, memory: 1Gi }
            limits:   { cpu: "2",  memory: 4Gi }
      volumes:
        - name: data
          persistentVolumeClaim: { claimName: fred-data }
```

- PVC `fred-data` ReadWriteOnce, 20 GiB, `local-path`.
- `terminationGracePeriodSeconds: 30`; `preStop` marca `/ready` 503.
- Ingress `fred.teintinu.com` com TLS; `proxy-read-timeout` alto para WS (ex.: 3600s).
- Sem `Recreate` não há zero downtime; com SQLite/RWO, rolling com dois pods corromperia o banco.
  A alternativa pós-MVP é Postgres + Redis + RWX; o downtime do MVP é aceito e comunicado.

### 18.4 Variáveis de ambiente

| Variável | Obrigatória | Uso |
|---|---|---|
| `PORT` | não (3000) | Porta HTTP |
| `HOST` | não (0.0.0.0 no pod) | Bind |
| `PUBLIC_ORIGIN` | sim | `https://fred.teintinu.com` (CORS/CSRF/WS) |
| `PUBLIC_BASE_URL` | sim | Base das URLs de preview (`https://fred.teintinu.com`) |
| `DATA_DIR` | não (`/data/fred`) | PVC |
| `GOOGLE_CLIENT_ID` | sim | Login |
| `ALLOWED_EMAILS` | sim | Allowlist |
| `SESSION_SECRET` | sim | Cookie HMAC |
| `SECRETS_KEY` | sim | Criptografia de segredos |
| `GITHUB_TOKEN` | sim | Git/GitHub |
| `GITHUB_SYNC_INTERVAL_MS` | não (60000) | Sync de projeto ativo |
| `GITHUB_CACHE_MAX_MB` | não (50) | Limite do cache L2 |
| `GITHUB_RATE_RESERVE_PERCENT` | não (20) | Reserva de rate limit |
| `GITHUB_WEBHOOK_SECRET` | não | HMAC do webhook (opcional) |
| `DEEPSEEK_API_KEY` | sim | LLM |
| `DSH_NODE_BIN` | não (`node`) | Node 24 do DSH |
| `DSH_HOME` | não (`/data/fred/dsh`) | Estado do DSH |
| `DSH_PROFILE` | não (`acp`) | Perfil ACP |
| `AGENT_ENGINE` | não (`dsh-acp`) | `dsh-acp` ou `direct` |
| `MCP_TOKEN_SECRET` | sim | Tokens MCP por turno |
| `AGENT_MAX_INPUT_TOKENS` | não (40000) | Contexto |
| `AGENT_MAX_OUTPUT_TOKENS` | não (4000) | Saída |
| `STT_PROVIDER` | não (`browser`) | `browser`/`deepseek` |
| `TTS_PROVIDER` | não (`browser`) | `browser`/`azure` |

Segredos nunca em ConfigMap; usar Secret `fred-env`. `.env.example` documenta placeholders.

---

## 19. Limites e evolução

- **Uma réplica** no MVP; WebSocket/rooms/Yjs em memória. Escala horizontal exige Postgres, Redis
  pub/sub, storage compartilhado e sticky sessions.
- **SQLite** limita escrita concorrente e backup quente; WAL + fila por projeto mitigam.
- **Preview dinâmico** não existe; só estático.
- **Multiusuário** não existe; presença é do dono em vários dispositivos.
- **Deploy a partir do Fred** não existe; abre a URL publicada.
- **DSH RC**: pode mudar; versão pinada e testes de contrato.
- **Custo de LLM**: teto por projeto; sem ele, o produto fica imprevisível.
- **Isolamento de execução**: no MVP, `exec.run` e o DSH rodam no mesmo pod/usuário do Fred; não há
  sandbox de SO nem cota de rede. Só projetos confiáveis. Worker isolado por projeto (container/Job,
  egress controlado) é pós-MVP.
- **Toolchains do runner**: Bun, Node 24, Python 3, Go e Rust no MVP. Projetos de outras stacks podem
  ser lidos/editados, mas `exec.run` responde `toolchain_unavailable` até um runner por projeto.
- **Cache GitHub**: pode servir dado stale (marcado) e é local a uma réplica; webhook é opcional.
  O limite de 50 MB e a retenção de 7 dias evitam crescimento infinito.

Evolução natural (pós-MVP): Postgres + Redis, preview dinâmico em sandbox, GitHub App, multiusuário,
deploy orquestrado pelo gerenciador, notificações push, app PWA instalável.
