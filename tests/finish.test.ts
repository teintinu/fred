import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorktree, ensureProductDocs, finishSession, git } from "../src/git";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("encerramento de sessão", () => {
  test("faz commit e push da branch para o remoto", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fred-finish-"));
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
    await createWorktree(root, worktree, "fred/finish");
    ensureProductDocs(worktree);
    writeFileSync(join(worktree, "product", "PRD.md"), "# PRD\n\nAlterado.\n");
    const result = await finishSession({
      root,
      worktree,
      branch: "fred/finish",
      message: "brainstorm test",
      token: "",
      baseBranch: "main",
      url: remote,
    });
    expect(result.commit.length).toBeGreaterThan(10);
    const branch = await git(remote, ["branch", "--list", "fred/finish"]);
    expect(branch.stdout).toContain("fred/finish");
  });
});
