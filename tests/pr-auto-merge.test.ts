import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/store";
import type { GitHubPullsService } from "../src/github-pulls";
import { processAutoMerges } from "../src/pr-auto-merge";

let dir = "";
let store: Store;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "fred-auto-merge-"));
  store = new Store(dir);
});

afterAll(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function job(policy: "pm" | "po") {
  const feature = store.createFeature({ title: "Feature merge", stage: "desenvolvimento" });
  const task = store.createTask({
    title: "Tarefa merge",
    featureId: feature.id,
    status: "progress",
    mergePolicy: policy,
    mergeSource: "checkbox",
  });
  const conversation = store.createConversation(1, "Merge");
  return {
    feature,
    task,
    job: store.createAgentJob({
      conversationId: conversation.id,
      taskId: task.id,
      title: "Job merge",
      brief: "brief",
      prUrl: "https://github.com/teintinu/fred/pull/99",
    }),
  };
}

function fake(merged = false): GitHubPullsService {
  return {
    pullRequest: async () => ({
      number: 99, url: "https://github.com/teintinu/fred/pull/99", title: "PR", state: "open",
      merged, draft: false, baseRef: "main", headRef: "agent/pr", headSha: "sha",
      mergeable: true, mergeStateStatus: "clean",
    }),
    checks: async () => ({ state: "success", total: 2, detail: "2 checks verdes." }),
    updateBranch: async () => undefined,
    comment: async () => undefined,
    merge: async () => ({ merged: true, message: "ok", sha: "abc123" }),
  } as unknown as GitHubPullsService;
}

describe("merge automático", () => {
  test("PM mergeia tarefa permitida", async () => {
    const item = job("pm");
    const results = await processAutoMerges(store, fake());
    expect(results[0]?.action).toBe("merged");
    expect(store.getTask(item.task.id)?.status).toBe("done");
    expect(store.getFeature(item.feature.id)?.phase).toBe("deploy");
    expect(store.getAgentJob(item.job.id)?.mergeStatus).toBe("merged");
  });

  test("tarefa PO fica para merge manual", async () => {
    const item = job("po");
    const results = await processAutoMerges(store, fake());
    expect(results[0]?.action).toBe("manual");
    expect(store.getTask(item.task.id)?.status).toBe("review");
    expect(store.getAgentJob(item.job.id)?.mergeStatus).toBe("manual");
  });
});
