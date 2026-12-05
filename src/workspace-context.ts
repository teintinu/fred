import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const SKIP_DIRS = new Set([
  ".git",
  "data",
  "build",
  "node_modules",
  "uploads",
  "generated",
  "coverage",
  ".next",
  "dist",
]);
const MAX_CONTEXT_CHARS = 48_000;

export interface ConversationContextMessage {
  role: string;
  content: string;
}

function inside(root: string, path: string): boolean {
  const resolvedRoot = resolve(root);
  const resolvedPath = resolve(path);
  return resolvedPath === resolvedRoot || resolvedPath.startsWith(resolvedRoot + "/");
}

function readText(path: string, limit: number): string {
  try {
    const text = readFileSync(path, "utf8");
    return text.length > limit ? `${text.slice(0, limit)}\n[... truncado ...]` : text;
  } catch {
    return "";
  }
}

function listFiles(root: string, dir: string, depth = 0): string[] {
  if (depth > 3) return [];
  const absolute = join(root, dir);
  if (!inside(root, absolute) || !existsSync(absolute)) return [];
  const result: string[] = [];
  try {
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        result.push(...listFiles(root, path, depth + 1));
      } else if (entry.isFile()) {
        result.push(path);
      }
    }
  } catch {
    // diretório pode desaparecer durante a leitura
  }
  return result;
}

function git(root: string, args: string[]): string {
  try {
    const result = spawnSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      timeout: 8_000,
      maxBuffer: 1_000_000,
    });
    return result.status === 0 ? result.stdout.trim() : "";
  } catch {
    return "";
  }
}

function sourceOutline(root: string, files: string[]): string {
  const lines: string[] = [];
  for (const path of files) {
    if (!/\.(ts|js)$/.test(path)) continue;
    const absolute = join(root, path);
    if (!inside(root, absolute)) continue;
    const content = readText(absolute, 30_000);
    const symbols = content
      .split("\n")
      .map((line) => line.trim())
      .map((line) => line.match(/^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|const|let)\s+([A-Za-z0-9_]+)/)?.[1])
      .filter((name): name is string => Boolean(name))
      .slice(0, 18);
    lines.push(`${path}: ${symbols.length ? symbols.join(", ") : "(sem símbolos nomeados)"}`);
  }
  return lines.join("\n");
}

function lineCount(path: string): number {
  try {
    return readFileSync(path, "utf8").split("\n").length;
  } catch {
    return 0;
  }
}

function skillFiles(root: string): string[] {
  const candidates = [".agents/skills", ".dsh/skills", ".claude/skills"];
  const found: string[] = [];
  for (const base of candidates) {
    const files = listFiles(root, base, 2).filter((path) => path.endsWith("SKILL.md"));
    found.push(...files);
  }
  return [...new Set(found)];
}

/** Build a bounded, secret-free view of the active workspace for the LLM. */
export function buildWorkspaceContext(root: string, history: ConversationContextMessage[] = []): string {
  if (!root || !existsSync(root)) {
    return "WORKSPACE: ausente ou não clonado. Não há documentação local para ler.";
  }
  const branch = git(root, ["rev-parse", "--abbrev-ref", "HEAD"]) || "branch desconhecida";
  const commit = git(root, ["log", "-1", "--format=%h %s"]) || "sem commit";
  const status = git(root, ["status", "--porcelain"]) || "";
  const changed = status ? status.split("\n").filter(Boolean).length : 0;
  const files = listFiles(root, "", 0);
  const visible = files.filter((path) => !path.startsWith(".") || path.startsWith(".agents") || path.startsWith(".dsh"));
  const topFiles = visible.filter((path) => !path.includes("/")).slice(0, 40);
  const sourceFiles = visible.filter((path) => /^(src|public|tests)\//.test(path));
  const docs = visible.filter((path) => path === "AGENTS.md" || path === "README.txt" || path.startsWith("docs/")).slice(0, 30);
  const skills = skillFiles(root);

  const sections: string[] = [];
  sections.push(
    [
      `WORKSPACE ATIVO: ${root}`,
      `GIT: ${branch} · commit ${commit} · ${changed} arquivo(s) alterado(s).`,
      "Não é necessário pedir checkout ao PO: o workspace ativo já é o clone local usado pelo Fred.",
    ].join("\n"),
  );
  sections.push(`ARQUIVOS NA RAIZ:\n${topFiles.join("\n") || "(vazio)"}`);
  sections.push(
    `CÓDIGO (${sourceFiles.length} arquivos):\n${sourceFiles
      .slice(0, 120)
      .map((path) => `${path} (${lineCount(join(root, path))} linhas)`)
      .join("\n")}`,
  );
  sections.push(
    `RESUMO DO CÓDIGO (símbolos por arquivo):\n${sourceOutline(root, sourceFiles)}`,
  );
  sections.push(
    `DOCUMENTAÇÃO ENCONTRADA:\n${docs
      .map((path) => `${path} (${lineCount(join(root, path))} linhas)`)
      .join("\n") || "(nenhuma)"}`,
  );
  sections.push(
    `SKILLS ENCONTRADAS:\n${skills
      .map((path) => `${path}\n${readText(join(root, path), 3_000)}`)
      .join("\n\n") || "(nenhuma skill local encontrada em .agents/skills, .dsh/skills ou .claude/skills)"}`,
  );

  let remaining = MAX_CONTEXT_CHARS - sections.join("\n\n").length;
  const docSections: string[] = [];
  for (const path of docs) {
    if (remaining < 800) break;
    const content = readText(join(root, path), Math.min(4_500, remaining));
    if (!content) continue;
    docSections.push(`### ${path}\n${content}`);
    remaining -= content.length + path.length;
  }
  sections.push(`CONTEÚDO DA DOCUMENTAÇÃO:\n${docSections.join("\n\n") || "(sem conteúdo legível)"}`);

  if (history.length > 0) {
    sections.push(
      `HISTÓRICO RECENTE DA CONVERSA:\n${history
        .slice(-14)
        .map((message) => `${message.role === "user" ? "PO" : message.role === "decision" ? "DECISÃO" : "FRED"}: ${message.content.slice(0, 1_200)}`)
        .join("\n")}`,
    );
  }
  return sections.join("\n\n");
}

export function needsWorkspaceContext(text: string, kind?: string): boolean {
  const lower = String(text ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (kind === "brainstorm") return true;
  return /\b(refator|refactor|arquitetura|document|skill|analis|bug|plano|planej|escopo|revis|workspace|repositorio|codigo|fonte)/.test(lower);
}
