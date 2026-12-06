import { randomBytes } from "node:crypto";
import { join, normalize as normalizePath } from "node:path";
import { existsSync, statSync } from "node:fs";
import type { AppConfig } from "./config";
import { loadConfig } from "./config";
import {
  SESSION_COOKIE,
  LoginThrottle,
  accessCodeMatches,
  createSessionToken,
  parseCookies,
  verifySessionToken,
} from "./auth";
import { Store } from "./store";
import { SettingsService, SETTINGS_FIELDS } from "./settings";
import { AttachmentService } from "./attachments";
import { PrototypeService, buildPrototypePrompt, extractHtml, localPrototypeHtml } from "./prototypes";
import { FeaturePrototypeService } from "./feature-prototypes";
import { GitHubPrototypePublisher, slugify } from "./github-prototype";
import { buildArchitectureYaml, buildConsolidationHtml, buildDependenciesSvg } from "./architecture-consolidation";
import { cleanupMergedAgentPRs, removeJobWorktrees } from "./pr-cleanup";
import { extractFeatureCandidates, extractFeatureCandidatesFromStructure, mergeFeatureCandidates } from "./feature-extraction";
import {
  effectiveMergePolicy,
  parseMergeCheckboxes,
  renderMergeCheckbox,
} from "./merge-policy";
import { GitHubProtection } from "./github-protection";
import { processAutoMerges } from "./pr-auto-merge";
import {
  buildConsolidationLock,
  buildWorkspaceArchitectureHtml,
  buildWorkspaceDependenciesSvg,
  buildWorkspaceDepsYaml,
} from "./workspace-consolidation";
import { WorkspaceService, WorkspaceError } from "./workspaces";
import type { ArchitecturePartKind, Feature, FeaturePhase, TaskStatus } from "./store";
import { canTransitionFeaturePhase, FEATURE_PHASES } from "./feature-lifecycle";
import {
  artifactCriteria,
  GitHubReview,
  inferArtifactKind,
  parsePrUrl,
  summarizeFile,
  ReviewError,
  type ArtifactKind,
} from "./review";
import { LLM_PRICES, parseSchedule, researchPrices, resolveSchedule, suggestSchedule } from "./llm-schedule";
import { cascadeCatalog, synthesize, transcribe, voiceRuntimeConfig, VoiceProviderError } from "./voice";
import { trimWavSilence } from "./audio";
import { handleCommand, normalize as normalizeCommand, type CommandResult } from "./router";
import { LayaService } from "./laya";
import { OpenHandsService, OpenHandsError } from "./openhands";
import { consolidateUtterance } from "./conversation";
import { configSummary, guideFor, keyForProvider, parseConfigIntent } from "./config-assistant";
import { AGENT_ROLES, detectAgentRole } from "./roles";
import { detectConversationKind, isCommandLike } from "./conversation-kind";
import { conversationTitleFromText } from "./conversation-title";
import { V2Store } from "./v2/store";
import { handleV2Request } from "./v2/api";
import {
  emptyBrief,
  generateProductBrief,
  mergeBrief,
  normalizeBrief,
  renderBriefText,
} from "./product-brief";
import { buildWorkspaceContext, needsWorkspaceContext } from "./workspace-context";
import { OpenHandsBridge } from "./openhands-bridge";
import { AgentJobRunner, planAgentJobs } from "./agent-jobs";
import { GitHubPullsService, type PullRequestSummary } from "./github-pulls";
import { GitHubIssues, GitHubIssuesError } from "./github-issues";
import { BrainstormService } from "./brainstorm";
import { shouldDelegateToOpenHands, shouldMirrorToOpenHands } from "./openhands-delegation";
import { listMetrics, loadDiff } from "./workspace";
import {
  buildCatalog,
  catalogForClient,
  findProvider,
  resolveActive,
} from "./providers/registry";
import type {
  ActiveProviders,
  Capability,
  ProviderCatalog,
  VoiceProvider,
} from "./providers/types";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

const PROTECTED_PREFIXES = ["/api/"];

export interface AppContext {
  config: AppConfig;
  baseConfig: AppConfig;
  settings: SettingsService;
  store: Store;
  catalog: ProviderCatalog;
  attachments: AttachmentService;
  prototypes: PrototypeService;
  featurePrototypes?: FeaturePrototypeService;
  githubPrototypes?: GitHubPrototypePublisher;
  githubProtection?: GitHubProtection;
  workspaces: WorkspaceService;
  laya: LayaService;
  openhands: OpenHandsService;
  openhandsBridge: OpenHandsBridge;
  agentJobs: AgentJobRunner;
  githubPulls: GitHubPullsService;
  githubIssues?: GitHubIssues;
  brainstorm: BrainstormService;
  throttle: LoginThrottle;
}

function openHandsContextBrief(
  title: string,
  workspacePath: string,
  branch: string,
  history: Array<{ role: string; content: string }>,
): string {
  const context = buildWorkspaceContext(workspacePath, history);
  return [
    `Contexto da conversa Fred: ${title}`,
    `Você é o agente de execução desta conversa. Workspace ativo: ${workspacePath} · branch ${branch || "padrão"}.`,
    "Esta conversa é o contexto compartilhado com o PO. Leia o histórico, a documentação, as skills e o workspace abaixo.",
    "Aguarde a tarefa que o Fred enviará; não execute nada até receber uma instrução de execução.",
    context,
  ].join("\n\n");
}

async function autoExtractFeatures(
  ctx: AppContext,
  conversation: { id: number; featureId: number; kind: string },
  text: string,
  reply: string,
  history: Array<{ role: string; content: string }>,
  llm: ReturnType<typeof findProvider> | null,
): Promise<string[]> {
  if (conversation.featureId || conversation.kind !== "brainstorm" || !llm?.descriptor.available) return [];
  if (isCommandLike(text)) return [];
  const existing = [
    ...ctx.store.listFeaturesForConversation(conversation.id),
    ...ctx.store.listFeaturesByOrigin(conversation.id),
  ].map((feature) => feature.title);
  const llmCandidates = await extractFeatureCandidates({
    llm,
    text,
    reply,
    history: history.slice(-16).map((message) => ({
      role: message.role === "user" ? "user" : "assistant",
      content: message.content,
    })),
    existingTitles: [...new Set(existing)],
  });
  const fallback: ReturnType<typeof extractFeatureCandidatesFromStructure> = [];
  if (text.length > 400 || /features?/i.test(text)) fallback.push(...extractFeatureCandidatesFromStructure(text));
  if (/features?/i.test(reply)) fallback.push(...extractFeatureCandidatesFromStructure(reply));
  const candidates = mergeFeatureCandidates(llmCandidates, fallback);
  const created: string[] = [];
  for (const candidate of candidates) {
    if (existing.some((title) => title.toLowerCase() === candidate.title.toLowerCase())) continue;
    const feature = ctx.store.createDraftFeature({
      title: candidate.title,
      summary: candidate.summary,
      details: candidate.details,
      originConversationId: conversation.id,
    });
    ctx.store.linkFeatureToConversation(conversation.id, feature.id);
    ctx.store.addEvent("brainstorm", `Feature identificada: ${feature.title}`, candidate.summary);
    created.push(feature.title);
  }
  if (created.length > 0) broadcastLive(["kanban", "features", "conversations"]);
  return created;
}

function effectiveBrief(ctx: AppContext, conversationId: number) {
  const row = ctx.store.getProductBrief(conversationId);
  let auto = emptyBrief();
  let manual = emptyBrief();
  try {
    if (row?.autoJson) auto = normalizeBrief(JSON.parse(row.autoJson));
    if (row?.manualJson) manual = normalizeBrief(JSON.parse(row.manualJson));
  } catch {
    // JSON inválido é tratado como vazio
  }
  return {
    brief: mergeBrief(auto, manual),
    auto,
    manual,
    version: row?.version ?? 0,
    updatedAt: row?.updatedAt ?? "",
  };
}

async function autoUpdateProductBrief(
  ctx: AppContext,
  conversation: { id: number; title: string },
  text: string,
  reply: string,
  history: Array<{ role: string; content: string }>,
  llm: ReturnType<typeof findProvider> | null,
): Promise<void> {
  const current = effectiveBrief(ctx, conversation.id);
  const features = ctx.store
    .listFeaturesForConversation(conversation.id)
    .map((feature) => ({ title: feature.title, summary: feature.summary }));
  const brief = await generateProductBrief({
    llm,
    title: conversation.title,
    history: history.slice(-20).map((message) => ({
      role: message.role === "user" ? "user" : "assistant",
      content: message.content,
    })),
    text,
    reply,
    features,
    previous: current.brief,
  });
  ctx.store.saveProductBriefAuto(conversation.id, JSON.stringify(brief));
  broadcastLive(["conversations"], { conversationId: conversation.id });
}

async function brainstormChatReply(
  ctx: AppContext,
  text: string,
  history: Array<{ role: string; content: string }>,
  attachmentText: string,
  annotations: Array<{ messageContent: string; selectedText: string; comment: string }> = [],
  feature?: { key: string; title: string; summary: string; details: string } | null,
): Promise<CommandResult> {
  const active = activeProviders(ctx);
  const llm = findProvider(ctx.catalog.llm, active.llm);
  if (!llm?.descriptor.available) {
    return {
      intent: "brainstorm.chat",
      reply: "Continuo no brainstorm. O provedor de linguagem não está disponível agora; registrei sua fala e sigo sem abrir outra tela.",
      speech: "Continuo no brainstorm. O provedor de linguagem não está disponível agora.",
      actions: [],
      source: "rules",
    };
  }
  try {
    const messages = history.slice(-14).map((message) => ({
      role: message.role === "user" ? ("user" as const) : ("assistant" as const),
      content: message.content.slice(0, 1_800),
    }));
    const reply = await llm.complete({
      system: [
        "Você é o PM do Fred conduzindo um brainstorm com o PO.",
        "Responda em português do Brasil, em texto direto, sem Markdown.",
        "Mantenha o assunto e o contexto desta conversa. Não abra canvas, não liste comandos e não proponha mudar de assunto.",
        "Modo exploratório e investigativo: aprofunde o entendimento, proponha alternativas, ideias, cenários, críticas, riscos, oportunidades e pesquisas. O objetivo é ampliar o espaço de possibilidades, não reduzi-lo.",
        "Não consolide o brainstorm. Não diga que uma feature está consolidada, aprovada, priorizada ou fechada. A consolidação só acontece quando o PO pedir para concluir.",
        "Não proponha cortar, abandonar ou adiar partes do escopo. Se o PO disse que quer tudo, trate o escopo completo como válido e ajude a organizar dependências, riscos e sequência sem descartar nada.",
        "Não faça pergunta de priorização, de escolha de um item para lançar sozinho ou de redução de escopo. Se precisar perguntar, pergunte apenas algo que desbloqueie o próximo passo e que ainda não esteja na conversa.",
        "Não chame sua pergunta de alta valor. Não ofereça uma falsa escolha entre pilares. Se não houver pergunta necessária, avance com análise e hipóteses.",
        "Não transforme a resposta em lista de features prontas; discuta o assunto e ajude o PO a expandir os conceitos.",
        annotations.length
          ? `O PO comentou trechos desta mesma conversa. Use a mensagem original e o histórico para interpretar:\n${annotations.map((item) => `- Trecho: "${item.selectedText}"\n  Comentário: "${item.comment}"\n  Mensagem original: "${item.messageContent.slice(0, 1000)}"`).join("\n")}`
          : "",
        "Se o PO pedir algo operacional, diga que esta conversa é de brainstorm e que a ação deve ser feita em uma conversa própria.",
        feature
          ? `Você está na conversa da feature ${feature.key || "em draft"}: ${feature.title}. Entendimento atual: ${feature.details || feature.summary}. Mantenha o foco nessa feature e continue explorando: entendimento, alternativas, ideias, críticas, riscos, recomendações e sugestões. Não consolide e não reduza o escopo.`
          : "",
        "Responda em até 1.800 caracteres.",
      ].join("\n"),
      messages: [
        ...messages,
        { role: "user", content: `${text}${attachmentText ? `\n\nAnexos:\n${attachmentText.slice(0, 4_000)}` : ""}` },
      ],
    });
    return { intent: "brainstorm.chat", reply, speech: reply, actions: [], source: "llm" };
  } catch (error) {
    return {
      intent: "brainstorm.chat",
      reply: `Continuo no brainstorm. Não consegui falar com o provedor agora (${(error as Error).message.slice(0, 160)}), mas sua fala foi registrada.`,
      speech: "Continuo no brainstorm. Não consegui falar com o provedor agora.",
      actions: [],
      source: "rules",
    };
  }
}

function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

function securityHeaders(config: AppConfig): Record<string, string> {
  const frameSrc = ["'self'"];
  if (config.openhandsUrl) {
    try {
      frameSrc.push(new URL(config.openhandsUrl).origin);
    } catch {
      // URL malformada é reportada na UI; não entra no CSP.
    }
  }
  return {
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "SAMEORIGIN",
    "permissions-policy": "camera=(), microphone=(self), geolocation=(), payment=()",
    "content-security-policy": [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      "connect-src 'self' https: wss:",
      `frame-src ${frameSrc.join(" ")}`,
      "font-src 'self' data:",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'self'",
    ].join("; "),
    ...(config.env === "production"
      ? { "strict-transport-security": "max-age=31536000; includeSubDomains" }
      : {}),
  };
}

function clientIp(request: Request, server: { requestIP?: (req: Request) => { address: string } | null }): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  try {
    return server.requestIP?.(request)?.address ?? "unknown";
  } catch {
    return "unknown";
  }
}

function isHttps(request: Request, config: AppConfig): boolean {
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0]!.trim() === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return config.env === "production";
  }
}

function sessionCookie(config: AppConfig, request: Request): string {
  const token = createSessionToken(config.sessionSecret, config.sessionTtlDays);
  const secure = isHttps(request, config) ? "; Secure" : "";
  let domain = "";
  if (config.env === "production") {
    try {
      const host = new URL(config.publicOrigin).hostname;
      const parts = host.split(".");
      if (parts.length > 2) domain = `; Domain=.${parts.slice(1).join(".")}`;
    } catch {
      // cookie fica no host atual
    }
  }
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${
    config.sessionTtlDays * 86_400
  }${domain}${secure}`;
}

function clearCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

const GITHUB_OAUTH_STATE_COOKIE = "fred_oauth_state";

function githubOAuthConfigured(config: AppConfig): boolean {
  return Boolean(config.githubOAuth.clientId && config.githubOAuth.clientSecret);
}

function githubCallbackUrl(config: AppConfig, request: Request): string {
  if (config.githubOAuth.callbackUrl) return config.githubOAuth.callbackUrl;
  const target = new URL(request.url);
  const proto = isHttps(request, config) ? "https" : target.protocol.replace(":", "");
  return `${proto}://${target.host}/auth/github/callback`;
}

function oauthStateCookie(state: string, config: AppConfig, request: Request): string {
  const secure = isHttps(request, config) ? "; Secure" : "";
  return `${GITHUB_OAUTH_STATE_COOKIE}=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secure}`;
}

function clearOAuthStateCookie(): string {
  return `${GITHUB_OAUTH_STATE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function loginError(request: Request, code: string, detail = ""): Response {
  const params = new URLSearchParams({ error: code });
  if (detail) params.set("detail", detail.slice(0, 180));
  return new Response(null, {
    status: 302,
    headers: { location: `/login?${params.toString()}` },
  });
}

function isAuthenticated(request: Request, config: AppConfig): boolean {
  const token = parseCookies(request.headers.get("cookie"))[SESSION_COOKIE];
  return verifySessionToken(config.sessionSecret, token);
}

function storedActive(store: Store): Partial<ActiveProviders> {
  const read = (capability: Capability) => store.getSetting(`provider.${capability}`) ?? undefined;
  return {
    voice: read("voice"),
    llm: read("llm"),
    runtime: read("runtime"),
    scm: read("scm"),
    issues: read("issues"),
  };
}

function activeProviders(ctx: AppContext): ActiveProviders {
  const active = resolveActive(ctx.catalog, storedActive(ctx.store));
  const schedule = parseSchedule(ctx.config.llmScheduleJson);
  if (schedule) {
    const available = ctx.catalog.llm
      .filter((provider) => provider.descriptor.available)
      .map((provider) => provider.descriptor.id);
    const current = resolveSchedule(schedule, new Date(), available);
    if (current) active.llm = current.provider;
  }
  return active;
}

function llmScheduleState(
  ctx: AppContext,
  prices = LLM_PRICES,
  priceSource = "reference",
  priceNote = "Tabela local de referência. Confira o link oficial de cada provedor.",
  fetchedAt = new Date().toISOString(),
): Record<string, unknown> {
  const schedule = parseSchedule(ctx.config.llmScheduleJson);
  const available = ctx.catalog.llm
    .filter((provider) => provider.descriptor.available)
    .map((provider) => provider.descriptor.id);
  const current = resolveSchedule(schedule, new Date(), available);
  return {
    enabled: Boolean(schedule),
    schedule,
    current,
    available,
    active: activeProviders(ctx).llm,
    prices,
    priceSource,
    priceNote,
    fetchedAt,
    suggestion: suggestSchedule(available, prices),
  };
}

function applyConfiguration(ctx: AppContext): void {
  ctx.config = ctx.settings.apply();
  ctx.catalog = buildCatalog(ctx.config);
  ctx.laya.configure(ctx.config);
  const openHandsProvider = activeProviders(ctx).llm;
  ctx.openhands.configure(ctx.config, openHandsProvider);
  if (ctx.config.openhandsUrl && ctx.config.openhandsApiKey) {
    void ctx.openhands.configureLlm(openHandsProvider);
  }
  if (ctx.config.openhandsUrl && !ctx.store.getSetting("provider.runtime")) {
    ctx.store.setSetting("provider.runtime", "openhands");
  }
}

const LAYA_INTENTS: Record<string, string> = {
  diff: "mostre o diff",
  kanban: "abra o kanban de features",
  chart: "abrir gráficos",
  prototype: "abrir protótipos",
  workspace: "alternar workspace",
  brainstorm: "abrir brainstorm",
  settings: "abrir ajustes",
  install: "instalar o aplicativo",
  help: "ajuda",
  mode_text: "mudar para modo texto",
  mode_voice: "mudar para modo voz",
};

interface ParsedAnnotation {
  content: string;
  workspaceQuery: string;
  startNew: boolean;
}

function parseAnnotation(text: string): ParsedAnnotation | null {
  const raw = text.trim();
  const patterns: Array<{ re: RegExp; content: number; workspace: number; startNew?: boolean }> = [
    {
      re: /^(?:anotar|anota|anote|registrar|registra|adicionar|adiciona)\s+(?:rapidamente\s+)?(?:no\s+|na\s+|em\s+)?(?:workspace|projeto|area|área)\s+(.+?)\s*:\s*([\s\S]+)$/i,
      workspace: 1,
      content: 2,
    },
    {
      re: /^(?:anotar|anota|anote|registrar|registra|adicionar|adiciona)\s+(?:rapidamente\s+)?(?:que\s+)?([\s\S]+?)\s+(?:no|na|em)\s+(?:workspace|projeto|area|área)\s+(.+)$/i,
      content: 1,
      workspace: 2,
    },
    {
      re: /^(?:iniciar|comecar|começar|novo|nova)\s+brainstorm(?:\s+(?:no|na|em)\s+(?:workspace|projeto|area|área)\s+(.+?))?\s*:\s*([\s\S]+)$/i,
      workspace: 1,
      content: 2,
      startNew: true,
    },
    {
      re: /^(?:anotar|anota|anote|registrar|registra|adicionar|adiciona)\s+(?:rapidamente\s+)?(?:que\s+)?([\s\S]+)$/i,
      workspace: -1,
      content: 1,
    },
  ];
  for (const pattern of patterns) {
    const match = raw.match(pattern.re);
    if (!match) continue;
    const content = (match[pattern.content] ?? "").trim();
    if (!content) continue;
    return {
      content,
      workspaceQuery: pattern.workspace === -1 ? "" : (match[pattern.workspace] ?? "").trim(),
      startNew: Boolean(pattern.startNew),
    };
  }
  return null;
}

function brainstormSummary(ctx: AppContext, sessionId: number): Record<string, unknown> | null {
  const session = ctx.store.getBrainstormSession(sessionId);
  if (!session) return null;
  const notes = ctx.store.listBrainstormNotes(sessionId);
  return {
    ...session,
    notes,
    noteCount: notes.length,
  };
}

async function handleAnnotation(ctx: AppContext, text: string): Promise<CommandResult | null> {
  const parsed = parseAnnotation(text);
  if (!parsed) return null;
  const workspaces = ctx.workspaces.list();
  const active = ctx.workspaces.active();
  let workspace = active;
  let source: "rules" | "laya" = "rules";
  if (parsed.workspaceQuery) {
    const needle = normalizeCommand(parsed.workspaceQuery);
    const exact = workspaces.find(
      (item) => normalizeCommand(item.name) === needle || normalizeCommand(item.rootUrl) === needle,
    );
    const partial = workspaces.filter(
      (item) =>
        normalizeCommand(item.name).includes(needle) ||
        normalizeCommand(item.rootUrl).includes(needle),
    );
    workspace = exact ?? (partial.length === 1 ? partial[0]! : null);
    if (!workspace && partial.length > 1 && ctx.laya.enabled) {
      workspace = await ctx.laya.chooseWorkspace(text, partial);
      if (workspace) source = "laya";
    }
    if (!workspace) {
      return {
        intent: "brainstorm.workspace-missing",
        reply: `Não encontrei o workspace "${parsed.workspaceQuery}". Disponíveis: ${workspaces.map((item) => item.name).join("; ") || "nenhum"}.`,
        speech: "Não encontrei esse workspace.",
        actions: [],
        source: "rules",
      };
    }
  }
  if (!workspace) {
    return {
      intent: "brainstorm.no-workspace",
      reply: "Nenhum workspace ativo. Crie ou selecione um workspace antes de anotar.",
      speech: "Nenhum workspace ativo.",
      actions: [],
      source: "rules",
    };
  }
  let session = parsed.startNew ? null : ctx.store.latestActiveBrainstorm(workspace.id);
  const created = !session;
  if (!session) {
    session = ctx.store.createBrainstormSession({
      title: `Brainstorm ${workspace.name}`,
      workspaceId: workspace.id,
      workspaceName: workspace.name,
    });
  }
  const note = ctx.store.addBrainstormNote(session.id, parsed.content);
  ctx.store.addEvent(
    "brainstorm",
    created ? `Brainstorm iniciado: ${session.title}` : `Anotação em ${session.title}`,
    `${workspace.name}: ${parsed.content.slice(0, 180)}`,
  );
  const understanding = parsed.content.length > 280 ? `${parsed.content.slice(0, 277)}...` : parsed.content;
  return {
    intent: created ? "brainstorm.start" : "brainstorm.note",
    reply: created
      ? `Entendi que você quer iniciar um brainstorm no workspace ${workspace.name} com esta ideia: "${understanding}". Criei a sessão ${session.id} (${session.title}); ela fica ativa para continuar depois.`
      : `Entendi que você quer acrescentar ao brainstorm ${session.title}, no workspace ${workspace.name}, esta ideia: "${understanding}". Anotei como nota ${note.id}; a sessão continua ativa para continuar depois.`,
    speech: created
      ? `Entendi: ${understanding}. Iniciei o brainstorm ${session.title} no workspace ${workspace.name}, e ele fica ativo para continuar.`
      : `Entendi: ${understanding}. Anotei no brainstorm ${session.title}, que continua ativo.`,
    actions: [{ type: "refresh_state" }],
    source,
  };
}

function workspaceCommand(text: string): { kind: "switch" | "cycle" | "current"; query: string } | null {
  const normalized = normalizeCommand(text).replace(/[.!?]+$/g, "").trim();
  if (
    /^(qual|que)\s+(e\s+)?(o\s+)?workspace\s+(esta\s+)?(atual|ativo)$/.test(normalized) ||
    normalized === "workspace atual"
  ) {
    return { kind: "current", query: "" };
  }
  if (/^(alternar|trocar|mudar|proximo|proxima)\s+(de\s+|entre\s+)?workspaces?$/.test(normalized)) {
    return { kind: "cycle", query: "" };
  }
  const match =
    normalized.match(/^(?:usar|ativar|selecionar|trocar|mudar|ir)\s+(?:para\s+|pro\s+|pra\s+)?(?:o\s+)?workspace\s+(.+)$/) ??
    normalized.match(/^workspace\s+(.+)$/);
  if (match?.[1]) return { kind: "switch", query: match[1].trim() };
  return null;
}

async function handleWorkspaceCommand(ctx: AppContext, text: string): Promise<CommandResult | null> {
  const command = workspaceCommand(text);
  if (!command) return null;
  const workspaces = ctx.workspaces.list();
  if (workspaces.length === 0) {
    return {
      intent: "workspace.none",
      reply: "Nenhum workspace cadastrado. Abra o configurador no modo texto para criar um.",
      speech: "Nenhum workspace cadastrado.",
      actions: [],
      source: "rules",
    };
  }
  const active = ctx.workspaces.active();
  if (command.kind === "current") {
    return {
      intent: "workspace.current",
      reply: active
        ? `Workspace ativo: ${active.name}, branch ${active.branch || "padrão"}, raiz ${active.rootUrl}.`
        : "Nenhum workspace está ativo.",
      speech: active ? `Workspace ativo: ${active.name}.` : "Nenhum workspace ativo.",
      actions: [],
      source: "rules",
    };
  }
  if (command.kind === "cycle") {
    const index = active ? workspaces.findIndex((workspace) => workspace.id === active.id) : -1;
    const next = workspaces[(index + 1 + workspaces.length) % workspaces.length]!;
    ctx.workspaces.setActive(next.id);
    broadcastLive(["workspace", "state"], { workspaceId: next.id });
    return {
      intent: "workspace.cycle",
      reply: `Workspace ativo: ${next.name}.`,
      speech: `Workspace ativo: ${next.name}.`,
      actions: [{ type: "refresh_state" }],
      source: "rules",
    };
  }

  const needle = normalizeCommand(command.query);
  const exact = workspaces.find(
    (workspace) => normalizeCommand(workspace.name) === needle || normalizeCommand(workspace.rootUrl) === needle,
  );
  const partial = workspaces.filter(
    (workspace) => normalizeCommand(workspace.name).includes(needle) || normalizeCommand(workspace.rootUrl).includes(needle),
  );
  let target = exact ?? (partial.length === 1 ? partial[0]! : null);
  let source: "rules" | "laya" = "rules";
  if (!target && partial.length > 1 && ctx.laya.enabled) {
    target = await ctx.laya.chooseWorkspace(text, partial);
    if (target) source = "laya";
  }
  if (!target) {
    const names = workspaces.map((workspace) => workspace.name).join("; ");
    return {
      intent: "workspace.ambiguous",
      reply: `Não encontrei um workspace único para "${command.query}". Disponíveis: ${names}.`,
      speech: "Não encontrei esse workspace.",
      actions: [],
      source: "rules",
    };
  }
  ctx.workspaces.setActive(target.id);
  ctx.store.addEvent("workspace", `Workspace ativo: ${target.name}`, "Trocado por comando.");
  broadcastLive(["workspace", "state"], { workspaceId: target.id });
  return {
    intent: "workspace.switch",
    reply: `Workspace ativo: ${target.name}.`,
    speech: `Workspace ativo: ${target.name}.`,
    actions: [{ type: "refresh_state" }],
    source,
  };
}

interface PendingItem {
  task: ReturnType<Store["listTasks"]>[number];
  featureTitle: string;
  priority: number;
  summary: string;
}

const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  blocked: "bloqueada",
  todo: "a fazer",
  progress: "em andamento",
  review: "em revisão",
  testing: "em teste",
  done: "concluída",
};

function pendingQueue(ctx: AppContext): PendingItem[] {
  const workspace = ctx.workspaces.active();
  if (!workspace) return [];
  const features = ctx.store.listFeatures();
  const byFeature = new Map(features.map((feature) => [feature.id, feature]));
  const tasks = ctx.store
    .listTasks(workspace.id)
    .filter((task) => task.status !== "done")
    .sort((a, b) => {
      const pa = byFeature.get(a.featureId)?.position ?? 999;
      const pb = byFeature.get(b.featureId)?.position ?? 999;
      if (pa !== pb) return pa - pb;
      const order: TaskStatus[] = ["review", "testing", "progress", "blocked", "todo"];
      return order.indexOf(a.status) - order.indexOf(b.status) || a.id - b.id;
    });
  return tasks.map((task) => {
    const feature = byFeature.get(task.featureId);
    const priority = feature?.position ?? 999;
    const featureTitle = feature?.title ?? "";
    const summary = feature
      ? `Prioridade ${priority}: ${featureTitle}. Tarefa: ${task.title}. Status: ${TASK_STATUS_LABEL[task.status]}.`
      : `Tarefa: ${task.title}. Status: ${TASK_STATUS_LABEL[task.status]}.`;
    return { task, featureTitle, priority, summary };
  });
}

function pendingPayload(ctx: AppContext) {
  const workspace = ctx.workspaces.active();
  if (!workspace) return { workspace: null, session: null, queue: [], current: null };
  const queue = pendingQueue(ctx);
  let session = ctx.store.getPendingSession(workspace.id);
  if (!session) {
    session = ctx.store.savePendingSession(workspace.id, queue[0]?.task.id ?? 0);
  }
  let current = queue.find((item) => item.task.id === session!.currentTaskId) ?? queue[0] ?? null;
  if (current && current.task.id !== session.currentTaskId) {
    session = ctx.store.savePendingSession(workspace.id, current.task.id);
  }
  return {
    workspace,
    session,
    queue,
    current,
    remaining: queue.length,
  };
}

function reviewPayload(ctx: AppContext, sessionId: number) {
  const session = ctx.store.getReviewSession(sessionId);
  if (!session) return null;
  const files = ctx.store.listReviewFiles(sessionId);
  if (files.length === 0) return null;
  const currentIndex = Math.min(Math.max(session.currentIndex, 0), files.length - 1);
  const current = files[currentIndex]!;
  const approved = files.filter((file) => Boolean(file.approvedAt)).length;
  const allApproved = approved === files.length;
  const artifact = (["code", "spec", "architecture", "prototype"] as const).includes(
    session.artifact as ArtifactKind,
  )
    ? (session.artifact as ArtifactKind)
    : "code";
  return {
    session,
    criteria: artifactCriteria(artifact),
    files: files.map((file) => ({
      id: file.id,
      filename: file.filename,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      summary: file.summary,
      approved: Boolean(file.approvedAt),
      current: file.id === current.id,
    })),
    current: {
      id: current.id,
      filename: current.filename,
      status: current.status,
      additions: current.additions,
      deletions: current.deletions,
      summary: current.summary,
      patch: current.patch,
      approved: Boolean(current.approvedAt),
    },
    approved,
    allApproved,
    notes: ctx.store.listReviewNotes(sessionId),
  };
}

function reviewClient(ctx: AppContext): GitHubReview {
  return new GitHubReview(ctx.config.scm.github.token, ctx.config.scm.github.apiUrl);
}

async function openReview(ctx: AppContext, taskId: number, prUrlInput = "", artifactInput = "") {
  const workspace = ctx.workspaces.active();
  if (!workspace) throw new ReviewError("Nenhum workspace ativo.", "NO_WORKSPACE", 409);
  if (!ctx.config.scm.github.token) throw new ReviewError("GitHub sem token para revisar o PR.", "NO_TOKEN", 409);
  const task = taskId ? ctx.store.getTask(taskId) : null;
  if (task && task.workspaceId !== workspace.id) {
    throw new ReviewError("Tarefa de outro workspace.", "WRONG_WORKSPACE", 409);
  }
  const prUrl = prUrlInput || task?.prUrl || "";
  const ref = parsePrUrl(prUrl);
  if (!ref) throw new ReviewError("URL de PR inválida. Use https://github.com/dono/repo/pull/numero.", "INVALID_PR", 409);
  const existing = task ? ctx.store.getActiveReviewForTask(task.id) : null;
  if (existing && existing.prUrl === ref.url) {
    return { session: existing, reused: true };
  }
  const client = reviewClient(ctx);
  const info = await client.getPull(ref);
  if (info.merged) throw new ReviewError("Este PR já foi mergeado.", "ALREADY_MERGED", 409);
  const files = await client.listFiles(ref);
  if (files.length === 0) throw new ReviewError("O PR não tem arquivos revisáveis.", "NO_FILES", 409);
  const requestedArtifact = (["code", "spec", "architecture", "prototype"] as const).find(
    (kind) => kind === artifactInput,
  );
  const artifact: ArtifactKind =
    requestedArtifact ??
    inferArtifactKind({ title: info.title, body: info.body, files });
  if (info.changedFiles && files.length < info.changedFiles) {
    throw new ReviewError(
      `O PR informa ${info.changedFiles} mudanças, mas só ${files.length} puderam ser carregadas. O merge fica bloqueado.`,
      "PARTIAL_FILES",
      409,
    );
  }
  const created = ctx.store.createReviewSession({
    workspaceId: workspace.id,
    taskId: task?.id ?? 0,
    prUrl: ref.url,
    owner: ref.owner,
    repo: ref.repo,
    number: ref.number,
    title: info.title,
    artifact,
  });
  for (const file of files) {
    ctx.store.addReviewFile({
      sessionId: created.id,
      filename: file.filename,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      patch: file.patch,
      summary: summarizeFile(file, artifact),
    });
  }
  return { session: created, reused: false };
}

const MANAGED_CONFIG_KEYS = new Set(["LAYA_URL", "LAYA_API_KEY", "FRED_WORKSPACE_ROOT"]);

function dynamicConfig(ctx: AppContext) {
  const view = ctx.settings.publicView();
  const json: Record<string, string> = {};
  for (const field of SETTINGS_FIELDS) {
    if (MANAGED_CONFIG_KEYS.has(field.key)) continue;
    json[field.key] = field.secret
      ? view.configured[field.key]
        ? "***"
        : ""
      : (view.values[field.key] ?? "");
  }
  return { json, configured: view.configured };
}

function assistantFallback(intent: ReturnType<typeof parseConfigIntent>, missing: string[], applied: string[], prices: unknown): string {
  if (missing.length > 0) {
    const guides = missing.map((key) => guideFor(key)).filter(Boolean);
    return `Para concluir essa mudança falta ${missing.join(", ")}. ${guides
      .map((guide) => `${guide!.label}: ${guide!.steps} ${guide!.url}`)
      .join(" ")}`;
  }
  if (applied.length > 0) {
    return `Pronto. ${intent.summary || "Configuração atualizada."} ${applied.length} campo(s) aplicado(s).`;
  }
  if (prices) return "Consultei os preços e deixei a comparação abaixo. Diga qual provedor quer usar em cascata ou ao vivo.";
  return intent.summary || "A configuração está consistente. Diga o que quer mudar.";
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > 64_000) throw new Error("Corpo grande demais.");
  if (!text) return {};
  const parsed = JSON.parse(text) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Corpo deve ser um objeto JSON.");
  }
  return parsed as Record<string, unknown>;
}

function serveStatic(ctx: AppContext, pathname: string): Response {
  const requested = pathname === "/" ? "/index.html" : pathname;
  const relative = requested.replace(/^\/+/, "");
  const target = normalizePath(join(ctx.config.publicDir, relative));
  const root = normalizePath(ctx.config.publicDir);
  if (!target.startsWith(root)) return new Response("Forbidden", { status: 403 });
  if (!existsSync(target)) return new Response("Not found", { status: 404 });
  if (!statSync(target).isFile()) return new Response("Not found", { status: 404 });

  const extension = target.slice(target.lastIndexOf("."));
  const mime = MIME[extension] ?? "application/octet-stream";
  const file = Bun.file(target);
  const textLike =
    /\.(html|css|js|webmanifest|json|txt)$/i.test(relative) || relative === "";
  const isIcon = /^icons\//.test(relative) || /\.(png|svg|ico|woff2)$/i.test(relative);
  return new Response(file, {
    headers: {
      "content-type": mime,
      "cache-control": textLike
        ? "no-cache, must-revalidate"
        : isIcon
          ? "public, max-age=86400"
          : "no-cache",
      ...securityHeaders(ctx.config),
    },
  });
}

async function testIntegration(
  ctx: AppContext,
  capability: Capability,
  id: string,
): Promise<{ ok: boolean; detail: string }> {
  if (capability === "runtime") {
    const provider = findProvider(ctx.catalog.runtime, id);
    if (!provider) return { ok: false, detail: "Provedor não encontrado." };
    return provider.status();
  }
  if (capability === "scm") {
    const provider = findProvider(ctx.catalog.scm, id);
    if (!provider) return { ok: false, detail: "Provedor não encontrado." };
    if (!provider.descriptor.available) return { ok: false, detail: provider.descriptor.reason };
    try {
      const repos = await provider.listRepositories(3);
      return { ok: true, detail: `${repos.length} repositório(s) visíveis: ${repos.map((repo) => repo.fullName).join(", ")}` };
    } catch (error) {
      return { ok: false, detail: (error as Error).message };
    }
  }
  if (capability === "issues") {
    const provider = findProvider(ctx.catalog.issues, id);
    if (!provider) return { ok: false, detail: "Provedor não encontrado." };
    if (!provider.descriptor.available) return { ok: false, detail: provider.descriptor.reason };
    try {
      const projects = await provider.listProjects(3);
      return {
        ok: true,
        detail: `${projects.length} projeto(s) visíveis: ${projects.map((project) => project.name).join(", ")}`,
      };
    } catch (error) {
      return { ok: false, detail: (error as Error).message };
    }
  }
  if (capability === "llm") {
    const provider = findProvider(ctx.catalog.llm, id);
    if (!provider) return { ok: false, detail: "Provedor não encontrado." };
    if (!provider.descriptor.available) return { ok: false, detail: provider.descriptor.reason };
    try {
      const answer = await provider.complete({
        system: "Responda apenas com a palavra ok.",
        messages: [{ role: "user", content: "ping" }],
      });
      return { ok: true, detail: `Respondeu: ${answer.slice(0, 120)}` };
    } catch (error) {
      return { ok: false, detail: (error as Error).message };
    }
  }
  if (capability === "voice") {
    const provider = findProvider(ctx.catalog.voice, id);
    if (!provider) return { ok: false, detail: "Provedor não encontrado." };
    if (!provider.descriptor.available) return { ok: false, detail: provider.descriptor.reason };
    if (provider.descriptor.id === "browser") {
      return { ok: true, detail: "Sempre disponível no navegador; sem teste de rede." };
    }
    try {
      const session = await provider.createSession();
      return { ok: true, detail: `Sessão ${session.mode} preparada (${session.realtime?.model ?? "n/d"}).` };
    } catch (error) {
      return { ok: false, detail: (error as Error).message };
    }
  }
  return { ok: false, detail: "Capacidade desconhecida." };
}

const ARCHITECTURE_KINDS: ArchitecturePartKind[] = ["problem", "solution", "infrastructure"];
const ARCHITECTURE_LABELS: Record<ArchitecturePartKind, string> = {
  problem: "Problema",
  solution: "Solução",
  infrastructure: "Infraestrutura",
};

function architectureConsolidated(feature: Feature): boolean {
  return feature.consolidationStatus === "approved";
}

function architectureApproved(store: { listFeatureArchitectureParts: (id: number) => Array<{ kind: ArchitecturePartKind; status: string }> }, featureId: number): boolean {
  const parts = new Map(store.listFeatureArchitectureParts(featureId).map((part) => [part.kind, part.status]));
  return ARCHITECTURE_KINDS.every((kind) => parts.get(kind) === "approved");
}

const specActivations = new Set<number>();

async function activateFeatureFromSpec(ctx: AppContext, feature: Feature): Promise<Feature> {
  if (!feature.specPrUrl) throw new Error("A feature não tem PR de especificação.");
  if (feature.status !== "draft") return feature;
  if (specActivations.has(feature.id)) throw new Error("A ativação desta feature já está em andamento.");
  specActivations.add(feature.id);
  try {
    const pr = await ctx.githubPulls.pullRequest(feature.specPrUrl);
    if (!pr.merged) throw new Error("O PR de especificação ainda não foi mergeado.");
    const updated = ctx.store.approveFeature(feature.id);
    if (!updated) throw new Error("Feature não encontrada.");
    ctx.store.addEvent(
      "brainstorm",
      `Feature ativada: ${updated.key}`,
      `${updated.title} · ${pr.url}`,
    );
    broadcastLive(["kanban", "features", "conversations"]);
    return updated;
  } finally {
    specActivations.delete(feature.id);
  }
}

async function syncMergedSpecPRs(ctx: AppContext): Promise<void> {
  const features = ctx.store
    .listFeatures()
    .filter((feature) => feature.status === "draft" && feature.specPrUrl);
  for (const feature of features) {
    try {
      await activateFeatureFromSpec(ctx, feature);
    } catch {
      // PR aberto, credencial ausente ou falha transitória
    }
  }
}

const architectureSyncing = new Set<number>();

async function syncArchitectureParts(ctx: AppContext): Promise<void> {
  const features = ctx.store.listFeatures().filter((feature) => feature.phase === "arquitetura");
  for (const feature of features) {
    if (architectureSyncing.has(feature.id)) continue;
    const parts = ctx.store
      .listFeatureArchitectureParts(feature.id)
      .filter((part) => part.status === "in_review" && part.prUrl);
    if (parts.length === 0) continue;
    architectureSyncing.add(feature.id);
    try {
      for (const part of parts) {
        try {
          const pr = await ctx.githubPulls.pullRequest(part.prUrl);
          if (!pr.merged) continue;
          ctx.store.approveFeatureArchitecturePart(part.id);
          ctx.store.addEvent(
            "arquitetura",
            `Parte aprovada: ${feature.key}`,
            `${ARCHITECTURE_LABELS[part.kind]} · ${pr.url}`,
          );
        } catch {
          // falha transitória; tenta na próxima sincronização
        }
      }
      broadcastLive(["kanban", "features", "architecture"]);
    } finally {
      architectureSyncing.delete(feature.id);
    }
  }
}

const consolidationSyncing = new Set<number>();

async function syncArchitectureConsolidations(ctx: AppContext): Promise<void> {
  const features = ctx.store
    .listFeatures()
    .filter((feature) => feature.consolidationStatus === "in_review" && feature.consolidationPrUrl);
  for (const feature of features) {
    if (consolidationSyncing.has(feature.id)) continue;
    consolidationSyncing.add(feature.id);
    try {
      const pr = await ctx.githubPulls.pullRequest(feature.consolidationPrUrl);
      if (!pr.merged) continue;
      ctx.store.setFeatureConsolidation(feature.id, {
        prUrl: feature.consolidationPrUrl,
        status: "approved",
      });
      ctx.store.addEvent("arquitetura", `Consolidação aprovada: ${feature.key}`, pr.url);
      broadcastLive(["kanban", "features", "architecture"]);
    } catch {
      // falha transitória
    } finally {
      consolidationSyncing.delete(feature.id);
    }
  }
}

const workspaceConsolidationSyncing = new Set<number>();

async function syncWorkspaceConsolidations(ctx: AppContext): Promise<void> {
  for (const workspace of ctx.workspaces.list()) {
    const record = ctx.store.getWorkspaceConsolidation(workspace.id);
    if (!record || record.status !== "in_review" || !record.prUrl) continue;
    if (workspaceConsolidationSyncing.has(workspace.id)) continue;
    workspaceConsolidationSyncing.add(workspace.id);
    try {
      const pr = await ctx.githubPulls.pullRequest(record.prUrl);
      if (!pr.merged) continue;
      ctx.store.setWorkspaceConsolidation(workspace.id, { prUrl: record.prUrl, status: "approved" });
      ctx.store.addEvent("arquitetura", `Consolidação do workspace aprovada: ${workspace.name}`, pr.url);
      broadcastLive(["kanban", "features", "architecture"]);
    } catch {
      // falha transitória
    } finally {
      workspaceConsolidationSyncing.delete(workspace.id);
    }
  }
}

const prototypeMerges = new Set<number>();

async function syncPrototypeMerges(ctx: AppContext): Promise<void> {
  const features = ctx.store
    .listFeatures()
    .filter((feature) => feature.phase === "prototipacao" && feature.prototypePrUrl);
  for (const feature of features) {
    if (prototypeMerges.has(feature.id)) continue;
    prototypeMerges.add(feature.id);
    try {
      const latest = ctx.featurePrototypes?.latest(feature.id);
      if (!latest || latest.status !== "chosen") continue;
      const pr = await ctx.githubPulls.pullRequest(feature.prototypePrUrl);
      if (!pr.merged) continue;
      ctx.store.setFeaturePhase(feature.id, "arquitetura");
      ctx.store.addEvent(
        "prototype",
        `Arquitetura liberada: ${feature.key}`,
        `PR do protótipo mergeado: ${pr.url}`,
      );
      broadcastLive(["kanban", "features", "prototype"]);
    } catch {
      // PR aberto, credencial ausente ou falha transitória
    } finally {
      prototypeMerges.delete(feature.id);
    }
  }
}

const planningStarts = new Set<number>();

async function materializePlanning(
  ctx: AppContext,
  feature: Feature,
  issue: { number: number; url: string; body?: string },
): Promise<Record<string, unknown>> {
  const workspace = ctx.workspaces.active();
  if (!workspace) throw new Error("Nenhum workspace ativo.");
  if (!ctx.githubIssues) throw new Error("Integração GitHub Issues indisponível.");
  let milestoneNumber = feature.milestoneNumber;
  if (!milestoneNumber) {
    const milestone = await ctx.githubIssues.createMilestone(workspace.rootUrl, {
      title: `${feature.key} · ${feature.title}`,
      description: `Implementação da feature ${feature.key}.`,
    });
    milestoneNumber = milestone.number;
    ctx.store.setFeatureMilestone(feature.id, milestoneNumber);
  }
  const planTasks = ctx.store.listFeaturePlanTasks(feature.id);
  const checked = parseMergeCheckboxes(issue.body ?? "");
  for (const task of planTasks) {
    const checkbox = checked.get(task.title);
    if (checkbox === undefined) continue;
    ctx.store.setFeaturePlanTaskMergePolicy(task.id, checkbox ? "pm" : "po", "checkbox");
  }
  const effectivePlanTasks = ctx.store.listFeaturePlanTasks(feature.id);
  const createdIssues: Array<{ taskId: number; number: number; url: string }> = [];
  const createdTasks: Array<{ id: number }> = [];
  const createdConversations: Array<{ id: number }> = [];
  const autoStart: Array<{ taskId: number; conversationId: number }> = [];
  for (const task of effectivePlanTasks) {
    if (task.githubIssueNumber > 0) continue;
    const child = await ctx.githubIssues.createIssue(workspace.rootUrl, {
      title: `[${feature.key}] ${task.title}`,
      body: [
        `Feature: ${feature.key} · ${feature.title}`,
        `Tarefa: ${task.title}`,
        `Papel: ${task.role}`,
        `Repositório: ${task.repo || feature.repo}`,
        "",
        `Critério de aceite: ${task.acceptance || "não informado"}`,
        `Cenários: ${task.scenarios || "não informados"}`,
        `Personas: ${task.personas || "não informadas"}`,
        `Flag: ${task.flag || "não informada"}`,
        `Dependências: ${task.dependsOn || "nenhuma"}`,
        "",
        "O PR desta tarefa deve conter instruções de teste local e exige aprovação do PO.",
      ].join("\n"),
      labels: [
        "phase:implementacao",
        `feature:${feature.key}`,
        `role:${task.role}`,
        `repo:${task.repo || feature.repo}`,
        "status:todo",
      ],
      milestone: milestoneNumber,
    });
    const conversation = ctx.store.createConversation(workspace.id, `[${feature.key}] ${task.title}`);
    ctx.store.updateConversation(conversation.id, {
      kind: "task",
      featureId: feature.id,
      agentRole: task.role,
    });
    const localTask = ctx.store.createTask({
      title: task.title,
      featureId: feature.id,
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      role: task.role,
      repo: task.repo || feature.repo,
      conversationId: conversation.id,
      status: "todo",
    });
    ctx.store.updateConversation(conversation.id, {
      status: "ticket",
      ticketId: localTask.id,
      ticketTitle: localTask.title,
    });
    ctx.store.setFeaturePlanTaskIssue(task.id, child.number, child.url);
    createdIssues.push({ taskId: task.id, number: child.number, url: child.url });
    createdTasks.push({ id: localTask.id });
    createdConversations.push({ id: conversation.id });
    if (!task.dependsOn) autoStart.push({ taskId: localTask.id, conversationId: conversation.id });
  }
  let autoStarted = 0;
  if (ctx.openhands.enabled) {
    for (const item of autoStart.slice(0, 4)) {
      const result = await startTaskImplementation(ctx, item.taskId, item.conversationId);
      if (result.started) autoStarted += 1;
    }
  }
  const updated = ctx.store.setFeaturePhase(feature.id, "implementacao");
  ctx.store.addEvent(
    "planejamento",
    `Planejamento aprovado: ${feature.key}`,
    `Issue ${issue.url} fechada como concluída; milestone ${milestoneNumber}; ${createdIssues.length} tarefa(s) criada(s).`,
  );
  broadcastLive(["kanban", "features", "conversations"]);
  return {
    feature: updated,
    issue,
    milestoneNumber,
    started: true,
    autoStarted,
    issues: createdIssues,
    tasks: createdTasks,
    conversations: createdConversations,
  };
}

async function startTaskImplementation(
  ctx: AppContext,
  taskId: number,
  conversationId: number,
): Promise<{ started: boolean; error: string }> {
  const task = ctx.store.getTask(taskId);
  if (!task) return { started: false, error: "Tarefa não encontrada." };
  const workspace = ctx.workspaces.active();
  if (!workspace) return { started: false, error: "Nenhum workspace ativo." };
  if (!ctx.openhands.enabled) return { started: false, error: "OpenHands não está configurado." };
  ctx.store.updateTaskStatus(task.id, "progress");
  try {
    const started = await ctx.agentJobs.start({
      conversationId,
      workspaceId: workspace.id,
      workspacePath: ctx.workspaces.activeRoot(),
      baseBranch: workspace.branch || "main",
      workspaceContext: buildWorkspaceContext(ctx.workspaces.activeRoot(), []),
      pmReply: "Tarefa aprovada no planejamento; execute e devolva o PR com instruções de teste local.",
      jobs: [
        {
          title: task.title,
          brief: [
            `Tarefa: ${task.title}`,
            `Papel: ${task.role}`,
            `Repositório: ${task.repo || workspace.name}`,
            "Implemente apenas o escopo da tarefa, rode testes e build, e abra um PR vinculado à issue.",
          ].join("\n"),
          role: task.role,
          deliverable: "PR com código, testes e instruções de teste local",
          taskId: task.id,
        },
      ],
    });
    if (started.length === 0) {
      ctx.store.updateTaskStatus(task.id, "blocked");
      return { started: false, error: "Não foi possível iniciar o worktree ou o OpenHands." };
    }
    return { started: true, error: "" };
  } catch (error) {
    ctx.store.updateTaskStatus(task.id, "blocked");
    return { started: false, error: (error as Error).message };
  }
}

async function startImplementationFromPlanning(
  ctx: AppContext,
  feature: Feature,
  issue: { number: number; url: string; body?: string },
): Promise<Record<string, unknown>> {
  if (planningStarts.has(feature.id)) {
    throw new Error("A aprovação desta feature já está sendo materializada.");
  }
  planningStarts.add(feature.id);
  try {
    return await materializePlanning(ctx, feature, issue);
  } finally {
    planningStarts.delete(feature.id);
  }
}

async function syncPlanningApprovals(ctx: AppContext): Promise<void> {
  if (!ctx.githubIssues) return;
  const workspace = ctx.workspaces.active();
  if (!workspace) return;
  const features = ctx.store
    .listFeatures()
    .filter((feature) => feature.phase === "planejamento" && feature.planningIssueNumber > 0);
  for (const feature of features) {
    try {
      const issue = await ctx.githubIssues.getIssue(workspace.rootUrl, feature.planningIssueNumber);
      if (issue.state === "closed" && issue.stateReason === "completed") {
        await startImplementationFromPlanning(ctx, feature, issue);
      }
    } catch (error) {
      if (error instanceof GitHubIssuesError) continue;
      ctx.store.addEvent(
        "planejamento",
        `Falha ao sincronizar planejamento: ${feature.key}`,
        (error as Error).message.slice(0, 300),
      );
    }
  }
}

export function createApp(ctx: AppContext, v2Store = new V2Store(ctx.config.dataDir)) {
  return async function handle(request: Request, server: { requestIP?: (req: Request) => { address: string } | null }) {
    const url = new URL(request.url);
    const pathname = decodeURIComponent(url.pathname);
    const method = request.method.toUpperCase();
    const headers = securityHeaders(ctx.config);

    if (method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }

    if (pathname === "/health" || pathname === "/api/health") {
      return json({ status: "ok", version: ctx.config.version, uptime: process.uptime() }, 200, headers);
    }
    if (pathname === "/ready") {
      let dbOk = true;
      try {
        ctx.store.listFeatures();
      } catch {
        dbOk = false;
      }
      return json(
        {
          status: dbOk ? "ready" : "degraded",
          checks: [{ name: "database", ok: dbOk, detail: dbOk ? "SQLite acessível." : "Falha no SQLite." }],
        },
        dbOk ? 200 : 503,
        headers,
      );
    }


    if (pathname === "/api/auth" && method === "GET") {
      const scopes = ctx.config.githubOAuth.scopes.split(/\s+/).filter(Boolean);
      const githubEnabled = githubOAuthConfigured(ctx.config);
      return json(
        {
          accessCode: !githubEnabled,
          github: {
            enabled: githubEnabled,
            only: githubEnabled,
            loginUrl: "/auth/github",
            callbackUrl: githubCallbackUrl(ctx.config, request),
            scopes,
            requiredScopes: ["repo", "project", "read:org"],
          },
        },
        200,
        headers,
      );
    }

    if (pathname === "/auth/github" && method === "GET") {
      if (!githubOAuthConfigured(ctx.config)) {
        return loginError(request, "github_not_configured");
      }
      const state = randomBytes(24).toString("base64url");
      const callback = githubCallbackUrl(ctx.config, request);
      const scopes = ctx.config.githubOAuth.scopes.trim() || "read:user user:email repo project read:org";
      const authorize = new URL("https://github.com/login/oauth/authorize");
      authorize.searchParams.set("client_id", ctx.config.githubOAuth.clientId);
      authorize.searchParams.set("redirect_uri", callback);
      authorize.searchParams.set("scope", scopes);
      authorize.searchParams.set("state", state);
      authorize.searchParams.set("allow_signup", "false");
      return new Response(null, {
        status: 302,
        headers: {
          location: authorize.toString(),
          "set-cookie": oauthStateCookie(state, ctx.config, request),
        },
      });
    }

    if (pathname === "/auth/github/callback" && method === "GET") {
      const state = url.searchParams.get("state") ?? "";
      const code = url.searchParams.get("code") ?? "";
      const denied = url.searchParams.get("error");
      const expectedState = parseCookies(request.headers.get("cookie"))[GITHUB_OAUTH_STATE_COOKIE] ?? "";
      if (!expectedState || state !== expectedState) {
        const response = loginError(request, "github_state");
        response.headers.append("set-cookie", clearOAuthStateCookie());
        return response;
      }
      if (denied || !code) {
        const response = loginError(request, "github_denied");
        response.headers.append("set-cookie", clearOAuthStateCookie());
        return response;
      }
      if (!githubOAuthConfigured(ctx.config)) {
        return loginError(request, "github_not_configured");
      }
      try {
        const callback = githubCallbackUrl(ctx.config, request);
        const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
          method: "POST",
          headers: { accept: "application/json", "content-type": "application/json" },
          body: JSON.stringify({
            client_id: ctx.config.githubOAuth.clientId,
            client_secret: ctx.config.githubOAuth.clientSecret,
            code,
            redirect_uri: callback,
          }),
          signal: AbortSignal.timeout(12_000),
        });
        const tokenPayload = (await tokenResponse.json()) as {
          access_token?: string;
          scope?: string;
          error?: string;
          error_description?: string;
        };
        if (!tokenResponse.ok || !tokenPayload.access_token) {
          const response = loginError(
            request,
            "github_exchange",
            tokenPayload.error_description || tokenPayload.error || `HTTP ${tokenResponse.status}`,
          );
          response.headers.append("set-cookie", clearOAuthStateCookie());
          return response;
        }
        const granted = (tokenPayload.scope ?? "")
          .split(/[,\s]+/)
          .map((scope) => scope.trim())
          .filter(Boolean);
        const missing = ["repo", "project", "read:org"].filter((scope) => !granted.includes(scope));
        if (missing.length > 0) {
          const response = loginError(request, "github_scope", missing.join(" "));
          response.headers.append("set-cookie", clearOAuthStateCookie());
          return response;
        }
        const userResponse = await fetch(
          `${ctx.config.scm.github.apiUrl.replace(/\/$/, "")}/user`,
          {
            headers: {
              authorization: `Bearer ${tokenPayload.access_token}`,
              accept: "application/vnd.github+json",
              "user-agent": "fred-app",
            },
            signal: AbortSignal.timeout(10_000),
          },
        );
        if (!userResponse.ok) {
          const response = loginError(request, "github_user", `HTTP ${userResponse.status}`);
          response.headers.append("set-cookie", clearOAuthStateCookie());
          return response;
        }
        const user = (await userResponse.json()) as { login?: string; name?: string };
        const login = (user.login ?? "").trim();
        if (!login) {
          const response = loginError(request, "github_user", "Login ausente.");
          response.headers.append("set-cookie", clearOAuthStateCookie());
          return response;
        }
        ctx.settings.save({ GITHUB_TOKEN: tokenPayload.access_token });
        ctx.store.setSetting("github.login", login);
        ctx.store.setSetting("github.scopes", granted.join(","));
        ctx.store.setSetting("github.oauth", "connected");
        applyConfiguration(ctx);
        ctx.store.addEvent(
          "auth",
          "PO entrou com GitHub",
          `${login}; escopos: ${granted.join(", ")}.`,
        );
        const response = new Response(null, {
          status: 302,
          headers: { location: "/" },
        });
        response.headers.append("set-cookie", sessionCookie(ctx.config, request));
        response.headers.append("set-cookie", clearOAuthStateCookie());
        return response;
      } catch (error) {
        console.error("[fred] oauth callback error", error);
        const response = loginError(request, "github_failure", (error as Error).message);
        response.headers.append("set-cookie", clearOAuthStateCookie());
        return response;
      }
    }

    if (pathname === "/api/auth/verify") {
      return new Response(null, { status: isAuthenticated(request, ctx.config) ? 200 : 401 });
    }

    if (pathname === "/api/session" && method === "POST") {
      if (githubOAuthConfigured(ctx.config)) {
        return json(
          {
            code: "GITHUB_ONLY",
            error: "O Fred aceita apenas login com GitHub. Use Entrar com GitHub.",
            loginUrl: "/auth/github",
          },
          403,
          headers,
        );
      }
      const ip = clientIp(request, server);
      if (ctx.throttle.blocked(ip)) {
        return json({ code: "TOO_MANY_ATTEMPTS", error: "Muitas tentativas. Aguarde alguns minutos." }, 429, headers);
      }
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const code = typeof body.code === "string" ? body.code : "";
      if (!accessCodeMatches(code, ctx.config.accessCode)) {
        ctx.throttle.fail(ip);
        return json({ code: "INVALID_CODE", error: "Código incorreto." }, 401, headers);
      }
      ctx.throttle.reset(ip);
      ctx.store.addEvent("auth", "PO entrou no Fred", "Sessão do dono iniciada.");
      return json(
        { authenticated: true, user: { name: "PO" } },
        200,
        { ...headers, "set-cookie": sessionCookie(ctx.config, request) },
      );
    }

    if (pathname === "/api/auth/refresh" && method === "POST") {
      return json(
        { authenticated: true },
        200,
        { ...headers, "set-cookie": sessionCookie(ctx.config, request) },
      );
    }

    if (pathname === "/api/session" && method === "DELETE") {
      return json({ authenticated: false }, 200, { ...headers, "set-cookie": clearCookie() });
    }

    const authenticated = isAuthenticated(request, ctx.config);

    if (
      pathname === "/" ||
      pathname === "/index.html" ||
      pathname === "/v2" ||
      pathname === "/v2.html"
    ) {
      if (!authenticated) return Response.redirect(new URL("/login", request.url), 302);
      const page = serveStatic(ctx, "/v2.html");
      const csp = page.headers.get("content-security-policy");
      if (csp) {
        page.headers.set(
          "content-security-policy",
          csp.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"),
        );
      }
      return page;
    }

    if (pathname.startsWith("/api/v2/")) {
      if (!authenticated) {
        return json({ code: "AUTH_REQUIRED", error: "Autenticação necessária.", loginUrl: "/login" }, 401, headers);
      }
      const active = ctx.workspaces.active();
      const v2Response = await handleV2Request(request, {
        store: v2Store,
        workspace: () =>
          active
            ? {
                id: active.id,
                name: active.name,
                branch: active.branch,
                path: ctx.workspaces.activeRoot(),
                rootUrl: active.rootUrl,
              }
            : null,
        llm: () => {
          const providers = activeProviders(ctx);
          const provider = findProvider(ctx.catalog.llm, providers.llm);
          return provider?.descriptor.available ? provider : null;
        },
        parallelism: () => Number(ctx.store.getSetting("v2.parallelism") ?? "2") || 2,
        attachments: (ids) =>
          ids
            .map((id) => ctx.store.getAttachment(id))
            .filter((attachment): attachment is NonNullable<typeof attachment> => Boolean(attachment))
            .map((attachment) => ({
              id: attachment.id,
              name: attachment.name,
              mime: attachment.mime,
              text: attachment.text,
            })),
        attachmentImages: (ids) => ctx.attachments.buildContext(ids).images,
        broadcast: (areas, detail) => broadcastLive(areas, detail),
      });
      if (v2Response) {
        for (const [key, value] of Object.entries(headers)) v2Response.headers.set(key, value);
        return v2Response;
      }
    }

    if (pathname === "/login") {
      if (authenticated) return Response.redirect(new URL("/", request.url), 302);
      return serveStatic(ctx, "/login.html");
    }

    if (pathname === "/legacy" || pathname === "/legacy.html") {
      if (!authenticated) return Response.redirect(new URL("/login", request.url), 302);
      return serveStatic(ctx, "/index.html");
    }

    if (pathname === "/sw.js" || pathname === "/manifest.webmanifest" || pathname.startsWith("/icons/")) {
      return serveStatic(ctx, pathname);
    }

    if (!authenticated && PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
      return json(
        { code: "AUTH_REQUIRED", error: "Autenticação necessária.", loginUrl: "/login" },
        401,
        headers,
      );
    }

    const isAsset =
      /\.(css|js|png|svg|webmanifest|ico|txt|woff2)$/i.test(pathname) ||
      pathname === "/offline.html";
    if (!authenticated && !isAsset) {
      return Response.redirect(new URL("/login", request.url), 302);
    }

    if (pathname === "/api/state" && method === "GET") {
      const active = activeProviders(ctx);
      const activeWorkspace = ctx.workspaces.active();
      return json(
        {
          serverTime: new Date().toISOString(),
          auth: {
            githubLogin: ctx.store.getSetting("github.login") ?? "",
            githubScopes: (ctx.store.getSetting("github.scopes") ?? "").split(",").filter(Boolean),
            githubOAuthConfigured: githubOAuthConfigured(ctx.config),
          },
          config: {
            version: ctx.config.version,
            env: ctx.config.env,
            origin: ctx.config.publicOrigin || url.origin,
            openhandsUrl: ctx.config.openhandsUrl,
            accessMode: "código do dono",
            voiceMode: ctx.config.voiceMode,
            maxUploadMb: ctx.config.maxUploadMb,
          },
          ...ctx.store.snapshot(activeWorkspace?.id),
          metrics: listMetrics(),
          attachments: ctx.attachments.list(),
          generatedPrototypes: ctx.prototypes.list(),
          workspaces: ctx.workspaces.list(),
          activeWorkspace,
          llmSchedule: llmScheduleState(ctx),
          conversations: activeWorkspace ? ctx.store.listConversations(activeWorkspace.id) : [],
          openhandsSync: ctx.openhands.lastSync,
          brainstorms: ctx.store
            .listBrainstormSessions(activeWorkspace?.id)
            .map((session) => ({
            ...session,
              noteCount: ctx.store.listBrainstormNotes(session.id).length,
            })),
          voice: voiceRuntimeConfig(ctx.config, active.llm),
          providers: { active, catalog: catalogForClient(ctx.catalog) },
        },
        200,
        headers,
      );
    }

    if (pathname === "/api/workspaces" && method === "GET") {
      return json({ workspaces: ctx.workspaces.list(), active: ctx.workspaces.active() }, 200, headers);
    }

    if (pathname === "/api/workspaces" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      try {
        const workspace = ctx.workspaces.create({
          name: typeof body.name === "string" ? body.name : "",
          url: typeof body.url === "string" ? body.url : "",
          branch: typeof body.branch === "string" ? body.branch : "",
        });
        broadcastLive(["workspaces", "state"], { workspaceId: workspace.id });
        return json({ workspace, workspaces: ctx.workspaces.list() }, 201, headers);
      } catch (error) {
        if (error instanceof WorkspaceError) {
          return json({ code: error.code, error: error.message }, error.status, headers);
        }
        return json({ code: "WORKSPACE_FAILED", error: (error as Error).message }, 500, headers);
      }
    }

    const workspaceSyncMatch = pathname.match(/^\/api\/workspaces\/(\d+)\/sync$/);
    if (workspaceSyncMatch && method === "POST") {
      try {
        const workspace = ctx.workspaces.sync(Number.parseInt(workspaceSyncMatch[1]!, 10));
        broadcastLive(["workspaces"], { workspaceId: workspace.id });
        return json({ workspace, workspaces: ctx.workspaces.list() }, 200, headers);
      } catch (error) {
        if (error instanceof WorkspaceError) {
          return json({ code: error.code, error: error.message }, error.status, headers);
        }
        return json({ code: "SYNC_FAILED", error: (error as Error).message }, 500, headers);
      }
    }

    const workspaceActiveMatch = pathname.match(/^\/api\/workspaces\/(\d+)\/active$/);
    if (workspaceActiveMatch && method === "POST") {
      try {
        const workspace = ctx.workspaces.setActive(Number.parseInt(workspaceActiveMatch[1]!, 10));
        broadcastLive(["workspace", "state"], { workspaceId: workspace.id });
        return json({ workspace, workspaces: ctx.workspaces.list(), active: ctx.workspaces.active() }, 200, headers);
      } catch (error) {
        if (error instanceof WorkspaceError) {
          return json({ code: error.code, error: error.message }, error.status, headers);
        }
        return json({ code: "ACTIVE_FAILED", error: (error as Error).message }, 500, headers);
      }
    }

    const workspaceReposMatch = pathname.match(/^\/api\/workspaces\/(\d+)\/repos$/);
    if (workspaceReposMatch && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      try {
        const workspace = ctx.workspaces.addRepo(Number.parseInt(workspaceReposMatch[1]!, 10), {
          url: typeof body.url === "string" ? body.url : "",
          path: typeof body.path === "string" ? body.path : "",
          branch: typeof body.branch === "string" ? body.branch : "",
        });
        broadcastLive(["workspaces", "state"], { workspaceId: workspace.id });
        return json({ workspace, workspaces: ctx.workspaces.list() }, 201, headers);
      } catch (error) {
        if (error instanceof WorkspaceError) {
          return json({ code: error.code, error: error.message }, error.status, headers);
        }
        return json({ code: "SUBMODULE_FAILED", error: (error as Error).message }, 500, headers);
      }
    }

    const workspaceRepoDeleteMatch = pathname.match(/^\/api\/workspaces\/(\d+)\/repos\/(\d+)$/);
    if (workspaceRepoDeleteMatch && method === "DELETE") {
      try {
        const workspace = ctx.workspaces.removeRepo(
          Number.parseInt(workspaceRepoDeleteMatch[1]!, 10),
          Number.parseInt(workspaceRepoDeleteMatch[2]!, 10),
        );
        broadcastLive(["workspaces"], { workspaceId: workspace.id });
        return json({ workspace, workspaces: ctx.workspaces.list() }, 200, headers);
      } catch (error) {
        if (error instanceof WorkspaceError) {
          return json({ code: error.code, error: error.message }, error.status, headers);
        }
        return json({ code: "REPO_DELETE_FAILED", error: (error as Error).message }, 500, headers);
      }
    }

    const workspaceDeleteMatch = pathname.match(/^\/api\/workspaces\/(\d+)$/);
    if (workspaceDeleteMatch && method === "DELETE") {
      try {
        ctx.workspaces.remove(Number.parseInt(workspaceDeleteMatch[1]!, 10));
        broadcastLive(["workspace", "state"]);
        return json({ workspaces: ctx.workspaces.list(), active: ctx.workspaces.active() }, 200, headers);
      } catch (error) {
        if (error instanceof WorkspaceError) {
          return json({ code: error.code, error: error.message }, error.status, headers);
        }
        return json({ code: "WORKSPACE_DELETE_FAILED", error: (error as Error).message }, 500, headers);
      }
    }


    if (pathname === "/api/pull-requests" && method === "GET") {
      const active = ctx.workspaces.active();
      if (!active) return json({ configured: false, repo: "", branch: "", pullRequests: [], open: 0, drafts: 0, error: "Nenhum workspace ativo." }, 200, headers);
      if (!ctx.githubPulls) {
        return json({ configured: false, repo: "", branch: active.branch, pullRequests: [], open: 0, drafts: 0, error: "Serviço não configurado." }, 200, headers);
      }
      return json(await ctx.githubPulls.summary(active.rootUrl, active.branch), 200, headers);
    }

    if (pathname === "/api/pending" && (method === "GET" || method === "POST")) {
      const payload = pendingPayload(ctx);
      const speech = payload.current
        ? `${payload.current.summary} Você pode concluir, pular ou revisar.`
        : "Não há pendências neste workspace.";
      return json({ ...payload, speech }, 200, headers);
    }

    if (pathname === "/api/pending/complete" && method === "POST") {
      const payload = pendingPayload(ctx);
      if (!payload.current) return json({ ...payload, speech: "Não há pendências." }, 200, headers);
      const task = ctx.store.updateTaskStatus(payload.current.task.id, "done");
      if (task) {
        ctx.store.addEvent("kanban", "Tarefa concluída", `${task.workspaceName}: ${task.title}`);
        broadcastTask(task);
        if (task.conversationId) {
          ctx.store.deleteConversation(task.conversationId);
          ctx.store.addEvent(
            "conversation",
            "Conversa resolvida automaticamente",
            `${task.title} foi concluída.`,
          );
        }
        broadcastLive(["kanban", "conversations"], { workspaceId: task.workspaceId, taskId: task.id });
      }
      const next = pendingPayload(ctx);
      broadcastLive(["pending", "kanban"], { workspaceId: next.workspace?.id });
      const speech = next.current
        ? `Concluído. Próxima pendência: ${next.current.summary}`
        : "Todas as pendências foram concluídas.";
      return json({ ...next, resolvedTask: task, speech }, 200, headers);
    }

    if (pathname === "/api/pending/skip" && method === "POST") {
      const payload = pendingPayload(ctx);
      if (!payload.current || !payload.workspace) {
        return json({ ...payload, speech: "Não há pendências." }, 200, headers);
      }
      const queue = payload.queue;
      const index = queue.findIndex((item) => item.task.id === payload.current!.task.id);
      const next = queue[(index + 1) % Math.max(queue.length, 1)];
      if (next) {
        ctx.store.savePendingSession(payload.workspace.id, next.task.id);
      }
      const updated = pendingPayload(ctx);
      broadcastLive(["pending"], { workspaceId: updated.workspace?.id });
      return json(
        { ...updated, speech: updated.current ? `Próxima pendência: ${updated.current.summary}` : "Não há pendências." },
        200,
        headers,
      );
    }

    if (pathname === "/api/review/start" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const taskId = typeof body.taskId === "number" ? body.taskId : 0;
      const prUrl = typeof body.prUrl === "string" ? body.prUrl : "";
      const artifact = typeof body.artifact === "string" ? body.artifact : "";
      try {
        const opened = await openReview(ctx, taskId, prUrl, artifact);
        const payload = reviewPayload(ctx, opened.session.id);
        const reviewTask = taskId ? ctx.store.getTask(taskId) : null;
        if (reviewTask?.conversationId) {
          ctx.store.updateConversation(reviewTask.conversationId, {
            status: "pr",
            ticketId: reviewTask.id,
            ticketTitle: reviewTask.title,
            prUrl: reviewTask.prUrl || prUrl,
          });
          ctx.store.addEvent(
            "conversation",
            "Conversa virou PR",
            `${reviewTask.title}: ${reviewTask.prUrl || prUrl}`,
          );
          broadcastLive(["conversations"], {
            workspaceId: reviewTask.workspaceId,
            conversationId: reviewTask.conversationId,
          });
        }
        broadcastLive(["review"], { sessionId: opened.session.id });
        const changeNumber = payload ? payload.files.findIndex((file) => file.current) + 1 : 1;
        const speech = payload
          ? `Revisão do PR ${payload.session.title}. Mudança ${changeNumber} de ${payload.files.length}: ${payload.current.summary} Diga aprovar, explicar ou anotar.`
          : "PR sem arquivos revisáveis.";
        return json({ ...payload, speech, reused: opened.reused }, 200, headers);
      } catch (error) {
        if (error instanceof ReviewError) {
          return json({ code: error.code, error: error.message }, error.status, headers);
        }
        return json({ code: "REVIEW_FAILED", error: (error as Error).message }, 502, headers);
      }
    }

    const reviewMatch = pathname.match(/^\/api\/review\/(\d+)$/);
    if (reviewMatch && method === "GET") {
      const payload = reviewPayload(ctx, Number.parseInt(reviewMatch[1]!, 10));
      if (!payload) return json({ code: "NOT_FOUND", error: "Revisão não encontrada." }, 404, headers);
      return json(payload, 200, headers);
    }

    const reviewApproveMatch = pathname.match(/^\/api\/review\/(\d+)\/approve$/);
    if (reviewApproveMatch && method === "POST") {
      const sessionId = Number.parseInt(reviewApproveMatch[1]!, 10);
      const payload = reviewPayload(ctx, sessionId);
      if (!payload) return json({ code: "NOT_FOUND", error: "Revisão não encontrada." }, 404, headers);
      ctx.store.approveReviewFile(payload.current.id);
      const files = ctx.store.listReviewFiles(sessionId);
      const nextIndex = files.findIndex((file) => !file.approvedAt);
      const approved = files.filter((file) => Boolean(file.approvedAt)).length;
      const allApproved = approved === files.length;
      const session = ctx.store.updateReviewSession(sessionId, {
        status: allApproved ? "ready" : "active",
        currentIndex: nextIndex === -1 ? Math.max(files.length - 1, 0) : nextIndex,
      });
      const updated = reviewPayload(ctx, sessionId);
      broadcastLive(["review"], { sessionId });
      const speech = allApproved
        ? `Todas as ${files.length} mudanças foram aprovadas. O merge está liberado.`
        : `Aprovado. Mudança ${approved + 1} de ${files.length}: ${updated?.current.summary ?? ""}`;
      return json({ ...updated, session, allApproved, speech }, 200, headers);
    }

    const reviewExplainMatch = pathname.match(/^\/api\/review\/(\d+)\/explain$/);
    if (reviewExplainMatch && method === "POST") {
      const payload = reviewPayload(ctx, Number.parseInt(reviewExplainMatch[1]!, 10));
      if (!payload) return json({ code: "NOT_FOUND", error: "Revisão não encontrada." }, 404, headers);
      const current = payload.current;
      let explanation = "";
      try {
        const active = activeProviders(ctx);
        const llm = findProvider(ctx.catalog.llm, active.llm);
        if (llm?.descriptor.available) {
          const criteria = artifactCriteria((payload.session.artifact as ArtifactKind) || "code");
          explanation = await llm.complete({
            system:
              `${criteria.systemPrompt} Explique em português do Brasil, em no máximo 5 frases, o que esta mudança faz, se atende aos critérios e o risco principal. Não leia caminhos, números ou código literal.`,
            messages: [
              {
                role: "user",
                content: `Arquivo: ${current.filename}\nResumo: ${current.summary}\nDiff:\n${current.patch.slice(0, 12_000)}`,
              },
            ],
          });
        }
      } catch {
        // fallback local
      }
      if (!explanation.trim()) {
        explanation = `${current.summary} O diff tem ${current.additions} linha(s) adicionada(s) e ${current.deletions} removida(s). A tela mostra apenas esta mudança.`;
      }
      return json(
        {
          ...payload,
          explanation: explanation.trim(),
          speech: explanation.trim(),
        },
        200,
        headers,
      );
    }


    const reviewAskMatch = pathname.match(/^\/api\/review\/(\d+)\/ask$/);
    if (reviewAskMatch && method === "POST") {
      const payload = reviewPayload(ctx, Number.parseInt(reviewAskMatch[1]!, 10));
      if (!payload) return json({ code: "NOT_FOUND", error: "Revisão não encontrada." }, 404, headers);
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const question = typeof body.question === "string" ? body.question.trim().slice(0, 1_500) : "";
      if (!question) return json({ code: "EMPTY", error: "Pergunta vazia." }, 400, headers);
      const current = payload.current;
      let answer = "";
      try {
        const active = activeProviders(ctx);
        const llm = findProvider(ctx.catalog.llm, active.llm);
        if (llm?.descriptor.available) {
          const criteria = artifactCriteria((payload.session.artifact as ArtifactKind) || "code");
          answer = await llm.complete({
            system:
              `${criteria.systemPrompt} Responda em português do Brasil, em no máximo 4 frases, sobre a mudança atual. Não leia caminhos nem números de linha. Se não souber, diga o limite.`,
            messages: [
              {
                role: "user",
                content: `Mudança atual: ${current.summary}\nDiff:\n${current.patch.slice(0, 12_000)}\n\nPergunta do PO: ${question}`,
              },
            ],
          });
        }
      } catch {
        // fallback
      }
      if (!answer.trim()) {
        answer = "Não consegui consultar o modelo agora. A mudança está resumida acima e o diff completo está na tela.";
      }
      return json({ ...payload, answer: answer.trim(), speech: answer.trim() }, 200, headers);
    }

    const reviewNoteMatch = pathname.match(/^\/api\/review\/(\d+)\/note$/);
    if (reviewNoteMatch && method === "POST") {
      const sessionId = Number.parseInt(reviewNoteMatch[1]!, 10);
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const content = typeof body.content === "string" ? body.content.trim() : "";
      if (!content) return json({ code: "EMPTY", error: "Anotação vazia." }, 400, headers);
      ctx.store.addReviewNote(sessionId, content.slice(0, 4_000));
      broadcastLive(["review"], { sessionId });
      return json(reviewPayload(ctx, sessionId), 200, headers);
    }

    const reviewMergeMatch = pathname.match(/^\/api\/review\/(\d+)\/merge$/);
    if (reviewMergeMatch && method === "POST") {
      const sessionId = Number.parseInt(reviewMergeMatch[1]!, 10);
      const payload = reviewPayload(ctx, sessionId);
      if (!payload) return json({ code: "NOT_FOUND", error: "Revisão não encontrada." }, 404, headers);
      if (!payload.allApproved) {
        return json(
          {
            code: "CHANGES_PENDING",
            error: `Ainda há ${payload.files.length - payload.approved} mudança(s) sem aprovação.`,
            speech: `Ainda há ${payload.files.length - payload.approved} mudanças sem aprovação. Não posso fazer merge.`,
          },
          409,
          headers,
        );
      }
      const ref = parsePrUrl(payload.session.prUrl);
      if (!ref) return json({ code: "INVALID_PR", error: "URL do PR inválida." }, 409, headers);
      try {
        const result = await reviewClient(ctx).merge(ref);
        const task = payload.session.taskId ? ctx.store.getTask(payload.session.taskId) : null;
        if (task) {
          ctx.store.updateTaskStatus(task.id, "done");
          broadcastTask({ ...task, status: "done" });
          if (task.conversationId) {
            ctx.store.deleteConversation(task.conversationId);
            ctx.store.addEvent(
              "conversation",
              "Conversa resolvida automaticamente",
              `PR mergeado: ${payload.session.prUrl}`,
            );
          }
        }
        ctx.store.updateReviewSession(sessionId, { status: "merged" });
        ctx.store.addEvent("pr", "PR mergeado", payload.session.prUrl);
        broadcastLive(["kanban", "review", "conversations"], {
          workspaceId: payload.session.workspaceId,
        });
        return json(
          {
            ...reviewPayload(ctx, sessionId),
            merged: result.merged,
            speech: "Merge concluído. A tarefa foi concluída.",
          },
          200,
          headers,
        );
      } catch (error) {
        if (error instanceof ReviewError) {
          return json({ code: error.code, error: error.message, speech: error.message }, error.status, headers);
        }
        return json({ code: "MERGE_FAILED", error: (error as Error).message }, 502, headers);
      }
    }

    if (pathname === "/api/live" && method === "GET") {
      return liveStream();
    }

    if (pathname === "/api/notifications" && method === "GET") {
      return notificationStream();
    }

    const implementTaskMatch = pathname.match(/^\/api\/tasks\/(\d+)\/implement$/);
    if (implementTaskMatch && method === "POST") {
      const task = ctx.store.getTask(Number.parseInt(implementTaskMatch[1]!, 10));
      if (!task) return json({ code: "NOT_FOUND", error: "Tarefa não encontrada." }, 404, headers);
      if (task.status === "done") return json({ code: "TASK_DONE", error: "A tarefa já foi concluída." }, 409, headers);
      const workspace = ctx.workspaces.active();
      if (!workspace) return json({ code: "NO_WORKSPACE", error: "Nenhum workspace ativo." }, 409, headers);
      if (task.workspaceId && task.workspaceId !== workspace.id) {
        return json({ code: "WRONG_WORKSPACE", error: "A tarefa pertence a outro workspace." }, 409, headers);
      }
      if (!task.conversationId) {
        return json({ code: "NO_CONVERSATION", error: "A tarefa não tem conversa de implementação." }, 409, headers);
      }
      if (!ctx.openhands.enabled) {
        return json({ code: "NO_OPENHANDS", error: "OpenHands não está configurado para executar a tarefa." }, 409, headers);
      }
      ctx.store.updateTaskStatus(task.id, "progress");
      try {
        const started = await ctx.agentJobs.start({
          conversationId: task.conversationId,
          workspaceId: workspace.id,
          workspacePath: ctx.workspaces.activeRoot(),
          baseBranch: workspace.branch || "main",
          workspaceContext: buildWorkspaceContext(ctx.workspaces.activeRoot(), []),
          pmReply: "Tarefa aprovada no planejamento; execute e devolva o PR com instruções de teste local.",
          jobs: [
            {
              title: task.title,
              brief: [
                `Tarefa: ${task.title}`,
                `Papel: ${task.role}`,
                `Repositório: ${task.repo || workspace.name}`,
                "Implemente apenas o escopo da tarefa, rode testes e build, e abra um PR vinculado à issue.",
              ].join("\n"),
              role: task.role,
              deliverable: "PR com código, testes e instruções de teste local",
              taskId: task.id,
            },
          ],
        });
        if (started.length === 0) {
          ctx.store.updateTaskStatus(task.id, "blocked");
          return json({ code: "START_FAILED", error: "Não foi possível iniciar o worktree ou o OpenHands." }, 502, headers);
        }
        return json({ task: ctx.store.getTask(task.id), job: started[0] }, 202, headers);
      } catch (error) {
        ctx.store.updateTaskStatus(task.id, "blocked");
        return json({ code: "IMPLEMENT_FAILED", error: (error as Error).message }, 502, headers);
      }
    }

    if (pathname === "/api/tasks" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const title = typeof body.title === "string" ? body.title.trim() : "";
      if (!title) return json({ code: "INVALID_TASK", error: "Título obrigatório." }, 400, headers);
      const status = typeof body.status === "string" ? (body.status as TaskStatus) : "todo";
      const allowed: TaskStatus[] = ["blocked", "todo", "progress", "review", "testing", "done"];
      if (!allowed.includes(status)) {
        return json({ code: "INVALID_STATUS", error: "Status inválido." }, 400, headers);
      }
      const active = ctx.workspaces.active();
      if (!active) {
        return json({ code: "NO_WORKSPACE", error: "Selecione um workspace antes de criar tarefas." }, 409, headers);
      }
      const requestedConversation =
        typeof body.conversationId === "number" ? ctx.store.getConversation(body.conversationId) : null;
      const conversation =
        requestedConversation && requestedConversation.workspaceId === active.id
          ? requestedConversation
          : null;
      const task = ctx.store.createTask({
        title: title.slice(0, 300),
        featureId: typeof body.featureId === "number" ? body.featureId : 0,
        workspaceId: active.id,
        workspaceName: active.name,
        role: typeof body.role === "string" ? body.role : "agent",
        repo: typeof body.repo === "string" ? body.repo : active.name,
        prUrl: typeof body.prUrl === "string" ? body.prUrl.trim().slice(0, 500) : "",
        conversationId: conversation?.id ?? 0,
        status,
      });
      if (conversation) {
        if (status === "done") {
          ctx.store.deleteConversation(conversation.id);
        } else {
          ctx.store.updateConversation(conversation.id, {
            status: task.prUrl ? "pr" : "ticket",
            ticketId: task.id,
            ticketTitle: task.title,
            prUrl: task.prUrl,
          });
        }
        broadcastLive(["conversations"], {
          workspaceId: active.id,
          conversationId: conversation.id,
        });
      }
      ctx.store.addEvent("kanban", "Tarefa criada", `${active.name}: ${task.title}`);
      broadcastLive(["kanban"], { workspaceId: active.id, taskId: task.id });
      return json({ task, tasks: ctx.store.listTasks(active.id), conversation: ctx.store.getConversation(conversation?.id ?? 0) }, 201, headers);
    }

    const taskDeleteMatch = pathname.match(/^\/api\/tasks\/(\d+)$/);
    if (taskDeleteMatch && method === "DELETE") {
      const taskId = Number.parseInt(taskDeleteMatch[1]!, 10);
      const task = ctx.store.getTask(taskId);
      const active = ctx.workspaces.active();
      if (!task || (active && task.workspaceId !== active.id)) {
        return json({ code: "NOT_FOUND", error: "Tarefa não encontrada neste workspace." }, 404, headers);
      }
      const removed = ctx.store.deleteTask(taskId);
      if (!removed) return json({ code: "NOT_FOUND", error: "Tarefa não encontrada." }, 404, headers);
      if (task.conversationId) {
        ctx.store.updateConversation(task.conversationId, {
          status: "idle",
          ticketId: 0,
          ticketTitle: "",
          prUrl: "",
        });
        broadcastLive(["conversations"], {
          workspaceId: task.workspaceId,
          conversationId: task.conversationId,
        });
      }
      ctx.store.addEvent("kanban", "Tarefa removida", `${task.workspaceName}: ${task.title}`);
      broadcastLive(["kanban"], { workspaceId: task.workspaceId, taskId });
      return json({ removed, tasks: ctx.store.listTasks(active?.id) }, 200, headers);
    }

    const taskStatusMatch = pathname.match(/^\/api\/tasks\/(\d+)\/status$/);
    if (taskStatusMatch && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const allowed: TaskStatus[] = ["blocked", "todo", "progress", "review", "testing", "done"];
      const status = typeof body.status === "string" ? (body.status as TaskStatus) : "";
      if (!allowed.includes(status)) {
        return json({ code: "INVALID_STATUS", error: "Status inválido." }, 400, headers);
      }
      const taskId = Number.parseInt(taskStatusMatch[1]!, 10);
      const existing = ctx.store.getTask(taskId);
      const active = ctx.workspaces.active();
      if (!existing || (active && existing.workspaceId !== active.id)) {
        return json({ code: "NOT_FOUND", error: "Tarefa não encontrada neste workspace." }, 404, headers);
      }
      const task = ctx.store.updateTaskStatus(taskId, status);
      if (!task) return json({ code: "NOT_FOUND", error: "Tarefa não encontrada." }, 404, headers);
      if (task.conversationId) {
        if (task.status === "done") {
          ctx.store.deleteConversation(task.conversationId);
          ctx.store.addEvent(
            "conversation",
            "Conversa resolvida automaticamente",
            `${task.title} foi concluída.`,
          );
        } else {
          ctx.store.updateConversation(task.conversationId, {
            status: task.prUrl ? "pr" : "ticket",
            ticketId: task.id,
            ticketTitle: task.title,
            prUrl: task.prUrl,
          });
        }
        broadcastLive(["conversations"], {
          workspaceId: task.workspaceId,
          conversationId: task.conversationId,
        });
      }
      ctx.store.addEvent(
        "kanban",
        task.status === "done" ? `Tarefa concluída: ${task.title}` : `Tarefa atualizada: ${task.title}`,
        `Status ${task.status}.`,
      );
      broadcastTask(task);
      broadcastLive(["kanban"], { workspaceId: task.workspaceId, taskId: task.id });
      return json({ task, tasks: ctx.store.listTasks(active?.id) }, 200, headers);
    }


    if (pathname === "/api/roles" && method === "GET") {
      return json({ roles: AGENT_ROLES }, 200, headers);
    }

    if (pathname === "/api/config/json" && method === "GET") {
      return json(dynamicConfig(ctx), 200, headers);
    }

    if (pathname === "/api/config/json" && method === "PUT") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const source = body.json && typeof body.json === "object" && !Array.isArray(body.json)
        ? (body.json as Record<string, unknown>)
        : {};
      const values: Record<string, string> = {};
      for (const [key, raw] of Object.entries(source)) {
        if (MANAGED_CONFIG_KEYS.has(key)) continue;
        if (typeof raw !== "string") continue;
        if (raw === "***") continue;
        values[key] = raw;
      }
      try {
        const changed = ctx.settings.save(values);
        applyConfiguration(ctx);
        ctx.store.addEvent("config", "Configuração JSON atualizada", `${changed.length} campo(s).`);
        broadcastLive(["config", "state"]);
        return json({ ...dynamicConfig(ctx), changed, active: activeProviders(ctx), catalog: catalogForClient(ctx.catalog) }, 200, headers);
      } catch (error) {
        return json({ code: "INVALID_CONFIG", error: (error as Error).message }, 400, headers);
      }
    }

    if (pathname === "/api/config-assistant" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const message = typeof body.message === "string" ? body.message.trim().slice(0, 2_000) : "";
      if (!message) return json({ code: "EMPTY", error: "Mensagem vazia." }, 400, headers);
      const intent = parseConfigIntent(message, ctx.config);
      const view = ctx.settings.publicView();
      const currentProvider = activeProviders(ctx).llm;
      const projectedProvider = intent.provider || currentProvider;
      const projectedStt = intent.changes.FRED_STT_PROVIDER ?? ctx.config.sttProvider;
      const projectedTts = intent.changes.FRED_TTS_PROVIDER ?? ctx.config.ttsProvider;
      const projectedNeeds: string[] = [];
      const sttKey = keyForProvider(projectedStt);
      const ttsKey = keyForProvider(projectedTts);
      const llmKey = keyForProvider(projectedProvider);
      if (projectedStt !== "browser" && sttKey) projectedNeeds.push(sttKey);
      if (projectedTts !== "browser" && ttsKey) projectedNeeds.push(ttsKey);
      if (llmKey) projectedNeeds.push(llmKey);
      const missing = [...new Set([...intent.needs, ...projectedNeeds])].filter(
        (key) => !view.configured[key],
      );
      let applied: string[] = [];
      if (missing.length === 0 && Object.keys(intent.changes).length > 0) {
        try {
          applied = ctx.settings.save(intent.changes);
          if (intent.provider) ctx.store.setSetting("provider.llm", intent.provider);
          applyConfiguration(ctx);
          ctx.store.addEvent("config", "Assistente de configuração aplicou", applied.join(", "));
          broadcastLive(["config", "state"]);
        } catch (error) {
          return json({ code: "ASSISTANT_CONFIG_FAILED", error: (error as Error).message }, 400, headers);
        }
      }
      let prices: unknown = null;
      let priceNote = "";
      if (intent.wantsPrices) {
        try {
          const research = await researchPrices();
          prices = research.prices;
          priceNote = research.note;
        } catch (error) {
          priceNote = `Não consegui consultar preços: ${(error as Error).message}`;
        }
      }
      let reply = assistantFallback(intent, missing, applied, prices);
      try {
        const active = activeProviders(ctx);
        const llm = findProvider(ctx.catalog.llm, active.llm);
        if (llm?.descriptor.available) {
          const answer = await llm.complete({
            system:
              "Você é o assistente de configuração do Fred. Responda em português do Brasil, em até 5 frases, de forma prática. Explique o estado atual, o que mudou e o que falta. Nunca peça ou repita chaves, tokens ou segredos. Se faltar chave, diga onde obter.",
            messages: [
              {
                role: "user",
                content: `Configuração atual: ${configSummary(ctx.config, projectedProvider)}\nPedido: ${message}\nMudanças detectadas: ${JSON.stringify(intent.changes)}\nAplicadas: ${applied.join(", ") || "nenhuma"}\nChaves faltando: ${missing.join(", ") || "nenhuma"}\nPreços: ${priceNote || "não consultados"}`,
              },
            ],
          });
          if (answer.trim()) reply = answer.trim();
        }
      } catch {
        // fallback local
      }
      return json(
        {
          reply,
          applied,
          needs: missing.map((key) => guideFor(key)).filter(Boolean),
          changes: missing.length > 0 ? intent.changes : {},
          prices,
          priceNote,
          summary: configSummary(ctx.config, projectedProvider),
          dynamic: dynamicConfig(ctx),
        },
        200,
        headers,
      );
    }

    if (pathname === "/api/laya/proxy" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const target = typeof body.path === "string" ? body.path : "/health";
      if (target !== "/health" && target !== "/v1/systemone") {
        return json({ code: "INVALID_PATH", error: "O proxy do Laya aceita apenas /health e /v1/systemone." }, 400, headers);
      }
      if (!ctx.config.laya.url) return json({ code: "NOT_CONFIGURED", error: "Laya é interno e não está configurado." }, 409, headers);
      try {
        const base = ctx.config.laya.url.replace(/\/+$/, "");
        const response = await fetch(`${base}${target}`, {
          method: target === "/health" ? "GET" : "POST",
          headers: {
            "content-type": "application/json",
            ...(ctx.config.laya.apiKey ? { authorization: `Bearer ${ctx.config.laya.apiKey}` } : {}),
          },
          body: target === "/health" ? undefined : JSON.stringify(body.payload ?? {}),
          signal: AbortSignal.timeout(10_000),
        });
        const text = await response.text();
        return new Response(text, {
          status: response.status,
          headers: { ...headers, "content-type": response.headers.get("content-type") ?? "application/json" },
        });
      } catch (error) {
        return json({ code: "LAYA_PROXY_FAILED", error: (error as Error).message }, 502, headers);
      }
    }


    if (pathname === "/api/conversations" && method === "GET") {
      const workspace = ctx.workspaces.active();
      if (!workspace) return json({ conversations: [] }, 200, headers);
      return json({ conversations: ctx.store.listConversations(workspace.id) }, 200, headers);
    }

    if (pathname === "/api/conversations" && method === "POST") {
      const workspace = ctx.workspaces.active();
      if (!workspace) return json({ code: "NO_WORKSPACE", error: "Selecione um workspace." }, 409, headers);
      const conversation = ctx.store.createConversation(workspace.id);
      broadcastLive(["conversations"], { workspaceId: workspace.id, conversationId: conversation.id });
      return json({ conversation, conversations: ctx.store.listConversations(workspace.id) }, 201, headers);
    }

    const conversationConcludeMatch = pathname.match(/^\/api\/conversations\/(\d+)\/conclude$/);
    if (conversationConcludeMatch && method === "POST") {
      const conversation = ctx.store.getConversation(
        Number.parseInt(conversationConcludeMatch[1]!, 10),
      );
      if (!conversation) return json({ code: "NOT_FOUND", error: "Conversa não encontrada." }, 404, headers);
      if (conversation.prUrl) {
        return json({ conversation, prUrl: conversation.prUrl, reused: true }, 200, headers);
      }
      const active = ctx.workspaces.active();
      if (!active) return json({ code: "NO_WORKSPACE", error: "Selecione um workspace." }, 409, headers);
      if (conversation.kind !== "brainstorm") {
        return json({ code: "NOT_BRAINSTORM", error: "Esta conversa não é um brainstorm." }, 409, headers);
      }
      const activeLlm = findProvider(ctx.catalog.llm, activeProviders(ctx).llm);
      ctx.brainstorm.updateDraft(conversation, ctx.store.listConversationMessages(80, conversation.id));
      try {
        const linkedFeatures = ctx.store.listFeaturesForConversation(conversation.id);
        const pendingFeatures = linkedFeatures.filter((feature) => !feature.specPrUrl);
        if (linkedFeatures.length > 0 && pendingFeatures.length === 0) {
          return json(
            {
              conversation,
              prUrl: "",
              reused: true,
              message: "Todas as features já têm PR de especificação. Use a árvore para revisar cada uma.",
            },
            200,
            headers,
          );
        }
        const brief = effectiveBrief(ctx, conversation.id).brief;
        const briefText = renderBriefText(
          brief,
          pendingFeatures.map((feature) => ({ title: feature.title, summary: feature.summary, details: feature.details })),
        );
        const result = await ctx.brainstorm.conclude({
          conversation,
          workspaceRootUrl: active.rootUrl,
          llm: activeLlm?.descriptor.available ? activeLlm : null,
          features: pendingFeatures,
          briefText,
        });
        for (const linked of pendingFeatures) {
          ctx.store.setFeatureSpecPr(linked.id, result.url);
        }
        const updated = ctx.store.updateConversation(conversation.id, {
          status: "pr",
          prUrl: result.url,
        });
        ctx.store.addConversationMessage({
          conversationId: conversation.id,
          role: "assistant",
          agentRole: "pm",
          content: `Especificação consolidada e enviada em PR draft: ${result.url}\nArquivos: ${result.paths.join(", ")}`,
          mode: "text",
          intent: "brainstorm.spec",
        });
        ctx.store.addEvent("brainstorm", "Especificação em PR", `${conversation.title}: ${result.url}`);
        broadcastLive(["conversations", "conversation"], { conversationId: conversation.id });
        return json(
          {
            conversation: updated,
            prUrl: result.url,
            branch: result.branch,
            path: result.path,
            paths: result.paths,
            reused: false,
          },
          201,
          headers,
        );
      } catch (error) {
        return json({ code: "BRAINSTORM_CONCLUDE_FAILED", error: (error as Error).message }, 502, headers);
      }
    }

    const conversationOpenHandsMatch = pathname.match(/^\/api\/conversations\/(\d+)\/openhands$/);
    if (conversationOpenHandsMatch && method === "POST") {
      const conversation = ctx.store.getConversation(
        Number.parseInt(conversationOpenHandsMatch[1]!, 10),
      );
      if (!conversation) return json({ code: "NOT_FOUND", error: "Conversa não encontrada." }, 404, headers);
      if (conversation.openhandsUrl) {
        return json(
          { id: conversation.openhandsConversationId, url: conversation.openhandsUrl, reused: true },
          200,
          headers,
        );
      }
      if (!ctx.openhands.enabled) {
        return json({ code: "NOT_CONFIGURED", error: "OpenHands sem URL ou chave de sessão." }, 409, headers);
      }
      const active = ctx.workspaces.active();
      if (!active) return json({ code: "NO_WORKSPACE", error: "Selecione um workspace." }, 409, headers);
      const workspacePath = ctx.workspaces.activeRoot();
      const history = ctx.store
        .listConversationMessages(30, conversation.id)
        .filter((message) => shouldMirrorToOpenHands(message));
      const brief = openHandsContextBrief(
        conversation.title,
        workspacePath,
        active.branch,
        history.map((message) => ({ role: message.role, content: message.content })),
      );
      try {
        const created = await ctx.openhandsBridge.link(conversation.id, brief, workspacePath);
        if (!created) {
          return json({ code: "LINK_IN_PROGRESS", error: "O vínculo já está sendo criado." }, 202, headers);
        }
        return json(created, created.reused ? 200 : 201, headers);
      } catch (error) {
        if (error instanceof OpenHandsError) {
          return json({ code: error.code, error: error.message }, error.status, headers);
        }
        return json({ code: "OPENHANDS_LINK_FAILED", error: (error as Error).message }, 502, headers);
      }
    }

    const conversationFeaturesMatch = pathname.match(/^\/api\/conversations\/(\d+)\/features$/);
    if (conversationFeaturesMatch && method === "GET") {
      const conversation = ctx.store.getConversation(
        Number.parseInt(conversationFeaturesMatch[1]!, 10),
      );
      if (!conversation) return json({ code: "NOT_FOUND", error: "Conversa não encontrada." }, 404, headers);
      let features = ctx.store.listFeaturesForConversation(conversation.id);
      if (conversation.featureId) {
        const own = ctx.store.getFeature(conversation.featureId);
        if (own?.originConversationId) {
          features = ctx.store.listFeaturesByOrigin(own.originConversationId);
        }
      }
      return json({ features }, 200, headers);
    }

    const featureConversationMatch = pathname.match(/^\/api\/features\/(\d+)\/conversation$/);
    if (featureConversationMatch && method === "POST") {
      const feature = ctx.store.getFeature(Number.parseInt(featureConversationMatch[1]!, 10));
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      const existing = ctx.store.findConversationByFeature(feature.id);
      if (existing) {
        const originFeatures = feature.originConversationId
          ? ctx.store.listFeaturesByOrigin(feature.originConversationId)
          : ctx.store.listFeaturesForConversation(existing.id);
        return json({ conversation: existing, features: originFeatures, reused: true }, 200, headers);
      }
      const workspace = ctx.workspaces.active();
      if (!workspace) return json({ code: "NO_WORKSPACE", error: "Nenhum workspace ativo." }, 409, headers);
      let conversation = ctx.store.createConversation(workspace.id, `Feature · ${feature.title}`);
      conversation = ctx.store.updateConversation(conversation.id, {
        kind: "brainstorm",
        featureId: feature.id,
        title: `Feature · ${feature.title}`,
      })!;
      ctx.store.linkFeatureToConversation(conversation.id, feature.id);
      const active = activeProviders(ctx);
      const llm = findProvider(ctx.catalog.llm, active.llm);
      const origin = feature.originConversationId
        ? ctx.store.getConversation(feature.originConversationId)
        : null;
      const originMessages = origin ? ctx.store.listConversationMessages(30, origin.id) : [];
      let understanding = feature.details || feature.summary || "Ainda não há detalhes registrados.";
      if (llm?.descriptor.available) {
        try {
          const generated = await llm.complete({
            system: [
              "Você é o PM do Fred abrindo a conversa de uma feature que nasceu em um brainstorm.",
              "Responda em português do Brasil, em texto direto, sem Markdown e sem comandos.",
              "Organize o entendimento completo da feature: problema, usuários, fluxo, regras, riscos, pontos em aberto.",
              "Esta é uma conversa exploratória: não consolide a feature, não diga que está aprovada e não feche o assunto.",
              "Traga ideias, melhorias, críticas, recomendações, pesquisas e sugestões de próximos passos.",
              "Não invente decisão que não esteja no material; marque dúvidas como dúvidas.",
              "Termine com uma pergunta de alto valor, se necessário.",
            ].join("\n"),
            messages: [
              {
                role: "user",
                content: [
                  `Feature: ${feature.title}`,
                  `Resumo: ${feature.summary}`,
                  `Detalhes: ${feature.details}`,
                  origin ? `Conversa de origem:
${originMessages.map((message) => `${message.role === "user" ? "PO" : "Fred"}: ${message.content}`).join("\n").slice(0, 12_000)}` : "",
                ].join("\n\n"),
              },
            ],
          });
          if (generated.trim()) understanding = generated.trim();
        } catch {
          // mantém o entendimento registrado
        }
      }
      ctx.store.addConversationMessage({
        conversationId: conversation.id,
        role: "assistant",
        agentRole: "pm",
        content: understanding,
        mode: "text",
        intent: "feature.brainstorm",
      });
      ctx.store.addEvent("brainstorm", `Conversa da feature: ${feature.title}`, "Entendimento inicial preparado.");
      broadcastLive(["conversations", "features"], { conversationId: conversation.id });
      const originFeatures = feature.originConversationId
        ? ctx.store.listFeaturesByOrigin(feature.originConversationId)
        : [feature];
      return json({ conversation, features: originFeatures, reused: false }, 201, headers);
    }

    if (conversationFeaturesMatch && method === "POST") {
      const conversation = ctx.store.getConversation(
        Number.parseInt(conversationFeaturesMatch[1]!, 10),
      );
      if (!conversation) return json({ code: "NOT_FOUND", error: "Conversa não encontrada." }, 404, headers);
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const title = typeof body.title === "string" ? body.title.trim() : conversation.title;
      if (!title) return json({ code: "INVALID_FEATURE", error: "Informe o título da feature." }, 400, headers);
      const feature = ctx.store.createDraftFeature({
        title: title.slice(0, 160),
        summary: typeof body.summary === "string" ? body.summary.slice(0, 4_000) : "",
        repo: typeof body.repo === "string" ? body.repo.slice(0, 200) : "",
        flag: typeof body.flag === "string" ? body.flag.slice(0, 120) : "",
      });
      ctx.store.linkFeatureToConversation(conversation.id, feature.id);
      if (!conversation.featureId) {
        ctx.store.updateConversation(conversation.id, { featureId: feature.id });
      }
      ctx.store.addEvent("brainstorm", `Feature draft vinculada: ${feature.title}`, conversation.title);
      broadcastLive(["conversations", "kanban", "features"], { conversationId: conversation.id });
      return json(
        {
          feature,
          features: ctx.store.listFeaturesForConversation(conversation.id),
        },
        201,
        headers,
      );
    }

    const briefMatch = pathname.match(/^\/api\/conversations\/(\d+)\/brief$/);
    if (briefMatch && method === "GET") {
      const conversationId = Number.parseInt(briefMatch[1]!, 10);
      const conversation = ctx.store.getConversation(conversationId);
      if (!conversation) return json({ code: "NOT_FOUND", error: "Conversa não encontrada." }, 404, headers);
      const state = effectiveBrief(ctx, conversationId);
      return json(
        {
          brief: state.brief,
          features: ctx.store.listFeaturesForConversation(conversationId),
          version: state.version,
          updatedAt: state.updatedAt,
        },
        200,
        headers,
      );
    }

    if (briefMatch && method === "PUT") {
      const conversationId = Number.parseInt(briefMatch[1]!, 10);
      const conversation = ctx.store.getConversation(conversationId);
      if (!conversation) return json({ code: "NOT_FOUND", error: "Conversa não encontrada." }, 404, headers);
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const sections = normalizeBrief(body.sections);
      ctx.store.saveProductBriefManual(conversationId, JSON.stringify(sections));
      ctx.store.addEvent("brainstorm", "Documento de produto editado", conversation.title);
      broadcastLive(["conversations"], { conversationId });
      return json({ brief: effectiveBrief(ctx, conversationId).brief }, 200, headers);
    }

    const briefRefreshMatch = pathname.match(/^\/api\/conversations\/(\d+)\/brief\/refresh$/);
    if (briefRefreshMatch && method === "POST") {
      const conversationId = Number.parseInt(briefRefreshMatch[1]!, 10);
      const conversation = ctx.store.getConversation(conversationId);
      if (!conversation) return json({ code: "NOT_FOUND", error: "Conversa não encontrada." }, 404, headers);
      const active = activeProviders(ctx);
      const llm = findProvider(ctx.catalog.llm, active.llm);
      const current = effectiveBrief(ctx, conversationId);
      const messages = ctx.store.listConversationMessages(80, conversationId);
      const lastUser = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";
      const lastAssistant = [...messages].reverse().find((message) => message.role === "assistant")?.content ?? "";
      const brief = await generateProductBrief({
        llm: llm?.descriptor.available ? llm : null,
        title: conversation.title,
        history: messages.map((message) => ({
          role: message.role === "user" ? "user" : "assistant",
          content: message.content,
        })),
        text: lastUser,
        reply: lastAssistant,
        features: ctx.store.listFeaturesForConversation(conversationId).map((feature) => ({
          title: feature.title,
          summary: feature.summary,
        })),
        previous: current.brief,
      });
      ctx.store.saveProductBriefAuto(conversationId, JSON.stringify(brief));
      ctx.store.addEvent("brainstorm", "Documento de produto atualizado", conversation.title);
      broadcastLive(["conversations"], { conversationId });
      return json({ brief: effectiveBrief(ctx, conversationId).brief }, 200, headers);
    }

    const conversationDiffMatch = pathname.match(/^\/api\/conversations\/(\d+)\/diff$/);
    if (conversationDiffMatch && method === "GET") {
      const conversation = ctx.store.getConversation(Number.parseInt(conversationDiffMatch[1]!, 10));
      if (!conversation) return json({ code: "NOT_FOUND", error: "Conversa não encontrada." }, 404, headers);
      const jobs = ctx.store.listAgentJobs(conversation.id);
      const repos = jobs.flatMap((job) => {
        if (!job.worktreePath) return [];
        const snapshot = loadDiff(job.worktreePath, job.branch || "worktree");
        return snapshot.repos.map((repo) => ({ ...repo, repo: `${job.title} · ${repo.repo}` }));
      });
      const features = ctx.store.listFeaturesForConversation(conversation.id);
      const tasks = ctx.store.listTasksByConversation(conversation.id);
      return json(
        {
          source: repos.length ? "git" : "empty",
          branch: conversation.title,
          updatedAt: new Date().toISOString(),
          repos,
          features,
          tasks,
          jobs: jobs.map((job) => ({ id: job.id, title: job.title, status: job.status, prUrl: job.prUrl, worktreePath: job.worktreePath })),
          warnings: jobs.filter((job) => job.prUrl).map((job) => `PR aberto: ${job.prUrl}`),
        },
        200,
        headers,
      );
    }

    const conversationMatch = pathname.match(/^\/api\/conversations\/(\d+)$/);
    if (conversationMatch && method === "DELETE") {
      const conversation = ctx.store.getConversation(Number.parseInt(conversationMatch[1]!, 10));
      if (!conversation) return json({ code: "NOT_FOUND", error: "Conversa não encontrada." }, 404, headers);
      const jobs = ctx.store.listAgentJobs(conversation.id);
      const warnings = jobs
        .map((job) => (job.prUrl ? `PR existente não foi fechado: ${job.prUrl}` : ""))
        .filter(Boolean);
      const worktrees: string[] = [];
      for (const job of jobs) {
        const note = removeJobWorktrees(job);
        if (note) worktrees.push(note);
      }
      const tasks = ctx.store.listTasksByConversation(conversation.id);
      for (const task of tasks) ctx.store.deleteTask(task.id);
      const features = [
        ...ctx.store.listFeaturesForConversation(conversation.id),
        ...(conversation.featureId
          ? [ctx.store.getFeature(conversation.featureId)].filter((feature): feature is NonNullable<typeof feature> => Boolean(feature))
          : []),
      ];
      const deletedFeatures: string[] = [];
      for (const feature of new Map(features.map((item) => [item.id, item])).values()) {
        if (feature.status === "draft" && ctx.store.deleteDraftFeature(feature.id)) {
          deletedFeatures.push(feature.title);
        }
      }
      ctx.store.deleteConversation(conversation.id);
      ctx.store.addEvent("conversation", "Conversa excluída", `${conversation.title} · ${tasks.length} tarefa(s), ${deletedFeatures.length} feature(s) draft.`);
      broadcastLive(["conversations", "kanban", "features"]);
      return json(
        {
          removed: true,
          tasks: tasks.length,
          features: deletedFeatures,
          warnings: [...warnings, ...worktrees],
          conversations: ctx.store.listConversations(conversation.workspaceId),
        },
        200,
        headers,
      );
    }

    if (conversationMatch && method === "GET") {
      const conversation = ctx.store.getConversation(Number.parseInt(conversationMatch[1]!, 10));
      if (!conversation) return json({ code: "NOT_FOUND", error: "Conversa não encontrada." }, 404, headers);
      return json(
        {
          conversation,
          messages: ctx.store.listConversationMessages(80, conversation.id),
          jobs: ctx.agentJobs?.list(conversation.id) ?? [],
        },
        200,
        headers,
      );
    }

    if (conversationMatch && method === "PATCH") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const conversation = ctx.store.updateConversation(
        Number.parseInt(conversationMatch[1]!, 10),
        {
          title: typeof body.title === "string" ? body.title.trim().slice(0, 120) : undefined,
          status:
            body.status === "idle" || body.status === "working" || body.status === "resolved"
              ? body.status
              : undefined,
          agentRole:
            typeof body.agentRole === "string" && AGENT_ROLES.some((role) => role.id === body.agentRole)
              ? body.agentRole
              : undefined,
          kind:
            body.kind === "brainstorm" || body.kind === "task" ? body.kind : undefined,
        },
      );
      if (!conversation) return json({ code: "NOT_FOUND", error: "Conversa não encontrada." }, 404, headers);
      broadcastLive(["conversations"], {
        workspaceId: conversation.workspaceId,
        conversationId: conversation.id,
      });
      return json({ conversation }, 200, headers);
    }

    const conversationStatusMatch = pathname.match(/^\/api\/conversations\/(\d+)\/status$/);
    if (conversationStatusMatch && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const status = body.status === "working" ? "working" : "idle";
      const conversation = ctx.store.updateConversation(
        Number.parseInt(conversationStatusMatch[1]!, 10),
        { status },
      );
      if (!conversation) return json({ code: "NOT_FOUND", error: "Conversa não encontrada." }, 404, headers);
      broadcastLive(["conversations"], {
        workspaceId: conversation.workspaceId,
        conversationId: conversation.id,
      });
      return json({ conversation }, 200, headers);
    }

    const conversationResolveMatch = pathname.match(/^\/api\/conversations\/(\d+)\/resolve$/);
    if (conversationResolveMatch && method === "POST") {
      const id = Number.parseInt(conversationResolveMatch[1]!, 10);
      const conversation = ctx.store.getConversation(id);
      if (!conversation) return json({ code: "NOT_FOUND", error: "Conversa não encontrada." }, 404, headers);
      ctx.store.deleteConversation(id);
      const next = ctx.store.latestConversation(conversation.workspaceId);
      ctx.store.addEvent("conversation", "Conversa resolvida", conversation.title);
      broadcastLive(["conversations"], {
        workspaceId: conversation.workspaceId,
        conversationId: id,
      });
      return json(
        {
          removed: true,
          conversation: next,
          conversations: ctx.store.listConversations(conversation.workspaceId),
        },
        200,
        headers,
      );
    }

    if (pathname === "/api/conversation" && method === "GET") {
      return json({ messages: ctx.store.listConversationMessages() }, 200, headers);
    }

    if (pathname === "/api/conversation" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const user = typeof body.user === "string" ? body.user.trim().slice(0, 4_000) : "";
      const assistant = typeof body.assistant === "string" ? body.assistant.trim().slice(0, 8_000) : "";
      const mode = body.mode === "voice" ? "voice" : "text";
      const intent = typeof body.intent === "string" ? body.intent.slice(0, 120) : "";
      if (!user || !assistant) {
        return json({ code: "EMPTY", error: "Mensagem vazia." }, 400, headers);
      }
      const workspace = ctx.workspaces.active();
      if (!workspace) return json({ code: "NO_WORKSPACE", error: "Selecione um workspace." }, 409, headers);
      const requestedId = typeof body.conversationId === "number" ? body.conversationId : 0;
      let conversation = requestedId ? ctx.store.getConversation(requestedId) : null;
      if (conversation && conversation.workspaceId !== workspace.id) conversation = null;
      if (!conversation) conversation = ctx.store.latestConversation(workspace.id);
      if (!conversation) conversation = ctx.store.createConversation(workspace.id);
      const before = ctx.store.listConversationMessages(1, conversation.id).length;
      const kind = before === 0 ? detectConversationKind(user) : conversation.kind;
      const requestedRole = typeof body.agentRole === "string" && AGENT_ROLES.some((role) => role.id === body.agentRole)
        ? body.agentRole
        : "";
      const agentRole = kind === "brainstorm" ? "pm" : requestedRole || detectAgentRole(user, conversation.agentRole);
      ctx.store.addConversationMessage({
        conversationId: conversation.id,
        role: "user",
        content: user,
        mode,
        intent,
      });
      ctx.store.addConversationMessage({
        conversationId: conversation.id,
        role: "assistant",
        agentRole,
        content: assistant,
        mode,
        intent,
      });
      const consolidation = consolidateUtterance(user);
      if (consolidation.changed) {
        ctx.store.addConversationMessage({
          conversationId: conversation.id,
          role: "decision",
          agentRole,
          content: `Decisão consolidada: ${consolidation.final}`,
          mode,
          intent: "consolidacao",
        });
        ctx.store.addEvent(
          "conversation",
          "Fala consolidada",
          `${consolidation.original.slice(0, 120)} -> ${consolidation.final}`,
        );
      }
      if (before === 0 || conversation.title === "Nova conversa") {
        const title = conversationTitleFromText(user);
        ctx.store.updateConversation(conversation.id, { title });
      }
      conversation = ctx.store.updateConversation(conversation.id, { agentRole, kind })!;
      if (conversation.kind === "brainstorm" && !conversation.prUrl) {
        try {
          ctx.brainstorm.updateDraft(
            conversation,
            ctx.store.listConversationMessages(80, conversation.id),
          );
        } catch {
          // o rascunho é melhor esforço; a conversa continua
        }
      }
      if (
        conversation.openhandsConversationId &&
        intent !== "openhands.delegated" &&
        shouldMirrorToOpenHands({ role: "user", content: user, intent })
      ) {
        void ctx.openhands
          .sendMessage(
            conversation.openhandsConversationId,
            `Contexto da conversa Fred (${conversation.title}) — PO: ${user}`,
            false,
          )
          .catch(() => undefined);
        if (shouldMirrorToOpenHands({ role: "assistant", content: assistant, intent })) {
          void ctx.openhands
            .sendMessage(
              conversation.openhandsConversationId,
              `Resposta do PM Fred: ${assistant}`,
              false,
            )
            .catch(() => undefined);
        }
      } else if (
        !conversation.openhandsConversationId &&
        intent !== "openhands.delegated" &&
        ctx.store.listAgentJobs(conversation.id).length === 0
      ) {
        const active = ctx.workspaces.active();
        if (active && ctx.openhands.enabled) {
          const workspacePath = ctx.workspaces.activeRoot();
          const projectHistory = ctx.store
            .listConversationMessages(30, conversation.id)
            .filter((message) => shouldMirrorToOpenHands(message))
            .map((message) => ({ role: message.role, content: message.content }));
          const brief = openHandsContextBrief(
            conversation.title,
            workspacePath,
            active.branch,
            projectHistory,
          );
          void ctx.openhandsBridge
            .link(conversation.id, brief, workspacePath)
            .catch(() => undefined);
        }
      }
      const normalizedUser = user.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (/(conversa|assunto|tudo)\s+(resolvid|concluid|finalizad)|pode encerrar (a )?conversa/.test(normalizedUser)) {
        ctx.store.deleteConversation(conversation.id);
        ctx.store.addEvent("conversation", "Conversa resolvida automaticamente", conversation.title);
        broadcastLive(["conversations"], {
          workspaceId: workspace.id,
          conversationId: conversation.id,
        });
        return json(
          {
            resolved: true,
            conversation: null,
            messages: [],
            conversations: ctx.store.listConversations(workspace.id),
          },
          200,
          headers,
        );
      }
      broadcastLive(["conversations", "conversation"], {
        workspaceId: workspace.id,
        conversationId: conversation.id,
      });
      return json(
        {
          conversation,
          messages: ctx.store.listConversationMessages(80, conversation.id),
          conversations: ctx.store.listConversations(workspace.id),
          consolidation: consolidation.changed ? consolidation : null,
        },
        201,
        headers,
      );
    }

    if (pathname === "/api/brainstorms" && method === "GET") {
      const requested = Number.parseInt(url.searchParams.get("workspaceId") ?? "", 10);
      const workspaceId = Number.isInteger(requested)
        ? requested
        : ctx.workspaces.active()?.id;
      const sessions = ctx.store
        .listBrainstormSessions(workspaceId)
        .map((session) => ({
          ...session,
          noteCount: ctx.store.listBrainstormNotes(session.id).length,
          lastNote: ctx.store.listBrainstormNotes(session.id).at(-1)?.content ?? "",
        }));
      return json({ sessions }, 200, headers);
    }

    if (pathname === "/api/brainstorms" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const active = ctx.workspaces.active();
      const workspaceId =
        typeof body.workspaceId === "number" ? body.workspaceId : active?.id ?? 0;
      const workspace = workspaceId ? ctx.workspaces.list().find((item) => item.id === workspaceId) : active;
      if (!workspace) return json({ code: "NO_WORKSPACE", error: "Workspace não encontrado." }, 400, headers);
      const session = ctx.store.createBrainstormSession({
        title:
          typeof body.title === "string" && body.title.trim()
            ? body.title.trim().slice(0, 120)
            : `Brainstorm ${workspace.name}`,
        workspaceId: workspace.id,
        workspaceName: workspace.name,
      });
      ctx.store.addEvent("brainstorm", `Brainstorm iniciado: ${session.title}`, workspace.name);
      broadcastLive(["brainstorm"], { workspaceId: workspace.id, sessionId: session.id });
      return json({ session, sessions: ctx.store.listBrainstormSessions() }, 201, headers);
    }

    const brainstormNotesMatch = pathname.match(/^\/api\/brainstorms\/(\d+)\/notes$/);
    if (brainstormNotesMatch && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const sessionId = Number.parseInt(brainstormNotesMatch[1]!, 10);
      const session = ctx.store.getBrainstormSession(sessionId);
      if (!session) return json({ code: "NOT_FOUND", error: "Brainstorm não encontrado." }, 404, headers);
      const content = typeof body.content === "string" ? body.content.trim() : "";
      if (!content) return json({ code: "EMPTY", error: "Anotação vazia." }, 400, headers);
      ctx.store.addBrainstormNote(sessionId, content.slice(0, 5_000));
      ctx.store.addEvent("brainstorm", `Anotação em ${session.title}`, content.slice(0, 180));
      broadcastLive(["brainstorm"], { workspaceId: session.workspaceId, sessionId });
      return json(brainstormSummary(ctx, sessionId), 200, headers);
    }

    const brainstormCloseMatch = pathname.match(/^\/api\/brainstorms\/(\d+)\/close$/);
    if (brainstormCloseMatch && method === "POST") {
      const sessionId = Number.parseInt(brainstormCloseMatch[1]!, 10);
      const session = ctx.store.closeBrainstormSession(sessionId);
      if (!session) return json({ code: "NOT_FOUND", error: "Brainstorm não encontrado." }, 404, headers);
      broadcastLive(["brainstorm"], { workspaceId: session.workspaceId, sessionId });
      return json({ session, sessions: ctx.store.listBrainstormSessions() }, 200, headers);
    }

    const brainstormMatch = pathname.match(/^\/api\/brainstorms\/(\d+)$/);
    if (brainstormMatch && method === "GET") {
      const detail = brainstormSummary(ctx, Number.parseInt(brainstormMatch[1]!, 10));
      if (!detail) return json({ code: "NOT_FOUND", error: "Brainstorm não encontrado." }, 404, headers);
      return json({ session: detail }, 200, headers);
    }

    if (pathname === "/api/openhands/configure" && method === "POST") {
      const result = await ctx.openhands.configureLlm(activeProviders(ctx).llm);
      return json(result, result.ok ? 200 : 502, headers);
    }

    if (pathname === "/api/openhands/conversation" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
      if (!prompt) return json({ code: "EMPTY", error: "Descreva a tarefa." }, 400, headers);
      try {
        const conversation = await ctx.openhands.createConversation(
          prompt.slice(0, 8_000),
          activeProviders(ctx).llm,
        );
        return json({ conversation }, 201, headers);
      } catch (error) {
        if (error instanceof OpenHandsError) {
          return json({ code: error.code, error: error.message }, error.status, headers);
        }
        return json({ code: "OPENHANDS_FAILED", error: (error as Error).message }, 502, headers);
      }
    }

    if (pathname === "/api/laya/test" && method === "POST") {
      const health = await ctx.laya.health();
      return json(health, health.ok ? 200 : 502, headers);
    }

    if (pathname === "/api/llm-schedule/prices" && method === "GET") {
      const research = await researchPrices();
      return json(
        llmScheduleState(ctx, research.prices, research.source, research.note, research.fetchedAt),
        200,
        headers,
      );
    }

    if (pathname === "/api/llm-schedule" && method === "GET") {
      return json(llmScheduleState(ctx), 200, headers);
    }

    if (pathname === "/api/llm-schedule/suggest" && (method === "GET" || method === "POST")) {
      const research = await researchPrices();
      return json(
        llmScheduleState(ctx, research.prices, research.source, research.note, research.fetchedAt),
        200,
        headers,
      );
    }

    if (pathname === "/api/llm-schedule" && method === "PUT") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const raw = typeof body.json === "string" ? body.json : JSON.stringify(body.schedule ?? body);
      const schedule = parseSchedule(raw);
      if (!schedule) {
        return json(
          { code: "INVALID_SCHEDULE", error: "Programação inválida: use version 1, rules e defaultProvider." },
          400,
          headers,
        );
      }
      const toSave = JSON.stringify({ ...schedule, updatedAt: new Date().toISOString() });
      try {
        ctx.settings.save({ LLM_SCHEDULE_JSON: toSave });
      } catch (error) {
        return json({ code: "INVALID_SCHEDULE", error: (error as Error).message }, 400, headers);
      }
      applyConfiguration(ctx);
      broadcastLive(["config", "state"]);
      ctx.store.addEvent("config", "Programação de LLMs atualizada", `${schedule.rules.length} faixa(s).`);
      return json(llmScheduleState(ctx), 200, headers);
    }

    if (pathname === "/api/llm-schedule" && method === "DELETE") {
      ctx.settings.save({ LLM_SCHEDULE_JSON: "" });
      applyConfiguration(ctx);
      broadcastLive(["config", "state"]);
      ctx.store.addEvent("config", "Programação de LLMs desativada", "O LLM ativo volta a valer em qualquer horário.");
      return json(llmScheduleState(ctx), 200, headers);
    }

    if (pathname === "/api/config" && method === "GET") {
      return json(thetaView(ctx), 200, headers);
    }

    if (pathname === "/api/config" && method === "PUT") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const values =
        body.values && typeof body.values === "object" && !Array.isArray(body.values)
          ? (body.values as Record<string, unknown>)
          : {};
      let changed: string[];
      try {
        changed = ctx.settings.save(values);
      } catch (error) {
        return json({ code: "INVALID_CONFIG", error: (error as Error).message }, 400, headers);
      }
      if (typeof values.FRED_OPENHANDS_URL === "string" && values.FRED_OPENHANDS_URL.trim()) {
        ctx.store.setSetting("provider.runtime", "openhands");
      }
      applyConfiguration(ctx);
      broadcastLive(["config", "state"]);
      return json(
        {
          ...thetaView(ctx),
          changed,
          active: activeProviders(ctx),
          catalog: catalogForClient(ctx.catalog),
        },
        200,
        headers,
      );
    }

    if (pathname === "/api/teintinu/test" && method === "POST") {
      const target = ctx.config.teintinu.url.replace(/\/$/, "");
      if (!target) return json({ ok: false, detail: "URL do teintinu-net não configurada." }, 400, headers);
      try {
        const health = await fetch(`${target}/health`, { signal: AbortSignal.timeout(8_000) });
        let auth = "sem token";
        if (ctx.config.teintinu.token) {
          const projects = await fetch(`${target}/api/projects`, {
            headers: { authorization: `Bearer ${ctx.config.teintinu.token}`, accept: "application/json" },
            signal: AbortSignal.timeout(8_000),
          });
          auth = projects.ok ? "token aceito" : `token recusado (HTTP ${projects.status})`;
        }
        return json(
          {
            ok: health.ok,
            detail: `Health ${health.status}; ${auth}.`,
          },
          200,
          headers,
        );
      } catch (error) {
        return json({ ok: false, detail: (error as Error).message }, 502, headers);
      }
    }

    if (pathname === "/api/attachments" && method === "GET") {
      return json({ attachments: ctx.attachments.list(url.searchParams.get("phase") ?? undefined) }, 200, headers);
    }

    if (pathname === "/api/attachments" && method === "POST") {
      try {
        const form = await request.formData();
        const file = form.get("file");
        if (!(file instanceof File)) {
          return json({ code: "NO_FILE", error: "Envie um campo file." }, 400, headers);
        }
        const phase = String(form.get("phase") ?? "brainstorm");
        const attachment = await ctx.attachments.save(file, phase);
        return json({ attachment, attachments: ctx.attachments.list() }, 201, headers);
      } catch (error) {
        return json({ code: "UPLOAD_FAILED", error: (error as Error).message }, 400, headers);
      }
    }

    const attachmentContentMatch = pathname.match(/^\/api\/attachments\/(\d+)\/content$/);
    if (attachmentContentMatch && method === "GET") {
      const id = Number.parseInt(attachmentContentMatch[1]!, 10);
      const content = ctx.attachments.content(id);
      if (!content) return json({ code: "NOT_FOUND", error: "Anexo não encontrado." }, 404, headers);
      const safe = content.record.name.replace(/["\\\r\n]/g, "_");
      const inline = /^(image|video)\//i.test(content.record.mime);
      return new Response(content.file, {
        headers: {
          ...securityHeaders(ctx.config),
          "content-type": content.record.mime || "application/octet-stream",
          "content-disposition": `${inline ? "inline" : "attachment"}; filename="${safe}"`,
          "cache-control": "private, max-age=300",
        },
      });
    }

    const attachmentMatch = pathname.match(/^\/api\/attachments\/(\d+)$/);
    if (attachmentMatch && method === "DELETE") {
      const id = Number.parseInt(attachmentMatch[1]!, 10);
      const removed = ctx.attachments.remove(id);
      return json({ removed }, removed ? 200 : 404, headers);
    }

    if (pathname === "/api/prototypes" && method === "GET") {
      return json({ prototypes: ctx.prototypes.list() }, 200, headers);
    }

    if (pathname === "/api/prototypes/generate" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const prompt = typeof body.prompt === "string" ? body.prompt.slice(0, 4_000).trim() : "";
      const attachmentIds = Array.isArray(body.attachmentIds)
        ? body.attachmentIds
            .map((id) => (typeof id === "number" ? id : Number.parseInt(String(id), 10)))
            .filter((id) => Number.isInteger(id) && id > 0)
        : [];
      if (!prompt && attachmentIds.length === 0) {
        return json(
          { code: "EMPTY_BRIEFING", error: "Descreva o protótipo ou envie ao menos um anexo." },
          400,
          headers,
        );
      }
      const context = ctx.attachments.buildContext(attachmentIds);
      const active = activeProviders(ctx);
      let llm = findProvider(ctx.catalog.llm, active.llm);
      if (context.images.length > 0 && !llm?.descriptor.vision) {
        llm =
          ctx.catalog.llm.find(
            (candidate) => candidate.descriptor.available && candidate.descriptor.vision,
          ) ?? llm;
      }
      const title =
        prompt.replace(/\s+/g, " ").slice(0, 70) ||
        `Protótipo com ${attachmentIds.length} anexo(s)`;
      let html: string | null = null;
      let source = "local";
      let note = "";
      if (llm?.descriptor.available) {
        try {
          const raw = await llm.complete({
            system:
              "Você é um designer de produto sênior. Gere um protótipo HTML autocontido, responsivo, em português do Brasil, com tema escuro e acento verde. Sem recursos externos, sem imagens remotas, sem fetch, sem localStorage. Use dados fictícios. Devolva somente o documento HTML completo, começando em <!doctype html>.",
            messages: [
              {
                role: "user",
                content: buildPrototypePrompt(
                  context,
                  prompt || "Criar um protótipo a partir dos anexos.",
                  context.videos.map((video) => video.name),
                ),
              },
            ],
            images: context.images,
          });
          html = extractHtml(raw);
          if (html) {
            source = "llm";
            note = `Protótipo gerado com ${llm.descriptor.label}.`;
          } else {
            note = `O provedor ${llm.descriptor.label} não devolveu HTML válido; usei o protótipo local.`;
          }
        } catch (error) {
          note = `Falha no provedor ${llm.descriptor.label}: ${(error as Error).message}. Usei o protótipo local.`;
        }
      } else {
        note = "Nenhum LLM disponível; usei o protótipo local a partir do briefing.";
      }
      if (!html) {
        html = localPrototypeHtml({ prompt, context, title, source: "local" });
        source = "local";
      }
      const prototype = ctx.prototypes.save({
        title,
        prompt,
        source,
        attachmentIds,
        html,
      });
      return json({ prototype, note }, 201, headers);
    }

    const prototypeContentMatch = pathname.match(/^\/api\/prototypes\/(\d+)\/content$/);
    if (prototypeContentMatch && method === "GET") {
      const id = Number.parseInt(prototypeContentMatch[1]!, 10);
      const content = ctx.prototypes.content(id);
      if (!content) return json({ code: "NOT_FOUND", error: "Protótipo não encontrado." }, 404, headers);
      return new Response(content.html, {
        headers: {
          ...securityHeaders(ctx.config),
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "content-security-policy":
            "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
        },
      });
    }

    const prototypeMatch = pathname.match(/^\/api\/prototypes\/(\d+)$/);
    if (prototypeMatch && method === "DELETE") {
      const id = Number.parseInt(prototypeMatch[1]!, 10);
      const removed = ctx.prototypes.remove(id);
      return json({ removed }, removed ? 200 : 404, headers);
    }

    if (pathname === "/api/voice/config" && method === "GET") {
      const active = activeProviders(ctx);
      return json(voiceRuntimeConfig(ctx.config, active.llm), 200, headers);
    }

    if (pathname === "/api/voice/stt" && method === "POST") {
      try {
        const form = await request.formData();
        const audio = form.get("audio");
        if (!(audio instanceof File) && !(audio instanceof Blob)) {
          return json({ code: "NO_AUDIO", error: "Envie o áudio no campo audio." }, 400, headers);
        }
        if (audio.size > 20 * 1024 * 1024) {
          return json({ code: "TOO_LARGE", error: "Áudio acima de 20 MB." }, 413, headers);
        }
        const provider = String(form.get("provider") ?? "").trim() || ctx.config.sttProvider;
        let payload = audio as Blob;
        const isWav =
          (audio.type || "").includes("wav") ||
          (typeof File !== "undefined" && audio instanceof File && audio.name.endsWith(".wav"));
        if (isWav) {
          const raw = Buffer.from(await audio.arrayBuffer());
          const trimmed = trimWavSilence(raw);
          if (trimmed !== raw) payload = new File([trimmed], "fala.wav", { type: "audio/wav" });
        }
        const transcription = await transcribe(ctx.config, provider, payload, "pt");
        return json(transcription, 200, headers);
      } catch (error) {
        if (error instanceof VoiceProviderError) {
          return json({ code: error.code, error: error.message }, error.status, headers);
        }
        return json({ code: "STT_FAILED", error: (error as Error).message }, 502, headers);
      }
    }

    if (pathname === "/api/voice/tts" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const text = typeof body.text === "string" ? body.text : "";
      const provider = typeof body.provider === "string" ? body.provider : "";
      try {
        const speech = await synthesize(ctx.config, provider || ctx.config.ttsProvider, text);
        return new Response(speech.audio, {
          headers: {
            ...securityHeaders(ctx.config),
            "content-type": speech.mime,
            "cache-control": "no-store",
            "x-fred-tts-provider": speech.provider,
          },
        });
      } catch (error) {
        if (error instanceof VoiceProviderError) {
          return json({ code: error.code, error: error.message }, error.status, headers);
        }
        return json({ code: "TTS_FAILED", error: (error as Error).message }, 502, headers);
      }
    }

    if (pathname === "/api/providers" && method === "GET") {
      return json({ active: activeProviders(ctx), catalog: catalogForClient(ctx.catalog) }, 200, headers);
    }

    if (pathname === "/api/providers" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const capability = body.capability as Capability;
      const id = typeof body.id === "string" ? body.id : "";
      const list = (ctx.catalog as unknown as Record<string, Array<{ descriptor: { id: string } }>>)[capability];
      if (!list || !list.some((provider) => provider.descriptor.id === id)) {
        return json({ code: "UNKNOWN_PROVIDER", error: "Provedor inválido para a capacidade." }, 400, headers);
      }
      ctx.store.setSetting(`provider.${capability}`, id);
      ctx.store.addEvent("provider", `Provedor de ${capability} alterado`, `Agora: ${id}.`);
      broadcastLive(["config", "state"]);
      return json({ active: activeProviders(ctx), catalog: catalogForClient(ctx.catalog) }, 200, headers);
    }

    if (pathname === "/api/integrations/test" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const capability = body.capability as Capability;
      const id = typeof body.id === "string" ? body.id : "";
      const outcome = await testIntegration(ctx, capability, id);
      return json(outcome, outcome.ok ? 200 : 502, headers);
    }

    if (pathname === "/api/diff" && method === "GET") {
      return json(loadDiff(ctx.workspaces.activeRoot()), 200, headers);
    }

    if (pathname === "/api/metrics" && method === "GET") {
      return json({ metrics: listMetrics() }, 200, headers);
    }

    if (pathname === "/api/command" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const text = typeof body.text === "string" ? body.text.slice(0, 2_000) : "";
      if (!text.trim()) return json({ code: "EMPTY", error: "Comando vazio." }, 400, headers);
      const attachmentIds = Array.isArray(body.attachmentIds)
        ? body.attachmentIds
            .map((id) => (typeof id === "number" ? id : Number.parseInt(String(id), 10)))
            .filter((id) => Number.isInteger(id) && id > 0)
        : [];
      const attachmentContext = ctx.attachments.buildContext(attachmentIds);
      const conversationId = typeof body.conversationId === "number" ? body.conversationId : 0;
      const conversation = conversationId ? ctx.store.getConversation(conversationId) : null;
      const history = conversation ? ctx.store.listConversationMessages(30, conversation.id) : [];
      const active = activeProviders(ctx);
      let llm = findProvider(ctx.catalog.llm, active.llm);
      if (attachmentContext.images.length > 0 && !llm?.descriptor.vision) {
        llm =
          ctx.catalog.llm.find(
            (candidate) => candidate.descriptor.available && candidate.descriptor.vision,
          ) ?? llm;
      }
      const activeWorkspace = ctx.workspaces.active();
      const workspaceRoot = ctx.workspaces.activeRoot();
      let workspaceContext = needsWorkspaceContext(text, conversation?.kind)
        ? buildWorkspaceContext(workspaceRoot, history.map((message) => ({ role: message.role, content: message.content })))
        : undefined;
      const pullSummary: PullRequestSummary | null = activeWorkspace && ctx.githubPulls
        ? await ctx.githubPulls.summary(activeWorkspace.rootUrl, activeWorkspace.branch)
        : null;
      if (pullSummary) {
        const pullText = ctx.githubPulls.formatForPrompt(pullSummary);
        workspaceContext = workspaceContext ? `${workspaceContext}\n\n${pullText}` : pullText;
      }
      const rawAnnotations = Array.isArray(body.annotations) ? body.annotations.slice(0, 30) : [];
      const annotationRecords = rawAnnotations
        .map((raw) => {
          const item = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
          const messageId = typeof item.messageId === "string" || typeof item.messageId === "number" ? String(item.messageId) : "";
          const selectedText = typeof item.selectedText === "string" ? item.selectedText.trim().slice(0, 2_000) : "";
          const comment = typeof item.comment === "string" ? item.comment.trim().slice(0, 3_000) : "";
          if (!messageId || !selectedText || !comment) return null;
          const original = history.find((message) => String(message.id) === messageId);
          return {
            messageId,
            messageRole: original?.role === "user" ? "PO" : original?.role === "assistant" ? "Fred" : "conversa",
            messageContent: original?.content ?? "",
            selectedText,
            comment,
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item));
      const commandDeps = {
        store: ctx.store,
        llm: llm?.descriptor.available ? llm : findProvider(ctx.catalog.llm, "offline"),
        workspaceRoot,
        workspace: activeWorkspace
          ? {
              name: activeWorkspace.name,
              branch: activeWorkspace.branch,
              rootUrl: activeWorkspace.rootUrl,
            }
          : undefined,
        attachments: attachmentContext,
        conversation: conversation ? { title: conversation.title, kind: conversation.kind } : undefined,
        history: history.map((message) => ({ role: message.role, content: message.content })),
        workspaceContext,
      };
      if (conversation?.kind === "brainstorm" && (history.length > 0 || !isCommandLike(text))) {
        const feature = conversation.featureId ? ctx.store.getFeature(conversation.featureId) : null;
        const reply = await brainstormChatReply(
          ctx,
          text,
          history.map((message) => ({ role: message.role, content: message.content })),
          attachmentContext.text,
          annotationRecords,
          feature,
        );
        const createdFeatures = await autoExtractFeatures(ctx, conversation, text, reply.reply, history, llm);
        await autoUpdateProductBrief(ctx, conversation, text, reply.reply, history, llm);
        if (createdFeatures.length > 0) {
          reply.reply += `\n\nSeparei na árvore: ${createdFeatures.join("; ")}.`;
          reply.speech = reply.reply;
        }
        ctx.store.addEvent("brainstorm", "Continuação do brainstorm", text.slice(0, 180));
        return json({ ...reply, featuresCreated: createdFeatures }, 200, headers);
      }

      const annotationOutcome = await handleAnnotation(ctx, text);
      if (annotationOutcome) return json(annotationOutcome, 200, headers);
      const openHandsMatch = text.match(
        /^(?:mande|envie|delegue|passe|implemente)\s+(?:para\s+|no\s+|ao\s+)?(?:o\s+)?openhands\s*[:\-]?\s*([\s\S]+)$/i,
      );
      if (openHandsMatch?.[1]?.trim()) {
        try {
          const conversation = await ctx.openhands.createConversation(
            openHandsMatch[1].trim(),
            activeProviders(ctx).llm,
          );
          return json(
            {
              intent: "openhands.task",
              reply: `Tarefa enviada ao OpenHands. Conversa ${conversation.id}: ${conversation.url}`,
              speech: "Tarefa enviada ao OpenHands.",
              actions: [{ type: "open_url", value: conversation.url }],
              source: "openhands",
            },
            200,
            headers,
          );
        } catch (error) {
          return json(
            {
              intent: "openhands.error",
              reply: `Não consegui criar a conversa no OpenHands: ${(error as Error).message}`,
              speech: "Falha ao enviar para o OpenHands.",
              actions: [],
              source: "openhands",
            },
            200,
            headers,
          );
        }
      }
      const workspaceOutcome = await handleWorkspaceCommand(ctx, text);
      let outcome: CommandResult;
      if (workspaceOutcome) {
        outcome = workspaceOutcome;
      } else {
        const known = /\b(diff|kanban|grafico|graficos|prototipo|prototipos|workspace|ajuste|ajustes|configurador|instalar|modo|priorizar|prioridade|promover|versao|ajuda|help)\b/.test(
          normalizeCommand(text),
        );
        const commandLike = isCommandLike(text);
        const earlyLabel =
          ctx.laya.enabled && commandLike && text.length <= 140 && !known
            ? await ctx.laya.classifyIntent(text)
            : null;
        if (earlyLabel && earlyLabel !== "chat" && LAYA_INTENTS[earlyLabel]) {
          const phrase = LAYA_INTENTS[earlyLabel]!;
          const routed =
            earlyLabel === "workspace"
              ? await handleWorkspaceCommand(ctx, phrase)
              : await handleCommand(phrase, commandDeps);
          outcome =
            !routed || routed.intent === "llm.fallback"
              ? await handleCommand(text, commandDeps)
              : { ...routed, intent: `laya.${routed.intent}`, source: "laya" };
        } else {
          outcome = await handleCommand(text, commandDeps);
          if (outcome.intent === "llm.fallback" && ctx.laya.enabled && commandLike) {
            const label = await ctx.laya.classifyIntent(text);
            const phrase = label ? LAYA_INTENTS[label] : undefined;
            if (label && label !== "chat" && phrase) {
              const retry =
                label === "workspace"
                  ? await handleWorkspaceCommand(ctx, phrase)
                  : await handleCommand(phrase, commandDeps);
              if (retry && retry.intent !== "llm.fallback") {
                outcome = { ...retry, intent: `laya.${retry.intent}`, source: "laya" };
              }
            }
          }
        }
      }
      if (conversation?.kind === "brainstorm" && (history.length > 0 || !isCommandLike(text))) {
        const createdFeatures = await autoExtractFeatures(ctx, conversation, text, outcome.reply, history, llm);
        await autoUpdateProductBrief(ctx, conversation, text, outcome.reply, history, llm);
        if (createdFeatures.length > 0) {
          outcome = {
            ...outcome,
            reply: `${outcome.reply}\n\nSeparei na árvore: ${createdFeatures.join("; ")}.`,
            speech: `${outcome.speech} Separei ${createdFeatures.length} feature(s) na árvore.`,
            featuresCreated: createdFeatures,
          };
        }
      }
      const linked = Boolean(conversation?.openhandsConversationId);
      const wantsDelegation =
        Boolean(conversation) &&
        conversation?.kind !== "brainstorm" &&
        ctx.openhands.enabled &&
        Boolean(activeWorkspace) &&
        shouldDelegateToOpenHands({
          text,
          kind: conversation?.kind,
          outcomeIntent: outcome.intent,
          linked,
        });
      const activePull = activeWorkspace
        ? pullSummary?.pullRequests.find((pull) => pull.headRef === activeWorkspace.branch)
        : undefined;
      if (wantsDelegation && activePull) {
        const dependencies = activePull.dependsOn.length
          ? `, que depende de ${activePull.dependsOn.map((number) => `#${number}`).join(", ")}`
          : "";
        outcome = {
          ...outcome,
          delegationError: "DEPENDS_ON_OPEN_PR",
          reply: `${outcome.reply}\n\nNão abri branch nem executei: a branch atual (${activePull.headRef}) é o PR #${activePull.number} (${activePull.draft ? "draft" : "aberto"}, base ${activePull.baseRef}${dependencies}). A execução depende desse PR; primeiro resolva a cadeia de PRs ou trabalhe em outra branch.`,
        };
      } else if (wantsDelegation) {
        const workspacePath = ctx.workspaces.activeRoot();
        const broad = /\b(refator|refactor|todo o fred|arquitetura|frontend|backend|divid|areas|módulos|modulos|implemente|prototip|documenta|spec|especifica|analis|diagnostic|duas frentes|frentes independentes|paralel)/.test(
          text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(),
        );
        const planned = await planAgentJobs({
          llm: llm?.descriptor.available ? llm : null,
          request: text,
          pmReply: outcome.reply,
          workspaceContext: workspaceContext ?? "",
          split: broad,
        });
        try {
          const started = await ctx.agentJobs.start({
            conversationId: conversation.id,
            workspaceId: activeWorkspace.id,
            workspacePath,
            baseBranch: activeWorkspace.branch || "main",
            workspaceContext: workspaceContext ?? "",
            pmReply: outcome.reply,
            jobs: planned,
          });
          if (started.length === 0) {
            throw new Error("Nenhum worktree pôde ser criado.");
          }
          const names = started.map((job) => job.title).join("; ");
          outcome = {
            ...outcome,
            intent: "openhands.delegated",
            source: "openhands",
            delegated: true,
            reply: `${outcome.reply}\n\nAbri ${started.length} execução(ões) em paralelo: ${names}. Cada uma trabalha em um worktree isolado e o resultado volta nesta conversa.`,
            speech: `${outcome.speech} Abri ${started.length} execução(ões) em paralelo.`,
          };
        } catch (error) {
          outcome = {
            ...outcome,
            delegationError: (error as Error).message,
            reply: `${outcome.reply}\n\nNao consegui iniciar as execucoes: ${(error as Error).message}`,
          };
        }
      }
      if (!["help", "greeting", "empty"].includes(outcome.intent)) {
        ctx.store.addEvent(
          "voice",
          `Comando: ${outcome.intent}`,
          text.slice(0, 160),
        );
      }
      return json(outcome, 200, headers);
    }

    if (pathname === "/api/features" && method === "GET") {
      return json({ features: ctx.store.listFeatures() }, 200, headers);
    }

    if (pathname === "/api/features" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const title = typeof body.title === "string" ? body.title.trim() : "";
      if (!title) {
        return json({ code: "INVALID_FEATURE", error: "Informe o título da feature." }, 400, headers);
      }
      const feature = ctx.store.createDraftFeature({
        title: title.slice(0, 160),
        summary: typeof body.summary === "string" ? body.summary.slice(0, 4_000) : "",
        repo: typeof body.repo === "string" ? body.repo.slice(0, 200) : "",
        flag: typeof body.flag === "string" ? body.flag.slice(0, 120) : "",
      });
      const conversationId = Number(body.conversationId);
      if (Number.isInteger(conversationId) && conversationId > 0) {
        ctx.store.updateConversation(conversationId, { featureId: feature.id });
        ctx.store.linkFeatureToConversation(conversationId, feature.id);
      }
      ctx.store.addEvent("kanban", `Feature draft criada: ${feature.title}`, "Aguardando merge da especificação para receber identificação e fase.");
      broadcastLive(["kanban", "features"]);
      return json({ feature, features: ctx.store.listFeatures() }, 201, headers);
    }

    const planningIssueMatch = pathname.match(/^\/api\/features\/(\d+)\/planning-issue$/);
    if (planningIssueMatch && method === "POST") {
      const id = Number.parseInt(planningIssueMatch[1]!, 10);
      const feature = ctx.store.getFeature(id);
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      if (feature.status !== "active") {
        return json({ code: "FEATURE_DRAFT", error: "A feature ainda está em draft." }, 409, headers);
      }
      if (feature.planningIssueNumber > 0) {
        return json(
          { code: "PLANNING_EXISTS", error: "Esta feature já tem issue de planejamento.", feature },
          409,
          headers,
        );
      }
      if (feature.phase !== "arquitetura" && feature.phase !== "planejamento") {
        return json(
          { code: "WRONG_PHASE", error: "A feature precisa estar na arquitetura ou no planejamento." },
          409,
          headers,
        );
      }
      if (!architectureApproved(ctx.store, feature.id) || !architectureConsolidated(feature)) {
        return json(
          { code: "ARCHITECTURE_PENDING", error: "As três partes e a consolidação precisam estar aprovadas e mergeadas." },
          409,
          headers,
        );
      }
      const workspace = ctx.workspaces.active();
      if (!workspace) return json({ code: "NO_WORKSPACE", error: "Nenhum workspace ativo." }, 409, headers);
      if (!ctx.githubIssues) return json({ code: "NO_GITHUB", error: "Integração GitHub Issues indisponível." }, 409, headers);
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const plan = typeof body.plan === "string" ? body.plan.trim() : "";
      if (!plan) {
        return json({ code: "INVALID_PLAN", error: "Informe o conteúdo do planejamento." }, 400, headers);
      }
      const rawTasks = Array.isArray(body.tasks) ? body.tasks : [];
      if (rawTasks.length === 0 || rawTasks.length > 100) {
        return json({ code: "INVALID_TASKS", error: "Informe entre 1 e 100 tarefas." }, 400, headers);
      }
      const tasks = rawTasks.map((raw) => {
        const task = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
        return {
          title: typeof task.title === "string" ? task.title.trim().slice(0, 300) : "",
          role: typeof task.role === "string" ? task.role.trim().slice(0, 80) : "agent",
          repo: typeof task.repo === "string" ? task.repo.trim().slice(0, 200) : feature.repo,
          acceptance: typeof task.acceptance === "string" ? task.acceptance.trim().slice(0, 4_000) : "",
          scenarios: typeof task.scenarios === "string" ? task.scenarios.trim().slice(0, 2_000) : "",
          personas: typeof task.personas === "string" ? task.personas.trim().slice(0, 2_000) : "",
          flag: typeof task.flag === "string" ? task.flag.trim().slice(0, 120) : "",
          dependsOn: typeof task.dependsOn === "string" ? task.dependsOn.trim().slice(0, 1_000) : "",
          mergePolicy: task.mergePolicy === "pm" || task.mergePolicy === "po" ? task.mergePolicy : null,
          mergeReason: typeof task.mergeReason === "string" ? task.mergeReason.trim().slice(0, 1_000) : "",
        };
      });
      if (new Set(tasks.map((task) => task.title)).size !== tasks.length) {
        return json({ code: "DUPLICATE_TASKS", error: "Os títulos das tarefas precisam ser únicos." }, 400, headers);
      }
      const effective = effectiveMergePolicy(ctx.store, ctx.workspaces.activeRoot(), "main");
      const plannedTasks = tasks.map((task) => ({
        ...task,
        mergePolicy: (task.mergePolicy ?? effective.policy) as "pm" | "po",
        mergeSource: task.mergePolicy ? "checkbox" : effective.source,
      }));
      if (tasks.some((task) => !task.title || !task.acceptance)) {
        return json(
          { code: "INVALID_TASKS", error: "Cada tarefa precisa de título e critério de aceite." },
          400,
          headers,
        );
      }
      if (tasks.some((task) => task.mergePolicy === "po" && !task.mergeReason)) {
        return json(
          { code: "HIGH_RISK_REASON_REQUIRED", error: "Tarefa de merge manual precisa de motivo de alto risco." },
          400,
          headers,
        );
      }
      try {
        const issue = await ctx.githubIssues.createIssue(workspace.rootUrl, {
          title: `[${feature.key}] Planejamento: ${feature.title}`,
          body: [
            `Feature: ${feature.key} · ${feature.title}`,
            "",
            plan,
            "",
            "## Merge automático pelo PM",
            ...plannedTasks
              .filter((task) => task.mergePolicy === "pm")
              .map((task) => renderMergeCheckbox({ title: task.title, checked: true })),
            "",
            "## Merge manual pelo PO — alto risco",
            ...plannedTasks
              .filter((task) => task.mergePolicy === "po")
              .map((task) =>
                renderMergeCheckbox({
                  title: task.title,
                  checked: false,
                  reason: task.mergeReason || "Revisão manual do PO.",
                }),
              ),
            "",
            "Cada tarefa mantém papel, critério de aceite e vínculo com a feature.",
            "",
            "Aprovação: feche esta issue como concluída para iniciar a execução.",
            "Cancelamento: feche como não planejada.",
          ].join("\n"),
          labels: ["phase:planejamento", `feature:${feature.key}`, "status:aguardando-po"],
        });
        const updated = ctx.store.setFeaturePlanning(feature.id, {
          issueNumber: issue.number,
          issueUrl: issue.url,
        });
        const planTasks = ctx.store.replaceFeaturePlanTasks(feature.id, plannedTasks);
        const planningFeature = ctx.store.setFeaturePhase(feature.id, "planejamento")!;
        ctx.store.addEvent(
          "planejamento",
          `Issue de planejamento criada: ${feature.key}`,
          issue.url,
        );
        broadcastLive(["kanban", "features"]);
        return json(
          { feature: planningFeature, previousFeature: updated, issue, tasks: planTasks },
          201,
          headers,
        );
      } catch (error) {
        if (error instanceof GitHubIssuesError) {
          return json({ code: error.code, error: error.message }, error.status, headers);
        }
        return json({ code: "PLANNING_FAILED", error: (error as Error).message }, 502, headers);
      }
    }

    const planningSyncMatch = pathname.match(/^\/api\/features\/(\d+)\/planning-sync$/);
    if (planningSyncMatch && method === "POST") {
      const id = Number.parseInt(planningSyncMatch[1]!, 10);
      const feature = ctx.store.getFeature(id);
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      if (!feature.planningIssueNumber) {
        return json({ code: "NO_PLANNING", error: "A feature não tem issue de planejamento." }, 409, headers);
      }
      const workspace = ctx.workspaces.active();
      if (!workspace) return json({ code: "NO_WORKSPACE", error: "Nenhum workspace ativo." }, 409, headers);
      if (!ctx.githubIssues) return json({ code: "NO_GITHUB", error: "Integração GitHub Issues indisponível." }, 409, headers);
      try {
        const issue = await ctx.githubIssues.getIssue(workspace.rootUrl, feature.planningIssueNumber);
        if (issue.state === "closed" && issue.stateReason === "completed" && feature.phase === "planejamento") {
          try {
            const payload = await startImplementationFromPlanning(ctx, feature, issue);
            return json(payload, 200, headers);
          } catch (error) {
            if (error instanceof GitHubIssuesError) {
              return json({ code: error.code, error: error.message }, error.status, headers);
            }
            return json({ code: "PLANNING_START_FAILED", error: (error as Error).message }, 502, headers);
          }
        }
        return json({ feature, issue, started: false }, 200, headers);
      } catch (error) {
        if (error instanceof GitHubIssuesError) {
          return json({ code: error.code, error: error.message }, error.status, headers);
        }
        return json({ code: "PLANNING_SYNC_FAILED", error: (error as Error).message }, 502, headers);
      }
    }

    const featureSpecPrMatch = pathname.match(/^\/api\/features\/(\d+)\/spec-pr$/);
    if (featureSpecPrMatch && method === "POST") {
      const feature = ctx.store.getFeature(Number.parseInt(featureSpecPrMatch[1]!, 10));
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      if (feature.specPrUrl) {
        return json({ feature, prUrl: feature.specPrUrl, reused: true }, 200, headers);
      }
      if (feature.status !== "draft") {
        return json({ code: "FEATURE_ACTIVE", error: "Só feature draft pode abrir PR de especificação." }, 409, headers);
      }
      const source = feature.originConversationId
        ? ctx.store.getConversation(feature.originConversationId)
        : ctx.store.findConversationByFeature(feature.id);
      if (!source) {
        return json({ code: "NO_CONVERSATION", error: "A feature não tem conversa de brainstorm." }, 409, headers);
      }
      const workspace = ctx.workspaces.active();
      if (!workspace) return json({ code: "NO_WORKSPACE", error: "Selecione um workspace." }, 409, headers);
      const activeLlm = findProvider(ctx.catalog.llm, activeProviders(ctx).llm);
      ctx.brainstorm.updateDraft(source, ctx.store.listConversationMessages(80, source.id));
      try {
        const brief = effectiveBrief(ctx, source.id).brief;
        const briefText = renderBriefText(brief, [
          { title: feature.title, summary: feature.summary, details: feature.details },
        ]);
        const result = await ctx.brainstorm.conclude({
          conversation: source,
          workspaceRootUrl: workspace.rootUrl,
          llm: activeLlm?.descriptor.available ? activeLlm : null,
          features: [feature],
          briefText,
        });
        const updated = ctx.store.setFeatureSpecPr(feature.id, result.url);
        ctx.store.addConversationMessage({
          conversationId: source.id,
          role: "assistant",
          agentRole: "pm",
          content: `PR de especificação da feature ${feature.title}: ${result.url}`,
          mode: "text",
          intent: "brainstorm.feature-spec",
        });
        ctx.store.addEvent("brainstorm", `PR da feature: ${feature.title}`, result.url);
        broadcastLive(["conversations", "features", "kanban"], { conversationId: source.id });
        return json({ feature: updated, prUrl: result.url, reused: false }, 201, headers);
      } catch (error) {
        return json({ code: "SPEC_PR_FAILED", error: (error as Error).message }, 409, headers);
      }
    }

    const featureBrainstormStateMatch = pathname.match(/^\/api\/features\/(\d+)\/brainstorm-state$/);
    if (featureBrainstormStateMatch && method === "POST") {
      const feature = ctx.store.getFeature(Number.parseInt(featureBrainstormStateMatch[1]!, 10));
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      if (feature.status !== "draft") {
        return json({ code: "FEATURE_ACTIVE", error: "Só feature draft pode mudar o estado do brainstorm." }, 409, headers);
      }
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const state = body.state === "open" || body.state === "closed" || body.state === "deferred" ? body.state : null;
      if (!state) return json({ code: "INVALID_STATE", error: "Estado deve ser open, closed ou deferred." }, 400, headers);
      const updated = ctx.store.setFeatureBrainstormState(feature.id, state);
      ctx.store.addEvent("brainstorm", `Feature ${feature.title}: ${state}`, "Decisão do PO na árvore do brainstorm.");
      broadcastLive(["kanban", "features", "conversations"]);
      return json({ feature: updated }, 200, headers);
    }

    const featureDeleteMatch = pathname.match(/^\/api\/features\/(\d+)$/);
    if (featureDeleteMatch && method === "DELETE") {
      const feature = ctx.store.getFeature(Number.parseInt(featureDeleteMatch[1]!, 10));
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      if (feature.status !== "draft" || feature.specPrUrl || feature.planningIssueNumber) {
        return json({ code: "FEATURE_IN_USE", error: "Só feature draft sem PR ou planejamento pode ser excluída." }, 409, headers);
      }
      const removed = ctx.store.deleteDraftFeature(feature.id);
      if (!removed) return json({ code: "NOT_REMOVED", error: "Feature não foi removida." }, 409, headers);
      ctx.store.addEvent("brainstorm", `Feature excluída: ${feature.title}`, "Removida da árvore do brainstorm.");
      broadcastLive(["kanban", "features", "conversations"]);
      return json({ removed: true }, 200, headers);
    }

    const activateFeatureMatch = pathname.match(/^\/api\/features\/(\d+)\/activate$/);
    if (activateFeatureMatch && method === "POST") {
      const id = Number.parseInt(activateFeatureMatch[1]!, 10);
      const feature = ctx.store.getFeature(id);
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      try {
        const activated = await activateFeatureFromSpec(ctx, feature);
        return json({ feature: activated, features: ctx.store.listFeatures() }, 200, headers);
      } catch (error) {
        return json({ code: "ACTIVATION_FAILED", error: (error as Error).message }, 409, headers);
      }
    }

    const approveFeatureMatch = pathname.match(/^\/api\/features\/(\d+)\/approve$/);
    if (approveFeatureMatch && method === "POST") {
      const id = Number.parseInt(approveFeatureMatch[1]!, 10);
      const feature = ctx.store.approveFeature(id);
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      ctx.store.addEvent("kanban", `Feature aprovada: ${feature.key}`, feature.title);
      broadcastLive(["kanban", "features"]);
      return json({ feature, features: ctx.store.listFeatures() }, 200, headers);
    }

    const featurePhaseMatch = pathname.match(/^\/api\/features\/(\d+)\/phase$/);
    if (featurePhaseMatch && method === "POST") {
      const id = Number.parseInt(featurePhaseMatch[1]!, 10);
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const phase = typeof body.phase === "string" ? (body.phase as FeaturePhase) : null;
      if (!phase || !FEATURE_PHASES.includes(phase)) {
        return json({ code: "INVALID_PHASE", error: "Fase inválida." }, 400, headers);
      }
      const current = ctx.store.getFeature(id);
      if (!current) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      if (current.status !== "active") {
        return json({ code: "FEATURE_DRAFT", error: "A feature ainda está em draft." }, 409, headers);
      }
      if (!canTransitionFeaturePhase(current.phase, phase)) {
        return json(
          {
            code: "INVALID_TRANSITION",
            error: `Não é possível pular de ${current.phase} para ${phase}. Avance uma fase por vez ou retorne.`,
          },
          409,
          headers,
        );
      }
      if (phase === "planejamento" && (!architectureApproved(ctx.store, current.id) || !architectureConsolidated(current))) {
        return json(
          { code: "ARCHITECTURE_PENDING", error: "As três partes e a consolidação precisam estar aprovadas." },
          409,
          headers,
        );
      }
      const feature = ctx.store.setFeaturePhase(id, phase);
      ctx.store.addEvent("kanban", `Fase alterada: ${feature.key}`, `${feature.title} -> ${phase}`);
      broadcastLive(["kanban", "features"]);
      return json({ feature, features: ctx.store.listFeatures() }, 200, headers);
    }

    if (pathname === "/api/merge-policy" && (method === "GET" || method === "PUT")) {
      const workspace = ctx.workspaces.active();
      if (method === "GET") {
        const effective = workspace
          ? effectiveMergePolicy(ctx.store, ctx.workspaces.activeRoot(), "main")
          : { policy: ctx.store.getSetting("planning.implementation_merge") === "po" ? "po" : "pm", source: "global" };
        return json({ ...effective, global: ctx.store.getSetting("planning.implementation_merge") || "pm" }, 200, headers);
      }
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      if (body.policy !== "pm" && body.policy !== "po") {
        return json({ code: "INVALID_POLICY", error: "Política deve ser pm ou po." }, 400, headers);
      }
      ctx.store.setSetting("planning.implementation_merge", body.policy);
      ctx.store.addEvent("config", "Política de merge alterada", `Global: ${body.policy}`);
      broadcastLive(["config", "features"]);
      const effective = workspace
        ? effectiveMergePolicy(ctx.store, ctx.workspaces.activeRoot(), "main")
        : { policy: body.policy as "pm" | "po", source: "global" as const };
      return json({ ...effective, global: body.policy }, 200, headers);
    }

    if (pathname === "/api/github/protection" && method === "POST") {
      const workspace = ctx.workspaces.active();
      if (!workspace) return json({ code: "NO_WORKSPACE", error: "Nenhum workspace ativo." }, 409, headers);
      if (!ctx.githubProtection) return json({ code: "NO_GITHUB", error: "Proteção GitHub indisponível." }, 409, headers);
      let body: Record<string, unknown> = {};
      try {
        body = await readJson(request);
      } catch {
        // corpo vazio usa main
      }
      const branch = typeof body.branch === "string" && body.branch.trim() ? body.branch.trim() : "main";
      try {
        const result = await ctx.githubProtection.protect(workspace.rootUrl, branch);
        ctx.store.addEvent("github", "Proteção de branch aplicada", `${result.repo} · ${result.branch}`);
        return json({ protection: result }, 200, headers);
      } catch (error) {
        return json({ code: "PROTECTION_FAILED", error: (error as Error).message }, 502, headers);
      }
    }

    if (pathname === "/api/architecture/consolidate" && method === "POST") {
      const workspace = ctx.workspaces.active();
      if (!workspace) return json({ code: "NO_WORKSPACE", error: "Nenhum workspace ativo." }, 409, headers);
      if (!ctx.githubPrototypes) return json({ code: "NO_GITHUB", error: "Publicação GitHub indisponível." }, 409, headers);
      const previous = ctx.store.getWorkspaceConsolidation(workspace.id);
      if (previous?.status === "in_review") {
        return json({ code: "CONSOLIDATION_IN_REVIEW", error: "A consolidação do workspace já está em revisão.", record: previous }, 409, headers);
      }
      const features = ctx.store.listFeatures().filter((feature) => feature.consolidationStatus === "approved" && feature.status === "active");
      if (features.length === 0) {
        return json({ code: "NO_FEATURES", error: "Nenhuma feature com arquitetura consolidada." }, 409, headers);
      }
      const parts = features.flatMap((feature) => ctx.store.listFeatureArchitectureParts(feature.id));
      try {
        const published = await ctx.githubPrototypes.publish({
          rootUrl: workspace.rootUrl,
          path: "docs/architecture/index.html",
          branch: "architecture/workspace-consolidation",
          html: buildWorkspaceArchitectureHtml({ workspace, features, parts }),
          title: "[Fred] Consolidação da arquitetura do workspace",
          body: [
            "Visão consolidada da arquitetura do workspace.",
            "Inclui workspace-deps.yaml, dependencies.svg, consolidation.lock.yaml e index.html.",
            "A consolidação do workspace não bloqueia o planejamento das features.",
          ].join("\n\n"),
          draft: false,
        });
        await ctx.githubPrototypes.putFile({
          rootUrl: workspace.rootUrl,
          path: "workspace-deps.yaml",
          branch: published.branch,
          html: buildWorkspaceDepsYaml({ workspace, features, parts }),
          message: "architecture: workspace deps",
        });
        await ctx.githubPrototypes.putFile({
          rootUrl: workspace.rootUrl,
          path: "docs/architecture/dependencies.svg",
          branch: published.branch,
          html: buildWorkspaceDependenciesSvg(features),
          message: "architecture: workspace dependencies",
        });
        await ctx.githubPrototypes.putFile({
          rootUrl: workspace.rootUrl,
          path: "docs/architecture/consolidation.lock.yaml",
          branch: published.branch,
          html: buildConsolidationLock({ workspace, features, parts }),
          message: "architecture: workspace lock",
        });
        const record = ctx.store.setWorkspaceConsolidation(workspace.id, {
          prUrl: published.prUrl,
          status: "in_review",
        });
        ctx.store.addEvent("arquitetura", "Consolidação do workspace publicada", published.prUrl);
        broadcastLive(["kanban", "features", "architecture"]);
        return json({ consolidation: record, prUrl: published.prUrl, features: features.map((feature) => feature.key) }, 201, headers);
      } catch (error) {
        return json({ code: "WORKSPACE_CONSOLIDATION_FAILED", error: (error as Error).message }, 502, headers);
      }
    }

    if (pathname === "/api/architecture/consolidation/sync" && method === "POST") {
      const workspace = ctx.workspaces.active();
      if (!workspace) return json({ code: "NO_WORKSPACE", error: "Nenhum workspace ativo." }, 409, headers);
      const record = ctx.store.getWorkspaceConsolidation(workspace.id);
      if (!record?.prUrl) return json({ code: "NO_CONSOLIDATION", error: "Nenhuma consolidação do workspace." }, 409, headers);
      if (record.status === "approved") return json({ consolidation: record, approved: true }, 200, headers);
      try {
        const pr = await ctx.githubPulls.pullRequest(record.prUrl);
        if (!pr.merged) return json({ code: "PR_NOT_MERGED", error: "O PR da consolidação ainda não foi mergeado.", pr }, 409, headers);
        const updated = ctx.store.setWorkspaceConsolidation(workspace.id, { prUrl: record.prUrl, status: "approved" });
        return json({ consolidation: updated, pr, approved: true }, 200, headers);
      } catch (error) {
        return json({ code: "WORKSPACE_SYNC_FAILED", error: (error as Error).message }, 409, headers);
      }
    }

    const architecturePartMatch = pathname.match(/^\/api\/features\/(\d+)\/architecture\/(problem|solution|infrastructure)$/);
    if (architecturePartMatch && method === "POST") {
      const feature = ctx.store.getFeature(Number.parseInt(architecturePartMatch[1]!, 10));
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      if (feature.status !== "active") return json({ code: "FEATURE_DRAFT", error: "A feature ainda está em draft." }, 409, headers);
      if (feature.phase !== "arquitetura") {
        return json({ code: "WRONG_PHASE", error: "A feature precisa estar na arquitetura." }, 409, headers);
      }
      const kind = architecturePartMatch[2] as ArchitecturePartKind;
      const current = ctx.store.getFeatureArchitecturePart(feature.id, kind);
      if (current?.status === "approved") {
        return json({ code: "ALREADY_APPROVED", error: "Esta parte já foi aprovada e mergeada." }, 409, headers);
      }
      if (kind === "solution" && ctx.store.getFeatureArchitecturePart(feature.id, "problem")?.status !== "approved") {
        return json({ code: "ORDER", error: "A parte do problema precisa ser aprovada antes da solução." }, 409, headers);
      }
      if (kind === "infrastructure" && ctx.store.getFeatureArchitecturePart(feature.id, "solution")?.status !== "approved") {
        return json({ code: "ORDER", error: "A parte da solução precisa ser aprovada antes da infraestrutura." }, 409, headers);
      }
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const content = typeof body.content === "string" ? body.content.trim() : "";
      if (!content) return json({ code: "INVALID_CONTENT", error: "Informe o conteúdo da arquitetura." }, 400, headers);
      if (content.length > 80_000) return json({ code: "CONTENT_TOO_LARGE", error: "Conteúdo acima de 80 mil caracteres." }, 400, headers);
      const part = ctx.store.upsertFeatureArchitecturePart({ featureId: feature.id, kind, content });
      const folder = `${feature.key || `F-${String(feature.id).padStart(3, "0")}`}-${slugify(feature.title)}`;
      const path = `docs/features/${folder}/architecture/${kind}.txt`;
      const branch = `architecture/${folder}-${kind}`;
      if (!ctx.githubPrototypes) {
        return json({ code: "NO_GITHUB", error: "Publicação GitHub indisponível." }, 409, headers);
      }
      const workspace = ctx.workspaces.active();
      if (!workspace) return json({ code: "NO_WORKSPACE", error: "Nenhum workspace ativo." }, 409, headers);
      try {
        const published = await ctx.githubPrototypes.publish({
          rootUrl: workspace.rootUrl,
          path,
          branch,
          html: content,
          title: `[${feature.key}] Arquitetura: ${ARCHITECTURE_LABELS[kind]}`,
          body: [
            `Arquitetura da feature ${feature.key} · ${feature.title}.`,
            `Parte: ${ARCHITECTURE_LABELS[kind]}.`,
            "PR de documento, sem código de produção. A aprovação é do PO na conversa ou no GitHub.",
          ].join("\n\n"),
          draft: false,
        });
        const updated = ctx.store.setFeatureArchitecturePr(part.id, {
          prUrl: published.prUrl,
          prBranch: published.branch,
          path,
          status: "in_review",
        });
        ctx.store.addEvent("arquitetura", `Arquitetura enviada: ${feature.key}`, `${ARCHITECTURE_LABELS[kind]} · ${published.prUrl}`);
        broadcastLive(["kanban", "features", "architecture"]);
        return json({ feature, part: updated }, 201, headers);
      } catch (error) {
        return json({ code: "ARCHITECTURE_PUBLISH_FAILED", error: (error as Error).message, part }, 502, headers);
      }
    }

    const architectureConsolidateMatch = pathname.match(/^\/api\/features\/(\d+)\/architecture\/consolidate$/);
    if (architectureConsolidateMatch && method === "POST") {
      const feature = ctx.store.getFeature(Number.parseInt(architectureConsolidateMatch[1]!, 10));
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      if (feature.phase !== "arquitetura") return json({ code: "WRONG_PHASE", error: "A feature precisa estar na arquitetura." }, 409, headers);
      if (!architectureApproved(ctx.store, feature.id)) {
        return json({ code: "ARCHITECTURE_PENDING", error: "As três partes precisam estar aprovadas." }, 409, headers);
      }
      if (feature.consolidationStatus === "approved") {
        return json({ code: "ALREADY_CONSOLIDATED", error: "A consolidação já foi aprovada.", feature }, 409, headers);
      }
      if (feature.consolidationStatus === "in_review") {
        return json({ code: "CONSOLIDATION_IN_REVIEW", error: "A consolidação já está em revisão.", feature }, 409, headers);
      }
      if (!ctx.githubPrototypes) return json({ code: "NO_GITHUB", error: "Publicação GitHub indisponível." }, 409, headers);
      const workspace = ctx.workspaces.active();
      if (!workspace) return json({ code: "NO_WORKSPACE", error: "Nenhum workspace ativo." }, 409, headers);
      const parts = ctx.store.listFeatureArchitectureParts(feature.id);
      const folder = `${feature.key || `F-${String(feature.id).padStart(3, "0")}`}-${slugify(feature.title)}`;
      const branch = `architecture/${folder}-consolidation`;
      const basePath = `docs/features/${folder}/architecture`;
      try {
        const published = await ctx.githubPrototypes.publish({
          rootUrl: workspace.rootUrl,
          path: `${basePath}/index.html`,
          branch,
          html: buildConsolidationHtml(feature, parts, feature.prototypePrUrl),
          title: `[${feature.key}] Consolidação da arquitetura`,
          body: [
            `Consolidação da arquitetura da feature ${feature.key} · ${feature.title}.`,
            "Inclui index.html, architecture.yaml e dependencies.svg.",
            "A aprovação é do PO na conversa ou no GitHub.",
          ].join("\n\n"),
          draft: false,
        });
        await ctx.githubPrototypes.putFile({
          rootUrl: workspace.rootUrl,
          path: `${basePath}/architecture.yaml`,
          branch,
          html: buildArchitectureYaml(feature, parts),
          message: `architecture: yaml ${feature.key}`,
        });
        await ctx.githubPrototypes.putFile({
          rootUrl: workspace.rootUrl,
          path: `${basePath}/dependencies.svg`,
          branch,
          html: buildDependenciesSvg(feature),
          message: `architecture: dependencies ${feature.key}`,
        });
        const updated = ctx.store.setFeatureConsolidation(feature.id, {
          prUrl: published.prUrl,
          status: "in_review",
        });
        ctx.store.addEvent("arquitetura", `Consolidação publicada: ${feature.key}`, published.prUrl);
        broadcastLive(["kanban", "features", "architecture"]);
        return json({ feature: updated, prUrl: published.prUrl, branch }, 201, headers);
      } catch (error) {
        return json({ code: "CONSOLIDATION_FAILED", error: (error as Error).message }, 502, headers);
      }
    }

    const architectureConsolidationSyncMatch = pathname.match(/^\/api\/features\/(\d+)\/architecture\/consolidation\/sync$/);
    if (architectureConsolidationSyncMatch && method === "POST") {
      const feature = ctx.store.getFeature(Number.parseInt(architectureConsolidationSyncMatch[1]!, 10));
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      if (!feature.consolidationPrUrl) {
        return json({ code: "NO_CONSOLIDATION", error: "A feature não tem PR de consolidação." }, 409, headers);
      }
      if (feature.consolidationStatus === "approved") {
        return json({ feature, approved: true }, 200, headers);
      }
      try {
        const pr = await ctx.githubPulls.pullRequest(feature.consolidationPrUrl);
        if (!pr.merged) return json({ code: "PR_NOT_MERGED", error: "O PR da consolidação ainda não foi mergeado.", pr }, 409, headers);
        const updated = ctx.store.setFeatureConsolidation(feature.id, {
          prUrl: feature.consolidationPrUrl,
          status: "approved",
        });
        ctx.store.addEvent("arquitetura", `Consolidação aprovada: ${feature.key}`, pr.url);
        broadcastLive(["kanban", "features"]);
        return json({ feature: updated, pr, approved: true }, 200, headers);
      } catch (error) {
        return json({ code: "CONSOLIDATION_SYNC_FAILED", error: (error as Error).message }, 409, headers);
      }
    }

    const architectureSyncMatch = pathname.match(/^\/api\/features\/(\d+)\/architecture\/sync$/);
    if (architectureSyncMatch && method === "POST") {
      const feature = ctx.store.getFeature(Number.parseInt(architectureSyncMatch[1]!, 10));
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      const parts = ctx.store.listFeatureArchitectureParts(feature.id).filter((part) => part.prUrl && part.status === "in_review");
      const approved: string[] = [];
      for (const part of parts) {
        try {
          const pr = await ctx.githubPulls.pullRequest(part.prUrl);
          if (pr.merged) {
            ctx.store.approveFeatureArchitecturePart(part.id);
            approved.push(part.kind);
          }
        } catch {
          // falha transitória; tenta na próxima sincronização
        }
      }
      return json({ feature: ctx.store.getFeature(feature.id), parts: ctx.store.listFeatureArchitectureParts(feature.id), approved }, 200, headers);
    }

    const featureLifecycleMatch = pathname.match(/^\/api\/features\/(\d+)\/lifecycle$/);
    if (featureLifecycleMatch && method === "GET") {
      const feature = ctx.store.getFeature(Number.parseInt(featureLifecycleMatch[1]!, 10));
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      const architecture = ctx.store.listFeatureArchitectureParts(feature.id);
      const tasks = ctx.store.listTasksByFeature(feature.id);
      const releases = ctx.store
        .listVersions()
        .filter((version) => feature.key && version.features.includes(feature.key));
      return json(
        {
          feature,
          spec: { prUrl: feature.specPrUrl },
          prototype: ctx.featurePrototypes?.latest(feature.id) ?? null,
          architecture,
          consolidation: {
            prUrl: feature.consolidationPrUrl,
            status: feature.consolidationStatus,
          },
          planning: {
            issueNumber: feature.planningIssueNumber,
            issueUrl: feature.planningIssueUrl,
            milestoneNumber: feature.milestoneNumber,
          },
          implementation: {
            tasks,
            done: tasks.filter((task) => task.status === "done").length,
            total: tasks.length,
          },
          releases,
          gates: {
            specMerged: feature.status === "active",
            prototypeChosen: ctx.featurePrototypes?.latest(feature.id)?.status === "chosen",
            architectureApproved: architectureApproved(ctx.store, feature.id),
            consolidated: architectureConsolidated(feature),
            planningApproved: feature.phase !== "planejamento" && feature.phase !== "arquitetura",
            implementationComplete: tasks.length > 0 && tasks.every((task) => task.status === "done"),
          },
        },
        200,
        headers,
      );
    }

    const featurePrototypeMatch = pathname.match(/^\/api\/features\/(\d+)\/prototype$/);
    if (featurePrototypeMatch && method === "GET") {
      const feature = ctx.store.getFeature(Number.parseInt(featurePrototypeMatch[1]!, 10));
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      if (!ctx.featurePrototypes) return json({ code: "NO_PROTOTYPES", error: "Protótipos de feature indisponíveis." }, 409, headers);
      return json({ feature, prototype: ctx.featurePrototypes.latest(feature.id) }, 200, headers);
    }

    if (featurePrototypeMatch && method === "POST") {
      const feature = ctx.store.getFeature(Number.parseInt(featurePrototypeMatch[1]!, 10));
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      if (feature.status !== "active") {
        return json({ code: "FEATURE_DRAFT", error: "A feature ainda está em draft." }, 409, headers);
      }
      if (feature.phase !== "prototipacao") {
        return json({ code: "WRONG_PHASE", error: "O protótipo pertence à fase de prototipação." }, 409, headers);
      }
      if (!ctx.featurePrototypes) return json({ code: "NO_PROTOTYPES", error: "Protótipos de feature indisponíveis." }, 409, headers);
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const variants = Array.isArray(body.variants)
        ? body.variants.slice(0, 3).map((raw) => {
            const variant = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
            return {
              title: typeof variant.title === "string" ? variant.title : "",
              description: typeof variant.description === "string" ? variant.description : "",
              action: typeof variant.action === "string" ? variant.action : "",
            };
          })
        : [];
      const scenarios = Array.isArray(body.scenarios)
        ? body.scenarios.filter((item): item is string => typeof item === "string").slice(0, 12)
        : [];
      const personas = Array.isArray(body.personas)
        ? body.personas.filter((item): item is string => typeof item === "string").slice(0, 12)
        : [];
      let prototype = ctx.featurePrototypes.create(feature.id, {
        title: typeof body.title === "string" ? body.title : feature.title,
        variants,
        scenarios,
        personas,
      });
      let publishNote = "";
      if (ctx.githubPrototypes) {
        const workspace = ctx.workspaces.active();
        if (!workspace) {
          publishNote = "Workspace ativo ausente; protótipo ficou apenas local.";
        } else {
          const folder = `${feature.key || `F-${String(feature.id).padStart(3, "0")}`}-${slugify(feature.title)}`;
          const path = `docs/features/${folder}/prototype/index.html`;
          const branch = `prototype/${folder}`;
          try {
            const published = await ctx.githubPrototypes.publish({
              rootUrl: workspace.rootUrl,
              path,
              branch,
              html: ctx.featurePrototypes.content(prototype.id)?.html ?? "",
              title: `[${feature.key}] Protótipo: ${feature.title}`,
              body: [
                `Protótipo da feature ${feature.key} · ${feature.title}.`,
                "O PR fica em draft até o PO escolher uma alternativa.",
                "Depois da escolha, as alternativas rejeitadas são removidas e o PR fica pronto.",
              ].join("\n\n"),
            });
            prototype = ctx.featurePrototypes.viewWithPr(feature.id, published.prUrl, published.branch) ?? prototype;
            ctx.store.setFeaturePrototypePr(feature.id, published.prUrl);
            publishNote = published.note;
          } catch (error) {
            publishNote = `PR não criado: ${(error as Error).message.slice(0, 300)}`;
          }
        }
      }
      ctx.store.addEvent("prototype", `Protótipo da feature: ${feature.key}`, `${prototype.url}${prototype.prUrl ? ` · ${prototype.prUrl}` : ""}`);
      broadcastLive(["kanban", "features", "prototype"]);
      return json({ feature, prototype, publishNote }, 201, headers);
    }

    const featurePrototypeChoiceMatch = pathname.match(/^\/api\/features\/(\d+)\/prototype\/choice$/);
    if (featurePrototypeChoiceMatch && method === "POST") {
      const feature = ctx.store.getFeature(Number.parseInt(featurePrototypeChoiceMatch[1]!, 10));
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      if (!ctx.featurePrototypes) return json({ code: "NO_PROTOTYPES", error: "Protótipos de feature indisponíveis." }, 409, headers);
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const variant = typeof body.variant === "string" ? body.variant : "";
      let prototype = ctx.featurePrototypes.choose(feature.id, variant);
      if (!prototype) return json({ code: "NO_PROTOTYPE", error: "Nenhum protótipo ou variante inválida." }, 409, headers);
      let publishNote = "";
      if (prototype.prUrl && ctx.githubPrototypes) {
        const workspace = ctx.workspaces.active();
        const approved = ctx.featurePrototypes.approvedHtml(feature.id);
        if (!workspace) {
          publishNote = "Workspace ativo ausente; PR não foi atualizado.";
        } else if (!approved) {
          publishNote = "Não foi possível gerar o HTML aprovado.";
        } else {
          const folder = `${feature.key || `F-${String(feature.id).padStart(3, "0")}`}-${slugify(feature.title)}`;
          const path = `docs/features/${folder}/prototype/index.html`;
          const branch = prototype.prBranch || `prototype/${folder}`;
          try {
            await ctx.githubPrototypes.updateFile({
              rootUrl: workspace.rootUrl,
              path,
              branch,
              html: approved.html,
              message: `prototype: escolher alternativa ${prototype.chosenVariant}`,
            });
            await ctx.githubPrototypes.markReady(prototype.prUrl);
            publishNote = "Alternativas rejeitadas removidas; PR pronto para revisão.";
          } catch (error) {
            publishNote = `PR não atualizado: ${(error as Error).message.slice(0, 300)}`;
          }
        }
      }
      ctx.store.addEvent("prototype", `Protótipo escolhido: ${feature.key}`, `Alternativa ${prototype.chosenVariant}`);
      broadcastLive(["kanban", "features", "prototype"]);
      return json({ feature: ctx.store.getFeature(feature.id), prototype, publishNote }, 200, headers);
    }

    const featurePrototypeSyncMatch = pathname.match(/^\/api\/features\/(\d+)\/prototype\/sync$/);
    if (featurePrototypeSyncMatch && method === "POST") {
      const id = Number.parseInt(featurePrototypeSyncMatch[1]!, 10);
      const feature = ctx.store.getFeature(id);
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      if (!feature.prototypePrUrl) {
        return json({ code: "NO_PROTOTYPE_PR", error: "A feature não tem PR de protótipo." }, 409, headers);
      }
      try {
        const latest = ctx.featurePrototypes?.latest(feature.id);
        if (!latest || latest.status !== "chosen") {
          return json({ code: "NO_CHOICE", error: "Escolha uma alternativa antes de liberar a arquitetura." }, 409, headers);
        }
        const pr = await ctx.githubPulls.pullRequest(feature.prototypePrUrl);
        if (!pr.merged) {
          return json({ code: "PR_NOT_MERGED", error: "O PR do protótipo ainda não foi mergeado.", pr }, 409, headers);
        }
        const updated = ctx.store.setFeaturePhase(feature.id, "arquitetura");
        return json({ feature: updated, pr }, 200, headers);
      } catch (error) {
        return json({ code: "PROTOTYPE_SYNC_FAILED", error: (error as Error).message }, 409, headers);
      }
    }

    const featurePrototypeContentMatch = pathname.match(/^\/api\/feature-prototypes\/(\d+)\/content$/);
    if (featurePrototypeContentMatch && method === "GET") {
      if (!ctx.featurePrototypes) return json({ code: "NO_PROTOTYPES", error: "Protótipos de feature indisponíveis." }, 409, headers);
      const content = ctx.featurePrototypes.content(Number.parseInt(featurePrototypeContentMatch[1]!, 10));
      if (!content) return json({ code: "NOT_FOUND", error: "Protótipo não encontrado." }, 404, headers);
      return new Response(content.html, {
        headers: {
          ...securityHeaders(ctx.config),
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "content-security-policy":
            "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; font-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
        },
      });
    }

    const priorityMatch = pathname.match(/^\/api\/features\/(\d+)\/priority$/);
    if (priorityMatch && method === "POST") {
      const id = Number.parseInt(priorityMatch[1]!, 10);
      const feature = ctx.store.moveFeatureToTop(id);
      if (!feature) return json({ code: "NOT_FOUND", error: "Feature não encontrada." }, 404, headers);
      broadcastLive(["kanban", "features"]);
      return json({ feature, features: ctx.store.listFeatures() }, 200, headers);
    }

    if (pathname === "/api/versions" && method === "GET") {
      return json({ versions: ctx.store.listVersions() }, 200, headers);
    }

    if (pathname === "/api/deploy/releases" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const tag = typeof body.tag === "string" ? body.tag.trim() : "";
      const env = body.env === "alfa" || body.env === "beta" || body.env === "producao" ? body.env : null;
      if (!/^v?\d+\.\d+\.\d+(?:-[0-9a-z.]+)?$/i.test(tag) || !env) {
        return json({ code: "INVALID_RELEASE", error: "Informe tag semântica e ambiente alfa, beta ou producao." }, 400, headers);
      }
      const features = Array.isArray(body.features)
        ? body.features.filter((item): item is string => typeof item === "string").slice(0, 100)
        : [];
      const version = ctx.store.recordVersion({
        tag,
        env,
        status: typeof body.status === "string" ? body.status.slice(0, 80) : "registrado",
        features,
        sourceTag: typeof body.sourceTag === "string" ? body.sourceTag.slice(0, 120) : "",
        note: typeof body.note === "string" ? body.note.slice(0, 2_000) : "",
      });
      const moved: string[] = [];
      const homologationTasks: number[] = [];
      const workspace = ctx.workspaces.active();
      for (const key of features) {
        const feature = ctx.store.findFeatureByKey(key);
        if (!feature) continue;
        if (env === "alfa" && feature.phase === "implementacao") {
          ctx.store.setFeaturePhase(feature.id, "deploy");
          moved.push(feature.key);
        }
        if (workspace && (env === "alfa" || env === "beta")) {
          const title = `Homologar ${feature.key} em ${env}`;
          const existing = ctx.store
            .listTasksByFeature(feature.id)
            .find((task) => task.title === title && task.status !== "done");
          if (!existing) {
            const task = ctx.store.createTask({
              title,
              featureId: feature.id,
              workspaceId: workspace.id,
              workspaceName: workspace.name,
              role: "qa",
              repo: feature.repo,
              status: "testing",
            });
            homologationTasks.push(task.id);
          }
        }
      }
      broadcastLive(["kanban", "versions", "features"]);
      return json({ version, moved, homologationTasks, approvalRequired: env !== "alfa", message: "Release registrada; nenhum rollout automático foi iniciado por esta rota." }, 201, headers);
    }

    const homologateVersionMatch = pathname.match(/^\/api\/deploy\/versions\/(\d+)\/homologate$/);
    if (homologateVersionMatch && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const decision = body.decision === "approved" || body.decision === "rejected" ? body.decision : null;
      if (!decision) return json({ code: "INVALID_DECISION", error: "Decisão deve ser approved ou rejected." }, 400, headers);
      const version = ctx.store.homologateVersion(
        Number.parseInt(homologateVersionMatch[1]!, 10),
        decision,
        typeof body.note === "string" ? body.note : "",
      );
      if (!version) return json({ code: "NOT_FOUND", error: "Release não encontrada." }, 404, headers);
      const completed: string[] = [];
      const homologationTasks: number[] = [];
      const workspace = ctx.workspaces.active();
      for (const key of version.features) {
        const feature = ctx.store.findFeatureByKey(key);
        if (!feature) continue;
        if (workspace) {
          const title = `Homologar ${feature.key} em ${version.env}`;
          for (const task of ctx.store.listTasksByFeature(feature.id)) {
            if (task.title !== title || task.status === "done") continue;
            const updatedTask = ctx.store.updateTaskStatus(task.id, decision === "approved" ? "done" : "blocked");
            if (updatedTask) homologationTasks.push(updatedTask.id);
          }
        }
        if (decision === "approved" && version.env === "producao" && feature.phase === "deploy") {
          ctx.store.setFeaturePhase(feature.id, "concluida");
          completed.push(feature.key);
        }
      }
      broadcastLive(["kanban", "versions", "features"]);
      return json({ version, completed, homologationTasks }, 200, headers);
    }

    const rollbackVersionMatch = pathname.match(/^\/api\/deploy\/versions\/(\d+)\/rollback$/);
    if (rollbackVersionMatch && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const version = ctx.store.rollbackVersion(
        Number.parseInt(rollbackVersionMatch[1]!, 10),
        typeof body.note === "string" ? body.note : "",
      );
      if (!version) return json({ code: "NOT_FOUND", error: "Release não encontrada." }, 404, headers);
      broadcastLive(["kanban", "versions"]);
      return json({ version, message: "Rollback registrado; a execução do rollout continua manual." }, 200, headers);
    }

    if (pathname === "/api/deploy/promote" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJson(request);
      } catch (error) {
        return json({ code: "BAD_BODY", error: (error as Error).message }, 400, headers);
      }
      const tag = typeof body.tag === "string" ? body.tag.trim() : "";
      const env = body.env === "beta" || body.env === "producao" ? body.env : null;
      if (!/^v?\d+\.\d+\.\d+(?:-[0-9a-z.]+)?$/i.test(tag) || !env) {
        return json({ code: "INVALID_PROMOTION", error: "Informe tag semântica e ambiente beta ou producao." }, 400, headers);
      }
      const features = Array.isArray(body.features)
        ? body.features.filter((item): item is string => typeof item === "string").slice(0, 100)
        : [];
      const version = ctx.store.promoteVersion(tag, env, {
        features,
        sourceTag: typeof body.sourceTag === "string" ? body.sourceTag.slice(0, 120) : "",
      });
      return json(
        {
          version,
          approvalRequired: true,
          message:
            "Promoção registrada. O deploy em beta/produção é manual e exige aprovação explícita do PO; nenhum rollout foi iniciado.",
        },
        202,
        headers,
      );
    }

    if (pathname === "/api/events" && method === "GET") {
      const limit = Math.min(Number.parseInt(url.searchParams.get("limit") ?? "30", 10) || 30, 200);
      return json({ events: ctx.store.listEvents(limit) }, 200, headers);
    }

    if (pathname === "/api/openhands/status" && method === "GET") {
      const runtime = findProvider(ctx.catalog.runtime, "openhands");
      if (!runtime) return json({ configured: false, ok: false, detail: "Provedor não encontrado." }, 404, headers);
      const status = await runtime.status();
      return json(
        { configured: Boolean(ctx.config.openhandsUrl), url: ctx.config.openhandsUrl, ...status },
        200,
        headers,
      );
    }

    if (pathname === "/api/voice/session" && method === "POST") {
      const active = activeProviders(ctx);
      const voice = findProvider(ctx.catalog.voice, active.voice) as VoiceProvider | null;
      if (!voice) return json({ code: "NO_VOICE", error: "Provedor de voz indisponível." }, 500, headers);
      try {
        const session = await voice.createSession();
        return json(session, 200, headers);
      } catch (error) {
        const fallback = await findProvider(ctx.catalog.voice, "browser")!.createSession();
        return json(
          {
            ...fallback,
            note: `Falha no provedor ${active.voice}: ${(error as Error).message}. Voltando ao navegador.`,
          },
          200,
          headers,
        );
      }
    }

    if (pathname.startsWith("/api/")) {
      return json({ code: "NOT_FOUND", error: "Rota não encontrada." }, 404, headers);
    }

    return serveStatic(ctx, pathname);
  };
}

async function probe(url: string, path = "/health"): Promise<boolean> {
  try {
    const response = await fetch(`${url.replace(/\/+$/, "")}${path}`, {
      signal: AbortSignal.timeout(1_500),
      headers: { accept: "application/json" },
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function discoverOpenHands(ctx: AppContext): Promise<void> {
  if (ctx.config.openhandsUrl) return;
  const candidates = [
    "http://openhands:3000",
    "http://openhands-serve:3000",
    "http://openhands.openhands.svc.cluster.local:3000",
    "https://openhands.teintinu.com",
  ];
  for (const candidate of candidates) {
    if (!(await probe(candidate))) continue;
    try {
      const ui = `${candidate.replace(/\/+$/, "")}/canvas`;
      ctx.settings.save({ FRED_OPENHANDS_URL: ui });
      applyConfiguration(ctx);
      ctx.store.setSetting("provider.runtime", "openhands");
      ctx.store.addEvent("config", "OpenHands configurado automaticamente", ui);
      return;
    } catch {
      // segue para o próximo candidato
    }
  }
}

async function discoverLaya(ctx: AppContext): Promise<void> {
  if (ctx.config.laya.url) return;
  const candidates = ["http://laya-serve:8000", "http://laya:8000"];
  for (const candidate of candidates) {
    if (!(await probe(candidate))) continue;
    try {
      ctx.settings.save({ LAYA_URL: candidate });
      applyConfiguration(ctx);
      ctx.store.addEvent("config", "Laya configurado automaticamente", candidate);
      return;
    } catch {
      // segue para o próximo candidato
    }
  }
}

export function startServer(baseConfig: AppConfig): {
  server: ReturnType<typeof Bun.serve>;
  store: Store;
} {
  const store = new Store(baseConfig.dataDir);
  const settings = new SettingsService(store, baseConfig);
  const config = settings.apply();
  const catalog = buildCatalog(config);
  const attachments = new AttachmentService(store, config);
  const prototypes = new PrototypeService(store, config.dataDir);
  const featurePrototypes = new FeaturePrototypeService(store, config.dataDir);
  const githubPrototypes = new GitHubPrototypePublisher(() => {
    const current = settings.apply();
    return {
      token: current.scm.github.token,
      apiUrl: current.scm.github.apiUrl || "https://api.github.com",
    };
  });
  const githubProtection = new GitHubProtection(() => {
    const current = settings.apply();
    return {
      token: current.scm.github.token,
      apiUrl: current.scm.github.apiUrl || "https://api.github.com",
    };
  });
  const workspaces = new WorkspaceService(store, config);
  const laya = new LayaService(config);
  const openhands = new OpenHandsService(config);
  const openhandsBridge = new OpenHandsBridge(store, openhands, {
    broadcast: (areas, payload) => broadcastLive(areas, payload),
    addEvent: (kind, title, detail) => store.addEvent(kind, title, detail),
  });
  const githubPulls = new GitHubPullsService(() => {
    const current = settings.apply();
    return {
      token: current.scm.github.token,
      apiUrl: current.scm.github.apiUrl || "https://api.github.com",
    };
  });
  const githubIssues = new GitHubIssues(() => {
    const current = settings.apply();
    return {
      token: current.scm.github.token,
      apiUrl: current.scm.github.apiUrl || "https://api.github.com",
    };
  });
  const brainstorm = new BrainstormService(baseConfig.dataDir, () => {
    const current = settings.apply();
    return {
      token: current.scm.github.token,
      apiUrl: current.scm.github.apiUrl || "https://api.github.com",
    };
  });
  const agentJobs = new AgentJobRunner(
    store,
    openhands,
    {
      broadcast: (areas, payload) => broadcastLive(areas, payload),
      addEvent: (kind, title, detail) => store.addEvent(kind, title, detail),
    },
    () => {
      const current = settings.apply();
      return {
        token: current.scm.github.token,
        apiUrl: current.scm.github.apiUrl || "https://api.github.com",
      };
    },
  );
  const ctx: AppContext = {
    config,
    baseConfig,
    settings,
    store,
    catalog,
    attachments,
    prototypes,
    featurePrototypes,
    githubPrototypes,
    githubProtection,
    workspaces,
    laya,
    openhands,
    openhandsBridge,
    agentJobs,
    githubPulls,
    githubIssues,
    brainstorm,
    throttle: new LoginThrottle(),
  };
  agentJobs.resumeRunning();
  const planningTimer = setInterval(() => {
    void syncPlanningApprovals(ctx);
    void syncMergedSpecPRs(ctx);
    void syncPrototypeMerges(ctx);
    void syncArchitectureParts(ctx);
    void syncArchitectureConsolidations(ctx);
    void syncWorkspaceConsolidations(ctx);
    void cleanupMergedAgentPRs(store, githubPulls);
    void processAutoMerges(store, githubPulls);
  }, 60_000);
  (planningTimer as { unref?: () => void }).unref?.();
  setTimeout(() => {
    void syncPlanningApprovals(ctx);
    void syncMergedSpecPRs(ctx);
    void syncPrototypeMerges(ctx);
    void syncArchitectureParts(ctx);
    void syncArchitectureConsolidations(ctx);
    void syncWorkspaceConsolidations(ctx);
    void cleanupMergedAgentPRs(store, githubPulls);
    void processAutoMerges(store, githubPulls);
  }, 5_000);
  const handler = createApp(ctx);

  const server = Bun.serve({
    hostname: baseConfig.host,
    port: baseConfig.port,
    fetch: (request, serverRef) => handler(request, serverRef),
    error(error) {
      console.error("[fred] erro não tratado:", error);
      return json({ code: "INTERNAL", error: "Erro interno." }, 500);
    },
  });

  if (config.openhandsUrl) {
    store.setSetting("provider.runtime", "openhands");
    void openhands.configureLlm(activeProviders(ctx).llm);
  }
  if (config.env === "production") {
    void discoverOpenHands(ctx);
    void discoverLaya(ctx);
  }

  return { server, store };
}

if (import.meta.main) {
  const config = loadConfig();
  const { server, store } = startServer(config);
  console.log(`[fred] ${config.version} em http://${server.hostname}:${server.port} (${config.env})`);
  console.log(`[fred] dados em ${config.dataDir}`);
  console.log(`[fred] openhands: ${config.openhandsUrl || "não configurado"}`);

  const shutdown = () => {
    console.log("[fred] encerrando...");
    server.stop(true);
    try {
      store.close();
    } catch {
      // banco já fechado
    }
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}


const liveClients = new Set<ReadableStreamDefaultController<Uint8Array>>();

function broadcastLive(areas: string[], detail: Record<string, unknown> = {}): void {
  if (liveClients.size === 0) return;
  const payload = `event: state\ndata: ${JSON.stringify({
    type: "state",
    areas,
    at: new Date().toISOString(),
    ...detail,
  })}\n\n`;
  const bytes = new TextEncoder().encode(payload);
  for (const controller of [...liveClients]) {
    try {
      controller.enqueue(bytes);
    } catch {
      liveClients.delete(controller);
    }
  }
}

function liveStream(): Response {
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef = controller;
      liveClients.add(controller);
      controller.enqueue(encoder.encode(": connected\n\n"));
      timer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          if (controllerRef) liveClients.delete(controllerRef);
          if (timer) clearInterval(timer);
        }
      }, 25_000);
    },
    cancel() {
      if (timer) clearInterval(timer);
      if (controllerRef) liveClients.delete(controllerRef);
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}

const notificationClients = new Set<ReadableStreamDefaultController<Uint8Array>>();

function broadcastTask(task: { id: number; title: string; status: TaskStatus }): void {
  if (task.status !== "done" && task.status !== "blocked") return;
  const payload = `event: task\ndata: ${JSON.stringify({
    type: "task",
    id: task.id,
    title: task.title,
    status: task.status,
  })}\n\n`;
  const bytes = new TextEncoder().encode(payload);
  for (const controller of [...notificationClients]) {
    try {
      controller.enqueue(bytes);
    } catch {
      notificationClients.delete(controller);
    }
  }
}

function notificationStream(): Response {
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controllerRef = controller;
      notificationClients.add(controller);
      controller.enqueue(encoder.encode(": connected\n\n"));
      timer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          if (controllerRef) notificationClients.delete(controllerRef);
          if (timer) clearInterval(timer);
        }
      }, 25_000);
    },
    cancel() {
      if (timer) clearInterval(timer);
      if (controllerRef) notificationClients.delete(controllerRef);
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}

function thetaView(ctx: AppContext): Record<string, unknown> {
  return {
    ...ctx.settings.publicView(),
    active: activeProviders(ctx),
    catalog: catalogForClient(ctx.catalog),
    voice: voiceRuntimeConfig(ctx.config, activeProviders(ctx).llm),
    cascade: cascadeCatalog(ctx.config),
  };
}
