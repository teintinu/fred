export interface GitHubRepoRef {
  owner: string;
  repo: string;
}

export interface GitHubMilestone {
  number: number;
  title: string;
  url: string;
  state: "open" | "closed";
}

export interface GitHubIssue {
  number: number;
  title: string;
  body: string;
  url: string;
  state: "open" | "closed";
  stateReason: string;
  labels: string[];
  milestone: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface GitHubIssuesConfig {
  token: string;
  apiUrl: string;
}

export class GitHubIssuesError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

export function parseGitHubRepo(rootUrl: string): GitHubRepoRef | null {
  const match = rootUrl.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
  if (!match) return null;
  return { owner: match[1]!, repo: match[2]! };
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function mapIssue(row: Record<string, unknown>): GitHubIssue {
  const labels = Array.isArray(row.labels)
    ? row.labels
        .map((label) => (typeof label === "string" ? label : typeof label === "object" && label ? asString((label as Record<string, unknown>).name) : ""))
        .filter(Boolean)
    : [];
  return {
    number: asNumber(row.number) ?? 0,
    title: asString(row.title),
    body: asString(row.body),
    url: asString(row.html_url),
    state: row.state === "closed" ? "closed" : "open",
    stateReason: asString(row.state_reason),
    labels,
    milestone: asNumber((row.milestone as Record<string, unknown> | null)?.number),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

export class GitHubIssues {
  constructor(
    private readonly config: () => GitHubIssuesConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private client(): { token: string; apiUrl: string } {
    const current = this.config();
    if (!current.token) {
      throw new GitHubIssuesError("GitHub sem token para issues.", "NO_TOKEN", 409);
    }
    return {
      token: current.token,
      apiUrl: (current.apiUrl || "https://api.github.com").replace(/\/+$/, ""),
    };
  }

  private async request(
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<Record<string, unknown>> {
    const client = this.client();
    const response = await this.fetchImpl(`${client.apiUrl}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${client.token}`,
        accept: "application/vnd.github+json",
        "content-type": "application/json",
        "user-agent": "fred-app",
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(15_000),
    });
    const text = await response.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }
    if (!response.ok) {
      const detail =
        payload && typeof payload === "object" && typeof (payload as Record<string, unknown>).message === "string"
          ? String((payload as Record<string, unknown>).message)
          : "";
      const code = response.status === 401 ? "UNAUTHORIZED" : response.status === 403 ? "FORBIDDEN" : "GITHUB_ERROR";
      throw new GitHubIssuesError(
        `GitHub recusou a operação (HTTP ${response.status})${detail ? `: ${detail}` : "."}`,
        code,
        response.status,
      );
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new GitHubIssuesError("GitHub devolveu uma resposta inválida.", "INVALID_RESPONSE");
    }
    return payload as Record<string, unknown>;
  }

  private repo(rootUrl: string): GitHubRepoRef {
    const repo = parseGitHubRepo(rootUrl);
    if (!repo) throw new GitHubIssuesError("O workspace ativo não aponta para um repositório GitHub.", "NOT_GITHUB", 409);
    return repo;
  }

  async createMilestone(
    rootUrl: string,
    input: { title: string; description?: string },
  ): Promise<GitHubMilestone> {
    const repo = this.repo(rootUrl);
    const row = await this.request(`/repos/${repo.owner}/${repo.repo}/milestones`, {
      method: "POST",
      body: { title: input.title, description: input.description ?? "" },
    });
    return {
      number: asNumber(row.number) ?? 0,
      title: asString(row.title),
      url: asString(row.html_url),
      state: row.state === "closed" ? "closed" : "open",
    };
  }

  async createIssue(
    rootUrl: string,
    input: { title: string; body: string; labels?: string[]; milestone?: number },
  ): Promise<GitHubIssue> {
    const repo = this.repo(rootUrl);
    const row = await this.request(`/repos/${repo.owner}/${repo.repo}/issues`, {
      method: "POST",
      body: {
        title: input.title,
        body: input.body,
        labels: input.labels ?? [],
        milestone: input.milestone,
      },
    });
    return mapIssue(row);
  }

  async getIssue(rootUrl: string, number: number): Promise<GitHubIssue> {
    const repo = this.repo(rootUrl);
    if (!Number.isInteger(number) || number <= 0) {
      throw new GitHubIssuesError("Número de issue inválido.", "INVALID_ISSUE", 400);
    }
    return mapIssue(await this.request(`/repos/${repo.owner}/${repo.repo}/issues/${number}`));
  }

  async closeIssue(
    rootUrl: string,
    number: number,
    reason: "completed" | "not_planned",
  ): Promise<GitHubIssue> {
    const repo = this.repo(rootUrl);
    if (!Number.isInteger(number) || number <= 0) {
      throw new GitHubIssuesError("Número de issue inválido.", "INVALID_ISSUE", 400);
    }
    return mapIssue(
      await this.request(`/repos/${repo.owner}/${repo.repo}/issues/${number}`, {
        method: "PATCH",
        body: { state: "closed", state_reason: reason },
      }),
    );
  }
}
