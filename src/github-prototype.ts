export interface GitHubPrototypeConfig {
  token: string;
  apiUrl: string;
}

export interface PublishedPrototype {
  prUrl: string;
  branch: string;
  path: string;
  note: string;
}

function parseRepo(rootUrl: string): { owner: string; repo: string } | null {
  const match = rootUrl.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
  return match ? { owner: match[1]!, repo: match[2]! } : null;
}

function parsePr(prUrl: string): { owner: string; repo: string; number: number } | null {
  const match = prUrl.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/i);
  return match ? { owner: match[1]!, repo: match[2]!, number: Number(match[3]) } : null;
}

export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "feature";
}

export class GitHubPrototypePublisher {
  constructor(
    private readonly config: () => GitHubPrototypeConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private client() {
    const current = this.config();
    if (!current.token) throw new Error("GitHub sem token para publicar o protótipo.");
    return { token: current.token, apiUrl: (current.apiUrl || "https://api.github.com").replace(/\/+$/, "") };
  }

  private async request(path: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
    const client = this.client();
    return this.fetchImpl(`${client.apiUrl}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${client.token}`,
        accept: "application/vnd.github+json",
        "content-type": "application/json",
        "user-agent": "fred-app",
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(20_000),
    });
  }

  async publish(input: {
    rootUrl: string;
    path: string;
    html: string;
    branch: string;
    title: string;
    body: string;
    draft?: boolean;
  }): Promise<PublishedPrototype> {
    const repo = parseRepo(input.rootUrl);
    if (!repo) throw new Error("O workspace ativo não aponta para um repositório GitHub.");
    const base = `/repos/${repo.owner}/${repo.repo}`;
    const branchResponse = await this.request(`${base}/git/ref/heads/main`);
    if (!branchResponse.ok) throw new Error(`GitHub não devolveu a ref de main (HTTP ${branchResponse.status}).`);
    const branchPayload = (await branchResponse.json()) as { object?: { sha?: string } };
    const mainSha = branchPayload.object?.sha;
    if (!mainSha) throw new Error("GitHub não devolveu o SHA de main.");

    const createBranch = await this.request(`${base}/git/refs`, {
      method: "POST",
      body: { ref: `refs/heads/${input.branch}`, sha: mainSha },
    });
    if (!createBranch.ok && createBranch.status !== 422) {
      throw new Error(`GitHub não criou a branch do protótipo (HTTP ${createBranch.status}).`);
    }

    const existing = await this.request(
      `${base}/contents/${input.path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(input.branch)}`,
    );
    let sha = "";
    if (existing.ok) {
      const payload = (await existing.json()) as { sha?: string };
      sha = typeof payload.sha === "string" ? payload.sha : "";
    } else if (existing.status !== 404) {
      throw new Error(`GitHub não leu o arquivo do protótipo (HTTP ${existing.status}).`);
    }

    const put = await this.request(
      `${base}/contents/${input.path.split("/").map(encodeURIComponent).join("/")}`,
      {
        method: "PUT",
        body: {
          message: `prototype: ${input.title}`,
          content: Buffer.from(input.html, "utf8").toString("base64"),
          branch: input.branch,
          ...(sha ? { sha } : {}),
        },
      },
    );
    if (!put.ok) throw new Error(`GitHub não gravou o protótipo (HTTP ${put.status}).`);

    const head = `${repo.owner}:${input.branch}`;
    const pulls = await this.request(`${base}/pulls?state=open&head=${encodeURIComponent(head)}`);
    if (pulls.ok) {
      const rows = (await pulls.json()) as Array<{ html_url?: string }>;
      if (rows[0]?.html_url) {
        return { prUrl: rows[0].html_url, branch: input.branch, path: input.path, note: "PR reutilizado." };
      }
    }
    const pr = await this.request(`${base}/pulls`, {
      method: "POST",
      body: {
        title: input.title,
        head: input.branch,
        base: "main",
        draft: input.draft ?? true,
        body: input.body,
      },
    });
    if (!pr.ok) throw new Error(`GitHub não abriu o PR do protótipo (HTTP ${pr.status}).`);
    const prPayload = (await pr.json()) as { html_url?: string };
    if (typeof prPayload.html_url !== "string") throw new Error("GitHub não devolveu a URL do PR do protótipo.");
    return { prUrl: prPayload.html_url, branch: input.branch, path: input.path, note: "" };
  }

  async updateFile(input: {
    rootUrl: string;
    path: string;
    html: string;
    branch: string;
    message: string;
  }): Promise<void> {
    const repo = parseRepo(input.rootUrl);
    if (!repo) throw new Error("O workspace ativo não aponta para um repositório GitHub.");
    const base = `/repos/${repo.owner}/${repo.repo}`;
    const response = await this.request(
      `${base}/contents/${input.path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(input.branch)}`,
    );
    if (!response.ok) throw new Error(`GitHub não leu o protótipo para atualizar (HTTP ${response.status}).`);
    const payload = (await response.json()) as { sha?: string };
    if (!payload.sha) throw new Error("GitHub não devolveu o SHA do protótipo.");
    const put = await this.request(
      `${base}/contents/${input.path.split("/").map(encodeURIComponent).join("/")}`,
      {
        method: "PUT",
        body: {
          message: input.message,
          content: Buffer.from(input.html, "utf8").toString("base64"),
          branch: input.branch,
          sha: payload.sha,
        },
      },
    );
    if (!put.ok) throw new Error(`GitHub não atualizou o protótipo (HTTP ${put.status}).`);
  }

  async putFile(input: {
    rootUrl: string;
    path: string;
    html: string;
    branch: string;
    message: string;
  }): Promise<void> {
    const repo = parseRepo(input.rootUrl);
    if (!repo) throw new Error("O workspace ativo não aponta para um repositório GitHub.");
    const base = `/repos/${repo.owner}/${repo.repo}`;
    const existing = await this.request(
      `${base}/contents/${input.path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(input.branch)}`,
    );
    let sha = "";
    if (existing.ok) {
      const payload = (await existing.json()) as { sha?: string };
      sha = typeof payload.sha === "string" ? payload.sha : "";
    } else if (existing.status !== 404) {
      throw new Error(`GitHub não leu o arquivo (HTTP ${existing.status}).`);
    }
    const put = await this.request(
      `${base}/contents/${input.path.split("/").map(encodeURIComponent).join("/")}`,
      {
        method: "PUT",
        body: {
          message: input.message,
          content: Buffer.from(input.html, "utf8").toString("base64"),
          branch: input.branch,
          ...(sha ? { sha } : {}),
        },
      },
    );
    if (!put.ok) throw new Error(`GitHub não gravou o arquivo (HTTP ${put.status}).`);
  }

  async markReady(prUrl: string): Promise<void> {
    const parsed = parsePr(prUrl);
    if (!parsed) throw new Error("URL de PR inválida.");
    const response = await this.request(`/repos/${parsed.owner}/${parsed.repo}/pulls/${parsed.number}/ready_for_review`, {
      method: "POST",
    });
    if (!response.ok) throw new Error(`GitHub não marcou o PR como pronto (HTTP ${response.status}).`);
  }
}
