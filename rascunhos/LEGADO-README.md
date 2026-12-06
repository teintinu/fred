/* ============================================================
   RASCUNHO — MATERIAL LEGADO. SOMENTE LEITURA E SOMENTE SOB PEDIDO EXPLICITO DO PO.
   Este arquivo nao e fonte de verdade do Fred. O conteudo abaixo foi
   preservado como referencia historica do produto anterior (documentacao
   em Markdown, gerada antes da especificacao V6.0).
   Regras:
     a) o agente nao le esta pasta por iniciativa propria;
     b) nao editar, nao citar como contrato e nao copiar Markdown daqui;
     c) a fonte de verdade atual esta em docs/ e AGENTS.md.
   Origem: fred-ws/fred/README.md (clone: github.com/teintinu/fred)
   ============================================================ */

# Fred

Sala de controle do PO para vários projetos Git, com agentes por papel, colaboração em tempo real,
voz e abertura de protótipo/deploy.

> **Status:** MVP em construção. Este repositório contém a especificação e o esqueleto do produto;
> o que ainda não existe está no [PLAN.md](./PLAN.md). O produto anterior (editor de documentos +
> app macOS/Swift) foi removido e não é retomado.

---

## O que é

Fred é uma aplicação web de dono único onde o PO:

- cadastra, clona e alterna entre **vários projetos**;
- conversa com um **Conductor** e com os **papéis** do fluxo PO-Driven (GPM, SM, PM, BA, TL, SA, QA,
  DevOps, especialistas de stack);
- vê mensagens, ferramentas, arquivos, diffs e draft PRs **ao vivo** em qualquer dispositivo;
- edita arquivos de texto em colaboração (Yjs), com presença e cursores;
- **revisa o draft PR** e faz merge — o agente publica, o PO decide o que entra;
- abre a tela do **protótipo** ou o **projeto publicado** a partir da conversa;
- usa **voz** em pt-BR no celular.

Fred **não** é um IDE, um editor de documentos, um CI/CD ou um substituto do GitHub. É a camada de
comando e conversa entre o PO, os agentes e os repositórios.

---

## Princípios

1. **O PO decide.** Agente não faz `add`, `commit`, `push`, PR ou deploy.
2. **Escopo explícito.** Projeto, thread, issue e branch ativos estão sempre visíveis.
3. **Nada silencioso.** Tool calls, mudanças e draft PRs viram eventos auditáveis.
4. **Tempo real é padrão.** Vários clientes veem o mesmo estado; reconexão recupera o que perdeu.
5. **Voz primeiro, texto sempre.** Toda ação essencial tem caminho por voz.
6. **Reversível e portátil.** O projeto continua um repositório Git comum; worktrees e branches são
   o undo.
7. **Privado.** Dono único, allowlist, segredos no servidor, preview com token.

---

## Stack

| Camada | Tecnologia |
|---|---|
| API | Bun + TypeScript + Elysia |
| Web | React 19 + Vite + Tailwind + CodeMirror 6 |
| Agentes | DeepSeek Harness (ACP) com fallback direto DeepSeek |
| Runtime do agente | Node 24 (apenas sidecar DSH) |
| Dados | SQLite (`bun:sqlite`) + PVC |
| Tempo real | WebSocket + event log + Yjs |
| Git/GitHub | `git` CLI + GitHub REST |
| Cache GitHub | SQLite L2 + LRU em memória + ETag/304 |
| Testes | Bun test + Playwright |
| Deploy | k3s `teintinu-net` + Traefik + cert-manager |

---

## Arquitetura em uma tela

```mermaid
flowchart LR
  PO[PO desktop/celular] -->|HTTPS/WSS| WEB[React]
  WEB --> API[Bun API]
  API --> DB[(SQLite)]
  API --> FS[(PVC /data/fred)]
  API -->|ACP| DSH[DSH / Node 24]
  DSH -->|MCP| API
  DSH --> LLM[DeepSeek API]
  API --> CACHE[(cache GitHub)]
  CACHE --> GH[GitHub REST + git]
  API --> NET[teintinu-net]
```

- **Projeto** = repositório Git + configuração (branches, hostname, comandos, preview).
- **Workspace** = clone local + worktrees por tarefa.
- **Thread** = conversa ligada a um papel.
- **Draft PR** = PR aberto pelo agente ao final; o PO revisa, marca ready e mergeia.
- **Evento** = registro ordenado e persistido do que aconteceu no projeto.
- **Cache GitHub** = cópia local com TTL/ETag; o GitHub é fonte de verdade, não dependência síncrona.

Detalhes em [SPECS.md](./SPECS.md).

### Cache do GitHub

O backend mantém **L1 em memória + L2 em SQLite** (`github_cache`), com TTL por recurso, `ETag`/
`If-None-Match` (304), single-flight, stale-while-revalidate e orçamento de rate limit. O frontend
usa TanStack Query e invalidação por WS; **nunca** chama o GitHub direto. A segunda abertura de um
projeto não gera chamada de leitura, e um 403/429 serve cache em vez de estourar o limite. O
`fetch` do Git também é manual/agendado (5 min ativo); `status/diff/log` são locais.

---

## Como rodar (quando o scaffold existir)

Pré-requisitos:

- Bun 1.3+
- Node 24.9+ (somente para o DSH)
- Git 2.40+
- Conta GitHub com PAT fine-grained
- Client ID do Google (login)
- Chave DeepSeek

```bash
bun install
cp .env.example .env.local      # preencha os segredos
bun run dev                     # API + web
# web: http://localhost:5173
# api: http://localhost:3000
```

Testes e build:

```bash
bun run typecheck
bun run lint
bun test
bun run test:e2e
bun run build
```

Sem `GITHUB_TOKEN`/`DEEPSEEK_API_KEY`, o app sobe em modo parcial (UI e projetos mockados), mas não
executa agentes nem operações reais.

---

## Configuração

As variáveis completas estão em [`.env.example`](./.env.example). As principais:

| Variável | Para quê |
|---|---|
| `PUBLIC_ORIGIN` | Origem do web (`http://localhost:5173` ou `https://fred.teintinu.com`) |
| `PUBLIC_BASE_URL` | Base das URLs de preview (`http://localhost:3000` ou `https://fred.teintinu.com`) |
| `DATA_DIR` | Diretório de dados (SQLite, repos, worktrees, Yjs) |
| `GOOGLE_CLIENT_ID` | Login Google |
| `ALLOWED_EMAILS` | Allowlist; padrão: o dono |
| `SESSION_SECRET` | Assinatura do cookie de sessão |
| `SECRETS_KEY` | Criptografia de segredos em repouso |
| `GITHUB_TOKEN` | Clone/push/issues/PR |
| `GITHUB_SYNC_INTERVAL_MS` | Sync de projeto ativo (padrão 60 s) |
| `GITHUB_CACHE_MAX_MB` | Limite do cache local (padrão 50 MB) |
| `GITHUB_RATE_RESERVE_PERCENT` | Reserva do rate limit (padrão 20%) |
| `GITHUB_WEBHOOK_SECRET` | HMAC do webhook (opcional) |
| `DEEPSEEK_API_KEY` | LLM |
| `DSH_NODE_BIN` | Node 24 usado só pelo DSH |
| `AGENT_ENGINE` | `dsh-acp` (padrão) ou `direct` |
| `MCP_TOKEN_SECRET` | Tokens efêmeros do MCP interno |
| `STT_PROVIDER` / `TTS_PROVIDER` | Voz (`browser` por padrão) |

**Nunca** comite `.env.local` nem segredo real.

---

## Deploy

Fred roda em `https://fred.teintinu.com`, na rede `teintinu-net`:

1. A imagem é publicada em `ghcr.io/teintinu/fred:<tag>` (GitHub Actions em tag `v*`).
2. O projeto é cadastrado no gerenciador `net.teintinu.com` com:
   - hostname `fred.teintinu.com`;
   - repositório deste repo;
   - branch `production`;
   - manifesto `deploy/kubernetes.yaml`;
   - auth `none` (Fred tem login próprio);
   - porta `3000`;
   - health `/health`.
3. **Preparar projeto** no gerenciador cria DNS, Ingress, TLS e valida `/health` + `/ready`.
4. O namespace é `fred`; o PVC `fred-data` guarda SQLite, repos, worktrees e Yjs.

O deploy é **manual** e só acontece quando o PO pede. Merge na `production` não publica sozinho.

Para validar o build sem tocar no cluster:

```bash
./scripts/deploy.sh --dry-run
```

O manifesto usa **uma réplica** e `strategy: Recreate` porque SQLite + PVC RWO têm um único escritor.
Zero downtime exigiria Postgres + Redis + storage compartilhado (pós-MVP).

---

## Estrutura planejada

```text
apps/
  api/        Bun + Elysia + WS + MCP + agent runtime + git/GitHub
  web/        React + Vite + CodeMirror + Yjs
packages/
  shared/     contratos Zod e tipos de API
  domain/     entidades e regras puras
  agent/      DSH ACP + engine direct
  git/        git CLI, worktrees, diff, gate
  github/     REST, issues, PRs
  realtime/   event log, rooms, Yjs, presença
  storage/    SQLite, migrações, repositórios
  preview/    preview estático, token, CSP
deploy/
  kubernetes.yaml
docs/
  adr/        decisões históricas
```

---

## Documentação

| Arquivo | Conteúdo |
|---|---|
| [PRD.md](./PRD.md) | Produto, jornadas, requisitos, MVP, riscos |
| [SPECS.md](./SPECS.md) | Arquitetura, modelo, APIs, agentes, tempo real, deploy |
| [PLAN.md](./PLAN.md) | Fases, backlog inicial, testes, critérios |
| [AGENTS.md](./AGENTS.md) | Regras para agentes que trabalham neste repo |
| [docs/adr/](./docs/adr/) | Decisões históricas (spike DSH) |

---

## Segurança e limites do MVP

- **Dono único:** login Google + allowlist; nenhum projeto é público.
- **Agentes sem shell nativo:** só ferramentas MCP com escopo; comandos declarados pelo projeto. No MVP, comandos rodam no mesmo pod — opere apenas projetos confiáveis.
- **Draft PR:** o agente faz stage/commit/push e abre o PR como draft; o PO revisa, marca ready e mergeia. O agente nunca mergeia.
- **Preview isolado:** token, CSP sandbox, sem cookie do Fred, `noindex`.
- **Deploy:** só pelo gerenciador, sob pedido; o Fred apenas abre a URL publicada.
- **Uma réplica:** sem escala horizontal no MVP; WebSocket/Yjs em memória + event log no SQLite.
- **Toolchains do runner:** Bun, Node 24, Python 3, Go e Rust; outras stacks são leitura/edição até
  um runner por projeto.
- **Preview dinâmico e multiusuário:** pós-MVP.
- **Cache GitHub:** persistente e por projeto; pode servir dado stale (marcado) e é local a uma
  réplica. O webhook é opcional; sem ele, TTL + sync cobrem.

---

## Licença e privacidade

Uso privado do dono. Conteúdo de repositórios, mensagens e áudio (quando habilitado) não é público;
segredos ficam no servidor. Consulte o PRD para retenção e LGPD.
