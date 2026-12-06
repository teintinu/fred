import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/store";
import type { GitHubPullsService } from "../src/github-pulls";
import { cleanupMergedAgentPRs } from "../src/pr-cleanup";

let dir = "";
let store: Store;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "fred-pr-cleanup-"));
  store = new Store(dir);
});

afterAll(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("limpeza de PR mergeado", () => {
  test("não mexe em job sem PR ou PR aberto", async () => {
    const conversation = store.createConversation(1, "Limpeza");
    store.createAgentJob({
      conversationId: conversation.id,
      title: "Sem PR",
      brief: "brief",
      prUrl: "",
    });
    const fake = {
      pullRequest: async () => ({
        number: 1, url: "https://github.com/a/b/pull/1", title: "x", state: "open", merged: false,
        draft: false, baseRef: "main", headRef: "agent/job-1",
      }),
    } as unknown as GitHubPullsService;
    const results = await cleanupMergedAgentPRs(store, fake);
    expect(results).toHaveLength(0);
  });

  test("marca job mergeado como limpo e conclui a tarefa", async () => {
    const feature = store.createFeature({ title: "Feature limpa", stage: "desenvolvimento" });
    const task = store.createTask({
      title: "Implementar limpeza",
      featureId: feature.id,
      status: "progress",
    });
    const conversation = store.createConversation(1, "Limpeza 2");
    const job = store.createAgentJob({
      conversationId: conversation.id,
      taskId: task.id,
      title: "Com PR",
      brief: "brief",
      prUrl: "https://github.com/a/b/pull/2",
    });
    store.updateAgentJob(job.id, { worktreePath: join(dir, "missing", "job-2"), branch: "agent/job-2" });
    const fake = {
      pullRequest: async () => ({
        number: 2, url: "https://github.com/a/b/pull/2", title: "x", state: "closed", merged: true,
        draft: false, baseRef: "main", headRef: "agent/job-2",
      }),
    } as unknown as GitHubPullsService;
    const results = await cleanupMergedAgentPRs(store, fake);
    expect(results).toHaveLength(1);
    expect(results[0]?.cleaned).toBe(true);
    expect(store.getAgentJob(job.id)?.cleanedAt).toBeTruthy();
    expect(store.getTask(task.id)?.status).toBe("done");
    expect(store.getFeature(feature.id)?.phase).toBe("deploy");
  });
});
