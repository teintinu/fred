import type { AppConfig, LlmProviderConfig } from "./config";

export class OpenHandsError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

export interface OpenHandsConversation {
  id: string;
  url: string;
}

export interface OpenHandsSync {
  ok: boolean;
  detail: string;
  provider: string;
  model: string;
  at: string;
}

const PROVIDER_IDS = ["deepseek", "openai", "gemini", "grok"] as const;
type LlmProviderId = (typeof PROVIDER_IDS)[number];

export class OpenHandsService {
  private config: AppConfig;
  private provider: LlmProviderId = "deepseek";
  lastSync: OpenHandsSync | null = null;

  constructor(config: AppConfig) {
    this.config = config;
  }

  configure(config: AppConfig, provider = this.provider): void {
    this.config = config;
    if (PROVIDER_IDS.includes(provider as LlmProviderId)) {
      this.provider = provider as LlmProviderId;
    }
  }

  get enabled(): boolean {
    return Boolean(this.config.openhandsUrl && this.config.openhandsApiKey);
  }

  private llm(provider: string): { cfg: LlmProviderConfig; model: string; baseUrl: string } | null {
    const cfg = this.config.llm[provider as LlmProviderId];
    if (!cfg?.apiKey) return null;
    const rawModel = cfg.model.trim();
    const prefix = provider === "gemini" ? "gemini" : provider === "deepseek" ? "deepseek" : "openai";
    const model = rawModel.includes("/") ? rawModel : `${prefix}/${rawModel}`;
    let baseUrl = cfg.baseUrl.replace(/\/+$/, "");
    if (provider === "deepseek" && !/\/v1$/.test(baseUrl)) baseUrl += "/v1";
    return { cfg, model, baseUrl };
  }

  private llmPayload(provider: string): Record<string, unknown> {
    const selected = this.llm(provider);
    if (!selected) {
      throw new OpenHandsError(
        `Provedor ${provider} sem chave para o agente do OpenHands.`,
        "NO_LLM_KEY",
        409,
      );
    }
    return {
      model: selected.model,
      api_key: selected.cfg.apiKey,
      base_url: selected.baseUrl,
      auth_type: "api_key",
      provider_connection_id: null,
      subscription_vendor: null,
    };
  }

  async ensureWorkspace(workspacePath?: string): Promise<boolean> {
    if (!this.config.openhandsUrl || !this.config.openhandsApiKey) return false;
    const origin = new URL(this.config.openhandsUrl).origin;
    const path = (workspacePath || this.config.openhandsWorkspace || "/projects").replace(/\/+$/, "") || "/projects";
    const id = `fred-${path.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(-48) || "projects"}`;
    try {
      const response = await fetch(`${origin}/api/workspaces`, {
        method: "POST",
        headers: {
          "X-Session-API-Key": this.config.openhandsApiKey,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          workspaces: [{ id, name: "Projetos Fred", path }],
        }),
        signal: AbortSignal.timeout(8_000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async configureLlm(provider: string = this.provider): Promise<OpenHandsSync> {
    const at = new Date().toISOString();
    if (!this.config.openhandsUrl || !this.config.openhandsApiKey) {
      return (this.lastSync = {
        ok: false,
        detail: "OpenHands sem URL ou chave de sessão.",
        provider,
        model: "",
        at,
      });
    }
    let llm: Record<string, unknown>;
    try {
      llm = this.llmPayload(provider);
    } catch (error) {
      return (this.lastSync = {
        ok: false,
        detail: (error as Error).message,
        provider,
        model: "",
        at,
      });
    }
    void this.ensureWorkspace();
    try {
      const origin = new URL(this.config.openhandsUrl).origin;
      const headers = {
        "X-Session-API-Key": this.config.openhandsApiKey,
        "content-type": "application/json",
        accept: "application/json",
      };
      const settingsResponse = await fetch(`${origin}/api/settings`, {
        headers,
        signal: AbortSignal.timeout(8_000),
      });
      if (!settingsResponse.ok) {
        return (this.lastSync = {
          ok: false,
          detail: `OpenHands recusou settings: HTTP ${settingsResponse.status}`,
          provider,
          model: String(llm.model),
          at,
        });
      }
      const settings = (await settingsResponse.json()) as {
        agent_settings?: Record<string, unknown>;
      };
      const existing = settings.agent_settings ?? {};
      const merged = {
        ...(typeof existing.llm === "object" && existing.llm
          ? (existing.llm as Record<string, unknown>)
          : {}),
        ...llm,
      };
      const response = await fetch(`${origin}/api/settings`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ agent_settings_diff: { llm: merged } }),
        signal: AbortSignal.timeout(8_000),
      });
      return (this.lastSync = {
        ok: response.ok,
        detail: response.ok
          ? `OpenHands sincronizado com ${provider}/${this.llm(provider)?.cfg.model ?? String(llm.model)}.`
          : `OpenHands recusou o LLM: HTTP ${response.status}`,
        provider,
        model: String(llm.model),
        at,
      });
    } catch (error) {
      return (this.lastSync = {
        ok: false,
        detail: (error as Error).message,
        provider,
        model: String(llm.model),
        at,
      });
    }
  }

  async getConversation(conversationId: string): Promise<{
    id: string;
    execution_status: string;
    title: string;
  } | null> {
    if (!this.config.openhandsUrl || !this.config.openhandsApiKey) return null;
    const origin = new URL(this.config.openhandsUrl).origin;
    try {
      const response = await fetch(`${origin}/api/conversations/${encodeURIComponent(conversationId)}`, {
        headers: {
          "X-Session-API-Key": this.config.openhandsApiKey,
          accept: "application/json",
        },
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) return null;
      const payload = (await response.json()) as {
        id?: unknown;
        execution_status?: unknown;
        title?: unknown;
      };
      if (typeof payload.id !== "string") return null;
      return {
        id: payload.id,
        execution_status: typeof payload.execution_status === "string" ? payload.execution_status : "unknown",
        title: typeof payload.title === "string" ? payload.title : "",
      };
    } catch {
      return null;
    }
  }

  async finalResponse(conversationId: string): Promise<string> {
    if (!this.config.openhandsUrl || !this.config.openhandsApiKey) return "";
    const origin = new URL(this.config.openhandsUrl).origin;
    try {
      const response = await fetch(
        `${origin}/api/conversations/${encodeURIComponent(conversationId)}/agent_final_response`,
        {
          headers: {
            "X-Session-API-Key": this.config.openhandsApiKey,
            accept: "application/json",
          },
          signal: AbortSignal.timeout(8_000),
        },
      );
      if (!response.ok) return "";
      const payload = (await response.json()) as { response?: unknown };
      return typeof payload.response === "string" ? payload.response.trim() : "";
    } catch {
      return "";
    }
  }

  async sendMessage(conversationId: string, text: string, run = true): Promise<void> {
    if (!this.config.openhandsUrl || !this.config.openhandsApiKey) {
      throw new OpenHandsError("OpenHands sem URL ou chave de sessão.", "NOT_CONFIGURED", 409);
    }
    const origin = new URL(this.config.openhandsUrl).origin;
    const response = await fetch(
      `${origin}/api/conversations/${encodeURIComponent(conversationId)}/events`,
      {
        method: "POST",
        headers: {
          "X-Session-API-Key": this.config.openhandsApiKey,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          role: "user",
          content: [{ type: "text", text }],
          run,
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (response.ok) return;
    const detail = (await response.text()).slice(0, 300);
    throw new OpenHandsError(
      `OpenHands não aceitou a mensagem (HTTP ${response.status}): ${detail}`,
      response.status === 409 ? "BUSY" : "SEND_FAILED",
      response.status === 409 ? 409 : 502,
    );
  }

  async createConversation(
    prompt: string,
    provider: string = this.provider,
    workingDir?: string,
    run = true,
  ): Promise<OpenHandsConversation> {
    const workspacePath = (workingDir || this.config.openhandsWorkspace || "/projects").replace(/\/+$/, "") || "/projects";
    void this.ensureWorkspace(workspacePath);
    if (!this.config.openhandsUrl) {
      throw new OpenHandsError("OpenHands sem URL configurada.", "NOT_CONFIGURED", 409);
    }
    if (!this.config.openhandsApiKey) {
      throw new OpenHandsError("OpenHands sem chave de sessão configurada.", "NO_KEY", 409);
    }
    const llm = this.llmPayload(provider);
    const base = new URL(this.config.openhandsUrl);
    const origin = base.origin;
    const headers = {
      "X-Session-API-Key": this.config.openhandsApiKey,
      "content-type": "application/json",
      accept: "application/json",
    };
    const settingsResponse = await fetch(`${origin}/api/settings`, {
      headers,
      signal: AbortSignal.timeout(8_000),
    });
    if (!settingsResponse.ok) {
      throw new OpenHandsError(
        `OpenHands recusou a chave ou o settings (HTTP ${settingsResponse.status}).`,
        "AUTH_OR_SETTINGS",
        502,
      );
    }
    const settings = (await settingsResponse.json()) as {
      agent_settings?: Record<string, unknown>;
    };
    if (!settings.agent_settings) {
      throw new OpenHandsError("OpenHands não devolveu agent_settings.", "INVALID_SETTINGS", 502);
    }
    const agentSettings = {
      ...settings.agent_settings,
      llm: {
        ...(typeof settings.agent_settings.llm === "object" && settings.agent_settings.llm
          ? (settings.agent_settings.llm as Record<string, unknown>)
          : {}),
        ...llm,
      },
    };
    const response = await fetch(`${origin}/api/conversations`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        agent_settings: agentSettings,
        workspace: { working_dir: workspacePath, kind: "LocalWorkspace" },
        initial_message: {
          role: "user",
          content: [{ type: "text", text: prompt }],
          run,
        },
        autotitle: true,
        confirmation_policy: { kind: "NeverConfirm" },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new OpenHandsError(
        `OpenHands não criou a conversa (HTTP ${response.status}): ${text.slice(0, 300)}`,
        "CREATE_FAILED",
        502,
      );
    }
    let payload: { id?: unknown };
    try {
      payload = JSON.parse(text) as { id?: unknown };
    } catch {
      throw new OpenHandsError("OpenHands devolveu resposta inválida.", "INVALID_RESPONSE", 502);
    }
    if (typeof payload.id !== "string" || !payload.id) {
      throw new OpenHandsError("OpenHands não devolveu id da conversa.", "INVALID_RESPONSE", 502);
    }
    const uiBase = this.config.openhandsUrl.replace(/\/+$/, "");
    return { id: payload.id, url: `${uiBase}/conversations/${payload.id}` };
  }
}
