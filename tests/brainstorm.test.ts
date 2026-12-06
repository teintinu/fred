import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrainstormService, buildFeatureIndex, featureSpecPath } from "../src/brainstorm";
import type { ConversationRecord } from "../src/store";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("brainstorm", () => {
  test("especificação de feature usa pasta em docs/features", () => {
    expect(
      featureSpecPath({ id: 12, key: "F-012", title: "Cobrança recorrente", summary: "" }),
    ).toBe("docs/features/F-012-cobranca-recorrente/spec.pt-BR.txt");
    expect(featureSpecPath({ id: 13, key: "", title: "Feature draft", summary: "" })).toBe(
      "docs/features/draft-13-feature-draft/spec.pt-BR.txt",
    );
  });

  test("índice de features preserva linhas e atualiza a feature", () => {
    const existing = [
      "INDICE DE FEATURES",
      "ATUALIZADO EM: 2026-12-05T00:00:00.000Z",
      "ID | CHAVE | TITULO | FASE | STATUS | CAMINHO",
      "1 | F-001 | Antiga | prototipacao | active | docs/features/F-001-antiga/spec.pt-BR.txt",
    ].join("\n");
    const index = buildFeatureIndex(existing, [
      { id: 1, key: "F-001", title: "Antiga", summary: "" },
      { id: 2, key: "", title: "Nova feature", summary: "" },
    ]);
    expect(index).toContain("1 | F-001 | Antiga | brainstorm | active");
    expect(index).toContain("2 | draft-2 | Nova feature | brainstorm | draft");
    expect(index.split("\n").filter((line) => line.startsWith("1 |")).length).toBe(1);
  });

  test("mantém rascunho de especificação sem criar branch", () => {
    const dir = mkdtempSync(join(tmpdir(), "fred-brainstorm-"));
    dirs.push(dir);
    const service = new BrainstormService(dir, () => ({ token: "", apiUrl: "https://api.github.com" }));
    const conversation = {
      id: 7,
      title: "Refactor do Fred",
      kind: "brainstorm",
    } as ConversationRecord;
    const draft = service.updateDraft(conversation, [
      {
        id: 1,
        conversationId: 7,
        role: "user",
        agentRole: "",
        content: "quero refatorar o servidor",
        mode: "text",
        intent: "llm.fallback",
        meta: "",
        createdAt: new Date().toISOString(),
      },
      {
        id: 2,
        conversationId: 7,
        role: "assistant",
        agentRole: "pm",
        content: "vamos separar as rotas",
        mode: "text",
        intent: "llm.fallback",
        meta: "",
        createdAt: new Date().toISOString(),
      },
    ]);
    expect(draft).toContain("ESPECIFICACAO EM RASCUNHO");
    expect(draft).toContain("quero refatorar o servidor");
    expect(service.readDraft(7)).toBe(draft);
  });
});
