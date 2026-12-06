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
      head?: { ref?: string };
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
    };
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
