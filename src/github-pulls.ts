export interface OpenPullRequest {
  number: number;
  title: string;
  url: string;
  draft: boolean;
  baseRef: string;
  headRef: string;
  author: string;
  updatedAt: string;
  dependsOn: number[];
}

export interface PullRequestState {
  number: number;
  url: string;
  title: string;
  state: "open" | "closed";
  merged: boolean;
  draft: boolean;
  baseRef: string;
  headRef: string;
  headSha: string;
  mergeable: boolean | null;
  mergeStateStatus: string;
}

export interface PullRequestChecks {
  state: "success" | "pending" | "failure" | "unknown";
  total: number;
  detail: string;
}

export interface PullRequestSummary {
  configured: boolean;
  repo: string;
  branch: string;
  pullRequests: OpenPullRequest[];
  open: number;
  drafts: number;
  error: string;
}

function parseRepo(url: string): { owner: string; repo: string } | null {
  const match = url.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
  if (!match) return null;
  return { owner: match[1]!, repo: match[2]! };
}

export class GitHubPullsService {
  private cache = new Map<string, { at: number; summary: PullRequestSummary }>();

  constructor(
    private readonly config: () => { token: string; apiUrl: string },
  ) {}

  async pullRequest(prUrl: string): Promise<PullRequestState> {
    const match = prUrl.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)(?:[/?#].*)?$/i);
    if (!match) throw new Error("URL de PR inválida.");
    const current = this.config();
    if (!current.token) throw new Error("GitHub sem token.");
    const response = await fetch(
      `${current.apiUrl.replace(/\/+$/, "")}/repos/${match[1]}/${match[2]}/pulls/${match[3]}`,
      {
        headers: {
          authorization: `Bearer ${current.token}`,
          accept: "application/vnd.github+json",
          "user-agent": "fred-app",
        },
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (!response.ok) throw new Error(`GitHub recusou o PR (HTTP ${response.status}).`);
    const row = (await response.json()) as {
      number?: number;
      html_url?: string;
      title?: string;
      state?: string;
      merged?: boolean;
      draft?: boolean;
      base?: { ref?: string };
      head?: { ref?: string; sha?: string };
      mergeable?: boolean | null;
      mergeable_state?: string;
    };
    return {
      number: Number(row.number) || Number(match[3]),
      url: row.html_url ?? prUrl,
      title: row.title ?? "",
      state: row.state === "closed" ? "closed" : "open",
      merged: Boolean(row.merged),
      draft: Boolean(row.draft),
      baseRef: row.base?.ref ?? "",
      headRef: row.head?.ref ?? "",
      headSha: row.head?.sha ?? "",
      mergeable: typeof row.mergeable === "boolean" ? row.mergeable : null,
      mergeStateStatus: row.mergeable_state ?? "",
    };
  }

  private prParts(prUrl: string): { owner: string; repo: string; number: number } {
    const match = prUrl.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)(?:[/?#].*)?$/i);
    if (!match) throw new Error("URL de PR inválida.");
    return { owner: match[1]!, repo: match[2]!, number: Number(match[3]) };
  }

  private async github(path: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
    const current = this.config();
    if (!current.token) throw new Error("GitHub sem token.");
    return fetch(`${current.apiUrl.replace(/\/+$/, "")}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${current.token}`,
        accept: "application/vnd.github+json",
        "content-type": "application/json",
        "user-agent": "fred-app",
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(20_000),
    });
  }

  async checks(prUrl: string): Promise<PullRequestChecks> {
    const pr = await this.pullRequest(prUrl);
    if (!pr.headSha) return { state: "unknown", total: 0, detail: "SHA da cabeça do PR desconhecido." };
    const parts = this.prParts(prUrl);
    const base = `/repos/${parts.owner}/${parts.repo}/commits/${pr.headSha}`;
    let total = 0;
    let pending = false;
    let failure = false;
    try {
      const runs = await this.github(`${base}/check-runs?per_page=100`);
      if (runs.ok) {
        const payload = (await runs.json()) as { check_runs?: Array<{ status?: string; conclusion?: string }> };
        for (const run of payload.check_runs ?? []) {
          total += 1;
          if (run.status !== "completed") {
            pending = true;
            continue;
          }
          if (!["success", "neutral", "skipped"].includes(run.conclusion ?? "")) failure = true;
        }
      }
    } catch {
      pending = true;
    }
    try {
      const status = await this.github(`${base}/status`);
      if (status.ok) {
        const payload = (await status.json()) as { state?: string; statuses?: unknown[] };
        total += Array.isArray(payload.statuses) ? payload.statuses.length : 0;
        if (payload.state === "failure" || payload.state === "error") failure = true;
        else if (payload.state === "pending") pending = true;
      }
    } catch {
      pending = true;
    }
    if (failure) return { state: "failure", total, detail: "Há check com falha." };
    if (pending || total === 0) return { state: pending ? "pending" : "unknown", total, detail: pending ? "Checks ainda em andamento." : "Nenhum check encontrado." };
    return { state: "success", total, detail: `${total} check(s) verdes.` };
  }

  async updateBranch(prUrl: string): Promise<void> {
    const pr = this.prParts(prUrl);
    const response = await this.github(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.number}/update-branch`, {
      method: "PUT",
      body: {},
    });
    if (!response.ok) throw new Error(`GitHub não atualizou a branch (HTTP ${response.status}).`);
  }

  async comment(prUrl: string, body: string): Promise<void> {
    const pr = this.prParts(prUrl);
    const response = await this.github(`/repos/${pr.owner}/${pr.repo}/issues/${pr.number}/comments`, {
      method: "POST",
      body: { body },
    });
    if (!response.ok) throw new Error(`GitHub não comentou no PR (HTTP ${response.status}).`);
  }

  async merge(prUrl: string, method: "squash" | "merge" | "rebase" = "squash"): Promise<{ merged: boolean; message: string; sha: string }> {
    const pr = this.prParts(prUrl);
    const response = await this.github(`/repos/${pr.owner}/${pr.repo}/pulls/${pr.number}/merge`, {
      method: "PUT",
      body: { merge_method: method },
    });
    const payload = (await response.json().catch(() => ({}))) as { merged?: boolean; message?: string; sha?: string };
    if (!response.ok || !payload.merged) {
      throw new Error(payload.message || `GitHub não mergeou o PR (HTTP ${response.status}).`);
    }
    return { merged: true, message: payload.message ?? "", sha: payload.sha ?? "" };
  }

  async summary(rootUrl: string, branch: string): Promise<PullRequestSummary> {
    const repo = parseRepo(rootUrl);
    const current = this.config();
    if (!repo) {
      return {
        configured: Boolean(current.token),
        repo: rootUrl,
        branch,
        pullRequests: [],
        open: 0,
        drafts: 0,
        error: "Remoto não é GitHub.",
      };
    }
    const key = `${repo.owner}/${repo.repo}`;
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.at < 30_000) {
      return { ...cached.summary, branch };
    }
    if (!current.token) {
      return {
        configured: false,
        repo: key,
        branch,
        pullRequests: [],
        open: 0,
        drafts: 0,
        error: "GitHub sem token.",
      };
    }
    try {
      const response = await fetch(
        `${current.apiUrl.replace(/\/+$/, "")}/repos/${repo.owner}/${repo.repo}/pulls?state=open&per_page=100`,
        {
          headers: {
            authorization: `Bearer ${current.token}`,
            accept: "application/vnd.github+json",
            "user-agent": "fred-app",
          },
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (!response.ok) {
        return {
          configured: true,
          repo: key,
          branch,
          pullRequests: [],
          open: 0,
          drafts: 0,
          error: `GitHub recusou a lista de PRs (HTTP ${response.status}).`,
        };
      }
      const rows = (await response.json()) as Array<{
        number?: number;
        title?: string;
        html_url?: string;
        draft?: boolean;
        base?: { ref?: string };
        head?: { ref?: string };
        user?: { login?: string };
        updated_at?: string;
      }>;
      const base = Array.isArray(rows)
        ? rows
            .filter((row) => Number.isInteger(row.number))
            .map((row) => ({
              number: row.number!,
              title: row.title ?? "",
              url: row.html_url ?? "",
              draft: Boolean(row.draft),
              baseRef: row.base?.ref ?? "",
              headRef: row.head?.ref ?? "",
              author: row.user?.login ?? "",
              updatedAt: row.updated_at ?? "",
              dependsOn: [] as number[],
            }))
        : [];
      const byHead = new Map(base.map((pull) => [pull.headRef, pull.number]));
      for (const pull of base) {
        const dependency = byHead.get(pull.baseRef);
        if (dependency && dependency !== pull.number) pull.dependsOn = [dependency];
      }
      const summary: PullRequestSummary = {
        configured: true,
        repo: key,
        branch,
        pullRequests: base.sort((a, b) => b.number - a.number),
        open: base.length,
        drafts: base.filter((pull) => pull.draft).length,
        error: "",
      };
      this.cache.set(key, { at: Date.now(), summary });
      return summary;
    } catch (error) {
      return {
        configured: true,
        repo: key,
        branch,
        pullRequests: [],
        open: 0,
        drafts: 0,
        error: (error as Error).message.slice(0, 160),
      };
    }
  }

  formatForPrompt(summary: PullRequestSummary): string {
    if (!summary.configured || summary.error) {
      return `PULL REQUESTS: ${summary.error || "não consultados"}.`;
    }
    const lines = summary.pullRequests.map((pull) => {
      const dependency = pull.dependsOn.length
        ? ` · depende de ${pull.dependsOn.map((number) => `#${number}`).join(", ")}`
        : "";
      return `#${pull.number} · ${pull.draft ? "draft" : "aberto"} · base ${pull.baseRef || "?"} · head ${pull.headRef || "?"}${dependency} · ${pull.title}`;
    });
    return [
      `PULL REQUESTS ABERTOS: ${summary.open} (${summary.drafts} em draft) no repositório ${summary.repo}.`,
      ...lines,
    ].join("\n");
  }
}
