import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildWorkspaceContext, needsWorkspaceContext } from "../src/workspace-context";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("contexto do workspace", () => {
  test("lê documentação, skills e histórico sem pedir checkout", () => {
    const root = mkdtempSync(join(tmpdir(), "fred-context-"));
    dirs.push(root);
    mkdirSync(join(root, "docs"), { recursive: true });
    mkdirSync(join(root, ".agents", "skills", "pm"), { recursive: true });
    mkdirSync(join(root, "src"), { recursive: true });
    writeFileSync(join(root, "AGENTS.md"), "AGENTS: regra de produto");
    writeFileSync(join(root, "docs", "arquitetura.txt"), "Arquitetura: portas e adapters");
    writeFileSync(join(root, ".agents", "skills", "pm", "SKILL.md"), "SKILL: entrevistar o PO");
    writeFileSync(join(root, "src", "server.ts"), "export const hello = 1;\n");
    const context = buildWorkspaceContext(root, [
      { role: "user", content: "quero refatorar tudo" },
      { role: "assistant", content: "vou analisar" },
    ]);
    expect(context).toContain("AGENTS: regra de produto");
    expect(context).toContain("Arquitetura: portas e adapters");
    expect(context).toContain("SKILL: entrevistar o PO");
    expect(context).toContain("src/server.ts");
    expect(context).toContain("quero refatorar tudo");
    expect(context).toContain("Não é necessário pedir checkout");
  });

  test("só usa contexto para brainstorm, refactor ou análise", () => {
    expect(needsWorkspaceContext("quero fazer um refactor de todo o Fred")).toBe(true);
    expect(needsWorkspaceContext("leia a documentação e as skills")).toBe(true);
    expect(needsWorkspaceContext("qual é o objetivo?", "brainstorm")).toBe(true);
    expect(needsWorkspaceContext("abra o kanban")).toBe(false);
  });
});
