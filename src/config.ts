import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";

export type AppEnv = "development" | "production";

export type VoiceMode = "cascade" | "live";

export interface LlmProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

export interface AppConfig {
  env: AppEnv;
  host: string;
  port: number;
  dataDir: string;
  publicDir: string;
  version: string;
  accessCode: string;
  sessionSecret: string;
  sessionTtlDays: number;
  publicOrigin: string;
  openhandsUrl: string;
  openhandsApiKey: string;
  openhandsWorkspace: string;
  githubOAuth: {
    clientId: string;
    clientSecret: string;
    callbackUrl: string;
    scopes: string;
  };
  workspaceRoot: string;
  uploadsDir: string;
  maxUploadMb: number;
  secretsKeyMaterial: string;
  voiceMode: VoiceMode;
  sttProvider: string;
  ttsProvider: string;
  llmScheduleJson: string;
  laya: { url: string; apiKey: string };
  teintinu: { url: string; token: string };
  voice: {
    geminiLiveModel: string;
    openaiRealtimeModel: string;
    grokVoiceModel: string;
    grokRealtimeUrl: string;
    openaiSttModel: string;
    geminiSttModel: string;
    grokSttModel: string;
    openaiTtsModel: string;
    openaiTtsVoice: string;
    geminiTtsModel: string;
    geminiTtsVoice: string;
  };
  llm: {
    deepseek: LlmProviderConfig;
    openai: LlmProviderConfig;
    gemini: LlmProviderConfig;
    grok: LlmProviderConfig;
  };
  scm: {
    github: { token: string; apiUrl: string };
    gitlab: { token: string; apiUrl: string };
  };
  issues: {
    linear: { apiKey: string };
    jira: { baseUrl: string; email: string; token: string };
  };
}

function envString(name: string, fallback = ""): string {
  const value = process.env[name];
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : fallback;
}

function envInt(name: string, fallback: number): number {
  const raw = envString(name);
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function isProduction(): boolean {
  return envString("NODE_ENV") === "production" || envString("FRED_ENV") === "production";
}

export function resolvePublicDir(): string {
  const explicit = envString("FRED_PUBLIC_DIR");
  if (explicit && existsSync(explicit)) return resolve(explicit);
  const local = join(process.cwd(), "public");
  if (existsSync(local)) return local;
  const adjacent = join(import.meta.dir, "public");
  if (existsSync(adjacent)) return adjacent;
  return local;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const env = isProduction() ? "production" : "development";
  const dataDir = resolve(envString("DATA_DIR", join(process.cwd(), "data")));
  mkdirSync(dataDir, { recursive: true });
  const uploadsDir = join(dataDir, "uploads");
  mkdirSync(uploadsDir, { recursive: true });

  const accessCode = envString("FRED_ACCESS_CODE", env === "production" ? "" : "fred-dev");
  const providedSecret = envString("FRED_SESSION_SECRET");
  const sessionSecret = providedSecret || randomBytes(32).toString("hex");

  const config: AppConfig = {
    env,
    host: envString("HOST", env === "production" ? "0.0.0.0" : "127.0.0.1"),
    port: envInt("PORT", 17010),
    dataDir,
    publicDir: resolvePublicDir(),
    version: envString("APP_VERSION", "v0.4.0-dev"),
    accessCode,
    sessionSecret,
    sessionTtlDays: envInt("FRED_SESSION_TTL_DAYS", 30),
    publicOrigin: envString("FRED_PUBLIC_ORIGIN", ""),
    openhandsUrl: envString("FRED_OPENHANDS_URL"),
    openhandsApiKey: envString("FRED_OPENHANDS_API_KEY"),
    openhandsWorkspace: envString("FRED_OPENHANDS_WORKSPACE", "/projects"),
    githubOAuth: {
      clientId: envString("GITHUB_OAUTH_CLIENT_ID"),
      clientSecret: envString("GITHUB_OAUTH_CLIENT_SECRET"),
      callbackUrl: envString("GITHUB_OAUTH_CALLBACK_URL"),
      scopes: envString(
        "GITHUB_OAUTH_SCOPES",
        "read:user user:email repo project read:org",
      ),
    },
    workspaceRoot: envString("FRED_WORKSPACE_ROOT", join(process.cwd(), "workspace")),
    uploadsDir,
    maxUploadMb: envInt("FRED_MAX_UPLOAD_MB", 25),
    secretsKeyMaterial: envString("FRED_SECRETS_KEY") || sessionSecret,
    voiceMode: envString("FRED_VOICE_MODE", "cascade") === "live" ? "live" : "cascade",
    sttProvider: envString("FRED_STT_PROVIDER", "browser"),
    ttsProvider: envString("FRED_TTS_PROVIDER", "browser"),
    llmScheduleJson: envString("LLM_SCHEDULE_JSON"),
    laya: {
      url: envString("LAYA_URL"),
      apiKey: envString("LAYA_API_KEY"),
    },
    teintinu: {
      url: envString("FRED_TEINTINU_URL", "https://net.teintinu.com"),
      token: envString("FRED_TEINTINU_TOKEN"),
    },
    voice: {
      geminiLiveModel: envString("GEMINI_LIVE_MODEL", "gemini-2.5-flash-native-audio-preview-09-2025"),
      openaiRealtimeModel: envString("OPENAI_REALTIME_MODEL", "gpt-realtime"),
      grokVoiceModel: envString("XAI_VOICE_MODEL", "grok-voice-latest"),
      grokRealtimeUrl: envString("XAI_REALTIME_URL", "wss://api.x.ai/v1/realtime"),
      openaiSttModel: envString("OPENAI_STT_MODEL", "gpt-4o-transcribe"),
      geminiSttModel: envString("GEMINI_STT_MODEL", "gemini-2.5-flash"),
      grokSttModel: envString("XAI_STT_MODEL", "grok-voice-transcribe"),
      openaiTtsModel: envString("OPENAI_TTS_MODEL", "gpt-4o-mini-tts"),
      openaiTtsVoice: envString("OPENAI_TTS_VOICE", "alloy"),
      geminiTtsModel: envString("GEMINI_TTS_MODEL", "gemini-2.5-flash-preview-tts"),
      geminiTtsVoice: envString("GEMINI_TTS_VOICE", "Kore"),
    },
    llm: {
      deepseek: {
        apiKey: envString("DEEPSEEK_API_KEY"),
        baseUrl: envString("DEEPSEEK_BASE_URL", "https://api.deepseek.com"),
        model: envString("DEEPSEEK_MODEL", "deepseek-chat"),
      },
      openai: {
        apiKey: envString("OPENAI_API_KEY"),
        baseUrl: envString("OPENAI_BASE_URL", "https://api.openai.com/v1"),
        model: envString("OPENAI_MODEL", "gpt-4.1-mini"),
      },
      gemini: {
        apiKey: envString("GEMINI_API_KEY"),
        baseUrl: envString("GEMINI_BASE_URL", "https://generativelanguage.googleapis.com/v1beta"),
        model: envString("GEMINI_MODEL", "gemini-2.5-flash"),
      },
      grok: {
        apiKey: envString("XAI_API_KEY"),
        baseUrl: envString("XAI_BASE_URL", "https://api.x.ai/v1"),
        model: envString("XAI_MODEL", "grok-4-fast"),
      },
    },
    scm: {
      github: {
        token: envString("GITHUB_TOKEN"),
        apiUrl: envString("GITHUB_API_URL", "https://api.github.com"),
      },
      gitlab: {
        token: envString("GITLAB_TOKEN"),
        apiUrl: envString("GITLAB_API_URL", "https://gitlab.com/api/v4"),
      },
    },
    issues: {
      linear: { apiKey: envString("LINEAR_API_KEY") },
      jira: {
        baseUrl: envString("JIRA_BASE_URL"),
        email: envString("JIRA_EMAIL"),
        token: envString("JIRA_API_TOKEN"),
      },
    },
  };

  if (config.env === "production" && !config.accessCode) {
    throw new Error(
      "FRED_ACCESS_CODE é obrigatório em produção. Defina o código do dono no Secret fred-env.",
    );
  }
  if (config.env === "production" && !providedSecret) {
    throw new Error(
      "FRED_SESSION_SECRET é obrigatório em produção. Defina a chave de sessão no Secret fred-env.",
    );
  }

  return { ...config, ...overrides };
}
