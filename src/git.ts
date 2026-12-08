import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

export async function git(cwd: string, args: string[], env: Record<string, string> = {}): Promise<GitResult> {
  const process = Bun.spawn(["git", ...args], {
    cwd,
    env: { ...globalThis.process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr] = await Promise.all([
    new Response(process.stdout).text(),
    new Response(process.stderr).text(),
  ]);
  const code = await process.exited;
  return { code, stdout: stdout.trimEnd(), stderr: stderr.trimEnd() };
}

function authArgs(token: string): string[] {
  if (!token) return [];
  const basic = Buffer.from(`x-access-token:${token}`, "utf8").toString("base64");
  return ["-c", `http.extraheader=Authorization: Basic ${basic}`];
}

export function validateRepoUrl(url: string): string {
  const value = url.trim();
  if (!/^(https:\/\/|git@)[^\s]+$/.test(value)) throw new Error("URL deve ser HTTPS ou SSH.");
  return value;
}

export function repoName(url: string): string {
  const clean = url.replace(/\.git$/, "").replace(/\/$/, "");
  return clean.split(/[/:]/).pop()?.replace(/[^A-Za-z0-9._-]/g, "-") || "workspace";
}

export async function cloneWorkspace(url: string, target: string, token = ""): Promise<{ path: string; branch: string }> {
  if (existsSync(target) && readdirSync(target).length > 0) throw new Error("Destino do workspace já existe.");
  mkdirSync(resolve(target, ".."), { recursive: true });
  const auth = authArgs(token);
  const clone = await git(resolve(target, ".."), [...auth, "clone", "--depth", "1", url, target]);
  if (clone.code !== 0) throw new Error(clone.stderr || "Falha no clone.");
  await git(target, [...auth, "submodule", "update", "--init", "--recursive", "--depth", "1"]);
  const branch = await git(target, ["rev-parse", "--abbrev-ref", "HEAD"]);
  return { path: target, branch: branch.code === 0 ? branch.stdout : "main" };
}

export async function createWorktree(root: string, worktree: string, branch: string): Promise<void> {
  const hasHead = await git(root, ["rev-parse", "--verify", "HEAD"]);
  if (hasHead.code !== 0) {
    await git(root, ["-c", "user.name=Fred", "-c", "user.email=fred@localhost", "commit", "--allow-empty", "-m", "chore: initialize workspace"]);
  }
  const main = await git(root, ["show-ref", "--verify", "--quiet", "refs/heads/main"]);
  const base = main.code === 0 ? "main" : "HEAD";
  mkdirSync(resolve(worktree, ".."), { recursive: true });
  const added = await git(root, ["worktree", "add", "-B", branch, worktree, base]);
  if (added.code !== 0) throw new Error(added.stderr || "Falha ao criar worktree.");
  await git(worktree, ["submodule", "update", "--init", "--recursive"]);
}

export async function removeWorktree(root: string, worktree: string, branch: string): Promise<void> {
  await git(root, ["worktree", "remove", "--force", worktree]);
  await git(root, ["branch", "-D", branch]);
  await git(root, ["worktree", "prune"]);
}

const DOCS: Array<[string, string]> = [
  ["PRD.md", "# PRD\n\n## Problema\n\n## Visão\n\n## Público e papéis\n\n## Objetivos\n\n## Escopo\n\n## Fora de escopo\n\n## Métricas de sucesso\n\n## Riscos\n\n## Pesquisas e pontos em aberto\n"],
  ["SPEC-DOMAIN.md", "# SPEC DOMAIN\n\n## Linguagem do domínio\n\n## Entidades\n\n## Regras\n\n## Permissões\n\n## Casos de uso\n\n## Cenários de exemplo\n"],
  ["SPEC-IMPLEMENTATION.md", "# SPEC IMPLEMENTATION\n\n## Componentes\n\n## APIs\n\n## Dados\n\n## Integrações\n\n## Decisões técnicas\n\n## Estratégia de testes\n"],
  ["SPEC-INFRASTRUCTURE.md", "# SPEC INFRASTRUCTURE\n\n## Ambientes\n\n## Deploy\n\n## Monitoramento\n\n## Segurança\n\n## Papéis e permissões\n\n## Operação\n"],
];

export function ensureProductDocs(worktree: string): void {
  const dir = join(worktree, "product");
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of DOCS) {
    const file = join(dir, name);
    if (!existsSync(file)) writeFileSync(file, content, "utf8");
  }
}

export function productFiles(worktree: string): Array<{ path: string; status: string }> {
  const root = join(worktree, "product");
  if (!existsSync(root)) return [];
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(relative(worktree, full));
    }
  };
  walk(root);
  return files.sort().map((path) => ({ path, status: "unchanged" }));
}

export function safeProductPath(worktree: string, path: string): string {
  const root = resolve(worktree);
  const target = resolve(root, path);
  if (!target.startsWith(join(root, "product") + "/") && target !== join(root, "product")) {
    throw new Error("Arquivo fora de product/.");
  }
  return target;
}

export async function gitFiles(worktree: string): Promise<Array<{ path: string; status: string }>> {
  const status = await git(worktree, ["status", "--porcelain=v1", "-uall"]);
  const files = productFiles(worktree);
  const map = new Map(files.map((file) => [file.path, "unchanged"]));
  for (const line of status.stdout.split("\n")) {
    const match = line.match(/^(..) (.+)$/);
    if (!match) continue;
    const code = match[1]!;
    const path = match[2]!.trim().replace(/^"|"$/g, "");
    const status = code === "??" || code.includes("A") ? "new" : code.includes("D") ? "deleted" : "modified";
    map.set(path, status);
  }
  return [...map.entries()]
    .filter(([path]) => path.startsWith("product/"))
    .map(([path, fileStatus]) => ({ path, status: fileStatus }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

export async function diff(worktree: string): Promise<{ files: Array<{ path: string; status: string }>; diff: string }> {
  const files = await gitFiles(worktree);
  await git(worktree, ["add", "-N", "."]);
  const output = await git(worktree, ["diff", "--no-color", "--unified=3", "--", "product"]);
  return { files, diff: output.stdout };
}

export async function readProductFile(worktree: string, path: string): Promise<string> {
  const file = safeProductPath(worktree, path);
  if (!existsSync(file)) throw new Error("Arquivo não encontrado.");
  return readFileSync(file, "utf8");
}

export async function finishSession(input: {
  root: string;
  worktree: string;
  branch: string;
  message: string;
  token: string;
  baseBranch: string;
  url: string;
}): Promise<{ commit: string; prUrl: string }> {
  const added = await git(input.worktree, ["add", "-A"]);
  if (added.code !== 0) throw new Error(added.stderr);
  const committed = await git(input.worktree, ["-c", "user.name=Fred", "-c", "user.email=fred@localhost", "commit", "-m", input.message]);
  if (committed.code !== 0 && !/nothing to commit/i.test(committed.stdout + committed.stderr)) {
    throw new Error(committed.stderr || committed.stdout);
  }
  const commit = (await git(input.worktree, ["rev-parse", "HEAD"])).stdout;
  if (input.token) {
    await git(input.worktree, [...authArgs(input.token), "push", "-u", "origin", input.branch]);
  } else {
    await git(input.worktree, ["push", "-u", "origin", input.branch]);
  }
  let prUrl = "";
  if (input.token) {
    const match = input.url.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
    if (match) {
      const response = await fetch(`https://api.github.com/repos/${match[1]}/${match[2]}/pulls`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${input.token}`,
          accept: "application/vnd.github+json",
          "content-type": "application/json",
          "user-agent": "fred",
        },
        body: JSON.stringify({ title: input.message, head: input.branch, base: input.baseBranch, body: "Sessão brainstorm coordenada pelo Fred." }),
      });
      if (response.ok) {
        const data = (await response.json()) as { html_url?: string };
        prUrl = data.html_url ?? "";
      }
    }
  }
  return { commit, prUrl };
}
