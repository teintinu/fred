import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/store";
import { handleCommand } from "../src/router";
import type { LlmProvider } from "../src/providers/types";

let dir = "";
let store: Store;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "fred-router-annotations-"));
  store = new Store(dir);
});

afterAll(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("comentários no roteador", () => {
  test("envia o trecho, o comentário e a mensagem original ao LLM", async () => {
    let system = "";
    const llm = {
      descriptor: {
        id: "fake",
        capability: "llm",
        label: "Fake",
        kind: "test",
        available: true,
        reason: "",
        docs: "",
      },
      complete: async (input: { system: string }) => {
        system = input.system;
        return "Entendi o comentário.";
      },
    } as unknown as LlmProvider;
    const result = await handleCommand("avalie essa escolha", {
      store,
      llm,
      workspaceRoot: "",
      annotations: [
        {
          messageId: "42",
          messageRole: "PM",
          messageContent: "Vamos usar SQLite neste primeiro momento.",
          selectedText: "SQLite",
          comment: "Isso escala para milhões de registros?",
        },
      ],
    });
    expect(result.reply).toContain("Entendi");
    expect(system).toContain("SQLite");
    expect(system).toContain("milhões de registros");
    expect(system).toContain("Vamos usar SQLite neste primeiro momento");
  });
});
