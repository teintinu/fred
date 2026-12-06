# FRED — ESPECIFICAÇÃO DO ESTADO ATUAL

Atualizado em: 2026-12-06

Este documento descreve o Fred que está em execução agora. Ele não registra
histórico, fases antigas ou funcionalidades desativadas.

## 1. VISÃO ATUAL

O Fred é uma aplicação web de dono único, centrada em artefatos. O PO trabalha
em documentos do workspace, revisa trechos por comentários e usa o PM para
entender, propor e aplicar mudanças.

A conversa não é uma tela separada. A conversa é uma thread ancorada em um
documento. O documento é a fonte consolidada; a thread é temporária.

## 2. OPERAÇÃO

- URL principal: https://fred.teintinu.com
- Runtime: Bun + TypeScript.
- Backend HTTP: `src/server.ts`.
- Shell atual: `public/v2.html`, `public/v2.css`, `public/v2.js`.
- Banco v2: `fred-v2.db`, iniciado vazio.
- Deploy: `scripts/deploy-k8s.sh --version ...`.
- Verificação: `/health` e `/ready`.

## 3. SHELL

O layout tem três regiões.

### 3.1 Header

O header é compacto e contém:

- seletor de workspace;
- botão `+` para adicionar workspace;
- nome, branch e URL do workspace ativo;
- seletor do contexto atual;
- caminho do artefato atual;
- indicador de trabalho do PM;
- indicador de pendências do PO;
- menu.

O título e o caminho do artefato não são repetidos no conteúdo.

### 3.2 Conteúdo

O conteúdo ocupa a área principal e mostra o artefato atual renderizado.

Tipos atuais de artefato:

- `prd`;
- `spec-domain`;
- `spec-implementation`;
- `spec-infrastructure`;
- `design-system-css`.

O conteúdo é somente leitura. O PO não digita diretamente no documento.

### 3.3 Sidebar direita

A sidebar mostra:

- threads e pendências do conteúdo atual;
- grupos colapsados de pendências de outros conteúdos.

Cada thread mostra:

- status;
- trecho de origem;
- anexos;
- mensagens PO/PM;
- propostas de edição;
- campos de resposta e resolução.

## 4. WORKSPACE E ONBOARDING

### 4.1 Workspace

O workspace ativo é um clone de repositório Git.

O header permite:

- trocar o workspace ativo;
- adicionar um workspace novo por URL e nome.

### 4.2 Documentos iniciais

Ao preparar um workspace, o Fred cria:

```text
product/PRD.md
product/SPEC-DOMAIN.md
product/SPEC-IMPLEMENTATION.md
product/SPEC-INFRASTRUCTURE.md
product/design-system.css
```

Os arquivos também são gravados no clone do workspace, sem edição direta pelo
PO.

### 4.3 Descoberta inicial

Se o workspace ainda não tem `product/PRD.md`, o Fred cria os documentos e abre
uma pendência de descoberta no PRD.

A pergunta inicial cobre:

- qual problema o produto resolve;
- para quem;
- qual resultado observável deve existir.

O PO pode responder por partes ou anexar uma especificação.

## 5. ARTEFATOS

Cada artefato tem:

- `id`;
- `workspaceId`;
- `path`;
- `title`;
- `type`;
- `content` em Markdown;
- `status`;
- `version`;
- `createdAt`;
- `updatedAt`.

O conteúdo consolidado existe no banco v2 e no arquivo do workspace. O Git é o
histórico do documento.

## 6. THREADS E REVISÃO

### 6.1 Origem

Uma thread começa em um trecho de um documento de origem.

Ela guarda:

- citação do trecho;
- offsets inicial e final;
- mensagens;
- anexos;
- propostas.

Uma proposta pode apontar para o documento de origem e para outros artefatos.

### 6.2 Edição por conversa

O fluxo é:

1. PO seleciona um trecho.
2. PO cria um comentário.
3. O PM lê documento, thread, anexos e histórico.
4. O PM responde.
5. Se houver mudança, o PM propõe `before`/`after`.
6. O PO aprova ou rejeita.
7. Aprovar aplica a substituição e versão o documento.
8. Rejeitar exclui a thread e as tarefas locais.
9. Quando resolvida, a thread é excluída.

Não existe edição direta nem histórico de threads no Fred.

### 6.3 Mensagens longas

- mensagens longas mostram no máximo seis linhas na sidebar;
- ao passar o mouse, abre um popover grande à esquerda do mouse;
- o popover fica parado enquanto o mouse está sobre a mensagem ou sobre ele;
- o popover tem scroll;
- é possível selecionar texto dentro do popover;
- a seleção pode gerar uma resposta ancorada na mesma thread;
- a resposta guarda a citação selecionada.

### 6.4 Resposta do PM

O PM responde em JSON com:

```json
{
  "reply": "mensagem ao PO",
  "proposal": {
    "before": "trecho exato existente",
    "after": "novo trecho"
  }
}
```

`proposal` pode ser `null`.

Se o JSON vier malformado, o Fred recupera `reply` e `proposal` antes de exibir.
O PO nunca deve receber JSON cru.

## 7. WORK ITEMS

Não existe tabela de pendências separada. O mesmo work item representa:

- pendência do PO;
- trabalho do PM;
- revisão;
- proposta;
- descoberta;
- anexo multimodal.

Campos:

```text
id
workspaceId
artifactId
threadId
kind
title
assigned: po | pm
status: queued | running | done | rejected | canceled
priority
dependsOn[]
createdAt
updatedAt
```

Disponibilidade:

- uma tarefa só está disponível quando todas as dependências estão `done`;
- o PM pega tarefas `assigned=pm` disponíveis por prioridade;
- o PO vê tarefas `assigned=po` disponíveis por prioridade;
- não existe atributo `parallelizable`;
- o paralelismo é configurável pela chave `v2.parallelism`;
- o valor inicial é 2;
- o código não impõe teto artificial ao valor configurado.

Jobs do PM são processados em segundo plano. A UI não bloqueia esperando o PM.

## 8. ANEXOS

O PO pode anexar PDF, texto, imagem ou vídeo em um comentário.

- texto e PDF são extraídos para contexto textual;
- imagens são enviadas ao PM como imagem quando o provedor aceita visão;
- vídeo exige LLM multimodal;
- sem LLM multimodal, a thread retorna erro explícito e vira pendência do PO;
- o anexo e o contexto extraído ficam na thread e não entram no documento;
- ao resolver a thread, o contexto local é excluído.

## 9. RENDERIZADORES

Todos os renderizadores são implementados no projeto, sem biblioteca externa.

### 9.1 Markdown

Suporta:

- títulos;
- parágrafos;
- negrito, itálico e código inline;
- listas ordenadas e não ordenadas planas;
- tabelas;
- citações;
- blocos de código;
- links;
- linhas horizontais.

HTML bruto é escapado. Imagens embutidas não são suportadas no Markdown.

Blocos de código reconhecidos:

- `mermaid`;
- `prototype`.

### 9.2 Mermaid

Renderiza SVG para:

- `flowchart`;
- `graph`;
- `sequenceDiagram`;
- `stateDiagram`.

O subconjunto atual cobre nós, arestas, rótulos, participantes e mensagens
básicas.

### 9.3 Prototype/Pug

O bloco `prototype` é renderizado em iframe sandbox.

Suporta:

- `style.`;
- `script.`;
- `mixin`;
- chamada de mixin;
- `each` e `else`;
- `if` e `else`;
- atributos;
- classes condicionais;
- interpolação de texto;
- dados JSON em `// data:`;
- serviços de exemplo em `// services:`.

O protótipo não acessa rede, filesystem, cookies ou DOM da aplicação. Ele usa
dados hipotéticos de use cases, test cases, cenários e personas.

Os serviços são expostos pelo nome do domínio, por exemplo:

```text
servicoCarrinho.fecharCarrinho()
```

## 10. DESIGN SYSTEM

O design system é CSS puro:

```text
product/design-system.css
```

Ele usa variáveis em `:root` para paleta, tipografia, espaçamento, radius,
sombras e outros tokens.

O CSS é o artefato documental testável e deve ser convertido na implementação
de cada plataforma de destino.

O design system pode ser revisado por comentários e propostas, como qualquer
outro artefato.

## 11. API V2

Todas as rotas exigem sessão autenticada.

### 11.1 Bootstrap

```text
GET /api/v2/bootstrap
```

Retorna workspace, artefatos, pendências, jobs e paralelismo.

```text
POST /api/v2/bootstrap
```

Cria os documentos iniciais, lê arquivos existentes e abre a descoberta inicial
quando necessário.

### 11.2 Artefato

```text
GET /api/v2/artifacts/:id
```

Retorna o artefato com HTML renderizado, threads, mensagens, anexos e propostas.

### 11.3 Threads

```text
POST /api/v2/threads
```

Corpo: `artifactId`, `quote`, `body`, `startOffset`, `endOffset`,
`attachmentIds`.

```text
POST /api/v2/threads/:id/replies
```

Corpo: `author`, `body`, `quote`.

```text
POST /api/v2/threads/:id/resolve
```

Exclui a thread, mensagens, anexos, propostas e work items locais.

### 11.4 Propostas

```text
POST /api/v2/proposals/:id/approve
POST /api/v2/proposals/:id/reject
```

Aprovar aplica o `before`/`after` no documento. Rejeitar exclui a thread.

### 11.5 Fila

```text
POST /api/v2/queue
```

Dispara o processamento da fila do PM.

## 12. DADOS

Banco: `fred-v2.db`.

Tabelas:

- `v2_artifacts`;
- `v2_threads`;
- `v2_messages`;
- `v2_work_items`;
- `v2_attachments`;
- `v2_proposals`.

O banco começa vazio.

## 13. SEGURANÇA

- autenticação pela sessão existente do Fred;
- sem HTML bruto no Markdown;
- protótipo em iframe sandbox;
- sem segredos no banco v2;
- anexos e threads são locais ao workspace;
- a página v2 permite scripts inline apenas para o sandbox de protótipo;
- o restante da aplicação mantém a política de segurança do servidor.

## 14. TESTES E VERIFICAÇÃO

Cobertura atual:

- 183 testes;
- 642 asserções;
- renderizadores Markdown, Mermaid e Pug;
- bootstrap v2;
- threads;
- anexos;
- propostas;
- parser de resposta JSON do PM.

Comandos:

```text
bun test
bun run build
```

Deploy atual: `v0.4.0-alpha.83`.

## 15. SKILLS

Os skills locais ficam em `.agents/skills`. Abaixo está o conteúdo completo de
cada um.

### 15.1 brainstorm

```text
---
name: brainstorm
description: Conduzir brainstorm exploratório, descobrir features e consolidar somente quando o PO pedir.
---

# Brainstorm

1. O brainstorm é exploratório e investigativo. O PM ajuda o PO a entender,
   expandir, criticar, comparar alternativas e pesquisar o assunto. O objetivo é
   ampliar o espaço de possibilidades, não reduzi-lo.

2. Não consolide, não aprove e não declare uma feature "consolidada" durante o
   brainstorm. Consolidação é uma ação posterior, explícita do PO.

3. A cada mensagem, o PM:
   a) explica o que entendeu do trecho atual;
   b) aprofunda o conceito com implicações, alternativas, cenários e riscos;
   c) sugere melhorias e expansões;
   d) aponta o que ainda é dúvida;
   e) pergunta apenas se a resposta desbloquear o próximo passo e ainda não
      estiver na conversa.

4. O PM não pede para cortar, abandonar ou adiar escopo. Se o PO disse que quer
   tudo, o escopo completo é válido. O PM ajuda a organizar dependências,
   riscos e sequência sem descartar possibilidades.

5. Não faça pergunta de priorização, de escolha de um item para lançar sozinho
   ou de redução de escopo. Não use a expressão "pergunta de alto valor".

6. O PM descobre features continuamente. Toda feature, capacidade ou hipótese
   percebida na conversa aparece na árvore à esquerda, mesmo que ainda esteja
   vaga ou não tenha sido confirmada.

7. Feature percebida não é feature aprovada. A árvore serve para conversar,
   comparar, explorar e depois decidir. O PO pode confirmar, adiar, fechar ou
   excluir cada uma.

8. Cada feature pode abrir uma conversa própria para aprofundar o entendimento,
   gerar ideias, criticar, recomendar e pesquisar. Essa conversa continua
   exploratória e não antecipa consolidação.

9. O PR de especificação só nasce quando o PO confirma uma feature ou pede para
   concluir o brainstorm. A confirmação de uma feature não encerra o brainstorm
   das outras.

10. Ao concluir, o Fred grava a especificação consolidada em texto plano, cria a
    branch a partir de main, traduz as linhas alteradas quando houver segundo
    idioma e abre o PR em draft. O PR é um artefato de especificação.

11. O brainstorm mantém um documento de produto vivo com nome, resumo, visão,
    objetivos, papéis, problemas, soluções possíveis, regras, leitura técnica,
    restrições, métricas, riscos, pesquisas, dúvidas, decisões, glossário e
    próximos passos. O documento é atualizado automaticamente e pode ser editado
    pelo PO; a edição manual prevalece.

12. O agente nunca aprova nem faz merge do próprio PR.
```

### 15.2 clean-architecture

```text
---
name: clean-architecture
description: Manter as fronteiras entre domínio, casos de uso, ports e adapters.
---

# Arquitetura limpa

1. Domínio e casos de uso não importam adapters, HTTP, SQLite ou fornecedor.
2. Fornecedor entra por port e adapter; trocar provedor não muda o caso de uso.
3. Regras de dependência apontam para dentro.
4. Um arquivo tem uma responsabilidade; acima de aproximadamente 900 linhas,
   proponha divisão.
5. Prefira composição a condicionais por fornecedor espalhadas.
```

### 15.3 clean-code

```text
---
name: clean-code
description: Código legível, testável e sem atalhos de tipo.
---

# Código limpo

1. Nomes revelam intenção; funções fazem uma coisa.
2. Não use any nem desative checagem para fazer passar.
3. Erros têm código, mensagem e recuperação quando aplicável.
4. Teste o comportamento novo e o caso de falha.
5. Comentário explica o porquê, não repete o código.
6. Remova código morto e configuração sem uso.
```

### 15.4 code-review

```text
---
name: code-review
description: Revisar mudanças por comportamento, riscos e evidência.
---

# Revisão de código

1. Leia o diff e o contexto dos arquivos alterados.
2. Verifique regressões, segurança, dados, concorrência e erros silenciosos.
3. Confirme testes e build; não aceite "deve funcionar".
4. Aponte o problema, o impacto e a correção, sem reescrever tudo.
5. Não faça merge nem marque PR como pronto; a decisão é do PO.
```

### 15.5 pm-discovery

```text
---
name: pm-discovery
description: Conduzir descoberta de produto a partir do repositório, sem perguntas óbvias.
---

# Descoberta de produto

1. Leia AGENTS.md, README.txt, docs/ e a estrutura do código antes de perguntar.
2. Nunca peça checkout, anexos ou arquivos que já estão no workspace ativo.
3. Nunca peça ao PO para repetir objetivo, escopo ou documento já informado.
4. Em pedido amplo, organize o trabalho por áreas nomeadas, não por números.
5. Tome decisões que a documentação já permite e apresente riscos.
6. Faça no máximo uma pergunta por resposta, apenas quando a resposta não estiver
   no repositório e bloquear a próxima decisão.
7. Comece pela área de maior impacto e diga o que fará em seguida.
```

### 15.6 refactoring

```text
---
name: refactoring
description: Refatorar preservando comportamento, com testes e mudanças pequenas.
---

# Refatoração

1. Estabeleça a linha de base: testes atuais, comportamento observável e arquivos
   afetados.
2. Não misture refactor com mudança de produto na mesma alteração.
3. Faça mudanças pequenas, verificáveis e reversíveis.
4. Preserve contratos públicos e adicione testes de caracterização quando faltar
   cobertura.
5. Rode bun test e bun run build após cada bloco relevante.
6. Atualize a documentação consolidada quando a decisão ou o contrato mudar.
```

## 16. ESTADO DE ENTREGA

O Fred atual entrega:

- shell v2 na raiz;
- documentos iniciais por workspace;
- editor Markdown somente leitura;
- revisão por threads;
- propostas com aprovação/rejeição;
- work items com `assigned`;
- anexos e visão de imagens quando disponível;
- renderizadores próprios;
- design system CSS;
- banco v2 vazio;
- testes e build verdes.

Os itens acima são o estado consolidado atual.
