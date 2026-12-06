import type { Store } from "./store";
import type { GitHubPullsService } from "./github-pulls";

export interface AutoMergeResult {
  jobId: number;
  prUrl: string;
  action: "merged" | "waiting" | "manual" | "failed" | "already";
  detail: string;
}

function completeTask(store: Store, taskId: number): void {
  const task = store.getTask(taskId);
  if (!task || task.status === "done") return;
  store.updateTaskStatus(task.id, "done");
  const feature = store.getFeature(task.featureId);
  const tasks = task.featureId ? store.listTasksByFeature(task.featureId) : [];
  if (
    feature &&
    feature.phase === "implementacao" &&
    tasks.length > 0 &&
    tasks.every((item) => item.status === "done")
  ) {
    store.setFeaturePhase(feature.id, "deploy");
    store.addEvent("deploy", `Feature pronta para alfa: ${feature.key}`, "Todas as tarefas foram mergeadas.");
  }
}

export async function processAutoMerges(
  store: Store,
  pulls: GitHubPullsService,
): Promise<AutoMergeResult[]> {
  const results: AutoMergeResult[] = [];
  const jobs = store
    .listAgentJobs()
    .filter((job) => job.prUrl && job.taskId && !job.cleanedAt && !["merged", "manual"].includes(job.mergeStatus));
  for (const job of jobs) {
    const task = store.getTask(job.taskId);
    if (!task) continue;
    if (task.mergePolicy !== "pm") {
      store.updateAgentJob(job.id, { mergeStatus: "manual", mergeSource: task.mergeSource });
      if (task.status !== "review") store.updateTaskStatus(task.id, "review");
      store.addEvent("deploy", `Merge manual do PO: ${task.title}`, job.prUrl);
      results.push({ jobId: job.id, prUrl: job.prUrl, action: "manual", detail: "Checkbox/configuração exige merge do PO." });
      continue;
    }
    try {
      const pr = await pulls.pullRequest(job.prUrl);
      if (pr.merged) {
        store.updateAgentJob(job.id, { mergeStatus: "merged", mergeActor: "pm", mergedAt: new Date().toISOString(), mergeSource: task.mergeSource });
        completeTask(store, task.id);
        results.push({ jobId: job.id, prUrl: job.prUrl, action: "already", detail: "PR já estava mergeado." });
        continue;
      }
      if (pr.state !== "open" || pr.draft || pr.mergeable === false) {
        store.updateAgentJob(job.id, { mergeStatus: "waiting" });
        results.push({ jobId: job.id, prUrl: job.prUrl, action: "waiting", detail: "PR não está pronto para merge." });
        continue;
      }
      if (pr.mergeStateStatus === "behind") {
        await pulls.updateBranch(job.prUrl);
        store.updateAgentJob(job.id, { mergeStatus: "waiting" });
        results.push({ jobId: job.id, prUrl: job.prUrl, action: "waiting", detail: "Branch atualizada; aguardando checks." });
        continue;
      }
      const checks = await pulls.checks(job.prUrl);
      if (checks.state === "pending" || checks.state === "unknown") {
        store.updateAgentJob(job.id, { mergeStatus: "waiting" });
        results.push({ jobId: job.id, prUrl: job.prUrl, action: "waiting", detail: checks.detail });
        continue;
      }
      if (checks.state !== "success") {
        store.updateAgentJob(job.id, { mergeStatus: "manual", mergeSource: task.mergeSource });
        store.updateTaskStatus(task.id, "review");
        await pulls.comment(job.prUrl, `Merge automático bloqueado: ${checks.detail}\nAguardando decisão do PO.`);
        store.addEvent("deploy", `Merge bloqueado por checks: ${task.title}`, checks.detail);
        results.push({ jobId: job.id, prUrl: job.prUrl, action: "manual", detail: checks.detail });
        continue;
      }
      await pulls.comment(
        job.prUrl,
        [
          "Merge executado pelo PM Fred.",
          `Política: ${task.mergePolicy} (${task.mergeSource}).`,
          `Checks: ${checks.detail}`,
          "Método: squash.",
        ].join("\n"),
      );
      const merged = await pulls.merge(job.prUrl, "squash");
      store.updateAgentJob(job.id, {
        mergeStatus: "merged",
        mergeActor: "pm",
        mergedAt: new Date().toISOString(),
        mergeSource: task.mergeSource,
      });
      completeTask(store, task.id);
      store.addEvent("deploy", `Merge automático pelo PM: ${task.title}`, `${job.prUrl} · ${merged.sha}`);
      results.push({ jobId: job.id, prUrl: job.prUrl, action: "merged", detail: merged.sha || "merge concluído" });
    } catch (error) {
      store.updateAgentJob(job.id, { mergeStatus: "manual", mergeSource: task.mergeSource });
      store.updateTaskStatus(task.id, "review");
      store.addEvent("deploy", `Merge automático falhou: ${task.title}`, (error as Error).message.slice(0, 300));
      results.push({ jobId: job.id, prUrl: job.prUrl, action: "failed", detail: (error as Error).message });
    }
  }
  return results;
}
