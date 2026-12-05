import type { AppConfig } from "./config";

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

export class OpenHandsService {
  private config: AppConfig;

  constructor(config: AppConfig) {
    this.config = config;
  }

  configure(config: AppConfig): void {
    this.config = config;
  }

  get enabled(): boolean {
    return Boolean(this.config.openhandsUrl && this.config.openhandsApiKey);
  }

  async configureLlm(): Promise<{ ok: boolean; detail: string }> {
    if (!this.config.openhandsUrl || !this.config.openhandsApiKey) {
      return { ok: false, detail: "OpenHands sem URL ou chave de sessão." };
    }
    if (!this.config.llm.deepseek.apiKey) {
      return { ok: false, detail: "DeepSeek sem chave." };
    }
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
      if (!settingsResponse.ok) return { ok: false, detail: `HTTP ${settingsResponse.status}` };
      const settings = (await settingsResponse.json()) as {
        agent_settings?: Record<string, unknown>;
      };
      const existing = settings.agent_settings ?? {};
      const llm = {
        ...(typeof existing.llm === "object" && existing.llm
          ? (existing.llm as Record<string, unknown>)
          : {}),
        model: "deepseek/deepseek-chat",
        api_key: this.config.llm.deepseek.apiKey,
        base_url: "https://api.deepseek.com/v1",
        auth_type: "api_key",
        provider_connection_id: null,
        subscription_vendor: null,
      };
      const response = await fetch(`${origin}/api/settings`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ agent_settings_diff: { llm } }),
        signal: AbortSignal.timeout(8_000),
      });
      return {
        ok: response.ok,
        detail: response.ok ? "LLM do OpenHands configurado com DeepSeek." : `HTTP ${response.status}`,
      };
    } catch (error) {
      return { ok: false, detail: (error as Error).message };
    }
  }

  async createConversation(prompt: string): Promise<OpenHandsConversation> {
    if (!this.config.openhandsUrl) {
      throw new OpenHandsError("OpenHands sem URL configurada.", "NOT_CONFIGURED", 409);
    }
    if (!this.config.openhandsApiKey) {
      throw new OpenHandsError("OpenHands sem chave de sessão configurada.", "NO_KEY", 409);
    }
    if (!this.config.llm.deepseek.apiKey) {
      throw new OpenHandsError("DeepSeek sem chave para o agente do OpenHands.", "NO_LLM_KEY", 409);
    }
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
        model: "deepseek/deepseek-chat",
        api_key: this.config.llm.deepseek.apiKey,
        base_url: "https://api.deepseek.com/v1",
        auth_type: "api_key",
        provider_connection_id: null,
        subscription_vendor: null,
      },
    };
    const response = await fetch(`${origin}/api/conversations`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        agent_settings: agentSettings,
        workspace: { working_dir: this.config.openhandsWorkspace, kind: "LocalWorkspace" },
        initial_message: {
          role: "user",
          content: [{ type: "text", text: prompt }],
          run: true,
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
