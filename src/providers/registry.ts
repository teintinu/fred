import type { AppConfig } from "../config";
import type {
  ActiveProviders,
  Capability,
  ChatMessage,
  IssueTrackerProvider,
  LlmProvider,
  ProviderCatalog,
  ProviderDescriptor,
  RepositoryInfo,
  RuntimeProvider,
  RuntimeStatus,
  ScmProvider,
  VoiceProvider,
  VoiceSession,
} from "./types";

const DEFAULT_VOICE: VoiceSession = {
  provider: "browser",
  mode: "browser",
  language: "pt-BR",
  speech: { stt: "web-speech", tts: "speech-synthesis", voiceHint: "Google português do Brasil" },
  note: "Reconhecimento e síntese no próprio dispositivo, sem enviar áudio para terceiros.",
};

function descriptor(
  capability: Capability,
  id: string,
  label: string,
  kind: string,
  available: boolean,
  reason: string,
  docs: string,
): ProviderDescriptor {
  return { capability, id, label, kind, available, reason, docs };
}

async function postJson(
  url: string,
  body: unknown,
  headers: Record<string, string>,
  timeoutMs = 12_000,
): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
  }
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(`Resposta não JSON de ${url}`);
  }
}

class BrowserVoiceProvider implements VoiceProvider {
  descriptor = descriptor(
    "voice",
    "browser",
    "Navegador (Web Speech)",
    "cascade",
    true,
    "Sempre disponível; usa o microfone e a voz do próprio dispositivo.",
    "https://developer.mozilla.org/docs/Web/API/Web_Speech_API",
  );

  async createSession(): Promise<VoiceSession> {
    return { ...DEFAULT_VOICE };
  }
}

class GeminiLiveVoiceProvider implements VoiceProvider {
  descriptor: ProviderDescriptor;

  constructor(private readonly config: AppConfig) {
    const configured = Boolean(config.llm.gemini.apiKey);
    this.descriptor = descriptor(
      "voice",
      "gemini-live",
      "Gemini Live",
      "realtime",
      configured,
      configured
        ? "Chave configurada; token efêmero emitido pelo servidor."
        : "Defina GEMINI_API_KEY para habilitar.",
      "https://ai.google.dev/gemini-api/docs/live",
    );
  }

  async createSession(): Promise<VoiceSession> {
    const { apiKey, baseUrl } = this.config.llm.gemini;
    if (!apiKey) {
      return { ...DEFAULT_VOICE, note: "Gemini Live sem chave; usando o navegador." };
    }
    const tokenOrigin = new URL(baseUrl).origin;
    const token = await postJson(
      `${tokenOrigin}/v1alpha/auth_tokens`,
      { uses: 1 },
      { "x-goog-api-key": apiKey },
    );
    const name = typeof token.name === "string" ? token.name : "";
    if (!name) throw new Error("Gemini não devolveu token efêmero.");
    return {
      provider: "gemini-live",
      mode: "realtime",
      language: "pt-BR",
      speech: { stt: "gemini-live", tts: "gemini-live", voiceHint: "Kore" },
      realtime: {
        url: "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent",
        token: name,
        model: this.config.voice.geminiLiveModel,
        protocol: "gemini",
      },
      note: "Sessão em tempo real. Se a conexão falhar, o cliente volta ao modo navegador.",
    };
  }
}

class OpenAIRealtimeVoiceProvider implements VoiceProvider {
  descriptor: ProviderDescriptor;

  constructor(private readonly config: AppConfig) {
    const configured = Boolean(config.llm.openai.apiKey);
    this.descriptor = descriptor(
      "voice",
      "openai-realtime",
      "OpenAI Realtime",
      "realtime",
      configured,
      configured
        ? "Chave configurada; segredo efêmero emitido pelo servidor."
        : "Defina OPENAI_API_KEY para habilitar.",
      "https://platform.openai.com/docs/guides/realtime",
    );
  }

  async createSession(): Promise<VoiceSession> {
    const { apiKey, baseUrl } = this.config.llm.openai;
    if (!apiKey) return { ...DEFAULT_VOICE, note: "OpenAI Realtime sem chave; usando o navegador." };
    const payload = await postJson(
      `${baseUrl}/realtime/sessions`,
      {
        model: this.config.voice.openaiRealtimeModel,
        voice: "alloy",
        modalities: ["audio", "text"],
        instructions:
          "Você é o Fred, copiloto do PO. Responda em português do Brasil, curto e objetivo.",
      },
      { authorization: `Bearer ${apiKey}` },
    );
    const secret = payload.client_secret as { value?: string } | undefined;
    if (!secret?.value) throw new Error("OpenAI não devolveu client_secret.");
    const model = this.config.voice.openaiRealtimeModel;
    return {
      provider: "openai-realtime",
      mode: "realtime",
      language: "pt-BR",
      speech: { stt: "openai-realtime", tts: "openai-realtime", voiceHint: "alloy" },
      realtime: {
        url: `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(model)}`,
        token: secret.value,
        model,
        protocol: "openai",
      },
      note: "Sessão em tempo real. Se a conexão falhar, o cliente volta ao modo navegador.",
    };
  }
}

class GrokVoiceProvider implements VoiceProvider {
  descriptor: ProviderDescriptor;

  constructor(private readonly config: AppConfig) {
    const configured = Boolean(config.llm.grok.apiKey);
    this.descriptor = descriptor(
      "voice",
      "grok-voice",
      "Grok Voice",
      "realtime",
      configured,
      configured
        ? "Chave xAI configurada; endpoint Realtime compatível com o protocolo OpenAI."
        : "Defina XAI_API_KEY para habilitar.",
      "https://docs.x.ai/docs/guides/realtime",
    );
  }

  async createSession(): Promise<VoiceSession> {
    const { apiKey, baseUrl } = this.config.llm.grok;
    if (!apiKey) return { ...DEFAULT_VOICE, note: "Grok Voice sem chave; usando o navegador." };
    const payload = await postJson(
      `${baseUrl}/realtime/sessions`,
      { model: this.config.voice.grokVoiceModel },
      { authorization: `Bearer ${apiKey}` },
    );
    const secret = payload.client_secret as { value?: string } | undefined;
    if (!secret?.value) throw new Error("xAI não devolveu client_secret.");
    return {
      provider: "grok-voice",
      mode: "realtime",
      language: "pt-BR",
      speech: { stt: "grok-voice", tts: "grok-voice", voiceHint: "default" },
      realtime: {
        url: this.config.voice.grokRealtimeUrl,
        token: secret.value,
        model: this.config.voice.grokVoiceModel,
        protocol: "openai",
      },
      note: "Sessão em tempo real (experimental). Se falhar, o cliente volta ao modo navegador.",
    };
  }
}

abstract class OpenAiCompatibleLlm implements LlmProvider {
  abstract descriptor: ProviderDescriptor;
  protected abstract apiKey: string;
  protected abstract baseUrl: string;
  protected abstract model: string;

  async complete(input: { system: string; messages: ChatMessage[]; images?: import("./types").LlmImage[] }): Promise<string> {
    const messages = input.messages.map((message, index) => {
      const isLast = index === input.messages.length - 1;
      if (!isLast || message.role !== "user" || !input.images?.length) return message;
      return {
        role: message.role,
        content: [
          { type: "text", text: message.content },
          ...input.images.map((image) => ({
            type: "image_url",
            image_url: { url: `data:${image.mime};base64,${image.dataBase64}` },
          })),
        ],
      };
    });
    const payload = await postJson(
      `${this.baseUrl}/chat/completions`,
      {
        model: this.model,
        temperature: 0.3,
        max_tokens: 1400,
        messages: [{ role: "system", content: input.system }, ...messages],
      },
      { authorization: `Bearer ${this.apiKey}` },
      35_000,
    );
    const choices = payload.choices as Array<{ message?: { content?: string } }> | undefined;
    const content = choices?.[0]?.message?.content;
    if (!content) throw new Error("Resposta do LLM sem conteúdo.");
    return content.trim();
  }
}

class DeepSeekLlm extends OpenAiCompatibleLlm {
  descriptor: ProviderDescriptor;
  protected apiKey: string;
  protected baseUrl: string;
  protected model: string;

  constructor(config: AppConfig) {
    super();
    this.apiKey = config.llm.deepseek.apiKey;
    this.baseUrl = config.llm.deepseek.baseUrl.replace(/\/$/, "");
    this.model = config.llm.deepseek.model;
    const ok = Boolean(this.apiKey);
    this.descriptor = descriptor(
      "llm",
      "deepseek",
      "DeepSeek",
      "openai-compatible",
      ok,
      ok ? `Modelo ${this.model}.` : "Defina DEEPSEEK_API_KEY para habilitar.",
      "https://api-docs.deepseek.com",
    );
  }
}

class OpenAiLlm extends OpenAiCompatibleLlm {
  descriptor: ProviderDescriptor;
  protected apiKey: string;
  protected baseUrl: string;
  protected model: string;

  constructor(config: AppConfig) {
    super();
    this.apiKey = config.llm.openai.apiKey;
    this.baseUrl = config.llm.openai.baseUrl.replace(/\/$/, "");
    this.model = config.llm.openai.model;
    const ok = Boolean(this.apiKey);
    this.descriptor = descriptor(
      "llm",
      "openai",
      "OpenAI",
      "openai-compatible",
      ok,
      ok ? `Modelo ${this.model}.` : "Defina OPENAI_API_KEY para habilitar.",
      "https://platform.openai.com/docs/api-reference",
    );
    this.descriptor.vision = true;
  }
}

class GrokLlm extends OpenAiCompatibleLlm {
  descriptor: ProviderDescriptor;
  protected apiKey: string;
  protected baseUrl: string;
  protected model: string;

  constructor(config: AppConfig) {
    super();
    this.apiKey = config.llm.grok.apiKey;
    this.baseUrl = config.llm.grok.baseUrl.replace(/\/$/, "");
    this.model = config.llm.grok.model;
    const ok = Boolean(this.apiKey);
    this.descriptor = descriptor(
      "llm",
      "grok",
      "Grok (xAI)",
      "openai-compatible",
      ok,
      ok ? `Modelo ${this.model}.` : "Defina XAI_API_KEY para habilitar.",
      "https://docs.x.ai/docs/api-reference",
    );
    this.descriptor.vision = true;
  }
}

class GeminiLlm implements LlmProvider {
  descriptor: ProviderDescriptor;

  constructor(private readonly config: AppConfig) {
    const ok = Boolean(config.llm.gemini.apiKey);
    this.descriptor = descriptor(
      "llm",
      "gemini",
      "Gemini",
      "google",
      ok,
      ok ? `Modelo ${config.llm.gemini.model}.` : "Defina GEMINI_API_KEY para habilitar.",
      "https://ai.google.dev/gemini-api/docs",
    );
    this.descriptor.vision = true;
  }

  async complete(input: { system: string; messages: ChatMessage[]; images?: import("./types").LlmImage[] }): Promise<string> {
    const { apiKey, baseUrl, model } = this.config.llm.gemini;
    if (!apiKey) throw new Error("GEMINI_API_KEY ausente.");
    const contents = input.messages.map((message, index) => {
      const isLast = index === input.messages.length - 1;
      const parts: Array<Record<string, unknown>> = [{ text: message.content }];
      if (isLast && message.role === "user" && input.images?.length) {
        for (const image of input.images) {
          parts.push({ inlineData: { mimeType: image.mime, data: image.dataBase64 } });
        }
      }
      return { role: message.role === "assistant" ? "model" : "user", parts };
    });
    const payload = await postJson(
      `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`,
      {
        systemInstruction: { parts: [{ text: input.system }] },
        contents,
        generationConfig: { temperature: 0.3, maxOutputTokens: 1400 },
      },
      { "x-goog-api-key": apiKey },
      35_000,
    );
    const candidates = payload.candidates as
      | Array<{ content?: { parts?: Array<{ text?: string }> } }>
      | undefined;
    const text = candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join(" ").trim();
    if (!text) throw new Error("Gemini não devolveu texto.");
    return text;
  }
}

class OfflineLlm implements LlmProvider {
  descriptor = descriptor(
    "llm",
    "offline",
    "Respostas locais (sem LLM)",
    "rules",
    true,
    "Funciona sem chave. Usa o roteador de comandos e respostas curtas do Fred.",
    "docs/06-integracoes-abstratas.txt",
  );

  async complete(input: { messages: ChatMessage[] }): Promise<string> {
    const last = input.messages.at(-1)?.content ?? "";
    return `Não encontrei um comando direto para "${last.slice(0, 120)}". Diga "diff", "kanban", "gráfico de cobertura", "protótipos", "workspace", "instalar" ou "modo texto".`;
  }
}

class LocalRuntime implements RuntimeProvider {
  descriptor = descriptor(
    "runtime",
    "local",
    "Runtime local do Fred",
    "in-process",
    true,
    "Orquestra comandos, estado e painéis sem depender de serviço externo.",
    "docs/02-arquitetura-aplicacao.txt",
  );
  openUrl = null;

  async status(): Promise<RuntimeStatus> {
    return { ok: true, detail: "Roteador e estado locais operando." };
  }
}

class OpenHandsRuntime implements RuntimeProvider {
  descriptor: ProviderDescriptor;
  openUrl: string | null;

  constructor(private readonly baseUrl: string) {
    const ok = Boolean(baseUrl);
    this.openUrl = ok ? baseUrl : null;
    this.descriptor = descriptor(
      "runtime",
      "openhands",
      "OpenHands",
      "remote",
      ok,
      ok ? `Conectado à URL ${baseUrl}.` : "Defina FRED_OPENHANDS_URL para habilitar a interface oficial.",
      "https://github.com/OpenHands/OpenHands",
    );
  }

  async status(): Promise<RuntimeStatus> {
    if (!this.baseUrl) return { ok: false, detail: "FRED_OPENHANDS_URL não configurada." };
    try {
      const healthUrl = `${new URL(this.baseUrl).origin}/alive`;
      const response = await fetch(healthUrl, {
        method: "GET",
        signal: AbortSignal.timeout(5_000),
        headers: { accept: "application/json" },
      });
      return {
        ok: response.ok,
        detail: response.ok
          ? `OpenHands respondeu HTTP ${response.status}.`
          : `OpenHands respondeu HTTP ${response.status}.`,
      };
    } catch (error) {
      return { ok: false, detail: `OpenHands inacessível: ${(error as Error).message}` };
    }
  }
}

class GitHubScm implements ScmProvider {
  descriptor: ProviderDescriptor;

  constructor(private readonly token: string, private readonly apiUrl: string) {
    const ok = Boolean(token);
    this.descriptor = descriptor(
      "scm",
      "github",
      "GitHub",
      "rest",
      ok,
      ok ? "Token configurado." : "Defina GITHUB_TOKEN para habilitar.",
      "https://docs.github.com/rest",
    );
  }

  async listRepositories(limit: number): Promise<RepositoryInfo[]> {
    if (!this.token) throw new Error("GITHUB_TOKEN ausente.");
    const response = await fetch(
      `${this.apiUrl.replace(/\/$/, "")}/user/repos?sort=updated&per_page=${Math.min(limit, 50)}`,
      {
        headers: {
          authorization: `Bearer ${this.token}`,
          accept: "application/vnd.github+json",
          "user-agent": "fred-app",
        },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) throw new Error(`GitHub HTTP ${response.status}`);
    const rows = (await response.json()) as Array<{
      name: string;
      full_name: string;
      html_url: string;
      default_branch: string;
    }>;
    return rows.map((row) => ({
      name: row.name,
      fullName: row.full_name,
      webUrl: row.html_url,
      defaultBranch: row.default_branch,
    }));
  }
}

class GitLabScm implements ScmProvider {
  descriptor: ProviderDescriptor;

  constructor(private readonly token: string, private readonly apiUrl: string) {
    const ok = Boolean(token);
    this.descriptor = descriptor(
      "scm",
      "gitlab",
      "GitLab",
      "rest",
      ok,
      ok ? "Token configurado." : "Defina GITLAB_TOKEN para habilitar.",
      "https://docs.gitlab.com/ee/api/",
    );
  }

  async listRepositories(limit: number): Promise<RepositoryInfo[]> {
    if (!this.token) throw new Error("GITLAB_TOKEN ausente.");
    const response = await fetch(
      `${this.apiUrl.replace(/\/$/, "")}/projects?membership=true&order_by=last_activity_at&per_page=${Math.min(limit, 50)}`,
      {
        headers: { "PRIVATE-TOKEN": this.token },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) throw new Error(`GitLab HTTP ${response.status}`);
    const rows = (await response.json()) as Array<{
      name: string;
      path_with_namespace: string;
      web_url: string;
      default_branch: string;
    }>;
    return rows.map((row) => ({
      name: row.name,
      fullName: row.path_with_namespace,
      webUrl: row.web_url,
      defaultBranch: row.default_branch,
    }));
  }
}

class GitHubIssues implements IssueTrackerProvider {
  descriptor: ProviderDescriptor;

  constructor(private readonly token: string, private readonly apiUrl: string) {
    const ok = Boolean(token);
    this.descriptor = descriptor(
      "issues",
      "github",
      "GitHub Issues",
      "rest",
      ok,
      ok ? "Token configurado." : "Defina GITHUB_TOKEN para habilitar.",
      "https://docs.github.com/rest/issues",
    );
  }

  async listProjects(limit: number): Promise<Array<{ id: string; name: string }>> {
    if (!this.token) throw new Error("GITHUB_TOKEN ausente.");
    const response = await fetch(`${this.apiUrl.replace(/\/$/, "")}/user/repos?per_page=${Math.min(limit, 30)}`, {
      headers: {
        authorization: `Bearer ${this.token}`,
        accept: "application/vnd.github+json",
        "user-agent": "fred-app",
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`GitHub HTTP ${response.status}`);
    const rows = (await response.json()) as Array<{ full_name: string }>;
    return rows.map((row) => ({ id: row.full_name, name: row.full_name }));
  }
}

class GitLabIssues implements IssueTrackerProvider {
  descriptor: ProviderDescriptor;

  constructor(private readonly token: string, private readonly apiUrl: string) {
    const ok = Boolean(token);
    this.descriptor = descriptor(
      "issues",
      "gitlab",
      "GitLab Issues",
      "rest",
      ok,
      ok ? "Token configurado." : "Defina GITLAB_TOKEN para habilitar.",
      "https://docs.gitlab.com/ee/api/issues.html",
    );
  }

  async listProjects(limit: number): Promise<Array<{ id: string; name: string }>> {
    if (!this.token) throw new Error("GITLAB_TOKEN ausente.");
    const response = await fetch(
      `${this.apiUrl.replace(/\/$/, "")}/projects?membership=true&per_page=${Math.min(limit, 30)}`,
      { headers: { "PRIVATE-TOKEN": this.token }, signal: AbortSignal.timeout(10_000) },
    );
    if (!response.ok) throw new Error(`GitLab HTTP ${response.status}`);
    const rows = (await response.json()) as Array<{ id: number; path_with_namespace: string }>;
    return rows.map((row) => ({ id: String(row.id), name: row.path_with_namespace }));
  }
}

class LinearIssues implements IssueTrackerProvider {
  descriptor: ProviderDescriptor;

  constructor(private readonly apiKey: string) {
    const ok = Boolean(apiKey);
    this.descriptor = descriptor(
      "issues",
      "linear",
      "Linear",
      "graphql",
      ok,
      ok ? "Chave configurada." : "Defina LINEAR_API_KEY para habilitar.",
      "https://developers.linear.app/docs/graphql/working-with-the-graphql-api",
    );
  }

  async listProjects(limit: number): Promise<Array<{ id: string; name: string }>> {
    if (!this.apiKey) throw new Error("LINEAR_API_KEY ausente.");
    const response = await fetch("https://api.linear.app/graphql", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: this.apiKey },
      body: JSON.stringify({
        query: `query { teams(first: ${Math.min(limit, 25)}) { nodes { id name key } } }`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Linear HTTP ${response.status}`);
    const payload = (await response.json()) as {
      data?: { teams?: { nodes?: Array<{ id: string; name: string }> } };
      errors?: unknown;
    };
    if (payload.errors) throw new Error("Linear devolveu erros GraphQL.");
    return (payload.data?.teams?.nodes ?? []).map((team) => ({ id: team.id, name: team.name }));
  }
}

class JiraIssues implements IssueTrackerProvider {
  descriptor: ProviderDescriptor;

  constructor(private readonly baseUrl: string, private readonly email: string, private readonly token: string) {
    const ok = Boolean(baseUrl && email && token);
    this.descriptor = descriptor(
      "issues",
      "jira",
      "Jira",
      "rest",
      ok,
      ok ? "Credenciais configuradas." : "Defina JIRA_BASE_URL, JIRA_EMAIL e JIRA_API_TOKEN.",
      "https://developer.atlassian.com/cloud/jira/platform/rest/v3/",
    );
  }

  async listProjects(limit: number): Promise<Array<{ id: string; name: string }>> {
    if (!this.baseUrl || !this.email || !this.token) throw new Error("Jira não configurado.");
    const auth = Buffer.from(`${this.email}:${this.token}`).toString("base64");
    const response = await fetch(
      `${this.baseUrl.replace(/\/$/, "")}/rest/api/3/project?maxResults=${Math.min(limit, 50)}`,
      {
        headers: { authorization: `Basic ${auth}`, accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) throw new Error(`Jira HTTP ${response.status}`);
    const rows = (await response.json()) as Array<{ id: string; name: string }>;
    return rows.map((row) => ({ id: row.id, name: row.name }));
  }
}

export function buildCatalog(config: AppConfig): ProviderCatalog {
  return {
    voice: [
      new BrowserVoiceProvider(),
      new GeminiLiveVoiceProvider(config),
      new OpenAIRealtimeVoiceProvider(config),
      new GrokVoiceProvider(config),
    ],
    llm: [
      new DeepSeekLlm(config),
      new OpenAiLlm(config),
      new GeminiLlm(config),
      new GrokLlm(config),
      new OfflineLlm(),
    ],
    runtime: [new LocalRuntime(), new OpenHandsRuntime(config.openhandsUrl)],
    scm: [
      new GitHubScm(config.scm.github.token, config.scm.github.apiUrl),
      new GitLabScm(config.scm.gitlab.token, config.scm.gitlab.apiUrl),
    ],
    issues: [
      new GitHubIssues(config.scm.github.token, config.scm.github.apiUrl),
      new GitLabIssues(config.scm.gitlab.token, config.scm.gitlab.apiUrl),
      new LinearIssues(config.issues.linear.apiKey),
      new JiraIssues(
        config.issues.jira.baseUrl,
        config.issues.jira.email,
        config.issues.jira.token,
      ),
    ],
  } as ProviderCatalog;
}

export function catalogForClient(catalog: ProviderCatalog): Record<string, unknown> {
  const shape = (capability: Capability) => {
    const items = (catalog[capability] as Array<{ descriptor: ProviderDescriptor }>).map(
      (provider) => provider.descriptor,
    );
    return items;
  };
  return {
    voice: shape("voice"),
    llm: shape("llm"),
    runtime: shape("runtime"),
    scm: shape("scm"),
    issues: shape("issues"),
  };
}

export function resolveActive(catalog: ProviderCatalog, stored: Partial<ActiveProviders>): ActiveProviders {
  const pick = <T extends { descriptor: ProviderDescriptor }>(
    items: T[],
    storedId: string | undefined,
    fallbackId: string,
  ): { id: string; provider: T | null } => {
    const byStored = storedId ? items.find((item) => item.descriptor.id === storedId) : undefined;
    if (byStored) return { id: byStored.descriptor.id, provider: byStored };
    const fallback = items.find((item) => item.descriptor.id === fallbackId && item.descriptor.available);
    const available = items.find((item) => item.descriptor.available);
    return { id: (fallback ?? available)?.descriptor.id ?? fallbackId, provider: fallback ?? available ?? null };
  };

  const voice = pick(catalog.voice, stored.voice, "browser");
  const llm = pick(catalog.llm, stored.llm, "deepseek");
  const runtime = pick(catalog.runtime, stored.runtime, "local");
  const scm = pick(catalog.scm, stored.scm, "github");
  const issues = pick(catalog.issues, stored.issues, "github");

  return {
    voice: voice.id,
    llm: llm.id,
    runtime: runtime.id,
    scm: scm.id,
    issues: issues.id,
  };
}

export function findProvider<T extends { descriptor: ProviderDescriptor }>(
  items: T[],
  id: string,
): T | null {
  return items.find((item) => item.descriptor.id === id) ?? null;
}
