import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrainstormService } from "../src/brainstorm";
import type { ConversationRecord } from "../src/store";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("brainstorm", () => {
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
