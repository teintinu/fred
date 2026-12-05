import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import type { AppConfig, LlmProviderConfig } from "./config";
import type { Store } from "./store";

export interface SettingField {
  key: string;
  label: string;
  section: string;
  type: "text" | "password" | "url" | "select" | "number";
  secret?: boolean;
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
  help?: string;
  priority?: boolean;
  tokenUrl?: string;
  tokenHint?: string;
}

export interface SettingSection {
  id: string;
  title: string;
  summary: string;
}

export const SETTINGS_SECTIONS: SettingSection[] = [
  {
    id: "voz",
    title: "Voz em cascata",
    summary:
      "No modo cascata o microfone abre só enquanto você segura o botão. STT transcreve, o LLM pensa e o TTS fala.",
  },
  {
    id: "deepseek",
    title: "DeepSeek (prioridade)",
    summary:
      "Primeira escolha para raciocínio e conversa. Sem chave, o Fred usa respostas locais e continua funcionando.",
  },
  {
    id: "outros-modelos",
    title: "Outros modelos",
    summary:
      "OpenAI, Gemini e Grok entram como alternativas e para visão de imagens. A troca é por configuração.",
  },
  {
    id: "voz-provedores",
    title: "Modelos de voz",
    summary:
      "Modelos de transcrição e síntese por fornecedor. O padrão é navegador, sem custo e sem chave.",
  },
  {
    id: "runtime",
    title: "Runtime de agentes",
    summary: "OpenHands é externo. Informe a URL pública para embutir a interface oficial.",
  },
  {
    id: "codigo",
    title: "Git e issues",
    summary: "Tokens usados pelos adapters de GitHub, GitLab, Linear e Jira.",
  },
  {
    id: "llm",
    title: "Uso de LLMs por horário",
    summary: "Programação por faixa de horário, preços de referência e JSON de provedores. Nenhum token é enviado ao LLM.",
  },
  {
    id: "laya",
    title: "Laya",
    summary: "Classificador local para escolhas simples, como workspace ativo e intenção do comando. Sem URL, o Fred usa regras locais.",
  },
  {
    id: "teintinu",
    title: "teintinu-net",
    summary:
      "Quando o gerenciador estiver disponível, informe URL e token para o Fred consultar projetos e segredos.",
  },
  {
    id: "workspace",
    title: "Workspace",
    summary: "Caminho avançado de repositório para diff. Prefira criar Workspaces.",
  },
];

export const SETTINGS_FIELDS: SettingField[] = [
  {
    key: "FRED_VOICE_MODE",
    label: "Modo de voz",
    section: "voz",
    type: "select",
    options: [
      { value: "cascade", label: "Cascata (recomendado)" },
      { value: "live", label: "Live (experimental)" },
    ],
    help: "Cascata usa STT, LLM e TTS separados e é mais econômico em sessões longas.",
  },
  {
    key: "FRED_STT_PROVIDER",
    label: "Ouvir (STT)",
    section: "voz",
    type: "select",
    options: [
      { value: "browser", label: "Navegador (grátis)" },
      { value: "openai", label: "OpenAI Transcribe" },
      { value: "grok", label: "Grok Voice Transcribe" },
      { value: "gemini", label: "Gemini" },
    ],
    help: "O microfone abre apenas enquanto o botão de falar estiver pressionado.",
  },
  {
    key: "FRED_TTS_PROVIDER",
    label: "Falar (TTS)",
    section: "voz",
    type: "select",
    options: [
      { value: "browser", label: "Navegador (grátis)" },
      { value: "openai", label: "OpenAI TTS" },
      { value: "gemini", label: "Gemini TTS" },
    ],
    help: "A narração é interrompida pelo botão Parar.",
  },
  {
    key: "DEEPSEEK_API_KEY",
    label: "Chave DeepSeek",
    section: "deepseek",
    type: "password",
    secret: true,
    placeholder: "sk-...",
    priority: true,
    tokenUrl: "https://platform.deepseek.com/api_keys",
    tokenHint: "Crie uma chave em API Keys da DeepSeek. Ela fica cifrada no Fred e nunca volta para o navegador.",
  },
  {
    key: "DEEPSEEK_BASE_URL",
    label: "Base URL DeepSeek",
    section: "deepseek",
    type: "url",
    priority: true,
  },
  {
    key: "DEEPSEEK_MODEL",
    label: "Modelo DeepSeek",
    section: "deepseek",
    type: "text",
    placeholder: "deepseek-chat",
    help: "Sugestões: deepseek-chat para conversa e deepseek-reasoner para raciocínio.",
    priority: true,
  },
  { key: "OPENAI_API_KEY", label: "Chave OpenAI", section: "outros-modelos", type: "password", secret: true, tokenUrl: "https://platform.openai.com/api-keys", tokenHint: "Crie uma chave de projeto em API keys da OpenAI." },
  { key: "OPENAI_BASE_URL", label: "Base URL OpenAI", section: "outros-modelos", type: "url" },
  { key: "OPENAI_MODEL", label: "Modelo OpenAI", section: "outros-modelos", type: "text" },
  { key: "GEMINI_API_KEY", label: "Chave Gemini", section: "outros-modelos", type: "password", secret: true, tokenUrl: "https://aistudio.google.com/app/apikey", tokenHint: "Gere uma API key no Google AI Studio para o projeto do Fred." },
  { key: "GEMINI_BASE_URL", label: "Base URL Gemini", section: "outros-modelos", type: "url" },
  { key: "GEMINI_MODEL", label: "Modelo Gemini", section: "outros-modelos", type: "text" },
  { key: "XAI_API_KEY", label: "Chave xAI (Grok)", section: "outros-modelos", type: "password", secret: true, tokenUrl: "https://console.x.ai", tokenHint: "Crie uma API key no console da xAI. Ela também habilita o Grok Voice." },
  { key: "XAI_BASE_URL", label: "Base URL xAI", section: "outros-modelos", type: "url" },
  { key: "XAI_MODEL", label: "Modelo Grok", section: "outros-modelos", type: "text" },
  {
    key: "LLM_SCHEDULE_JSON",
    label: "Programação de LLMs (JSON)",
    section: "llm",
    type: "json",
    placeholder: '{"version":1,"timezone":"America/Sao_Paulo","defaultProvider":"deepseek","rules":[...]}',
    help: "Faixas horárias que escolhem o provedor automaticamente. Use o assistente replanejar uso de llms para gerar e aprovar.",
  },
  {
    key: "LLM_PROVIDER_KEYS_JSON",
    label: "Provedores em JSON (tokens)",
    section: "llm",
    type: "json",
    secret: true,
    placeholder: '{"deepseek":{"apiKey":"...","baseUrl":"...","model":"..."}}',
    help: "Opcional. Substitui os campos por fornecedor. O conteúdo é cifrado e nunca vai para o LLM.",
    tokenHint: "JSON de chaves por provedor. Use os links dos campos individuais de cada token; este campo é opcional e não é enviado ao LLM.",
  },
  {
    key: "LAYA_URL",
    label: "URL do Laya",
    section: "laya",
    type: "url",
    placeholder: "http://laya-serve:8000",
    help: "Endpoint do laya-serve. O Fred usa /v1/systemone para escolhas simples; sem resposta, cai nas regras locais.",
  },
  {
    key: "LAYA_API_KEY",
    label: "Chave do Laya",
    section: "laya",
    type: "password",
    secret: true,
    tokenUrl: "https://github.com/nandhakishorm/laya",
    tokenHint: "Use a chave definida em LAYA_API_KEY no servidor Laya. O Fred só envia a escolha e as opções, nunca tokens de LLM.",
  },
  { key: "OPENAI_STT_MODEL", label: "Modelo STT OpenAI", section: "voz-provedores", type: "text" },
  { key: "OPENAI_TTS_MODEL", label: "Modelo TTS OpenAI", section: "voz-provedores", type: "text" },
  { key: "OPENAI_TTS_VOICE", label: "Voz TTS OpenAI", section: "voz-provedores", type: "text" },
  { key: "GEMINI_STT_MODEL", label: "Modelo STT Gemini", section: "voz-provedores", type: "text" },
  { key: "GEMINI_TTS_MODEL", label: "Modelo TTS Gemini", section: "voz-provedores", type: "text" },
  { key: "GEMINI_TTS_VOICE", label: "Voz TTS Gemini", section: "voz-provedores", type: "text" },
  { key: "XAI_STT_MODEL", label: "Modelo STT Grok", section: "voz-provedores", type: "text" },
  { key: "GEMINI_LIVE_MODEL", label: "Modelo Gemini Live", section: "voz-provedores", type: "text" },
  { key: "OPENAI_REALTIME_MODEL", label: "Modelo OpenAI Realtime", section: "voz-provedores", type: "text" },
  { key: "XAI_VOICE_MODEL", label: "Modelo Grok Voice", section: "voz-provedores", type: "text" },
  { key: "XAI_REALTIME_URL", label: "Endpoint Grok Realtime", section: "voz-provedores", type: "url" },
  {
    key: "FRED_OPENHANDS_URL",
    label: "URL do OpenHands",
    section: "runtime",
    type: "url",
    placeholder: "https://openhands.teintinu.com/canvas",
    help: "A interface oficial é embutida na aba OpenHands do modo texto.",
  },
  {
    key: "FRED_OPENHANDS_API_KEY",
    label: "Chave de sessão do OpenHands",
    section: "runtime",
    type: "password",
    secret: true,
    tokenUrl: "https://docs.openhands.dev/openhands/usage/agent-canvas/backends",
    tokenHint: "Chave LOCAL_BACKEND_API_KEY da instância. O Fred usa no servidor para criar conversas e enviar tarefas; não vai ao navegador.",
  },
  {
    key: "FRED_OPENHANDS_WORKSPACE",
    label: "Workspace do OpenHands",
    section: "runtime",
    type: "text",
    placeholder: "/projects",
    help: "Caminho dentro do container do OpenHands onde o agente trabalha.",
  },
  { key: "GITHUB_TOKEN", label: "Token GitHub", section: "codigo", type: "password", secret: true, tokenUrl: "https://github.com/settings/tokens", tokenHint: "Token usado em commit/push, issues, milestones e projects. Para OAuth, o login solicita repo, project e read:org." },
  {
    key: "GITHUB_OAUTH_CLIENT_ID",
    label: "Client ID do OAuth App",
    section: "codigo",
    type: "text",
    tokenUrl: "https://github.com/settings/developers",
    tokenHint: "Crie um OAuth App com callback https://fred.teintinu.com/auth/github/callback e os escopos repo, project e read:org.",
  },
  {
    key: "GITHUB_OAUTH_CLIENT_SECRET",
    label: "Client secret do OAuth App",
    section: "codigo",
    type: "password",
    secret: true,
    tokenUrl: "https://github.com/settings/developers",
    tokenHint: "O segredo do OAuth App fica cifrado no Fred e nunca volta ao navegador.",
  },
  {
    key: "GITHUB_OAUTH_CALLBACK_URL",
    label: "Callback do login GitHub",
    section: "codigo",
    type: "url",
    placeholder: "https://fred.teintinu.com/auth/github/callback",
    help: "Precisa ser idêntico ao Authorization callback URL do OAuth App.",
  },
  { key: "GITHUB_API_URL", label: "API GitHub", section: "codigo", type: "url" },
  { key: "GITLAB_TOKEN", label: "Token GitLab", section: "codigo", type: "password", secret: true, tokenUrl: "https://gitlab.com/-/user_settings/personal_access_tokens", tokenHint: "Crie um personal access token com escopos api e read_repository." },
  { key: "GITLAB_API_URL", label: "API GitLab", section: "codigo", type: "url" },
  { key: "LINEAR_API_KEY", label: "Chave Linear", section: "codigo", type: "password", secret: true, tokenUrl: "https://linear.app/settings/api", tokenHint: "Crie uma personal API key em Settings > API do Linear." },
  { key: "JIRA_BASE_URL", label: "URL Jira", section: "codigo", type: "url" },
  { key: "JIRA_EMAIL", label: "E-mail Jira", section: "codigo", type: "text" },
  { key: "JIRA_API_TOKEN", label: "Token Jira", section: "codigo", type: "password", secret: true, tokenUrl: "https://id.atlassian.com/manage-profile/security/api-tokens", tokenHint: "Use o e-mail da conta e um API token do Atlassian; a senha não funciona." },
  {
    key: "FRED_TEINTINU_URL",
    label: "URL do teintinu-net",
    section: "teintinu",
    type: "url",
    placeholder: "https://net.teintinu.com",
  },
  {
    key: "FRED_TEINTINU_TOKEN",
    label: "Token do teintinu-net",
    section: "teintinu",
    type: "password",
    secret: true,
    tokenUrl: "https://net.teintinu.com",
    tokenHint: "Token de serviço do gerenciador teintinu-net. Use um token só para o Fred quando a API de projetos estiver disponível.",
  },
  { key: "FRED_WORKSPACE_ROOT", label: "Raiz do workspace Git", section: "workspace", type: "text" },
];

const FIELD_BY_KEY = new Map(SETTINGS_FIELDS.map((field) => [field.key, field]));

function keyFrom(material: string): Buffer {
  return scryptSync(material, "fred-settings-v1", 32);
}

export function encryptValues(material: string, values: Record<string, string>): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(material), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(values), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, data]).toString("base64");
}

export function decryptValues(material: string, payload: string): Record<string, string> {
  const raw = Buffer.from(payload, "base64");
  if (raw.length < 29) throw new Error("Payload de configuração inválido.");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const data = raw.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(material), iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  const parsed = JSON.parse(plain) as Record<string, unknown>;
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === "string") values[key] = value;
  }
  return values;
}

function pick(values: Record<string, string>, key: string, fallback: string): string {
  const value = values[key];
  if (value === undefined) return fallback;
  if (value === "__clear__") return "";
  if (value === "") return fallback;
  return value;
}

function setLlm(
  target: LlmProviderConfig,
  values: Record<string, string>,
  prefix: "DEEPSEEK" | "OPENAI" | "GEMINI" | "XAI",
): void {
  target.apiKey = values[`${prefix}_API_KEY`] === "__clear__" ? "" : pick(values, `${prefix}_API_KEY`, target.apiKey);
  target.baseUrl = pick(values, `${prefix}_BASE_URL`, target.baseUrl);
  target.model = pick(values, `${prefix}_MODEL`, target.model);
}

export function applySettings(base: AppConfig, values: Record<string, string>): AppConfig {
  const config: AppConfig = structuredClone(base);
  config.voiceMode =
    pick(values, "FRED_VOICE_MODE", config.voiceMode) === "live" ? "live" : "cascade";
  config.sttProvider = pick(values, "FRED_STT_PROVIDER", config.sttProvider);
  config.ttsProvider = pick(values, "FRED_TTS_PROVIDER", config.ttsProvider);
  config.openhandsUrl = pick(values, "FRED_OPENHANDS_URL", config.openhandsUrl);
  config.openhandsApiKey =
    values.FRED_OPENHANDS_API_KEY === "__clear__"
      ? ""
      : pick(values, "FRED_OPENHANDS_API_KEY", config.openhandsApiKey);
  config.openhandsWorkspace = pick(values, "FRED_OPENHANDS_WORKSPACE", config.openhandsWorkspace);
  config.workspaceRoot = pick(values, "FRED_WORKSPACE_ROOT", config.workspaceRoot);
  config.teintinu.url = pick(values, "FRED_TEINTINU_URL", config.teintinu.url);
  config.teintinu.token =
    values.FRED_TEINTINU_TOKEN === "__clear__"
      ? ""
      : pick(values, "FRED_TEINTINU_TOKEN", config.teintinu.token);

  config.laya.url = pick(values, "LAYA_URL", config.laya.url);
  config.laya.apiKey =
    values.LAYA_API_KEY === "__clear__"
      ? ""
      : pick(values, "LAYA_API_KEY", config.laya.apiKey);
  setLlm(config.llm.deepseek, values, "DEEPSEEK");
  setLlm(config.llm.openai, values, "OPENAI");
  setLlm(config.llm.gemini, values, "GEMINI");
  setLlm(config.llm.grok, values, "XAI");
  config.llmScheduleJson = pick(values, "LLM_SCHEDULE_JSON", config.llmScheduleJson);
  applyProviderKeysJson(config, values.LLM_PROVIDER_KEYS_JSON);

  config.scm.github.token =
    values.GITHUB_TOKEN === "__clear__" ? "" : pick(values, "GITHUB_TOKEN", config.scm.github.token);
  config.scm.github.apiUrl = pick(values, "GITHUB_API_URL", config.scm.github.apiUrl);
  config.githubOAuth.clientId = pick(
    values,
    "GITHUB_OAUTH_CLIENT_ID",
    config.githubOAuth.clientId,
  );
  config.githubOAuth.clientSecret =
    values.GITHUB_OAUTH_CLIENT_SECRET === "__clear__"
      ? ""
      : pick(values, "GITHUB_OAUTH_CLIENT_SECRET", config.githubOAuth.clientSecret);
  config.githubOAuth.callbackUrl = pick(
    values,
    "GITHUB_OAUTH_CALLBACK_URL",
    config.githubOAuth.callbackUrl,
  );
  config.scm.gitlab.token =
    values.GITLAB_TOKEN === "__clear__" ? "" : pick(values, "GITLAB_TOKEN", config.scm.gitlab.token);
  config.scm.gitlab.apiUrl = pick(values, "GITLAB_API_URL", config.scm.gitlab.apiUrl);
  config.issues.linear.apiKey =
    values.LINEAR_API_KEY === "__clear__"
      ? ""
      : pick(values, "LINEAR_API_KEY", config.issues.linear.apiKey);
  config.issues.jira.baseUrl = pick(values, "JIRA_BASE_URL", config.issues.jira.baseUrl);
  config.issues.jira.email = pick(values, "JIRA_EMAIL", config.issues.jira.email);
  config.issues.jira.token =
    values.JIRA_API_TOKEN === "__clear__"
      ? ""
      : pick(values, "JIRA_API_TOKEN", config.issues.jira.token);

  config.voice.openaiSttModel = pick(values, "OPENAI_STT_MODEL", config.voice.openaiSttModel);
  config.voice.geminiSttModel = pick(values, "GEMINI_STT_MODEL", config.voice.geminiSttModel);
  config.voice.grokSttModel = pick(values, "XAI_STT_MODEL", config.voice.grokSttModel);
  config.voice.openaiTtsModel = pick(values, "OPENAI_TTS_MODEL", config.voice.openaiTtsModel);
  config.voice.openaiTtsVoice = pick(values, "OPENAI_TTS_VOICE", config.voice.openaiTtsVoice);
  config.voice.geminiTtsModel = pick(values, "GEMINI_TTS_MODEL", config.voice.geminiTtsModel);
  config.voice.geminiTtsVoice = pick(values, "GEMINI_TTS_VOICE", config.voice.geminiTtsVoice);
  config.voice.geminiLiveModel = pick(values, "GEMINI_LIVE_MODEL", config.voice.geminiLiveModel);
  config.voice.openaiRealtimeModel = pick(values, "OPENAI_REALTIME_MODEL", config.voice.openaiRealtimeModel);
  config.voice.grokVoiceModel = pick(values, "XAI_VOICE_MODEL", config.voice.grokVoiceModel);
  config.voice.grokRealtimeUrl = pick(values, "XAI_REALTIME_URL", config.voice.grokRealtimeUrl);

  return config;
}

function applyProviderKeysJson(config: AppConfig, raw: string | undefined): void {
  if (!raw || raw === "__clear__") return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
  const providers = config.llm as unknown as Record<string, { apiKey: string; baseUrl: string; model: string }>;
  for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
    const provider = providers[id];
    if (!provider || !value || typeof value !== "object" || Array.isArray(value)) continue;
    const entry = value as Record<string, unknown>;
    if (typeof entry.apiKey === "string") provider.apiKey = entry.apiKey;
    if (typeof entry.baseUrl === "string") provider.baseUrl = entry.baseUrl;
    if (typeof entry.model === "string") provider.model = entry.model;
  }
}

export class SettingsService {
  private values: Record<string, string>;

  constructor(
    private readonly store: Store,
    private readonly base: AppConfig,
  ) {
    this.values = this.read();
  }

  private read(): Record<string, string> {
    const payload = this.store.getSetting("secure.config");
    if (!payload) return {};
    try {
      return decryptValues(this.base.secretsKeyMaterial, payload);
    } catch (error) {
      console.error("[fred] configuração gravada não pôde ser lida:", (error as Error).message);
      return {};
    }
  }

  apply(): AppConfig {
    return applySettings(this.base, this.values);
  }

  publicView(): {
    sections: SettingSection[];
    fields: SettingField[];
    values: Record<string, string>;
    configured: Record<string, boolean>;
    overridden: string[];
  } {
    const values: Record<string, string> = {};
    const configured: Record<string, boolean> = {};
    for (const field of SETTINGS_FIELDS) {
      const stored = this.values[field.key];
      if (field.secret) {
        const current = this.effectiveSecret(field.key);
        configured[field.key] = Boolean(current);
        values[field.key] = "";
      } else {
        values[field.key] = stored && stored !== "__clear__" ? stored : this.effectivePlain(field.key);
        configured[field.key] = Boolean(values[field.key]);
      }
    }
    return {
      sections: SETTINGS_SECTIONS,
      fields: SETTINGS_FIELDS,
      values,
      configured,
      overridden: Object.keys(this.values).filter((key) => FIELD_BY_KEY.has(key)),
    };
  }

  private effectivePlain(key: string): string {
    const config = this.apply();
    switch (key) {
      case "FRED_VOICE_MODE":
        return config.voiceMode;
      case "FRED_STT_PROVIDER":
        return config.sttProvider;
      case "FRED_TTS_PROVIDER":
        return config.ttsProvider;
      case "FRED_OPENHANDS_URL":
        return config.openhandsUrl;
      case "FRED_OPENHANDS_WORKSPACE":
        return config.openhandsWorkspace;
      case "FRED_TEINTINU_URL":
        return config.teintinu.url;
      case "FRED_WORKSPACE_ROOT":
        return config.workspaceRoot;
      case "LLM_SCHEDULE_JSON":
        return config.llmScheduleJson;
      case "LAYA_URL":
        return config.laya.url;
      case "DEEPSEEK_BASE_URL":
        return config.llm.deepseek.baseUrl;
      case "DEEPSEEK_MODEL":
        return config.llm.deepseek.model;
      case "OPENAI_BASE_URL":
        return config.llm.openai.baseUrl;
      case "OPENAI_MODEL":
        return config.llm.openai.model;
      case "GEMINI_BASE_URL":
        return config.llm.gemini.baseUrl;
      case "GEMINI_MODEL":
        return config.llm.gemini.model;
      case "XAI_BASE_URL":
        return config.llm.grok.baseUrl;
      case "XAI_MODEL":
        return config.llm.grok.model;
      case "GITHUB_API_URL":
        return config.scm.github.apiUrl;
      case "GITHUB_OAUTH_CLIENT_ID":
        return config.githubOAuth.clientId;
      case "GITHUB_OAUTH_CALLBACK_URL":
        return config.githubOAuth.callbackUrl;
      case "GITLAB_API_URL":
        return config.scm.gitlab.apiUrl;
      case "JIRA_BASE_URL":
        return config.issues.jira.baseUrl;
      case "JIRA_EMAIL":
        return config.issues.jira.email;
      case "OPENAI_STT_MODEL":
        return config.voice.openaiSttModel;
      case "GEMINI_STT_MODEL":
        return config.voice.geminiSttModel;
      case "XAI_STT_MODEL":
        return config.voice.grokSttModel;
      case "OPENAI_TTS_MODEL":
        return config.voice.openaiTtsModel;
      case "OPENAI_TTS_VOICE":
        return config.voice.openaiTtsVoice;
      case "GEMINI_TTS_MODEL":
        return config.voice.geminiTtsModel;
      case "GEMINI_TTS_VOICE":
        return config.voice.geminiTtsVoice;
      case "GEMINI_LIVE_MODEL":
        return config.voice.geminiLiveModel;
      case "OPENAI_REALTIME_MODEL":
        return config.voice.openaiRealtimeModel;
      case "XAI_VOICE_MODEL":
        return config.voice.grokVoiceModel;
      case "XAI_REALTIME_URL":
        return config.voice.grokRealtimeUrl;
      default:
        return "";
    }
  }

  private effectiveSecret(key: string): string {
    const config = this.apply();
    switch (key) {
      case "DEEPSEEK_API_KEY":
        return config.llm.deepseek.apiKey;
      case "OPENAI_API_KEY":
        return config.llm.openai.apiKey;
      case "GEMINI_API_KEY":
        return config.llm.gemini.apiKey;
      case "XAI_API_KEY":
        return config.llm.grok.apiKey;
      case "GITHUB_TOKEN":
        return config.scm.github.token;
      case "GITHUB_OAUTH_CLIENT_SECRET":
        return config.githubOAuth.clientSecret;
      case "GITLAB_TOKEN":
        return config.scm.gitlab.token;
      case "LINEAR_API_KEY":
        return config.issues.linear.apiKey;
      case "JIRA_API_TOKEN":
        return config.issues.jira.token;
      case "FRED_TEINTINU_TOKEN":
        return config.teintinu.token;
      case "LLM_PROVIDER_KEYS_JSON":
        return this.values.LLM_PROVIDER_KEYS_JSON &&
          this.values.LLM_PROVIDER_KEYS_JSON !== "__clear__"
          ? "configurado"
          : "";
      case "LAYA_API_KEY":
        return config.laya.apiKey;
      case "FRED_OPENHANDS_API_KEY":
        return config.openhandsApiKey;
      default:
        return "";
    }
  }

  save(patch: Record<string, unknown>): string[] {
    const next = { ...this.values };
    const changed: string[] = [];
    for (const [key, raw] of Object.entries(patch)) {
      const field = FIELD_BY_KEY.get(key);
      if (!field) continue;
      if (typeof raw !== "string") continue;
      const value = raw.trim();
      if (field.type === "json" && value && value !== "__clear__") {
        try {
          JSON.parse(value);
        } catch {
          throw new Error(`${field.label} não é um JSON válido.`);
        }
      }
      if (value === "") {
        if (field.secret) continue;
        if (next[key] !== undefined) {
          delete next[key];
          changed.push(key);
        }
        continue;
      }
      next[key] = value;
      changed.push(key);
    }
    if (changed.length === 0) return [];
    this.values = next;
    this.store.setSetting("secure.config", encryptValues(this.base.secretsKeyMaterial, next));
    this.store.addEvent(
      "config",
      "Configuração atualizada",
      `${changed.length} campo(s) alterado(s): ${changed.join(", ")}.`,
    );
    return changed;
  }
}
