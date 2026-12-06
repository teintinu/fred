import { describe, expect, test } from "bun:test";
import { planAgentJobs } from "../src/agent-jobs";
import type { LlmProvider } from "../src/providers/types";

const llm = (answer: string): LlmProvider => ({
  descriptor: {
    id: "fake",
    capability: "llm",
    label: "Fake",
    kind: "test",
    available: true,
    detail: "",
    docsUrl: "",
    vision: false,
  },
  complete: async () => answer,
});

describe("planejamento de tarefas paralelas", () => {
  test("interpreta o JSON do PM e limita a quatro tarefas", async () => {
    const jobs = await planAgentJobs({
      llm: llm(
        JSON.stringify([
          { title: "Servidor", brief: "Extrair rotas", role: "de", deliverable: "código" },
          { title: "Arquitetura", brief: "Documentar", role: "pm", deliverable: "documento" },
          { title: "Frontend", brief: "Dividir palco", role: "ui", deliverable: "código" },
          { title: "Testes", brief: "Cobrir rotas", role: "de", deliverable: "testes" },
          { title: "Extra", brief: "Ignorar", role: "pm", deliverable: "x" },
        ]),
      ),
      request: "refatore tudo",
      pmReply: "plano",
      workspaceContext: "contexto",
      split: true,
    });
    expect(jobs).toHaveLength(4);
    expect(jobs[0]?.title).toBe("Servidor");
    expect(jobs[1]?.deliverable).toBe("documento");
  });

  test("cai para uma tarefa quando o LLM não devolve JSON", async () => {
    const jobs = await planAgentJobs({
      llm: llm("vou fazer várias coisas"),
      request: "implemente o onboarding",
      pmReply: "decisão",
      workspaceContext: "",
      split: true,
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.brief).toContain("decisão");
  });
});
