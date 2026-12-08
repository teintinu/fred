export interface DhRun {
  id: string;
  status: "queued" | "running" | "done" | "error";
  response: string;
  error: string;
}

export class DhClient {
  constructor(private readonly url: string, private readonly token: string) {}

  private async request(path: string, init: RequestInit = {}): Promise<unknown> {
    if (!this.token) throw new Error("DH_TOKEN não configurado no Fred.");
    const response = await fetch(`${this.url.replace(/\/+$/, "")}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.token}`,
        "content-type": "application/json",
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await response.json()) as Record<string, unknown>;
    if (!response.ok) throw new Error(String(data.error || `DH HTTP ${response.status}`));
    return data;
  }

  async start(input: { workspace: string; sessionId: string; prompt: string; skill: string }): Promise<string> {
    const data = (await this.request("/v1/runs", {
      method: "POST",
      body: JSON.stringify(input),
    })) as { runId?: string };
    if (!data.runId) throw new Error("DH não devolveu runId.");
    return data.runId;
  }

  async get(runId: string): Promise<DhRun> {
    return (await this.request(`/v1/runs/${encodeURIComponent(runId)}`)) as DhRun;
  }
}
