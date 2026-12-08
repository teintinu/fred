import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/store";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("store de sessões", () => {
  test("cria sessão e mantém comentários em fila", () => {
    const dir = mkdtempSync(join(tmpdir(), "fred-store-"));
    dirs.push(dir);
    const store = new Store(dir);
    const workspace = store.addWorkspace({ name: "w", url: "https://example.com/w.git", path: dir, branch: "main" });
    const session = store.createSession({
      workspaceId: workspace.id,
      type: "brainstorm",
      title: "S",
      branch: "fred/s",
      worktreePath: join(dir, "wt"),
      dshSessionId: "dsh-s",
    });
    const comment = store.addComment({ sessionId: session.id, targetKind: "file", path: "product/PRD.md", quote: "q", summary: "s", body: "b" });
    expect(store.listComments(session.id, true)).toHaveLength(1);
    store.markCommentsSent([comment.id]);
    expect(store.listComments(session.id, true)).toHaveLength(0);
    store.deleteSession(session.id);
    expect(store.getSession(session.id)).toBeNull();
    store.close();
  });
});
