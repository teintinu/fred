export interface GitHubProtectionConfig {
  token: string;
  apiUrl: string;
}

export interface ProtectionResult {
  owner: string;
  repo: string;
  branch: string;
  requiredApprovals: number;
  enforceAdmins: boolean;
  forcePush: boolean;
}

function parseRepo(rootUrl: string): { owner: string; repo: string } | null {
  const match = rootUrl.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
  return match ? { owner: match[1]!, repo: match[2]! } : null;
}

export class GitHubProtection {
  constructor(
    private readonly config: () => GitHubProtectionConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async protect(rootUrl: string, branch = "main"): Promise<ProtectionResult> {
    const repo = parseRepo(rootUrl);
    if (!repo) throw new Error("O workspace ativo não aponta para um repositório GitHub.");
    const current = this.config();
    if (!current.token) throw new Error("GitHub sem token.");
    if (!/^[A-Za-z0-9._/-]+$/.test(branch)) throw new Error("Branch inválida.");
    const response = await this.fetchImpl(
      `${current.apiUrl.replace(/\/+$/, "")}/repos/${repo.owner}/${repo.repo}/branches/${encodeURIComponent(branch)}/protection`,
      {
        method: "PUT",
        headers: {
          authorization: `Bearer ${current.token}`,
          accept: "application/vnd.github+json",
          "content-type": "application/json",
          "user-agent": "fred-app",
        },
        body: JSON.stringify({
          required_status_checks: null,
          enforce_admins: true,
          required_pull_request_reviews: {
            dismiss_stale_reviews: true,
            require_code_owner_reviews: false,
            required_approving_review_count: 1,
          },
          restrictions: null,
          allow_force_pushes: false,
          allow_deletions: false,
          required_conversation_resolution: true,
        }),
        signal: AbortSignal.timeout(20_000),
      },
    );
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      throw new Error(`GitHub recusou a proteção da branch (HTTP ${response.status})${detail ? `: ${detail}` : "."}`);
    }
    return {
      owner: repo.owner,
      repo: repo.repo,
      branch,
      requiredApprovals: 1,
      enforceAdmins: true,
      forcePush: false,
    };
  }
}
