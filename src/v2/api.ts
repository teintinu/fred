import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LlmProvider } from "../providers/types";
import type { V2Artifact, V2Store, V2WorkItem } from "./store";
import { renderMarkdown, renderMermaid, renderPrototype } from "./renderers";

export interface V2Workspace {
  id: number;
  name: string;
  branch: string;
  path: string;
  rootUrl: string;
}

export interface V2AttachmentInput {
  id: number;
  name: string;
  mime: string;
  text: string;
}

export interface V2Deps {
  store: V2Store;
  workspace: () => V2Workspace | null;
  llm: () => LlmProvider | null;
  parallelism: () => number;
  attachments: (ids: number[]) => V2AttachmentInput[];
  attachmentImages: (ids: number[]) => Array<{ name: string; mime: string; dataBase64: string }>;
  broadcast?: (areas: string[], detail?: Record<string, unknown>) => void;
}

const SKELETONS: Array<{ path: string; title: string; type: string; content: string }> = [
  {
    path: "product/PRD.md",
    title: "PRD",
    type: "prd",
    content: `# PRD\n\n## Problema\n\n## Visão\n\n## Público e papéis\n\n## Objetivos\n\n## Escopo\n\n## Fora de escopo\n\n## Métricas de sucesso\n\n## Riscos\n\n## Pesquisas e pontos em aberto\n`,
  },
  {
    path: "product/SPEC-DOMAIN.md",
    title: "SPEC DOMAIN",
    type: "spec-domain",
    content: `# SPEC DOMAIN\n\n## Linguagem do domínio\n\n## Entidades\n\n## Regras\n\n## Permissões\n\n## Casos de uso\n\n## Cenários de exemplo\n`,
  },
  {
    path: "product/SPEC-IMPLEMENTATION.md",
    title: "SPEC IMPLEMENTATION",
    type: "spec-implementation",
    content: `# SPEC IMPLEMENTATION\n\n## Componentes\n\n## APIs\n\n## Dados\n\n## Integrações\n\n## Decisões técnicas\n\n## Estratégia de testes\n`,
  },
  {
    path: "product/SPEC-INFRASTRUCTURE.md",
    title: "SPEC INFRASTRUCTURE",
    type: "spec-infrastructure",
    content: `# SPEC INFRASTRUCTURE\n\n## Ambientes\n\n## Deploy\n\n## Monitoramento\n\n## Segurança\n\n## Papéis e permissões\n\n## Operação\n`,
  },
  {
    path: "product/design-system.css",
    title: "design-system.css",
    type: "design-system-css",
    content: `/* DESIGN SYSTEM DO WORKSPACE
 * Tokens em CSS. Estes valores serão convertidos na implementação
 * de cada plataforma. Documentos e protótipos usam as mesmas variáveis.
 */
:root {
  --color-primary: #1f6feb;
  --color-accent: #2ea043;
  --color-danger: #da3633;
  --color-text: #18212b;
  --color-muted: #5b6673;
  --color-surface: #ffffff;
  --color-border: #d8dee6;
  --font-family-base: Inter, system-ui, sans-serif;
  --font-size-body: 14px;
  --font-size-small: 12px;
  --font-size-heading: 28px;
  --space-sm: 8px;
  --space-md: 16px;
  --space-lg: 24px;
  --radius-sm: 6px;
  --radius-md: 12px;
  --shadow-card: 0 8px 30px rgba(0, 0, 0, .18);
}
`,
  },
];

function now(): string {
  return new Date().toISOString();
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = (await request.json()) as unknown;
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function artifactView(artifact: V2Artifact) {
  return {
    ...artifact,
    html:
      artifact.type === "design-system-css" || artifact.type === "design-system-json"
        ? `<pre class="v2-code"><code>${artifact.content.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</code></pre>`
        : renderMarkdown(artifact.content, { mermaid: renderMermaid, prototype: renderPrototype }).html,
  };
}

function threadView(store: V2Store, thread: ReturnType<V2Store["getThread"]>) {
  if (!thread) return null;
  return {
    ...thread,
    messages: store.listMessages(thread.id),
    attachments: store.listAttachments(thread.id),
    proposals: store.listProposals(thread.id),
  };
}

function available(items: V2WorkItem[], done: Set<number>): V2WorkItem[] {
  return items
    .filter((item) => item.status === "queued" && item.dependsOn.every((id) => done.has(id)))
    .sort((a, b) => a.priority - b.priority || a.id - b.id);
}

async function processQueue(deps: V2Deps): Promise<void> {
  const workspace = deps.workspace();
  const llm = deps.llm();
  if (!workspace || !llm) return;
  const max = Math.max(1, Math.min(deps.parallelism(), 8));
  const all = deps.store.listWorkItems(workspace.id);
  const done = new Set(all.filter((item) => item.status === "done").map((item) => item.id));
  const running = all.filter((item) => item.status === "running").length;
  const queue = available(all.filter((item) => item.assigned === "pm"), done).slice(0, Math.max(0, max - running));
  await Promise.all(
    queue.map(async (item) => {
      deps.store.updateWorkItem(item.id, { status: "running" });
      try {
        const artifact = item.artifactId ? deps.store.getArtifact(item.artifactId) : null;
        const thread = item.threadId ? deps.store.getThread(item.threadId) : null;
        const messages = thread ? deps.store.listMessages(thread.id) : [];
        const attachments = thread ? deps.store.listAttachments(thread.id) : [];
        const images = deps.attachmentImages(
          attachments.map((attachment) => attachment.sourceId).filter((id) => id > 0),
        );
        const context = [
          attachments.length
            ? `ANEXOS PARA LER POR INTEIRO (use como fonte principal):\n${attachments.map((attachment) => `ANEXO ${attachment.filename}:\n${attachment.markdown}`).join("\n\n")}`
            : "",
          artifact ? `DOCUMENTO ${artifact.path}\n${artifact.content}` : "",
          thread ? `TRECHO COMENTADO: ${thread.quote}` : "",
          messages.map((message) => `${message.author === "po" ? "PO" : "PM"}: ${message.body}`).join("\n"),
        ].filter(Boolean).join("\n\n");
        const response = await llm.complete({
          system: [
            "Você é o PM do Fred em uma revisão de documento.",
            "Responda em português do Brasil e sem inventar decisões.",
            "Leia primeiro o documento e todos os anexos por inteiro. O trecho selecionado é só a âncora da conversa; não limite sua compreensão a ele.",
            "Se um anexo contiver uma especificação, PRD, proposta ou material equivalente, extraia o entendimento completo e use-o para preencher o documento.",
            "Não faça perguntas cuja resposta já esteja no anexo, no documento ou na conversa. Pergunte no máximo uma lacuna real que ainda falte.",
            "Quando o documento estiver vazio e o anexo já contiver a especificação, proponha o preenchimento das seções em vez de pedir ao PO para repetir o conteúdo.",
            "Responda ao PO com o que entendeu, o que propõe e o que precisa de decisão.",
            "Não edite o documento diretamente; proponha uma substituição quando houver mudança.",
            'Responda somente JSON: {"reply":"mensagem ao PO","proposal":{"before":"trecho exato do documento","after":"novo trecho"}|null}.',
            "Use proposal somente quando a conversa pedir uma alteração concreta. O before precisa existir no documento.",
          ].join("\n"),
          messages: [{ role: "user", content: context.slice(0, 120_000) }],
          images: images.length ? images : undefined,
        });
        if (thread) {
          let reply = response.trim();
          let proposal: { before: string; after: string } | null = null;
          try {
            const start = reply.indexOf("{");
            const end = reply.lastIndexOf("}");
            if (start >= 0 && end > start) {
              const parsed = JSON.parse(reply.slice(start, end + 1)) as {
                reply?: unknown;
                proposal?: { before?: unknown; after?: unknown } | null;
              };
              if (typeof parsed.reply === "string" && parsed.reply.trim()) reply = parsed.reply.trim();
              if (
                parsed.proposal &&
                typeof parsed.proposal.before === "string" &&
                typeof parsed.proposal.after === "string" &&
                parsed.proposal.after.trim()
              ) {
                proposal = { before: parsed.proposal.before, after: parsed.proposal.after };
              }
            }
          } catch {
            // mantém a resposta textual
          }
          const body = reply || "Li o comentário. O que você quer consolidar neste trecho?";
          deps.store.addMessage(thread.id, "pm", body);
          if (proposal && artifact) {
            deps.store.createProposal({
              threadId: thread.id,
              artifactId: artifact.id,
              before: proposal.before,
              after: proposal.after,
            });
            deps.store.updateThreadStatus(thread.id, "waiting_po");
            deps.store.createWorkItem({
              workspaceId: workspace.id,
              artifactId: item.artifactId,
              threadId: thread.id,
              kind: "proposal",
              title: `Aprovar alteração em ${artifact.title}`,
              assigned: "po",
              priority: item.priority,
            });
          } else {
            deps.store.updateThreadStatus(thread.id, "waiting_po");
            deps.store.createWorkItem({
              workspaceId: workspace.id,
              artifactId: item.artifactId,
              threadId: thread.id,
              kind: "review",
              title: `Responder revisão: ${artifact?.title ?? "documento"}`,
              assigned: "po",
              priority: item.priority,
            });
          }
        }
        deps.store.updateWorkItem(item.id, { status: "done" });
        deps.broadcast?.(["v2", "conversations"], { artifactId: item.artifactId });
      } catch (error) {
        const thread = item.threadId ? deps.store.getThread(item.threadId) : null;
        if (thread) {
          deps.store.addMessage(
            thread.id,
            "pm",
            `Não consegui ler os anexos deste comentário (${(error as Error).message.slice(0, 160)}). Preciso de um LLM multimodal para imagens e vídeos.`,
          );
          deps.store.updateThreadStatus(thread.id, "waiting_po");
          deps.store.createWorkItem({
            workspaceId: workspace.id,
            artifactId: item.artifactId,
            threadId: thread.id,
            kind: "attachment",
            title: "Revisar anexo multimodal",
            assigned: "po",
            priority: item.priority,
          });
        }
        deps.store.updateWorkItem(item.id, { status: "done" });
      }
    }),
  );
}

export async function handleV2Request(request: Request, deps: V2Deps): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!path.startsWith("/api/v2/")) return null;
  const method = request.method;
  const workspace = deps.workspace();

  if (path === "/api/v2/bootstrap" && method === "GET") {
    if (!workspace) return json({ workspace: null, artifacts: [], pending: [], jobs: [], parallelism: deps.parallelism() });
    const artifacts = deps.store.listArtifacts(workspace.id);
    const items = deps.store.listWorkItems(workspace.id);
    return json({
      workspace,
      artifacts,
      pending: items.filter((item) => item.assigned === "po" && item.status === "queued"),
      jobs: items.filter((item) => item.assigned === "pm" && (item.status === "queued" || item.status === "running")),
      parallelism: deps.parallelism(),
    });
  }

  if (path === "/api/v2/bootstrap" && method === "POST") {
    if (!workspace) return json({ code: "NO_WORKSPACE", error: "Nenhum workspace ativo." }, 409);
    const hadPrd = existsSync(join(workspace.path, "product/PRD.md"));
    const created: V2Artifact[] = [];
    for (const skeleton of SKELETONS) {
      let content = skeleton.content;
      const file = join(workspace.path, skeleton.path);
      if (existsSync(file)) content = readFileSync(file, "utf8");
      const existing = deps.store.findArtifact(workspace.id, skeleton.path);
      if (existing) {
        if (existing.content !== content) deps.store.updateArtifactContent(existing.id, content);
        created.push(existing);
        continue;
      }
      mkdirSync(join(workspace.path, "product"), { recursive: true });
      if (!existsSync(file)) writeFileSync(file, content, "utf8");
      created.push(
        deps.store.createArtifact({
          workspaceId: workspace.id,
          path: skeleton.path,
          title: skeleton.title,
          type: skeleton.type,
          content,
        }),
      );
    }
    for (const legacyPath of ["product/design-system.json", "product/DESIGN-SYSTEM.md"]) {
      const legacy = deps.store.findArtifact(workspace.id, legacyPath);
      if (legacy) deps.store.deleteArtifact(legacy.id);
    }
    const prd = created.find((artifact) => artifact.path === "product/PRD.md");
    if (!hadPrd && prd && deps.store.listThreads(prd.id).length === 0) {
      const thread = deps.store.createThread({
        artifactId: prd.id,
        quote: "## Problema",
        startOffset: 0,
        endOffset: 11,
      });
      deps.store.addMessage(
        thread.id,
        "pm",
        "O workspace ainda não tem PRD. Para começar: qual problema o produto resolve, para quem, e qual resultado precisa ser observável? Pode responder por partes ou anexar uma especificação.",
      );
      deps.store.updateThreadStatus(thread.id, "waiting_po");
      deps.store.createWorkItem({
        workspaceId: workspace.id,
        artifactId: prd.id,
        threadId: thread.id,
        kind: "discovery",
        title: "Responder descoberta inicial do produto",
        assigned: "po",
        priority: 10,
      });
    }
    return json({ artifacts: created }, 201);
  }

  const artifactMatch = path.match(/^\/api\/v2\/artifacts\/(\d+)$/);
  if (artifactMatch && method === "GET") {
    const artifact = deps.store.getArtifact(Number(artifactMatch[1]));
    if (!artifact) return json({ code: "NOT_FOUND", error: "Documento não encontrado." }, 404);
    return json({
      artifact: artifactView(artifact),
      threads: deps.store.listThreads(artifact.id).map((thread) => threadView(deps.store, thread)),
    });
  }

  if (path === "/api/v2/threads" && method === "POST") {
    if (!workspace) return json({ code: "NO_WORKSPACE", error: "Nenhum workspace ativo." }, 409);
    const body = await readBody(request);
    const artifactId = Number(body.artifactId);
    const artifact = deps.store.getArtifact(artifactId);
    if (!artifact) return json({ code: "NOT_FOUND", error: "Documento não encontrado." }, 404);
    const text = typeof body.body === "string" ? body.body.trim().slice(0, 80_000) : "";
    if (!text) return json({ code: "EMPTY", error: "Comentário vazio." }, 400);
    const quote = typeof body.quote === "string" ? body.quote.trim().slice(0, 4_000) : "";
    const attachmentIds = Array.isArray(body.attachmentIds)
      ? body.attachmentIds.map(Number).filter((id) => Number.isInteger(id) && id > 0).slice(0, 12)
      : [];
    const sourceAttachments = deps.attachments(attachmentIds);
    if (sourceAttachments.some((attachment) => attachment.mime.startsWith("video/"))) {
      return json(
        { code: "VIDEO_MULTIMODAL_REQUIRED", error: "Vídeo exige um LLM multimodal; o runtime atual não assiste vídeo." },
        422,
      );
    }
    const thread = deps.store.createThread({
      artifactId,
      quote,
      startOffset: Number(body.startOffset) || 0,
      endOffset: Number(body.endOffset) || 0,
    });
    deps.store.addMessage(thread.id, "po", text);
    for (const attachment of sourceAttachments) {
      deps.store.addAttachment({
        threadId: thread.id,
        sourceId: attachment.id,
        filename: attachment.name,
        mime: attachment.mime,
        markdown: attachment.text || `Arquivo ${attachment.name} (${attachment.mime}); conteúdo textual não extraído.`,
      });
    }
    deps.store.updateThreadStatus(thread.id, "waiting_pm");
    deps.store.createWorkItem({
      workspaceId: workspace.id,
      artifactId,
      threadId: thread.id,
      kind: "review",
      title: `Revisar: ${artifact.title}`,
      assigned: "pm",
      priority: 50,
    });
    void processQueue(deps);
    return json({ thread: threadView(deps.store, thread) }, 201);
  }

  const replyMatch = path.match(/^\/api\/v2\/threads\/(\d+)\/replies$/);
  if (replyMatch && method === "POST") {
    const thread = deps.store.getThread(Number(replyMatch[1]));
    if (!thread || !workspace) return json({ code: "NOT_FOUND", error: "Thread não encontrada." }, 404);
    const body = await readBody(request);
    const text = typeof body.body === "string" ? body.body.trim().slice(0, 80_000) : "";
    if (!text) return json({ code: "EMPTY", error: "Resposta vazia." }, 400);
    const author: "po" | "pm" = body.author === "pm" ? "pm" : "po";
    deps.store.addMessage(thread.id, author, text);
    const items = deps.store.listWorkItems(workspace.id);
    for (const item of items.filter((item) => item.threadId === thread.id && item.assigned === author && item.status === "queued")) {
      deps.store.updateWorkItem(item.id, { status: "done" });
    }
    if (author === "po") {
      deps.store.updateThreadStatus(thread.id, "waiting_pm");
      deps.store.createWorkItem({
        workspaceId: workspace.id,
        artifactId: thread.artifactId,
        threadId: thread.id,
        kind: "review",
        title: "Responder revisão",
        assigned: "pm",
        priority: 50,
      });
      void processQueue(deps);
    } else {
      deps.store.updateThreadStatus(thread.id, "waiting_po");
      deps.store.createWorkItem({
        workspaceId: workspace.id,
        artifactId: thread.artifactId,
        threadId: thread.id,
        kind: "review",
        title: "Responder revisão",
        assigned: "po",
        priority: 50,
      });
    }
    return json({ thread: threadView(deps.store, thread) });
  }

  const resolveMatch = path.match(/^\/api\/v2\/threads\/(\d+)\/resolve$/);
  if (resolveMatch && method === "POST") {
    const thread = deps.store.getThread(Number(resolveMatch[1]));
    if (!thread) return json({ code: "NOT_FOUND", error: "Thread não encontrada." }, 404);
    deps.store.deleteThread(thread.id);
    return json({ removed: true });
  }

  const proposalApproveMatch = path.match(/^\/api\/v2\/proposals\/(\d+)\/approve$/);
  if (proposalApproveMatch && method === "POST") {
    const proposal = deps.store.getProposal(Number(proposalApproveMatch[1]));
    if (!proposal) return json({ code: "NOT_FOUND", error: "Proposta não encontrada." }, 404);
    const artifact = deps.store.getArtifact(proposal.artifactId);
    if (!artifact) return json({ code: "NOT_FOUND", error: "Documento não encontrado." }, 404);
    const next = proposal.before
      ? artifact.content.includes(proposal.before)
        ? artifact.content.replace(proposal.before, proposal.after)
        : null
      : proposal.after;
    if (next === null) {
      return json({ code: "ANCHOR_LOST", error: "O trecho original não existe mais no documento." }, 409);
    }
    deps.store.updateArtifactContent(artifact.id, next);
    deps.store.updateProposalStatus(proposal.id, "approved");
    deps.store.addMessage(proposal.threadId, "pm", "Alteração aplicada ao documento.");
    if (workspace) {
      for (const item of deps.store.listWorkItems(workspace.id)) {
        if (item.threadId === proposal.threadId && item.assigned === "po" && item.status === "queued") {
          deps.store.updateWorkItem(item.id, { status: "done" });
        }
      }
    }
    deps.broadcast?.(["v2"], { artifactId: artifact.id });
    return json({ artifact: artifactView(deps.store.getArtifact(artifact.id)!), thread: threadView(deps.store, deps.store.getThread(proposal.threadId)) });
  }

  const proposalRejectMatch = path.match(/^\/api\/v2\/proposals\/(\d+)\/reject$/);
  if (proposalRejectMatch && method === "POST") {
    const proposal = deps.store.getProposal(Number(proposalRejectMatch[1]));
    if (!proposal) return json({ code: "NOT_FOUND", error: "Proposta não encontrada." }, 404);
    deps.store.updateProposalStatus(proposal.id, "rejected");
    deps.store.deleteThread(proposal.threadId);
    deps.broadcast?.(["v2"], { artifactId: proposal.artifactId });
    return json({ removed: true });
  }

  if (path === "/api/v2/queue" && method === "POST") {
    if (!workspace) return json({ code: "NO_WORKSPACE", error: "Nenhum workspace ativo." }, 409);
    void processQueue(deps);
    return json({ queued: true });
  }

  return json({ code: "NOT_FOUND", error: "Rota v2 não encontrada." }, 404);
}

export async function v2Tick(deps: V2Deps): Promise<void> {
  if (deps.workspace()) await processQueue(deps);
}
