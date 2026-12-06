import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import type { AppConfig } from "./config";
import type { Store, WorkspaceRecord } from "./store";

export class WorkspaceError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export interface WorkspaceRepoView {
  id: number;
  name: string;
  url: string;
  path: string;
  branch: string;
}

export interface WorkspaceView {
  id: number;
  name: string;
  rootUrl: string;
  branch: string;
  status: string;
  error: string;
  active: boolean;
  createdAt: string;
  lastSyncedAt: string;
  repos: WorkspaceRepoView[];
}

function runGit(
  args: string[],
  options: { cwd?: string; timeout?: number; env: NodeJS.ProcessEnv },
): string {
  const result = spawnSync("git", args, {
    cwd: options.cwd,
    encoding: "utf8",
    timeout: options.timeout ?? 120_000,
    maxBuffer: 8 * 1024 * 1024,
    env: options.env,
  });
  if (result.error) {
    throw new WorkspaceError(
      `Não foi possível executar git: ${result.error.message}`,
      "GIT_UNAVAILABLE",
      500,
    );
  }
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || "").trim().slice(-600);
    throw new WorkspaceError(
      `Git falhou: ${detail || `código ${result.status}`}`,
      "GIT_FAILED",
      422,
    );
  }
  return result.stdout ?? "";
}

function urlHost(raw: string): string {
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    const match = raw.match(/^git@([^:]+):/);
    return match?.[1]?.toLowerCase() ?? "";
  }
}

export function validateGitUrl(raw: string): string {
  const url = raw.trim();
  if (!url || url.length > 500) throw new WorkspaceError("URL Git inválida.", "INVALID_URL");
  if (url.startsWith("-") || /[\s\x00-\x1f]/.test(url)) {
    throw new WorkspaceError("URL Git inválida.", "INVALID_URL");
  }
  const https = /^https?:\/\/[^/\s]+\/.+/i.test(url);
  const ssh = /^git@[^:\s]+:[^/\s].+/i.test(url);
  if (!https && !ssh) {
    throw new WorkspaceError(
      "Use uma URL HTTPS do repositório ou o formato git@host:org/repo.git.",
      "INVALID_URL",
    );
  }
  if (https && /^https?:\/\/[^/]*@/i.test(url)) {
    throw new WorkspaceError(
      "Não cole usuário ou token dentro da URL. Use o campo de token no configurador.",
      "URL_HAS_CREDENTIALS",
    );
  }
  return url;
}

export function deriveRepoName(url: string): string {
  const clean = url.replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/\.git$/i, "");
  const ssh = clean.match(/^git@[^:]+:(.+)$/);
  const path = ssh?.[1] ?? clean;
  const name = basename(path) || "repo";
  return name.replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 80) || "repo";
}

function validateBranch(branch: string): string {
  const value = branch.trim();
  if (!value) return "";
  if (value.length > 120 || value.startsWith("-") || !/^[0-9A-Za-z._/-]+$/.test(value)) {
    throw new WorkspaceError("Branch inválida.", "INVALID_BRANCH");
  }
  return value;
}

function normalizeSubmodulePath(path: string, fallback: string): string {
  const raw = (path.trim() || fallback).replace(/\\/g, "/").replace(/^\/+/, "");
  const parts = raw.split("/").filter(Boolean);
  if (parts.length === 0 || parts.some((part) => part === "." || part === ".." || part === ".git")) {
    throw new WorkspaceError("Caminho de submódulo inválido.", "INVALID_PATH");
  }
  return parts.join("/");
}

export class WorkspaceService {
  private readonly rootDir: string;
  private readonly askpass: string;

  constructor(
    private readonly store: Store,
    private readonly config: AppConfig,
  ) {
    this.rootDir = join(config.dataDir, "workspaces");
    mkdirSync(this.rootDir, { recursive: true });
    this.askpass = join(config.dataDir, ".git-askpass.sh");
    if (!existsSync(this.askpass)) {
      writeFileSync(
        this.askpass,
        '#!/bin/sh\ncase "$1" in *[Uu]sername*) echo "$FRED_GIT_USERNAME" ;; *) echo "$FRED_GIT_TOKEN" ;; esac\n',
        "utf8",
      );
      chmodSync(this.askpass, 0o700);
    }
  }

  list(): WorkspaceView[] {
    return this.store.listWorkspaces().map((workspace) => this.view(workspace));
  }

  active(): WorkspaceView | null {
    const workspace = this.store.activeWorkspace();
    return workspace ? this.view(workspace) : null;
  }

  activeRoot(): string {
    return this.store.activeWorkspace()?.path || this.config.workspaceRoot;
  }

  create(input: { name?: string; url: string; branch?: string }): WorkspaceView {
    if (this.store.listWorkspaces().length >= 10) {
      throw new WorkspaceError("Limite de 10 workspaces.", "WORKSPACE_LIMIT", 409);
    }
    const url = validateGitUrl(input.url);
    const branch = validateBranch(input.branch ?? "");
    const name = (input.name?.trim() || deriveRepoName(url)).slice(0, 80);
    const id = randomUUID();
    const workspaceDir = join(this.rootDir, id);
    const root = join(workspaceDir, "root");
    mkdirSync(workspaceDir, { recursive: true });

    const record = this.store.addWorkspace({
      name,
      rootUrl: url,
      branch,
      path: root,
      status: "cloning",
    });
    this.store.addEvent("workspace", `Workspace em criação: ${name}`, url);

    try {
      const args = ["clone", "--depth", "1", "--single-branch"];
      if (branch) args.push("--branch", branch);
      args.push(url, root);
      runGit(args, { timeout: 180_000, env: this.gitEnv(url) });
      this.store.setWorkspaceStatus(record.id, "ready");
      this.store.markWorkspaceSynced(record.id);
      this.syncRepoRecords(record);
      const active = this.store.activeWorkspace();
      if (!active) this.store.setActiveWorkspace(record.id);
      this.store.addEvent(
        "workspace",
        `Workspace pronto: ${name}`,
        `Raiz ${url}${branch ? ` (${branch})` : ""}.`,
      );
      return this.view(this.store.getWorkspace(record.id)!);
    } catch (error) {
      this.store.setWorkspaceStatus(record.id, "error", (error as Error).message);
      this.store.addEvent("workspace", `Falha ao criar workspace: ${name}`, (error as Error).message);
      throw error;
    }
  }

  setActive(id: number): WorkspaceView {
    const workspace = this.require(id);
    this.store.setActiveWorkspace(id);
    this.store.addEvent("workspace", `Workspace ativo: ${workspace.name}`, workspace.rootUrl);
    return this.view(this.store.getWorkspace(id)!);
  }

  sync(id: number): WorkspaceView {
    const workspace = this.require(id);
    if (!existsSync(workspace.path)) {
      throw new WorkspaceError("Clone local ausente; remova e crie de novo.", "MISSING_CLONE", 409);
    }
    try {
      runGit(["pull", "--ff-only"], {
        cwd: workspace.path,
        timeout: 120_000,
        env: this.gitEnv(workspace.rootUrl),
      });
    } catch (error) {
      if (!/upstream|tracking information|not currently on a branch/i.test((error as Error).message)) {
        throw error;
      }
    }
    try {
      runGit(["submodule", "update", "--init", "--recursive", "--depth", "1"], {
        cwd: workspace.path,
        timeout: 180_000,
        env: this.gitEnv(workspace.rootUrl),
      });
    } catch (error) {
      this.store.addEvent("workspace", `Submodules com falha: ${workspace.name}`, (error as Error).message);
    }
    this.store.markWorkspaceSynced(id);
    this.syncRepoRecords(workspace);
    this.store.addEvent("workspace", `Workspace sincronizado: ${workspace.name}`, "Raiz e submodules atualizados.");
    return this.view(this.store.getWorkspace(id)!);
  }

  addRepo(id: number, input: { url: string; path?: string; branch?: string }): WorkspaceView {
    const workspace = this.require(id);
    if (workspace.status !== "ready" || !existsSync(workspace.path)) {
      throw new WorkspaceError("Workspace não está pronto.", "WORKSPACE_NOT_READY", 409);
    }
    const repos = this.store.listWorkspaceRepos(id);
    if (repos.length >= 30) throw new WorkspaceError("Limite de 30 submódulos.", "REPO_LIMIT", 409);
    const url = validateGitUrl(input.url);
    const repoPath = normalizeSubmodulePath(input.path ?? "", deriveRepoName(url));
    if (repos.some((repo) => repo.path === repoPath)) {
      throw new WorkspaceError("Já existe um submódulo nesse caminho.", "DUPLICATE_PATH", 409);
    }
    if (existsSync(join(workspace.path, repoPath))) {
      throw new WorkspaceError("O caminho já existe no clone.", "PATH_EXISTS", 409);
    }
    const branch = validateBranch(input.branch ?? "");
    const args = ["submodule", "add", "--depth", "1"];
    if (branch) args.push("--branch", branch);
    args.push(url, repoPath);
    try {
      runGit(args, {
        cwd: workspace.path,
        timeout: 180_000,
        env: this.gitEnv(url),
      });
      runGit(["submodule", "update", "--init", "--depth", "1", "--", repoPath], {
        cwd: workspace.path,
        timeout: 120_000,
        env: this.gitEnv(url),
      });
    } catch (error) {
      rmSync(join(workspace.path, repoPath), { recursive: true, force: true });
      throw error;
    }
    this.store.addWorkspaceRepo({
      workspaceId: id,
      name: deriveRepoName(url),
      url,
      path: repoPath,
      branch,
    });
    this.store.addEvent("workspace", `Submódulo adicionado: ${deriveRepoName(url)}`, `${url} em ${repoPath}.`);
    return this.view(this.store.getWorkspace(id)!);
  }

  removeRepo(workspaceId: number, repoId: number): WorkspaceView {
    const workspace = this.require(workspaceId);
    const repo = this.store.listWorkspaceRepos(workspaceId).find((item) => item.id === repoId);
    if (!repo) throw new WorkspaceError("Submódulo não encontrado.", "NOT_FOUND", 404);
    if (existsSync(workspace.path)) {
      try {
        runGit(["submodule", "deinit", "-f", "--", repo.path], {
          cwd: workspace.path,
          timeout: 45_000,
          env: this.gitEnv(workspace.rootUrl),
        });
      } catch {
        // segue com a remoção local
      }
      try {
        this.removeGitmodulesSection(workspace.path, repo.path);
      } catch {
        // .gitmodules pode já estar limpo
      }
      rmSync(join(workspace.path, repo.path), { recursive: true, force: true });
    }
    this.store.deleteWorkspaceRepo(repoId);
    this.store.addEvent("workspace", `Submódulo removido: ${repo.name}`, `Caminho ${repo.path}.`);
    return this.view(this.store.getWorkspace(workspaceId)!);
  }

  remove(id: number): void {
    const workspace = this.require(id);
    const parent = dirname(workspace.path);
    const root = resolve(this.rootDir);
    if (!resolve(parent).startsWith(root + sep) || resolve(parent) === root) {
      throw new WorkspaceError("Caminho de workspace inválido.", "INVALID_PATH", 500);
    }
    rmSync(parent, { recursive: true, force: true });
    this.store.deleteWorkspace(id);
    this.store.addEvent("workspace", `Workspace removido: ${workspace.name}`, workspace.rootUrl);
  }

  private require(id: number): WorkspaceRecord {
    const workspace = this.store.getWorkspace(id);
    if (!workspace) throw new WorkspaceError("Workspace não encontrado.", "NOT_FOUND", 404);
    return workspace;
  }

  private view(workspace: WorkspaceRecord): WorkspaceView {
    return {
      id: workspace.id,
      name: workspace.name,
      rootUrl: workspace.rootUrl,
      branch: workspace.branch,
      status: workspace.status,
      error: workspace.error,
      active: workspace.active === 1,
      createdAt: workspace.createdAt,
      lastSyncedAt: workspace.lastSyncedAt,
      repos: this.store.listWorkspaceRepos(workspace.id).map((repo) => ({
        id: repo.id,
        name: repo.name,
        url: repo.url,
        path: repo.path,
        branch: repo.branch,
      })),
    };
  }

  private gitEnv(url: string): NodeJS.ProcessEnv {
    const host = urlHost(url);
    let token = "";
    let username = "git";
    if (host.includes("github.com")) {
      token = this.config.scm.github.token;
      username = "x-access-token";
    } else if (host.includes("gitlab")) {
      token = this.config.scm.gitlab.token;
      username = "oauth2";
    }
    return {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
      GIT_ASKPASS: this.askpass,
      FRED_GIT_USERNAME: username,
      FRED_GIT_TOKEN: token,
    };
  }

  private syncRepoRecords(workspace: WorkspaceRecord): void {
    if (!existsSync(workspace.path)) return;
    const modulesFile = join(workspace.path, ".gitmodules");
    if (!existsSync(modulesFile)) return;
    let output = "";
    try {
      output = runGit(["config", "-f", ".gitmodules", "--get-regexp", "^submodule\\..*\\.(path|url)$"], {
        cwd: workspace.path,
        timeout: 20_000,
        env: this.gitEnv(workspace.rootUrl),
      });
    } catch {
      return;
    }
    const entries = new Map<string, { path?: string; url?: string }>();
    for (const line of output.split("\n")) {
      const match = line.match(/^submodule\.(.+)\.(path|url)\s+(.+)$/);
      if (!match) continue;
      const [, name, key, value] = match;
      const entry = entries.get(name!) ?? {};
      if (key === "path") entry.path = value;
      else entry.url = value;
      entries.set(name!, entry);
    }
    const existing = new Set(this.store.listWorkspaceRepos(workspace.id).map((repo) => repo.path));
    for (const [name, entry] of entries) {
      if (!entry.path || !entry.url || existing.has(entry.path)) continue;
      this.store.addWorkspaceRepo({
        workspaceId: workspace.id,
        name: entry.path.split("/").pop() ?? name,
        url: entry.url,
        path: entry.path,
        branch: "",
      });
    }
  }

  private removeGitmodulesSection(root: string, repoPath: string): void {
    const output = runGit(["config", "-f", ".gitmodules", "--get-regexp", "^submodule\\..*\\.path$"], {
      cwd: root,
      timeout: 20_000,
      env: this.gitEnv(""),
    });
    for (const line of output.split("\n")) {
      const match = line.match(/^(submodule\..+)\.path\s+(.+)$/);
      if (match && match[2] === repoPath) {
        runGit(["config", "-f", ".gitmodules", "--remove-section", match[1]!], {
          cwd: root,
          timeout: 20_000,
          env: this.gitEnv(""),
        });
        break;
      }
    }
  }
}
