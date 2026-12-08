import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorktree, ensureProductDocs, finishSession, git } from "../src/git";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  globalThis.fetch = originalFetch;
});
const originalFetch = globalThis.fetch;

describe("encerramento com PR", () => {
  test("faz push e cria PR quando há token", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fred-pr-"));
    dirs.push(dir);
    const seed = join(dir, "seed");
    const remote = join(dir, "remote.git");
    await git(dir, ["init", "-q", "-b", "main", seed]);
    await git(seed, ["config", "user.email", "t@t"]);
    await git(seed, ["config", "user.name", "T"]);
    writeFileSync(join(seed, "README.md"), "x");
    await git(seed, ["add", "."]);
    await git(seed, ["commit", "-qm", "init"]);
    await git(dir, ["clone", "-q", "--bare", seed, remote]);
    const root = join(dir, "root");
    await git(dir, ["clone", "-q", remote, root]);
    await git(root, ["config", "user.email", "t@t"]);
    await git(root, ["config", "user.name", "T"]);
    const worktree = join(dir, "wt");
    await createWorktree(root, worktree, "fred/pr");
    ensureProductDocs(worktree);
    writeFileSync(join(worktree, "product", "PRD.md"), "# PRD\n\nPR.\n");
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ html_url: "https://github.com/acme/repo/pull/1" }), { status: 201 })) as typeof fetch;
    const result = await finishSession({
      root,
      worktree,
      branch: "fred/pr",
      message: "brainstorm PR",
      token: "token-test",
      baseBranch: "main",
      url: "https://github.com/acme/repo.git",
    });
    expect(result.prUrl).toBe("https://github.com/acme/repo/pull/1");
  });
});
