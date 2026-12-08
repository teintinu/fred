import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { authenticated, clearSessionCookie, createSessionCookie, validAccessCode } from "./auth";
import { loadConfig, type AppConfig } from "./config";
import { DhClient } from "./dh";
import {
  cloneWorkspace,
  createWorktree,
  diff,
  ensureProductDocs,
  finishSession,
  git,
  gitFiles,
  productFiles,
  readProductFile,
  removeWorktree,
  repoName,
  validateRepoUrl,
} from "./git";
import { renderMarkdown } from "./markdown";
import { open as openSecret, seal } from "./secrets";
import { Store, type Session } from "./store";

const config = loadConfig();
mkdirSync(config.dataDir, { recursive: true });
const store = new Store(config.dataDir);
const dh = new DhClient(config.dhUrl, config.dhToken);

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  });
}

async function body<T extends Record<string, unknown>>(request: Request): Promise<T> {
  try {
    const data = (await request.json()) as unknown;
    return (data && typeof data === "object" ? data : {}) as T;
  } catch {
    return {} as T;
  }
}

function text(value: unknown, max = 120_000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function number(value: unknown): number {
  return Number(value) || 0;
}

function skillBrainstorm(): string {
  const file = resolve(process.cwd(), ".agents/skills/brainstorm/SKILL.md");
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

function githubToken(): string {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  const connection = store.getConnection("github");
  if (!connection) return "";
  try {
    return openSecret(connection.value, config.sessionSecret);
  } catch {
    return "";
  }
}

function oauthStateCookie(value: string): string {
  const secure = config.env === "production" ? "; Secure" : "";
  return `fred_oauth_state=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secure}`;
}

function clearOauthStateCookie(): string {
  return "fred_oauth_state=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0";
}

function sessionDto(session: Session) {
  return {
    ...session,
    responseHtml: session.response ? renderMarkdown(session.response) : "",
  };
}

async function sessionDetail(session: Session) {
  const workspace = store.getWorkspace(session.workspaceId);
  const comments = store.listComments(session.id);
  let files: Array<{ path: string; status: string }> = [];
  let diffText = "";
  if (existsSync(session.worktreePath)) {
    const result = await diff(session.worktreePath);
    files = result.files;
    diffText = result.diff;
  } else if (workspace) {
    files = productFiles(workspace.path).map((file) => ({ ...file, status: "unchanged" }));
  }
  return {
    session: sessionDto(session),
    workspace: workspace ? { id: workspace.id, name: workspace.name, branch: workspace.branch, url: workspace.url } : null,
    comments,
    files,
    diff: diffText,
  };
}

function promptFor(session: Session, comments: ReturnType<Store["listComments"]>): string {
  const lines = [
    "Você está em uma sessão do tipo brainstorm coordenada pelo Fred.",
    "Edite somente arquivos dentro de product/.",
    "Leia os arquivos existentes antes de alterar.",
    "Responda ao PO de forma curta e informe exatamente o que mudou.",
    "",
    "COMENTÁRIOS DO PO:",
  ];
  for (const [index, comment] of comments.entries()) {
    lines.push(`${index + 1}. ${comment.path ? `Arquivo: ${comment.path}` : "Resposta do DH"}`);
    if (comment.quote) lines.push(`   Trecho: ${comment.quote}`);
    if (comment.summary) lines.push(`   Resumo: ${comment.summary}`);
    lines.push(`   Comentário: ${comment.body}`);
  }
  lines.push("", "Use o skill BRAINSTORM integralmente.");
  return lines.join("\n");
}

async function pollRun(sessionId: number, runId: string): Promise<void> {
  for (let attempt = 0; attempt < 900; attempt += 1) {
    await Bun.sleep(2_000);
    try {
      const run = await dh.get(runId);
      if (run.status === "done") {
        store.updateSession(sessionId, { status: "idle", response: run.response });
        return;
      }
      if (run.status === "error") {
        store.updateSession(sessionId, { status: "error", response: run.error || "Erro no DH." });
        return;
      }
    } catch (error) {
      store.updateSession(sessionId, { status: "error", response: (error as Error).message });
      return;
    }
  }
  store.updateSession(sessionId, { status: "error", response: "O DH não concluiu dentro do tempo esperado." });
}

function resumePolls(): void {
  for (const session of store.listSessions()) {
    if (session.status === "working" && session.runId) void pollRun(session.id, session.runId);
  }
}

async function startGithub(request: Request): Promise<Response> {
  if (!config.githubClientId || !config.githubClientSecret) {
    return Response.redirect(new URL("/?github=unavailable", request.url), 302);
  }
  const state = randomUUID();
  const authorize = new URL("https://github.com/login/oauth/authorize");
  authorize.searchParams.set("client_id", config.githubClientId);
  authorize.searchParams.set("redirect_uri", config.githubCallbackUrl);
  authorize.searchParams.set("scope", "repo read:user");
  authorize.searchParams.set("state", state);
  return new Response(null, {
    status: 302,
    headers: { location: authorize.toString(), "set-cookie": oauthStateCookie(state) },
  });
}

async function finishGithub(request: Request, url: URL): Promise<Response> {
  const cookie = request.headers.get("cookie") ?? "";
  const stateCookie = cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("fred_oauth_state="))
    ?.slice("fred_oauth_state=".length);
  if (!stateCookie || stateCookie !== url.searchParams.get("state")) {
    return Response.redirect(new URL("/?github=state", request.url), 302);
  }
  const code = url.searchParams.get("code");
  if (!code) return Response.redirect(new URL("/?github=error", request.url), 302);
  try {
    const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        client_id: config.githubClientId,
        client_secret: config.githubClientSecret,
        code,
        redirect_uri: config.githubCallbackUrl,
      }),
    });
    const tokenData = (await tokenResponse.json()) as { access_token?: string; error?: string };
    if (!tokenData.access_token) throw new Error(tokenData.error || "GitHub não devolveu token.");
    const userResponse = await fetch("https://api.github.com/user", {
      headers: { authorization: `Bearer ${tokenData.access_token}`, "user-agent": "fred" },
    });
    const user = (await userResponse.json()) as { login?: string };
    store.saveConnection("github", seal(tokenData.access_token, config.sessionSecret), user.login ?? "");
    return new Response(null, {
      status: 302,
      headers: { location: "/?github=connected", "set-cookie": clearOauthStateCookie() },
    });
  } catch {
    return new Response(null, {
      status: 302,
      headers: { location: "/?github=error", "set-cookie": clearOauthStateCookie() },
    });
  }
}

async function api(request: Request, url: URL): Promise<Response | null> {
  const path = url.pathname;
  const method = request.method;
  if (path === "/api/login" && method === "POST") {
    const data = await body(request);
    if (!validAccessCode(text(data.code, 200), config.accessCode)) {
      return json({ code: "INVALID_CODE", error: "Código inválido." }, 401);
    }
    return json({ ok: true }, 200, { "set-cookie": createSessionCookie(config) });
  }
  if (path === "/api/logout" && method === "POST") {
    return json({ ok: true }, 200, { "set-cookie": clearSessionCookie() });
  }
  if (path === "/api/bootstrap" && method === "GET") {
    const workspaces = store.listWorkspaces();
    const active = store.activeWorkspace();
    const github = store.getConnection("github");
    return json({
      workspaces,
      activeWorkspace: active,
      sessions: active ? store.listSessions(active.id) : [],
      types: [{ id: "brainstorm", title: "Brainstorm", description: "Editar documentos em product/." }],
      githubConnected: Boolean(github || process.env.GITHUB_TOKEN),
      githubLogin: github?.login ?? (process.env.GITHUB_TOKEN ? "token configurado" : ""),
    });
  }
  if (path === "/api/workspaces" && method === "POST") {
    const data = await body(request);
    const repoUrl = validateRepoUrl(text(data.url, 2_000));
    const name = text(data.name, 120) || repoName(repoUrl);
    const target = join(config.dataDir, "workspaces", `${repoName(repoUrl)}-${randomUUID().slice(0, 8)}`);
    try {
      const cloned = await cloneWorkspace(repoUrl, target, githubToken());
      const workspace = store.addWorkspace({ name, url: repoUrl, path: cloned.path, branch: cloned.branch });
      store.setActiveWorkspace(workspace.id);
      return json({ workspace }, 201);
    } catch (error) {
      return json({ code: "CLONE_FAILED", error: (error as Error).message }, 422);
    }
  }
  const activeMatch = path.match(/^\/api\/workspaces\/(\d+)\/active$/);
  if (activeMatch && method === "POST") {
    const workspace = store.getWorkspace(Number(activeMatch[1]));
    if (!workspace) return json({ code: "NOT_FOUND", error: "Workspace não encontrado." }, 404);
    store.setActiveWorkspace(workspace.id);
    return json({ workspace });
  }
  if (path === "/api/sessions" && method === "POST") {
    const data = await body(request);
    if (text(data.type, 40) !== "brainstorm") return json({ code: "TYPE_INVALID", error: "Tipo de sessão inválido." }, 400);
    const workspace = store.getWorkspace(number(data.workspaceId)) ?? store.activeWorkspace();
    if (!workspace) return json({ code: "NO_WORKSPACE", error: "Adicione um workspace." }, 409);
    const suffix = randomUUID().slice(0, 8);
    const branch = `fred/brainstorm-${suffix}`;
    const worktree = join(config.dataDir, "workspaces", "worktrees", `session-${suffix}`);
    try {
      await createWorktree(workspace.path, worktree, branch);
      ensureProductDocs(worktree);
      const session = store.createSession({
        workspaceId: workspace.id,
        type: "brainstorm",
        title: `Brainstorm ${suffix}`,
        branch,
        worktreePath: worktree,
        dshSessionId: `fred-${suffix}`,
      });
      const detail = await sessionDetail(session);
      return json(detail, 201);
    } catch (error) {
      await removeWorktree(workspace.path, worktree, branch).catch(() => undefined);
      return json({ code: "WORKTREE_FAILED", error: (error as Error).message }, 422);
    }
  }
  const sessionMatch = path.match(/^\/api\/sessions\/(\d+)$/);
  if (sessionMatch && method === "GET") {
    const session = store.getSession(Number(sessionMatch[1]));
    if (!session) return json({ code: "NOT_FOUND", error: "Sessão não encontrada." }, 404);
    return json(await sessionDetail(session));
  }
  if (sessionMatch && method === "DELETE") {
    const session = store.getSession(Number(sessionMatch[1]));
    if (!session) return json({ code: "NOT_FOUND", error: "Sessão não encontrada." }, 404);
    const workspace = store.getWorkspace(session.workspaceId);
    if (workspace) await removeWorktree(workspace.path, session.worktreePath, session.branch).catch(() => undefined);
    store.deleteSession(session.id);
    return json({ ok: true });
  }
  const fileMatch = path.match(/^\/api\/sessions\/(\d+)\/file$/);
  if (fileMatch && method === "GET") {
    const session = store.getSession(Number(fileMatch[1]));
    if (!session) return json({ code: "NOT_FOUND", error: "Sessão não encontrada." }, 404);
    try {
      const content = await readProductFile(session.worktreePath, url.searchParams.get("path") ?? "");
      return json({ path: url.searchParams.get("path"), content, html: renderMarkdown(content) });
    } catch (error) {
      return json({ code: "FILE_ERROR", error: (error as Error).message }, 400);
    }
  }
  const commentMatch = path.match(/^\/api\/sessions\/(\d+)\/comments$/);
  if (commentMatch && method === "POST") {
    const session = store.getSession(Number(commentMatch[1]));
    if (!session) return json({ code: "NOT_FOUND", error: "Sessão não encontrada." }, 404);
    const data = await body(request);
    const commentBody = text(data.body, 80_000);
    if (!commentBody) return json({ code: "EMPTY", error: "Comentário vazio." }, 400);
    const comment = store.addComment({
      sessionId: session.id,
      targetKind: text(data.targetKind, 20) === "response" ? "response" : "file",
      path: text(data.path, 500),
      quote: text(data.quote, 8_000),
      summary: text(data.summary, 2_000),
      body: commentBody,
    });
    return json({ comment }, 201);
  }
  const deleteCommentMatch = path.match(/^\/api\/sessions\/(\d+)\/comments\/(\d+)$/);
  if (deleteCommentMatch && method === "DELETE") {
    const comment = store.getComment(Number(deleteCommentMatch[2]));
    if (!comment || comment.sessionId !== Number(deleteCommentMatch[1])) {
      return json({ code: "NOT_FOUND", error: "Comentário não encontrado." }, 404);
    }
    store.deleteComment(comment.id);
    return json({ ok: true });
  }
  const sendMatch = path.match(/^\/api\/sessions\/(\d+)\/send$/);
  if (sendMatch && method === "POST") {
    const session = store.getSession(Number(sendMatch[1]));
    if (!session) return json({ code: "NOT_FOUND", error: "Sessão não encontrada." }, 404);
    if (session.status === "working") return json({ code: "BUSY", error: "O DH ainda está trabalhando." }, 409);
    const comments = store.listComments(session.id, true);
    if (!comments.length) return json({ code: "EMPTY_QUEUE", error: "Não há comentários na fila." }, 400);
    if (!existsSync(session.worktreePath)) return json({ code: "WORKTREE_MISSING", error: "Worktree não existe." }, 409);
    try {
      const runId = await dh.start({
        workspace: session.worktreePath,
        sessionId: session.dshSessionId,
        prompt: promptFor(session, comments),
        skill: skillBrainstorm(),
      });
      store.markCommentsSent(comments.map((comment) => comment.id));
      const updated = store.updateSession(session.id, { status: "working", runId, response: "" });
      void pollRun(session.id, runId);
      return json({ session: updated });
    } catch (error) {
      return json({ code: "DH_ERROR", error: (error as Error).message }, 502);
    }
  }
  const finishMatch = path.match(/^\/api\/sessions\/(\d+)\/finish$/);
  if (finishMatch && method === "POST") {
    const session = store.getSession(Number(finishMatch[1]));
    if (!session) return json({ code: "NOT_FOUND", error: "Sessão não encontrada." }, 404);
    const workspace = store.getWorkspace(session.workspaceId);
    if (!workspace) return json({ code: "NO_WORKSPACE", error: "Workspace não encontrado." }, 409);
    const data = await body(request);
    const message = text(data.message, 500) || `brainstorm: ${session.title}`;
    const token = githubToken();
    if (!token) {
      return json(
        { code: "GITHUB_TOKEN_MISSING", error: "Conecte o GitHub na interface ou configure GITHUB_TOKEN no Secret fred-env." },
        422,
      );
    }
    try {
      const result = await finishSession({
        root: workspace.path,
        worktree: session.worktreePath,
        branch: session.branch,
        message,
        token,
        baseBranch: workspace.branch || "main",
        url: workspace.url,
      });
      store.updateSession(session.id, {
        status: "closed",
        response: `${session.response}\n\nSessão encerrada. Commit ${result.commit}.${result.prUrl ? ` PR: ${result.prUrl}` : ""}`.trim(),
      });
      return json({ ok: true, ...result, branch: session.branch });
    } catch (error) {
      return json({ code: "FINISH_FAILED", error: (error as Error).message }, 422);
    }
  }
  return null;
}

function staticFile(path: string): Response | null {
  const map: Record<string, string> = {
    "/": "index.html",
    "/index.html": "index.html",
    "/app.js": "app.js",
    "/app.css": "app.css",
    "/login": "login.html",
    "/login.html": "login.html",
    "/login.js": "login.js",
  };
  const name = map[path];
  if (!name) return null;
  const file = join(config.publicDir, name);
  if (!existsSync(file)) return new Response("Not found", { status: 404 });
  const type = name.endsWith(".js") ? "text/javascript; charset=utf-8" : name.endsWith(".css") ? "text/css; charset=utf-8" : "text/html; charset=utf-8";
  return new Response(Bun.file(file), {
    headers: {
      "content-type": type,
      "cache-control": "no-store",
      "content-security-policy":
        "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
    },
  });
}

resumePolls();

const server = Bun.serve({
  port: config.port,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return json({ status: "ok", version: "0.1.0" });
    if (url.pathname === "/api/login" && request.method === "POST") {
      return (await api(request, url)) ?? json({ code: "NOT_FOUND" }, 404);
    }
    if (url.pathname === "/login" || url.pathname === "/login.js" || url.pathname === "/app.css") {
      const file = staticFile(url.pathname);
      if (file) return file;
    }
    if (url.pathname.startsWith("/api/") && !authenticated(request, config)) {
      return json({ code: "UNAUTHORIZED", error: "Faça login." }, 401);
    }
    if (!authenticated(request, config)) {
      return new Response(null, { status: 302, headers: { location: "/login" } });
    }
    if (url.pathname === "/auth/github" && request.method === "GET") {
      return startGithub(request);
    }
    if (url.pathname === "/auth/github/callback" && request.method === "GET") {
      return finishGithub(request, url);
    }
    if (url.pathname.startsWith("/api/")) {
      const response = await api(request, url);
      if (response) return response;
      return json({ code: "NOT_FOUND", error: "Rota não encontrada." }, 404);
    }
    return staticFile(url.pathname) ?? new Response("Not found", { status: 404 });
  },
});

console.log(`[fred] escutando em :${server.port}`);
