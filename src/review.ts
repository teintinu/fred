export interface PrRef {
  owner: string;
  repo: string;
  number: number;
  url: string;
}

export interface PrFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch: string;
}

export interface PrInfo {
  title: string;
  state: string;
  draft: boolean;
  merged: boolean;
  mergeable: boolean | null;
  changedFiles: number;
}

export class ReviewError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

export function parsePrUrl(raw: string): PrRef | null {
  try {
    const url = new URL(raw.trim());
    if (url.hostname !== "github.com" && url.hostname !== "www.github.com") return null;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length < 4 || parts[2] !== "pull") return null;
    const number = Number.parseInt(parts[3]!, 10);
    if (!parts[0] || !parts[1] || !Number.isInteger(number) || number <= 0) return null;
    return {
      owner: parts[0],
      repo: parts[1]!.replace(/\.git$/, ""),
      number,
      url: `https://github.com/${parts[0]}/${parts[1]}/pull/${number}`,
    };
  } catch {
    return null;
  }
}

export function summarizeFile(file: PrFile): string {
  const area = (() => {
    const name = file.filename.toLowerCase();
    if (name.includes(".env") || name.includes("docker") || name.includes("deploy")) return "configuração de ambiente";
    if (name.includes("package.json") || name.includes("lock")) return "dependências do projeto";
    if (name.includes("readme") || name.includes("docs/") || name.endsWith(".txt")) return "documentação";
    if (name.includes("test") || name.includes("spec")) return "testes";
    if (name.includes("public/") || name.endsWith(".css") || name.endsWith(".html")) return "interface";
    if (name.includes("store") || name.includes("settings") || name.includes("config")) return "configuração e dados";
    if (name.includes("server") || name.includes("router") || name.includes("provider")) return "servidor e integrações";
    if (name.includes(".github")) return "automação do repositório";
    return "código da aplicação";
  })();
  const change =
    file.status === "added"
      ? `Novo trecho na ${area}`
      : file.status === "removed"
        ? `Remoção na ${area}`
        : file.status === "renamed"
          ? `Renomeação na ${area}`
          : `Alteração na ${area}`;
  const counts: string[] = [];
  if (file.additions > 0) counts.push(`${file.additions} linha(s) adicionada(s)`);
  if (file.deletions > 0) counts.push(`${file.deletions} linha(s) removida(s)`);
  return `${change}: ${counts.join(" e ") || "sem alteração de linhas"}.`;
}

export class GitHubReview {
  constructor(
    private readonly token: string,
    private readonly apiUrl: string,
  ) {}

  private headers(): Record<string, string> {
    if (!this.token) throw new ReviewError("GitHub sem token.", "NO_TOKEN", 409);
    return {
      authorization: `Bearer ${this.token}`,
      accept: "application/vnd.github+json",
      "user-agent": "fred-app",
    };
  }

  async getPull(ref: PrRef): Promise<PrInfo> {
    const response = await fetch(
      `${this.apiUrl.replace(/\/$/, "")}/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}`,
      { headers: this.headers(), signal: AbortSignal.timeout(15_000) },
    );
    if (!response.ok) {
      throw new ReviewError(`GitHub recusou o PR (HTTP ${response.status}).`, "PR_READ_FAILED", 502);
    }
    const data = (await response.json()) as {
      title?: string;
      state?: string;
      draft?: boolean;
      merged?: boolean;
      mergeable?: boolean | null;
      changed_files?: number;
    };
    return {
      title: data.title ?? `PR ${ref.number}`,
      state: data.state ?? "unknown",
      draft: Boolean(data.draft),
      merged: Boolean(data.merged),
      mergeable: data.mergeable ?? null,
      changedFiles: data.changed_files ?? 0,
    };
  }

  async listFiles(ref: PrRef): Promise<PrFile[]> {
    const files: PrFile[] = [];
    for (let page = 1; page <= 20; page += 1) {
      const response = await fetch(
        `${this.apiUrl.replace(/\/$/, "")}/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}/files?per_page=100&page=${page}`,
        { headers: this.headers(), signal: AbortSignal.timeout(20_000) },
      );
      if (!response.ok) {
        throw new ReviewError(`GitHub recusou os arquivos do PR (HTTP ${response.status}).`, "FILES_READ_FAILED", 502);
      }
      const rows = (await response.json()) as Array<{
        filename?: string;
        status?: string;
        additions?: number;
        deletions?: number;
        patch?: string;
      }>;
      if (!Array.isArray(rows) || rows.length === 0) break;
      for (const row of rows) {
        if (!row.filename) continue;
        files.push({
          filename: row.filename,
          status: row.status ?? "modified",
          additions: row.additions ?? 0,
          deletions: row.deletions ?? 0,
          patch: row.patch ?? "",
        });
      }
      if (rows.length < 100) break;
      if (page === 20) {
        throw new ReviewError("O PR tem mudanças demais para revisar com segurança.", "TOO_MANY_FILES", 409);
      }
    }
    return files;
  }

  async merge(ref: PrRef): Promise<{ merged: boolean; message: string }> {
    const response = await fetch(
      `${this.apiUrl.replace(/\/$/, "")}/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}/merge`,
      {
        method: "PUT",
        headers: { ...this.headers(), "content-type": "application/json" },
        body: JSON.stringify({ merge_method: "merge" }),
        signal: AbortSignal.timeout(20_000),
      },
    );
    const text = await response.text();
    if (!response.ok) {
      throw new ReviewError(
        `GitHub não fez o merge (HTTP ${response.status}): ${text.slice(0, 240)}`,
        "MERGE_FAILED",
        502,
      );
    }
    return { merged: true, message: text.slice(0, 240) };
  }
}
