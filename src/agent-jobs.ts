import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import type { LlmProvider } from "./providers/types";
import type { AgentJobRecord, Store } from "./store";
import type { OpenHandsService } from "./openhands";

export interface PlannedJob {
  title: string;
  brief: string;
  role: string;
  deliverable: string;
  taskId?: number;
}

interface JobEvents {
  broadcast: (areas: string[], payload?: Record<string, unknown>) => void;
  addEvent: (kind: string, title: string, detail: string) => void;
}

const MAX_JOBS = 4;
const POLL_MS = 4_000;
const MAX_WAIT_MS = 30 * 60_000;
const ROLES = new Set(["pm", "dba", "ux", "ui", "pd", "secops", "sre", "de", "ds", "da"]);

function fallbackJob(request: string, pmReply: string): PlannedJob {
  return {
    title: request.replace(/\s+/g, " ").trim().slice(0, 72) || "Executar tarefa",
    brief: `${request}\n\nDecisão do PM:\n${pmReply}`,
    role: "pm",
    deliverable: "Resultado da tarefa",
  };
}

function parsePlannedJobs(text: string): PlannedJob[] {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return [];
  try {
    const raw = JSON.parse(text.slice(start, end + 1)) as unknown;
    if (!Array.isArray(raw)) return [];
    const jobs: PlannedJob[] = [];
    for (const item of raw.slice(0, MAX_JOBS)) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      const title = typeof record.title === "string" ? record.title.trim() : "";
      const brief = typeof record.brief === "string" ? record.brief.trim() : "";
      if (!title || !brief) continue;
      const role = typeof record.role === "string" && ROLES.has(record.role) ? record.role : "pm";
      const deliverable = typeof record.deliverable === "string" ? record.deliverable.trim() : "";
      jobs.push({ title: title.slice(0, 120), brief, role, deliverable });
    }
    return jobs;
  } catch {
    return [];
  }
}

export async function planAgentJobs(input: {
  llm: LlmProvider | null;
  request: string;
  pmReply: string;
  workspaceContext: string;
  split: boolean;
}): Promise<PlannedJob[]> {
  if (!input.split || !input.llm) return [fallbackJob(input.request, input.pmReply)];
  const system = `Você é o PM do Fred. Decomponha o pedido em tarefas independentes para agentes paralelos.
Responda somente com um array JSON, sem Markdown, no formato:
[{"title":"nome curto","brief":"instrução completa e autocontida","role":"pm|dba|ux|ui|pd|secops|sre|de|ds|da","deliverable":"código, especificação, documento de arquitetura ou protótipo"}]
Use de 1 a 4 tarefas. Cada tarefa deve poder rodar em um worktree isolado sem depender da outra. Não inclua workspace, pendências, kanban ou configuração do Fred.`;
  try {
    const reply = await input.llm.complete({
      system,
      messages: [
        {
          role: "user",
          content: `Pedido do PO:\n${input.request}\n\nPlano do PM:\n${input.pmReply}\n\nContexto do workspace:\n${input.workspaceContext.slice(0, 18_000)}`,
        },
      ],
    });
    const jobs = parsePlannedJobs(reply);
    return jobs.length > 0 ? jobs : [fallbackJob(input.request, input.pmReply)];
  } catch {
    return [fallbackJob(input.request, input.pmReply)];
  }
}

function slug(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32) || "tarefa";
}

function chmodTree(path: string): void {
  try {
    const stat = statSync(path);
    chmodSync(path, stat.isDirectory() ? 0o775 : 0o664);
    if (!stat.isDirectory()) return;
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      if (entry.isDirectory()) chmodTree(join(path, entry.name));
      else if (entry.isFile()) chmodSync(join(path, entry.name), 0o664);
    }
  } catch {
    // permissão é melhor esforço; o executor informa se não puder escrever
  }
}

function createWorktree(root: string, path: string, branch: string): string {
  mkdirSync(dirname(path), { recursive: true });
  const result = spawnSync(
    "git",
    ["-C", root, "worktree", "add", "-b", branch, path, "HEAD"],
    { encoding: "utf8", timeout: 45_000, maxBuffer: 2_000_000 },
  );
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || "git worktree add falhou").trim().slice(0, 500));
  }
  chmodTree(path);
  try {
    chmodTree(join(root, ".git"));
  } catch {
    // o worktree ainda pode funcionar para leitura
  }
  return path;
}

function runGit(path: string, args: string[], env: Record<string, string> = {}): { ok: boolean; out: string } {
  const result = spawnSync("git", ["-C", path, ...args], {
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 2_000_000,
    env: { ...process.env, ...env },
  });
  return {
    ok: result.status === 0,
    out: (result.stdout || result.stderr || "").trim(),
  };
}

function githubRepo(remote: string): { owner: string; repo: string } | null {
  const match = remote.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/i);
  if (!match) return null;
  return { owner: match[1]!, repo: match[2]! };
}

function changedPaths(worktreePath: string, baseBranch: string): { path: string; deleted: boolean }[] {
  const result = new Map<string, boolean>();
  const diff = runGit(worktreePath, ["diff", "--name-status", baseBranch]);
  if (diff.ok) {
    for (const line of diff.out.split("\n")) {
      if (!line.trim()) continue;
      const fields = line.split("\t");
      const state = fields[0] ?? "";
      const path = fields[fields.length - 1] ?? "";
      if (!path) continue;
      result.set(path, state.startsWith("D"));
    }
  }
  const untracked = runGit(worktreePath, ["ls-files", "--others", "--exclude-standard"]);
  if (untracked.ok) {
    for (const path of untracked.out.split("\n")) {
      if (path.trim()) result.set(path, false);
    }
  }
  return [...result.entries()].map(([path, deleted]) => ({ path, deleted }));
}

function copyChanges(source: string, target: string, changes: { path: string; deleted: boolean }[]): number {
  let copied = 0;
  for (const change of changes) {
    const destination = join(target, change.path);
    if (change.deleted) {
      rmSync(destination, { force: true });
      continue;
    }
    const from = join(source, change.path);
    try {
      mkdirSync(dirname(destination), { recursive: true });
      copyFileSync(from, destination);
      copied += 1;
    } catch {
      // arquivo removido ou ilegível; o git status dirá o restante
    }
  }
  return copied;
}

async function createPullRequest(input: {
  worktreePath: string;
  rootPath: string;
  branch: string;
  baseBranch: string;
  jobId: number;
  title: string;
  deliverable: string;
  role: string;
  token: string;
  apiUrl: string;
  result: string;
  mergePolicy: string;
  mergeSource: string;
}): Promise<{ url: string; note: string }> {
  const remote = runGit(input.rootPath, ["remote", "get-url", "origin"]);
  if (!remote.ok) return { url: "", note: "Repositório remoto não encontrado." };
  const parsed = githubRepo(remote.out);
  if (!parsed) return { url: "", note: "Remoto não é GitHub." };

  const changes = changedPaths(input.worktreePath, input.baseBranch);
  if (changes.length === 0) return { url: "", note: "Nenhuma alteração para abrir PR." };

  const prWorktree = join(dirname(input.worktreePath), `pr-job-${input.jobId}`);
  const prBranch = `agent/pr-job-${input.jobId}`;
  if (!statSync(prWorktree, { throwIfNoEntry: false })) {
    const created = runGit(input.rootPath, [
      "worktree", "add", "-b", prBranch, prWorktree, input.baseBranch,
    ]);
    if (!created.ok) return { url: "", note: `worktree de PR falhou: ${created.out.slice(0, 200)}` };
  }
  if (copyChanges(input.worktreePath, prWorktree, changes) === 0) {
    return { url: "", note: "Nenhum arquivo pôde ser copiado para o PR." };
  }
  runGit(prWorktree, ["add", "-A"]);
  const committed = runGit(prWorktree, [
    "-c", "user.name=Fred",
    "-c", "user.email=fred@teintinu.com",
    "commit", "-m", `agent: ${input.title}`,
  ]);
  if (!committed.ok) return { url: "", note: `git commit falhou: ${committed.out.slice(0, 300)}` };

  const askpass = join(tmpdir(), `fred-askpass-${process.pid}-${Date.now()}.sh`);
  try {
    writeFileSync(
      askpass,
      '#!/bin/sh\ncase "$1" in\n  *Username*) printf "%s\\n" "x-access-token" ;;\n  *) printf "%s\\n" "$FRED_GIT_TOKEN" ;;\nesac\n',
      { mode: 0o700 },
    );
    const pushed = runGit(prWorktree, ["push", "-u", "origin", prBranch], {
      GIT_ASKPASS: askpass,
      GIT_TERMINAL_PROMPT: "0",
      FRED_GIT_TOKEN: input.token,
    });
    if (!pushed.ok) return { url: "", note: `git push falhou: ${pushed.out.slice(0, 300)}` };
  } finally {
    rmSync(askpass, { force: true });
  }

  const body = [
    `Tarefa delegada pelo Fred: ${input.title}.`,
    `Papel do agente: ${input.role}.`,
    `Entregável: ${input.deliverable || "resultado da tarefa"}.`,
    "Trabalho executado em worktree isolado. Este PR não foi aprovado nem mergeado pelo agente.",
    "A aprovação é do PO ou do fluxo de review do Fred.",
    "",
    `## Política de merge
Executor: ${input.mergePolicy === "pm" ? "PM automático" : "PO manual"}.
Origem: ${input.mergeSource}.`,
    "",
    "## Como testar localmente",
    input.result.trim()
      ? input.result.trim().slice(0, 4_000)
      : "Execute os testes e o build do repositório no worktree deste PR e confirme os critérios de aceite da tarefa.",
  ].join("\n\n");
  const response = await fetch(
    `${input.apiUrl.replace(/\/+$/, "")}/repos/${parsed.owner}/${parsed.repo}/pulls`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${input.token}`,
        accept: "application/vnd.github+json",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        title: `[Fred] ${input.title}`,
        head: prBranch,
        base: input.baseBranch,
        draft: true,
        body,
      }),
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 300);
    return { url: "", note: `GitHub recusou o PR (HTTP ${response.status}): ${detail}` };
  }
  const payload = (await response.json()) as { html_url?: unknown };
  return {
    url: typeof payload.html_url === "string" ? payload.html_url : "",
    note: "",
  };
}

export class AgentJobRunner {
  private timers = new Map<number, ReturnType<typeof setInterval>>();
  private polling = new Set<number>();
  private startedAt = new Map<number, number>();
  private delivered = new Set<number>();

  constructor(
    private readonly store: Store,
    private readonly openhands: OpenHandsService,
    private readonly events: JobEvents,
    private readonly github: () => { token: string; apiUrl: string } = () => ({ token: "", apiUrl: "https://api.github.com" }),
  ) {}

  async start(input: {
    conversationId: number;
    workspaceId: number;
    workspacePath: string;
    baseBranch: string;
    workspaceContext: string;
    pmReply: string;
    jobs: PlannedJob[];
  }): Promise<AgentJobRecord[]> {
    const started: AgentJobRecord[] = [];
    for (const planned of input.jobs.slice(0, MAX_JOBS)) {
      const job = this.store.createAgentJob({
        conversationId: input.conversationId,
        workspaceId: input.workspaceId,
        title: planned.title,
        brief: planned.brief,
        role: planned.role,
        deliverable: planned.deliverable,
        baseBranch: input.baseBranch,
        taskId: planned.taskId,
      });
      const branch = `agent/job-${job.id}-${slug(planned.title)}`;
      const worktreePath = join(dirname(input.workspacePath), "worktrees", `job-${job.id}`);
      try {
        createWorktree(input.workspacePath, worktreePath, branch);
        this.store.updateAgentJob(job.id, { status: "running", branch, worktreePath });
        const prompt = [
          `Você é o agente ${planned.role.toUpperCase()} do Fred, executando uma tarefa delegada sem conversa direta com o PO.`,
          `Tarefa: ${planned.title}`,
          `Brief: ${planned.brief}`,
          `Entrega esperada: ${planned.deliverable || "resultado da tarefa"}.`,
          `Workspace isolado: ${worktreePath} · branch ${branch}.`,
          `Contexto do PM:\n${input.pmReply}`,
          `Contexto do projeto:\n${input.workspaceContext.slice(0, 12_000)}`,
          "Trabalhe apenas neste worktree. Preserve comportamento, rode testes e build aplicáveis. Você pode criar branch, commit e PR; nunca aprove, faça merge, crie tag ou faça deploy.",
          "Ao terminar, responda com o que mudou, evidências de teste, caminho do worktree e pendências.",
          "Inclua uma seção Como testar localmente com comandos de instalação, teste e build.",
        ].join("\n\n");
        const created = await this.openhands.createConversation(prompt, undefined, worktreePath, true);
        this.store.updateAgentJob(job.id, {
          openhandsConversationId: created.id,
          openhandsUrl: created.url,
        });
        started.push(this.store.getAgentJob(job.id)!);
        this.startPolling(job.id, created.id);
      } catch (error) {
        this.store.updateAgentJob(job.id, {
          status: "error",
          error: (error as Error).message.slice(0, 1_000),
        });
        this.events.addEvent("openhands", `Tarefa falhou: ${planned.title}`, (error as Error).message);
      }
    }
    if (started.length === 0) {
      this.store.updateConversation(input.conversationId, { status: "idle" });
      this.store.addConversationMessage({
        conversationId: input.conversationId,
        role: "assistant",
        agentRole: "pm",
        content: "Não consegui iniciar nenhuma execução. O worktree ou a conversa do OpenHands falhou.",
        mode: "text",
        intent: "agent.error",
      });
    } else {
      this.store.updateConversation(input.conversationId, { status: "working" });
    }
    this.events.broadcast(["conversations", "conversation", "jobs"], { conversationId: input.conversationId });
    return started;
  }

  list(conversationId: number): AgentJobRecord[] {
    return this.store.listAgentJobs(conversationId);
  }

  resumeRunning(): void {
    for (const job of this.store.listAgentJobs()) {
      if (job.status !== "running" || !job.openhandsConversationId) continue;
      if (this.timers.has(job.id)) continue;
      this.startedAt.set(job.id, Date.now());
      this.startPolling(job.id, job.openhandsConversationId);
    }
  }

  private startPolling(jobId: number, openhandsId: string): void {
    this.startedAt.set(jobId, Date.now());
    const timer = setInterval(() => void this.poll(jobId, openhandsId), POLL_MS);
    this.timers.set(jobId, timer);
    void this.poll(jobId, openhandsId);
  }

  private stopPolling(jobId: number): void {
    const timer = this.timers.get(jobId);
    if (timer) clearInterval(timer);
    this.timers.delete(jobId);
    this.polling.delete(jobId);
    this.startedAt.delete(jobId);
  }

  private async poll(jobId: number, openhandsId: string): Promise<void> {
    if (this.polling.has(jobId) || this.delivered.has(jobId)) return;
    this.polling.add(jobId);
    try {
      const info = await this.openhands.getConversation(openhandsId);
      if (!info) return;
      const started = this.startedAt.get(jobId) ?? Date.now();
      if (Date.now() - started > MAX_WAIT_MS) {
        await this.finish(jobId, "error", "", "Tempo máximo de execução excedido.");
        return;
      }
      if (!["finished", "error", "stuck"].includes(info.execution_status)) return;
      if (info.execution_status === "finished") {
        const result = await this.openhands.finalResponse(openhandsId);
        await this.finish(jobId, "done", result || "OpenHands terminou sem resposta textual.", "");
      } else {
        await this.finish(jobId, "error", "", `OpenHands terminou com status ${info.execution_status}.`);
      }
    } catch {
      // falha transitória; segue o polling
    } finally {
      this.polling.delete(jobId);
    }
  }

  private async finish(jobId: number, status: "done" | "error", result: string, error: string): Promise<void> {
    if (this.delivered.has(jobId)) return;
    this.delivered.add(jobId);
    const current = this.store.getAgentJob(jobId);
    if (!current) return;
    let prUrl = "";
    let finalResult = result;
    if (status === "done") {
      const existing = result.match(/https:\/\/github\.com\/[^\s)]+\/pull\/\d+/i)?.[0] ?? "";
      if (existing) {
        prUrl = existing;
      } else {
        const github = this.github();
        if (!github.token) {
          finalResult = `${result}\n\nPR não criado: token GitHub ausente.`;
        } else {
          try {
            const opened = await createPullRequest({
              worktreePath: current.worktreePath,
              rootPath: join(dirname(dirname(current.worktreePath)), "root"),
              branch: current.branch,
              baseBranch: current.baseBranch || "main",
              jobId: current.id,
              title: current.title,
              deliverable: current.deliverable,
              role: current.role,
              token: github.token,
              apiUrl: github.apiUrl || "https://api.github.com",
              result: finalResult,
              mergePolicy: current.taskId ? (this.store.getTask(current.taskId)?.mergePolicy ?? "po") : "po",
              mergeSource: current.taskId ? (this.store.getTask(current.taskId)?.mergeSource ?? "default") : "default",
            });
            if (opened.url) {
              prUrl = opened.url;
            } else if (opened.note) {
              finalResult = `${result}\n\nPR: ${opened.note}`;
            }
          } catch (prError) {
            finalResult = `${result}\n\nPR não criado: ${(prError as Error).message.slice(0, 300)}`;
          }
        }
      }
    }
    const job = this.store.updateAgentJob(jobId, {
      status,
      result: finalResult.slice(0, 12_000),
      error,
      prUrl,
    });
    if (!job) return;
    const content =
      status === "done"
        ? `[${job.title}]\n${finalResult.slice(0, 8_000)}${prUrl ? `\n\nPR: ${prUrl}` : ""}`
        : `[${job.title}] Falhou: ${error}`;
    this.store.addConversationMessage({
      conversationId: job.conversationId,
      role: "assistant",
      agentRole: job.role,
      content,
      mode: "text",
      intent: status === "done" ? "agent.result" : "agent.error",
    });
    this.events.addEvent(
      "openhands",
      status === "done" ? `Tarefa concluída: ${job.title}` : `Tarefa falhou: ${job.title}`,
      content.slice(0, 240),
    );
    this.events.broadcast(["conversations", "conversation", "jobs"], {
      conversationId: job.conversationId,
    });
    this.stopPolling(jobId);

    const all = this.store.listAgentJobs(job.conversationId);
    if (all.every((item) => ["done", "error"].includes(item.status))) {
      const done = all.filter((item) => item.status === "done").length;
      const withPr = all.find((item) => item.prUrl);
      this.store.updateConversation(job.conversationId, {
        status: withPr ? "pr" : "idle",
        prUrl: withPr?.prUrl ?? "",
      });
      this.store.addConversationMessage({
        conversationId: job.conversationId,
        role: "assistant",
        agentRole: "pm",
        content: `Execuções concluídas: ${done} de ${all.length}. ${withPr ? `PR aberto: ${withPr.prUrl}. ` : ""}Os resultados estão nesta conversa.`,
        mode: "text",
        intent: "agent.summary",
      });
      this.events.broadcast(["conversations", "conversation"], { conversationId: job.conversationId });
    }
  }

  stopAll(): void {
    for (const id of [...this.timers.keys()]) this.stopPolling(id);
  }
}
