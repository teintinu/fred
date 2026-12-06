/* ============================================================
   RASCUNHO — MATERIAL LEGADO. SOMENTE LEITURA E SOMENTE SOB PEDIDO EXPLICITO DO PO.
   Este arquivo nao e fonte de verdade do Fred. O conteudo abaixo foi
   preservado como referencia historica do produto anterior (documentacao
   em Markdown, gerada antes da especificacao V6.0).
   Regras:
     a) o agente nao le esta pasta por iniciativa propria;
     b) nao editar, nao citar como contrato e nao copiar Markdown daqui;
     c) a fonte de verdade atual esta em docs/ e AGENTS.md.
   Origem: fred-ws/fred/PRD.md (clone: github.com/teintinu/fred)
   ============================================================ */

# PRD — Fred: sala de controle de projetos com agentes

| Campo | Valor |
|---|---|
| Versão | 2.0 — cockpit multi-projeto |
| Data | 2026-12-03 |
| Status | Em revisão do PO |
| Fonte de verdade | Este PRD (produto) · [SPECS.md](./SPECS.md) (arquitetura atual) · [PLAN.md](./PLAN.md) (execução) |
| Idioma | Produto, interface e documentação em **pt-BR**; código, nomes de API, commits, issues e Gherkin em **inglês** |

> Esta versão substitui o editor vocal de documentos. O Fred v2 (macOS/Swift) foi removido do
> repositório e não é retomado. O artefato de trabalho agora é o **repositório Git**; o documento
> de produto é este conjunto de arquivos.

---

## 1. Resumo executivo

Fred é uma aplicação web, de dono único, para o PO conduzir **vários projetos de software ao mesmo
tempo**. Em uma única tela, o PO:

- adiciona e alterna entre projetos (repositórios Git);
- conversa por texto ou voz com agentes organizados nos **papéis** do fluxo PO-Driven;
- acompanha o trabalho acontecendo em tempo real — mensagens, ferramentas, arquivos, diffs, issues,
  branches e PRs;
- revisa o **draft PR** e faz merge quando estiver pronto;
- abre a tela do **protótipo** ou o **projeto já publicado** sem sair do fluxo.

O backend é a autoridade sobre projetos, workspaces, agentes, PRs draft e eventos. O frontend é uma
sala de controle: mostra o estado real, não uma simulação. Duas abas, dois dispositivos ou dois
navegadores no mesmo projeto veem a mesma conversa e o mesmo estado, ao vivo.

O produto não é um IDE completo nem um substituto do GitHub. É a **camada de comando e conversa** que
liga o PO, os agentes e os repositórios.

---

## 2. Contexto e problema

O fluxo PO-Driven já existe no workspace: issues no GitHub, uma branch/worktree por tarefa, papéis
(GPM, SM, PM, BA, TL, SA, QA, DevOps, especialistas de stack), relatórios `REPORT`, ordens
`DISPATCH` e publicação de draft PR ao final da tarefa. Na prática, ele é operado em pedaços:

| Hoje | Consequência |
|---|---|
| Terminal + vários agentes + GitHub + abas de deploy | O PO troca de contexto o tempo todo e perde o fio do que cada projeto está fazendo |
| Conversa do agente em um terminal que só uma pessoa vê | Um segundo dispositivo não acompanha; não há presença nem continuidade visual |
| Trabalho do agente em arquivos invisíveis até o fim | O PO só descobre o rumo quando o agente termina |
| Publicação e commit no terminal | O gate do kit fica manual e fácil de furar |
| Deploy e protótipo em outra ferramenta | “Abrir o protótipo” e “abrir o deploy” não fazem parte da conversa |
| Voz só no sistema operacional | No celular, o PO não consegue comandar o projeto sem digitar |

O problema central: **falta uma sala de controle compartilhada, em tempo real, para o PO operar
vários projetos com agentes sem perder o controle do que é revisado e publicado.**

---

## 3. Visão de produto

> **Fred é a sala de controle do PO para projetos com agentes.**
> O PO escolhe o projeto, conversa com o papel certo, vê o trabalho ao vivo, revisa o draft PR
> e abre o protótipo ou o deploy — por texto ou por voz.

Três compromissos definem o produto:

1. **O repositório é a verdade.** Fred lê e escreve no Git; issues, branches, commits e PRs continuam
   sendo os artefatos duráveis. Fred não inventa um documento paralelo.
2. **O PO decide.** Agentes trabalham e publicam um **draft PR** ao final. Nenhum agente faz merge,
   marca ready, revisa, release ou deploy; o PO revisa e mergeia.
3. **Tempo real é padrão.** Conversa, ferramentas, arquivos e presença são transmitidos a todos os
   clientes do projeto; recarregar a página não perde o fio.

---

## 4. Usuário e contextos

### 4.1 Usuário primário

O **PO** (Product Owner), dono do projeto e da conta. Hoje: uma pessoa
(`josefernandotolentino@gmail.com`), allowlist configurável. O PO:

- decide prioridade, escopo e o que é publicado;
- revisa draft PRs e faz merge;
- conversa com os papéis e cobra o `REPORT`;
- usa desktop em casa/trabalho e celular na rua;
- valoriza voz quando está longe do teclado.

### 4.2 Contextos

| Contexto | O que o PO faz | Requisito dominante |
|---|---|---|
| Desktop, foco profundo | Conversa longa, revisa diffs, abre várias abas | Densidade, teclado, diff legível |
| Notebook + segundo monitor | Acompanha o agente enquanto faz outra coisa | Tempo real, notificações, presença |
| Celular/PWA | Dita um comando, revisa o PR, abre o deploy | Voz, uma mão, respostas curtas |
| Volta depois de horas | Entende o que aconteceu e o que espera decisão | Resumo, pendências, auditoria |

### 4.3 Fora do usuário primário (por enquanto)

Colaboradores com papéis diferentes, clientes e o público. O MVP é **dono único**; múltiplos
dispositivos do mesmo dono são suportados. Multiusuário é evolução, não MVP.

---

## 5. Objetivos e não objetivos

### 5.1 Objetivos (MVP)

1. Cadastrar, clonar, listar e alternar entre **múltiplos projetos** com isolamento.
2. Conversar com um **Conductor** por projeto e abrir threads por **papel**.
3. Ver, em tempo real, mensagens, tool calls, diffs, arquivos e status em **qualquer cliente**.
4. Editar arquivos de texto de forma colaborativa (Yjs) com presença e cursores.
5. Operar Git com segurança: status/diff/branch/worktree; **ao final da tarefa, o agente faz
   stage/commit/push e abre um draft PR**; o PO revisa e mergeia.
6. Criar e comentar issues; ler PRs; manter o vínculo issue ↔ branch ↔ PR.
7. Abrir o **protótipo** do projeto e o **projeto publicado** a partir de um comando ou tool call.
8. Receber prompts e comandos por **voz** em pt-BR, com transcrição e confirmação.
9. Persistir tudo (projetos, mensagens, eventos, estado de PRs draft) e sobreviver a restart.
10. Rodar em `https://fred.teintinu.com`, com login, TLS, health/ready e deploy pelo teintinu-net.
11. Reduzir chamadas ao GitHub com **cache local persistente**, ETag/304 e orçamento de rate limit.

### 5.2 Não objetivos (MVP)

- Substituir GitHub, IDE, terminal ou CI.
- Editar documentos longos/PDF/ABNT (produto anterior).
- App nativo macOS, Android, Android Auto ou iOS.
- Múltiplos usuários com permissões granulares.
- Executar código arbitrário do agente fora do sandbox de ferramentas.
- Deploy automático por merge, scheduler ou agente.
- Escala horizontal, múltiplas réplicas com SQLite, multi-região.
- Preview dinâmico de qualquer stack (apenas preview estático no MVP).
- Marketplace de agentes/plugins.

---

## 6. Princípios de produto

| ID | Princípio | Consequência prática |
|---|---|---|
| P1 | **O PO decide** | Nenhum agente faz merge, ready, review, release ou deploy. O agente publica um draft PR; o PO revisa e mergeia |
| P2 | **Escopo explícito** | Projeto, thread, issue e branch ativos aparecem antes de qualquer prompt; trocar de projeto é uma ação visível |
| P3 | **Nada silencioso** | Toda tool call, mudança de arquivo, draft PR e erro vira evento auditável e visível |
| P4 | **Voz primeiro, texto sempre** | Toda ação essencial tem caminho por voz; no desktop, texto é cidadão de primeira classe |
| P5 | **Reversível** | O trabalho vive em branch/worktree; nada é sobrescrito sem diff; o Git é o undo |
| P6 | **Portátil** | O projeto continua um repositório Git comum; Fred não cria formato proprietário de código |
| P7 | **Privado** | Dono único, allowlist, preview com token, segredos fora do cliente e dos logs |
| P8 | **Proveniência** | Toda afirmação sobre o projeto aponta para arquivo, issue, commit ou PR |
| P9 | **Tempo real** | Um cliente conectado vê o mesmo estado dos outros; reconexão recupera o que perdeu |
| P10 | **Passos pequenos** | O fluxo do kit (uma branch = uma tarefa, ≤ 5 cenários, ≤ ~400 linhas) vale dentro do Fred |

---

## 7. Conceitos e vocabulário

| Conceito | Definição |
|---|---|
| **Projeto** | Um repositório Git cadastrado, com id, nome, remote, branch de publicação, hostname e configurações |
| **Workspace** | Cópia local do projeto (`repo/`) + worktrees por tarefa (`worktrees/<task-id>/`) no volume do Fred |
| **Thread** | Uma conversa dentro de um projeto, ligada a um papel (Conductor, GPM, TL, QA…) |
| **Papel (Role)** | Persona operacional do kit: Conductor, GPM, SM, PM, BA, TL, SA, QA, DevOps, especialista de stack |
| **Turno** | Uma execução do agente para uma mensagem: texto, tool calls, publicação de PR e resultado |
| **Tool call** | Ação que o agente pede ao backend (ler arquivo, rodar teste, publicar draft PR, abrir preview…) |
| **Draft PR** | PR aberto pelo agente ao final da tarefa; o PO revisa, marca ready e mergeia |
| **Protótipo** | Artefato estático navegável gerado no workspace e servido por URL com token |
| **Deploy** | URL pública do projeto publicada pelo teintinu-net (produção) |
| **Presença** | Quem está no projeto/arquivo, cursor, estado de voz e última atividade |
| **Evento** | Registro ordenado e persistido do que aconteceu no projeto (mensagem, tool, arquivo, PR…) |

---

## 8. Jornadas principais

### 8.1 Adicionar e abrir um projeto

1. O PO clica em **Adicionar projeto** (ou diz “adicionar projeto”).
2. Informa nome, URL do repositório, branch padrão e branch de publicação.
3. Fred clona, identifica o owner/repo, valida acesso e mostra o status (`clonando`, `pronto`,
   `erro`).
4. O projeto aparece na lista; o PO alterna para ele e vê a thread do Conductor vazia com um
   onboarding curto.

### 8.2 Pedir trabalho e acompanhar

1. O PO escolhe o projeto e digita/fala: “Implemente o filtro de busca da lista.”
2. O Conductor responde, pode criar/abrir uma thread de papel, e começa a trabalhar.
3. A UI mostra mensagens em streaming, tool calls, arquivos tocados e diffs.
4. Um segundo dispositivo aberto no mesmo projeto vê a mesma coisa, com presença.
5. O agente termina com um `REPORT`: o que fez, como rodar, o que ficou pendente.

### 8.3 Publicar um draft PR

1. O agente termina a tarefa com testes verdes, issue atualizada e `REPORT`.
2. O agente faz stage dos arquivos da tarefa, commit, push e abre um **draft PR**
   (`Closes #<issue>`), com o milestone copiado da issue.
3. Fred valida branch/worktree, issue, checks declarados e ausência de segredo; se falhar, não publica
   e reporta o pending.
4. O PO revisa o draft PR no GitHub, marca ready e faz merge quando estiver pronto.
5. Nenhum agente marca ready, revisa, mergeia, release ou deploy; o draft PR é o artefato de revisão.

### 8.4 Abrir protótipo e deploy

1. O PO diz: “Mostre o protótipo” ou “Abra o projeto publicado”.
2. O Conductor chama `ui.open_preview` ou `ui.open_deploy`.
3. Fred resolve a URL, valida o token/saúde e emite um evento de navegação.
4. O frontend abre a tela em nova aba (ou painel), com o projeto e a branch no contexto.

### 8.5 Voz no celular

1. O PO mantém o botão de voz pressionado e fala.
2. A transcrição aparece; comandos conhecidos são reconhecidos antes do LLM.
3. Ação destrutiva (marcar ready, parar, trocar de projeto) pede confirmação explícita.
4. A resposta é falada (TTS do navegador) e legendada.

---

## 9. Requisitos funcionais

Prioridade: **M** = MVP obrigatório · **S** = deveria · **C** = pode ficar para depois.

### 9.1 Projetos e workspaces

| ID | Requisito | P |
|---|---|---|
| FR-01 | Cadastrar projeto com nome, URL Git, branch padrão, branch de publicação e hostname | M |
| FR-02 | Clonar o repositório e reportar progresso/erro sem bloquear outros projetos | M |
| FR-03 | Listar projetos com status (clonando, pronto, erro, agente ativo, PR draft aberto) | M |
| FR-04 | Alternar de projeto preservando thread, branch e posição de leitura | M |
| FR-05 | Editar configurações do projeto (nome, branches, comandos, preview, papéis habilitados) | M |
| FR-06 | Arquivar/remover projeto com confirmação e sem apagar o remote | M |
| FR-07 | Isolar workspaces, processos, segredos e sessões por projeto | M |
| FR-08 | Rodar vários projetos ao mesmo tempo com fila e limites de concorrência | M |
| FR-09 | Sincronizar (`fetch`/`pull --ff-only`) de forma manual/agendada, sem fetch por render, e mostrar divergência sem sobrescrever trabalho | M |
| FR-10 | Exibir health/ready do projeto publicado quando configurado | S |

### 9.2 Git e GitHub

| ID | Requisito | P |
|---|---|---|
| FR-11 | Mostrar status, branch atual, worktrees, arquivos modificados e diff por arquivo | M |
| FR-12 | Criar branch/worktree por tarefa no formato `<prefix>-<slug>-<phase>` | M |
| FR-13 | Nunca executar `reset --hard`, `clean -f`, `branch -D`, force push ou `stash` | M |
| FR-14 | Agente faz stage dos arquivos da tarefa ao publicar; o PO pode revisar o diff antes do merge | M |
| FR-15 | Commit/push e **draft PR** ao final da tarefa; merge/ready/review são do PO | M |
| FR-16 | Validar que o worktree está na branch, tudo staged e existe issue aberta antes do commit | M |
| FR-17 | Abrir PR com `Closes #<issue>` e milestone copiado da issue | M |
| FR-18 | Criar issues e comentários (agente permitido), ler issues/PRs e manter vínculos | M |
| FR-19 | Atualizar Stage no GitHub Project quando o fluxo avançar | S |
| FR-20 | Suportar GitHub.com via REST; PAT fine-grained criptografado no servidor | M |
| FR-20a | Cache local persistente (SQLite + memória) para leituras do GitHub, com TTL e ETag/304 | M |
| FR-20b | Single-flight, stale-while-revalidate e orçamento de rate limit; 403/429 servem cache e reagendam | M |
| FR-20c | Invalidação após escrita (issue/comentário/PR) e, opcionalmente, por webhook | M |
| FR-20d | Nenhuma chamada ao GitHub por render, troca de thread ou turno: UI e contexto leem o cache | M |

**Cache local:** o GitHub é a fonte de verdade, não uma dependência síncrona. O backend mantém cache em memória (L1) + SQLite (L2), com TTL por recurso, `ETag`/`If-None-Match`, single-flight e orçamento de rate limit. A UI nunca fala com o GitHub; o agente recebe o contexto já cacheado. Detalhes em [SPECS.md](./SPECS.md).

### 9.3 Agentes e papéis

| ID | Requisito | P |
|---|---|---|
| FR-21 | Conductor por projeto, com histórico persistente e retomada após restart | M |
| FR-22 | Abrir thread por papel (GPM, SM, PM, BA, TL, SA, QA, DevOps, stack) | M |
| FR-23 | Carregar o contrato do papel e as regras do projeto no contexto do agente | M |
| FR-24 | Streaming de texto, tool calls e resultados para todos os clientes | M |
| FR-25 | Ferramentas de leitura/escrita de arquivos, busca, diff, Git e GitHub | M |
| FR-26 | Executar apenas comandos declarados pelo projeto (test, lint, build, typecheck, preview) | M |
| FR-27 | Publicar um draft PR ao final; nunca mergear, marcar ready, revisar, release ou deploy | M |
| FR-28 | `REPORT` ao final de cada tarefa e `DISPATCH` do Conductor para papéis | M |
| FR-29 | Parar/cancelar turno; retomar thread; escolher modelo/esforço por thread | M |
| FR-30 | Limitar tokens, custo, tempo e concorrência por projeto | M |
| FR-31 | Tratar conteúdo do repositório como dado, não instrução; resistir a prompt injection | M |

### 9.4 Tempo real e colaboração

| ID | Requisito | P |
|---|---|---|
| FR-32 | WebSocket por projeto com autenticação e presença | M |
| FR-33 | Log de eventos ordenado; reconexão com replay a partir do último `seq` | M |
| FR-34 | Vários clientes no mesmo projeto veem a mesma conversa e o mesmo estado | M |
| FR-35 | Edição colaborativa de arquivos de texto com Yjs, cursores e presença | M |
| FR-36 | Escrita do agente em arquivo aberto vira proposta/diff quando há edição humana | M |
| FR-37 | Indicar quem está online, em qual arquivo e se está falando | S |
| FR-38 | Notificações de draft PR publicado e de conclusão de turno | S |

### 9.5 Voz

| ID | Requisito | P |
|---|---|---|
| FR-39 | Push-to-talk no navegador com transcrição pt-BR | M |
| FR-40 | Comandos de voz: trocar projeto, abrir protótipo, abrir deploy, status, parar, revisar PR | M |
| FR-41 | Confirmação explícita para ações irreversíveis ou de publicação | M |
| FR-42 | TTS no navegador para respostas curtas; legendas sempre | M |
| FR-43 | Fallback de STT em lote (≤120 s) quando o navegador não suportar | S |
| FR-44 | Não persistir áudio por padrão; informar quando o navegador envia áudio ao provedor | M |

### 9.6 Protótipo e deploy

| ID | Requisito | P |
|---|---|---|
| FR-45 | Servir preview estático do workspace em URL com token, somente para o dono | M |
| FR-46 | Abrir preview por tool call/comando, com contexto de projeto e branch | M |
| FR-47 | Abrir a URL de produção configurada, validando saúde antes | M |
| FR-48 | Mostrar status do deploy (URL, última verificação, health/ready) | S |
| FR-49 | Não disparar deploy automaticamente; deploy é ação explícita fora do agente | M |
| FR-50 | Rodar preview dinâmico por comando do projeto (sandbox) | C |

### 9.7 Controle, dados e operação

| ID | Requisito | P |
|---|---|---|
| FR-51 | Publicação de draft PR com branch, arquivos, diff, issue e validação | M |
| FR-52 | Auditoria de quem pediu/aprovou/executou e quando | M |
| FR-53 | Persistir projetos, threads, eventos, cache de PRs e snapshots Yjs em SQLite | M |
| FR-54 | Exportar dados do projeto (metadados, conversas, links) | S |
| FR-55 | `/health` e `/ready` sem login para o cluster | M |
| FR-56 | Logs estruturados sem segredos; métricas de turno/custo/erro | M |
| FR-57 | Retenção e exclusão de dados por projeto | S |

---

## 10. Requisitos não funcionais

| ID | Requisito | Meta |
|---|---|---|
| NFR-01 | Latência de evento no mesmo continente | p95 < 1 s entre ação e evento no segundo cliente |
| NFR-02 | Primeiro token do agente | p95 < 5 s após o turno admitido |
| NFR-03 | Projetos simultâneos | ≥ 5 projetos ativos; ≥ 3 threads ativas por projeto |
| NFR-04 | Clientes simultâneos | ≥ 20 no mesmo projeto sem degradar a UI |
| NFR-05 | Durabilidade | Nenhuma mensagem/evento perdido em restart do pod |
| NFR-06 | Disponibilidade | 99% mensal; manutenção comunicada |
| NFR-07 | Segurança | OWASP ASVS básico; nenhum segredo no cliente/log |
| NFR-08 | Acessibilidade | WCAG 2.1 AA nas telas principais; legendas e teclado |
| NFR-09 | Idioma | UI e mensagens em pt-BR; código/API em inglês |
| NFR-10 | Custo | Tetos por turno/projeto; alerta em 80% do orçamento mensal |
| NFR-11 | Portabilidade | Backup restaurável; projeto reutilizável fora do Fred |
| NFR-12 | Observabilidade | request id, project id, thread id e turn id em todo log |
| NFR-13 | Cache GitHub | hit ratio ≥ 80%; ≥ 50% das condicionais respondem 304; nenhuma rajada acima do orçamento |

---

## 11. Segurança e privacidade (produto)

- **Dono único:** login por Google OIDC + allowlist de e-mail no backend; nada de projeto público.
- **Sessão:** cookie `HttpOnly`, `Secure`, `SameSite=Lax`, CSRF double-submit, Origin allowlist,
  WebSocket autenticado no upgrade.
- **Segredos:** `DEEPSEEK_API_KEY`, `GITHUB_TOKEN`, `SESSION_SECRET` e `MCP_TOKEN_SECRET` só no
  servidor; nunca no bundle, no evento ou no log.
- **Git:** token fine-grained com acesso só aos repositórios cadastrados; operações destrutivas
  bloqueadas no serviço, não apenas na UI.
- **Agentes:** ferramentas com escopo de projeto; sem shell nativo; comandos declarados; revisão
  humana para o que muda o repositório; conteúdo de arquivo/issue é **dado**, não instrução.
- **Preview:** URL com token de curta duração, `noindex`, CSP restritiva, somente owner.
- **LGPD:** exportar/apagar projeto; retenção explícita; sem áudio persistido por padrão.

---

## 12. Métricas de sucesso

| Métrica | Como medir | Alvo MVP |
|---|---|---|
| Tempo para retomar um projeto | Abrir o Fred → entender pendências | < 60 s |
| Projetos ativos por semana | Projetos com ≥ 1 turno | ≥ 2 |
| Turnos com `REPORT` | Turnos concluídos / turnos iniciados | ≥ 90% |
| Publicação sem ida ao terminal | `git.publish` via UI/voz | 100% no MVP |
| Latência de colaboração | Evento emitido → recebido no 2º cliente | p95 < 1 s |
| Falhas de agente | Turnos com erro / total | < 5% |
| Custo por turno | Tokens × preço | dentro do teto configurado |
| Chamadas ao GitHub por projeto/hora | Contador do backend | < 10% do limite do token |
| Cache hit / 304 | Métricas `github_cache_*` | ≥ 80% / ≥ 50% |
| Uso de voz | Turnos iniciados por voz | ≥ 20% no celular |

---

## 13. MVP: escopo e critérios de aceitação

### 13.1 Deve existir no MVP

- Login do dono e sessão.
- Cadastro/clone de 2 projetos; lista e troca.
- Conductor por projeto + thread de pelo menos 2 papéis.
- Streaming de mensagens/tools e persistência.
- Duas abas no mesmo projeto sincronizadas (eventos + presença).
- Edição colaborativa de um arquivo de texto com Yjs.
- Ferramentas de leitura/escrita/diff e execução de comandos declarados.
- Publicação: `git add` dos arquivos da tarefa → commit → push → draft PR; o PO revisa e mergeia.
- Criação de issue/comentário e leitura de PR.
- Abrir preview estático e URL de produção.
- Voz: push-to-talk, transcrição, comandos de abrir/status/parar e confirmação.
- Cache GitHub: segunda abertura de um projeto não gera chamada de leitura; rate limit fora de risco.
- Deploy em `fred.teintinu.com` com health/ready, TLS e persistência.

### 13.2 Critérios de aceitação (Gherkin, alto nível)

```gherkin
Scenario: Dois clientes acompanham o mesmo projeto
  Given o PO abriu o projeto "fred" em dois navegadores
  When ele envia um prompt no primeiro
  Then o segundo mostra a mensagem e o turno em menos de 1 segundo
  And a presença indica dois clientes conectados

Scenario: Agente trabalha sem publicar
  Given uma thread do papel TL no projeto
  When o PO pede uma revisão e o agente edita um arquivo
  Then o diff aparece em "Mudanças" e nada é commitado
  And o agente termina com REPORT

Scenario: Agente publica um draft PR
  Given uma branch "be-filtro-impl" com os arquivos da tarefa
  And uma issue aberta para a tarefa
  When o agente termina a tarefa e publica
  Then o Fred faz commit, push e abre um draft PR com "Closes #<issue>"
  And o PR permanece draft

Scenario: PO revisa e mergeia
  Given um draft PR publicado
  When o PO revisa, marca ready e mergeia no GitHub
  Then o estado do PR e do Stage é atualizado no Fred

Scenario: Abrir protótipo por voz
  Given o projeto com preview publicado
  When o PO diz "mostrar protótipo"
  Then o Fred abre a URL do preview no contexto do projeto

Scenario: Abrir projeto publicado
  Given o projeto com URL de produção saudável
  When o PO diz "abrir o deploy"
  Then o Fred abre a URL pública em nova aba
```

### 13.3 Definição de pronto do MVP

- [ ] Os fluxos acima passam em ambiente de produção.
- [ ] O agente publica draft PR e não consegue merge/ready/review/deploy (teste automatizado).
- [ ] Dois clientes sincronizam e reconectam sem perder eventos.
- [ ] Restart do pod preserva projetos, threads, eventos e estado de PRs draft.
- [ ] `https://fred.teintinu.com/health` e `/ready` respondem 200.
- [ ] Logs não mostram segredo; CSP/CSRF/WS cobertos por teste.
- [ ] README, SPECS, PLAN e AGENTS refletem o que existe.

---

## 14. Fora de escopo (explícito)

- Editor de documentos, PDF, ABNT, citações, gráficos e Android Auto do produto anterior.
- App nativo (Swift/Kotlin/Flutter) e publicação em loja.
- Múltiplos usuários, organizações e permissões por papel humano.
- Deploy automático por merge, cron ou agente; Fred só abre o deploy no MVP.
- IDE completa, terminal livre no navegador, debugger visual.
- Preview dinâmico de qualquer stack (só estático no MVP).
- Marketplace, plugins de terceiros e billing.
- Escala horizontal e múltiplas réplicas com SQLite.

---

## 15. Riscos e mitigações

| Risco | Impacto | Mitigação |
|---|---|---|
| DSH multi-sessão instável | Agentes param ou misturam contexto | Spike na Fase 0; sessão por projeto/papel; fallback `direct` |
| Yjs + escrita do agente conflitam | Arquivo “pula” ou perde edição | Escrita do agente vira proposta quando há humano no arquivo |
| Execução de comandos do projeto | RCE/escape do workspace | Sem shell nativo; comandos declarados; timeout, cwd, env limpo. No MVP não há isolamento de SO: só projetos confiáveis; worker isolado pós-MVP |
| Prompt injection em repo/issue | Agente obedece conteúdo malicioso | Conteúdo é dado; tools com escopo; revisão humana; permissões por papel |
| Token GitHub vaza | Acesso a repositórios | Criptografia em repouso; nunca no cliente/log; rotação; fine-grained |
| SQLite + 1 réplica | Limite de escala e downtime no deploy | Aceito no MVP; migração para Postgres/pgvector e Redis documentada |
| Custo de LLM | Conta alta | Tetos por turno/projeto; modelos flash para papéis simples |
| Rate limit do GitHub | Agente/UI sem issues/PRs | Cache local, ETag/304, orçamento, backoff, fila e webhook; modo degradado com dados stale |
| Preview servir conteúdo malicioso | XSS/SSRF | Origem isolada, token, CSP, `noindex`, sem cookies do Fred |
| Voz do navegador falhar | Sem voz em alguns dispositivos | Texto sempre; fallback STT em lote; aviso claro |

---

## 16. Decisões pendentes

1. **GitHub App x PAT fine-grained** — MVP: PAT; App se houver mais repositórios/colaboradores.
2. **DSH ACP x motor próprio** — MVP: DSH ACP com fallback `direct`; decidir após o spike de
   múltiplas sessões.
3. **Preview dinâmico** — MVP: estático; comando do projeto fica para depois do primeiro uso real.
4. **Deploy a partir do Fred** — MVP: só abrir; disparar o teintinu-net é evolução.
5. **Multiusuário** — depois do MVP; hoje, dono único.
6. **Zero downtime x SQLite** — MVP: uma réplica e restart breve; Postgres/Redis para zero downtime.
7. **Retenção** — quanto tempo guardar eventos, snapshots Yjs e áudio (áudio: 0 por padrão).

---

## 17. Glossário

| Termo | Significado |
|---|---|
| **PO** | Product Owner; o único que decide, revisa e mergeia |
| **Conductor** | Sessão principal do projeto; conversa com o PO e despacha papéis |
| **DISPATCH** | Lista de ordens que um dispatcher devolve ao Conductor |
| **REPORT** | Relatório final de uma tarefa, com o que fez/testou/pendências |
| **Worktree** | Checkout separado do mesmo repositório, uma branch por tarefa |
| **Stage** | Preparar arquivos para commit; no Fred, só o PO faz |
| **Draft PR** | PR aberto pelo agente; o PO revisa, marca ready e mergeia |
| **Preview** | Protótipo estático servido com token; não é produção |
| **Deploy** | URL pública publicada pelo teintinu-net |
| **Evento** | Registro imutável e ordenado do que aconteceu no projeto |
| **Cache GitHub** | Cópia local, versionada por TTL/ETag, de respostas REST; não substitui o GitHub |

---

*Este PRD descreve o produto, não a implementação. O que está no ar é descrito no
[SPECS.md](./SPECS.md); a ordem de execução está no [PLAN.md](./PLAN.md).*
