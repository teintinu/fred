import { describe, expect, test } from "bun:test";
import { detectConversationKind, isCommandLike } from "../src/conversation-kind";

describe("tipo da conversa", () => {
  test("toda conversa nova começa como brainstorm", () => {
    expect(detectConversationKind("quero conversar sobre o onboarding")).toBe("brainstorm");
    expect(detectConversationKind("vamos pensar na arquitetura")).toBe("brainstorm");
    expect(detectConversationKind("a tela está confusa")).toBe("brainstorm");
  });

  test("primeira mensagem operacional vira tarefa", () => {
    expect(detectConversationKind("mostre o diff")).toBe("task");
    expect(detectConversationKind("abra o kanban")).toBe("task");
    expect(detectConversationKind("mande para o OpenHands: ajustar a tela")).toBe("task");
    expect(detectConversationKind("resolver pendências")).toBe("task");
    expect(detectConversationKind("revise o PR")).toBe("task");
  });

  test("brainstorm explícito continua brainstorm", () => {
    expect(detectConversationKind("brainstorm: ideias para o onboarding")).toBe("brainstorm");
    expect(detectConversationKind("vamos pensar juntos")).toBe("brainstorm");
  });

  test("só comando explícito pode virar ação do Laya", () => {
    expect(isCommandLike("quero conversar sobre o onboarding do produto")).toBe(false);
    expect(isCommandLike("como está o onboarding do produto?")).toBe(false);
    expect(isCommandLike("abrir protótipos")).toBe(true);
    expect(isCommandLike("mostre o diff")).toBe(true);
    expect(isCommandLike("brainstorm sobre o onboarding")).toBe(true);
  });
});
