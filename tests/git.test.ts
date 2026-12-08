import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorktree, diff, ensureProductDocs, git, gitFiles } from "../src/git";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("worktree de sessão", () => {
  test("cria worktree em repositório vazio", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fred-empty-"));
    dirs.push(dir);
    await git(dir, ["init", "-b", "main"]);
    const worktree = join(dir, "wt");
    await createWorktree(dir, worktree, "fred/empty");
    ensureProductDocs(worktree);
    const files = await gitFiles(worktree);
    expect(files.length).toBe(4);
  });

  test("cria worktree e lista documentos novos em product/", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fred-git-"));
    dirs.push(dir);
    await git(dir, ["init", "-b", "main"]);
    await git(dir, ["config", "user.email", "t@t"]);
    await git(dir, ["config", "user.name", "T"]);
    writeFileSync(join(dir, "README.md"), "x");
    await git(dir, ["add", "."]);
    await git(dir, ["commit", "-m", "init"]);
    const worktree = join(dir, "wt");
    await createWorktree(dir, worktree, "fred/test");
    ensureProductDocs(worktree);
    const files = await gitFiles(worktree);
    expect(files.some((file) => file.path === "product/PRD.md" && file.status === "new")).toBe(true);
    await diff(worktree);
    const after = await gitFiles(worktree);
    expect(after.find((file) => file.path === "product/PRD.md")?.status).toBe("new");
  });
});
