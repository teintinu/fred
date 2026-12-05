import { basename } from "node:path";
import { spawnSync } from "node:child_process";

export interface DiffLine {
  kind: "add" | "del" | "ctx" | "hunk";
  text: string;
}

export interface DiffFile {
  path: string;
  additions: number;
  deletions: number;
  lines: DiffLine[];
}

export interface RepoDiff {
  repo: string;
  branch: string;
  summary: string;
  files: DiffFile[];
}

export interface DiffSnapshot {
  source: "git" | "empty";
  branch: string;
  updatedAt: string;
  repos: RepoDiff[];
}

export interface MetricPoint {
  label: string;
  value: number;
}

export interface Metric {
  id: string;
  label: string;
  unit: string;
  description: string;
  points: MetricPoint[];
}

export function listMetrics(): Metric[] {
  return [];
}

export function findMetric(query: string): Metric | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return null;
  const metrics = listMetrics();
  return (
    metrics.find((metric) => metric.label.toLowerCase() === needle) ??
    metrics.find((metric) => metric.id === needle) ??
    metrics.find((metric) => metric.label.toLowerCase().includes(needle)) ??
    null
  );
}

function parseUnifiedDiff(raw: string, repo: string, branch: string): RepoDiff {
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;

  for (const line of raw.split("\n")) {
    if (line.startsWith("diff --git ")) {
      const match = line.match(/ b\/(.+)$/);
      current = { path: match?.[1] ?? line, additions: 0, deletions: 0, lines: [] };
      files.push(current);
      continue;
    }
    if (!current) continue;
    if (line.startsWith("@@")) {
      current.lines.push({ kind: "hunk", text: line });
      continue;
    }
    if (line.startsWith("+") && !line.startsWith("+++")) {
      current.additions += 1;
      current.lines.push({ kind: "add", text: line });
      continue;
    }
    if (line.startsWith("-") && !line.startsWith("---")) {
      current.deletions += 1;
      current.lines.push({ kind: "del", text: line });
      continue;
    }
    if (current.lines.length > 0) current.lines.push({ kind: "ctx", text: line });
  }

  const visible = files.filter((file) => file.lines.length > 0);
  const additions = visible.reduce((total, file) => total + file.additions, 0);
  const deletions = visible.reduce((total, file) => total + file.deletions, 0);
  return {
    repo,
    branch,
    summary: `${visible.length} arquivo(s) alterado(s), +${additions} / -${deletions}.`,
    files: visible,
  };
}

export function loadDiff(workspaceRoot: string, branchHint = "workspace"): DiffSnapshot {
  const emptySnapshot: DiffSnapshot = {
    source: "empty",
    branch: "",
    updatedAt: new Date().toISOString(),
    repos: [],
  };

  try {
    const gitDir = spawnSync("git", ["-C", workspaceRoot, "rev-parse", "--git-dir"], {
      encoding: "utf8",
      timeout: 3_000,
    });
    if (gitDir.status !== 0) return emptySnapshot;

    const branchResult = spawnSync("git", ["-C", workspaceRoot, "rev-parse", "--abbrev-ref", "HEAD"], {
      encoding: "utf8",
      timeout: 3_000,
    });
    const status = spawnSync("git", ["-C", workspaceRoot, "status", "--porcelain"], {
      encoding: "utf8",
      timeout: 5_000,
    });
    const diff = spawnSync(
      "git",
      ["-C", workspaceRoot, "diff", "--no-color", "--unified=2"],
      { encoding: "utf8", timeout: 8_000, maxBuffer: 2_000_000 },
    );
    if (diff.status !== 0 || !status.stdout.trim()) {
      return {
        source: "git",
        branch: branchResult.stdout.trim() || branchHint,
        updatedAt: new Date().toISOString(),
        repos: [],
      };
    }
    const repo = basename(workspaceRoot) || "workspace";
    const parsed = parseUnifiedDiff(diff.stdout, repo, branchResult.stdout.trim() || branchHint);
    if (parsed.files.length === 0) {
      const untracked = spawnSync("git", ["-C", workspaceRoot, "ls-files", "--others", "--exclude-standard"], {
        encoding: "utf8",
        timeout: 5_000,
      });
      const names = untracked.stdout
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 20);
      if (names.length === 0) {
        return {
          source: "git",
          branch: branchResult.stdout.trim() || branchHint,
          updatedAt: new Date().toISOString(),
          repos: [],
        };
      }
      return {
        source: "git",
        branch: branchResult.stdout.trim() || branchHint,
        updatedAt: new Date().toISOString(),
        repos: [
          {
            repo,
            branch: branchResult.stdout.trim() || branchHint,
            summary: `${names.length} arquivo(s) novo(s) ainda não rastreado(s).`,
            files: names.map((path) => ({
              path,
              additions: 0,
              deletions: 0,
              lines: [{ kind: "ctx", text: "Arquivo novo, ainda sem diff de conteúdo." }],
            })),
          },
        ],
      };
    }
    return {
      source: "git",
      branch: branchResult.stdout.trim() || branchHint,
      updatedAt: new Date().toISOString(),
      repos: [parsed],
    };
  } catch {
    return emptySnapshot;
  }
}
