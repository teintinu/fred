/* ============================================================
   RASCUNHO — MATERIAL LEGADO. SOMENTE LEITURA E SOMENTE SOB PEDIDO EXPLICITO DO PO.
   Este arquivo nao e fonte de verdade do Fred. O conteudo abaixo foi
   preservado como referencia historica do produto anterior (documentacao
   em Markdown, gerada antes da especificacao V6.0).
   Regras:
     a) o agente nao le esta pasta por iniciativa propria;
     b) nao editar, nao citar como contrato e nao copiar Markdown daqui;
     c) a fonte de verdade atual esta em docs/ e AGENTS.md.
   Origem: fred-ws/fred/PLAN.md (clone: github.com/teintinu/fred)
   ============================================================ */

# PLAN — Fred: execução do cockpit multi-projeto

| Campo | Valor |
|---|---|
| Versão | 2.0 — cockpit multi-projeto |
| Data | 2026-12-03 |
| Status | Pronto para o PO confirmar o backlog |
| Fontes | [PRD.md](./PRD.md) (produto) · [SPECS.md](./SPECS.md) (arquitetura) · [AGENTS.md](./AGENTS.md) (regras) |
| Processo | Kit PO-Driven do workspace: issue primeiro, uma branch/worktree por tarefa, `REPORT`, draft PR e revisão do PO |
| Idioma | Docs/UI pt-BR; código, commits, issues e Gherkin em inglês |

> Este plano é uma proposta de sequência, não uma promessa de data. O backlog real vive no GitHub
> Issues; este arquivo explica a ordem, os cortes e os critérios de pronto. O PO pode reordenar.

---

## 1. Resumo

O MVP entrega uma aplicação web em `https://fred.teintinu.com` onde o PO:

1. cadastra e alterna entre projetos Git;
2. conversa com o Conductor e com papéis;
3. vê o trabalho em tempo real em vários clientes;
4. edita arquivos colaborativamente;
5. revisa draft PRs e faz merge;
6. abre protótipo e deploy;
7. usa voz no celular.

A construção segue o fluxo do kit: cada entrega é uma Story pequena, com issue, branch/worktree,
Gherkin, testes e `REPORT`. O agente publica um draft PR ao final; o PO revisa, marca ready e mergeia.

**Duração-alvo:** 9–11 semanas, um desenvolvedor + agentes, com os cortes abaixo.

---

## 2. Escopo e cortes

### 2.1 Must (MVP)

- Login Google + allowlist; sessão; CSRF; WS autenticado.
- Projetos: cadastrar, clonar, listar, alternar, editar, arquivar; isolamento; múltiplos projetos.
- Git: status/diff/branch/worktree; `git.publish` → stage/commit/push/draft PR; o PO revisa e mergeia.
- GitHub: issues/comentários; leitura de PR; vínculo issue ↔ branch ↔ PR.
- Agentes: Conductor + papéis; DSH ACP; ferramentas de FS/Git/GitHub/exec; streaming; `REPORT`.
- Tempo real: event log, WS, replay, presença.
- Yjs: edição colaborativa de texto; escrita de agente vira proposta quando há humano.
- Voz: push-to-talk, comandos, confirmação, TTS do navegador.
- Preview estático e abertura da URL de produção.
- Persistência em SQLite/PVC; restart sem perda.
- Deploy no teintinu-net com `/health` e `/ready`.

### 2.2 Should (se couber)

- Notificações de draft PR/turno.
- Busca FTS em mensagens/decisões.
- Stage do GitHub Project atualizado automaticamente.
- Métricas de custo por projeto.
- Reconexão com snapshot após gap grande.

### 2.3 Could (pós-MVP)

- Preview dinâmico em sandbox.
- Deploy disparado pelo Fred (sob pedido explícito).
- GitHub App em vez de PAT.
- Multiusuário e papéis humanos.
- Múltiplas réplicas (Postgres + Redis).
- PWA instalável e push notifications.
- App móvel nativo.

### 2.4 Won't (explícito)

- Editor de documentos/PDF/ABNT.
- Swift, Kotlin, Android Auto, Flutter, React Native.
- Shell livre para o agente no host.
- Deploy automático por merge/cron.
- Marketplace/plugins de terceiros.

---

## 3. Premissas e dependências

| Item | Premissa | Se falhar |
|---|---|---|
| DSH ACP | Múltiplas sessões + MCP HTTP + perfil sem ferramentas nativas | Fallback `direct`; registrar ADR e seguir |
| Node 24 | Disponível na imagem | Custom image com Node 24.9+ |
| GitHub | PAT fine-grained com repo/issues/PR | Reduzir escopo para leitura + PR manual do PO |
| Google | Client ID e origem `https://fred.teintinu.com` autorizados | Login local + aviso; resolver antes do deploy |
| teintinu-net | Catálogo aceita `deploy/kubernetes.yaml` e imagem GHCR | Deploy manual via script; manter health/ready |
| PVC | `local-path` RWO com 20 GiB | StorageClass alternativa; ajustar manifesto |
| LLM | DeepSeek API acessível do pod | Motor `direct` com mesmo provedor |
| Voz | Web Speech no Chrome/Safari do dono | Fallback STT em lote; texto sempre |

---

## 4. Fases

Cada fase termina com um **REPORT** ao PO e um portão de decisão. Nenhuma fase começa com a
anterior “quase pronta”; o corte é explícito.

### Fase 0 — Spikes e decisões (1 semana) [GO/NO-GO]

**Objetivo:** provar o que o SPECS assume, sem construir produto.

Entregas:

- DSH ACP com **duas sessões simultâneas** (`session/new` × 2, prompts em paralelo).
- Tool MCP HTTP real chamada pelo DSH (ex.: `fs.read`).
- Perfil sem `bash`/`write`/`edit` nativos; confirmar que o agente só usa MCP.
- `session/resume` após restart do processo.
- Yjs + Bun WebSocket: dois clientes editando o mesmo texto.
- `git worktree` + commit + push + PR em repo de teste.
- GitHub REST: criar issue, comentar, abrir PR de teste.
- Imagem de produção: Bun + Node 24 + DSH + git; subir local e chamar `/health`.
- Deploy de um “hello world” em `fred.teintinu.com` via catálogo (DNS/TLS/health).

**Portão:** se DSH multi-sessão ou MCP falhar de forma não contornável, o PO decide: motor `direct`
(mais simples) ou continuar com DSH e reduzir concorrência. Sem decisão, não avançar.

### Fase 1 — Fundação (1,5 semana)

**Objetivo:** esqueleto que roda, autentica e persiste.

- Monorepo Bun + workspaces; Biome; TypeScript strict; scripts.
- `packages/shared` (Zod), `packages/domain`, `packages/storage` com migrações.
- App web (React/Vite/Tailwind) com shell: login, lista de projetos, layout.
- API Elysia: `/health`, `/ready`, auth Google, sessão, CSRF, CORS, erros.
- SQLite WAL + migrações idempotentes; data dir; backup local.
- Logs estruturados; request id; testes de fundação.
- Deploy contínuo manual para `fred.teintinu.com` (ainda sem projetos).

**Critério:** login do dono, `/health` 200, restart preserva sessão, CI unit verde.

### Fase 2 — Projetos e Git (2 semanas)

**Objetivo:** cadastrar, clonar, alternar e operar Git com segurança.

- Cadastro/edição/arquivamento; validação de URL/branches/comandos.
- Clone assíncrono com progresso; sync `fetch`/`pull --ff-only`.
- Workspace por projeto; worktree por task; lista/status/diff/arquivos.
- `packages/git` com operações permitidas e bloqueio das destrutivas.
- Stage explícito do PO; UI de Mudanças com seleção de arquivos.
- Publicação: `git.publish` faz stage/commit/push/draft PR com `Closes #n` (GitHub ainda mockado).
- Isolamento e fila por projeto; testes com repos temporários.
- UI: lista de projetos, status, troca, worktree ativa.

**Critério:** dois projetos reais clonados; worktree criada; stage do PO; commit/push/PR em repo de
teste; nenhum agente consegue stage/commit.

### Fase 3 — Agentes e papéis (2 semanas)

**Objetivo:** conversar com o Conductor e papéis, com ferramentas e streaming.

- `packages/agent`: interface `AgentEngine`, `DshAcpEngine`, `DirectEngine`, seleção por env.
- Sessões por thread; bootstrap; contexto; modelo/esforço; resume; cancelamento.
- MCP interno com token por turno; ferramentas `fs.*`, `git.*` de leitura, `exec.run`,
  `github.issue.*`, `git.publish`, `ui.*`, `agent.dispatch`.
- GitHub em fake + cache L1 em memória nesta fase; REST real com cache L2 entra na Fase 6.
- Matriz de papéis em `packages/domain/src/roles.ts`; skills embutidas (Conductor, GPM, SM, PM, BA,
  TL, SA, QA, DevOps, stack-bun/stack-web).
- Streaming de texto/tool calls para o WS; persistência de mensagens/turnos.
- Política de publicação: `git.publish` ao final; turno termina com `REPORT` e draft PR.
- UI: thread, seletor de papel, mensagens, tool cards, botão parar, custo.
- Limites de token/tempo/concorrência; fallback e erro visível.

**Critério:** um prompt real produz plano, tool calls, edição em worktree e `REPORT`; o agente não
consegue commit; o segundo cliente vê o streaming.

### Fase 4 — Tempo real e colaboração (1,5 semana)

**Objetivo:** o mesmo projeto em vários clientes, com presença e edição.

- Event log persistido antes do broadcast; replay por `seq`; snapshot em gap grande.
- WS: subscribe, prompt, cancel, presence, yjs; backoff/reconexão.
- Rooms em memória; presença (arquivo, cursor, voz); TTL.
- Yjs: doc por arquivo; persistência; materialização atômica no disco; awareness.
- Política de escrita do agente (proposta se humano ativo); UI de proposta/diff.
- Testes de dois navegadores (Playwright) e reconexão.

**Critério:** dois clientes veem a mesma conversa, cursor e edição; derrubar/reconectar recupera o
que perdeu; escrita de agente não sobrescreve edição humana.

### Fase 5 — Voz, protótipo e deploy (1 semana)

**Objetivo:** comandar e abrir telas sem teclado.

- Push-to-talk, transcrição interina, legendas; TTS do navegador; barge-in.
- Parser de comandos: abrir protótipo/deploy, trocar projeto, status, parar, revisar PR.
- Confirmação explícita para marcar ready/parar; transcrição editável.
- Fallback `/api/voice/transcribe` (≤120 s) sem persistir áudio.
- Preview estático: publicar, token, CSP sandbox, rota `/preview/:token/*`.
- `ui.open_preview` / `ui.open_deploy`; validação de saúde da URL de produção.
- Testes com áudio mockado e preview.

**Critério:** por voz, o PO troca de projeto, abre protótipo e abre deploy; ações destrutivas exigem
“confirmar”; preview não vaza cookie nem executa fora do sandbox.

### Fase 6 — Publicação e GitHub (1 semana)

**Objetivo:** fechar o ciclo com o GitHub real e a UI de revisão.

- GitHub REST real: issues, comentários, PRs, milestones.
- **Cache GitHub L1/L2:** memória + SQLite, TTL por recurso, `ETag`/`If-None-Match` (304), single-flight,
  stale-while-revalidate, invalidação após escrita e orçamento de rate limit com backoff.
- Frontend com TanStack Query (`staleTime` 30 s) e invalidação por WS; nenhuma chamada direta ao
  GitHub. Webhook HMAC opcional para invalidar sem polling.
- Métricas de hit/miss, 304, stale, requisições e rate limit remaining.
- Publicação: card com branch/issue/arquivos/diff e **draft PR**; o agente publica, o PO revisa.
- Validações do gate (worktree, staged, issue, checks opcionais); rollback lógico em falha.
- `task.update_stage` no Project (best-effort).
- Auditoria de publicações; histórico; notificações de PR draft.
- Teste de contrato com repo real em `GITHUB_E2E=1`.

**Critério:** issue criada, branch/worktree, edição, `git.publish` com `Closes #n` e milestone;
o draft PR aparece no GitHub; cache local com hit ≥ 80% e nenhuma chamada por render; rate limit com
folga; nenhum agente marca ready ou mergeia.

### Fase 7 — Hardening, deploy e aceitação (1 semana)

**Objetivo:** publicar e provar o MVP.

- Imagem de produção (GHCR ou import), manifesto, PVC, Secret, probes, Ingress.
- Catálogo do teintinu-net (`fred`), DNS, TLS, deploy manual, verificação.
- Carga: 5 projetos, 20 clientes, 100 eventos/s, cache/rate limit; corrigir gargalos.
- Segurança: auth, CSRF, path traversal, command injection, prompt injection, preview.
- Backup/restore; runbooks; alertas; custo.
- E2E completo; documentação final; `REPORT` de aceitação.

**Critério:** `https://fred.teintinu.com` com login, dois projetos, dois clientes, voz, draft PR e
preview; `/health` e `/ready` 200; restart preserva dados; nenhum segredo em log.

---

## 5. Cronograma

| Semana | Fase | Marco |
|---|---|---|
| 1 | 0 | GO/NO-GO do DSH + deploy hello world |
| 2–3 | 1 | Login + shell + SQLite em produção |
| 4–5 | 2 | Dois projetos + worktree + draft PR mock |
| 6–7 | 3 | Conductor + papéis + ferramentas + streaming |
| 8 | 4 | Dois clientes + Yjs + presença |
| 9 | 5 | Voz + preview + abrir deploy |
| 10 | 6 | GitHub real + PR + auditoria |
| 11 | 7 | Hardening + aceitação |

> Se a Fase 0 falhar no DSH, o cronograma ganha 1–2 semanas para o motor `direct`; o restante não
> muda.

---

## 6. Backlog inicial (proposta para o PO)

Cada linha vira issue no GitHub (tipo Task, sub-issue da Story) e uma branch/worktree. O sufixo é a
fase: `plan | proto | impl | test | spec | ops | fix`.

```text
EPIC  EP-01 Fundação e acesso
├─ FEATURE Fundação técnica
│  ├─ STORY Como PO, quero entrar no Fred e ver meus projetos
│  │  ├─ TASK be-foundation-impl     (Bun, SQLite, auth, health)
│  │  ├─ TASK web-shell-impl         (React, login, layout)
│  │  └─ TASK ops-deploy-ops         (imagem, manifesto, catálogo)
│  └─ STORY Como PO, quero que o Fred sobreviva a restart
│     └─ TASK be-persistence-impl    (migrações, backup, restore)
├─ FEATURE Projetos
│  ├─ STORY Como PO, quero cadastrar e alternar entre projetos
│  │  ├─ TASK be-projects-impl
│  │  └─ TASK web-projects-impl
│  └─ STORY Como PO, quero trabalhar em uma branch/worktree por tarefa
│     ├─ TASK be-git-impl
│     └─ TASK be-git-test
├─ FEATURE Agentes
│  ├─ STORY Como PO, quero conversar com o Conductor e ver o trabalho
│  │  ├─ TASK be-agent-runtime-impl
│  │  ├─ TASK be-agent-tools-impl
│  │  └─ TASK web-agent-ui-impl
│  └─ STORY Como PO, quero abrir um papel e receber um REPORT
│     ├─ TASK be-roles-impl
│     └─ TASK qa-agent-test
├─ FEATURE Tempo real
│  ├─ STORY Como PO, quero ver o mesmo projeto em dois dispositivos
│  │  ├─ TASK be-realtime-impl
│  │  └─ TASK web-realtime-impl
│  └─ STORY Como PO, quero editar um arquivo junto com o agente
│     ├─ TASK be-yjs-impl
│     └─ TASK web-yjs-impl
├─ FEATURE Voz e telas
│  ├─ STORY Como PO, quero comandar por voz no celular
│  │  ├─ TASK web-voice-impl
│  │  └─ TASK be-voice-impl
│  └─ STORY Como PO, quero abrir protótipo e deploy
│     ├─ TASK be-preview-impl
│     └─ TASK be-deploy-open-impl
├─ FEATURE Publicação
│  ├─ STORY Como PO, quero revisar draft PRs e fazer merge
│  │  ├─ TASK be-publish-impl
│  │  ├─ TASK be-github-impl
│  │  └─ TASK web-publish-impl
│  ├─ STORY Como PO, quero que o Fred não sobrecarregue o GitHub
│  │  ├─ TASK be-github-cache-impl
│  │  ├─ TASK be-github-cache-test
│  │  └─ TASK web-query-cache-impl
│  └─ STORY Como PO, quero que o Fred seja publicado em fred.teintinu.com
│     ├─ TASK ops-release-ops
│     └─ TASK qa-e2e-test
```

### 6.1 Tabela de tarefas

| Task id | Tipo | Depende de | Entrega |
|---|---|---|---|
| `be-foundation-impl` | impl | — | API, auth, SQLite, health/ready |
| `web-shell-impl` | impl | `be-foundation-impl` | Login, shell, lista vazia |
| `ops-deploy-ops` | ops | `be-foundation-impl` | Imagem, manifesto, catálogo |
| `be-persistence-impl` | impl | `be-foundation-impl` | Migrações, backup, restore |
| `be-projects-impl` | impl | `be-foundation-impl` | CRUD + clone |
| `web-projects-impl` | impl | `be-projects-impl`, `web-shell-impl` | Lista/troca/config |
| `be-git-impl` | impl | `be-projects-impl` | Status/diff/worktree/stage/gate |
| `be-git-test` | test | `be-git-impl` | Repos temporários, destrutivas bloqueadas |
| `be-agent-runtime-impl` | impl | `be-foundation-impl` | DSH/direct, sessões |
| `be-agent-tools-impl` | impl | `be-agent-runtime-impl`, `be-git-impl` | MCP tools |
| `web-agent-ui-impl` | impl | `web-shell-impl`, `be-agent-runtime-impl` | Thread, streaming |
| `be-roles-impl` | impl | `be-agent-tools-impl` | Papéis + matriz |
| `qa-agent-test` | test | `be-roles-impl` | Permissões e REPORT |
| `be-realtime-impl` | impl | `be-foundation-impl` | Event log, WS |
| `web-realtime-impl` | impl | `be-realtime-impl` | Presença, replay |
| `be-yjs-impl` | impl | `be-realtime-impl` | Yjs, proposta de escrita |
| `web-yjs-impl` | impl | `be-yjs-impl` | Editor, cursores |
| `web-voice-impl` | impl | `web-agent-ui-impl` | Push-to-talk, comandos |
| `be-voice-impl` | impl | `be-foundation-impl` | Fallback STT |
| `be-preview-impl` | impl | `be-projects-impl` | Preview/token/CSP |
| `be-deploy-open-impl` | impl | `be-projects-impl` | Abrir produção/health |
| `be-publish-impl` | impl | `be-git-impl` | `git.publish`: stage/commit/push/draft PR |
| `be-github-impl` | impl | `be-publish-impl` | REST issues/PR |
| `be-github-cache-impl` | impl | `be-github-impl` | Cache L1/L2, ETag/304, TTL, rate limit |
| `be-github-cache-test` | test | `be-github-cache-impl` | TTL/304/429/invalidação/isolamento |
| `web-query-cache-impl` | impl | `web-projects-impl` | TanStack Query + invalidação WS |
| `web-publish-impl` | impl | `be-publish-impl` | UI de Mudanças/draft PR |
| `ops-release-ops` | ops | todas | Deploy final |
| `qa-e2e-test` | test | todas | E2E completo |

**Ordem de criação:** Epic → Features → Stories → Tasks, com `--parent`, `--due` e milestone. Só
depois do “ok” do PO; a proposta acima é o formato de backlog, não issues já criadas.

### 6.2 Histórias com critérios de aceitação

As histórias abaixo são as de maior risco; cada uma tem ≤ 5 cenários e vira issue antes da branch.

**S1 — Dois clientes no mesmo projeto**

```gherkin
Scenario: Evento chega ao segundo cliente
  Given o PO abriu o projeto em dois navegadores
  When envia um prompt no primeiro
  Then o segundo recebe a mensagem em até 1 segundo
  And a presença mostra dois clientes

Scenario: Reconexão recupera o que perdeu
  Given o segundo cliente ficou offline por 30 segundos
  When ele reconecta com o último seq conhecido
  Then recebe os eventos perdidos em ordem
```

**S2 — Agente edita sem publicar**

```gherkin
Scenario: Edição em worktree
  Given uma thread do papel TL com issue e worktree
  When o agente escreve em um arquivo
  Then o diff aparece em Mudanças
  And nenhum commit foi criado
  And o turno termina com REPORT
```

**S3 — Publicação do agente**

```gherkin
Scenario: Agente publica um draft PR
  Given uma branch com os arquivos da tarefa e issue aberta
  When o agente termina e chama git.publish
  Then o Fred faz stage, commit e push
  And abre um draft PR com "Closes #<issue>"
  And o PR permanece draft

Scenario: Publicação inválida não publica
  Given uma branch com issue fechada ou check falhando
  When o agente tenta publicar
  Then nada é commitado nem enviado
  And a lista de pendências é exibida
```

**S4 — Voz e telas**

```gherkin
Scenario: Abrir protótipo por voz
  Given um preview publicado
  When o PO diz "mostrar protótipo"
  Then o Fred abre a URL no contexto do projeto

Scenario: Abrir deploy
  Given a URL de produção saudável
  When o PO diz "abrir o deploy"
  Then o Fred abre a URL em nova aba
```

**S5 — Escrita do agente com humano no arquivo**

```gherkin
Scenario: Proposta em vez de sobrescrita
  Given o PO está editando src/a.ts e o agente escreve no mesmo arquivo
  When a ferramenta fs.write é chamada
  Then o Fred cria uma proposta com diff
  And não sobrescreve o texto do PO
  And o PO pode aplicar ou rejeitar
```

**S6 — Cache GitHub e rate limit**

```gherkin
Scenario: Segunda abertura não chama o GitHub
  Given o projeto "fred" já foi aberto e o cache está válido
  When o PO recarrega a página e abre a lista de issues
  Then a lista vem do cache local
  And nenhuma requisição de leitura é feita ao GitHub

Scenario: Rate limit esgotado serve cache
  Given o GitHub responde 403/429
  When a UI pede issues
  Then o Fred serve o cache marcado como stale
  And agenda um retry para o reset do limite
  And a UI mostra "atualizado há X"
```

---

## 7. Plano de testes

| Fase | Unit | Integração | E2E | Manual |
|---|---|---|---|---|
| 0 | — | spikes | — | DSH/Yjs/GitHub |
| 1 | auth, domínio | SQLite, health | login | deploy hello |
| 2 | git, publicação | repo temp | projetos | clone real |
| 3 | papéis, tools | DSH fake | conversa | agente real |
| 4 | event log | WS/Yjs | 2 clientes | reconexão |
| 5 | comandos | preview | voz mock | voz real |
| 6 | publish, GitHub, cache | REST cache mock | PR real | repo real |
| 7 | — | carga | aceitação | produção |

Matriz mínima de aceitação:

- [ ] Nenhum agente executa `git add/commit/push`, PR ou deploy (teste de política).
- [ ] `git.publish` com issue fechada/check falhando não publica.
- [ ] Dois clientes convergem; reconexão não duplica evento.
- [ ] Escrita de agente com humano ativo não perde texto.
- [ ] Preview não lê `.env`/`.git` e não compartilha cookie.
- [ ] Restart do pod preserva projetos, threads, eventos e estado de PRs draft.
- [ ] `/health` e `/ready` 200; deploy no teintinu-net.
- [ ] Logs sem segredo; CSP/CSRF/WS cobertos.

---

## 8. Plano de deploy

1. **Imagem:** GitHub Actions em tag `v*` → `ghcr.io/teintinu/fred:<tag>`; ou build/import manual.
2. **Secret:** `fred-env` no namespace `fred` com Google, DeepSeek, GitHub, sessão e chaves.
3. **Manifesto:** `deploy/kubernetes.yaml` (Deployment 1 réplica, PVC 20 GiB, Service, Ingress,
   probes, `Recreate`).
4. **Catálogo teintinu-net:** adicionar `fred` com hostname, repo, branch `production`, manifest,
   auth `none`, porta 3000, health `/health`.
5. **Preparar projeto:** clicar no gerenciador; ele cria DNS A, Ingress, TLS e valida
   `/health` + `/ready`.
6. **Verificação:** `curl https://fred.teintinu.com/health`, login, dois projetos, dois clientes,
   preview, draft PR de teste.
7. **Rollback:** reaplicar a tag anterior; o PVC não é apagado; SQLite compatível com migrações
   aditivas.

Comandos locais (sem tocar no cluster):

```bash
bun install
bun run typecheck
bun test
bun run build
./scripts/deploy.sh --dry-run   # build/empacotamento apenas
```

O deploy real é manual, no gerenciador ou por script autorizado; **nunca** por merge, cron ou
agente.

---

## 9. Riscos e contingências

| Risco | Prob. | Impacto | Contingência |
|---|---|---|---|
| DSH não suporta 2 sessões estáveis | média | alto | Motor `direct`; reduzir concorrência; ADR |
| Yjs + escrita de agente gera perda | média | alto | Proposta em vez de write; testes de concorrência |
| Comando do projeto escapa do sandbox | baixa | crítico | Sem shell; allowlist; cwd/realpath; revisão de segurança |
| Token GitHub vaza | baixa | crítico | Env/Secret; redaction; rotação; fine-grained |
| Rate limit do GitHub estoura | alta | alto | Cache L1/L2, ETag/304, orçamento, backoff, fila, webhook; stale |
| Cache stale engana o PO | média | médio | Timestamp “atualizado há X”, refresh manual, invalidação pós-escrita |
| SQLite corrompe/lock | baixa | alto | WAL, fila, backup, `VACUUM INTO`; migrar Postgres se recorrente |
| Custo de LLM estoura | média | médio | Tetos por turno/projeto; flash para papéis simples |
| Preview XSS/SSRF | média | alto | CSP sandbox, token, sem cookie, sem rede |
| Deploy do Fred indisponível | média | médio | health/ready; rollback; manter versão anterior |
| Google origem não autorizada | baixa | alto | Configurar antes da Fase 1; login local no dev |
| Uma réplica cai | baixa | médio | restart do k8s; PVC; backup; aceitar downtime curto |

---

## 10. Portões de decisão

- **G0 (fim da Fase 0):** DSH multi-sessão + MCP + resume. Se falhar, PO escolhe `direct` ou reduz
  escopo.
- **G1 (fim da Fase 2):** a publicação draft PR funciona e nenhum agente faz merge/ready. Se não, parar
  e corrigir antes de agentes.
- **G2 (fim da Fase 4):** dois clientes + Yjs estáveis. Se não, congelar colaboração e priorizar
  leitura em tempo real.
- **G3 (fim da Fase 6):** PR real com `Closes #n` e milestone. Se o GitHub falhar, manter PR manual
  do PO e registrar.
- **G4 (fim da Fase 7):** aceitação do MVP em produção.

---

## 11. Definição de pronto (por tarefa)

- [ ] Comportamento implementado na camada correta (domínio/adaptador).
- [ ] Gherkin da Story coberto; testes unitários e de integração verdes.
- [ ] `bun run typecheck`, `bun run lint`, `bun test` passam.
- [ ] Sem segredo em código/log/evento/fixture.
- [ ] Acessibilidade básica (teclado, foco, contraste) quando UI.
- [ ] Eventos e logs com project/thread/turn id.
- [ ] Documentação/contrato atualizados se mudou.
- [ ] `REPORT` entregue; nenhum git/deploy sem o PO.
- [ ] Issue atualizada; Stage correto.
- [ ] Cache GitHub com hit ≥ 80%, nenhuma chamada por render/turno e rate limit com folga.

## 12. Definição de pronto do MVP

- [ ] Todos os critérios da seção 13 do PRD passam em produção.
- [ ] Dois projetos reais, dois clientes, voz, preview e draft PR.
- [ ] Nenhum caminho de agente para commit/push/PR/deploy.
- [ ] Restart e backup/restore testados.
- [ ] Cache GitHub persistente e rate limit seguro após reinício.
- [ ] `fred.teintinu.com` com TLS, `/health` e `/ready`.
- [ ] Runbook e alertas mínimos.
- [ ] PRD/SPECS/PLAN/README/AGENTS refletem o que está no ar.

---

## 13. Próximos passos imediatos

1. **PO confirma** as decisões abertas: DSH ACP (com fallback), preview estático, uma réplica,
   Google OIDC e PAT.
2. **Bootstrap do workspace** pelo kit (modo Adopt): criar `.dsh/`, worktrees, `.code-workspace`,
   validar o root e rodar `gh-flow.sh init` (quando o PO autorizar).
3. **Criar as issues** das Stories/Tasks da seção 6 (Epic → Feature → Story → Task), com milestone
   por data.
4. **Abrir a Fase 0** com a primeira task (`be-spike-dsh-impl` ou equivalente) e um `REPORT` com
   GO/NO-GO.
5. **Não** iniciar UI/feature antes do G0.

---

## 14. Backlog pós-MVP

- Postgres + Redis + múltiplas réplicas.
- Preview dinâmico em sandbox por projeto.
- Deploy disparado pelo Fred sob pedido explícito e com rollback.
- GitHub App, permissões por repositório.
- Multiusuário (PO + colaboradores) com papéis.
- Notificações push/PWA.
- Busca semântica na memória do projeto.
- Métricas de custo e qualidade por papel.
