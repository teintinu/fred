import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Store } from "./store";
import type { GitHubPullsService } from "./github-pulls";

function git(root: string, args: string[]): { ok: boolean; out: string } {
  const result = spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 1_000_000,
  });
  return { ok: result.status === 0, out: (result.stderr || result.stdout || "").trim() };
}

export function removeJobWorktrees(job: { id: number; worktreePath: string; branch: string }): string {
  const worktree = job.worktreePath;
  const prWorktree = worktree ? join(dirname(worktree), `pr-job-${job.id}`) : "";
  const root = worktree ? join(dirname(dirname(worktree)), "root") : "";
  let note = "";
  try {
    if (worktree && existsSync(worktree)) {
      if (root && existsSync(root)) {
        const removed = git(root, ["worktree", "remove", "--force", worktree]);
        if (!removed.ok) {
          rmSync(worktree, { recursive: true, force: true });
          note = "worktree removido à força.";
        }
      } else {
        rmSync(worktree, { recursive: true, force: true });
      }
    }
    if (prWorktree && existsSync(prWorktree)) {
      if (root && existsSync(root)) {
        const removed = git(root, ["worktree", "remove", "--force", prWorktree]);
        if (!removed.ok) rmSync(prWorktree, { recursive: true, force: true });
      } else {
        rmSync(prWorktree, { recursive: true, force: true });
      }
    }
    if (root && existsSync(root)) {
      git(root, ["worktree", "prune"]);
      if (job.branch) git(root, ["branch", "-D", job.branch]);
      git(root, ["branch", "-D", `agent/pr-job-${job.id}`]);
    }
  } catch (error) {
    note = (error as Error).message.slice(0, 300);
  }
  return note;
}

export interface CleanupResult {
  jobId: number;
  prUrl: string;
  cleaned: boolean;
  note: string;
}

export async function cleanupMergedAgentPRs(
  store: Store,
  pulls: GitHubPullsService,
): Promise<CleanupResult[]> {
  const results: CleanupResult[] = [];
  const jobs = store.listAgentJobs().filter((job) => job.prUrl && !job.cleanedAt);
  for (const job of jobs) {
    let merged = false;
    try {
      merged = (await pulls.pullRequest(job.prUrl)).merged;
    } catch {
      continue;
    }
    if (!merged) continue;
    const note = removeJobWorktrees(job);
    try {
      store.updateAgentJob(job.id, { cleanedAt: new Date().toISOString() });
      if (job.taskId) {
        const task = store.getTask(job.taskId);
        if (task && task.status !== "done") {
          store.updateTaskStatus(task.id, "done");
          store.addEvent("kanban", `Tarefa concluída pelo merge: ${task.title}`, job.prUrl);
          const feature = store.getFeature(task.featureId);
          const featureTasks = task.featureId ? store.listTasksByFeature(task.featureId) : [];
          if (
            feature &&
            feature.phase === "implementacao" &&
            featureTasks.length > 0 &&
            featureTasks.every((item) => item.status === "done")
          ) {
            store.setFeaturePhase(feature.id, "deploy");
            store.addEvent("deploy", `Feature pronta para alfa: ${feature.key}`, "Todas as tarefas de implementação foram mergeadas.");
          }
        }
      }
      store.addEvent("openhands", `PR mergeado e limpo: ${job.title}`, job.prUrl);
      results.push({ jobId: job.id, prUrl: job.prUrl, cleaned: true, note });
    } catch (error) {
      results.push({
        jobId: job.id,
        prUrl: job.prUrl,
        cleaned: false,
        note: (error as Error).message.slice(0, 300),
      });
    }
  }
  return results;
}
